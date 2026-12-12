function e(entity_id, name, state, extra = {}) {
  return [entity_id, { entity_id, state, attributes: { friendly_name: name, ...extra } }];
}

export function demoAssistant() {
  return {
    status: "demo", ready: true, devices: new Map(), entities: new Map(), areas: new Map(),
    states: new Map([
      e("weather.demo", "Wetter", "partlycloudy"),
      e("light.demo_wohnzimmer", "Wohnzimmer", "on", { brightness: 186 }),
      e("light.demo_flur", "Flur", "off"),
      e("light.demo_terrasse", "Terrasse", "off"),
      e("switch.demo_steckdose", "Steckdose", "off"),
      e("climate.demo_wohnen", "Wohnbereich", "heat", { current_temperature: 21.3, temperature: 21.5, hvac_action: "heating", supported_features: 1 }),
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
      if (args.service === "turn_on") entity.state = "on";
      if (args.service === "turn_off") entity.state = "off";
      return null;
    },
    stop: async () => {}
  };
}

export function demoEnergy() {
  const days = (samples) => samples.map((value, i) => ({ label: ["06.12", "07.12", "08.12", "09.12", "10.12", "11.12", "12.12"][i], value }));
  return {
    electricity: { unit: "kWh", days: days([7.5, 9.2, 8.1, 10.4, null, 8.1, 4.2]) },
    gas: { unit: "m³", days: days([4.3, 5.2, 5.8, 6.1, 5.1, 4.8, 2.4]) }
  };
}
