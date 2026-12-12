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
} finally {
  await browser.close();
}
