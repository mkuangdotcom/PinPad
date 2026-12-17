// Run against the built export. The temporary server binds only to loopback.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { chromium } from "playwright";

const server = spawn(process.execPath, ["atlas/preview.mjs"], {
  env: { ...process.env, PINPAD_ATLAS_PORT: "0" },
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
  await page.goto(url + "/?dataset=sample&line=KGL");
  const initialPin = page.getByRole("button", { name: "Change destination, Petronas Twin Towers" });
  await initialPin.waitFor();
  assert.equal(await initialPin.innerText(), "");
  const header = page.getByRole("banner");
  assert.match(await header.innerText(), /\bPinpad\b/);
  assert.match(await page.title(), /^Pinpad/);
  const datasetPicker = header.getByRole("combobox", { name: "Rental dataset" });
  assert.equal(await datasetPicker.inputValue(), "sample");
  assert.equal(await header.getByRole("button", { name: /Rental atlas|Trip sheet/ }).count(), 0);
  assert.equal(await page.getByRole("button", { name: "Pick on map", exact: true }).innerText(), "");
  assert.equal(await page.getByRole("button", { name: "Search or paste", exact: true }).innerText(), "");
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
  const bayuCard = page.getByRole("button", { name: /Bayu Apartment.*Bukit Bintang/ });
  assert.match(await bayuCard.locator(".rowTime").innerText(), /^\d+ min$/);
  assert.equal(await bayuCard.locator(".rowTime svg").count(), 0);
  const bayuRow = page.locator(".row", { hasText: "Bayu Apartment" });
  const bayuWalk = bayuRow.getByRole("button", { name: "Walk to station from Bayu Apartment" });
  await bayuWalk.click();
  assert.equal(await bayuWalk.getAttribute("aria-pressed"), "true");
  assert.match(await bayuRow.locator(".rowStation").innerText(), /Bukit Bintang/);
  const browse = page.getByRole("button", { name: "Browse rentals" });
  await bayuCard.press("Enter");
  await page.getByRole("heading", { name: "Bayu Apartment" }).waitFor();
  assert(await browse.evaluate(el => document.activeElement === el));
  assert.equal(await page.locator("#sheet").getByText("Selected rental", { exact: true }).count(), 0);
  assert.equal(await page.getByRole("group", { name: "Rental photos" }).count(), 0);
  assert.equal(await page.locator("#sheet .sheetPhoto").count(), 1);
  const sheetWalk = page.locator("#sheet").getByRole("button", { name: "Walk to station from Bayu Apartment" });
  assert.equal(await sheetWalk.getAttribute("aria-pressed"), "true");
  await sheetWalk.click();
  assert.equal(await sheetWalk.getAttribute("aria-pressed"), "false");
  await browse.click();
  assert(await bayuCard.evaluate(el => document.activeElement === el));
  await page.getByRole("button", { name: "Close listing preview" }).click();
  await page.getByRole("button", { name: /^Bayu Apartment · RM/ }).click();
  assert.equal(await browse.count(), 0);
  await page.getByRole("button", { name: "View trip" }).click();
  await page.getByRole("heading", { name: "Bayu Apartment" }).waitFor();
  await browse.click();

  const jatiCard = page.getByRole("button", { name: /^Jati Courtyard.*Private room/ });
  await jatiCard.click();
  const gallery = page.getByRole("group", { name: "Rental photos" });
  const firstPhoto = gallery.getByRole("button", { name: "Photo 1 of 2" });
  const secondPhoto = gallery.getByRole("button", { name: "Photo 2 of 2" });
  const currentPhoto = page.locator('[aria-current="true"]');
  await firstPhoto.and(currentPhoto).waitFor();
  await secondPhoto.click();
  await secondPhoto.and(currentPhoto).waitFor();
  const eveningPhoto = gallery.getByRole("img", { name: "Jati Courtyard, photo 2 of 2" });
  assert.equal(await eveningPhoto.getAttribute("src"), "/assets/rooms/sena.jpg");
  await browse.click();
  await jatiCard.click();
  await firstPhoto.and(currentPhoto).waitFor();
  await browse.click();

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
  const travelLimit = page.getByRole("slider", { name: "Commute time" });
  const areaLimit = page.getByRole("slider", { name: "Area within" });
  const allBars = await barTitles.evaluateAll((items) => items.map((item) => item.title));
  assert.equal(await travelLimit.inputValue(), "30");
  assert.deepEqual(await page.locator(".timeBounds").first().locator("span").allTextContents(), ["15 min", "90 min"]);
  assert.equal(await areaLimit.inputValue(), "30");
  await areaLimit.focus();
  await areaLimit.press("End");
  assert.equal(await areaLimit.inputValue(), "90");
  await areaLimit.press("ArrowLeft");
  assert.equal(await areaLimit.getAttribute("aria-valuetext"), "89 minutes");
  await areaLimit.fill("30");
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
  assert.match(await page.locator(".legs").innerText(), /Ampang Point/i);
  await page.getByRole("button", { name: "Browse rentals" }).click();

  await page.keyboard.press("Control+k");
  await input.fill("Bukit Bintang");
  await page.waitForFunction(() => document.querySelectorAll("#destinationResults li").length === 7);
  await input.press("ArrowUp"); // Wrap to the last option.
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
  const range = page.getByRole("slider", { name: "Commute time" });
  await range.focus();
  await range.press("End");
  assert.equal(await range.inputValue(), "90");
  const kapas = page.getByRole("button", { name: /Kapas Suite.*46 min/ });
  await range.fill("45");
  await kapas.waitFor({ state: "hidden" });
  await range.fill("47");
  await kapas.waitFor();
  assert.equal(await page.getByRole("switch", { name: "Covered Walks" }).count(), 0);
  await page.getByRole("button", { name: "3D buildings" }).click();
  await page.waitForFunction(
    () => document.getElementById("base")?.dataset.pitch === "52",
  );
  await page.locator(".maplibregl-canvas").focus();
  await page.keyboard.down("Shift");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.up("Shift");
  await page.waitForFunction(
    () => document.getElementById("base")?.dataset.pitch === "42",
  );
  await page.getByRole("button", { name: "3D buildings" }).click();
  await page.waitForFunction(
    () => document.getElementById("base")?.dataset.pitch === "0",
  );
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

  await page.goto(url + "/?dataset=sample");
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
  await applyWalkLimit("10");
  await assertMatches(["Bayu Apartment", "Kiara Rooms"]);
  await inspectTrip("Bayu Apartment", "Entrance A");
  assert.match(await page.locator(".legs").innerText(), /Estimated direct walk/);
  assert.match(await page.locator(".accessPanel").innerText(), /4\.0 min est\. · 307 m/);
  await assertEntranceOnMap("bayu", true);
  await browse.click();
  await inspectTrip("Kiara Rooms", "Entrance A");
  assert.match(await page.locator(".legs").innerText(), /Board at Imbi/i);
  await assertEntranceOnMap("kiara", true);
  await browse.click();

  await applyWalkLimit("15");
  await assertMatches(["Bayu Apartment", "Jati Courtyard", "Balau Flat", "Kiara Rooms", "Ara Apartment"]);
  await page.getByRole("button", { name: /^Balau Flat · RM/ }).press("Enter");
  const balauPreview = page.getByRole("article", { name: "Selected rental preview" });
  const balauWalk = await balauPreview.locator(".ticketAccess").innerText();
  assert.match(balauWalk, /min est\. to .*Entrance F/);
  assert.equal(balauWalk, await page.locator(".row", { hasText: "Balau Flat" }).locator(".rowStation").innerText());
  await balauPreview.getByRole("button", { name: "Close listing preview" }).click();
  await inspectTrip("Balau Flat", "Entrance F");
  await assertEntranceOnMap("balau", true);
  await browse.click();

  await applyWalkLimit("20");
  await inspectTrip("Seri Mansard", "Entrance unverified");
  assert.match(await page.locator(".accessPanel").innerText(), /Station-centre estimate/);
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

  // The public atlas always opens the rental map, including old timetable links.
  const areaToggle = page.getByRole("switch", { name: "Commute area", exact: true });
  async function waitForArea(minute, visible = true) {
    await page.waitForFunction(({ minute, visible }) => {
      const { fill, cells } = window.travelArea;
      return cells.some(n => n > 0) && fill?.filter?.[2] === minute &&
        (fill.layout.visibility !== "none") === visible;
    }, { minute, visible });
    return page.evaluate(() => window.travelArea);
  }
  await page.goto(url + "/?dataset=sample&morning=klcc&departure=07:50");
  await waitForArea(30);
  assert.equal(await page.getByRole("button", { name: /morning timetable|quick estimate/i }).count(), 0);
  assert.equal(await page.getByText(/leave home at/i).count(), 0);
  await page.getByRole("button", { name: "Map data" }).click();
  assert.equal(await page.getByRole("link", { name: /timetable/i }).count(), 0);
  await page.keyboard.press("Escape");
  const pinStyle = await page.locator(".destination").evaluate(el => getComputedStyle(el, "::before").backgroundColor);
  assert.equal(pinStyle, "rgb(201, 40, 56)");
  assert.equal(await page.locator(".mapTitle strong").innerText(), "Kuala Lumpur");
  await page.goto(url + "/?dataset=sample&place=bandar-utama&limit=60");
  await page.getByRole("button", { name: "Change destination, Bandar Utama · First Avenue" }).waitFor();
  const first = await waitForArea(60);
  assert.deepEqual(first.fill.paint["fill-color"].slice(3),
    [15, "#22a06b", 40, "#e7a100", 65, "#d64550", 90, "#7f1d2b"]);
  assert.equal(first.fill.paint["fill-opacity"], 0.22);
  const homes = await cards.allTextContents();
  assert.equal(homes.length, 15);
  await page.emulateMedia({ forcedColors: "active" });
  async function switchPaint() {
    return areaToggle.locator(".switch").evaluate(track => ({
      track: getComputedStyle(track).backgroundColor,
      thumb: getComputedStyle(track, "::after").backgroundColor,
      position: getComputedStyle(track, "::after").transform,
    }));
  }
  const onPaint = await switchPaint();
  assert.notEqual(onPaint.thumb, onPaint.track);
  await areaToggle.focus();
  await areaToggle.press("Space");
  await waitForArea(60, false);
  const offPaint = await switchPaint();
  assert.notEqual(offPaint.thumb, offPaint.track);
  assert.notEqual(offPaint.position, onPaint.position);
  await page.emulateMedia({ forcedColors: "none" });
  await assertMatches(homes);
  assert.equal(await areaLimit.count(), 0);
  await travelLimit.fill("15");
  await waitForArea(60, false);
  await assertMatches([]);
  await areaToggle.click();
  assert.equal(await areaLimit.inputValue(), "60");
  await areaLimit.fill("15");
  await waitForArea(15);
  await assertMatches([]);
  await travelLimit.fill("90");
  await waitForArea(15);
  await areaLimit.fill("90");
  const wide = await waitForArea(90);
  assert.equal(wide.updates, first.updates);
  assert.equal(await cards.count(), 16);
  await assertMatches(await cards.allTextContents());
  await search("3.151, 101.711");
  await page.waitForFunction(old => window.travelArea.updates > old && window.travelArea.cells.some(n => n), wide.updates);
  await waitForArea(90);

  await page.goto(url + "/?dataset=sample&place=bandar-utama&limit=60&area=45");
  await waitForArea(45);
  assert.equal(await travelLimit.inputValue(), "60");
  assert.equal(await areaLimit.inputValue(), "45");

  await page.goto(url + "/?dataset=sample&line=KGL&place=bandar-utama&limit=60");
  await waitForArea(60);
  const lineHomes = await cards.allTextContents();
  assert.equal(lineHomes.length, 5);
  await assertMatches(lineHomes);
  await page.waitForFunction(() => {
    const bounds = document.getElementById("map").getBoundingClientRect();
    return [...document.querySelectorAll(".pin")].every(button => {
      const pin = button.getBoundingClientRect();
      return pin.left >= bounds.left && pin.right <= bounds.right &&
        pin.top >= bounds.top && pin.bottom <= bounds.bottom;
    });
  });

  for (const path of ["/morning", "/morning/", "/morning.html", "/assets/morning-commutes.json",
    "/assets/morning-trips.json", "/assets/morning-inputs/sha256.json", "/assets/morning-area/grid.json",
    "/admin", "/tracker", "/api/listings", "/api/outreach", "/.env.local"]) {
    const res = await page.request.get(url + path);
    assert.equal(res.status(), 404, path);
  }

  // The static export opens on the committed, dated listing snapshot.
  await page.goto(url + "/?limit=90");
  await cards.first().waitFor();
  assert.equal(await datasetPicker.inputValue(), "listings");
  assert.deepEqual(await datasetPicker.locator("option").evaluateAll((options) => options.map((option) => option.value)),
    ["listings", "sourced", "sample"]);
  assert.equal(await page.locator(".scrapedAt").count(), 0);
  assert(await page.locator(".row img").count() > 0);
  const snapshotSources = await page.locator(".rowSource").allInnerTexts();
  assert(snapshotSources.length > 0 && snapshotSources.every((name) => ["SpeedHome", "Roomz", "BeLive", "MPSepang", "Mudah", "iBilik"].includes(name.split(" · ")[0])));
  const snapshotCounts = await page.locator(".localSourceSummary").innerText();
  assert.match(snapshotCounts, /Mudah \d+/);
  assert.match(snapshotCounts, /iBilik \d+/);
  await page.getByRole("button", { name: "Map data" }).click();
  const snapshotData = page.getByRole("dialog", { name: "About this map" });
  await snapshotData.getByText(/^Rental listings snapshot\. Last scraped /).waitFor();
  assert((await snapshotData.locator(".localSourceChecks li").allInnerTexts()).every((line) => /· \d+ listings? · scraped .+ \(MYT\)$/.test(line)));
  await page.keyboard.press("Escape");

  await page.goto(url + "/?dataset=sourced&limit=90");
  await cards.first().waitFor();
  assert.equal(await datasetPicker.inputValue(), "sourced");
  assert.equal(await datasetPicker.locator('option[value="local"]').count(), 0);
  assert.equal(await page.locator(".row img").count(), 0);
  assert.equal(await page.locator(".row .homePlaceholder").count(), await cards.count());
  const browseAll = page.getByRole("button", { name: /^Browse all \d+$/ });
  const allProgrammes = Number((await browseAll.innerText()).split(" ").at(-1));
  await browseAll.click();
  const programmes = page.getByRole("dialog", { name: "Housing programmes" });
  await programmes.waitFor();
  assert.equal(await programmes.getByRole("link", { name: /^View project source/ }).count(), allProgrammes);
  await programmes.getByRole("button", { name: "Close rental sources" }).click();
  const sortPicker = page.getByRole("combobox", { name: "Sort rentals" });
  await sortPicker.selectOption("price");
  await page.locator(".pin").first().waitFor();
  await page.getByRole("button", { name: "Fit rental and destination" }).click();
  await page.locator(".pin:not(.dot)").first().click();
  const preview = page.getByRole("article", { name: "Selected rental preview" });
  const sourceLinkName = /^View (project source|original listing)/;
  async function readSource(surface, pin = "Development pin") {
    const link = surface.getByRole("link", { name: sourceLinkName });
    await link.waitFor();
    assert.equal(await link.getAttribute("target"), "_blank");
    assert.deepEqual((await link.getAttribute("rel")).split(/\s+/).sort(), ["noopener", "noreferrer"]);
    const sourceUrl = new URL(await link.getAttribute("href"));
    assert.equal(sourceUrl.protocol, "https:");
    const metadata = surface.locator(".rentalSource");
    const text = await metadata.innerText();
    assert(text.includes(pin));
    const when = metadata.locator("time").first();
    const date = new Intl.DateTimeFormat("en-MY", {
      dateStyle: "medium",
      timeZone: "Asia/Kuala_Lumpur",
    }).format(new Date(await when.getAttribute("datetime")));
    assert.match(await when.innerText(), /^Updated (?:just now|\d+ (?:min|hr|days?) ago)$/);
    assert.equal(await when.getAttribute("title"), "Atlas refresh · " + date + " (MYT)");
    if ((await link.innerText()).startsWith("View project source")) {
      assert.match(text, /Vacancy unknown/);
    }
    return { url: sourceUrl.href, text };
  }
  const previewSource = await readSource(preview);
  const previewName = await preview.locator("h3").innerText();
  const previewRow = page.locator(".row").filter({ has: page.locator(".rowTitle", { hasText: previewName }) }).first();
  assert.equal(await previewRow.count(), 1);
  const rowWalk = await previewRow.locator(".rowStation").allInnerTexts();
  assert.deepEqual(await preview.locator(".ticketAccess").allInnerTexts(), rowWalk);
  assert.equal(await preview.locator("img").count(), 0);
  await preview.getByRole("button", { name: "View trip" }).click();
  const sheet = page.locator("#sheet");
  assert.deepEqual(await readSource(sheet), previewSource);
  assert.match(await sheet.locator(".tripTotal").innerText(), /minutes from development pin/);
  assert.equal(await sheet.locator("img").count(), 0);
  assert.equal(await sheet.locator(".sheetHomeIcon").count(), 1);

  await datasetPicker.focus();
  await datasetPicker.selectOption("sample");
  await page.locator(".row img").first().waitFor();
  assert.equal(new URL(page.url()).searchParams.get("dataset"), "sample");
  assert.equal(await sheet.count(), 0);
  assert(await datasetPicker.evaluate(select => select === document.activeElement));
  assert.equal(await travelLimit.inputValue(), "90");
  assert.equal(await sortPicker.inputValue(), "price");
  await page.goBack();
  await page.locator(".row .homePlaceholder").first().waitFor();
  assert.equal(await datasetPicker.inputValue(), "sourced");
  assert.equal(await travelLimit.inputValue(), "90");
  assert.equal(await sortPicker.inputValue(), "price");

  // Kuala Lumpur midnight is 16:00 UTC. The fictional notices share a
  // public landmark south of KL, beyond the initial commute limit.
  const localEndpoint = url + "/local-rentals.json";
  const localRental = {
    id: "sepang-fictional-a",
    name: "Fictional council unit A",
    area: "KLIA, Sepang",
    type: "Apartment",
    price: 500,
    lng: 101.7099,
    lat: 2.74558,
    source: { name: "MPSepang", url: "https://example.com/council-notices" },
    kind: "listing",
    priceBasis: "Minimum monthly bid",
    locationPrecision: "development",
    closesOn: "2026-12-12",
  };
  const localRentalB = {
    ...localRental,
    id: "sepang-fictional-b",
    name: "Fictional council unit B",
    price: 650,
    source: { ...localRental.source, url: "https://example.com/council-notice-b" },
  };
  const localRentalC = {
    ...localRental,
    id: "sepang-fictional-c",
    name: "Fictional council unit C",
    price: 750,
  };
  const localRoom = {
    id: "belive-fictional-room",
    photoScope: "room-type",
    photos: ["https://d22mswjtbctm8c.cloudfront.net/Malaysia/production/general/fixture.jpg"],
    name: "Fictional private room",
    area: "KLCC",
    type: "Room",
    price: 980,
    lng: 101.7172,
    lat: 3.1569,
    source: { name: "BeLive", url: "https://example.com/rooms/fictional" },
    kind: "listing",
    priceBasis: "Advertised room rate, varies by term",
    locationPrecision: "development",
    checkedAt: "2026-12-09T16:00:00Z",
    freshThrough: "2026-12-12T16:00:00Z",
  };
  const latestCheck = "2026-12-12T09:00:00Z";
  const success = { schemaVersion: 1, checkedAt: latestCheck };
  let envelope = {
    ...success,
    homes: [
      localRoom,
      localRental,
      localRentalB,
      localRentalC,
      { ...localRental, id: "sepang-fictional-expired", name: "Expired fictional unit", closesOn: "2026-12-11" },
    ],
  };
  await page.route(localRoom.photos[0], (route) =>
    route.fulfill({ path: "atlas/public/assets/rooms/cendana.jpg", contentType: "image/jpeg" }));
  await page.route(localEndpoint, (route) => route.fulfill({ json: envelope }));
  await page.clock.setFixedTime("2026-12-12T15:58:00Z");
  await page.goto(url + "/");
  await browseAll.waitFor();
  assert.equal(await datasetPicker.inputValue(), "local");
  assert.deepEqual(await cards.allTextContents(), [localRoom.name]);
  assert.equal(await page.locator(".rowSource").innerText(), "BeLive");
  const roomPin = page.getByRole("button", { name: /^Fictional private room · From RM 980/ });
  await roomPin.click();
  assert.match(await preview.innerText(), /From RM 980/);
  assert.equal((await readSource(preview)).url, localRoom.source.url);
  const sourceImage = preview.getByRole("img", { name: "Room-type photo from BeLive" });
  await sourceImage.evaluate((img) => img.decode());
  assert.equal(await sourceImage.getAttribute("src"), localRoom.photos[0]);
  assert.equal(await preview.locator(".rentalSource time").first().innerText(), "Updated 2 days ago");
  await preview.getByRole("button", { name: "Close listing preview" }).click();
  assert.equal(await browseAll.innerText(), "Browse all 4");
  await browseAll.click();
  const listings = page.getByRole("dialog", { name: "Rental listings" });
  await listings.waitFor();
  const localCards = listings.getByRole("listitem");
  assert.deepEqual(await listings.getByRole("heading", { level: 3 }).allTextContents(), [
    localRoom.name, localRental.name, localRentalB.name, localRentalC.name,
  ]);
  const councilCard = localCards.nth(1);
  assert.match(await councilCard.innerText(), /Minimum bid RM 500/);
  assert.equal(await councilCard.getByText(/Bids close/).locator("time").getAttribute("datetime"), localRental.closesOn);
  assert.equal(
    await councilCard.getByRole("link", { name: /^View original listing/ }).getAttribute("href"),
    localRental.source.url,
  );
  assert.equal(await localCards.first().locator("time").getAttribute("datetime"), localRoom.checkedAt);
  await listings.getByRole("button", { name: "Close rental sources" }).click();

  await search("2.748, 101.712");
  const groupPin = page.getByRole("button", { name: /^3 rentals at this pin/ });
  await groupPin.waitFor();
  assert.equal(await page.locator(".pin").count(), 1);
  await groupPin.press("Enter");
  const choices = page.getByRole("dialog", { name: "3 rentals at this pin" });
  await choices.waitFor();
  assert.deepEqual(await choices.getByRole("listitem").locator("strong").allTextContents(), [
    localRental.name, localRentalB.name, localRentalC.name,
  ]);
  await page.keyboard.press("Escape");
  await choices.waitFor({ state: "hidden" });
  assert(await groupPin.evaluate((pin) => pin === document.activeElement));
  await groupPin.click();
  await choices.getByRole("button", { name: /^Fictional council unit B.*Minimum bid RM 650/ }).press("Enter");
  await preview.getByRole("heading", { name: localRentalB.name }).waitFor();
  assert.equal((await readSource(preview)).url, localRentalB.source.url);
  await preview.getByRole("button", { name: "View trip" }).click();
  await sheet.getByRole("heading", { name: localRentalB.name }).waitFor();
  assert.equal((await readSource(sheet)).url, localRentalB.source.url);
  await browse.click();
  await preview.getByRole("button", { name: "Close listing preview" }).click();

  await page.getByRole("button", { name: /^Filters/ }).click();
  await form.getByLabel("Maximum", { exact: true }).fill("700");
  await form.getByRole("button", { name: "Show 2 rentals" }).click();
  const filteredPin = page.getByRole("button", { name: /^2 rentals at this pin/ });
  await filteredPin.click();
  const filteredChoices = page.getByRole("dialog", { name: "2 rentals at this pin" });
  await filteredChoices.waitFor();
  assert.deepEqual(await filteredChoices.getByRole("listitem").locator("strong").allTextContents(), [
    localRental.name, localRentalB.name,
  ]);
  await filteredChoices.getByRole("button", { name: /^Fictional council unit A/ }).click();
  await preview.getByRole("heading", { name: localRental.name }).waitFor();
  assert.equal((await readSource(preview)).url, localRental.source.url);

  await datasetPicker.selectOption("sourced");
  assert.equal(new URL(page.url()).searchParams.get("dataset"), "sourced");
  await page.reload();
  await browseAll.waitFor();
  assert.equal(await datasetPicker.inputValue(), "sourced");
  await datasetPicker.selectOption("local");
  assert.equal(new URL(page.url()).searchParams.get("dataset"), "local");
  await page.clock.setFixedTime("2026-12-12T16:00:00Z");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.getByText("No current rental listings").waitFor();
  assert.equal(await browseAll.count(), 0);

  await page.clock.setFixedTime("2026-12-12T15:58:00Z");
  envelope = {
    ...success,
    homes: [localRoom],
    sources: [
      { name: "BeLive", status: "available", checkedAt: localRoom.checkedAt, count: 1 },
      { name: "MPSepang", status: "missing", checkedAt: null, count: 0 },
    ],
  };
  const dataButton = page.getByRole("button", { name: "Map data" });
  const mapData = page.getByRole("dialog", { name: "About this map" });
  await page.goto(url + "/?dataset=local");
  await page.getByRole("status").filter({ hasText: /MPSepang snapshot missing · 1 listing in this feed/ }).waitFor();
  assert.equal(await browseAll.innerText(), "Browse all 1");
  await dataButton.click();
  await mapData.getByText(/BeLive · 1 listing · Updated/).waitFor();
  await mapData.getByText(/MPSepang · Snapshot missing · 0 listings/).waitFor();

  const speedHome = {
    ...localRoom, id: "speedhome-42", name: "Fictional SpeedHome flat", price: 1400, type: "Whole unit",
    source: { name: "SpeedHome", url: "https://speedhome.com/details/fictional-home-test123" },
    locationPrecision: "publisher", availableFrom: "2027-01-20", priceBasis: "Advertised monthly rent",
    photos: [], photoScope: undefined,
  };
  envelope = {
    ...success, homes: [speedHome],
    sources: [{ name: "SpeedHome", status: "available", count: 1, lastCount: 1,
      checkedAt: speedHome.checkedAt, freshThrough: speedHome.freshThrough }],
  };
  await page.goto(url + "/?dataset=local");
  const speedPin = page.getByRole("button", { name: /^Fictional SpeedHome flat · RM 1,400/ });
  await speedPin.waitFor();
  await page.waitForFunction(() => {
    const pin = [...document.querySelectorAll(".pin")].find((el) =>
      el.getAttribute("aria-label")?.startsWith("Fictional SpeedHome flat"),
    );
    if (!pin) return false;
    const box = pin.getBoundingClientRect();
    const key = [Math.round(box.x), Math.round(box.y), Math.round(box.width), Math.round(box.height)].join(",");
    const settled = pin.dataset.settled === key && box.width > 20 && box.top >= 0 && box.left >= 0
      && box.bottom <= window.innerHeight && box.right <= window.innerWidth;
    pin.dataset.settled = key;
    return settled;
  });
  await speedPin.click();
  assert.equal((await readSource(preview, "Publisher map pin")).url, speedHome.source.url);
  assert.equal(await preview.getByText(/Available from/).locator("time").getAttribute("datetime"), "2027-01-20");
  await preview.getByRole("button", { name: "View trip" }).click();
  assert.match(await sheet.locator(".tripTotal").innerText(), /minutes from publisher map pin/);
  assert.equal((await readSource(sheet, "Publisher map pin")).url, speedHome.source.url);
  await dataButton.click();
  await mapData.getByText(/SpeedHome · 1 listing · Updated/).waitFor();
  await page.clock.setFixedTime(speedHome.freshThrough);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await mapData.getByText(/SpeedHome · Snapshot expired · 0 listings · 1 at last refresh/).waitFor();
  await page.clock.setFixedTime("2026-12-12T15:58:00Z");

  const mudahRoom = {
    ...localRoom, id: "mudah-42", name: "Fictional Mudah room", price: 650, type: "Small room",
    source: { name: "Mudah", url: "https://www.mudah.my/fictional-room-42.htm" },
    locationPrecision: "area", priceBasis: "Advertised monthly rent",
    photos: [], photoScope: undefined, lng: 101.41, lat: 2.72,
  };
  envelope = {
    ...success, homes: [mudahRoom],
    sources: [{ name: "Mudah", status: "available", count: 1, lastCount: 1,
      checkedAt: mudahRoom.checkedAt, freshThrough: mudahRoom.freshThrough }],
  };
  await page.goto(url + "/?dataset=local&limit=15");
  await page.locator(".row").filter({ hasText: "Fictional Mudah room" }).click();
  assert.equal((await readSource(preview, "Approximate neighbourhood pin")).url, mudahRoom.source.url);
  assert.equal(await preview.getByRole("button", { name: "View trip" }).count(), 0);
  assert.match(await page.locator(".rowTime").innerText(), /Area pin/);
  await page.waitForFunction(() => document.querySelectorAll(".pin.approx").length === 1);

  envelope = {
    ...success,
    homes: [],
    sources: [{ name: "BeLive", status: "available", checkedAt: localRoom.checkedAt, freshThrough: localRoom.freshThrough, count: 0 }],
  };
  for (const path of ["/", "/?dataset=local"]) {
    await page.goto(url + path);
    await page.getByText("No current rental listings").waitFor();
    assert.equal(await datasetPicker.inputValue(), "local");
    await dataButton.click();
    await mapData.getByText(/BeLive · 0 listings · Updated/).waitFor();
  }

  await page.clock.setFixedTime(localRoom.freshThrough);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await mapData.getByText(/BeLive · Snapshot expired · 0 listings/).waitFor();

  envelope = {
    ...success,
    checkedAt: null,
    homes: [],
    sources: [{ name: "BeLive", status: "failed", checkedAt: null, count: 0 }],
  };
  await page.goto(url + "/?dataset=local");
  await page.getByText("No current rental listings").waitFor();
  await dataButton.click();
  await mapData.getByText(/BeLive · Refresh failed · 0 listings/).waitFor();
  assert.equal(await mapData.locator(".localSourceChecks time").count(), 0);
  await page.unroute(localEndpoint);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url + "/?dataset=sample&line=KGL");
  await cards.first().waitFor();
  const homesBox = await page.locator("#rows").boundingBox(), controlsBox = await page.locator(".setup").boundingBox();
  assert(homesBox.x >= controlsBox.x + controlsBox.width - 1 && homesBox.height >= 80);
  assert(await page.locator("body").evaluate(el => el.scrollWidth <= el.clientWidth));

  await page.setViewportSize({ width: 390, height: 420 });
  const layers = page.getByRole("button", { name: "Transit layers", exact: true });
  await layers.click();
  const mapLine = page.getByRole("combobox", { name: "Filter by line", exact: true });
  await mapLine.waitFor();
  assert(await mapLine.evaluate(select => {
    const panel = select.closest(".atlasLayers");
    const map = select.closest("#map").getBoundingClientRect();
    const bounds = panel.getBoundingClientRect();
    return panel.scrollWidth <= panel.clientWidth &&
      select.getBoundingClientRect().right < bounds.right &&
      bounds.right <= map.right && bounds.bottom <= map.bottom;
  }));
  const buses = page.getByRole("checkbox", { name: "City buses" });
  await buses.uncheck();
  assert(!(await buses.isChecked()));
  await mapLine.selectOption("KJ");
  await mapLine.waitFor({ state: "hidden" });
  assert.equal(await linePicker.inputValue(), "KJ");
  assert(await layers.evaluate(el => document.activeElement === el));

  await page.keyboard.press("Control+k");
  await input.fill("Bukit Bintang");
  const searchDialog = page.getByRole("dialog", { name: "Commute destination" });
  await page.waitForFunction(() => document.querySelectorAll("#destinationResults li").length === 7);
  assert(await searchDialog.evaluate(dialog => {
    const dialogBox = dialog.getBoundingClientRect();
    const inputBox = dialog.querySelector("input").getBoundingClientRect();
    const footer = dialog.querySelector("footer").getBoundingClientRect();
    return dialogBox.left >= 0 && dialogBox.right <= window.innerWidth &&
      dialogBox.top >= 0 && dialogBox.bottom <= window.innerHeight &&
      inputBox.right < dialogBox.right && footer.bottom <= dialogBox.bottom &&
      dialog.scrollWidth <= dialog.clientWidth;
  }));
  await input.press("ArrowUp");
  await page.waitForFunction(() => {
    const list = document.getElementById("destinationResults");
    const selected = list.querySelector('[aria-selected="true"]');
    return selected === list.lastElementChild &&
      selected.getBoundingClientRect().bottom <= list.getBoundingClientRect().bottom + 1;
  });
  await input.press("Escape");
  await searchDialog.waitFor({ state: "hidden" });
  assert.deepEqual(errors, []);
  console.log("Desktop atlas passed on Chromium " + browser.version() + ".");
} finally {
  await browser?.close();
  lines.close();
  server.kill();
}
