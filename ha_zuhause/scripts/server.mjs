import http from "node:http";
import { randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { readFile, writeFile, rename } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { HomeAssistant, listen } from "./ha.mjs";
import { HlsMedia } from "./media.mjs";
import { asEntity, catalog, entityVisible, inactiveSelections, energyIds, cameras, configuration, controlAction, energyData, registeredFloors, registeredRooms, snapshot } from "./model.mjs";
import { hubPreview, hubImage } from "./hub.mjs";
import { fetchAgenda } from "./agenda.mjs";
import { demoAssistant, demoEnergy, demoAgenda, demoConfig } from "./demo.mjs";

const project = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const demo = process.argv.includes("--demo");
const relayHost = process.env.Q6_RELAY_HOST || process.env.Q6_MAC_IP || "127.0.0.1";
const tv = process.env.Q6_TV_IP || "";
const setupIp = process.env.Q6_SETUP_IP || "";
const port = Number(process.env.Q6_PORT || 8766);
const advertisedPort = Number(process.env.Q6_ADVERTISED_PORT || port);
const haOrigin = process.env.Q6_HA_ORIGIN;
const supervisorToken = demo ? "" : (process.env.SUPERVISOR_TOKEN || "");
if (!demo && !supervisorToken && !haOrigin) throw new Error("Set Q6_HA_ORIGIN to your Home Assistant URL.");
const configFile = process.env.Q6_CONFIG || resolve(project, "dashboard-config.json");
const zone = process.env.Q6_TIME_ZONE || process.env.TZ || "UTC";
const lanSetup = process.env.Q6_ALLOW_LAN_SETUP === "1";
const secret = () => randomBytes(32).toString("base64url");
const pin = () => String(randomInt(100000, 1000000));
const setupCode = process.env.Q6_SETUP_CODE || pin();
let adminKey = secret();
let tvKey = secret();
let pair;
let bell;
let energy = null;
let energyRequest = 0;
let energySourcesKey = "";
let shuttingDown = false;
let loginAttempts = 0;
let retryAt = 0;
let config;
try {
  config = configuration(JSON.parse(await readFile(configFile, "utf8")));
} catch (error) {
  if (error.code !== "ENOENT") throw error;
  config = configuration(demo ? demoConfig : null);
}

const authorization = [];
const home = demo ? demoAssistant() : new HomeAssistant(haOrigin, {
  supervisorToken,
  onAuthorization: url => {
    authorization.splice(0, authorization.length, url);
    console.log("Home Assistant im Browser autorisieren:\n" + url);
  },
  onConnection: () => {
    authorization.length = 0;
    console.log("Home Assistant verbunden. " + catalog(home).length + " aktive, sichtbare Einträge.");
    energy = agenda = null;
    clearInactiveMedia();
    refreshEnergy();
    refreshAgenda();
  }
});
const media = new HlsMedia(port, home);

async function refreshEnergy() {
  if (!home.ready) return;
  const generation = ++energyRequest;
  energySourcesKey = JSON.stringify(energyIds(config, home.energySources || [], home));
  try {
    const result = demo ? demoEnergy() : await energyData(home, config, new Date(), home.zone || zone);
    if (generation === energyRequest) energy = result;
  } catch {
    if (generation === energyRequest) energy = null;
  }
}
const energyTimer = setInterval(refreshEnergy, 300000);
energyTimer.unref();
let agenda = null;
let agendaRequest = 0;
let calendarSourcesKey = "";
const calendarKey = () => config.calendars.filter(id => entityVisible(home, id)).join(",");
async function refreshAgenda() {
  const generation = ++agendaRequest;
  calendarSourcesKey = calendarKey();
  if (!home.ready || !config.calendars.length) {
    agenda = { status: "disabled", items: [] };
    return;
  }
  try {
    const result = demo ? demoAgenda(config) : await fetchAgenda(home, config.calendars, new Date(), home.zone || zone);
    if (generation === agendaRequest) agenda = result;
  } catch {
    if (generation === agendaRequest) agenda = { status: "error", items: [] };
  }
}
const agendaTimer = setInterval(refreshAgenda, 60000);
agendaTimer.unref();
if (demo) await Promise.all([refreshEnergy(), refreshAgenda()]);

// Do not retain calendar events, energy history or streams after a source disappears.
function clearInactiveMedia() {
  const stream = media.active?.entity;
  if (stream && stream !== "pattern" && !entityVisible(home, stream)) media.stop();
  if (bell && (!entityVisible(home, config.doorbellEntity) || !entityVisible(home, bell.cameraId))) bell = null;
}
function refreshVisibility() {
  clearInactiveMedia();
  if (calendarSourcesKey !== calendarKey()) {
    agenda = null;
    refreshAgenda();
  }
  if (energySourcesKey !== JSON.stringify(energyIds(config, home.energySources, home))) {
    energy = null;
    refreshEnergy();
  }
}
home.onRegistryChange = refreshVisibility;
home.onStateChange = ({ entity_id, old_state, new_state }) => {
  if (entityVisible(home, entity_id, old_state ?? null) !== entityVisible(home, entity_id, new_state ?? null)) {
    refreshVisibility();
  }
  if (entity_id !== config.doorbellEntity || !config.doorbellCamera || !old_state || !new_state) return;
  if (!entityVisible(home, entity_id) || !entityVisible(home, config.doorbellCamera)) return;
  const before = old_state.state;
  const after = new_state.state;
  if (before === after || ["unknown", "unavailable"].includes(before) || ["unknown", "unavailable"].includes(after)) return;
  if (entity_id.startsWith("binary_sensor.") && after !== "on") return;
  if (entity_id.startsWith("event.") && !Number.isFinite(Date.parse(after))) return;
  bell = { id: secret(), at: Date.now(), cameraId: config.doorbellCamera, seconds: config.doorbellSeconds };
};

function json(res, code, data) {
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(data));
}

function same(value, expected) {
  if (typeof value !== "string" || value.length !== expected.length) return false;
  const left = Buffer.from(value);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

async function body(req) {
  if (!/^application\/json(?:;|$)/i.test(req.headers["content-type"] || "")) {
    const error = new Error("json_required"); error.httpStatus = 415; throw error;
  }
  let size = 0;
  let data = "";
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 65536) {
      const error = new Error("request_too_large"); error.httpStatus = 413; throw error;
    }
    data += chunk.toString();
  }
  try {
    const value = JSON.parse(data);
    if (!value || Array.isArray(value) || typeof value !== "object") throw new Error();
    return value;
  } catch {
    const error = new Error("invalid_json"); error.httpStatus = 400; throw error;
  }
}

async function staticFile(res, base, name) {
  const values = { html: "text/html; charset=utf-8", js: "application/javascript; charset=utf-8", css: "text/css; charset=utf-8", jpg: "image/jpeg", png: "image/png", svg: "image/svg+xml", woff2: "font/woff2" };
  const bytes = await readFile(resolve(project, base, name));
  res.writeHead(200, {
    "Content-Type": values[name.split(".").at(-1)], "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff"
  });
  res.end(bytes);
}

function launchAuth() {
  if (demo || home.starting || home.ready || home.refreshToken) return;
  home.start().catch(() => {
    home.status = "authorization_expired";
    authorization.length = 0;
    if (!shuttingDown) console.log(supervisorToken ? "Verbindung zum Home Assistant Supervisor fehlgeschlagen." :
      "HA-Anmeldung beendet. Bei Bedarf über die Einrichtungsseite neu anfordern.");
  });
}

const server = http.createServer(async (req, res) => {
  const remote = req.socket.remoteAddress;
  const local = remote === "127.0.0.1";
  const tvPeer = remote === tv;
  const expectedHosts = [relayHost + ":" + advertisedPort, "127.0.0.1:" + port, "localhost:" + port];
  if (advertisedPort === 80) expectedHosts.push(relayHost);
  if (!expectedHosts.includes(req.headers.host)) return json(res, 403, { error: "host_denied" });
  const url = new URL(req.url, "http://localhost");
  const path = url.pathname;
  const method = req.method;
  const origin = req.headers.origin;
  const own = origin === "http://" + req.headers.host;
  const hubManifest = /^\/hub\/preview(?:-\d+\.\d+\.\d+)?\.json$/.test(path);
  const hubRequest = (local || tvPeer) && path.startsWith("/hub/") && ["HEAD", "GET", "OPTIONS"].includes(method);
  if (hubRequest) {
    if (tvPeer) console.log("TV Smart Hub: " + method + " " + (hubImage(path) || (hubManifest ? "manifest" : "other")));
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
    if (method === "OPTIONS") return res.writeHead(204).end();
  }
  const widget = origin === "null" || origin === "file://";
  const token = (req.headers.authorization || "").replace(/^Bearer /, "");
  const adminSurface = local || (lanSetup && !!setupIp && remote === setupIp);
  if (widget && (tvPeer || local) && path.startsWith("/api/")) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    if (method === "OPTIONS") return res.writeHead(204).end();
  }
  if (origin && !own && !hubRequest && !(widget && path.startsWith("/api/") && (tvPeer || local))) {
    return json(res, 403, { error: "origin_denied" });
  }
  try {
    if (hubRequest) {
      const file = hubImage(path);
      if (!hubManifest && !file) return json(res, 404, { error: "not_found" });
      const bytes = file ? await readFile(resolve(project, "scripts/hub", file))
        : Buffer.from(JSON.stringify(hubPreview("http://" + req.headers.host)));
      res.writeHead(200, {
        "Content-Type": file ? "image/jpeg" : "application/json",
        "Content-Length": bytes.length, "Cache-Control": "private, max-age=600"
      });
      return res.end(method === "HEAD" ? undefined : bytes);
    }
    if ((local || tvPeer) && method === "GET" && await media.serve(path, local, res)) return;
    if (adminSurface && method === "GET" && /^\/(setup|setup\.css|setup\.js)$/.test(path)) {
      return await staticFile(res, "scripts", path === "/setup" ? "setup.html" : path.slice(1));
    }
    if (local && method === "GET" && /^\/preview\/hub\/(agenda|rooms|cameras|energy)\.jpg$/.test(path)) {
      return await staticFile(res, "scripts/hub", path.slice(13));
    }
    if (local && method === "GET" && /^\/preview\/(|index\.html|style\.css|app\.js|relay-config\.js|icon\.png|house\.png|assets\/[a-z0-9-]+\.(svg|woff2))$/.test(path)) {
      return await staticFile(res, "web", path.slice(9) || "index.html");
    }
    if (adminSurface && method === "POST" && path === "/admin/login") {
      if (Date.now() < retryAt) return json(res, 429, { error: "try_later" });
      if (!same((await body(req)).code, setupCode)) {
        loginAttempts++;
        if (loginAttempts >= 5) { retryAt = Date.now() + 60000; loginAttempts = 0; }
        return json(res, 401, { error: "invalid_setup_code" });
      }
      loginAttempts = 0;
      return json(res, 200, { token: adminKey });
    }
    if (path.startsWith("/admin/")) {
      if (!adminSurface || !same(token, adminKey)) return json(res, 401, { error: "setup_login_required" });
      if (method === "GET" && path === "/admin/config") {
        const devices = snapshot(home, config, null, null, null, true).inventory.devices;
        return json(res, 200, { config, catalog: catalog(home), deviceCount: devices.length,
          registryCount: home.devices.size,
          disabledSelections: inactiveSelections(home, config),
          areas: registeredRooms(home), floors: registeredFloors(home),
          agendaStatus: agenda?.status, appointmentCount: agenda?.items.length, status: home.status, auth: local ? authorization[0] : null, tvPaired: !!pair?.approved });
      }
      if (method === "POST" && path === "/admin/config") {
        const updated = configuration(await body(req));
        if (!demo) {
          const temporary = configFile + ".tmp";
          await writeFile(temporary, JSON.stringify(updated, null, 2) + "\n", { mode: 0o600 });
          await rename(temporary, configFile);
        }
        config = updated;
        agenda = null;
        refreshAgenda();
        bell = null;
        refreshEnergy();
        return json(res, 200, { saved: true });
      }
      if (method === "POST" && path === "/admin/authorize" && local) {
        launchAuth();
        return json(res, 202, { accepted: true });
      }
      if (method === "POST" && path === "/admin/pair") {
        const { code } = await body(req);
        if (!pair || pair.expires < Date.now() || !same(code, pair.code)) return json(res, 400, { error: "invalid_tv_code" });
        tvKey = secret();
        pair.approved = true;
        return json(res, 200, { paired: true });
      }
    }
    if (!local && !tvPeer) return json(res, 403, { error: "client_denied" });
    if (method === "GET" && path === "/api/health") return json(res, 200, { status: home.status, demo });
    if (method === "POST" && path === "/api/pair") {
      if (tvPeer) console.log("TV: Kopplung angefordert");
      if (!pair || pair.expires < Date.now() || pair.approved) pair = { id: secret(), code: pin(), expires: Date.now() + 300000 };
      return json(res, 200, { id: pair.id, code: pair.code });
    }
    if (method === "POST" && path === "/api/pair/check") {
      const { id } = await body(req);
      if (!pair || pair.expires < Date.now() || !same(id, pair.id)) return json(res, 404, { error: "pair_expired" });
      return json(res, 200, pair.approved ? { token: tvKey } : { pending: true });
    }
    if (!same(token, tvKey)) return json(res, 401, { error: "tv_pairing_required" });

    if (method === "GET" && path === "/api/state") {
      if (tvPeer && pair?.approved && !pair.received) {
        pair.received = true;
        console.log("TV: gekoppelt, erster Dashboard-Abruf (" + home.status + ")");
      }
      const data = snapshot(home, config, energy, bell, agenda, url.searchParams.get("devices") === "1");
      if (tvPeer && pair && home.ready && agenda && pair.reported !== agenda.status) {
        pair.reported = agenda.status;
        console.log("TV: areas=" + data.areas.length + " calendar=" + agenda.status + " appointments=" + agenda.items.length);
      }
      return json(res, 200, data);
    }
    if (method === "POST" && path === "/api/action") {
      const action = controlAction(home, config.controls, await body(req));
      if (!action) return json(res, 409, { error: "action_unavailable" });
      await home.call("call_service", action);
      return json(res, 200, { applied: true });
    }
    if (method === "POST" && path === "/api/stream") {
      const { entity, requestId } = await body(req);
      if (typeof requestId !== "string" || !/^[a-z0-9]{6,80}$/.test(requestId)) return json(res, 400, { error: "invalid_request_id" });
      const e = asEntity(home.states.get(entity), home);
      const camera = e && e.available && (cameras([e], config).length || config.doorbellCamera === entity);
      if (entity !== "pattern" && (!home.ready || !camera)) return json(res, 409, { error: "camera_unavailable" });
      return json(res, 200, await media.open(demo ? "pattern" : entity, requestId));
    }
    if (method === "POST" && path === "/api/stream/stop") {
      const { requestId } = await body(req);
      if (requestId) await media.stop(requestId);
      return json(res, 200, { stopped: true });
    }
    return json(res, 404, { error: "not_found" });
  } catch (error) {
    if (res.headersSent) return res.destroy();
    return json(res, error.httpStatus || (error.code === "ENOENT" ? 404 : 502), { error: "request_failed" });
  }
});
server.requestTimeout = 90000;
server.headersTimeout = 10000;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  clearInterval(energyTimer);
  clearInterval(agendaTimer);
  server.closeAllConnections();
  server.close();
  await Promise.allSettled([media.stop(), home.stop()]);
}
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
await listen(server, port, demo ? "127.0.0.1" : "0.0.0.0");
console.log("Einrichtung: http://" + (lanSetup && setupIp ? relayHost + ":" + advertisedPort : "127.0.0.1:" + port) + "/setup");
console.log("Einrichtungscode: " + setupCode);
if (demo) console.log("Vorschau: http://127.0.0.1:" + port + "/preview/");
launchAuth();
