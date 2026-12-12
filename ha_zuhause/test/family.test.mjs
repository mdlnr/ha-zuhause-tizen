import test from "node:test";
import assert from "node:assert/strict";
import { asEntity, configuration, controlAction, snapshot } from "../scripts/model.mjs";
import { demoAssistant, demoConfig } from "../scripts/demo.mjs";
import { dailyAgenda, fetchAgenda } from "../scripts/agenda.mjs";

const now = new Date("2026-12-12T08:24:00Z");
const zone = "Europe/Berlin";
const event = (start, end, summary) => ({ start, end, summary, description: "private details", location: "private address" });
const id = "calendar.demo_mia";
const sources = [[id, "Mia"]];

test("entity area overrides its device, falls back to device, then to unassigned", () => {
  const ha = demoAssistant();
  const e = ha.states.get("light.demo_flur");
  const registry = { device_id: "fixture", area_id: "living" };
  ha.entities.set(e.entity_id, registry);
  ha.devices.set("fixture", { area_id: "bed" });
  assert.equal(asEntity(e, ha).area, "Wohnzimmer");
  registry.area_id = null;
  assert.equal(asEntity(e, ha).areaId, "bed");
  assert.equal(asEntity(e, ha).area, "Schlafzimmer");
  ha.devices.clear();
  assert.equal(asEntity(e, ha).areaId, "");
});

test("dashboard keeps selected room and reports unavailable window sensors", () => {
  const ha = demoAssistant();
  ha.states.get("binary_sensor.demo_window").state = "unavailable";
  const data = snapshot(ha, configuration({ ...demoConfig, homeArea: "living" }), null, null);
  assert.equal(data.homeArea,"living");
  assert.equal(data.windows[0].available,false);
  assert.equal(data.weather.current,2);
  assert.equal(data.entrance,demoConfig.doorbellCamera);
  assert.ok(data.heating.some(e=>e.areaId === data.homeArea));
});

test("calendars are opt-in, bounded and never included in the favorites feed", async () => {
  const ha = demoAssistant();
  const config = configuration({ calendars: [id,id,"light.demo_a","calendar.bad/path"], favorites:[id] });
  assert.deepEqual(config.calendars, [id]);
  assert.deepEqual(config.favorites, []);
  assert.equal(configuration({calendars:Array.from({ length: 14 }, (_,i) => "calendar.fixture"+i)}).calendars.length,12);
  ha.call = () => assert.fail("unexpected HA request");
  assert.equal((await fetchAgenda(ha, [], now, zone)).status,"disabled");
  ha.call = async (type, options) => {
    assert.equal(type,"call_service");
    assert.equal(options.domain,"calendar");
    assert.equal(options.service,"get_events");
    assert.equal(options.return_response,true);
    assert.deepEqual(options.target.entity_id,[id]);
    return { response: { [id]: { events:[event("2026-12-12T09:30:00Z","2026-12-12T10:30:00Z","Swim")] } } };
  };
  const result = await fetchAgenda(ha, config.calendars, now, zone);
  assert.deepEqual(result.items,[{day:"2026-12-12",through:"2026-12-12",time:"10:30",end:"11:30",title:"Swim",label:"Mia"}]);
  assert.doesNotMatch(JSON.stringify(result),/private/);
  ha.ready = false;
  assert.equal(snapshot(ha, config, null, null, result).agenda,null);
});

test("today includes active events, exclusive all-day ends, and correct local day", () => {
  const events = [
    event("2026-12-12T23:00:00Z","2026-12-13T00:00:00Z","Tomorrow"),
    event("2026-12-12T10:00:00+01:00","2026-12-12T11:00:00+01:00","Later"),
    event("2026-12-11","2026-12-12","Yesterday"),
    event("2026-12-12T07:00:00Z","2026-12-12T08:24:00Z","Over"),
    event("2026-12-11T20:00:00Z","2026-12-12T09:00:00Z","Ongoing"),
    event("2026-12-12","2026-12-13","Today"),
    null
  ];
  const result = dailyAgenda({[id]:{events}},sources,now,zone);
  assert.deepEqual(result.items.map(e=>[e.time,e.title]),[["Ganztags","Today"],["Jetzt","Ongoing"],["10:00","Later"]]);
  assert.equal(dailyAgenda({},sources,now,zone).status,"error");
});

test("selected area gets a temperature even if past selections only covered other rooms", () => {
  const ha = demoAssistant();
  const data = snapshot(ha, configuration({ homeArea:"bed", heating:["climate.demo_wohnen"] }), null, null);
  assert.deepEqual(data.heating.map(e => e.areaId), ["living","bed"]);
  assert.equal(data.controlEnabled,false);
});

test("area rename is refreshed and registry failures preserve the last known room", async () => {
  const { HomeAssistant } = await import("../scripts/ha.mjs");
  const ha = new HomeAssistant("http://ha.example.test");
  ha.call = async type => {
    if (type === "config/area_registry/list") return [{area_id:"fixture",name:"Arbeitszimmer"}];
    if (type === "config/device_registry/list") return [{id:"fixture",area_id:"fixture"}];
    return [{entity_id:"light.fixture",device_id:"fixture"}];
  };
  await ha.refreshRegistries();
  const state = {entity_id:"light.fixture", state:"on"};
  assert.equal(asEntity(state, ha).area, "Arbeitszimmer");
  ha.call = async type => {
    if (type === "config/area_registry/list") return [{area_id:"fixture",name:"Büro"}];
    throw new Error("offline");
  };
  await ha.refreshRegistries();
  assert.equal(asEntity(state, ha).area, "Büro");
});

test("every registered area survives an empty or restricted dashboard selection", () => {
  const ha = demoAssistant();
  ha.areas.set("unused","Guest room");
  const config = configuration({ controls:["light.demo_wohnzimmer"], favorites:["weather.demo"], heating:["climate.demo_wohnen"] });
  const result = snapshot(ha, config, null, null);
  assert.deepEqual(result.areas.map(e => e.areaId).sort(), [...ha.areas.keys()].sort());
  assert.ok(result.roomReadings.some(e => e.areaId === "office" && e.domain === "light"));
  assert.equal(result.controls.length,1);
  assert.equal(controlAction(ha, config.controls, { id:"light.demo_buero", action:"turn_off" }), null);
  assert.ok(!result.roomReadings.some(e => e.domain === "calendar"));
});

test("four-week calendar spans the year boundary and handles exclusive multi-day ends", () => {
  const events = [
    event("2027-01-09","2027-01-10","Outside"),
    event("2027-01-08T22:30:00Z","2027-01-08T23:00:00Z","Last night"),
    event("2026-12-24","2026-12-27","Holidays"),
    event("2026-12-11","2026-12-14","Started")
  ];
  const result = dailyAgenda({[id]:{events}},sources,now,zone,28);
  assert.deepEqual(result.items.map(e=>[e.day,e.through,e.title]),[
    ["2026-12-12","2026-12-13","Started"],["2026-12-24","2026-12-26","Holidays"],
    ["2027-01-08","2027-01-08","Last night"]
  ]);
});

test("the paired directory lists every registry device without widening the control list", () => {
  const ha = demoAssistant();
  const config = configuration({ controls:["light.demo_wohnzimmer"], cameras:["camera.demo_garten"] });
  ha.devices.set("private-key", { name_by_user:"Lamp", name:"Factory name", serial_number:"private serial" });
  ha.devices.set("private-other", { model:"Old bridge", disabled_by:"user" });
  ha.entities.set("light.demo_buero",{device_id:"private-key"});
  ha.entities.set("switch.demo_steckdose",{device_id:"private-key"});
  ha.states.set("sensor.note",{entity_id:"sensor.note", state:"private message"});
  ha.entities.set("sensor.note",{device_id:"private-key"});
  const data = snapshot(ha, config, null, null, null, true);
  const { devices, standalone } = data.inventory;
  assert.equal(devices.length, ha.devices.size);
  assert.equal(new Set(devices.map(d => d.key)).size, devices.length);
  assert.deepEqual(devices.find(d => d.name === "Lamp").ids.sort(), ["light.demo_buero","switch.demo_steckdose"]);
  assert.ok(devices.some(d => d.name === "Old bridge" && d.disabled && !d.ids.length));
  assert.ok(standalone.includes("light.demo_flur"));
  assert.equal(data.lightSummary.count,4);
  assert.equal(data.controls.length,1);
  assert.equal(controlAction(ha, config.controls, { id:"light.demo_buero", action:"turn_off" }), null);
  assert.doesNotMatch(JSON.stringify(data), /private|Factory name|sensor.note|camera.demo_wohnzimmer/);
});
