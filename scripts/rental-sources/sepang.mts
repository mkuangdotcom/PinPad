import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import type { IncomingMessage } from "node:http";
import { get } from "node:https";
import { dirname, resolve } from "node:path";
import * as tls from "node:tls";
import { pathToFileURL } from "node:url";
import { load } from "cheerio";
import { isPublisherPhoto, malaysiaDay, validateRentalSources } from "../../atlas/lib/rental-sources.mjs";

const noticeUrl = "https://epharta.mpsepang.gov.my/home/advertisement_premis";
const maxNoticeBytes = 1024 * 1024;
// OpenStreetMap way 1277872929 identifies the development, including several apartment blocks.
const siantan = { name: "Pangsapuri Siantan", area: "Putra Perdana", lat: 2.94664, lng: 101.62081 };
const money = "(\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.(\\d{2}))?";
const monthlyRate = new RegExp(`^Harga Minima RM\\s*${money} sebulan[.]?$`, "i");
const summaryRate = new RegExp(`^Kadar Sewa Minimum\\s*:\\s*RM\\s*${money}(?: sebulan)?$`, "i");

function normalize(text: string) {
  return text.replace(/\s+/gu, " ").trim();
}

function readDate(text: string) {
  const match = /^(\d{2})-(\d{2})-(\d{4})$/.exec(text);
  if (!match) throw new Error("Unexpected MPSepang notice date");
  const [, day, month, year] = match;
  const isoDate = `${year}-${month}-${day}`;
  const parsed = new Date(`${isoDate}T00:00:00Z`);
  if (!Number.isFinite(parsed.valueOf()) || !parsed.toISOString().startsWith(isoDate)) {
    throw new Error("Invalid MPSepang notice date");
  }
  return isoDate;
}

function amount(match: RegExpExecArray) {
  return Number(`${match[1].replaceAll(",", "")}.${match[2] ?? "00"}`);
}

type SepangHome = typeof siantan & {
  id: string;
  type: "Apartment";
  price: number;
  kind: "listing";
  locationPrecision: "development";
  priceBasis: "Minimum monthly bid";
  source: { name: "MPSepang"; url: string };
  closesOn: string;
  photos?: string[];
  photoScope?: "notice";
};

export function parseSepangNotice(html: string, checkedAt: Date) {
  const $ = load(html);
  const homes: SepangHome[] = [];
  const snapshot = { schemaVersion: 1 as const, checkedAt: checkedAt.toISOString(), homes };
  const batches = $(".blog-wrap").filter((_, element) =>
    /^Iklan Kekosongan Harta Khas Majlis Perbandaran Sepang\b/i.test(normalize($(element).find("h3.title").text())),
  );

  // An explicit empty notice may be shown without the listing table.
  if (!batches.length && $("h3, p, .alert").toArray().some(element =>
    /^Tiada kekosongan (?:harta khas|premis) buat masa ini[.!]?$/i.test(normalize($(element).text())),
  )) return snapshot;
  if (batches.length !== 1) throw new Error("Expected one MPSepang vacancy notice");

  const published = normalize(batches.find(".blog-meta > li:first-child").text());
  const closing = /^Tarikh Tutup Permohonan\s*:\s*(\S+)$/i.exec(normalize(batches.find("p.desc").text()));
  const opensOn = readDate(published);
  const closesOn = readDate(closing?.[1] ?? "");
  if (opensOn > closesOn) throw new Error("MPSepang closing date precedes publication");
  const today = malaysiaDay(checkedAt);
  if (today < opensOn || today > closesOn) return snapshot;

  const table = batches.find("table#datatable");
  const headings = table.find("thead > tr > th").map((_, cell) => normalize($(cell).text())).get();
  if (table.length !== 1 || headings.join("|") !== "#|Kawasan|Alamat|Jumlah Kekosongan|Catatan" ||
      table.children("tbody").length !== 1) {
    throw new Error("Unexpected MPSepang vacancy table");
  }

  const ids = new Set<string>();
  for (const row of table.children("tbody").children("tr")) {
    const cells = $(row).children("td");
    if (cells.length !== 5) throw new Error("Unexpected MPSepang vacancy row");
    const details = cells.eq(4);
    const fields = details.find("table > tbody > tr");
    function field(index: string) {
      const entries = fields.filter((_, entry) => normalize($(entry).children("td").first().text()) === index);
      if (entries.length !== 1 || entries.children("td").length !== 3) {
        throw new Error(`Unexpected MPSepang vacancy field ${index}`);
      }
      return entries.children("td").eq(2);
    }

    if (!/^Pangsapuri Siantan Putra Perdana$/i.test(normalize(cells.eq(1).text()))) {
      if (/\bPangsapuri Siantan, Putra Perdana\s*\(Unit\b/i.test(normalize(details.text()))) {
        throw new Error("MPSepang residential development label changed");
      }
      continue;
    }
    if (!/^Kediaman$/i.test(normalize(field("1.3").text()))) continue;

    const availability = normalize(field("1.2").text());
    if (availability === "0") continue;
    const unit = normalize(cells.eq(3).text());
    const title = normalize(field("1.1").text());
    if (availability !== "1" || !/^[A-Z\d]+(?:-[A-Z\d]+){2}$/i.test(unit) ||
        title.toLowerCase() !== `${siantan.name}, ${siantan.area} (Unit ${unit})`.toLowerCase()) {
      throw new Error("Unexpected MPSepang residential unit label or count");
    }

    const rate = field("2.4");
    const lines = rate.children("p").length ? rate.children("p").map((_, node) => normalize($(node).text())).get() : [normalize(rate.text())];
    const matches = lines.map(line => monthlyRate.exec(line)).filter(match => match !== null);
    const contents = details.contents().toArray();
    const lineBreak = contents.findIndex(node => node.type === "tag" && node.name === "br");
    const summary = lineBreak < 0 ? null : summaryRate.exec(normalize(contents.slice(0, lineBreak).map(node => $(node).text()).join("")));
    const price = matches.length === 1 ? amount(matches[0]) : NaN;
    if (!Number.isFinite(price) || price <= 0 || !summary || amount(summary) !== price) {
      throw new Error("Unexpected MPSepang minimum monthly bid");
    }

    const id = `sepang-siantan-${unit.toLowerCase()}`;
    if (ids.has(id)) throw new Error(`Duplicate MPSepang vacancy ${id}`);
    ids.add(id);
    // Rows share one URL. A text fragment points to the council's exact unit title.
    const fragment = encodeURIComponent(title).replace(/[-()]/g, character =>
      `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
    );
    const photos = [...new Set(cells.eq(1).find("img[src]").toArray()
      .map((image) => {
        const src = $(image).attr("src");
        return src && URL.canParse(src, noticeUrl) ? new URL(src, noticeUrl).href : null;
      })
      .filter((url): url is string => isPublisherPhoto("MPSepang", url)))].slice(0, 8);
    homes.push({
      ...(photos.length ? { photos, photoScope: "notice" as const } : {}),
      ...siantan,
      name: `${siantan.name} · ${unit}`,
      id,
      type: "Apartment",
      price,
      kind: "listing",
      locationPrecision: "development",
      priceBasis: "Minimum monthly bid",
      source: { name: "MPSepang", url: `${noticeUrl}#:~:text=${fragment}` },
      closesOn,
    });
  }
  return snapshot;
}

async function fetchNotice() {
  // MPSepang omits this Sectigo intermediate. Supply it to this request only and
  // still require the chain to end at a normally trusted root. A new issuer with
  // a complete server chain works with the existing trust store.
  // https://www.sectigo.com/knowledge-base/detail/Sectigo-new-Public-Roots-and-Issuing-CAs-Hierarchy
  const intermediate = await readFile(new URL("./sectigo-dv-r36.crt", import.meta.url), "utf8");
  const nodeTls: typeof tls & { getCACertificates?: () => string[] } = tls;
  const trustedCertificates = nodeTls.getCACertificates?.() ?? tls.rootCertificates;
  const response = await new Promise<IncomingMessage>((resolveResponse, reject) => {
    get(noticeUrl, {
      ca: [...trustedCertificates, intermediate],
      rejectUnauthorized: true,
      allowPartialTrustChain: false,
      signal: AbortSignal.timeout(15_000),
    }, resolveResponse).once("error", reject);
  });
  if (response.statusCode !== 200 || !/^text\/html\b/i.test(response.headers["content-type"] ?? "")) {
    response.destroy();
    throw new Error("MPSepang did not return an HTML notice");
  }

  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of response) {
    bytes += chunk.length;
    if (bytes > maxNoticeBytes) throw new Error("MPSepang notice exceeds the size limit");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, bytes).toString("utf8");
}

async function main(args: string[]) {
  if (args.length !== 2 || args[0] !== "--output" || !args[1]) {
    throw new Error("Usage: node --import tsx scripts/rental-sources/sepang.mts --output <file>");
  }
  const html = await fetchNotice();
  const snapshot = validateRentalSources(parseSepangNotice(html, new Date()), "listing");
  const output = resolve(args[1]);
  const temporary = `${output}.${randomUUID()}.tmp`;
  await mkdir(dirname(output), { recursive: true });
  try {
    await writeFile(temporary, `${JSON.stringify(snapshot, null, 2)}\n`, { flag: "wx", mode: 0o600 });
    await rename(temporary, output);
  } finally {
    await rm(temporary, { force: true });
  }
  console.log(`MPSepang: ${snapshot.homes.length} current residential vacancies`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
