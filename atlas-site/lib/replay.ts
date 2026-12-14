// Return every intersecting hour, including the partial hour after the checkpoint.
export function replayHours(checkpoint: string, endExclusive: string) {
  const start = Date.parse(checkpoint);
  const end = Date.parse(endExclusive);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) return [];
  const hours: string[] = [];
  for (let time = Math.floor(start / 3600000) * 3600000; time < end; time += 3600000) {
    hours.push(new Date(time).toISOString().slice(0, 13) + ":00");
  }
  return hours;
}
