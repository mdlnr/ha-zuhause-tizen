function e(entity_id, name, state, extra = {}) {
  return [entity_id, { entity_id, state, attributes: { friendly_name: name, ...extra } }];
}

export function demoAssistant() {
  const home = {
    status: "demo", ready: true, devices: new Map(),
    areas: new Map([["living","Wohnzimmer"],["office","Büro"],["bed","Schlafzimmer"],["kitchen","Küche"],["outside","Garten"],["entry","Eingang"]]),
    floors: new Map([
      ["main", { name: "Erdgeschoss", level: 0 }],
      ["down", { name: "Keller", level: -1 }],
      ["up", { name: "Obergeschoss", level: 1 }]
    ]),
    areaRegistry: new Map([
      ["living","main","sofa"], ["office","up","desk"], ["bed","up","bed"],
      ["kitchen","main","silverware-fork-knife"], ["entry","main","door"],
      ["outside",null,"tree"], ["bath","up","bathtub"], ["kids","up","human-child"],
      ["laundry","down","washing-machine"], ["storage","down","archive"]
    ].map(([area_id, floor_id, icon]) => [area_id, {floor_id, icon: "mdi:" + icon}])),
    entities: new Map([
      ["climate.demo_wohnen","living"], ["light.demo_wohnzimmer","living"], ["camera.demo_wohnzimmer","entry"],
      ["switch.demo_steckdose","living"], ["light.demo_buero","office"], ["climate.demo_schlafen","bed"],
      ["binary_sensor.demo_window","living"], ["fan.demo_fan","living"], ["media_player.demo_music","living"], ["camera.demo_garten","outside"], ["light.demo_terrasse","outside"],
      ["camera.demo_aqara_g4","entry"]
    ].map(([id, area_id]) => [id, { area_id }])),
    states: new Map([
      e("weather.demo", "Wetter", "partlycloudy", { temperature: 2 }),
      e("binary_sensor.demo_window", "Fenster", "off", { device_class: "window" }),
      e("calendar.demo_mia", "Mia", "off"),
      e("calendar.demo_ben", "Ben", "off"),
      e("calendar.demo_all", "Alle", "off"),
      e("light.demo_wohnzimmer", "Stehlampe", "on", { brightness: 179, supported_color_modes:["brightness"] }),
      e("light.demo_flur", "Flur", "off"),
      e("light.demo_buero", "Büro", "on"),
      e("light.demo_terrasse", "Terrasse", "on"),
      e("switch.demo_steckdose", "Steckdose", "off"),
      e("fan.demo_fan", "Ventilator", "off"),
      e("media_player.demo_music", "Lautsprecher", "paused", { supported_features: 16385 }),
      e("climate.demo_wohnen", "Temperatur", "heat", { current_temperature: 21.5, temperature: 22, hvac_action: "heating", supported_features: 1 }),
      e("climate.demo_schlafen", "Schlafzimmer", "heat", { current_temperature: 18.5, temperature: 19, hvac_action: "idle", supported_features: 1 }),
      e("sensor.demo_vorlauf", "Heizkreis Vorlauf", "36.2", { device_class: "temperature", unit_of_measurement: "°C" }),
      e("sensor.demo_aussen", "Außentemperatur", "6.4", { device_class: "temperature", unit_of_measurement: "°C" }),
      e("sensor.demo_warmwasser", "Warmwasser", "47.8", { device_class: "temperature", unit_of_measurement: "°C" }),
      e("camera.demo_wohnzimmer", "Kamera Wohnzimmer", "idle", { supported_features: 2 }),
      e("camera.demo_garten", "Garten", "idle", { supported_features: 2 }),
      e("camera.demo_aqara_g4", "Aqara G4", "idle", { supported_features: 2 }),
      e("event.demo_klingel", "Türklingel", new Date().toISOString())
    ]),
    call: async function (type, args) {
      if (type !== "call_service") return [];
      const entity = this.states.get(args.target.entity_id);
      if (args.service === "set_temperature") entity.attributes.temperature = args.service_data.temperature;
      if (args.service === "turn_on") {
        entity.state = "on";
        if (args.service_data.brightness) entity.attributes.brightness = args.service_data.brightness;
      }
      if (args.service === "media_play_pause") entity.state = entity.state === "playing" ? "paused" : "playing";
      if (args.service === "turn_off") entity.state = "off";
      return null;
    },
    stop: async () => {}
  };
  home.areas.set("bath", "Badezimmer");
  home.areas.set("kids", "Kinderzimmer");
  home.areas.set("laundry", "Waschküche");
  home.areas.set("storage", "Vorrat");
  for (const [id, entry] of home.entities) {
    entry.device_id = "device_" + id;
    home.devices.set(entry.device_id, { name: home.states.get(id).attributes.friendly_name, area_id: entry.area_id });
  }
  home.devices.set("hub", { name: "Zentrale" });
  return home;
}

export function demoEnergy() {
  const days = (samples) => samples.map((value, i) => ({ label: ["06.12", "07.12", "08.12", "09.12", "10.12", "11.12", "12.12"][i], value }));
  return {
    electricity: { unit: "kWh", days: days([7.5, 9.2, 8.1, 10.4, null, 8.1, 4.2]) },
    gas: { unit: "m³", days: days([4.3, 5.2, 5.8, 6.1, 5.1, 4.8, 2.4]) }
  };
}

export const demoConfig = {
  controls: ["light.demo_wohnzimmer", "light.demo_terrasse", "light.demo_buero", "climate.demo_wohnen", "switch.demo_steckdose", "fan.demo_fan", "media_player.demo_music"],
  heating: ["climate.demo_wohnen", "climate.demo_schlafen", "sensor.demo_vorlauf"],
  calendars: ["calendar.demo_mia", "calendar.demo_all", "calendar.demo_ben"],
  doorbellCamera: "camera.demo_aqara_g4"
};

export function demoAgenda(config) {
  const items = [
    { time: "10:30", end: "11:30", title: "Schwimmkurs", label: "Mia" },
    { time: "13:00", end: "14:30", title: "Mittag bei Oma", label: "Alle" },
    { time: "16:00", end: "17:30", title: "Fußballtraining", label: "Ben" }
  ];
  return { status: "ready", items: items.filter((_, i) => config.calendars.includes(demoConfig.calendars[i])) };
}
