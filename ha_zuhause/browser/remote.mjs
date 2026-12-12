// Run with the isolated demo (npm run preview) and Chrome installed.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  page.setDefaultTimeout(6000);
  let writes = 0;
  let temperature = 18;
  await page.route("**/api/action", route => {
    writes++;
    return route.abort();
  });
  await page.route("**/api/state*", async route => {
    const data = await (await route.fetch()).json();
    // Two columns of three, with a read-only temperature beside a dimmer.
    const [weather, , bedroom, sensor] = data.favorites;
    const light = data.controls.find(e => e.dimmable);
    const other = data.controls.find(e => e.domain === "switch");
    data.favorites = [weather, bedroom, { ...sensor, numeric: temperature },
      { ...sensor, id: "sensor.demo_hall" }, other, light];
    await route.fulfill({ json: data });
  });
  await page.goto("http://127.0.0.1:4173/");
  await page.click("#launch-rooms");
  await page.click("#nav-favorites");
  const card = page.locator(".entity-card");
  const active = () => page.evaluate(() => document.activeElement.id);
  const press = key => page.keyboard.press(key);
  await card.nth(5).focus();
  const lightId = await active();
  assert.match(lightId, /^card-light\./);
  await press("ArrowLeft");
  assert.equal(await active(), "card-sensor.demo_vorlauf");
  assert.equal(await page.locator("article.entity-card:focus").count(), 1);
  await press("Enter");
  assert.equal(writes, 0);
  temperature = 19;
  await card.nth(2).getByText(/19 °C/).waitFor();
  assert.equal(await active(), "card-sensor.demo_vorlauf", "retain focus after refresh");
  await press("ArrowUp");
  assert.equal(await active(), "card-climate.demo_schlafen");
  await press("ArrowDown");
  await press("ArrowRight");
  assert.equal(await active(), lightId);
  await press("Enter");
  await press("ArrowLeft");
  assert.equal(await active(), lightId, "adjust brightness while editing");
  await press("Escape");
  await press("ArrowLeft");
  assert.equal(await active(), "card-sensor.demo_vorlauf");
  assert.equal(writes, 0);
  console.log("Remote focus passed across readings, controls, refresh and dimmer cancellation.");

  // Emulate an older TV returning an opaque XHR error after the relay restarts.
  let online = false;
  let attempts = 0;
  let probes = 0;
  await page.route("**/api/state*", route => route.abort());
  await page.route("**/api/health", route => {
    probes++;
    assert.ok(!route.request().headers().authorization);
    return online ? route.fulfill({ json:{ status:"connected" } }) : route.abort();
  });
  await page.route("**/api/pair", route => {
    attempts++;
    assert.ok(!route.request().headers().authorization);
    return route.fulfill({ json:{id:"fixture",code:"123456"} });
  });
  await page.clock.install();
  await page.reload();
  for (let i=0; i<5 && !probes; i++) {
    await page.clock.fastForward(7000);
    await page.waitForLoadState("networkidle");
  }
  assert.ok(probes > 0);
  assert.equal(attempts,0);
  online = true;
  await page.clock.fastForward(7000);
  await page.getByText("123456",{exact:true}).waitFor();
  assert.equal(attempts,1);
  console.log("TV retains pairing through an outage and recovers after the relay is reachable.");
} finally {
  await browser.close();
}
