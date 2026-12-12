import test from "node:test";
import assert from "node:assert/strict";
import { catalog, configuration, controlAction, energyIds, inactiveSelections, snapshot } from "../scripts/model.mjs";
import { demoAssistant, demoConfig } from "../scripts/demo.mjs";
import { fetchAgenda } from "../scripts/agenda.mjs";

const lamp = "light.demo_wohnzimmer";
const camera = "camera.demo_aqara_g4";
const room = "climate.demo_wohnen";
const calendar = "calendar.demo_mia";
const settings = configuration({ ...demoConfig, favorites:[lamp,room,camera], controls:[lamp],
  heating:[room], cameras:[camera], doorbellEntity:"event.demo_klingel", calendars:[calendar] });

test("hidden entries disappear from all lists and cannot be controlled, even when selected", () => {
  const ha = demoAssistant();
  const data = () => snapshot(ha, settings, null, { cameraId:camera }, null, true);
  const original = data();
  ha.entities.get(lamp).hidden_by = "user";
  ha.entities.get(camera).hidden_by = "integration";
  ha.devices.get(ha.entities.get(room).device_id).hidden = true;
  const filtered = data();
  assert.equal(filtered.inventory.devices.length, original.inventory.devices.length - 3);
  assert.equal(filtered.lightSummary.count, original.lightSummary.count - 1);
  assert.equal(filtered.lightSummary.on, original.lightSummary.on - 1);
  assert.equal(filtered.areas.length, original.areas.length);
  assert.equal(filtered.entrance, "");
  assert.equal(filtered.bell, null);
  assert.equal(filtered.controlEnabled, false);
  assert.deepEqual(filtered.favorites, []);
  assert.deepEqual(filtered.cameras, []);
  assert.deepEqual(filtered.heating, []);
  assert.deepEqual(new Set(inactiveSelections(ha, settings)), new Set([lamp,camera,room]));
  for (const id of [lamp,camera,room]) {
    assert.ok(!catalog(ha).some(e => e.id === id));
    assert.ok(!JSON.stringify(filtered).includes(id));
  }
  assert.equal(controlAction(ha, settings.controls, {id:lamp,action:"turn_off"}), null);
  ha.entities.get(lamp).hidden_by = null;
  ha.states.get(lamp).state = "off";
  assert.deepEqual(data().controls.map(e=>e.id), [lamp]);
  assert.equal(controlAction(ha,settings.controls,{id:lamp,action:"turn_on"}).service,"turn_on");
});

test("valid idle and off states survive while missing or stale states disappear", () => {
  const ha = demoAssistant();
  const id = "light.demo_flur";
  const get = () => catalog(ha).some(e => e.id === id);
  const state = ha.states.get(id);
  assert.ok(get());
  assert.ok(catalog(ha).some(e => e.id === camera && e.state === "idle"));
  for (const value of ["unknown","unavailable","",null,undefined]) {
    state.state = value;
    assert.equal(get(), false);
  }
  state.state = "off";
  for (const flag of ["hidden", "restored"]) {
    state.attributes[flag] = true;
    assert.equal(get(), false);
    delete state.attributes[flag];
  }
  ha.states.delete(id);
  assert.ok(!snapshot(ha,settings,null,null,null,true).inventory.standalone.includes(id));
  ha.states.set(id,state);
  assert.ok(get());
});

test("hidden calendars and energy entities are never queried, even via manual overrides", async () => {
  const ha = demoAssistant();
  const meter = "sensor.demo_vorlauf";
  ha.entities.set(calendar, {hidden_by:"integration"});
  ha.call = () => assert.fail("hidden calendar requested");
  assert.equal((await fetchAgenda(ha,[calendar],new Date(),"UTC")).status, "disabled");
  ha.states.get(meter).state = "unknown";
  const manual = configuration({electricity:meter,gas:"external:gas"});
  assert.deepEqual(energyIds(manual,[],ha), {electricity:[],gas:["external:gas"]});
  ha.states.get(meter).state = "0";
  assert.deepEqual(energyIds(manual,[],ha).electricity, [meter]);
  ha.entities.set(meter, {hidden_by:"user"});
  assert.deepEqual(energyIds(manual,[],ha).electricity, []);
  assert.deepEqual(energyIds(configuration(),[{type:"grid",flow_from:[{stat_energy_from:meter}]}],ha).electricity, []);
});
