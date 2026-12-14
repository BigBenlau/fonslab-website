import { nearestSnapshot, timeKey, utc, type Release } from "./catalog.ts";

export function filterFiles(files: Release[], query: Pick<URLSearchParams, "get">, snapshot: boolean, timedHours: boolean) {
  const scope = snapshot ? "" : query.get("scope");
  const coverage = snapshot ? "" : query.get("coverage");
  const candidates = files.filter(r => (!scope || r.scope === scope) && (!coverage || r.coverage === coverage));
  const day = query.get("day") || "";
  const through = query.get("through") || day;
  const hour = timedHours || snapshot ? query.get("hour") : "";
  const from = day + "T00:00:00Z";
  const to = through + "T00:00:00Z";
  const height = snapshot ? query.get("height") : "";
  const at = snapshot ? query.get("at") : "";
  const since = snapshot ? query.get("since") : "";
  const until = snapshot ? query.get("until") : "";
  const instant = (v: string) => v + (v.length === 16 ? ":00Z" : "Z");
  if (at) {
    if (!utc(instant(at))) return { matches: [], invalidRange: true };
    const match = nearestSnapshot(candidates, instant(at));
    return { matches: match ? [match] : [], invalidRange: false };
  }
  if ((day && !utc(from)) || (through && !utc(to)) || (day && through && day > through)
    || (since && !utc(instant(since))) || (until && !utc(instant(until)))
    || (since && until && timeKey(instant(since)) >= timeKey(instant(until)))) {
    return { matches: [], invalidRange: true };
  }
  const matches = candidates.filter(r => {
    if (r.snapshotHeight !== undefined) {
      if (height && String(r.snapshotHeight) !== height) return false;
      const ts = r.snapshotTimeUtc;
      if (!ts) return !(day || through || hour || since || until);
      return (!since || timeKey(ts) >= timeKey(instant(since)))
        && (!until || timeKey(ts) < timeKey(instant(until)))
        && (!day || ts.slice(0, 10) >= day) && (!through || ts.slice(0, 10) <= through)
        && (!hour || ts.slice(11, 13) === hour);
    }
    return (!hour || r.startUtc.slice(11, 13) === hour)
      && (!day || r.endUtc > from) && (!through || r.startUtc.slice(0, 10) <= through);
  });
  return { matches, invalidRange: false };
}
