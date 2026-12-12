import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { parse } from "acorn";
import { asEntity, cameras, catalog, configuration, controlAction, energyData, energyIds, snapshot } from "../scripts/model.mjs";
import { demoAssistant } from "../scripts/demo.mjs";

test("the TV bundle parses as ECMAScript 5", async () => {
  const bundle = await readFile(new URL("../web/app.js", import.meta.url), "utf8");
  assert.doesNotThrow(() => parse(bundle, {ecmaVersion:5}));
});

test("discovery finds streaming cameras and honors manual camera configuration", () => {
  const ha = demoAssistant();
  ha.states.set("camera.map", { entity_id: "camera.map", attributes: {}, state: "idle" });
  const all = catalog(ha);
  assert.equal(cameras(all, configuration()).length, 3);
  assert.deepEqual(cameras(all, configuration({cameras:["camera.demo_garten"]})).map(e => e.id), ["camera.demo_garten"]);
  assert.equal(cameras(all, configuration({cameras:["camera.demo_garten"], doorbellCamera:"camera.demo_aqara_g4"})).length, 2);
});

test("device control requires an online, available and explicitly enabled entity", () => {
  const ha = demoAssistant();
  const id = "light.demo_wohnzimmer";
  assert.equal(controlAction(ha, [], { id, action:"turn_off" }), null);
  const a = controlAction(ha, [id], { id, action:"turn_off" });
  assert.equal(a.service, "turn_off");
  assert.deepEqual(a.target, { entity_id:id });
  assert.equal(controlAction(ha, [id], { id, action:"toggle" }), null);
  assert.equal(controlAction(ha, ["climate.demo_wohnen"], {id:"climate.demo_wohnen",action:"temperature",value:900}), null);
  ha.ready = false;
  assert.equal(controlAction(ha, [id], { id, action:"turn_off" }), null);
});

test("energy sources follow HA, can be overridden and preserve missing days", async () => {
  const ha = demoAssistant();
  for (const id of ["sensor.grid", "sensor.gas"]) ha.states.set(id,{ entity_id:id, state:"0" });
  ha.energySources = [{type:"grid",flow_from:[{stat_energy_from:"sensor.grid"}]},
    {type:"gas",stat_energy_from:"sensor.gas"}];
  assert.deepEqual(energyIds(configuration({electricity:"sensor.other"}), ha.energySources),
    {electricity:["sensor.other"],gas:["sensor.gas"]});
  ha.call = async (type, options) => {
    if (type.endsWith("metadata")) return [{statistic_id:"sensor.gas",unit_of_measurement:"m³"}];
    assert.deepEqual(options.types, ["change"]);
    return {"sensor.grid":[{start:Date.parse("2026-12-11T23:00:00Z"),change:4.7}],
      "sensor.gas":[{start:Date.parse("2026-12-11T23:00:00Z"),change:0}]};
  };
  const result = await energyData(ha, configuration(), new Date("2026-12-12T10:00:00Z"));
  assert.equal(result.electricity.days[5].value, null);
  assert.deepEqual(result.electricity.days[6], {label:"12.12",value:4.7});
  assert.equal(result.gas.days[6].value, 0);
});

test("the dashboard exposes normalized readings and no HA camera secrets", () => {
  const ha = demoAssistant();
  ha.states.get("camera.demo_garten").attributes.access_token = "fixture-secret";
  const data = snapshot(ha, configuration(), null, null);
  assert.equal(data.cameras.length, 3);
  assert.equal(data.controlEnabled, false);
  assert.ok(data.heating.some(e => e.id === "sensor.demo_vorlauf"));
  assert.doesNotMatch(JSON.stringify(data), /fixture-secret/);
});

test("brightness changes require an available, enabled, authorized dimmable light", () => {
  const ha = demoAssistant();
  const id = "light.demo_wohnzimmer";
  const request = {id, action:"brightness",value:70};
  const lamp = ha.states.get(id);
  assert.equal(asEntity(lamp,ha).brightness,70);
  assert.deepEqual(controlAction(ha,[id],request),{
    domain:"light",service:"turn_on",target:{entity_id:id},service_data:{brightness:179}
  });
  for (const value of [0, -1, 101, 42.2, "50", null, undefined]) {
    assert.equal(controlAction(ha,[id],{...request,value}),null);
  }
  assert.equal(controlAction(ha,[],request),null);
  assert.equal(controlAction(ha,["switch.demo_steckdose"],{...request,id:"switch.demo_steckdose"}),null);
  lamp.state="unavailable";
  assert.equal(controlAction(ha,[id],request),null);
  lamp.state="off";
  assert.equal(asEntity(lamp,ha).brightness,0);
  assert.equal(controlAction(ha,[id],request).service_data.brightness,179);
  lamp.attributes.supported_color_modes=["onoff"];
  assert.equal(controlAction(ha,[id],request),null);
  lamp.attributes.supported_color_modes=["rgb"];
  ha.entities.get(id).disabled_by="user";
  assert.equal(controlAction(ha,[id],request),null);
});
