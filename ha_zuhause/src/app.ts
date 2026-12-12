interface Entity {
  id: string; areaId: string; domain: string; name: string; area: string; state: string; available: boolean;
  numeric: number | null; unit: string; kind: string; current: number | null; setpoint: number | null;
  dimmable?: boolean; brightness?: number | null; min?: number; max?: number; step?: number;
  hvac: string; features: number; battery: boolean;
}

interface EnergyGroup { unit: string; days: { label: string; value: number | null }[]; }
interface Area { areaId: string; area: string; floorId?: string; iconPath?: string; }
interface Floor { floorId: string; name: string; level: number | null; iconPath?: string; }
interface Appointment { ended?: boolean; day?: string; through?: string; time: string; end: string; title: string; label: string; }
interface Device { key: string; name: string; area: string; ids: string[]; disabled?: boolean; }
interface Snapshot {
  inventory?: { devices: Device[]; standalone: string[] };
  areas?: Area[]; floors?: Floor[]; roomReadings?: Entity[];
  agenda: { day?: string; days?: number; items: Appointment[]; status: string } | null;
  lightSummary?: { count: number; on: number; unavailable: boolean };
  homeArea: string; windows: Entity[]; weather: Entity | null; entrance: string;
  title: string; status: string; cameras: Entity[]; heating: Entity[]; favorites: Entity[]; controls: Entity[];
  energy: { electricity: EnergyGroup; gas: EnergyGroup } | null; controlEnabled: boolean;
  bell: { id: string; cameraId: string; at: number; seconds: number } | null;
}

interface AVPlay {
  open(url: string): void; setListener(listener: Record<string, ((value?: any) => void)>): void;
  setDisplayRect(x: number, y: number, width: number, height: number): void;
  setDisplayMethod(method: string): void;
  prepareAsync(success: () => void, failure: () => void): void;
  play(): void; getState(): string; stop(): void; close(): void;
}
interface Window {
  HA_DASHBOARD_RELAY_ORIGIN?: string;
  webapis?: { avplay: AVPlay };
  tizen?: { application: { getCurrentApplication(): { exit(): void; getRequestedAppControl(): HubControl | null } } };
}

(function () {
  type Page = "home" | "rooms" | "room" | "favorites" | "cameras" | "energy" | "heating" | "devices" | "settings" | "windows" | "agenda";
  const pages: { id: Page; label: string; icon: string }[] = [
    { id: "home", label: "Heute", icon: "home" },
    { id: "rooms", label: "Räume", icon: "apps" },
    { id: "agenda", label: "Kalender", icon: "calendar-event" },
    { id: "favorites", label: "Favoriten", icon: "heart" },
    { id: "cameras", label: "Kameras", icon: "video" },
    { id: "energy", label: "Energie", icon: "bolt" },
    { id: "heating", label: "Temperatur", icon: "temperature" },
    { id: "devices", label: "Geräte", icon: "bulb" },
    { id: "settings", label: "Einrichtung", icon: "settings" }
  ];
  const byId = (id: string) => document.getElementById(id) as HTMLElement;
  const content = byId("content");
  const shell = byId("shell");
  const viewer = byId("viewer");
  const video = byId("video");
  const avplay = window.webapis && window.webapis.avplay;
  const origin = /^https?:/.test(window.location.protocol) ? window.location.origin :
    window.HA_DASHBOARD_RELAY_ORIGIN || "http://homeassistant.local:8766";
  const setupUrl = origin + "/setup";
  const tvStore = "ha-dashboard-q6-tv";
  let token = "";
  try { token = window.localStorage.getItem(tvStore) || ""; } catch (_) {}

  let page: Page = "home";
  let pageIndex = 0;
  let state: Snapshot | null = null;
  let status = "connecting";
  let pair: { id: string; code: string } | null = null;
  let connecting = false;
  let snapshotKey = "";
  let seenBell = "";
  let knownBell = false;
  let networkRetry = 0;
  let lastStateError = "";
  let feedbackTimer = 0;
  let selected: Entity | null = null;
  let mediaId = "";
  let viewerGeneration = 0;
  let viewerSourcePath = "";
  let viewerTimer = 0;
  let bellTimer = 0;
  let full = false;
  let restore = "";
  let runningControl = "";

  function el(tag: string, cls = "", text = ""): HTMLElement {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node;
  }
  function button(id: string, cls: string, text: string, action: () => void): HTMLButtonElement {
    const node = el("button", cls, text) as HTMLButtonElement;
    node.type = "button";
    node.id = id;
    node.onclick = action;
    return node;
  }
  function add(parent: HTMLElement, ...children: HTMLElement[]): HTMLElement {
    children.forEach(child => parent.appendChild(child));
    return parent;
  }
  function format(value: number | null, digits = 1): string {
    return value !== null && isFinite(value) ? value.toLocaleString("de-DE", { maximumFractionDigits: digits }) : "—";
  }
  function statusLabel(value: string): string {
    const labels: { [key: string]: string } = {
      connected: "Home Assistant verbunden", demo: "Demo · Beispieldaten", offline: "Offline · verbinde neu",
      connecting: "Verbindung wird aufgebaut", authorization: "HA-Anmeldung ausstehend",
      authorization_expired: "HA-Anmeldung abgelaufen", pairing: "TV koppeln"
    };
    return labels[value] || "Verbindung nicht verfügbar";
  }
  function deviceName(name: string): string {
    return name.replace(/\bHeizung\b/gi, "Temperatur");
  }
  function displayName(e: Entity): string {
    if (e.domain === "weather" && /^home$/i.test(e.name)) return "Wetter";
    if (e.area && /^(temperature|temperatur|room temperature|raumtemperatur)$/i.test(e.name)) return e.area;
    return deviceName(e.name);
  }
  function stateName(e: Entity): string {
    if (!e.available) return "Nicht verfügbar";
    if (e.kind === "window") return e.state === "on" ? "Offen" : e.state === "off" ? "Zu" : "Unbekannt";
    if (e.domain === "climate" && e.current !== null) return format(e.current) + " " + (e.unit || "°C");
    if (e.numeric !== null) return format(e.numeric) + (e.unit ? " " + e.unit : "");
    const states: { [key: string]: string } = {
      on: "An", off: "Aus", heat: "Heizen", cool: "Kühlen", idle: "Bereit", heating: "Heizt",
      playing: "Spielt", paused: "Pausiert", partlycloudy: "Teilweise bewölkt", rainy: "Regen",
      cloudy: "Bewölkt", sunny: "Sonnig", "clear-night": "Klar", streaming: "Live", recording: "Aufnahme"
    };
    return states[e.state] || e.state || "—";
  }
  function req(method: string, path: string, data?: object): Promise<any> {
    return new Promise(function (resolve, reject) {
      const xhr = new XMLHttpRequest();
      xhr.open(method, origin + path, true);
      xhr.timeout = path === "/api/stream" ? 80000 : 10000;
      if (token && path !== "/api/health" && path.indexOf("/api/pair") !== 0) xhr.setRequestHeader("Authorization", "Bearer " + token);
      if (data) xhr.setRequestHeader("Content-Type", "application/json");
      xhr.onload = function () {
        if (xhr.status < 200 || xhr.status >= 300) return reject(xhr.status);
        try { resolve(JSON.parse(xhr.responseText)); } catch (_) { reject(502); }
      };
      xhr.onerror = xhr.ontimeout = function () { reject(0); };
      xhr.send(data ? JSON.stringify(data) : null);
    });
  }
  function storeKey(value: string): void {
    token = value;
    try {
      if (value) window.localStorage.setItem(tvStore, value);
      else window.localStorage.removeItem(tvStore);
    } catch (_) {}
  }
  function feed(message: string): void {
    byId("feedback").textContent = message;
    window.clearTimeout(feedbackTimer);
    feedbackTimer = window.setTimeout(function () { byId("feedback").textContent = ""; }, 5500);
  }
  function icon(name: string): HTMLImageElement {
    const img = document.createElement("img");
    img.src = "assets/" + name + ".svg";
    img.className = "icon";
    img.alt = "";
    return img;
  }
  let homeReturn = "";
  let roomId = "";
  let roomScroll = 0;
  let roomReturn = "";
  let agendaScroll = 0;
  let selectedDay = "";
  let deviceFilter = "all";
  let deviceKey = "";
  let devicePage = 0;
  let deviceReturn = "";
  byId("brand").onclick = () => navigation(page === "home" ? "rooms" : "home");
  function navigation(to: Page, target = ""): void {
    if (page === "home" && to !== "home") homeReturn = document.activeElement ? document.activeElement.id : "";
    adjustment = null;
    if (page !== to) pageIndex = 0;
    if (to === "rooms" && page !== "rooms") roomScroll = 0;
    if (to === "agenda" && !target) { selectedDay = ""; agendaScroll = 0; }
    if (to === "devices") {
      deviceFilter = target === "lights" ? "lights" : "all";
      deviceKey = "";
      pageIndex = 0;
      if (target === "lights") target = "";
    }
    page = to;
    if (to === "devices") poll();
    render(target || (to === "home" ? homeReturn : ""));
  }
  function launcher(): void {
    const bar = byId("launcher");
    bar.hidden = page !== "home" || !state;
    if (bar.childNodes.length || bar.hidden) return;
    const entries: HubPage[] = ["agenda", "rooms", "cameras", "energy"];
    entries.forEach(id => {
      const entry = pages.filter(p => p.id === id)[0];
      const b = button("launch-" + id, "mini", "", () => navigation(id));
      bar.appendChild(add(b, icon(entry.icon), el("span", "", entry.label)));
    });
  }
  function nav(): void {
    const root = byId("nav");
    root.hidden = page === "home" || !token;
    if (!root.childNodes.length) {
      pages.forEach(info => {
        const node = button("nav-" + info.id, "nav", "", () => navigation(info.id, info.id === "agenda" || info.id === "rooms" ? "" : "nav-" + info.id));
        root.appendChild(add(node, icon(info.icon), el("span", "", info.label)));
      });
    }
    pages.forEach(info => byId("nav-" + info.id).className = "nav" + (page === info.id || (page === "room" && info.id === "rooms") ? " current" : ""));
  }
  function live(): boolean { return status === "connected" || status === "demo"; }
  function showWeather(): void {
    const box = byId("weather");
    box.textContent = "";
    const w = state && state.weather;
    if (!w || !w.available || !live() || w.current === null) return;
    const symbols: { [key: string]: string } = {
      sunny: "sun", "clear-night": "moon", cloudy: "cloud", rainy: "cloud-rain", pouring: "cloud-rain",
      fog: "mist", lightning: "cloud-storm", "lightning-rainy": "cloud-storm", snowy: "cloud-snow",
      "snowy-rainy": "cloud-snow", windy: "wind", "windy-variant": "wind", partlycloudy: "cloud"
    };
    if (w.state === "partlycloudy") box.appendChild(icon("sun"));
    if (symbols[w.state]) box.appendChild(icon(symbols[w.state]));
    box.appendChild(el("span", "", format(w.current, 0) + (w.unit === "°F" ? "°F" : "°")));
  }
  function roomEntities(): Entity[] {
    if (!state) return [];
    const seen: { [id: string]: boolean } = {};
    return state.heating.concat(state.controls, state.cameras, state.windows || [], state.favorites, state.roomReadings || []).filter(e => {
      if (seen[e.id]) return false;
      seen[e.id] = true;
      return true;
    });
  }
  function roomFor(e: Area): string { return e.area && e.areaId || ""; }
  function roomIcon(path: string | undefined, fallback: string): HTMLElement {
    if (!path) return icon(fallback);
    const holder = el("span", "room-icon");
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const shape = document.createElementNS(svg.namespaceURI, "path");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    shape.setAttribute("d", path);
    svg.appendChild(shape);
    holder.appendChild(svg);
    return holder;
  }
  function roomTile(room: Area, items: Entity[]): HTMLButtonElement {
    const id = roomFor(room);
    const tile = button("room-" + id, "room-card", "", () => {
      roomReturn = tile.id;
      roomId = id;
      roomScroll = byId("floor-list").scrollTop;
      navigation("room");
    });
    const temp = items.filter(e => e.available && (e.domain === "climate" && e.current !== null ||
      e.kind === "temperature" && e.numeric !== null))[0];
    const lights = items.filter(e => e.domain === "light" && e.state === "on").length;
    // Tizen 4 shrinks percentage max-widths inside flex buttons to the
    // intrinsic text width. Use an inset stretching column instead.
    const copy = add(el("span", "room-copy"), roomIcon(room.iconPath, "apps"),
      el("strong", "", room.area || "Ohne Bereich"));
    if (id && temp) copy.appendChild(el("small", "", stateName(temp)));
    tile.appendChild(copy);
    if (lights) tile.appendChild(add(el("span", "room-lights"), icon("bulb-on"), el("span", "", String(lights))));
    return tile;
  }
  function fitRoomNames(): void {
    const labels = content.querySelectorAll(".room-copy strong");
    for (let i = 0; i < labels.length; i++) {
      const label = labels[i] as HTMLElement;
      const copy = label.parentElement!;
      let size = 31;
      label.style.fontSize = size + "px";
      const available = copy.clientHeight - (copy.lastElementChild === label ? 60 : 92);
      while (label.offsetHeight > available && size > 17) {
        size -= 2;
        label.style.fontSize = size + "px";
      }
    }
  }
  function roomPage(): void {
    const all = roomEntities();
    const rooms: Area[] = state && state.areas ? state.areas.slice() : [];
    const ids = rooms.map(roomFor);
    all.forEach(e => {
      const id = roomFor(e);
      if (ids.indexOf(id) < 0) { ids.push(id); rooms.push({areaId:id,area:e.area}); }
    });
    if (!rooms.length) return empty(content, "Keine Räume", "In Home Assistant einen Bereich anlegen.");
    const floors = state && state.floors || [];
    const list = el("div", "floor-list");
    list.id = "floor-list";
    function group(name: string, path: string | undefined, members: Area[]): void {
      if (!members.length) return;
      const section = el("section", "floor");
      section.appendChild(add(el("h2"), roomIcon(path, "home"), el("span", "", name)));
      for (let i = 0; i < members.length; i += 4) {
        const row = el("div", "room-row");
        members.slice(i, i + 4).forEach(room => {
          const tile = roomTile(room, all.filter(e => roomFor(e) === roomFor(room)));
          tile.onfocus = () => {
            // Include the floor heading when entering the first row in either direction.
            const top = i === 0 ? section.offsetTop : row.offsetTop;
            const bottom = row.offsetTop + row.offsetHeight;
            if (top < list.scrollTop) list.scrollTop = top;
            if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
            roomScroll = list.scrollTop;
          };
          row.appendChild(tile);
        });
        section.appendChild(row);
      }
      list.appendChild(section);
    }
    floors.forEach(floor => group(floor.name, floor.iconPath, rooms.filter(r => r.floorId === floor.floorId)));
    group(list.childNodes.length ? "Ohne Etage" : "Alle Räume", undefined,
      rooms.filter(r => !r.floorId || !floors.some(f => f.floorId === r.floorId)));
    content.appendChild(list);
    fitRoomNames();
    list.scrollTop = roomScroll;
    if (list.scrollHeight > list.clientHeight) {
      content.appendChild(el("span", "floor-hint", "↑ ↓   Weitere Räume"));
    }
  }
  function moveRoom(focus: HTMLElement, key: number): boolean {
    const list = byId("floor-list");
    if (!list) return false;
    const rows = list.querySelectorAll(".room-row");
    if (focus.id === "brand" && key === 40) {
      (rows[0].firstElementChild as HTMLElement).focus();
    } else if (focus.classList.contains("nav") && key === 38) {
      (rows[rows.length - 1].firstElementChild as HTMLElement).focus();
    } else if (focus.classList.contains("room-card")) {
      const row = focus.parentElement!;
      if (key === 37 || key === 39) {
        const adjacent = key === 37 ? focus.previousElementSibling : focus.nextElementSibling;
        if (adjacent) (adjacent as HTMLElement).focus();
      } else {
        const index = Array.prototype.indexOf.call(rows, row) + (key === 38 ? -1 : 1);
        const col = Array.prototype.indexOf.call(row.children, focus);
        if (!rows[index]) byId(key === 38 ? "brand" : "nav-rooms").focus();
        else {
          const next = rows[index].children;
          (next[Math.min(col, next.length - 1)] as HTMLElement).focus();
        }
      }
    } else return false;
    return true;
  }
  const focusTargets = "button:not([disabled]), article.entity-card[tabindex]";
  function render(focusId = document.activeElement ? document.activeElement.id : ""): void {
    nav();
    launcher();
    const home = page === "home" && !!token && !!state;
    shell.className = home ? "home" : "inside";
    byId("brand-title").textContent = state && state.title || "Zuhause";
    byId("brand").setAttribute("aria-label", page === "home" ? "Räume öffnen" : "Zur Übersicht");
    byId("connection").textContent = status === "connected" || status === "demo" && home ? "" : statusLabel(status);
    showWeather();
    clock();
    const title = byId("page-title");
    const meta = pages.filter(item => item.id === page)[0];
    title.textContent = !token ? "Verbindung" : home ? dateLabel() : meta ? meta.label : "";
    title.className = "";
    title.className = home && title.scrollWidth > title.clientWidth ? "long" : "";
    content.textContent = "";
    if (!token || page === "settings") configure(content, page !== "settings");
    else if (!state) {
      empty(content, statusLabel(status), lastStateError || "Warte auf Daten aus Home Assistant …");
      if (status === "offline") content.appendChild(button("pair-again", "primary", "Erneut koppeln", () => startPairing(null)));
    }
    else if (home) overview(state);
    else if (page === "cameras") cameraPage();
    else if (page === "energy") energyPage();
    else if (page === "rooms") roomPage();
    else if (page === "room") {
      const items = roomEntities().filter(e => roomFor(e) === roomId);
      const area = (state.areas || []).filter(r => r.areaId === roomId)[0];
      title.textContent = area ? area.area : items.length && items[0].area || "Ohne Bereich";
      const order = ["light","switch","climate","fan","media_player","binary_sensor","camera","sensor","weather"];
      const rank = (e: Entity) => order.indexOf(e.domain) < 0 ? order.length : order.indexOf(e.domain);
      if (items.length) entityGrid(items.sort((a,b) => rank(a) - rank(b) || a.name.localeCompare(b.name,"de")), true);
      else empty(content, "Keine passenden Geräte", "Dieser Bereich ist in Home Assistant angelegt. Es gibt hier noch keine unterstützten Messwerte oder freigegebenen Geräte.");
    } else if (page === "agenda") agendaPage(state);
    else if (page === "windows") {
      title.textContent = "Fenster";
      entityPage(state.windows || [], "Fensterkontakte", false);
    } else if (page === "favorites") entityPage(state.favorites, "Deine Auswahl", true);
    else if (page === "heating") entityPage(state.heating, "Temperatur", true);
    else devicesPage(state);
    if (!viewer.hidden) return;
    if (adjustment && !content.querySelector(".adjusting")) adjustment = null;
    const target = focusId && document.getElementById(focusId);
    if (target && target.getClientRects().length && !(target as HTMLButtonElement).disabled) target.focus();
    else (page === "agenda" && byId("day-" + selectedDay) ||
      content.querySelector(focusTargets) as HTMLElement ||
      (page === "room" && byId("nav-rooms")) ||
      (!home && token && byId("nav-" + page)) || byId("brand")).focus();
  }
  function empty(root: HTMLElement, title: string, message: string): void {
    root.appendChild(add(el("section", "segment empty"), el("h2", "", title), el("p", "", message)));
  }
  function configure(root: HTMLElement, focusPair: boolean): void {
    const card = el("section", "segment empty");
    root.appendChild(card);
    if (!token) {
      add(card, el("h2", "", "Fernseher koppeln"),
        el("p", "", "Öffne die Einrichtungsseite im Browser, gib den Code aus den Relay-Protokollen ein und bestätige diesen TV-Code."),
        el("p", "setup-url", setupUrl));
      if (pair) add(card, el("div", "hero-code", pair.code));
      else add(card, el("p", "", "Warte auf die Verbindung …"));
      if (!focusPair) card.appendChild(button("pair-refresh", "", "Code aktualisieren", () => { pair = null; poll(); }));
      return;
    }
    add(card, el("h2", "", statusLabel(status)), el("p", "", "Familienkalender, Räume, Geräte und Türklingel lassen sich auf der Einrichtungsseite ändern."),
      el("p", "setup-url", setupUrl));
    card.appendChild(button("diagnostic", "", "Testbild starten", () => showCamera(null)));
  }
  function heading(title: string, aside = ""): void {
    content.appendChild(add(el("div", "section-head"), el("h2", "", title), el("span", "", aside)));
  }
  function dayKey(date: Date): string {
    return date.getFullYear() + "-" + ("0" + (date.getMonth() + 1)).slice(-2) + "-" + ("0" + date.getDate()).slice(-2);
  }
  function offsetDay(day: string, offset: number): string {
    return new Date(Date.parse(day + "T12:00:00Z") + offset * 86400000).toISOString().slice(0, 10);
  }
  function calendarDate(day: string): Date { return new Date(day + "T12:00:00"); }
  function eventDay(item: Appointment, today: string): string { return item.day || today; }
  function dayEvents(items: Appointment[], today: string, day: string): Appointment[] {
    return items.filter(e => eventDay(e, today) <= day && day <= (e.through || eventDay(e, today)));
  }
  function eventRow(item: Appointment, i: number, today: string): HTMLElement {
    const day = eventDay(item, today);
    const row = button("event-" + i, "event", "", () => {
      selectedDay = day;
      agendaScroll = 0;
      navigation("agenda", "day-" + day);
    });
    const when = el("span", "event-time" + (item.time.length > 5 ? " day" : ""), item.time);
    if (day !== today) {
      const prefix = day === offsetDay(today,1) ? "Morgen" :
        calendarDate(day).toLocaleDateString("de-DE", {weekday:"short",day:"2-digit",month:"2-digit"});
      when.appendChild(el("small", "", prefix));
    }
    const text = add(el("span", "event-copy"), el("strong", "", item.title), el("span", "", item.label));
    return add(row, when, el("span", "track"), text, icon("chevron-right"));
  }
  function fitAgenda(): void {
    // Measure with the actual TV font. Keep large type for short titles.
    const copies = content.querySelectorAll(".timeline .event-copy");
    for (let i = 0; i < copies.length; i++) {
      const copy = copies[i] as HTMLElement;
      let size = 49;
      copy.style.fontSize = size + "px";
      while (copy.scrollHeight > 155 && size > 16) {
        size -= 3;
        copy.style.fontSize = size + "px";
      }
    }
  }
  function agendaPage(s: Snapshot): void {
    const a = s.agenda;
    if (!live() || !a || a.status === "disabled") {
      return empty(content, !live() ? "Verbindung unterbrochen" : !a ? "Kalender wird geladen" : "Keine Kalender ausgewählt",
        "In der Einrichtung kannst du Familienkalender auswählen.");
    }
    const today = a.day || dayKey(currentTime());
    if (selectedDay < today || selectedDay >= offsetDay(today, 7)) {
      selectedDay = today;
      agendaScroll = 0;
    }
    const panel = el("div", "calendar-panel");
    const week = el("div", "calendar-week");
    const schedule = el("section", "schedule");
    const date = el("h2");
    const total = el("span");
    const list = el("ol", "schedule-list");
    const hint = el("p", "calendar-hint");
    list.id = "schedule";
    list.tabIndex = -1;
    list.onscroll = () => { if (list.parentNode && content.contains(list)) agendaScroll = list.scrollTop; };
    add(schedule, add(el("div", "schedule-head"), date, total), list, hint);
    content.appendChild(add(panel, week, schedule));
    const days: HTMLButtonElement[] = [];
    let selectedIndex = 0;
    function showDay(index: number): void {
      const day = offsetDay(today, index);
      if (selectedDay !== day) agendaScroll = 0;
      selectedDay = day;
      days.forEach((tile, i) => tile.setAttribute("aria-pressed", String(i === index)));
      const events = dayEvents(a!.items, today, day);
      date.textContent = calendarDate(day).toLocaleDateString("de-DE", {weekday:"long", day:"numeric", month:"long"});
      total.textContent = events.length + (events.length === 1 ? " Termin" : " Termine");
      list.setAttribute("aria-label", date.textContent);
      list.textContent = "";
      if (!events.length) list.appendChild(el("li", "schedule-empty",
        a!.status === "error" ? "Kalender nicht erreichbar" : "Keine Termine an diesem Tag"));
      events.forEach(item => {
        const allDay = item.time === "Ganztags";
        const time = !allDay && day > eventDay(item, today) ? "Fortsetzung" : item.time;
        const when = el("div", "schedule-time" + (time.length > 5 ? " wide" : ""), time);
        if (item.end && (!item.through || day === item.through)) when.appendChild(el("small", "", "bis " + item.end));
        list.appendChild(add(el("li", "appointment" + (item.ended ? " ended" : "")), when,
          add(el("div", "schedule-copy"), el("strong", "", item.title), el("small", "", item.label))));
      });
      list.scrollTop = agendaScroll;
      const scrollable = list.scrollHeight > list.clientHeight;
      hint.textContent = (a!.status === "error" ? "Ein Kalender ist nicht erreichbar.   " : "") +
        (scrollable ? "OK  ·  Liste auswählen      ↑ ↓  ·  Scrollen      ←  ·  Zurück" : "↑ ↓  ·  Tag auswählen");
    }
    for (let i = 0; i < 7; i++) {
      const day = offsetDay(today, i);
      if (day === selectedDay) selectedIndex = i;
      const count = dayEvents(a.items, today, day).length;
      const name = i === 0 ? "Heute" : i === 1 ? "Morgen" : calendarDate(day).toLocaleDateString("de-DE", {weekday:"long"});
      const tile = button("day-" + day, "calendar-day", "", () => {
        if (selectedDay !== day) showDay(i);
        if (list.scrollHeight > list.clientHeight) list.focus();
      });
      tile.onfocus = () => { if (selectedDay !== day) showDay(i); };
      add(tile, el("strong", "", name), el("span", "", day.slice(8) + "." + day.slice(5,7) + "."),
        el("small", count ? "has-events" : "", String(count)));
      week.appendChild(tile);
      days.push(tile);
    }
    showDay(selectedIndex);
  }
  function moveAgenda(focus: HTMLElement, key: number): boolean {
    const day = byId("day-" + selectedDay);
    if (!day) return false;
    if (focus.id === "schedule") {
      if (key === 37) day.focus();
      if (key === 38 || key === 40) {
        const rows = focus.children;
        // Scroll to a row boundary so wrapped titles stay readable.
        const top = focus.scrollTop;
        let target = 0;
        for (let i = 0; i < rows.length; i++) {
          const y = (rows[i] as HTMLElement).offsetTop;
          if (key === 40 && y > top + 1) { target = y; break; }
          if (key === 38 && y >= top - 1) break;
          target = y;
        }
        focus.scrollTop = target;
        agendaScroll = focus.scrollTop;
      }
    } else if (focus.classList.contains("calendar-day")) {
      if (key === 39) focus.click();
      if (key === 38) (focus.previousElementSibling as HTMLElement || byId("brand")).focus();
      if (key === 40) (focus.nextElementSibling as HTMLElement || byId("nav-agenda")).focus();
    } else if ((focus.classList.contains("nav") && key === 38) || (focus.id === "brand" && key === 40)) {
      day.focus();
    } else return false;
    return true;
  }
  function overview(s: Snapshot): void {
    const rows = el("div", "events");
    const a = s.agenda;
    const today = a && a.day || dayKey(currentTime());
    const until = offsetDay(today, 7);
    const upcoming = a ? a.items.filter(item => !item.ended && eventDay(item, today) < until) : [];
    if (live() && a && upcoming.length) {
      rows.className += " timeline";
      const events = upcoming.slice(0, 3);
      if (events.length > 1) {
        const line = el("span", "connector");
        line.style.height = (events.length - 1) * 173 + "px";
        rows.appendChild(line);
      }
      events.forEach((item,i) => rows.appendChild(eventRow(item, i, today)));
      if (a.status === "error") rows.appendChild(el("small", "", "Ein Kalender ist nicht erreichbar."));
    } else if (live() && a && a.status === "disabled" && s.favorites.length) {
      s.favorites.slice(0, 3).forEach((e, i) => {
        const row = button("favorite-" + i, "event", "", () => navigation("favorites"));
        add(row, icon(e.domain === "light" ? "bulb" : e.domain === "weather" ? "cloud" : e.kind === "temperature" || e.domain === "climate" ? "temperature" : "heart"),
          add(el("span", "event-copy"), el("strong", "", displayName(e)), el("span", "", stateName(e))), icon("chevron-right"));
        rows.appendChild(row);
      });
    } else {
      const message = !live() ? "Verbindung unterbrochen" : a && a.status === "ready" ? "Keine weiteren Termine in den nächsten 7 Tagen" :
        a && a.status === "error" ? "Kalender nicht erreichbar" : a ? "Familienkalender einrichten" : "Kalender wird geladen";
      rows.appendChild(el("h2", "", message));
      if (!a || a.status !== "ready") rows.appendChild(button("configure", "primary", "Einrichtung", () => navigation("settings")));
      if (a && a.status === "ready") rows.appendChild(button("calendar-open", "primary", "Kalender öffnen", () => navigation("agenda")));
      rows.appendChild(button("open-favorites", "primary", "Favoriten", () => navigation("favorites")));
    }
    const house = button("house", "", "", () => navigation("rooms"));
    house.setAttribute("aria-label", "Räume öffnen");
    house.appendChild(el("span", "", "Räume öffnen"));
    const shortcuts = el("div", "shortcuts");
    function shortcut(id: string, symbol: string, title: string, sub: string, action: () => void, lit = false): void {
      const tile = button(id, "shortcut", "", action);
      shortcuts.appendChild(add(tile, icon(lit ? "bulb-on" : symbol), add(el("span", "quick-copy"),
        el("strong", "", title), el("span", "", live() ? sub : "Offline"))));
    }
    const lights = s.controls.filter(e => e.domain === "light");
    const count = s.lightSummary ? s.lightSummary.count : lights.length;
    const on = s.lightSummary ? s.lightSummary.on : lights.filter(e => e.available && e.state === "on").length;
    const unknown = s.lightSummary ? s.lightSummary.unavailable : lights.some(e => !e.available);
    shortcut("lights", "bulb", count ? "Licht" : "Geräte",
      !count ? "Öffnen" : on ? on + " an" : unknown ? "Unbekannt" : "Alle aus",
      () => navigation("devices", count ? "lights" : ""), live() && on > 0);
    const temperatures = s.heating.filter(e => (!s.homeArea || s.homeArea === e.areaId) && e.available &&
      (e.domain === "climate" && e.current !== null || e.kind === "temperature" && e.numeric !== null));
    const roomTemp = temperatures.filter(e => !!e.area)[0] || temperatures[0];
    shortcut("temp", "temperature", roomTemp ? roomTemp.area || roomTemp.name : "Temperatur",
      roomTemp ? stateName(roomTemp) : "Räume öffnen", () => {
        if (roomTemp && roomFor(roomTemp)) { roomReturn = ""; roomId = roomFor(roomTemp); navigation("room"); }
        else navigation("heating");
      });
    const windows = s.windows || [];
    const open = windows.filter(e => e.available && e.state === "on").length;
    if (windows.length) shortcut("windows", "window", "Fenster",
      open ? open + " offen" : windows.every(e => e.available && e.state === "off") ? "Alle zu" : "Unbekannt",
      () => navigation("windows"));
    else shortcut("favorites", "heart", "Favoriten", "Anzeigen", () => navigation("favorites"));
    const front = s.cameras.filter(e => e.id === s.entrance)[0];
    shortcut("camera", "video", front ? "Haustür" : "Kameras", front && front.available ? "Kamera öffnen" : "Übersicht",
      () => front && front.available && live() ? showCamera(front) : navigation("cameras"));
    add(content, rows, house, shortcuts);
    fitAgenda();
  }
  function pager(total: number, size: number): void {
    const max = Math.max(0, Math.ceil(total / size) - 1);
    if (!max) return;
    const back = button("page-prev", "", "‹ Vorherige", () => { pageIndex--; render("page-prev"); });
    const next = button("page-next", "", "Nächste ›", () => { pageIndex++; render("page-next"); });
    back.disabled = pageIndex <= 0;
    next.disabled = pageIndex >= max;
    content.appendChild(add(el("div", "pager"), el("span", "", "Seite " + (pageIndex + 1) + " von " + (max + 1)), back, next));
  }
  function subset<T>(items: T[], size: number): T[] {
    pageIndex = Math.min(Math.max(0, pageIndex), Math.max(0, Math.ceil(items.length / size) - 1));
    return items.slice(pageIndex * size, (pageIndex + 1) * size);
  }
  function cameraPage(): void {
    const cameras = state ? state.cameras : [];
    heading("Live-Quellen", cameras.length + " verfügbar oder eingerichtet");
    if (!cameras.length) return empty(content, "Keine Streaming-Kamera gefunden",
      "Sobald eine Kamera in Home Assistant HLS unterstützt, erscheint sie hier. Weitere Quellen lassen sich in der Einrichtung auswählen.");
    const grid = el("div", "tile-grid");
    subset(cameras, 6).forEach(e => {
      const tile = button("cam-" + e.id, "tile camera-tile tappable", "", () => {
        if (live() && e.available) showCamera(e);
        else feed("Diese Kamera meldet sich derzeit nicht.");
      });
      add(tile, icon("video"), el("h3", "", e.name), el("p", "", e.area || "Home Assistant"),
        el("strong", "", !e.available ? "Nicht verfügbar" : e.battery ? "Startet bei Auswahl" : "Live öffnen"));
      grid.appendChild(tile);
    });
    content.appendChild(grid);
    pager(cameras.length, 6);
  }
  type CardAction = "toggle" | "brightness" | "temperature" | "play_pause" | "camera" | "";
  let adjustment: { id: string; action: "temperature" | "brightness"; value: number; initial: number; min: number; max: number; step: number } | null = null;

  function cardAction(e: Entity, interactive: boolean): CardAction {
    if (!state || !live() || !e.available) return "";
    if (e.domain === "camera" && state.cameras.some(c => c.id === e.id)) return "camera";
    if (!interactive || !state.controlEnabled || !state.controls.some(c => c.id === e.id)) return "";
    if (e.domain === "climate" && e.setpoint !== null && (e.features & 1)) return "temperature";
    if (e.domain === "media_player" && (e.features & 1) && (e.features & 16384)) return "play_pause";
    if (["light","switch","fan"].indexOf(e.domain) >= 0 && (e.state === "on" || e.state === "off")) {
      return e.dimmable && e.brightness != null ? "brightness" : "toggle";
    }
    return "";
  }
  function cardSymbol(e: Entity): string {
    if (e.domain === "climate" || e.kind === "temperature") return "temperature-warm";
    if (e.domain === "light") return e.state === "on" ? "bulb-on" : "bulb";
    if (e.domain === "switch") return e.kind === "outlet" || /steckdose|socket|plug/i.test(e.name) ? "outlet" : "switch-2";
    if (e.domain === "media_player") return e.kind === "tv" ? "device-tv" : "volume";
    const symbols: Record<string,string> = { window:"window", door:"door", opening:"door", humidity:"droplet",
      moisture:"droplet", illuminance:"sun", power:"bolt", energy:"bolt", fan:"propeller", camera:"video",
      weather:"cloud", motion:"eye", occupancy:"eye" };
    return symbols[e.kind] || symbols[e.domain] || "devices";
  }
  function activateCard(e: Entity, action: CardAction): void {
    if (runningControl || !action) return;
    if (adjustment) { adjustment = null; render("card-" + e.id); return; }
    if (action === "camera") return showCamera(e);
    if (action === "toggle") return control(e, e.state === "on" ? "turn_off" : "turn_on");
    if (action === "play_pause") return control(e, action);
    const temp = action === "temperature";
    const value = temp ? e.setpoint! : e.brightness == null ? 100 : e.brightness;
    adjustment = { id:e.id, action, value, initial:value, min:temp ? e.min != null ? e.min : 5 : 0,
      max:temp ? e.max != null ? e.max : 30 : 100, step:temp ? e.step || 0.5 : 5 };
    render("card-" + e.id);
  }
  function adjustCard(key: number): void {
    const edit = adjustment;
    if (!edit || !state) return;
    const entity = state.controls.filter(e => e.id === edit.id)[0];
    const valid = entity && cardAction(entity, true) === edit.action;
    if (!valid || key === 27 || key === 10009 || key === 13) {
      adjustment = null;
      render("card-" + edit.id);
      if (valid && key === 13 && edit.value !== edit.initial) {
        if (edit.action === "brightness" && !edit.value) control(entity, "turn_off");
        else control(entity, edit.action, edit.value);
      }
      return;
    }
    const plus = key === 39 || key === 38;
    const value = edit.action === "brightness" && (key === 38 || key === 40)
      ? plus ? 100 : 0 : edit.value + (plus ? 1 : -1) * edit.step;
    edit.value = Math.max(edit.min, Math.min(edit.max, Math.round(value * 100) / 100));
    render("card-" + edit.id);
  }
  function cardLevel(value: number, toggle = false): HTMLElement {
    const meter = document.createElement("input");
    meter.type = "range";
    meter.className = toggle ? "card-level rocker" : "card-level";
    meter.tabIndex = -1;
    meter.disabled = true;
    meter.setAttribute("aria-hidden", "true");
    meter.value = String(value);
    return meter;
  }
  function entityTile(e: Entity, interactive: boolean): HTMLElement {
    const action = cardAction(e, interactive);
    const edit = adjustment && adjustment.id === e.id && adjustment.action === action ? adjustment : null;
    const temp = e.domain === "climate" || e.kind === "temperature";
    const on = e.state === "on";
    const contact = e.domain === "binary_sensor" && ["door","window","opening"].indexOf(e.kind) >= 0;
    const label = deviceName(page === "room" && temp && (e.name === e.area || /^(temperature|raumtemperatur)$/i.test(e.name))
      ? "Temperatur" : page === "room" ? e.name : displayName(e));
    const cls = "entity-card" + (temp ? " thermal" : "") + (edit ? " adjusting" : "") +
      (!e.available || !live() ? " unavailable" : "") + (on ? " active" : "");
    const tile = action ? button("card-" + e.id, cls, "", () => {
      if (edit) adjustCard(13); else activateCard(e, action);
    }) : el("article", cls);
    if (!action) {
      // Readings participate in D-pad navigation, but only buttons handle OK.
      tile.id = "card-" + e.id;
      tile.tabIndex = 0;
    }
    const body = el("span", "entity-body");
    const copy = el("span", "entity-copy");
    const end = el("span", "entity-end");
    let statusText = stateName(e);
    if (!live() || !e.available) {
      statusText = live() ? "Nicht verfügbar" : "Offline";
      end.appendChild(icon("wifi-off"));
    } else if (temp) {
      const reading = e.domain === "climate" ? e.current : e.numeric;
      const unit = e.unit || "°C";
      const set = edit ? edit.value : e.setpoint;
      if (reading !== null) end.textContent = format(reading) + " " + unit;
      statusText = set !== null ? (reading !== null ? format(reading) + " " + unit + " / " : "") +
        "Soll " + format(set,2) + " " + unit : reading !== null ? (page === "room" ? "Raumtemperatur" : e.area || "Temperatur") : statusText;
      if (edit) end.textContent = format(edit.value,2) + " " + unit;
    } else if (contact) {
      statusText = on ? "Offen" : "Geschlossen";
      end.appendChild(icon(on ? "alert-triangle" : "shield-check"));
    } else if (e.domain === "camera") {
      statusText = action ? "Kamera öffnen" : statusText;
      if (action) end.appendChild(icon("chevron-right"));
    } else if (e.domain === "weather" && e.current !== null) {
      end.textContent = format(e.current) + " " + (e.unit || "°C");
    } else if (e.domain === "light" && e.dimmable) {
      const percent = edit ? edit.value : e.brightness;
      if (percent != null) {
        statusText = percent ? "An, " + percent + " %" : "Aus";
        if (action) end.appendChild(cardLevel(percent));
      }
      if (!action) end.appendChild(icon("lock"));
      else if (percent == null) end.appendChild(cardLevel(on ? 100 : 0, true));
    } else if (e.domain === "fan") {
      end.appendChild(icon(action ? "fan-rotor" : "lock"));
      end.className += " rotor";
    } else if (action === "toggle") {
      end.appendChild(cardLevel(on ? 100 : 0, true));
    } else if (action === "play_pause") {
      end.className += " playback";
      end.appendChild(icon(e.state === "playing" ? "player-pause-filled" : "player-play-filled"));
    } else if (e.domain === "light" || e.domain === "switch" || e.domain === "media_player") {
      end.appendChild(icon("lock"));
    }
    if (edit) {
      statusText = edit.action === "brightness" ? (edit.value ? edit.value + " %" : "Aus") : "Solltemperatur";
      copy.appendChild(el("strong", "", statusText));
      copy.appendChild(el("small", "", edit.action === "brightness" ? "← → Dimmen · ↑ An · ↓ Aus · OK" : "← → Ändern · OK Speichern"));
    } else {
      add(copy, el("strong", "", label), el("small", "", statusText));
    }
    add(body, icon(cardSymbol(e)), copy);
    if (end.childNodes.length) body.appendChild(end);
    if (action) tile.setAttribute("aria-label", label + ", " + statusText +
      (action === "brightness" ? ", Helligkeit ändern" : action === "temperature" ? ", Solltemperatur ändern" : ""));
    return add(tile, body);
  }
  function fitEntityText(): void {
    const rows = content.querySelectorAll(".entity-copy");
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i] as HTMLElement;
      const title = row.firstElementChild as HTMLElement;
      const sub = row.lastElementChild as HTMLElement;
      const card = row.parentElement!;
      title.style.fontSize = sub.style.fontSize = "";
      let size = parseFloat(window.getComputedStyle(title).fontSize);
      let secondary = parseFloat(window.getComputedStyle(sub).fontSize);
      while ((row.offsetHeight > card.clientHeight - 14 || row.scrollWidth > row.clientWidth) && size > 22) {
        size -= 2;
        secondary = Math.max(21, secondary - 1);
        title.style.fontSize = size + "px";
        sub.style.fontSize = secondary + "px";
      }
    }
  }
  function devicesPage(s: Snapshot): void {
    const directory = s.inventory;
    if (!directory) {
      if (inventoryRequested) entityPage(s.controls, "Geräteliste benötigt ein Relay ab 1.4", true);
      else empty(content, "Geräte werden geladen", "Home Assistant");
      return;
    }
    const items = roomEntities();
    const byEntity: Record<string, Entity> = {};
    items.forEach(item => byEntity[item.id] = item);
    const members = (ids: string[]) => ids.map(id => byEntity[id]).filter(Boolean);
    const devices = directory.devices.filter(d => !d.disabled);
    const selectedDevice = devices.filter(d => d.key === deviceKey)[0];
    if (selectedDevice) {
      const entries = members(selectedDevice.ids);
      byId("page-title").textContent = deviceName(selectedDevice.name);
      const label = selectedDevice.area || "Ohne Bereich";
      if (!entries.length) empty(content, "Keine unterstützten Werte", label);
      else entityPage(entries, label, true);
      return;
    }
    deviceKey = "";
    const unassigned = devices.filter(d => !d.area);
    const lights = items.filter(e => e.domain === "light");
    const allowed = s.controlEnabled ? s.controls : [];
    const filters = el("div", "device-filters");
    function filter(key: string, title: string, count: number): void {
      const active = deviceFilter === key;
      const b = button("filter-" + key, active ? "active" : "", title + "  ·  " + count, () => {
        deviceFilter = key;
        pageIndex = 0;
        render("filter-" + key);
      });
      b.setAttribute("aria-pressed", String(active));
      filters.appendChild(b);
    }
    filter("all", "Alle Geräte", devices.length);
    filter("none", "Ohne Bereich", unassigned.length);
    filter("single", "Ohne Gerät", directory.standalone.length);
    filter("lights", "Licht", lights.length);
    filter("allowed", "Freigegeben", allowed.length);
    content.appendChild(filters);
    if (deviceFilter === "all" || deviceFilter === "none") {
      const list = deviceFilter === "all" ? devices : unassigned;
      if (!list.length) return empty(content, "Keine Geräte gefunden", "Einzelne Entitäten findest du unter „Ohne Gerät“.");
      const grid = el("div", "tile-grid device-grid");
      subset(list, 12).forEach(d => {
        const tile = button("device-" + d.key, "tile", "", () => {
          devicePage = pageIndex;
          deviceReturn = tile.id;
          deviceKey = d.key;
          pageIndex = 0;
          render("");
        });
        const writable = allowed.some(e => d.ids.indexOf(e.id) >= 0);
        const info = !d.ids.length ? "Keine TV-Werte" :
          writable ? "Freigegeben" : d.ids.length === 1 ? stateName(byEntity[d.ids[0]]) : d.ids.length + " Werte";
        grid.appendChild(add(tile, el("small", "", d.area || "Ohne Bereich"),
          el("h3", "", deviceName(d.name)), el("div", writable ? "good" : "", info)));
      });
      content.appendChild(grid);
      pager(list.length, 12);
    } else {
      const list = deviceFilter === "lights" ? lights : deviceFilter === "allowed" ? allowed : members(directory.standalone);
      if (!list.length) return empty(content, "Keine Einträge", "Die Auswahl ist leer.");
      entityGrid(list, true);
    }
  }
  function entityPage(items: Entity[], label: string, interactive: boolean): void {
    if (page === "devices") heading(label, items.length + (items.length === 1 ? " Eintrag" : " Einträge"));
    if (!items.length) return empty(content, "Noch keine passenden Entitäten", "Passende Entitäten erscheinen automatisch. Eigene Auswahl und Steuerung sind in der Einrichtung möglich.");
    entityGrid(items, interactive);
  }
  function entityGrid(items: Entity[], interactive: boolean): void {
    const compact = page === "devices" || items.length > 6;
    const grid = el("div", "entity-grid" + (compact ? " compact" : "") + (page === "devices" && items.length > 6 ? " dense" : ""));
    const visible = subset(items, 6);
    const split = Math.ceil(visible.length / 2);
    for (let i = 0; i < visible.length; i += split) {
      const column = el("div", "entity-column");
      visible.slice(i,i + split).forEach(e => column.appendChild(entityTile(e, interactive)));
      grid.appendChild(column);
    }
    content.appendChild(grid);
    fitEntityText();
    pager(items.length, 6);
  }
  function chart(group: EnergyGroup | null, title: string, cls: string): HTMLElement {
    const box = add(el("article", "segment chart " + cls), el("h2", "", title));
    if (!group || !group.days.length || !group.days.some(d => d.value !== null)) {
      return add(box, el("p", "", "Keine Messwerte verfügbar. Quelle in der Einrichtung wählen oder in Home Assistant prüfen."));
    }
    const last = group.days[group.days.length - 1];
    const latest = add(el("p"), el("strong", "", format(last.value, 2)), el("span", "", group.unit + " heute"));
    box.appendChild(latest);
    const chart = el("div", "columns");
    let max = 0.01;
    group.days.forEach(d => { if (d.value !== null) max = Math.max(max, d.value); });
    group.days.forEach(d => {
      const bar = el("div", "bar" + (d.value === null ? " missing" : ""));
      if (d.value !== null) bar.style.height = Math.max(1, Math.round(d.value / max * 85)) + "%";
      bar.appendChild(el("span", "", format(d.value, 1)));
      chart.appendChild(add(el("div", "column"), add(el("div", "bar-box"), bar), el("span", "label", d.label)));
    });
    return add(box, chart);
  }
  function energyPage(): void {
    const energy = state && state.energy;
    heading("Verbrauch", "Fehlende Werte werden als — angezeigt");
    content.appendChild(add(el("div", "charts"), chart(energy && energy.electricity, "Strom aus dem Netz", "electric"),
      chart(energy && energy.gas, "Gas", "gas")));
  }
  function control(e: Entity, action: string, value?: number): void {
    if (runningControl) return;
    runningControl = e.id;
    feed(deviceName(e.name) + " · sende …");
    req("POST", "/api/action", { id: e.id, action, value }).then(() => feed(deviceName(e.name) + " · bestätigt"),
      () => feed(deviceName(e.name) + " · Steuerung nicht verfügbar")).then(() => { runningControl = ""; poll(); });
  }

  function adjustVideo(): void {
    if (!avplay || !viewerSourcePath) return;
    const bounds = video.getBoundingClientRect();
    avplay.setDisplayRect(Math.round(bounds.left / 2), Math.round(bounds.top / 2),
      Math.round(bounds.width), Math.round(bounds.height));
  }
  function closePlayer(): void {
    if (!avplay) return;
    try { if (/^(READY|PLAYING|PAUSED)$/.test(avplay.getState())) avplay.stop(); } catch (_) {}
    try { if (avplay.getState() !== "NONE") avplay.close(); } catch (_) {}
  }
  function toggleFull(): void {
    full = !full;
    if (full) viewer.classList.add("fullscreen");
    else viewer.classList.remove("fullscreen");
    byId("viewer-full").textContent = full ? "Fenster" : "Vollbild";
    try { adjustVideo(); } catch (_) { byId("player-state").textContent = "Vollbild nicht verfügbar"; }
  }
  function closeViewer(back = true): void {
    viewerGeneration++;
    window.clearTimeout(viewerTimer);
    window.clearTimeout(bellTimer);
    const previous = mediaId;
    mediaId = "";
    viewerSourcePath = "";
    selected = null;
    closePlayer();
    viewer.hidden = true;
    viewer.className = "";
    shell.hidden = false;
    if (previous) req("POST", "/api/stream/stop", { requestId: previous }).catch(() => {});
    if (back) render(restore);
  }
  function showCamera(e: Entity | null, seconds = 0): void {
    adjustment = null;
    const source = e ? e.id : "pattern";
    if (viewer.hidden) restore = document.activeElement ? document.activeElement.id : "";
    else closeViewer(false);
    selected = e;
    full = false;
    const generation = ++viewerGeneration;
    const requestId = "tv" + Date.now().toString(36) + generation.toString(36);
    mediaId = requestId;
    shell.hidden = true;
    viewer.hidden = false;
    byId("camera-name").textContent = e ? e.name : "Testbild";
    const note = byId("player-state");
    note.textContent = "Stream wird vorbereitet …";
    const controls = byId("viewer-actions");
    controls.textContent = "";
    add(controls, button("viewer-back", "", "Zurück", () => closeViewer()),
      button("viewer-full", "", "Vollbild", toggleFull),
      button("viewer-again", "", "Neu starten", () => showCamera(selected)));
    if (e && state && state.cameras.length > 1) {
      controls.appendChild(button("viewer-next", "", "Nächste Kamera", () => {
        if (!state || !selected) return;
        const list = state.cameras.filter(camera => camera.available);
        const index = list.map(camera => camera.id).indexOf(selected.id);
        if (list.length) showCamera(list[(index + 1) % list.length]);
      }));
    }
    byId("viewer-back").focus();
    if (seconds) bellTimer = window.setTimeout(() => closeViewer(), (seconds + 15) * 1000);

    function fail(message: string): void {
      if (generation !== viewerGeneration) return;
      window.clearTimeout(viewerTimer);
      closePlayer();
      viewer.classList.remove("playing");
      if (mediaId) req("POST", "/api/stream/stop", { requestId }).catch(() => {});
      mediaId = "";
      viewerSourcePath = "";
      note.textContent = message;
      if (!seconds) byId("viewer-again").focus();
    }

    if (!avplay) {
      note.textContent = "AVPlay ist auf dem Samsung-TV verfügbar.";
      return;
    }
    const player = avplay;
    req("POST", "/api/stream", { entity: source, requestId }).then(result => {
      if (generation !== viewerGeneration) return;
      if (!/^\/hls\/[a-f0-9]{48}\/live\.m3u8$/.test(result.path)) return fail("Ungültige Streaming-Adresse");
      viewerSourcePath = result.path;
      try {
        let started = false;
        player.open(origin + viewerSourcePath);
        player.setListener({
          onbufferingstart: () => { if (generation === viewerGeneration) note.textContent = "Puffert …"; },
          onbufferingcomplete: () => { if (generation === viewerGeneration && started) note.textContent = "Spielt"; },
          oncurrentplaytime: (ms) => {
            if (generation !== viewerGeneration || started || !(ms > 0)) return;
            started = true;
            note.textContent = "Spielt";
            window.clearTimeout(viewerTimer);
            if (seconds) {
              window.clearTimeout(bellTimer);
              bellTimer = window.setTimeout(() => closeViewer(), seconds * 1000);
            }
          },
          onstreamcompleted: () => fail("Stream beendet"),
          onerror: () => fail("AVPlay konnte den Stream nicht wiedergeben")
        });
        adjustVideo();
        player.setDisplayMethod("PLAYER_DISPLAY_MODE_LETTER_BOX");
        viewerTimer = window.setTimeout(() => fail("Zeitüberschreitung beim Start"), 25000);
        player.prepareAsync(() => {
          if (generation !== viewerGeneration) return;
          try { viewer.classList.add("playing"); player.play(); } catch (_) { fail("Start der Wiedergabe fehlgeschlagen"); }
        }, () => fail("AVPlay konnte den Stream nicht öffnen"));
      } catch (_) { fail("AVPlay konnte den Stream nicht öffnen"); }
    }, () => fail("Die Kamera liefert gerade keinen HLS-Stream"));
  }

  let pendingHubPage: HubPage | null = null;
  function openHubPage(): void {
    if (!pendingHubPage || !token || !state) return;
    if (!viewer.hidden) closeViewer(false);
    page = pendingHubPage;
    pendingHubPage = null;
    agendaScroll = 0;
    selectedDay = "";
    pageIndex = 0;
    homeReturn = "";
    render("");
  }
  function launchFromHub(): void {
    if (!window.tizen) return;
    try {
      pendingHubPage = hubPage(window.tizen.application.getCurrentApplication().getRequestedAppControl());
      openHubPage();
    } catch (_) { /* Ordinary launcher startup. */ }
  }
  function startPairing(request: { id: string; code: string } | null): void {
    if (!viewer.hidden) closeViewer(false);
    storeKey("");
    state = null;
    adjustment = null;
    lastStateError = "";
    pair = request;
    status = "pairing";
    page = "home";
    snapshotKey = "";
    render();
  }

  // Older TV engines may report a failed authenticated request as an XHR
  // network error. Keep the saved session through outages and isolated errors.
  async function recoverSession(): Promise<void> {
    const health = await req("GET", "/api/health");
    if (health.status !== "connected") return;
    const pending = await req("POST", "/api/pair", {});
    if (pending.id && pending.code) startPairing(pending);
  }

  let inventoryRequested = false;
  function poll(): void {
    if (connecting || document.hidden) return;
    connecting = true;
    const withDevices = page === "devices";
    const task = token ? req("GET", "/api/state" + (withDevices ? "?devices=1" : "")).then((next: Snapshot) => {
      inventoryRequested = withDevices;
      const first = !state;
      lastStateError = "";
      status = next.status;
      state = next;
      if (!knownBell) { knownBell = true; seenBell = next.bell ? next.bell.id : ""; }
      else if (next.bell && next.bell.id !== seenBell && next.status === "connected") {
        seenBell = next.bell.id;
        const bell = next.bell;
        const e = next.cameras.filter(camera => camera.id === bell.cameraId)[0];
        if (e && Date.now() - bell.at < 20000 && viewer.hidden) showCamera(e, bell.seconds);
      }
      const changed = JSON.stringify(next, (key, value) => key === "updated" ? undefined : value);
      if (changed !== snapshotKey) { snapshotKey = changed; render(first ? "" : undefined); }
      openHubPage();
    }, (code: number) => {
      if (code === 401) return startPairing(null);
      lastStateError = code ? "Verbindung fehlgeschlagen (HTTP " + code + ")" : "Relay nicht erreichbar";
      status = "offline";
      snapshotKey = "";
      render();
      if (code === 0 && networkRetry >= 2) return recoverSession().catch(() => {});
    }) : (pair ? req("POST", "/api/pair/check", { id: pair.id }) : req("POST", "/api/pair", {})).then(result => {
      if (result.token) {
        storeKey(result.token);
        pair = null;
        status = "connecting";
        render();
      } else if (result.code) {
        pair = result;
        status = "pairing";
        render();
      }
    }, (code: number) => {
      if (code === 404) pair = null;
      status = "offline";
      render();
    });
    task.catch(() => {
      snapshotKey = "";
      status = "offline";
      feed("Daten konnten nicht geladen werden.");
    }).then(() => {
      connecting = false;
      networkRetry = status === "offline" ? Math.min(networkRetry + 1, 4) : 0;
      window.clearTimeout(pollTimer);
      pollTimer = window.setTimeout(poll, !withDevices && page === "devices" ? 0 : 1800 + networkRetry * 900);
    });
  }
  let pollTimer = 0;
  function move(key: number): void {
    const root = viewer.hidden ? shell : viewer;
    const focus = document.activeElement as HTMLElement;
    if (viewer.hidden && focus.classList.contains("entity-card") && (key === 37 || key === 39)) {
      // A footer button can be closer than the opposite card. Stay in this row.
      const column = focus.parentElement!;
      const adjacent = key === 37 ? column.previousElementSibling : column.nextElementSibling;
      const row = Array.prototype.indexOf.call(column.children, focus);
      if (adjacent && adjacent.children[row]) (adjacent.children[row] as HTMLElement).focus();
      return;
    }
    if (page === "rooms" && viewer.hidden && moveRoom(focus, key)) return;
    if (page === "agenda" && viewer.hidden && moveAgenda(focus, key)) return;
    const targets = (Array.prototype.slice.call(root.querySelectorAll(focusTargets)) as HTMLElement[])
      .filter(b => b.getClientRects().length > 0);
    if (targets.indexOf(focus) < 0) { if (targets[0]) targets[0].focus(); return; }
    if (page === "home" && viewer.hidden && focus.classList.contains("mini")) {
      if (key === 40) (content.querySelector("button") as HTMLElement).focus();
      if (key === 37) (focus.previousElementSibling as HTMLElement || byId("brand")).focus();
      if (key === 39 && focus.nextElementSibling) (focus.nextElementSibling as HTMLElement).focus();
      return;
    }
    if (viewer.hidden && page === "devices" && !deviceKey && focus.id.indexOf("device-") === 0) {
      // Continue across pages with the D-pad without visiting the pager.
      const tiles = content.querySelectorAll(".device-grid button");
      const next = key === 39 && focus === tiles[tiles.length - 1];
      const prev = key === 37 && focus === tiles[0];
      const step = next ? byId("page-next") : prev ? byId("page-prev") : null;
      if (step && !(step as HTMLButtonElement).disabled) {
        step.click();
        const updated = content.querySelectorAll(".device-grid button");
        (updated[next ? 0 : updated.length - 1] as HTMLElement).focus();
        return;
      }
    }
    if (focus.classList.contains("nav") && (key === 37 || key === 39)) {
      const adjacent = key === 37 ? focus.previousElementSibling : focus.nextElementSibling;
      if (adjacent) (adjacent as HTMLElement).focus();
      return;
    }
    if (page === "home" && viewer.hidden && state) {
      const jump = (id: string) => { const b = byId(id); if (b) b.focus(); };
      if (focus.id === "brand" && key === 39) { jump("launch-agenda"); return; }
      if (focus.parentElement && focus.parentElement.classList.contains("events") && focus === content.querySelector("button") && key === 38) { jump("launch-agenda"); return; }
      if (focus.id === "brand" && key === 40) { (content.querySelector("button") as HTMLElement).focus(); return; }
      if (focus.id === "house") {
        if (key === 40) jump("camera");
        else if (key === 37) (content.querySelector("button") as HTMLElement).focus();
        else if (key === 38) jump("brand");
        return;
      }
      if (focus.classList.contains("shortcut") && key === 38 && focus.id !== "lights" && focus.id !== "temp") {
        jump("house"); return;
      }
      if (focus.classList.contains("event") && key === 40 && !focus.nextElementSibling) { jump("lights"); return; }
      if (focus.classList.contains("event") && key === 39) { jump("house"); return; }
    }
    const a = focus.getBoundingClientRect();
    const x = a.left + a.width / 2, y = a.top + a.height / 2;
    const horizontal = key === 37 || key === 39;
    const direction = key === 37 || key === 38 ? -1 : 1;
    let best: HTMLElement | null = null;
    let score = Infinity;
    targets.forEach(b => {
      if (b === focus) return;
      const r = b.getBoundingClientRect();
      const xx = r.left + r.width / 2 - x, yy = r.top + r.height / 2 - y;
      const main = (horizontal ? xx : yy) * direction, side = Math.abs(horizontal ? yy : xx);
      const n = main + side * 3;
      if (main > 10 && n < score) { best = b; score = n; }
    });
    if (best) (best as HTMLElement).focus();
  }
  document.addEventListener("keydown", event => {
    const code = event.keyCode;
    if (viewer.hidden && adjustment && (code === 13 || code === 27 || code === 10009 || code >= 37 && code <= 40)) {
      event.preventDefault();
      if (code !== 13 || !event.repeat) adjustCard(code);
      return;
    }
    if (code >= 37 && code <= 40) { event.preventDefault(); move(code); }
    else if (code === 13 && document.activeElement?.tagName === "BUTTON") {
      event.preventDefault();
      if (!event.repeat) (document.activeElement as HTMLButtonElement).click();
    } else if (code === 10009 || code === 27) {
      event.preventDefault();
      if (!viewer.hidden) {
        if (full) toggleFull(); else closeViewer();
      } else if (page === "agenda" && document.activeElement === byId("schedule")) {
        byId("day-" + selectedDay).focus();
      } else if (page === "devices" && deviceKey) {
        deviceKey = "";
        pageIndex = devicePage;
        render(deviceReturn);
      } else if (page === "room" && roomReturn) {
        page = "rooms";
        pageIndex = 0;
        render(roomReturn);
      }
      else if (page !== "home") navigation("home");
      else if (window.tizen) window.tizen.application.getCurrentApplication().exit();
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && adjustment) adjustCard(27);
    if (document.hidden && !viewer.hidden) closeViewer();
    if (!document.hidden) { window.clearTimeout(pollTimer); poll(); }
  });

  function currentTime(): Date {
    return status === "demo" ? new Date(2026, 11, 12, 9, 24) : new Date();
  }
  function dateLabel(): string {
    return currentTime().toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" });
  }
  function clock(): void {
    byId("clock").textContent = currentTime().toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
    if (page === "home" && state) byId("page-title").textContent = dateLabel();
  }
  function resize(): void {
    const scale = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
    document.body.style.transform = "scale(" + scale + ")";
    document.body.style.left = (window.innerWidth - 1920 * scale) / 2 + "px";
    document.body.style.top = (window.innerHeight - 1080 * scale) / 2 + "px";
  }
  window.addEventListener("appcontrol", launchFromHub);
  launchFromHub();
  window.addEventListener("resize", resize);
  if (/^https?:/.test(window.location.protocol)) document.documentElement.className = "preview";
  resize();
  if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener("loadingdone", () => { fitAgenda(); fitRoomNames(); fitEntityText(); });
  clock();
  window.setInterval(clock, 10000);
  render();
  poll();
}());
