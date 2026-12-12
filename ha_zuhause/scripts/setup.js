"use strict";
const $ = id => document.getElementById(id);
let token = "";
let model;
let configurationDirty = false;
const selections = {};
const labels = {
  connected: "Home Assistant verbunden", demo: "Demo · keine echten Geräte",
  offline: "Home Assistant offline", authorization: "HA-Anmeldung ausstehend",
  authorization_expired: "HA-Anmeldung abgelaufen", connecting: "Verbindung wird aufgebaut"
};
const setupSections = [
  ["calendars", "Familienkalender", "Nur ausgewählte Kalender zeigen Termine am TV. Bis zu 12 auswählen. Titel und Kalendername sind für alle im Raum sichtbar.", e => e.domain === "calendar"],
  ["favorites", "Favoriten", "Leer lassen für eine automatische Auswahl.", e => e.domain !== "calendar"],
  ["heating", "Temperatur", "Leer lassen für automatisch erkannte Messwerte und Thermostate.", e => ["climate","sensor","binary_sensor"].includes(e.domain)],
  ["cameras", "Kameras", "Leer lassen für automatische Erkennung von Streaming-Kameras.", e => e.domain === "camera"],
  ["controls", "Steuerung erlauben", "Nur die hier ausgewählten Geräte erhalten Tasten für Änderungen am TV.", e => e.controllable]
];

function info(message) { $("message").textContent = message; }

async function api(path, payload) {
  const response = await fetch(path, {
    method: payload === undefined ? "GET" : "POST",
    headers: { ...(token ? { Authorization: "Bearer " + token } : {}), ...(payload === undefined ? {} : { "Content-Type": "application/json" }) },
    body: payload === undefined ? undefined : JSON.stringify(payload)
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Anfrage fehlgeschlagen.");
  return result;
}

function el(tag, text = "") {
  const element = document.createElement(tag);
  element.textContent = text;
  return element;
}

function selection(key, title, description, matches) {
  const block = el("fieldset");
  const hint = el("p", description);
  hint.className = "hint";
  const filter = el("input");
  filter.type = "search";
  filter.placeholder = title + " suchen";
  filter.setAttribute("aria-label", title + " suchen");
  const list = el("div");
  list.className = "choices";
  function rows() {
    list.textContent = "";
    const query = filter.value.trim().toLocaleLowerCase("de");
    const entities = model.catalog.filter(matches).filter(e =>
      !query || (e.name + " " + e.area + " " + e.id).toLocaleLowerCase("de").includes(query));
    entities.sort((a, b) => Number(selections[key].has(b.id)) - Number(selections[key].has(a.id)) || a.name.localeCompare(b.name, "de"));
    for (const entity of entities.slice(0, 100)) {
      const row = el("label");
      row.className = "choice";
      const field = el("input");
      field.type = "checkbox";
      field.checked = selections[key].has(entity.id);
      field.onchange = () => {
        configurationDirty = true;
        if (field.checked) selections[key].add(entity.id);
        else selections[key].delete(entity.id);
      };
      row.append(field, el("span", entity.name + (entity.area ? " · " + entity.area : "") + " (" + entity.id + ")"));
      list.append(row);
    }
    if (entities.length > 100) list.append(el("small", "Die ersten 100 von " + entities.length + " Treffern. Suche verfeinern."));
    if (!entities.length) list.append(el("p", "Keine passenden Entitäten."));
    count.textContent = selections[key].size + " ausgewählt";
  }
  const count = el("small", "0 ausgewählt");
  block.append(el("legend", title), hint, filter, count, list);
  filter.oninput = rows;
  list.addEventListener("change", () => { count.textContent = selections[key].size + " ausgewählt"; });
  rows();
  return block;
}

function choices(id, options, value) {
  const select = $(id);
  select.replaceChildren(el("option", "Keine Auswahl"));
  select.firstElementChild.value = "";
  options.forEach(e => {
    const option = el("option", e.name + " (" + e.id + ")");
    option.value = e.id;
    select.append(option);
  });
  if (value && !options.some(e => e.id === value)) {
    const option = el("option", value + " (derzeit nicht verfügbar)");
    option.value = value;
    select.append(option);
  }
  select.value = value;
}

function render() {
  $("ha-status").textContent = labels[model.status] || model.status;
  const auth = $("auth");
  auth.hidden = !model.auth && model.status !== "authorization_expired";
  auth.href = model.auth || "#";
  auth.textContent = model.auth ? "Home Assistant anmelden" : "HA-Anmeldung neu starten";
  auth.onclick = model.auth ? null : async event => {
    event.preventDefault();
    try { await api("/admin/authorize", {}); setTimeout(load, 700); }
    catch { info("Bitte die Anmeldung am Mac starten."); }
  };
  if (configurationDirty) return;
  const c = model.config;
  const visible = id => model.disabledSelections.includes(id) ? "" : id;
  $("title").value = c.title;
  $("electricity").value = visible(c.electricity);
  $("gas").value = visible(c.gas);
  $("seconds").value = c.doorbellSeconds;
  const areas = new Map(model.areas.map(e => [e.areaId, e.area]));
  choices("home-area", Array.from(areas, ([id, name]) => ({ id, name })), c.homeArea);
  $("home-area").firstElementChild.textContent = "Automatisch";
  $("selectors").replaceChildren();
  setupSections.forEach(([key, title, desc, predicate]) => {
    selections[key] = new Set(c[key].filter(visible));
    $("selectors").append(selection(key, title, desc, predicate));
  });
  choices("doorbell-entity", model.catalog.filter(e => ["binary_sensor", "event"].includes(e.domain)), visible(c.doorbellEntity));
  choices("doorbell-camera", model.catalog.filter(e => e.domain === "camera"), visible(c.doorbellCamera));
  const energy = $("energy-options");
  energy.replaceChildren();
  model.catalog.filter(e => /^(energy|gas|volume)$/.test(e.kind) || /^(kWh|Wh|m³)$/i.test(e.unit)).forEach(e => {
    const option = el("option", e.name);
    option.value = e.id;
    energy.append(option);
  });
}

async function load() {
  try {
    model = await api("/admin/config");
    render();
  } catch {
    info("Relay-Sitzung abgelaufen. Bitte die Seite neu laden.");
  }
}

$("login").onsubmit = async event => {
  event.preventDefault();
  try {
    token = (await api("/admin/login", { code: $("login-code").value })).token;
    $("login-code").value = "";
    $("login").hidden = true;
    $("dashboard").hidden = false;
    await load();
  } catch (e) { info(e.message === "try_later" ? "Bitte nach einer Minute erneut versuchen." : "Einrichtungscode ungültig."); }
};
$("pair").onsubmit = async event => {
  event.preventDefault();
  try {
    await api("/admin/pair", { code: $("pair-code").value });
    $("pair-code").value = "";
    info("Fernseher gekoppelt.");
  } catch { info("TV-Code ungültig oder abgelaufen. Den aktuell angezeigten Code verwenden."); }
};
$("reload").onclick = () => { if (!configurationDirty) load(); else info("Änderungen zuerst speichern."); };
$("config").addEventListener("input", () => { configurationDirty = true; });
$("config").onsubmit = async event => {
  event.preventDefault();
  if (selections.calendars.size > 12) return info("Bitte höchstens 12 Kalender auswählen.");
  const c = {
    title: $("title").value, homeArea: $("home-area").value,
    electricity: $("electricity").value.trim(), gas: $("gas").value.trim(),
    doorbellEntity: $("doorbell-entity").value, doorbellCamera: $("doorbell-camera").value,
    doorbellSeconds: Number($("seconds").value)
  };
  // Editing another field must not silently remove inactive or hidden selections or
  // switch a manually selected camera list to automatic discovery.
  setupSections.forEach(([key]) => {
    const inactive = model.config[key].filter(id => model.disabledSelections.includes(id));
    const keep = new Set([...selections[key], ...inactive]);
    c[key] = [...model.config[key].filter(id => keep.has(id)),
      ...[...selections[key]].filter(id => !model.config[key].includes(id))];
  });
  for (const key of ["electricity", "gas", "doorbellEntity", "doorbellCamera"]) {
    if (!c[key] && model.disabledSelections.includes(model.config[key])) c[key] = model.config[key];
  }
  try {
    await api("/admin/config", c);
    configurationDirty = false;
    info("Gespeichert. Der Fernseher übernimmt die Änderungen automatisch.");
    await load();
  } catch { info("Speichern fehlgeschlagen."); }
};
