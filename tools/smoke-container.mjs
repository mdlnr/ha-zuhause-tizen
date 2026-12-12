import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { setTimeout as pause } from "node:timers/promises";

const base = "http://127.0.0.1:8766";
let ready = false;
for (let i = 0; i < 30; i++) {
  if ((await fetch(base + "/api/health").catch(() => null))?.ok) {
    ready = true;
    break;
  }
  await pause(250);
}
assert.ok(ready, "Relay did not start");
async function api(path, payload, token) {
  const response = await fetch(base + path, {
    method: payload === undefined ? "GET" : "POST",
    headers: {
      ...(payload === undefined ? {} : { "Content-Type": "application/json" }),
      ...(token ? { Authorization: "Bearer " + token } : {})
    },
    body: payload === undefined ? undefined : JSON.stringify(payload)
  });
  assert.equal(response.status, 200, path);
  return response.json();
}

assert.equal((await api("/api/health")).demo, true);
const admin = (await api("/admin/login", { code: process.env.Q6_SETUP_CODE })).token;
const pair = await api("/api/pair", {});
await api("/admin/pair", { code: pair.code }, admin);
const tv = (await api("/api/pair/check", { id: pair.id })).token;
const data = await api("/api/state", undefined, tv);
assert.equal(data.cameras.length, 3);

const stream = await api("/api/stream", { entity: "pattern", requestId: "containersmoke" }, tv);
try {
  const playlist = await (await fetch(base + stream.path)).text();
  assert.match(playlist, /^#EXTM3U\n#EXT-X-VERSION:3\n/);
  execFileSync("/usr/bin/ffmpeg", ["-hide_banner", "-loglevel", "error", "-i", base + stream.path,
    "-frames:v", "25", "-f", "null", "-"], { timeout: 20000 });
} finally {
  await api("/api/stream/stop", { requestId: "containersmoke" }, tv);
}
console.log("Container started, paired and decoded an on-demand HLS stream.");
