import { deepEqual, equal, throws } from "node:assert/strict";
import { test } from "node:test";
import { parseSepangNotice } from "../rental-sources/sepang.mjs";

const active = new Date("2030-01-10T00:00:00Z");

function vacancy({
  building = "Pangsapuri Siantan",
  unit = "Z-99-01",
  usage = "Kediaman",
  summary = "1,201.50",
  rate = "Harga Minima RM 1,201.50 sebulan",
  count = "1",
} = {}) {
  return `<tr><td>1</td><td>${building} Putra Perdana</td><td>Putra Perdana</td><td>${unit}</td><td>
    <b>Kadar Sewa Minimum : </b> RM ${summary}<br>
    <table><tbody>
      <tr><td>1.1</td><td>Tajuk Iklan</td><td>${building}, Putra Perdana (Unit ${unit})</td></tr>
      <tr><td>1.2</td><td>Bilangan Kekosongan</td><td>${count}</td></tr>
      <tr><td>1.3</td><td>Jenis Kegunaan</td><td>${usage}</td></tr>
    </tbody></table>
    <table><tbody>
      <tr><td>2.4</td><td>Kadar Sewaan</td><td><p>${rate}</p><p>Contoh syarat</p></td></tr>
    </tbody></table>
    </td></tr>`;
}

function notice(rows: string, opens = "01-01-2030", closes = "15-01-2030") {
  return `<div class="blog-wrap">
      <h3 class="title">Iklan Kekosongan Harta Khas Majlis Perbandaran Sepang Bil.1/2030</h3>
      <ul class="blog-meta"><li>${opens}</li><li>admin</li></ul>
      <p class="desc">Tarikh Tutup Permohonan : ${closes}</p>
      <table id="datatable"><thead><tr>
        <th>#</th><th>Kawasan</th><th>Alamat</th><th>Jumlah Kekosongan</th><th>Catatan</th>
      </tr></thead><tbody>${rows}</tbody></table>
    </div>`;
}

test("includes only available homes at the geolocated development and uses the official minimum monthly bid", () => {
  const html = notice(vacancy() + vacancy({ unit: "Z-99-02", usage: "Kediaman / Kedai" }) +
    vacancy({ building: "Pangsapuri Contoh", unit: "Z-99-03" }) + vacancy({ unit: "Z-99-04", count: "0" }));
  const snapshot = parseSepangNotice(html, active);
  deepEqual(snapshot, {
    schemaVersion: 1,
    checkedAt: "2030-01-10T00:00:00.000Z",
    homes: [{
      id: "sepang-siantan-z-99-01",
      name: "Pangsapuri Siantan · Z-99-01",
      area: "Putra Perdana",
      type: "Apartment",
      price: 1201.5,
      lng: 101.62081,
      lat: 2.94664,
      kind: "listing",
      locationPrecision: "development",
      priceBasis: "Minimum monthly bid",
      source: {
        name: "MPSepang",
        url: "https://epharta.mpsepang.gov.my/home/advertisement_premis#:~:text=Pangsapuri%20Siantan%2C%20Putra%20Perdana%20%28Unit%20Z%2D99%2D01%29",
      },
      closesOn: "2030-01-15",
    }],
  });
});

test("takes the notice photograph only from the residential row", () => {
  const html = notice(vacancy().replace("Pangsapuri Siantan Putra Perdana</td>",
    'Pangsapuri Siantan Putra Perdana<img src="/iklan/unit-a.png"><img src="https://example.com/logo.jpg"></td>'));
  const [home] = parseSepangNotice(html, active).homes;
  deepEqual(home.photos, ["https://epharta.mpsepang.gov.my/iklan/unit-a.png"]);
  equal(home.photoScope, "notice");
});

test("opens and closes at midnight in Malaysia, including all of the closing date", () => {
  const html = notice(vacancy());
  for (const [time, count] of [
    ["2029-12-31T15:59:59.999Z", 0],
    ["2029-12-31T16:00:00.000Z", 1],
    ["2030-01-15T15:59:59.999Z", 1],
    ["2030-01-15T16:00:00.000Z", 0],
  ] as const) {
    equal(parseSepangNotice(html, new Date(time)).homes.length, count, time);
  }
});

test("accepts a verified empty notice or a batch with no supported residential vacancies", () => {
  for (const html of [
    "<h3>Tiada kekosongan harta khas buat masa ini</h3>",
    notice(""),
    notice(vacancy({ usage: "Kedai" })),
  ]) deepEqual(parseSepangNotice(html, active).homes, []);
});

test("rejects broken notice markup and invalid application dates", () => {
  throws(() => parseSepangNotice("<h3>Maintenance</h3>", active), /Expected one/);
  throws(() => parseSepangNotice(notice(vacancy()).replace("Jumlah Kekosongan", "Revised"), active), /vacancy table/);
  throws(() => parseSepangNotice(notice(vacancy()).replace("1.3", "1.8"), active), /vacancy field 1\.3/);
  throws(() => parseSepangNotice(notice(vacancy(), "2029/12/01"), active), /notice date/);
  throws(() => parseSepangNotice(notice(vacancy(), "30-02-2030"), active), /notice date/);
  throws(() => parseSepangNotice(notice(vacancy(), "16-01-2030"), active), /precedes publication/);
  throws(() => parseSepangNotice(notice(vacancy() + vacancy()), active), /Duplicate/);
});

test("rejects conflicting rates, nonmonthly amounts and changed amount wording", () => {
  for (const options of [
    { summary: "1,200.50" },
    { rate: "Harga Minima RM 1,201.50 setahun" },
    { rate: "RM 1,201.50 sebulan" },
  ]) throws(() => parseSepangNotice(notice(vacancy(options)), active), /minimum monthly bid/);
});
