export type Row = Record<string, string>;

export function parseCsv(text: string): Row[] {
  const rows: Row[] = [];
  const source = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  let header: string[] | undefined;
  let fields: string[] = [];
  let value = "";
  let quoted = false;
  for (let i = 0; i <= source.length; i++) {
    const char = source[i] ?? "\n";
    if (char === '"') {
      if (quoted && source[i + 1] === '"') {
        value += char;
        i++;
      } else {
        quoted = !quoted;
      }
    } else if (!quoted && (char === "," || char === "\n")) {
      fields.push(value);
      value = "";
      if (char === "\n") {
        if (fields.length > 1 || fields[0].trim()) {
          if (header) rows.push(Object.fromEntries(header.map((name, index) => [name, fields[index] ?? ""])));
          else header = fields;
        }
        fields = [];
      }
    } else {
      value += char;
    }
  }
  if (quoted) throw new Error("Unterminated quoted field in GTFS CSV");
  return rows;
}

export function hmsToSecs(hms: string): number {
  const [h, m, s] = hms.split(":").map(Number);
  return h * 3600 + m * 60 + s;
}

export function titleCase(s: string): string {
  return s
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .replace(/\bKlcc\b/g, "KLCC")
    .replace(/\bKl\b/g, "KL")
    .replace(/\bUsj\b/g, "USJ")
    .replace(/\bTtdi\b/g, "TTDI")
    .replace(/\bUitm\b/g, "UiTM")
    .replace(/\bIoi\b/g, "IOI")
    .replace(/\bSs\b/g, "SS");
}
