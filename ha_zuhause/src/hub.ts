interface HubControl { appControl?: { data?: { key: string; value: string[] }[] } }
type HubPage = "agenda" | "rooms" | "cameras" | "energy";

// Tizen wraps action_data in a JSON string inside the PAYLOAD values field.
// The launcher can only select a view. It cannot issue commands or open media.
function hubPage(request: HubControl | null): HubPage | null {
  try {
    const data = request && request.appControl && request.appControl.data;
    if (!data) return null;
    for (let i = 0; i < data.length; i++) {
      if (data[i].key !== "PAYLOAD") continue;
      const envelope = JSON.parse(data[i].value[0]);
      const action = typeof envelope.values === "string" ? JSON.parse(envelope.values) : envelope.values || envelope;
      const page = action.page;
      if (page === "agenda" || page === "rooms" || page === "cameras" || page === "energy") return page;
    }
  } catch (_) { /* Ignore malformed or non-dashboard launcher requests. */ }
  return null;
}
