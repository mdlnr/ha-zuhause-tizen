import { cp, mkdir, copyFile, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const project = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const output = join(project, "build", "tizen");
const origin = new URL(process.argv[2] || "http://homeassistant.local:8766");
if (!["http:", "https:"].includes(origin.protocol) || origin.username || origin.password ||
    origin.pathname !== "/" || origin.search || origin.hash ||
    !/^[a-z0-9][a-z0-9.-]*$/i.test(origin.hostname)) {
  throw new Error("Pass a relay origin such as http://homeassistant.local:8766 or http://192.0.2.10:8766.");
}
await mkdir(output, { recursive: true });
await cp(join(project, "scripts", "hub"), join(output, "hub"), { recursive: true });
await cp(join(project, "web", "assets"), join(output, "assets"), { recursive: true });
for (const name of ["house.png", "app.js", "index.html", "style.css", "icon.png"]) {
  await copyFile(join(project, "web", name), join(output, name));
}
const manifest = await readFile(join(project, "web", "config.xml"), "utf8");
const version = manifest.match(/<widget[^>]*\sversion="(\d+\.\d+\.\d+)"/)?.[1];
if (!version) throw new Error("Missing widget version.");
const preview = origin.origin + "/hub/preview-" + version + ".json";
const configured = manifest
  .replace("endpoint_URL=http://homeassistant.local:8766/hub/preview.json", "endpoint_URL=" + preview)
  .replace(/<access origin="[^"]+" subdomains="false"\/>/,
  '<access origin="' + origin.origin + '" subdomains="false"/>');
if (!configured.includes("endpoint_URL=" + preview) ||
    !configured.includes('<access origin="' + origin.origin + '" subdomains="false"/>')) {
  throw new Error("Cannot configure the Tizen widget access entry.");
}
await writeFile(join(output, "config.xml"), configured);
await writeFile(join(output, "relay-config.js"), "window.HA_DASHBOARD_RELAY_ORIGIN = " + JSON.stringify(origin.origin) + ";\n");
console.log("Prepared unsigned Tizen web payload in build/tizen for " + origin.origin);
