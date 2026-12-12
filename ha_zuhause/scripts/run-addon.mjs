import { readFile } from "node:fs/promises";
import { isIP } from "node:net";

if (!process.argv.includes("--demo")) {
  let options;
  try {
    options = JSON.parse(await readFile("/data/options.json", "utf8"));
  } catch {
    console.error("Open the App configuration in Home Assistant and set relay_host and tv_ip.");
    process.exit(1);
  }
  const clean = value => String(value ?? "").trim();
  const host = clean(options.relay_host);
  const tv = clean(options.tv_ip);
  const setup = clean(options.setup_ip);
  const port = Number(options.external_port ?? 8766);
  if (!host || !/^[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?$/i.test(host)
    || isIP(tv) !== 4 || (setup && isIP(setup) !== 4)
    || !Number.isInteger(port) || port < 1 || port > 65535) {
    console.error("Set relay_host to an IP or hostname, tv_ip to the TV IPv4 address, and optionally setup_ip to the setup device's IPv4 address.");
    process.exit(1);
  }
  if (!process.env.SUPERVISOR_TOKEN) {
    console.error("The Home Assistant Supervisor credential is missing. Run this image as a Home Assistant App.");
    process.exit(1);
  }
  if (!setup) console.log("Set setup_ip to an authorized device's IPv4 address to enable browser setup.");
  Object.assign(process.env, {
    Q6_RELAY_HOST: host, Q6_TV_IP: tv, Q6_SETUP_IP: setup, Q6_ALLOW_LAN_SETUP: setup ? "1" : "0",
    Q6_CONFIG: "/data/dashboard-config.json", Q6_PORT: "8766", Q6_ADVERTISED_PORT: String(port)
  });
}
await import("./server.mjs");
