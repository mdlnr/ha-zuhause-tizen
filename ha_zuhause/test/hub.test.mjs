import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { hubPreview, hubImage } from "../scripts/hub.mjs";
import ts from "typescript";

test("Smart Hub tiles link only to dashboard views using the Samsung payload wrapper", async () => {
  const source = await readFile(new URL("../src/hub.ts", import.meta.url), "utf8");
  const parse = vm.runInNewContext(ts.transpile(source, { target: ts.ScriptTarget.ES5 }) + "\nhubPage");
  const control = value => ({ appControl:{ data:[{ key:"PAYLOAD", value:[value] }] } });
  const origin = "http://192.0.2.10:8766";
  const tiles = hubPreview(origin).sections[0].tiles;
  assert.equal(tiles.length,4);
  for (const tile of tiles) {
    const page = parse(control(JSON.stringify({ values: tile.action_data })));
    assert.ok(page);
    assert.equal(tile.image_url, origin + "/hub/" + page + ".jpg");
    const file = hubImage(new URL(tile.image_url).pathname);
    const bytes = await readFile(new URL("../scripts/hub/" + file, import.meta.url));
    assert.ok(bytes.length > 100 && bytes.length < 360000);
    assert.equal(bytes.readUInt16BE(0),0xffd8);
  }
  assert.equal(parse(null),null);
  assert.equal(parse(control("bad")),null);
  assert.equal(parse(control(JSON.stringify({values:'{"page":"settings"}'}))),null);
  assert.equal(hubImage("/hub/../config.jpg"),null);
});
