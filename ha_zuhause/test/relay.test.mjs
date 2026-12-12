import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { spawn, execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import ffmpeg from "ffmpeg-static";

test("demo HTTP and HLS integration", { skip: !process.env.Q6_NETWORK_TEST, timeout: 50000 }, async () => {
  const local = "http://127.0.0.1:18794";
  const directory = await mkdtemp(join(tmpdir(), "q6-relay-test-"));
  const child = spawn(process.execPath, ["scripts/server.mjs", "--demo"], {
    cwd: new URL("..", import.meta.url),
    env: { ...process.env, Q6_PORT:"18794", Q6_CONFIG:join(directory,"config.json"), Q6_SETUP_CODE:"224466", Q6_ALLOW_LAN_SETUP:"0" }
  });
  const done = once(child, "close");
  try {
    let ready = false;
    for (let i=0; i<30; i++) {
      if ((await fetch(local+"/api/health", {signal: AbortSignal.timeout(750)}).catch(()=>null))?.ok) { ready=true; break; }
      await pause(100);
    }
    assert.ok(ready);
    async function req(path, payload, token, status = 200) {
      const r = await fetch(local + path, {
        method: payload === undefined ? "GET" : "POST",
        headers: {...(payload === undefined ? {} : {"Content-Type":"application/json"}),
          ...(token ? {Authorization:"Bearer " + token} : {})},
        body: payload === undefined ? undefined : JSON.stringify(payload),
        signal: AbortSignal.timeout(path === "/api/stream" ? 35000 : 5000)
      });
      assert.equal(r.status, status);
      return r.json();
    }
    assert.equal((await fetch(local+"/preview/")).status, 200);
    assert.equal((await fetch(local+"/setup")).status, 200);
    const probe = await fetch(local+"/hub/preview.json", {method:"HEAD", headers:{Origin:"null"}});
    assert.equal(probe.status,200);
    assert.ok(Number(probe.headers.get("content-length")) > 100);
    assert.equal(await probe.text(),"");
    const hub = await req("/hub/preview.json");
    assert.deepEqual(await req("/hub/preview-1.7.0.json"),hub);
    await req("/hub/preview-secret.json",undefined,"",404);
    for (const tile of hub.sections[0].tiles) {
      assert.equal(new URL(tile.image_url).origin, local);
      const thumb = await fetch(tile.image_url);
      assert.equal(thumb.headers.get("content-type"),"image/jpeg");
      assert.ok((await thumb.arrayBuffer()).byteLength > 0);
    }
    await req("/hub/private.jpg", undefined, "", 404);
    const preflight = await fetch(local+"/api/state", {method:"OPTIONS",headers:{Origin:"null"}});
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get("access-control-allow-origin"), "null");
    await req("/api/state", undefined, "", 401);
    const p = await req("/api/pair", {});
    assert.equal((await req("/api/pair/check", {id:p.id})).pending, true);
    const admin = (await req("/admin/login",{code:"224466"})).token;
    const setup = await req("/admin/config", undefined, admin);
    assert.ok(setup.catalog.some(e => e.domain === "calendar"));
    await req("/admin/config", { ...setup.config, homeArea: "bed", calendars: ["calendar.demo_ben"] }, admin);
    await req("/admin/pair",{code:p.code},admin);
    const tv = (await req("/api/pair/check",{id:p.id})).token;
    const initial = await req("/api/state",undefined,tv);
    assert.equal(initial.homeArea, "bed");
    assert.equal(initial.inventory, undefined);
    await req("/api/state?devices=1", undefined, "", 401);
    const directory = await req("/api/state?devices=1", undefined, tv);
    assert.ok(setup.deviceCount > initial.controls.length);
    assert.equal(directory.inventory.devices.length, setup.deviceCount);
    assert.ok(directory.inventory.standalone.includes("light.demo_flur"));
    assert.deepEqual(initial.agenda.items.map(e => e.label), ["Ben"]);
    assert.equal(initial.cameras.length,3);
    assert.equal(initial.energy.electricity.days.length,7);
    await req("/api/action", {id:"light.demo_flur",action:"turn_on"}, tv, 409);
    await req("/api/action", {id:"light.demo_wohnzimmer",action:"brightness",value:55}, tv);
    const dimmed = await req("/api/state",undefined,tv);
    assert.equal(dimmed.controls.find(e=>e.id==="light.demo_wohnzimmer").brightness,55);
    await req("/api/action", {id:"light.demo_wohnzimmer",action:"turn_off"}, tv);
    const s = await req("/api/state",undefined,tv);
    assert.equal(s.controls.find(e=>e.id==="light.demo_wohnzimmer").state,"off");
    const {path} = await req("/api/stream",{entity:"camera.demo_wohnzimmer",requestId:"demotest"},tv);
    const playlist = await (await fetch(local+path)).text();
    assert.match(playlist, /^#EXTM3U\n#EXT-X-VERSION:3\n/);
    execFileSync(ffmpeg, ["-hide_banner","-loglevel","error","-i",local+path,"-frames:v","25","-f","null","-"], {timeout:12000});
    await req("/api/stream/stop",{requestId:"demotest"},tv);
    assert.equal((await fetch(local+path)).status,401);
  } finally {
    child.kill("SIGTERM");
    const exited = await Promise.race([done.then(() => true), pause(4000, false, {ref:false})]);
    if (!exited) {
      child.kill("SIGKILL");
      await done;
    }
    await rm(directory,{force:true,recursive:true});
  }
});
