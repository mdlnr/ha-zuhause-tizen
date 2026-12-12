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

test("dashboard keeps selected room and omits unavailable window sensors", () => {
  const ha = demoAssistant();
  ha.states.get("binary_sensor.demo_window").state = "unavailable";
  const data = snapshot(ha, configuration({ ...demoConfig, homeArea: "living" }), null, null);
  assert.equal(data.homeArea,"living");
  assert.deepEqual(data.windows, []);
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
    assert.equal(options.service_data.start_date_time,"2026-12-11T23:00:00.000Z");
    assert.equal(options.service_data.end_date_time,"2026-12-18T23:00:00.000Z");
    assert.deepEqual(options.target.entity_id,[id]);
    return { response: { [id]: { events:[event("2026-12-12T09:30:00Z","2026-12-12T10:30:00Z","Swim")] } } };
  };
  const result = await fetchAgenda(ha, config.calendars, now, zone);
  assert.equal(result.days, 7);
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
  assert.deepEqual(result.items.map(e=>[e.time,e.title]),[["Ganztags","Today"],["Jetzt","Ongoing"],["08:00","Over"],["10:00","Later"]]);
  assert.equal(result.items[2].ended,true);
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
  assert.equal(ha.areas.get("fixture"), "Büro");
  assert.equal(asEntity(state, ha), null, "failed visibility read must not expose stale states");
  ha.call = async type => type.includes("entity_registry") ? [{entity_id:state.entity_id, area_id:"fixture"}] :
    type.includes("area_registry") ? [{area_id:"fixture",name:"Büro"}] : [];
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

test("seven-day calendar spans the year boundary and handles exclusive multi-day ends", () => {
  const events = [
    event("2027-01-09","2027-01-10","Outside"),
    event("2027-01-08T22:30:00Z","2027-01-08T23:00:00Z","Last night"),
    event("2027-01-03","2027-01-06","Holidays"),
    event("2026-12-31","2027-01-04","Started")
  ];
  const result = dailyAgenda({[id]:{events}},sources,new Date("2027-01-02T09:00:00Z"),zone,7);
  assert.deepEqual(result.items.map(e=>[e.day,e.through,e.title]),[
    ["2027-01-02","2027-01-03","Started"],["2027-01-03","2027-01-05","Holidays"],
    ["2027-01-08","2027-01-08","Last night"]
  ]);
});

test("the paired directory lists only devices with visible dashboard entries without widening the control list", () => {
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
  assert.ok(devices.every(d => d.ids.length));
  assert.ok(!devices.some(d => d.name === "Zentrale"));
  assert.equal(new Set(devices.map(d => d.key)).size, devices.length);
  assert.deepEqual(devices.find(d => d.name === "Lamp").ids.sort(), ["light.demo_buero","switch.demo_steckdose"]);
  assert.ok(!devices.some(d => d.name === "Old bridge"));
  assert.ok(standalone.includes("light.demo_flur"));
  assert.equal(data.lightSummary.count,4);
  assert.equal(data.controls.length,1);
  assert.equal(controlAction(ha, config.controls, { id:"light.demo_buero", action:"turn_off" }), null);
  assert.doesNotMatch(JSON.stringify(data), /private|Factory name|sensor.note|camera.demo_wohnzimmer/);
});

test("seven local days span the clock change without dropping busy calendars", async () => {
  const ha = demoAssistant();
  ha.call = async (_, {service_data}) => {
    assert.equal(service_data.start_date_time, "2026-03-26T23:00:00.000Z");
    assert.equal(service_data.end_date_time, "2026-04-02T22:00:00.000Z");
    const events = Array.from({length:205}, (_, i) => event("2026-03-29","2026-03-30","Event " + i));
    events.push(event("2026-04-03","2026-04-04","Outside"));
    return { response: { [id]: { events } } };
  };
  const result = await fetchAgenda(ha,[id],new Date("2026-03-27T18:00:00Z"),zone);
  assert.equal(result.items.length,205);
  assert.equal(result.items[204].title,"Event 204");
});

test("disabled parents and entities are excluded even when stale states remain", async () => {
  const ha = demoAssistant();
  const lamp = "light.demo_wohnzimmer";
  const camera = "camera.demo_aqara_g4";
  const unassigned = "light.demo_flur";
  const config = configuration({...demoConfig, favorites:[lamp,camera,unassigned], controls:[lamp,unassigned]});
  const parent = ha.devices.get(ha.entities.get(lamp).device_id);
  parent.disabled_by = "user";
  ha.entities.get(camera).disabled_by = "integration";
  ha.entities.set(unassigned, {disabled_by:"user"});
  ha.states.get("light.demo_buero").state = "unavailable";
  const result = snapshot(ha, config, null, {cameraId:camera}, null, true);
  assert.doesNotMatch(JSON.stringify(result), /light.demo_wohnzimmer|light.demo_flur|camera.demo_aqara_g4/);
  assert.equal(result.lightSummary.count, 1);
  assert.doesNotMatch(JSON.stringify(result), /light.demo_buero/);
  assert.equal(result.controls.length,0);
  assert.equal(controlAction(ha,config.controls,{id:lamp,action:"turn_off"}),null);
  parent.disabled_by = null;
  assert.equal(snapshot(ha,config,null,null).controls[0].id,lamp);
  ha.entities.set(id,{disabled_by:"user"});
  ha.call = () => assert.fail("disabled calendar was queried");
  assert.equal((await fetchAgenda(ha,[id],now,zone)).status,"disabled");
});

test("HA floors stay ordered by level and rooms survive moves, deletions and failed reads", async () => {
  const { HomeAssistant } = await import("../scripts/ha.mjs");
  const ha = new HomeAssistant("http://ha.example.test");
  const floors = [
    {floor_id:"cellar", name:"Basement", level:-1},
    {floor_id:"out", name:"Garden", level:null},
    {floor_id:"main", name:"Ground", level:0},
    {floor_id:"top", name:"Upper", level:1, icon:"mdi:home-floor-1"}
  ];
  const areas = [
    {area_id:"a", name:"Room", floor_id:"top", icon:"mdi:bed"},
    {area_id:"b", name:"Shed", floor_id:null, icon:"https://private.test"},
    {area_id:"c", name:"Closet", floor_id:"missing"}
  ];
  let offline = false;
  ha.call = async type => {
    if (offline) throw Error("offline");
    if (type === "config/floor_registry/list") return floors;
    if (type === "config/area_registry/list") return areas;
    return [];
  };
  const read = async () => {
    await ha.refreshRegistries();
    return snapshot(ha, configuration(), null, null);
  };
  const data = await read();
  assert.deepEqual(data.floors.map(f=>f.level), [1,0,-1,null]);
  assert.equal(data.areas.length,3);
  assert.equal(data.areas.find(a=>a.areaId==="a").floorId, "top");
  assert.match(data.floors[0].iconPath, /^M/);
  assert.ok(data.areas.every(a=>a.iconPath.startsWith("M")));
  assert.doesNotMatch(JSON.stringify(data), /private.test/);
  areas[0] = {...areas[0], floor_id:"main"};
  floors.pop();
  const updated = await read();
  assert.equal(updated.floors.length,3);
  assert.equal(updated.areas.find(a=>a.areaId==="a").floorId, "main");
  offline = true;
  assert.deepEqual((await read()).floors, updated.floors);
  assert.deepEqual((await read()).areas, updated.areas);
});
