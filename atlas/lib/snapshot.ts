import raw from "../data/homes.json";

export type Home = (typeof raw.homes)[number] & { photos?: string[] };
const homeFields = [
  "id",
  "name",
  "area",
  "type",
  "price",
  "lng",
  "lat",
  "photo",
];

function exactFields(object: object, fields: string[]) {
  return (
    Object.keys(object).length === fields.length &&
    fields.every((field) => Object.hasOwn(object, field))
  );
}

function isRoomPhoto(value: unknown) {
  return typeof value === "string" && /^assets\/rooms\/[a-z0-9-]+\.jpg$/.test(value);
}

// This is the only listing input to the static build. Reject unexpected
// fields before Next serializes a fixture into HTML or a client payload.
export function readPublicSnapshot() {
  if (
    !exactFields(raw, ["schemaVersion", "sample", "cutoff", "homes"]) ||
    raw.schemaVersion !== 1 ||
    raw.sample !== true ||
    !/^\d{4}-\d{2}-\d{2}$/.test(raw.cutoff)
  ) {
    throw new Error("Unsupported public listing snapshot");
  }
  const ids = new Set<string>();
  const homes: Home[] = raw.homes;
  for (const home of homes) {
    const hasPhotos = Object.hasOwn(home, "photos");
    if (
      !exactFields(home, hasPhotos ? [...homeFields, "photos"] : homeFields) ||
      !/^[a-z0-9-]+$/.test(home.id) ||
      ids.has(home.id) ||
      ![home.lng, home.lat, home.price].every(Number.isFinite) ||
      home.price < 0 ||
      ![home.name, home.area, home.type].every(
        (value) => typeof value === "string" && value.trim(),
      ) ||
      !isRoomPhoto(home.photo) ||
      (hasPhotos && (!Array.isArray(home.photos) || !home.photos.every(isRoomPhoto)))
    ) {
      throw new Error("Invalid public home");
    }
    ids.add(home.id);
  }
  return { ...raw, homes };
}
