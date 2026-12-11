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
  // Capture the GeoJSON MapLibre passes to its rendering worker.
  await page.addInitScript(() => {
    const send = Worker.prototype.postMessage;
    window.tripMapData = {};
    window.travelArea = { updates: 0, cells: [] };
    Worker.prototype.postMessage = function (message, ...args) {
      const { source, data } = message.data ?? {};
      if (["journey", "trip-stations"].includes(source) && data?.type === "FeatureCollection") {
        window.tripMapData[source] = data.features;
      }
      if (source === "commute-area" && data?.type === "FeatureCollection") {
        const cells = Array(91).fill(0);
        for (const f of data.features) {
          const [a, b, c] = f.geometry.coordinates[0];
          cells[f.properties.m] += Math.round((b[0] - a[0]) / (c[1] - b[1]));
        }
        window.travelArea.cells = cells;
        window.travelArea.updates++;
      }
      const fill = message.data?.layers?.find(l => l.id === "commute-area-fill");
      if (fill) window.travelArea.fill = fill;
      return send.call(this, message, ...args);
    };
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
  const travelLimit = page.getByRole("slider", { name: "Commute limit" });
  const allBars = await barTitles.evaluateAll((items) => items.map((item) => item.title));
  assert.equal(await travelLimit.inputValue(), "30");
  assert.deepEqual(await page.locator(".timeBounds span").allTextContents(), ["15 min", "90 min"]);
  await travelLimit.focus();
  await travelLimit.press("Home");
  assert.equal(await travelLimit.inputValue(), "15");
  await travelLimit.press("ArrowRight");
  assert.equal(await travelLimit.inputValue(), "16");
  assert.equal(await travelLimit.getAttribute("aria-valuetext"), "16 minutes");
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
  const range = page.getByRole("slider", { name: "Commute limit" });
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

  await page.goto(url + "/");
  const linePicker = page.getByRole("combobox", { name: "Filter rentals by transit line" });
  await linePicker.selectOption("KGL");
  await travelLimit.fill("90");
  async function applyWalkLimit(value) {
    await page.getByRole("button", { name: /^Filters/ }).click();
    assert.equal(await line.inputValue(), "KGL");
    await form.getByLabel("Maximum walk").selectOption(value);
    await form.getByRole("button", { name: /Show .* rentals?/ }).click();
  }
  async function assertMatches(names) {
    await page.waitForFunction((count) => document.querySelectorAll(".pin").length === count, names.length);
    assert.deepEqual(await cards.allTextContents(), names);
    assert.equal(await page.locator("#count").innerText(), String(names.length));
    const pins = await page.locator(".pin").evaluateAll((buttons) =>
      buttons.map((button) => button.getAttribute("aria-label").split(" · ")[0]).sort(),
    );
    assert.deepEqual(pins, [...names].sort());
    await assertHistogramCount();
  }
  const pilotWalks = await (await page.request.get(url + "/assets/entrance-walks.json")).json();
  async function inspectTrip(home, suffix) {
    await page.getByRole("button", { name: new RegExp(home + ".*" + suffix) }).click();
    await page.getByRole("button", { name: "View trip" }).click();
  }
  async function assertEntranceOnMap(id, accessOnly) {
    const { shape, entrance } = pilotWalks.homes[id].walk;
    const pinnedDoor = await page.waitForFunction(({ shape, entrance, accessOnly }) => {
      const journeys = window.tripMapData.journey;
      const markers = window.tripMapData["trip-stations"];
      const walk = journeys?.[0];
      const marker = markers?.find((point) => point.properties.name === "Entrance " + entrance.ref);
      return walk?.properties.kind === "walk" && (!accessOnly || journeys.length === 1) &&
        JSON.stringify(walk.geometry.coordinates) === JSON.stringify(shape) &&
        marker?.geometry.coordinates[0] === entrance.lng && marker.geometry.coordinates[1] === entrance.lat;
    }, { shape, entrance, accessOnly });
    await pinnedDoor.dispose();
  }
  const showStationWalk = page.getByRole("button", { name: "Show station walk" });
  const browse = page.getByRole("button", { name: "Browse rentals" });
  await applyWalkLimit("10");
  await assertMatches(["Bayu Apartment", "Kiara Rooms"]);
  await inspectTrip("Bayu Apartment", "Entrance A");
  assert.match(await page.locator(".legs").innerText(), /Estimated direct walk/);
  assert.match(await page.locator(".accessPanel").innerText(), /4\.0 min est\. · 307 m/);
  await showStationWalk.click();
  await assertEntranceOnMap("bayu", true);
  await browse.click();
  await inspectTrip("Kiara Rooms", "Entrance A");
  assert.match(await page.locator(".legs").innerText(), /Board at Imbi/i);
  await showStationWalk.click();
  await assertEntranceOnMap("kiara", true);
  await browse.click();

  await applyWalkLimit("15");
  await assertMatches(["Bayu Apartment", "Jati Courtyard", "Balau Flat", "Kiara Rooms", "Ara Apartment"]);
  await inspectTrip("Balau Flat", "Entrance F");
  await showStationWalk.click();
  await assertEntranceOnMap("balau", true);
  await browse.click();

  await applyWalkLimit("20");
  await inspectTrip("Seri Mansard", "Entrance unverified");
  assert.match(await page.locator(".accessPanel").innerText(), /Station-centre estimate/);
  await page.getByRole("button", { name: "Show station estimate" }).click();
  await page.waitForFunction(() => {
    const [marker] = window.tripMapData["trip-stations"] ?? [];
    return marker && !marker.properties.name &&
      marker.geometry.coordinates[0] === 101.710947 && marker.geometry.coordinates[1] === 3.146503;
  });
  await browse.click();

  await search("https://www.google.com/maps/place/Pasar+Seni/data=!3d3.14261!4d101.69554");
  await inspectTrip("Bayu Apartment", "Entrance A");
  const firstLeg = page.locator(".sheetLeg").first();
  assert.match(await firstLeg.innerText(), /Walk to Bukit Bintang MRT Entrance A/);
  assert.match(await firstLeg.innerText(), /4\.0 min est\. · 307 m/);
  assert.match(await firstLeg.innerText(), /extra time inside the station/);
  await assertEntranceOnMap("bayu", false);

  // The two modes send real polygons to the map. A budget change only edits
  // the layer cutoff; a departure change replaces the underlying estimates.
  async function waitForArea(minute, visible = true) {
    await page.waitForFunction(({ minute, visible }) => {
      const { fill, cells } = window.travelArea;
      return cells.some(n => n > 0) && fill?.filter?.[2] === minute &&
        (fill.layout.visibility !== "none") === visible;
    }, { minute, visible });
    return page.evaluate(() => window.travelArea);
  }
  function cellsWithin(cells, minute) { return cells.slice(0, minute + 1).reduce((a, b) => a + b, 0); }
  await page.goto(url + "/?morning=klcc&departure=07:49");
  const workplace = page.getByRole("combobox", { name: "Morning workplace" });
  const departure = page.getByRole("combobox", { name: "Leave home at" });
  const areaToggle = page.getByRole("switch", { name: "Show commute area" });
  await workplace.waitFor();
  const firstArea = await waitForArea(30);
  assert.equal(cellsWithin(firstArea.cells, 30), 341);
  assert.deepEqual(firstArea.fill.paint["fill-color"].slice(3),
    [15, "#22a06b", 40, "#e7a100", 65, "#d64550", 90, "#7f1d2b"]);
  assert.equal(firstArea.fill.paint["fill-opacity"], 0.22);
  const durationRows = await cards.allTextContents();
  assert.equal(durationRows.length, 12);
  assert(!durationRows.includes("Kapas Suite"));
  await assertMatches(durationRows);
  await departure.selectOption({ label: "07:50 MYT" });
  await page.waitForFunction(() => window.travelArea.cells.slice(0, 31).reduce((a,b) => a+b, 0) === 342);
  const at750 = await waitForArea(30);
  const within30 = await cards.allTextContents();
  assert.equal(within30.length, 13);
  assert(within30.includes("Kapas Suite"));
  await assertMatches(within30);
  await travelLimit.fill("29");
  await waitForArea(29);
  assert(!(await cards.allTextContents()).includes("Kapas Suite"));
  await assertMatches(await cards.allTextContents());
  await travelLimit.fill("30");
  await inspectTrip("Kapas Suite", "29m 26s");
  assert.match(await page.locator(".tripTotal").innerText(), /8 of 12 within 30 min/);
  assert.match(await page.locator(".legs").innerText(), /LRT Kelana Jaya Line/);
  await page.waitForFunction(() => window.tripMapData.journey?.some(f => f.properties.kind === "estimated-ride"));
  await browse.click();
  await page.getByRole("button", { name: "Close listing preview" }).click();

  // A mouse drag from the thumb exercises the same continuous control as a renter.
  const sliderBox = await travelLimit.boundingBox();
  await page.mouse.move(sliderBox.x + 8 + (sliderBox.width - 16) * (30 - 15) / (90 - 15), sliderBox.y + sliderBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(sliderBox.x + sliderBox.width, sliderBox.y + sliderBox.height / 2, { steps: 9 });
  await page.mouse.up();
  const wide = await waitForArea(90);
  assert.equal(wide.updates, at750.updates);
  assert(cellsWithin(wide.cells, 90) > cellsWithin(wide.cells, 30));
  assert(wide.cells[40] > 0 && wide.cells[65] > 0);
  const allHomes = await cards.allTextContents();
  await areaToggle.focus();
  await areaToggle.press("Space");
  await waitForArea(90, false);
  assert.equal(await areaToggle.isChecked(), false);
  await assertMatches(allHomes);
  await travelLimit.fill("30");
  await waitForArea(30, false);
  await assertMatches(within30);
  await areaToggle.click();
  await waitForArea(30);
  await assertMatches(within30);
  await linePicker.selectOption("KGL");
  await inspectTrip("Bayu Apartment", "Entrance A");
  await showStationWalk.click();
  await assertEntranceOnMap("bayu", true);
  await browse.click();
  await linePicker.selectOption("");
  await travelLimit.fill("30");
  await workplace.selectOption("kl-sentral");
  await departure.selectOption("0");
  await page.waitForFunction(() => document.getElementById("count").innerText === "12");
  await assertMatches(await cards.allTextContents());
  await workplace.selectOption("bandar-utama");
  await page.getByText("No rentals in reach", { exact: true }).waitFor();
  await assertMatches([]);
  await page.getByRole("button", { name: "Morning timetable", exact: true }).click();
  assert.equal(await workplace.inputValue(), "bandar-utama");
  await page.getByRole("button", { name: "Quick estimate", exact: true }).click();
  assert.match(await destinationName.innerText(), /Bandar Utama/);
  await search("3.151, 101.711");
  await page.waitForFunction(() => window.travelArea.cells.reduce((a,b) => a+b, 0) > 4368);
  await waitForArea(30);
  await travelLimit.fill("15");
  await waitForArea(15);
  await assertMatches(await cards.allTextContents());

  await page.goto(url + "/?place=bandar-utama&limit=60");
  await page.getByRole("button", { name: "Change destination, Bandar Utama · First Avenue" }).waitFor();
  await waitForArea(60);
  const bandarHomes = await cards.allTextContents();
  assert.equal(bandarHomes.length, 15);
  await areaToggle.click();
  await waitForArea(60, false);
  await assertMatches(bandarHomes);
  await travelLimit.fill("15");
  await waitForArea(15, false);
  await assertMatches([]);
  await areaToggle.click();
  await waitForArea(15);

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
  await page.goto(url);
  await page.getByRole("button", { name: "Map data" }).click();
  await page.getByRole("link", { name: "Compare morning timetable commutes" }).click();
  const commuteTo = page.getByRole("combobox", { name: "Commute to" });
  await commuteTo.waitFor();
  const nav = await page.locator(".morning-nav").boundingBox();
  const title = await page.getByRole("heading", { level: 1 }).boundingBox();
  assert(nav.y + nav.height <= title.y);
  const kapasRow = page.getByRole("row", { name: /Kapas Suite/ });
  assert.match(await kapasRow.innerText(), /156 of 372/);
  assert.match(await page.getByRole("row", { name: /Seri Mansard/ }).innerText(), /Unknown/);
  await page.getByRole("combobox", { name: "Leave home at" }).selectOption("8");
  assert.match(await kapasRow.innerText(), /of 12/);
  await commuteTo.selectOption("kl-sentral");
  await page.getByRole("combobox", { name: "Leave home at" }).selectOption("all");
  assert.match(await page.getByRole("row", { name: /Nila Studio/ }).innerText(), /2 of 372/);
  await commuteTo.selectOption("klcc");
  await page.getByRole("combobox", { name: "Leave home at" }).selectOption("11");
  const morningLimit = page.getByRole("slider", { name: "Commute limit" });
  await morningLimit.press("Home");
  for (let n = 5; n < 14; n++) await morningLimit.press("ArrowRight");
  const suriRow = page.getByRole("row", { name: /Suri Corner/ });
  assert.match(await suriRow.innerText(), /Over limit in pilot/);
  assert.match(await suriRow.innerText(), /14m 02s/);
  await morningLimit.press("End");
  await page.getByRole("columnheader", { name: "Within 90 min" }).waitFor();
  await commuteTo.selectOption("bandar-utama");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await commuteTo.waitFor();
  assert.equal(await page.getByRole("rowheader").count(), 16);
  assert(await page.locator(".morning").evaluate(el => el.scrollWidth <= el.clientWidth));
  await page.getByRole("link", { name: "← Rental atlas" }).click();
  await page.getByRole("button", { name: "Map data" }).waitFor();
  await page.goto(url + "/?line=KGL&morning=klcc&departure=07:50");
  await cards.first().waitFor();
  const homesBox = await page.locator("#rows").boundingBox(), controlsBox = await page.locator(".setup").boundingBox();
  assert(homesBox.x >= controlsBox.x + controlsBox.width - 1 && homesBox.height >= 80);
  assert(await page.locator("body").evaluate(el => el.scrollWidth <= el.clientWidth));
  // Simulate a home now located away from its measured morning origin.
  await page.route("**/assets/morning-commutes.json", async route => {
    const response = await route.fetch(), saved = await response.json();
    for (const place of saved.destinations) place.homes.find(h => h.home === "kapas").origin[0] += 0.01;
    await route.fulfill({ response, json: saved });
  });
  await page.goto(url + "/?morning=klcc&departure=07:50");
  await page.getByText(/2 without a verified estimate/).waitFor();
  await assertMatches(within30.filter(name => name !== "Kapas Suite"));
  await page.unroute("**/assets/morning-commutes.json");
  await page.route("**/assets/morning-trips.json", async route => {
    const response = await route.fetch(), stale = await response.json();
    stale.snapshotId = "earlier-build";
    await route.fulfill({ response, json: stale });
  });
  await page.reload();
  await page.getByText(/Morning times are unavailable/).waitFor();
  assert.equal(await cards.count(), 0);
  await page.unroute("**/assets/morning-trips.json");
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await cards.first().waitFor();
  await assertMatches(within30);
  assert.deepEqual(errors, []);
  console.log("Desktop atlas passed on Chromium " + browser.version() + ".");
} finally {
  await browser?.close();
  lines.close();
  server.kill();
}
