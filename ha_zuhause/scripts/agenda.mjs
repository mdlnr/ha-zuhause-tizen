// Home Assistant's calendar.get_events returns ISO dates (exclusive end)
// or offset-aware date-times. Only forward the fields used on the TV.
export function dailyAgenda(response, sources, now, zone) {
  const date = new Intl.DateTimeFormat("sv-SE", { timeZone: zone });
  const time = new Intl.DateTimeFormat("de-DE", { timeZone: zone, hour: "2-digit", minute: "2-digit" });
  const today = date.format(now);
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
      if (allDay ? start > today || end <= today : date.format(from) > today || to <= now) continue;
      items.push({
        order: allDay ? 0 : from,
        time: allDay ? "Ganztags" : date.format(from) < today ? "Jetzt" : time.format(from),
        end: allDay || date.format(to) > today ? "" : time.format(to),
        title: typeof summary === "string" && summary.trim() ? summary.trim().slice(0, 120) : "Termin",
        label
      });
    }
  }
  return { status: failed ? "error" : "ready", day: today,
    items: items.sort((a,b) => a.order - b.order).slice(0, 48).map(({ order, ...item }) => item) };
}

export async function fetchAgenda(ha, ids, now, zone) {
  const sources = ids.map(id => [id, String(ha.entities.get(id)?.name ||
    ha.states.get(id)?.attributes?.friendly_name || "Kalender").slice(0, 50)]);
  if (!sources.length) return { status: "disabled", items: [] };
  const { response } = await ha.call("call_service", {
    domain: "calendar", service: "get_events", target: { entity_id: ids },
    service_data: {
      start_date_time: new Date(+now - 86400000 * 2).toISOString(),
      end_date_time: new Date(+now + 86400000 * 2).toISOString()
    }, return_response: true
  });
  return dailyAgenda(response, sources, now, zone);
}
