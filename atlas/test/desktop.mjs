// Run against the built export. The temporary server binds only to loopback.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { chromium } from "playwright";

const server = spawn(process.execPath, ["atlas/preview.mjs"], {
  env: { ...process.env, STAYKL_ATLAS_PORT: "0" },
  stdio: ["ignore", "pipe", "inherit"],
});
const lines = createInterface({ input: server.stdout });
let browser;
try {
  const url = await Promise.race([
    once(lines, "line").then(
      ([line]) => new URL(line.slice(line.indexOf("http://"))).origin,
    ),
    once(server, "exit").then(([code]) => {
      throw Error("Preview exited with code " + code);
    }),
  ]);
  browser = await chromium.launch({
    args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"],
  });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => {
    if (r.url().startsWith(url) && r.status() >= 400)
      errors.push(r.status() + " " + r.url());
  });
  await page.goto(url + "/?line=KGL");
  const initialPin = page.getByRole("button", { name: "Change destination, Petronas Twin Towers" });
  await initialPin.waitFor();
  assert.equal(await initialPin.innerText(), "");
  const cards = page.locator(".rowTitle");
  const bars = page.getByRole("img", { name: "Matching rentals by travel time" });
  const barTitles = bars.locator("span[title]");
  async function assertHistogramCount() {
    const activeCounts = await bars.locator(".inRange").evaluateAll((items) =>
      items.map((item) => Number.parseInt(item.title, 10)),
    );
    assert.equal(activeCounts.reduce((sum, count) => sum + count, 0), await cards.count());
  }
  assert.deepEqual(await cards.allTextContents(), [
    "Bayu Apartment",
    "Jati Courtyard",
    "Balau Flat",
    "Kiara Rooms",
    "Ara Apartment",
  ]);
  await assertHistogramCount();
  assert.equal(await bars.getAttribute("aria-describedby"), "travelCounts");
  await bars.focus();
  const breakdown = page.locator(".timeHistogramDetails");
  await breakdown.waitFor();
  const description = await page.locator("#travelCounts").textContent();
  for (const title of await barTitles.evaluateAll((items) => items.map((item) => item.title))) {
    assert(description.includes(title));
  }
  await bars.press("Tab");
  assert.equal(await page.locator(":focus").getAttribute("id"), "limit");
  await breakdown.waitFor({ state: "hidden" });
  assert.equal(await page.locator(".pin").count(), 5);
  await page
    .getByRole("button", { name: /Bayu Apartment.*Bukit Bintang/ })
    .click();
  await page.getByRole("button", { name: "View trip" }).click();
  await page.getByRole("button", { name: "Show station walk" }).click();
  assert.equal(
    await page
      .getByRole("button", { name: "Show full commute" })
      .getAttribute("aria-pressed"),
    "true",
  );
  await page.getByRole("button", { name: "Browse rentals" }).click();

  await page.getByRole("button", { name: /^Filters/ }).click();
  const form = page.getByRole("dialog", { name: "Rental filters" });
  const line = form.getByLabel("Transit line");
  assert.equal(await line.inputValue(), "KGL");
  assert.deepEqual(await line.locator("option").filter({ hasText: /sunway line/i }).allTextContents(), ["BRT Sunway Line"]);
  await form.getByLabel("Maximum", { exact: true }).fill("2000");
  await form.getByLabel("Maximum walk").selectOption("10");
  await form.getByRole("button", { name: /Show .* rentals?/ }).click();
  assert(!(await cards.allTextContents()).includes("Bayu Apartment"));
  assert((await cards.count()) > 0);
  await assertHistogramCount();
  await page.getByRole("button", { name: /^Filters/ }).click();
  await form.getByLabel("Minimum", { exact: true }).fill("5000");
  assert(
    await form.getByRole("button", { name: /Show .* rentals?/ }).isDisabled(),
  );
  await form.getByRole("button", { name: "Reset filters" }).click();
  await form.getByRole("button", { name: /Show .* rentals?/ }).click();

  const input = page.getByRole("combobox", {
    name: "Search commute destination",
  });
  async function search(text) {
    await page.keyboard.press("Control+k");
    await input.fill(text);
    await page
      .getByRole("listbox", { name: "Matching destinations" })
      .getByRole("option")
      .first()
      .waitFor();
    await input.press("Enter");
    await input.waitFor({ state: "hidden" });
  }
  const travelLimit = page.getByRole("slider", { name: "Travel time limit" });
  const allBars = await barTitles.evaluateAll((items) => items.map((item) => item.title));
  assert.equal(await travelLimit.inputValue(), "30");
  assert.equal(await page.locator(".timeReference").innerText(), "60 min");
  await travelLimit.focus();
  await travelLimit.press("Home");
  assert.equal(await travelLimit.inputValue(), "5");
  await travelLimit.press("ArrowRight");
  assert.equal(await travelLimit.inputValue(), "6");
  assert.equal(await travelLimit.getAttribute("aria-valuetext"), "6 minutes");
  await assertHistogramCount();
  assert.deepEqual(await barTitles.evaluateAll((items) => items.map((item) => item.title)), allBars);
  await travelLimit.fill("45");
  const pala = page.getByRole("button", { name: /Pala Terrace.*42 min/ });
  await pala.waitFor();
  await pala.click();
  await page.getByRole("button", { name: "View trip" }).click();
  assert.match(await page.locator(".legs").innerText(), /Ampang Point/i);
  await page.getByRole("button", { name: "Browse rentals" }).click();

  await page.keyboard.press("Control+k");
  await input.fill("Bukit Bintang");
  await page.waitForFunction(() => document.querySelectorAll("#destinationResults li").length === 7);
  await input.press("ArrowUp"); // Wrap to the last option, below the initial scroll area.
  await page.waitForFunction(() => {
    const list = document.getElementById("destinationResults");
    const item = list.querySelector('[aria-selected="true"]');
    return (
      item === list.lastElementChild &&
      item.getBoundingClientRect().bottom <=
        list.getBoundingClientRect().bottom + 1
    );
  });
  await input.press("Escape");
  await search("Bukit Bintang");
  assert.match(await page.locator("#destName").innerText(), /Bukit Bintang/i);
  const longDestination = "Petronas Twin Towers, Kuala Lumpur City Centre";
  await search(`https://www.google.com/maps/place/${encodeURIComponent(longDestination)}/data=!3d3.15786!4d101.71173`);
  const destinationName = page.locator("#destName");
  assert.equal(await destinationName.innerText(), longDestination);
  assert(await destinationName.evaluate((name) => name.scrollWidth <= name.clientWidth));

  const pin = page.getByRole("button", { name: `Change destination, ${longDestination}` });
  await pin.press("Enter");
  await input.waitFor();
  await input.press("Escape");
  await pin.hover();
  const pinBox = await pin.boundingBox();
  assert(pinBox);
  const x = pinBox.x + pinBox.width / 2, y = pinBox.y + pinBox.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 55, y + 20, { steps: 6 });
  await page.mouse.up();
  await page.getByRole("button", { name: "Change destination, Pinned location" }).waitFor();
  assert.equal(await destinationName.innerText(), "Pinned location");

  await search("3.11, 101.69");
  const range = page.getByRole("slider", { name: "Travel time limit" });
  await range.focus();
  await range.press("End");
  assert.equal(await range.inputValue(), "90");
  const kapas = page.getByRole("button", { name: /Kapas Suite.*46 min/ });
  await range.fill("45");
  await kapas.waitFor({ state: "hidden" });
  await range.fill("47");
  await kapas.waitFor();
  await page.getByRole("switch", { name: "Covered Walks" }).click();
  assert.equal(
    await page
      .getByRole("switch", { name: "Covered Walks" })
      .getAttribute("aria-checked"),
    "true",
  );
  await page.getByRole("button", { name: "3D buildings" }).click();
  await page.getByRole("button", { name: "3D buildings" }).click();
  await page.getByRole("button", { name: "Search or paste" }).click();
  await input.fill("48.86, 2.35");
  assert.match(await page.locator("#searchMessage").innerText(), /outside/);
  await input.press("Escape");
  await page.getByRole("button", { name: "Pick on map", exact: true }).click();
  const canvas = page.locator(".maplibregl-canvas");
  const box = await canvas.boundingBox();
  await canvas.click({
    position: { x: box.width * 0.55, y: box.height * 0.55 },
  });
  await page.locator("#pickHint").waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "Map data" }).click();
  assert.match(
    await page.getByRole("dialog").innerText(),
    /fictional|illustrative/i,
  );
  const network = await (await page.request.get(url + "/assets/network.json")).json();
  assert((await page.getByRole("dialog").innerText()).includes(`${network.provenance.serviceDate} (MYT)`));
  await page.getByRole("button", { name: "Close map data" }).click();

  await travelLimit.fill("30");
  await search("https://www.google.com/maps/place/Putrajaya+Sentral/data=!3d2.93132!4d101.67145");
  const showNearest = page.getByRole("button", { name: "Show homes within 49 min" });
  await showNearest.waitFor();
  assert.equal(await cards.count(), 0);
  await showNearest.press("Enter");
  assert.equal(await travelLimit.inputValue(), "49");
  assert.equal(await page.locator(":focus").getAttribute("id"), "limit");
  assert.deepEqual(await cards.allTextContents(), ["Melur Loft"]);
  await travelLimit.fill("60");
  assert.equal(await cards.count(), 11);
  await travelLimit.press("End");
  assert.equal(await cards.count(), 16);
  await assertHistogramCount();

  await page.getByRole("button", { name: /^Filters/ }).click();
  await form.getByLabel("Maximum", { exact: true }).fill("100");
  await form.getByRole("button", { name: "Show 0 rentals" }).click();
  const adjustFilters = page.getByRole("button", { name: "Adjust filters" });
  await adjustFilters.waitFor();
  assert.equal(await page.getByRole("button", { name: /^Show homes within/ }).count(), 0);
  await adjustFilters.click();
  await form.getByRole("button", { name: "Reset filters" }).click();
  await form.getByRole("button", { name: "Show 16 rentals" }).click();

  await search("https://www.google.com/maps/place/Mantin/data=!3d2.82571!4d101.89379");
  const changeDestination = page.getByRole("button", { name: "Change destination", exact: true });
  await changeDestination.click();
  await input.waitFor();
  await input.press("Escape");
  assert.equal(await cards.count(), 0);

  for (const path of [
    "/admin",
    "/tracker",
    "/api/listings",
    "/api/outreach",
    "/.env.local",
  ]) {
    const res = await page.request.get(url + path);
    assert.equal(res.status(), 404, path);
  }
  assert.deepEqual(errors, []);
  console.log("Desktop atlas passed on Chromium " + browser.version() + ".");
} finally {
  await browser?.close();
  lines.close();
  server.kill();
}
