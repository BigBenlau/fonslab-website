import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { nearestSnapshot, parseCatalog, timeKey, utc } from "../lib/catalog.ts";
import { filterFiles } from "../lib/filter.ts";
import { replayHours } from "../lib/replay.ts";

const datasets = JSON.parse(readFileSync(new URL("../lib/datasets.json", import.meta.url), "utf8"));
const parse = (...releases) => parseCatalog({ formatVersion: 1, releases }, datasets);
const files = (...releases) => parse(...releases).releases;
const select = (list, filters, state = true) =>
  filterFiles(list, new URLSearchParams(filters), state);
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
  const stem = (eth ? "ethereum-mainnet-blocks-" : "hypercore-raw-book-diffs-perp-btc-")
    + startUtc.slice(0,13) + "Z";
  return { ...common, network, dataset, scope, startUtc, endUtc, kind: "native",
    blockRange: eth ? undefined : { firstBlock: 1, lastBlock: 1 },
    chain: eth ? { chainId: 1, firstBlock: 1, lastBlock: 1, finalizedHeight: 2, finalizedHash: "0x" + "f".repeat(64) } : undefined,
    path: [network, dataset, scope, (startUtc + "_" + endUtc).replaceAll(":","")].join("/"),
    fileName: stem + ".zip", memberName: stem + ".jsonl" };
}

test("both networks share UTC hours, including midnight and multi-day filters", () => {
  const late = timed("ethereum","2026-11-30T23:00:00Z","2026-12-01T00:00:00Z");
  const eth = timed("ethereum","2026-12-01T00:00:00Z","2026-12-01T01:00:00Z");
  const hyper = timed("hypercore",eth.startUtc,eth.endUtc);
  const next = timed("ethereum","2026-12-01T23:00:00Z","2026-12-02T00:00:00Z");
  const list = files(late, eth, hyper, next);
  assert.deepEqual(select(list,{day:"2026-12-01"},false).matches,[next,eth,hyper]);
  assert.deepEqual(select(list,{day:"2026-12-01",hour:"00"},false).matches,[eth,hyper]);
  assert.deepEqual(select(list,{day:"2026-11-30",through:"2026-12-01",hour:"23"},false).matches,[next,late]);
  assert.deepEqual(select(files(a,b,c,eth,legacy),{hour:"09"},false).matches,[b,a]);
  assert(select(list,{day:"2026-12-01",through:"2026-11-30"},false).invalidRange);
  for (const hour of ["9","24","09:00"]) assert(select(list,{hour},false).invalidRange);
});

test("each UTC hour has its own file and only that hour is selectable", () => {
  for (const network of ["ethereum","hypercore"]) {
    const iso = i => new Date(Date.UTC(2026,11,1,i)).toISOString().replace(".000Z","Z");
    const list = files(...Array.from({length:24}, (_,i) => timed(network,iso(i),iso(i+1))));
    assert.equal(new Set(list.map(r => r.fileName)).size,24);
    assert.equal(select(list,{day:"2026-12-01"},false).matches.length,24);
    assert.deepEqual(select(list,{hour:"09"},false).matches,[timed(network,iso(9),iso(10))]);
    assert.throws(() => parse(timed(network, iso(0), iso(24))));
    assert.throws(() => parse(timed(network, iso(0), iso(2))));
    assert.throws(() => parse(timed(network,"2026-12-01T09:10:00Z","2026-12-01T10:10:00Z")));
    assert.throws(() => parse(timed(network, iso(0), "2026-12-01T01:00:00.000000001Z")));
    const {fileName, memberName} = list[0];
    assert.throws(() => parse({...list[0], fileName:"wrong-" + fileName, memberName:"wrong-" + memberName}));
    assert.throws(() => parse({...list[1],fileName,memberName}));
  }
});

test("known gaps remain visible, malformed or out-of-window gaps do not pass", () => {
  const hour = timed("hypercore","2026-12-01T09:00:00Z","2026-12-01T10:00:00Z");
  const gap = {startUtc:"2026-12-01T09:58:00Z",endUtc:hour.endUtc,reason:"Missing source blocks"};
  const partial = {...hour, coverage:"partial", gaps:[gap]};
  assert.deepEqual(select(files(partial),{coverage:"partial"},false).matches,[partial]);
  assert.deepEqual(select(files(partial),{coverage:"complete"},false).matches,[]);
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

import { continuity } from "../lib/coverage.ts";
test("coverage counts missing ZIPs separately from partial, empty and unrelated slots", () => {
  const at = i => new Date(Date.UTC(2026,11,1,i)).toISOString().replace(".000Z","Z");
  const hours = [0,2,3,4].map(i => timed("ethereum",at(i),at(i+1)));
  hours[2].coverage = "partial";
  hours[3].records = 0;
  const [result, other] = continuity([...hours, timed("hypercore",at(1),at(2)), a]);
  assert.equal(result.count,4);
  assert.equal(result.expected,5);
  assert.equal(result.partial,1);
  assert.deepEqual(result.missing,["2026-12-01 01:00 – 2026-12-01 02:00 UTC"]);
  assert.equal(other.expected,1);
  assert.equal(continuity([a]).length,0);
  assert.equal(continuity(hours,new URLSearchParams({hour:"01"}))[0].count,0);
  assert.deepEqual(continuity([...hours,timed("ethereum",at(1),at(2))])[0].missing,[]);
});

import { missingBridges } from "../lib/replay.ts";
test("newer event hours outrank older snapshots; continuous ranges cross midnight", () => {
  const at = i => new Date(Date.UTC(2026,11,1,i)).toISOString().replace(".000Z","Z");
  const hours = [22,23,24,25,26].map(i => timed("ethereum",at(i),at(i+1)));
  const mixed = files(...hours,b,a,c,legacy);
  assert.equal(mixed[0],hours[4]);
  assert.equal(mixed.at(-1),legacy);
  assert.deepEqual(select(mixed,{since:"2026-12-01T23:15",until:"2026-12-02T02:00"},false).matches,
                   [hours[3],hours[2],hours[1]]);
});
test("L4 selection reports the first missing bridge independently for each stream", () => {
  const next = timed("hypercore","2026-12-01T10:00:00Z","2026-12-01T11:00:00Z");
  const prev = timed("hypercore","2026-12-01T09:00:00Z","2026-12-01T10:00:00Z");
  assert.equal(missingBridges([a,next])[0].missing,"2026-12-01 09:00 UTC");
  assert.equal(missingBridges([a,next])[1].count,2);
  assert.deepEqual(missingBridges([a,next,prev,...[next,prev].map(r => ({...r,dataset:"order-statuses"}))]),[]);
});

import { chooseMonths, parseSummary, selectedParts } from "../lib/inventory.ts";
test("summary validates samples and limits requests to relevant months and prior checkpoints", () => {
  const dec = {month:"2026-12",first:a.snapshotTimeUtc,count:1,low:a.snapshotHeight,high:a.snapshotHeight,sha256:"1".repeat(64)};
  const nov = {...dec,month:"2026-11",first:"2026-11-30T23:59:50Z",low:500, high:600};
  const group = {network:a.network,dataset:a.dataset,scope:a.scope,months:[dec,nov],count:2,partial:0,missing:0,latest:a};
  const summary = {formatVersion:1,updatedAt:a.publishedAt,series:[group],invalid:0};
  assert.equal(parseSummary(summary,datasets).series.length,1);
  assert.throws(() => parseSummary({...summary,series:[{...group,scope:"../bad"}]},datasets));
  assert.deepEqual(chooseMonths(group,new URLSearchParams({at:"2026-12-01T00:01"})),[nov]);
  assert.deepEqual(chooseMonths(group,new URLSearchParams({height:"510"})),[nov]);
  assert.deepEqual(chooseMonths(group,new URLSearchParams()),[dec]);
  assert.deepEqual(chooseMonths(group,new URLSearchParams({since:"2026-11-30T23:12",until:"2026-12-01T00:00"})),[nov]);
  assert.deepEqual(selectedParts([group],new URLSearchParams({network:"ethereum"})),[]);
});

import { retainedParts } from "../lib/inventory.ts";
test("a cross-filter selection can reload only validated months for saved heights and hours", () => {
  const part = {month:"2026-12",low:a.snapshotHeight,high:b.snapshotHeight,sha256:"1".repeat(64)};
  const eth = timed("ethereum","2026-11-30T23:00:00Z","2026-12-01T00:00:00Z");
  const groups = [{...a,months:[part]},{...eth,months:[{month:"2026-11",sha256:"2".repeat(64)}]}];
  const selected = retainedParts(groups,[a.path,eth.path,a.path,"../bad","https://other.test"]);
  assert.deepEqual(selected.map(p=>p.path),[
    "indexes/hypercore/abci-state/mainnet/2026-12.json","indexes/ethereum/blocks/mainnet/2026-11.json"
  ]);
});
