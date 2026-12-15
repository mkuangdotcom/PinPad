/**
 * Scraper configuration. Areas are iBilik location paths under
 * https://www.ibilik.com/locations/malaysia/<area>/search
 * Focused on corridors along the rail lines that reach Bandar Utama.
 */
export const IBILIK_AREAS = [
  "selangor/petaling-jaya", // includes Bandar Utama since iBilik merged the area
  "kuala-lumpur/ttdi",
  "kuala-lumpur/damansara-heights",
  "kuala-lumpur/bangsar",
  "kuala-lumpur/kl-city-centre",
  "kuala-lumpur/pasar-seni",
  "kuala-lumpur/titiwangsa",
  "kuala-lumpur/sentul",
  "kuala-lumpur/jalan-ipoh",
  "kuala-lumpur/kepong",
  "kuala-lumpur/segambut",
  "kuala-lumpur/cheras",
  "kuala-lumpur/kuchai-lama",
  "kuala-lumpur/wangsa-maju",
];

/**
 * Current Mudah directories cover rooms and apartments/condominiums. The filtered
 * room searches can return additional ads. Start with the unfiltered directory;
 * the adapter counts each source ID once and uses neighbourhood-level pins.
 */
export const MUDAH_AREAS = [
  "kuala-lumpur/rooms-for-rent",
  "kuala-lumpur/rooms-for-rent?roommate_gender_id=2",
  "kuala-lumpur/rooms-for-rent?roommate_gender_id=1",
  "kuala-lumpur/apartment-condominium-for-rent",
  "selangor/rooms-for-rent",
  "selangor/rooms-for-rent?roommate_gender_id=2",
  "selangor/rooms-for-rent?roommate_gender_id=1",
  "selangor/apartment-condominium-for-rent",
];

/** SpeedHome region slugs under speedhome.com/rent/<region> (40/page, structured). */
export const SPEEDHOME_AREAS = ["kuala-lumpur", "petaling-jaya"];

/** Skip mudah listings whose area centroid is further than this from KL. */
export const MUDAH_MAX_KM_FROM_CENTER = 32;

/** Index pages fetched per area per run (15 listings each, newest first). */
export const MAX_PAGES_PER_AREA = 2;

/** Listings seen more recently than this many hours skip the detail re-fetch. */
export const DETAIL_REFRESH_HOURS = 20;

/** Bound the amount of verified data held before a storage write. */
export const SCRAPE_WRITE_BATCH_SIZE = 20;
export const SCRAPE_WRITE_MAX_DELAY_MS = 5000;

/** Milliseconds between outbound requests (plus jitter). */
export const REQUEST_DELAY_MS = 1600;

export const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
