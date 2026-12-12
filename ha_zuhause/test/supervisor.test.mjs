import test from "node:test";
import assert from "node:assert/strict";
import { HomeAssistant } from "../scripts/ha.mjs";

test("Supervisor mode uses its token with the internal WebSocket and streaming proxy", async () => {
  const auth = { supervisorToken: "fixture-supervisor-value" };
  const ha = new HomeAssistant(undefined, auth);
  ha.call = async (type, options) => {
    assert.equal(type, "camera/stream");
    assert.deepEqual(options, { entity_id: "camera.fixture", format: "hls" });
    return { url: "/api/hls/1234abcd/master_playlist.m3u8" };
  };
  const source = await ha.stream("camera.fixture");
  assert.equal(source.base.href, "http://supervisor/core/api/hls/1234abcd/");
  assert.deepEqual(source.headers, { Authorization: "Bearer " + auth.supervisorToken });
  assert.equal(ha.accessToken, auth.supervisorToken);
  assert.equal(ha.refreshToken, undefined);
});

test("OAuth mode passes the verified streaming path without an added credential", async () => {
  const ha = new HomeAssistant("https://ha.example.test");
  ha.call = async () => ({ url: "/api/hls/face5678/master_playlist.m3u8" });
  const source = await ha.stream("camera.fixture");
  assert.equal(source.base.href, "https://ha.example.test/api/hls/face5678/");
  assert.deepEqual(source.headers, {});
  ha.call = async () => ({ url: "//other.example.test/api/hls/1234/master_playlist.m3u8" });
  await assert.rejects(ha.stream("camera.fixture"), /ha_stream_path_invalid/);
});
