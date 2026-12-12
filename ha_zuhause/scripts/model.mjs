import icons from "@mdi/js";
import { createHash } from "node:crypto";

const entityPattern = /^[a-z0-9_]+\.[a-z0-9_]+$/;
const statisticPattern = /^[a-z0-9_]+[.:][a-z0-9_]+$/;
const cleanText = (value, limit = 100) => typeof value === "string" ? value.trim().slice(0, limit) : "";

export const supportedControls = new Set(["light", "switch", "fan", "climate", "media_player"]);
const emptyConfig = {
  title: "Zuhause", favorites: [], heating: [], cameras: [], controls: [],
  electricity: "", gas: "", doorbellEntity: "", doorbellCamera: "", doorbellSeconds: 30
};

export function configuration(input) {
  input = input && typeof input === "object" ? input : {};
  const ids = (key, predicate = () => true) => Array.isArray(input[key])
    ? [...new Set(input[key].filter(id => typeof id === "string" && entityPattern.test(id) && predicate(id)))].slice(0, 100)
    : [];
  const entity = (key, valid) => typeof input[key] === "string" && entityPattern.test(input[key]) && valid(input[key])
    ? input[key] : "";
  const number = Number(input.doorbellSeconds);
  return {
    ...emptyConfig,
    title: cleanText(input.title, 44) || emptyConfig.title,
    homeArea: cleanText(input.homeArea, 100),
    calendars: ids("calendars", id => id.startsWith("calendar.")).slice(0, 12),
    favorites: ids("favorites", id => !id.startsWith("calendar.")),
    heating: ids("heating"),
    cameras: ids("cameras", id => id.startsWith("camera.")),
    controls: ids("controls", id => supportedControls.has(id.split(".")[0])),
    electricity: statisticPattern.test(input.electricity || "") ? input.electricity : "",
    gas: statisticPattern.test(input.gas || "") ? input.gas : "",
    doorbellEntity: entity("doorbellEntity", id => /^(binary_sensor|event)\./.test(id)),
    doorbellCamera: entity("doorbellCamera", id => id.startsWith("camera.")),
    doorbellSeconds: Number.isFinite(number) ? Math.min(120, Math.max(10, Math.round(number))) : 30
  };
}

function excluded(entry) {
  return !!(entry?.disabled_by || entry?.hidden_by || entry?.disabled === true ||
    entry?.hidden === true || entry?.visible === false);
}

// Off, idle, closed and numeric zero are valid states. Entities created without
// a registry entry can still be active (for example, dynamically added sensors).
export function entityVisible(ha, id, state = ha.states.get(id)) {
  if (ha.visibilityReady === false || !state || typeof state.state !== "string" ||
      !state.state.trim() || ["unavailable", "unknown"].includes(state.state) ||
      state.attributes?.restored === true || state.attributes?.hidden === true) return false;
  const entry = ha.entities.get(id);
  return !excluded(entry) && !excluded(ha.devices.get(entry?.device_id));
}

// External recorder statistics use a colon and have no corresponding HA state.
function sourceVisible(ha, id) {
  return id.includes(":") || entityVisible(ha, id);
}

export function inactiveSelections(ha, config) {
  const ids = [...config.calendars, ...config.favorites, ...config.heating, ...config.cameras,
    ...config.controls, config.doorbellEntity, config.doorbellCamera, config.electricity, config.gas];
  return [...new Set(ids.filter(id => id && !sourceVisible(ha, id)))];
}

export function asEntity(state, ha) {
  if (!state?.entity_id || !entityPattern.test(state.entity_id)) return null;
  const id = state.entity_id;
  if (!entityVisible(ha, id, state)) return null;
  const domain = id.split(".")[0];
  const a = state.attributes || {};
  const registry = ha.entities.get(id);
  const dev = ha.devices.get(registry?.device_id);
  const measure = Number(state.state);
  const numeric = state.state !== "" && Number.isFinite(measure) ? measure : null;
  const current = domain === "weather" && Number.isFinite(a.temperature) ? a.temperature :
    domain === "climate" && Number.isFinite(a.current_temperature) ? a.current_temperature : null;
  const setpoint = domain === "climate" && Number.isFinite(a.temperature) ? a.temperature : null;
  const binary = ["binary_sensor", "event"].includes(domain);
  const dimmable = domain === "light" && (Array.isArray(a.supported_color_modes)
    ? a.supported_color_modes.some(mode => ["brightness","color_temp","hs","rgb","rgbw","rgbww","xy","white"].includes(mode))
    : Number.isFinite(a.brightness));
  return {
    id, domain, name: cleanText(registry?.name || a.friendly_name || id.split(".")[1].replace(/_/g, " ")),
    areaId: cleanText(registry?.area_id || dev?.area_id),
    area: cleanText(ha.areas.get(registry?.area_id || dev?.area_id)),
    state: cleanText(state.state, 88),
    available: true, numeric,
    unit: cleanText(a.unit_of_measurement || a.temperature_unit, 15),
    kind: cleanText(a.device_class, 24),
    platform: cleanText(registry?.platform, 24),
    current, setpoint,
    ...(dimmable && { dimmable, brightness: state.state === "off" ? 0 :
      Number.isFinite(a.brightness) ? Math.max(1, Math.min(100, Math.round(a.brightness * 100 / 255))) : null }),
    ...(domain === "climate" && { min: a.min_temp ?? 5, max: a.max_temp ?? 30,
      step: a.target_temp_step > 0 && Number.isFinite(a.target_temp_step) ? a.target_temp_step : 0.5 }),
    hvac: cleanText(a.hvac_action, 20),
    features: Number(a.supported_features) || 0,
    battery: /aqara.*g4|türklingel|doorbell/i.test(id + " " + (a.friendly_name || "")),
    autoHeating: domain === "climate" || (domain === "sensor" && numeric !== null && (
      (a.device_class === "temperature" && !/battery|akku|cpu|disk|airflow/i.test(id + " " + a.friendly_name)) || /bsb.?lan|heizkreis|vorlauf|rücklauf|warmwasser/i.test([id, a.friendly_name, registry?.platform].join(" ")))),
    controllable: supportedControls.has(domain) && !binary
  };
}

export function catalog(ha) {
  const relevant = /^(camera|climate|light|switch|fan|media_player|sensor|binary_sensor|weather|event|calendar)\./;
  return Array.from(ha.states.values())
    .filter(state => relevant.test(state.entity_id))
    .map(state => asEntity(state, ha))
    .filter(Boolean)
    .sort((a, b) => a.area.localeCompare(b.area, "de") || a.name.localeCompare(b.name, "de"));
}

export function cameras(entities, config) {
  return entities.filter(e => e.domain === "camera" &&
    (e.id === config.doorbellCamera || (config.cameras.length ? config.cameras.includes(e.id) : (e.features & 2) === 2)));
}

// Resolve only bundled MDI paths. No markup or external icon URLs from HA.
function mdiPath(name) {
  if (typeof name !== "string" || !/^mdi:[a-z0-9-]+$/.test(name)) return "";
  const key = name.replace(/[:-]([a-z0-9])/g, (_, ch) => ch.toUpperCase());
  return icons[key] || "";
}

export function registeredFloors(ha) {
  return Array.from(ha.floors || [], ([floorId, floor]) => {
    const level = Number.isFinite(floor.level) ? floor.level : null;
    const fallback = level === -1 ? "negative-1" : level;
    return { floorId, name: cleanText(floor.name), level,
      iconPath: mdiPath(floor.icon) || mdiPath("mdi:home-floor-" + fallback) || icons.mdiHome };
  }).sort((a,b) => Number(a.level === null) - Number(b.level === null) ||
    b.level - a.level || a.name.localeCompare(b.name, "de", { numeric:true }));
}

export function registeredRooms(ha) {
  return Array.from(ha.areas, ([areaId, area]) => {
    const row = ha.areaRegistry?.get(areaId);
    return { areaId, area, floorId: row?.floor_id || "", iconPath: mdiPath(row?.icon) || icons.mdiDoorOpen };
  }).sort((a,b) => a.area.localeCompare(b.area, "de", { numeric:true }));
}

// Do not forward registry records or arbitrary entity attributes to the TV.
// Only send extra readings for unassigned entities while the directory is open.
function deviceInventory(ha, items) {
  const devices = new Map();
  for (const [key, device] of ha.devices) {
    if (excluded(device)) continue;
    devices.set(key, {
      key: createHash("sha256").update(key).digest("hex").slice(0, 16),
      name: cleanText(device.name_by_user) || cleanText(device.name) || cleanText(device.model) || "Unbenanntes Gerät",
      area: cleanText(ha.areas.get(device.area_id)), ids: []
    });
  }
  const standalone = [];
  for (const item of items) {
    const device = devices.get(ha.entities.get(item.id)?.device_id);
    if (device) device.ids.push(item.id);
    else standalone.push(item.id);
  }
  const sorted = [...devices.values()].filter(d => d.ids.length).sort((a,b) => Number(!a.area) - Number(!b.area) ||
    a.area.localeCompare(b.area, "de") || a.name.localeCompare(b.name, "de", { numeric:true }));
  return { devices: sorted, standalone };
}

export function snapshot(ha, config, energy, bell, agenda = null, includeDevices = false) {
  const all = catalog(ha).filter(e => e.domain !== "calendar");
  const map = new Map(all.map(e => [e.id, e]));
  const select = ids => ids.map(id => map.get(id)).filter(Boolean);
  const heating = config.heating.length ? select(config.heating) : all.filter(e => e.autoHeating)
    .sort((a, b) => Number(b.domain === "climate") - Number(a.domain === "climate"));
  // Keep the selected room usable with an existing heating-only selection.
  const roomTemperature = e => e.areaId === config.homeArea &&
    (e.domain === "climate" && e.current !== null || e.kind === "temperature" && e.numeric !== null);
  if (config.homeArea && !heating.some(roomTemperature)) {
    const extra = all.find(e => e.autoHeating && roomTemperature(e));
    if (extra) heating.push(extra);
  }
  const allLights = all.filter(e => e.domain === "light");
  const lights = allLights.filter(e => !/segment\s*\d+/i.test(e.name));
  const favorites = config.favorites.length ? select(config.favorites) : [
    ...all.filter(e => e.domain === "weather").slice(0, 1),
    ...heating.slice(0, 3),
    ...lights.slice(0, 4)
  ];
  // Room discovery and write permission are independent. Send extra readings
  // only for household device classes, never arbitrary states or camera URLs.
  const controls = config.controls.length ? select(config.controls) : lights;
  const visibleCameras = cameras(all, config);
  const entrance = visibleCameras.some(e => e.id === config.doorbellCamera) ? config.doorbellCamera : "";
  const windows = all.filter(e => e.domain === "binary_sensor" && e.kind === "window");
  const shown = new Set([...heating, ...favorites, ...controls, ...visibleCameras, ...windows].map(e => e.id));
  const readings = all.filter(e => !shown.has(e.id) && (
    supportedControls.has(e.domain) ||
    (e.domain === "sensor" && ["temperature", "humidity", "illuminance", "power", "carbon_dioxide"].includes(e.kind)) ||
    (e.domain === "binary_sensor" && ["door", "opening", "moisture", "motion", "occupancy"].includes(e.kind))
  ));
  const roomReadings = includeDevices ? readings : readings.filter(e => e.areaId);
  const inventory = includeDevices ? deviceInventory(ha, [...all.filter(e => shown.has(e.id)), ...readings]) : undefined;
  return {
    areas: registeredRooms(ha), floors: registeredFloors(ha), roomReadings, inventory,
    title: config.title, status: ha.status, updated: Date.now(),
    cameras: visibleCameras, heating, favorites,
    controls,
    lightSummary: { count: allLights.length, on: allLights.filter(e => e.state === "on").length,
      unavailable: false },
    controlEnabled: config.controls.length > 0 && controls.length > 0,
    homeArea: config.homeArea,
    weather: favorites.find(e => e.domain === "weather") || all.find(e => e.domain === "weather") || null,
    windows,
    entrance, agenda: ha.ready ? agenda : null,
    energy, bell: entrance && entityVisible(ha, config.doorbellEntity) ? bell : null
  };
}

export function controlAction(ha, allowedIds, { id, action, value } = {}) {
  const e = asEntity(ha.states.get(id), ha);
  if (!ha.ready || !e?.available || !allowedIds.includes(id)) return null;
  const params = { domain: e.domain, target: { entity_id: id }, service_data: {} };
  if (["light", "switch", "fan"].includes(e.domain) && ["turn_on", "turn_off"].includes(action)) {
    if (!["on", "off"].includes(e.state)) return null;
    return { ...params, service: action };
  }
  if (action === "brightness" && e.dimmable && ["on","off"].includes(e.state) &&
      Number.isInteger(value) && value >= 1 && value <= 100) {
    return { ...params, service: "turn_on", service_data: { brightness: Math.round(value * 255 / 100) } };
  }
  if (e.domain === "media_player" && action === "play_pause" && (e.features & 1) && (e.features & 16384)) {
    return { ...params, service: "media_play_pause" };
  }
  if (e.domain === "climate" && action === "temperature" && Number.isFinite(value) && e.setpoint !== null && (e.features & 1)) {
    const a = ha.states.get(id).attributes;
    const min = a.min_temp ?? 5;
    const max = a.max_temp ?? 30;
    if (value >= min && value <= max) return { ...params, service: "set_temperature", service_data: { temperature: value } };
  }
  return null;
}

export function energyIds(config, energySources, ha) {
  const byType = type => energySources.filter(source => source.type === type);
  const grid = byType("grid").flatMap(source => (source.flow_from || []).map(flow => flow.stat_energy_from));
  const gas = byType("gas").map(source => source.stat_energy_from);
  const group = (ids, manual) => [...new Set((manual ? [manual] : ids).filter(id => typeof id === "string" && statisticPattern.test(id) && (!ha || sourceVisible(ha, id))))];
  return { electricity: group(grid, config.electricity), gas: group(gas, config.gas) };
}

const dayKey = (date, zone) => new Intl.DateTimeFormat("sv-SE", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(date));

export async function energyData(ha, config, now = new Date(), zone = "Europe/Berlin") {
  const groups = energyIds(config, ha.energySources, ha);
  const empty = { electricity: { unit: "kWh", days: [] }, gas: { unit: "", days: [] } };
  const ids = [...new Set([...groups.electricity, ...groups.gas])];
  if (!ids.length) return empty;
  const today = Date.parse(dayKey(now, zone) + "T12:00:00Z");
  const start = new Date(today - 9 * 86400000);
  const metadata = await ha.call("recorder/get_statistics_metadata", { statistic_ids: ids }).catch(() => []);
  const units = new Map(Array.isArray(metadata) ? metadata.map(e => [e.statistic_id, e.unit_of_measurement]) : []);
  const gasUnit = units.get(groups.gas[0]) || ha.states.get(groups.gas[0])?.attributes?.unit_of_measurement || "m³";
  const values = await ha.call("recorder/statistics_during_period", {
    statistic_ids: ids, period: "day", start_time: start.toISOString(),
    end_time: now.toISOString(), types: ["change"], units: { energy: "kWh", volume: "m³" }
  });
  const result = {};
  for (const [kind, sources] of Object.entries(groups)) {
    const expected = kind === "electricity" ? "kWh" : gasUnit;
    const unit = /^(ft³|CCF|MCF|L|m³)$/i.test(expected) ? "m³" : /^(Wh|kWh|MWh|GWh)$/i.test(expected) ? "kWh" : expected;
    const byId = new Map(sources.map(id => [
      id, new Map((values?.[id] || []).filter(row => Number.isFinite(row.change) && row.change >= 0)
        .map(row => [dayKey(row.start, zone), row.change]))
    ]));
    const days = sources.length ? Array.from({ length: 7 }, (_, index) => {
      const key = new Date(today - (6 - index) * 86400000).toISOString().slice(0, 10);
      const samples = sources.map(id => byId.get(id).get(key));
      return { label: key.slice(5).split("-").reverse().join("."), value: samples.every(Number.isFinite)
        ? samples.reduce((sum, val) => sum + val, 0) : null };
    }) : [];
    result[kind] = { unit, days };
  }
  return result;
}
