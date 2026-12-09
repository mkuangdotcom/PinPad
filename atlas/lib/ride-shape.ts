import { haversineMeters } from "../../lib/geo";

type Point = number[];
const distance = (a: Point, b: Point) =>
  haversineMeters(a[1], a[0], b[1], b[0]);
const offsets = new WeakMap<Point[], number[]>();
function cumulativeLengths(shape: Point[]) {
  let lengths = offsets.get(shape);
  if (!lengths) {
    lengths = [0];
    for (let i = 1; i < shape.length; i++)
      lengths.push(lengths[i - 1] + distance(shape[i - 1], shape[i]));
    offsets.set(shape, lengths);
  }
  return lengths;
}

// A loop or a line sharing both sides of a street can pass a stop several times.
// Keep nearby projections onto segments so sparse vertices do not move a stop.
function projections(shape: Point[], lengths: number[], stop: Point) {
  const candidates = [];
  const lonScale = Math.cos((stop[1] * Math.PI) / 180);
  for (let i = 1; i < shape.length; i++) {
    const a = shape[i - 1],
      b = shape[i];
    const dx = (b[0] - a[0]) * lonScale,
      dy = b[1] - a[1];
    const t = Math.max(
      0,
      Math.min(
        1,
        ((stop[0] - a[0]) * lonScale * dx + (stop[1] - a[1]) * dy) /
          (dx * dx + dy * dy || 1),
      ),
    );
    const point = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
    const gap = distance(stop, point);
    if (gap <= 150)
      candidates.push({
        index: i,
        point,
        gap,
        offset: lengths[i - 1] + t * (lengths[i] - lengths[i - 1]),
      });
  }
  return candidates.sort((a, b) => a.gap - b.gap).slice(0, 8);
}

export function rideShape(
  shape: Point[] | undefined,
  start: Point,
  end: Point,
) {
  const fallback = { points: [start, end], approximate: true };
  if (!shape || shape.length < 2) return fallback;
  const lengths = cumulativeLengths(shape);
  const a = projections(shape, lengths, start),
    b = projections(shape, lengths, end);
  const total = lengths[lengths.length - 1],
    closure = distance(shape[0], shape[shape.length - 1]);
  let best = Infinity,
    chosen;
  for (const from of a)
    for (const to of b) {
      const span = Math.abs(from.offset - to.offset);
      const wraps = closure < 100 && total - span + closure < span;
      const along = wraps ? total - span + closure : span;
      // For adjacent stops an implausible loop is less informative than a clearly
      // marked straight connection. Endpoint gaps penalise the wrong carriageway.
      if (along > Math.max(1000, 4 * distance(start, end) + 200)) continue;
      const score = along + 4 * (from.gap + to.gap);
      if (score < best) {
        best = score;
        chosen = { from, to, wraps };
      }
    }
  if (!chosen) return fallback;
  const { from, to, wraps } = chosen;
  const lo = from.offset <= to.offset ? from : to,
    hi = lo === from ? to : from;
  const inside = wraps
    ? [...shape.slice(hi.index), ...shape.slice(0, lo.index)]
    : shape.slice(lo.index, hi.index);
  if (wraps ? from === lo : from === hi) inside.reverse();
  return {
    points: [start, from.point, ...inside, to.point, end],
    approximate: false,
  };
}
