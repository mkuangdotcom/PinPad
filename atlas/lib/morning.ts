/** Null is a valid departure with no journey inside the search horizon. */
export function departureStats(values: (number | null)[], limitSeconds: number) {
  const reachable = values.filter((v): v is number => v !== null).sort((a, b) => a - b);
  const lower = reachable[Math.floor((values.length - 1) / 2)];
  const upper = reachable[Math.floor(values.length / 2)];
  return {
    medianSeconds: upper === undefined ? null : (lower + upper) / 2,
    fits: reachable.filter(seconds => seconds <= limitSeconds).length,
    total: values.length,
  };
}

export function departureLabel(start: string, offset: number) {
  const [h, m] = start.split(":").map(Number);
  const minute = h * 60 + m + offset;
  return [Math.floor(minute / 60), minute % 60].map(n => String(n).padStart(2, "0")).join(":");
}

export function durationText(seconds: number) {
  const whole = Math.ceil(seconds);
  return Math.floor(whole / 60) + "m " + String(whole % 60).padStart(2, "0") + "s";
}

export type MorningLeg = { from: string; to: string; line: string; boardTime: number; rideSeconds: number; transferSeconds: number };
export type MorningExample = { minute: number; seconds: number; firstWalk: number; finalWalk: number; legs: MorningLeg[] };
export type MorningStop = { name: string; lng: number; lat: number };
type TimedHome = { home: string; origin: [number, number]; pilot: {status: "missing"; reason: string} | {status: "modelled"; seconds: (number | null)[][]} };
export type TimedPlace = {id: string; homes: TimedHome[]};
type HomePin = { id: string; lng: number; lat: number };

/** A relocated or newly added rental needs its own morning calculation. */
export function atCurrentPins(place: TimedPlace, homes: HomePin[]): TimedPlace {
  const pins = new Map(homes.map(home => [home.id, home]));
  return { ...place, homes: place.homes.filter(row => {
    const pin = pins.get(row.home);
    return pin && row.origin?.[0] === pin.lng && row.origin[1] === pin.lat;
  }) };
}

export type MorningTime = { seconds: (number | null)[]; medianSeconds: number; example: MorningExample | null };
export function timesForDeparture(place: TimedPlace, examples: Record<string, (MorningExample | null)[]>, frame: number) {
  const times = new Map<string, MorningTime>();
  for (const { home, pilot } of place.homes) {
    if (pilot.status === "missing") continue;
    const seconds = frame === 0 ? pilot.seconds.flat() : pilot.seconds[frame - 1];
    const medianSeconds = departureStats(seconds, 0).medianSeconds;
    if (medianSeconds !== null) times.set(home, { seconds, medianSeconds, example: examples[home]?.[frame] ?? null });
  }
  return times;
}
