import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { nearestSnapshot, parseCatalog, timeKey, utc } from "../lib/catalog.ts";
import { filterFiles } from "../lib/filter.ts";
import { replayHours } from "../lib/replay.ts";

const datasets = JSON.parse(readFileSync(new URL("../lib/datasets.json", import.meta.url), "utf8"));
const parse = (...releases) => parseCatalog({ formatVersion: 1, releases }, datasets);
const files = (...releases) => parse(...releases).releases;
const select = (list, filters, state = true, hourly = false) =>
  filterFiles(list, new URLSearchParams(filters), state, hourly);
const common = {
  network: "hypercore", scope: "mainnet", records: 1, bytes: 123, sha256: "a".repeat(64),
  source: "Synthetic test only", timeConvention: "UTC", schemaVersion: "fixture",
  publishedAt: "2026-12-02T00:00:01Z", coverage: "complete", gaps: [], format: "zip",
  memberSha256: "b".repeat(64),
};
function snapshot(snapshotHeight, snapshotTimeUtc) {
  const stem = "hypercore-abci-state-mainnet-" + snapshotHeight;
  return { ...common, dataset: "abci-state", kind: "snapshot", snapshotHeight, snapshotTimeUtc,
    path: "hypercore/abci-state/mainnet/" + snapshotHeight, fileName: stem + ".zip", memberName: stem + ".rmp" };
}
const a = snapshot(900000000, "2026-12-01T09:57:23.456123456Z");
const b = snapshot(900010000, "2026-12-01T09:59:59.900Z");
const c = snapshot(900020000, "2026-12-01T10:00:00Z");
const legacy = { ...common, kind: "snapshot", dataset: "abci-state", snapshotHeight: 500,
  startUtc: "2026-12-01T09:00:00Z", endUtc: "2026-12-01T10:00:00Z",
  path: "hypercore/abci-state/mainnet/2026-12-01T090000Z_2026-12-01T100000Z",
  fileName: "hypercore-abci-state-mainnet-2026-12-01T09Z.zip",
  memberName: "hypercore-abci-state-mainnet-2026-12-01T09Z.rmp" };

test("an empty catalog is valid, a broken catalog fails, a bad row is isolated", () => {
  assert.deepEqual(parse(), { releases: [], invalid: 0 });
  for (const x of [undefined, {}, { formatVersion: 1, releases: false }, { formatVersion: 2, releases: [] }])
    assert.throws(() => parseCatalog(x, datasets));
  assert.throws(() => parse({ ...a, sha256: false }));
  const result = parse(null, {}, a, { ...a, network: {toString: 1} }, { ...a, path: "../private" },
    { network: "hypercore", dataset: "trades" });
  assert.deepEqual(result, { releases: [a], invalid: 4 });
});

test("same-hour snapshots coexist in decreasing height order and replace only the matching legacy row", () => {
  assert.deepEqual(files(a, legacy, c, b, a), [c, b, a, legacy]);
  const old = { ...legacy, snapshotHeight: a.snapshotHeight };
  assert.deepEqual(files(old, a), [a]);
  assert.deepEqual(files(a, old), [a]);
  const native = { ...legacy, format: "rmp", fileName: "500.rmp", memberName: undefined, memberSha256: undefined,
    path: "hypercore/abci-state/mainnet/500/r1" };
  assert.deepEqual(files(native), [native]);
});

test("height keys and verified block times cannot be replaced by window or upload metadata", () => {
  for (const diff of [{ snapshotHeight: -1 }, {snapshotHeight: "900000000"}, {snapshotHeight: 2.2},
    {snapshotHeight: 900000001}, {snapshotTimeUtc: undefined}, {snapshotTimeUtc: "2026-02-29T09:00:00Z"},
    {startUtc: legacy.startUtc, endUtc: legacy.endUtc}, {publishedAt: "invalid"}, {memberSha256: "unknown"},
    {chain: {}}, {blockRange: {}}, {path: legacy.path}, { kind: "native" }]) {
    assert.throws(() => parse({...a, ...diff}));
  }
  assert.notEqual(files(a)[0].snapshotTimeUtc, a.publishedAt);
  assert.equal(utc("2026-12-01T00:00:00.0000000001Z"), false);
  assert.equal(timeKey("2026-12-01T00:00:00.10Z"), timeKey("2026-12-01T00:00:00.1Z"));
});

test("precise nearest at or before includes the boundary and never infers a legacy clock", () => {
  const list = files(a, b, c, legacy);
  assert.equal(nearestSnapshot(list, "2026-12-01T09:57:23.456123455Z"), undefined);
  assert.equal(nearestSnapshot(list, a.snapshotTimeUtc), a);
  assert.equal(nearestSnapshot(list, "2026-12-01T09:57:23.456123457Z"), a);
  assert.equal(nearestSnapshot(list, "2026-12-01T09:59:59.999Z"), b);
  assert.deepEqual(select(list, {at:"2026-12-01T10:00"}).matches, [c]);
  assert.deepEqual(select(list, {height:500}).matches, [legacy]);
  assert.deepEqual(select(list, {height:900}).matches, []);
  assert.deepEqual(select(list, {since:"2026-12-01T09:00", until:"2026-12-01T10:00"}).matches, [b,a]);
  assert.deepEqual(select(list, {day:"2026-12-01"}).matches, [c,b,a]);
  assert.deepEqual(select(list, {day:"2026-12-01", hour:"09"}).matches, [b,a]);
  assert(select(list, {since:"2026-12-01T10:00", until:"2026-12-01T10:00"}).invalidRange);
  assert(select(list, {at:"2026-11-31T10:00"}).invalidRange);
});

function timed(network, startUtc, endUtc) {
  const eth = network === "ethereum";
  const [dataset, scope] = eth ? ["blocks","mainnet"] : ["raw-book-diffs","perp-btc"];
  const stem = eth ? "ethereum-mainnet-blocks-" + startUtc.slice(0,10)
    : "hypercore-raw-book-diffs-perp-btc-" + startUtc.slice(0,13) + "Z";
  return { ...common, network, dataset, scope, startUtc, endUtc, kind: "native",
    blockRange: eth ? undefined : { firstBlock: 1, lastBlock: 1 },
    chain: eth ? { chainId: 1, firstBlock: 1, lastBlock: 1, finalizedHeight: 2, finalizedHash: "0x" + "f".repeat(64) } : undefined,
    path: [network, dataset, scope, (startUtc + "_" + endUtc).replaceAll(":","")].join("/"),
    fileName: stem + ".zip", memberName: stem + ".jsonl" };
}

test("Ethereum UTC days, HyperCore event hours, inclusive calendar dates and half-open windows", () => {
  const day = timed("ethereum","2026-11-30T00:00:00Z","2026-12-01T00:00:00Z");
  const hour = timed("hypercore","2026-12-01T00:00:00Z","2026-12-01T01:00:00Z");
  const list = files(day, hour);
  assert.deepEqual(select(list,{day:"2026-12-01"},false).matches,[hour]);
  assert.deepEqual(select(list,{day:"2026-11-30", through:"2026-12-01"},false).matches,[hour,day]);
  assert.deepEqual(select([hour,b],{hour:"00"},false,true).matches,[hour]);
  assert(select(list,{day:"2026-12-01",through:"2026-11-30"},false).invalidRange);
  assert.throws(() => parse(timed("ethereum",hour.startUtc,hour.endUtc)));
  assert.throws(() => parse(timed("hypercore",day.startUtc,day.endUtc)));
});

test("known gaps remain visible, malformed or out-of-window gaps do not pass", () => {
  const hour = timed("hypercore","2026-12-01T09:00:00Z","2026-12-01T10:00:00Z");
  const gap = {startUtc:"2026-12-01T09:58:00Z",endUtc:hour.endUtc,reason:"Missing source blocks"};
  const partial = {...hour, coverage:"partial", gaps:[gap]};
  assert.deepEqual(select(files(partial),{coverage:"partial"},false,true).matches,[partial]);
  assert.deepEqual(select(files(partial),{coverage:"complete"},false,true).matches,[]);
  assert.throws(() => parse({...hour,gaps:[gap]}));
  assert.throws(() => parse({...partial,gaps:[gap,gap]}));
  assert.throws(() => parse({...partial,gaps:[{...gap,endUtc:"2026-12-01T10:01:00Z"}]}));
});

test("L4 replay includes the bridge hour across UTC midnight but excludes the end boundary", () => {
  assert.deepEqual(replayHours(a.snapshotTimeUtc, "2026-12-01T11:00:00Z"), ["2026-12-01T09:00","2026-12-01T10:00"]);
  assert.deepEqual(replayHours("2026-12-31T23:57:23Z", "2027-01-01T01:00:01Z"),
    ["2026-12-31T23:00","2027-01-01T00:00","2027-01-01T01:00"]);
  assert.deepEqual(replayHours(a.snapshotTimeUtc,a.snapshotTimeUtc), []);
});
