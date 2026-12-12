import { entityDisabled } from "./model.mjs";

// Home Assistant sends an exclusive end date for all-day events. Compare local
// calendar keys, so a change of UTC offset never adds or removes a day.
export function dailyAgenda(response, sources, now, zone, horizon = 1) {
  const date = new Intl.DateTimeFormat("sv-SE", { timeZone: zone });
  const time = new Intl.DateTimeFormat("de-DE", { timeZone: zone, hour: "2-digit", minute: "2-digit" });
  const today = date.format(now);
  const last = new Date(Date.parse(today) + (horizon - 1) * 86400000).toISOString().slice(0,10);
  const items = [];
  let failed = false;
  for (const [id, label] of sources) {
    const events = response?.[id]?.events;
    if (!Array.isArray(events)) { failed = true; continue; }
    for (const event of events) {
      const { start, end, summary } = event || {};
      if (typeof start !== "string" || typeof end !== "string") continue;
      const from = Date.parse(start), to = Date.parse(end);
      if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) continue;
      const allDay = start.length === 10;
      const firstDay = allDay ? start : date.format(from);
      const lastDay = allDay ? new Date(to - 1).toISOString().slice(0,10) : date.format(to - 1);
      if (firstDay > last || lastDay < today) continue;
      const day = firstDay < today ? today : firstDay;
      items.push({
        order: allDay ? 0 : from,
        day, through: lastDay > last ? last : lastDay,
        time: allDay ? "Ganztags" : firstDay < today ? (to <= now ? "Fortsetzung" : "Jetzt") : time.format(from),
        end: allDay || lastDay > last ? "" : time.format(to),
        ...(!allDay && to <= now ? { ended: true } : {}),
        title: typeof summary === "string" && summary.trim() ? summary.trim().slice(0, 120) : "Termin",
        label
      });
    }
  }
  return { status: failed ? "error" : "ready", day: today, days: horizon,
    items: items.sort((a,b) => a.day.localeCompare(b.day) || a.order - b.order)
      .map(({ order, ...item }) => item) };
}

// Resolve both local day boundaries independently. Weeks containing a clock
// change can have 167 or 169 hours. HA accepts explicit ISO offsets.
function midnight(day, zone) {
  const local = new Intl.DateTimeFormat("sv-SE", { timeZone: zone, dateStyle: "short", timeStyle: "medium" });
  const target = Date.parse(day + "T00:00:00Z");
  let instant = target;
  for (let i = 0; i < 3; i++) {
    const parts = Object.fromEntries(local.formatToParts(instant).map(p => [p.type, Number(p.value)]));
    const wall = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
    if (wall === target) break;
    instant += target - wall;
  }
  return new Date(instant).toISOString();
}

export async function fetchAgenda(ha, ids, now, zone) {
  ids = ids.filter(id => !entityDisabled(ha, id));
  const sources = ids.map(id => {
    const name = String(ha.entities.get(id)?.name || ha.states.get(id)?.attributes?.friendly_name || "Kalender");
    return [id, /https?:|@/i.test(name) ? "Kalender" : name.slice(0, 50)];
  });
  if (!sources.length) return { status: "disabled", items: [] };
  const horizon = 7;
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: zone }).format(now);
  const until = new Date(Date.parse(today) + horizon * 86400000).toISOString().slice(0,10);
  const { response } = await ha.call("call_service", {
    domain: "calendar", service: "get_events", target: { entity_id: ids },
    service_data: {
      start_date_time: midnight(today, zone),
      end_date_time: midnight(until, zone)
    }, return_response: true
  });
  return dailyAgenda(response, sources, now, zone, horizon);
}
