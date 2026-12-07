import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (path) => readFileSync(path, "utf8");
const copy = JSON.parse(read("lib/copy.json"));
const datasets = JSON.parse(read("lib/datasets.json"));
const concepts = [
  "Ethereum", "HyperCore", "Hyperliquid", "L4", "ABCI State", "Raw Book Diffs",
  "Order Status", "Node Fills by Block", "node_fills_by_block", "[user, fill]", "Transaction Receipts",
  "SHA-256", "UTC", "JSONL", "ZIP", "DEFLATE", "UTF-8", ".rmp", "compute-l4-snapshots",
  "block_number", "snapshotHeight", "raw_book_diff", "update.origSz", "update.newSz",
  "transactionIndex", "blockHash", "manifest.json", "DeFi",
];

function checkPair(key, pair) {
  assert.deepEqual(Object.keys(pair).sort(), ["en", "zh"], key + " requires zh and en");
  assert(typeof pair.zh === "string" && /\p{Script=Han}/u.test(pair.zh), key + " needs Chinese");
  assert(typeof pair.en === "string" && /[a-z]/i.test(pair.en) && !/\p{Script=Han}/u.test(pair.en), key + " needs English");
  const numbers = (value) => (value.match(/\d+(?:\.\d+)?/g) ?? []).sort();
  assert.deepEqual(numbers(pair.zh), numbers(pair.en), key + " has inconsistent numeric values");
  for (const term of concepts) {
    assert.equal(pair.zh.includes(term), pair.en.includes(term), key + " differs on " + term);
  }
}

for (const [key, pair] of Object.entries(copy)) checkPair(key, pair);
const ids = new Set();
for (const d of datasets) {
  const id = d.network + "-" + d.id;
  assert(!ids.has(id), "Duplicate dataset " + id);
  ids.add(id);
  for (const key of ["priority", "unit", "fields", "key", "storage", "check", "summary"]) {
    checkPair(id + "." + key, d[key]);
  }
}

if (process.argv.includes("--built")) {
  const output = (prefix, route) => read(join("out", prefix, route, "index.html")).replaceAll("&amp;", "&");
  for (const [lang, prefix] of [["en", ""], ["zh-Hant", "zh/"]]) {
    const home = output(prefix, "");
    const about = output(prefix, "about");
    const docs = output(prefix, "docs");
    const data = output(prefix, "data");
    const guide = output(prefix, "guide");
    const alternate = prefix === "" ? "/zh/" : "/";
    const guideLink = 'href="/' + prefix + 'guide/"';
    const dictionaryHeader = docs.match(/<header class="topbar"[\s\S]*?<\/header>/)?.[0];
    assert(dictionaryHeader?.includes(guideLink) && docs.split(guideLink).length === 2,
      "The dictionary should link to the download guide only in the top navigation on " + lang);
    for (const [route, page] of [["", home], ["about/", about], ["docs/", docs], ["data/", data], ["guide/", guide]]) {
      assert(page.includes('<html lang="' + lang + '"'), "Unexpected HTML language " + lang);
      const header = page.match(/<nav id="main-nav"[\s\S]*?<\/nav>/)?.[0] ?? "";
      assert.equal(header.match(/<a /g)?.length, 5, "Unexpected navigation size " + route);
      assert(header.includes('href="/' + prefix + 'about/"'), "Missing About page link " + route);
      for (const [code, path] of [["en", "/"], ["zh-Hant", "/zh/"], ["x-default", "/"]]) {
        assert(page.includes('hrefLang="' + code + '" href="' + path + route + '"'), "Wrong language metadata on " + route);
      }
      const selector = page.match(/<a [^>]*class="language-switch"[^>]*>/)?.[0];
      assert(selector?.includes('href="' + alternate + route + '"'), "Wrong language destination on " + lang + route);
    }
    const language = prefix ? "zh" : "en";
    assert(home.includes('id="about"') && home.includes('id="catalog"'), "Missing original homepage anchors");
    for (const [page, title, description] of [[home, copy.siteTitle, copy.description], [about, copy.about, copy.aboutMeta]]) {
      assert(page.includes("<title>" + title[language]), "Missing title " + lang);
      assert(page.includes('name="description" content="' + description[language] + '"'), "Missing page description " + lang);
    }
    for (const section of ["team", "audience", "regions", "scope"]) {
      assert(about.includes('id="' + section + '"'), "Missing About section " + section);
    }
    for (const profile of ["waynexzhou", "wangye"]) {
      assert(about.includes('href="https://www.fst.um.edu.mo/people/' + profile + '/"'), "Missing university profile " + profile);
    }
    for (const d of datasets) {
      const id = d.network + "-" + d.id;
      assert(guide.includes('href="/' + prefix + 'data/?network=' + d.network + '&dataset=' + d.id + '"'), "Missing guide link " + id);
      assert(home.includes('href="/' + prefix + 'docs/#' + id + '"'), "Missing homepage link " + id);
      assert(docs.includes('id="' + id + '"'), "Missing data dictionary entry " + id);
      assert(docs.includes('href="/' + prefix + 'data/?network=' + d.network + '&dataset=' + d.id + '"'), "Missing download link " + id);
    }
    for (const page of [home, docs, data]) {
      assert(page.includes('href="/' + prefix + 'guide/"'), "Missing guide entry on " + lang);
    }
    for (const section of ["datasets", "browser", "terminal", "verify", "catalog"]) {
      assert(guide.includes('id="' + section + '"') && guide.includes('href="#' + section + '"'), "Missing guide chapter " + section);
    }
    assert(data.includes('href="/' + prefix + 'docs/#replay"'), "Missing replay link");
  }
}

console.log("Verified Chinese and English copy for " + ids.size + " datasets" +
  (process.argv.includes("--built") ? " and all ten static pages." : "."));
