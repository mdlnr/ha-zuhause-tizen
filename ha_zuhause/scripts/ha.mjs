import http from "node:http";
import { createHash, randomBytes } from "node:crypto";

export function listen(server, port, host) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, resolve);
  });
}

export class HomeAssistant {
  states = new Map();
  devices = new Map();
  entities = new Map();
  areas = new Map();
  areaRegistry = new Map();
  floors = new Map();
  energySources = [];
  ready = false;
  status = "authorization";
  stopped = false;
  nextId = 1;
  pending = new Map();
  eventId = 0;
  registrySubscriptions = new Set();
  visibilityReady = false;
  retry = 2000;
  onStateChange = () => {};

  constructor(origin, { onAuthorization = () => {}, onConnection = () => {}, supervisorToken = "" } = {}) {
    this.supervisorToken = supervisorToken;
    this.origin = new URL(supervisorToken ? "http://supervisor" : origin);
    if (!["http:", "https:"].includes(this.origin.protocol)) throw new Error("HA origin must use HTTP or HTTPS");
    if (supervisorToken) this.accessToken = supervisorToken;
    this.onAuthorization = onAuthorization;
    this.onConnection = onConnection;
  }

  async authorize() {
    this.status = "authorization";
    const verifier = randomBytes(48).toString("base64url");
    const state = randomBytes(32).toString("base64url");
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    const { promise, resolve, reject } = Promise.withResolvers();
    let used = false;
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, "http://127.0.0.1");
      res.setHeader("Referrer-Policy", "no-referrer");
      res.setHeader("Cache-Control", "no-store");
      if (used && url.pathname === "/done") return res.end("Home Assistant ist verbunden. Dieses Fenster kann geschlossen werden.");
      const code = url.searchParams.get("code");
      if (used || url.pathname !== "/callback" || url.searchParams.get("state") !== state || !code) {
        res.statusCode = 400;
        return res.end("Ungültige Anmeldung.");
      }
      used = true;
      resolve(code);
      res.writeHead(303, { Location: "/done" }).end();
    });
    this.authServer = server;
    this.cancelAuth = reject;
    await listen(server, 0, "127.0.0.1");
    this.clientId = "http://127.0.0.1:" + server.address().port + "/";
    const auth = new URL("/auth/authorize", this.origin);
    auth.search = new URLSearchParams({
      response_type: "code", client_id: this.clientId, redirect_uri: this.clientId + "callback",
      state, code_challenge_method: "S256", code_challenge: challenge
    }).toString();
    const timeout = setTimeout(() => reject(new Error("authorization_timeout")), 300000);
    try {
      this.onAuthorization(auth.href);
      const code = await promise;
      await this.exchange({ grant_type: "authorization_code", code, code_verifier: verifier });
    } finally {
      clearTimeout(timeout);
      this.cancelAuth = undefined;
      setTimeout(() => server.close(), 3000).unref();
    }
  }

  async exchange(data) {
    const response = await fetch(new URL("/auth/token", this.origin), {
      method: "POST",
      body: new URLSearchParams({ client_id: this.clientId, ...data }),
      redirect: "error", signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) throw new Error("token_exchange_failed");
    const tokens = await response.json();
    this.accessToken = tokens.access_token;
    this.refreshToken = tokens.refresh_token || this.refreshToken;
    this.expiresAt = Date.now() + (Number(tokens.expires_in) || 1800) * 1000;
  }

  async start() {
    if (this.starting || this.ready || this.stopped) return;
    this.starting = true;
    try {
      if (!this.supervisorToken && !this.refreshToken) await this.authorize();
      await this.connect();
    } finally {
      this.starting = false;
    }
  }

  async connect() {
    if (this.stopped || this.socket) return;
    this.status = "connecting";
    try {
      if (!this.supervisorToken && Date.now() > this.expiresAt - 30000) {
        await this.exchange({ grant_type: "refresh_token", refresh_token: this.refreshToken });
      }
      if (this.stopped) return;
      const endpoint = new URL(this.supervisorToken ? "/core/websocket" : "/api/websocket", this.origin);
      endpoint.protocol = this.origin.protocol === "https:" ? "wss:" : "ws:";
      const socket = new WebSocket(endpoint);
      this.socket = socket;
      const timer = setTimeout(() => socket.close(), 25000);
      let authenticated = false;
      socket.addEventListener("message", event => {
        let m;
        try { m = JSON.parse(event.data); } catch { socket.close(); return; }
        if (m.type === "auth_required") socket.send(JSON.stringify({ type: "auth", access_token: this.accessToken }));
        if (m.type === "auth_invalid") {
          this.expiresAt = 0;
          socket.close();
        }
        if (m.type === "auth_ok" && !authenticated) {
          authenticated = true;
          clearTimeout(timer);
          this.bootstrap().catch(() => socket.close());
        }
        if (m.type === "result") {
          const request = this.pending.get(m.id);
          if (!request) return;
          clearTimeout(request.timer);
          this.pending.delete(m.id);
          if (m.success) request.resolve(m.result);
          else request.reject(new Error(m.error?.code || "ha_command_failed"));
        }
        if (m.type === "event" && m.id === this.eventId) this.receive(m.event?.data);
        if (m.type === "event" && this.registrySubscriptions.has(m.id)) {
          clearTimeout(this.registryTimer);
          this.registryTimer = setTimeout(() => this.refreshRegistries(), 1500);
        }
      });
      socket.addEventListener("close", () => {
        clearTimeout(timer);
        clearTimeout(this.registryTimer);
        this.registrySubscriptions.clear();
        this.socket = undefined;
        this.ready = false;
        this.status = "offline";
        for (const p of this.pending.values()) {
          clearTimeout(p.timer);
          p.reject(new Error("ha_disconnected"));
        }
        this.pending.clear();
        this.reconnect();
      });
      socket.addEventListener("error", () => socket.close());
    } catch (error) {
      this.status = "offline";
      this.reconnect();
    }
  }

  reconnect() {
    if (this.stopped) return;
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => this.connect(), this.retry);
    this.retry = Math.min(this.retry * 2, 30000);
  }

  call(type, args = {}, timeout = 12000) {
    if (this.socket?.readyState !== WebSocket.OPEN) return Promise.reject(new Error("ha_offline"));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("ha_timeout"));
      }, timeout);
      this.pending.set(id, { resolve, reject, timer });
      this.socket.send(JSON.stringify({ ...args, type, id }));
    });
  }

  async refreshRegistries() {
    const socket = this.socket;
    const generation = this.registryGeneration = (this.registryGeneration || 0) + 1;
    const list = (name, key, value, previous) => this.call("config/" + name + "_registry/list")
      .then(rows => new Map(rows.map(row => [row[key], value(row)])))
      .catch(() => name === "entity" || name === "device" ? null : previous);
    const [areas, floors, entities, devices] = await Promise.all([
      list("area", "area_id", row => row, this.areaRegistry),
      list("floor", "floor_id", row => row, this.floors),
      list("entity", "entity_id", row => row, this.entities),
      list("device", "id", row => row, this.devices)
    ]);
    if (socket !== this.socket || generation !== this.registryGeneration) return;
    this.areaRegistry = areas;
    this.areas = new Map(Array.from(areas, ([id, row]) => [id, row.name]));
    this.floors = floors;
    // Never interpret a failed registry read as permission to show every state.
    this.visibilityReady = !!(entities && devices);
    if (entities) this.entities = entities;
    if (devices) this.devices = devices;
    if (!this.visibilityReady && socket) {
      clearTimeout(this.registryTimer);
      this.registryTimer = setTimeout(() => this.refreshRegistries(), 10000);
    }
    if (this.ready) this.onRegistryChange?.();
  }

  async bootstrap() {
    const queued = [];
    this.eventQueue = queued;
    this.eventId = this.nextId;
    await this.call("subscribe_events", { event_type: "state_changed" });
    for (const name of ["area", "floor", "entity", "device"]) {
      const id = this.nextId;
      this.registrySubscriptions.add(id);
      this.call("subscribe_events", { event_type: name + "_registry_updated" })
        .catch(() => this.registrySubscriptions.delete(id));
    }
    const [states, energy, settings] = await Promise.all([
      this.call("get_states"),
      this.call("energy/get_prefs").catch(() => null),
      this.call("get_config").catch(() => null),
      this.refreshRegistries()
    ]);
    this.states = new Map(states.map(e => [e.entity_id, e]));
    this.zone = settings?.time_zone;
    this.energySources = energy?.energy_sources || [];
    this.eventQueue = undefined;
    for (const data of queued) this.apply(data, false);
    this.retry = 2000;
    this.status = "connected";
    this.ready = true;
    this.onConnection();
  }

  receive(data) {
    if (this.eventQueue) this.eventQueue.push(data);
    else this.apply(data, true);
  }

  apply(data, emit) {
    if (!data?.entity_id) return;
    if (data.new_state) this.states.set(data.entity_id, data.new_state);
    else this.states.delete(data.entity_id);
    if (emit) this.onStateChange(data);
  }

  async stream(entityId) {
    const result = await this.call("camera/stream", { entity_id: entityId, format: "hls" }, 49000);
    if (!/^\/api\/hls\/[a-f0-9]+\/(master_)?playlist\.m3u8$/.test(result?.url || "")) {
      throw new Error("ha_stream_path_invalid");
    }
    const path = (this.supervisorToken ? "/core" : "") + result.url;
    return {
      base: new URL(".", new URL(path, this.origin)),
      headers: this.supervisorToken ? { Authorization: "Bearer " + this.supervisorToken } : {}
    };
  }

  async stop() {
    this.stopped = true;
    this.cancelAuth?.(new Error("shutdown"));
    this.authServer?.closeAllConnections();
    this.authServer?.close();
    clearTimeout(this.reconnectTimer);
    this.socket?.close();
    if (this.refreshToken) {
      const response = await fetch(new URL("/auth/revoke", this.origin), {
        method: "POST",
        body: new URLSearchParams({ token: this.refreshToken }),
        redirect: "error", signal: AbortSignal.timeout(5000)
      });
      if (!response.ok) throw new Error("ha_revoke_failed");
    }
  }
}
