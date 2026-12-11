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
