// Isolated UI preview. No HA connection, pairing service, or media process.
import http from "node:http";
import { readFile } from "node:fs/promises";
import { demoAssistant, demoAgenda, demoConfig, demoEnergy } from "./demo.mjs";
import { configuration, snapshot, controlAction } from "./model.mjs";

const home = demoAssistant();
const config = configuration(demoConfig);
const types = { html: "text/html", css: "text/css", js: "text/javascript", png: "image/png", svg: "image/svg+xml", woff2: "font/woff2" };
const origin = "http://127.0.0.1:4173";
http.createServer(async (req, res) => {
  if (req.headers.host !== "127.0.0.1:4173" || req.headers.origin && req.headers.origin !== origin)
    return res.writeHead(403).end();
  const path = req.url.split("?")[0];
  const send = data => res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" }).end(JSON.stringify(data));
  try {
    if (path === "/api/pair") return send({ token: "preview" });
    if (path === "/api/state") return send(snapshot(home, config, demoEnergy(), null, demoAgenda(config), new URL(req.url, origin).searchParams.get("devices") === "1"));
    if (path === "/api/action" && req.method === "POST") {
      let body = "";
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 1024) return res.writeHead(413).end();
      }
      const action = controlAction(home, config.controls, JSON.parse(body));
      if (!action) return res.writeHead(409).end();
      await home.call("call_service", action);
      return send({ applied: true });
    }
    if (/^\/hub\/(agenda|rooms|cameras|energy)\.jpg$/.test(path)) {
      const data = await readFile(new URL("." + path, import.meta.url));
      return res.writeHead(200, { "Content-Type": "image/jpeg" }).end(data);
    }
    const name = path === "/" ? "index.html" : path.slice(1);
    if (!/^(index\.html|style\.css|app\.js|relay-config\.js|icon\.png|house\.png|assets\/[a-z0-9-]+\.(svg|woff2))$/.test(name))
      return res.writeHead(404).end();
    let data = await readFile(new URL("../web/" + name, import.meta.url));
    if (name === "index.html") data = data.toString().replace(/<script src="\$WEBAPIS[^<]+<\/script>/, "").replace("HA Zuhause", "HA Zuhause · Demo");
    res.writeHead(200, { "Content-Type": types[name.split(".").pop()], "Cache-Control": "no-cache" }).end(data);
  } catch { res.writeHead(400).end(); }
}).listen(4173, "127.0.0.1", () => console.log(origin));
