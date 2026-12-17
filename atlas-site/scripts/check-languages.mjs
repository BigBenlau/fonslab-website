import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const read = (path) => readFileSync(path, "utf8");
// Only release metadata belongs on the public static host, even with an empty catalog.
function checkPublicArchive(directory) {
  const entries = readdirSync(directory, { withFileTypes: true });
  assert.deepEqual(entries.map(e => e.name).sort(), ["catalog.json", "summary.json"]);
  assert(entries.every(e => e.isFile()), "Keep paid files and symbolic links out of " + directory);
  assert.deepEqual(JSON.parse(read(join(directory, "summary.json"))),
    { formatVersion:1, series:[], invalid:0, updatedAt:null }, "Static summaries must remain empty");
  assert.deepEqual(JSON.parse(read(join(directory,"catalog.json"))), {formatVersion:1, releases:[]});
}
checkPublicArchive("public/archive");
const copy = JSON.parse(read("lib/copy.json"));
const locales = JSON.parse(read("lib/locales.json"));
const datasets = JSON.parse(read("lib/datasets.json"));
const concepts = [
  "Ethereum", "HyperCore", "Hyperliquid", "L4", "ABCI State", "Raw Book Diffs",
  "Order Status", "Node Fills by Block", "node_fills_by_block", "[user, fill]", "Transaction Receipts",
  "SHA-256", "UTC", "JSONL", "ZIP", "DEFLATE", "UTF-8", ".rmp", "compute-l4-snapshots",
  "block_number", "snapshotHeight", "raw_book_diff", "update.origSz", "update.newSz",
  "transactionIndex", "blockHash", "snapshotTimeUtc", "publishedAt", "manifest.json", "DeFi", "curl", "ATLAS_TOKEN",
];

function checkPair(key, pair) {
  assert.deepEqual(Object.keys(pair).sort(), Object.keys(locales).sort(), key + " needs all supported languages");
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
  if (d.id !== "abci-state") {
    assert(d.storage.zh.includes("UTC 小時") && d.storage.en.includes("UTC hour"), "Expected hourly partition on " + id);
  }
  assert(d.schema.length && d.example, id + " needs fields and a labelled example");
  for (const row of d.schema) {
    assert(row.field && row.type);
    checkPair(id + "." + row.field, row.description);
  }
  for (const key of ["priority", "unit", "fields", "key", "storage", "check", "summary"]) {
    checkPair(id + "." + key, d[key]);
  }
}

if (process.argv.includes("--built")) {
  checkPublicArchive("out/archive");
  const origin = (process.env.ATLAS_PUBLIC_ORIGIN?.trim() || "https://atlas-finance-nine-delta.vercel.app").replace(/\/$/, "");
  const sitemap = read("out/sitemap.xml");
  const robots = read("out/robots.txt");
  const preview = ["preview", "development"].includes(process.env.VERCEL_ENV);
  assert(preview ? robots.includes("Disallow: /") : robots.includes(origin + "/sitemap.xml"));
  assert.equal(sitemap.match(/<loc>/g)?.length, Object.keys(locales).length * (5 + datasets.length));
  const output = (prefix, route) => read(join("out", prefix, route, "index.html")).replaceAll("&amp;", "&");
  const languages = Object.values(locales);
  assert.equal(locales.en.path, "/");
  assert.equal(locales.zh.path, "/zh/");
  assert.equal(new Set(languages.map((item) => item.lang)).size, languages.length);
  assert.equal(new Set(languages.map((item) => item.path)).size, languages.length);
  for (const [language, { lang, path, short }] of Object.entries(locales)) {
    const prefix = path.slice(1);
    const home = output(prefix, "");
    const about = output(prefix, "about");
    const docs = output(prefix, "docs");
    const data = output(prefix, "data");
    const guide = output(prefix, "guide");
    const guideLink = 'href="/' + prefix + 'guide/"';
    const dictionaryHeader = docs.match(/<header class="topbar"[\s\S]*?<\/header>/)?.[0];
    assert(dictionaryHeader?.includes(guideLink) && docs.split(guideLink).length === 2,
      "The dictionary should link to the download guide only in the top navigation on " + lang);
    const pages = new Map([["", home], ["about/", about], ["docs/", docs], ["data/", data], ["guide/", guide]]);
    for (const d of datasets) {
      const route = "datasets/" + d.network + "/" + d.id + "/";
      const detail = output(prefix, route);
      pages.set(route, detail);
      assert(detail.includes("<title>" + d.title) && detail.includes(copy.sampleNotice[language]), route);
      for (const id of ["overview", "coverage", "schema", "sample", "downloads", "checks", "related", "citation"]) {
        assert(detail.includes('id="' + id + '"') && detail.includes('href="#' + id + '"'), route + " missing " + id);
      }
    }
    assert.equal(pages.size, 13);
    for (const [route, page] of pages) {
      assert.equal(page.match(/<h1\b/g)?.length, 1, "Missing or duplicate main heading " + route);
      assert(page.includes('name="description"') && page.includes('property="og:title"'), route);
      for (const [, href] of page.matchAll(/<a [^>]*?href="([^"]+)"/g)) {
        if (!href.startsWith("#") && !href.startsWith("/")) continue;
        const url = new URL(href, "https://example.org/" + prefix + route);
        if (url.pathname.startsWith("/archive/")) continue;
        const target = url.pathname.replace(/^\/(zh\/)?/, "");
        const targetPage = pages.get(target);
        assert(targetPage, "Missing internal link " + href + " on " + route);
        if (url.hash) assert(targetPage.includes('id="' + url.hash.slice(1) + '"'), "Bad anchor " + href + " on " + route);
      }
      assert(page.includes('<html lang="' + lang + '"'), "Unexpected HTML language " + lang);
      const header = page.match(/<nav id="main-nav"[\s\S]*?<\/nav>/)?.[0] ?? "";
      assert(header.includes('class="nav-member"') && header.includes(copy.signIn[language]), "Missing sign in on " + route);
      assert.equal(header.match(/<a /g)?.length, 7, "Unexpected navigation size " + route);
      assert(header.includes('href="/' + prefix + 'about/"'), "Missing About page link " + route);
      const menu = page.match(/<details class="language-switch"[\s\S]*?<\/details>/)?.[0] ?? "";
      assert(menu.includes(copy.switchLanguage[language]) && menu.includes(short), "Missing language selector on " + lang + route);
      const options = menu.match(/<a [^>]*>/g) ?? [];
      assert.equal(options.length, languages.length);
      assert.equal(options.filter((a) => a.includes('aria-current="page"')).length, 1);
      for (const option of languages) {
        const href = 'href="' + option.path + route + '"';
        const link = options.find((a) => a.includes('hrefLang="' + option.lang + '"'));
        assert(link?.includes(href) && menu.includes(option.name), "Wrong language destination on " + lang + route);
        assert.equal(link.includes('aria-current="page"'), option.lang === lang);
        const full = 'href="' + origin + option.path + route + '"';
        assert(page.includes('hrefLang="' + option.lang + '" ' + full), "Wrong language metadata on " + route);
      }
      const canonical = origin + path + route;
      assert(page.includes('rel="canonical" href="' + canonical + '"'), "Invalid canonical " + route);
      assert(sitemap.includes("<loc>" + canonical + "</loc>"), canonical);
      if (preview) assert(page.includes("noindex"), "Preview is indexable");
      assert(page.includes('hrefLang="x-default" href="' + origin + "/" + route + '"'), "Wrong default language on " + route);
    }
    for (const page of [home, about]) {
      assert(page.includes(copy.wangName[language]), "Missing investigator name on " + lang);
    }
    assert(home.indexOf('id="catalog"') < home.indexOf('id="challenge"'));
    assert(about.includes('id="access"') && about.includes(copy.accessTitle[language]));
    assert(copy.apply[language].includes("block_number") && copy.apply[language] !== copy.applyAccess[language]);
    assert(copy.verify[language] !== copy.verifyEmail[language]);
    assert(home.includes('id="about"') && home.includes('id="catalog"'), "Missing original homepage anchors");
    for (const [page, title, description] of [[home, copy.siteTitle, copy.description], [about, copy.about, copy.aboutMeta]]) {
      assert(page.includes("<title>" + title[language]), "Missing title " + lang);
      assert(page.includes('name="description" content="' + description[language] + '"'), "Missing page description " + lang);
    }
    for (const section of ["infrastructure", "challenge", "catalog", "research", "quality", "audience", "about"]) {
      assert(home.includes('id="' + section + '"'), "Missing home section " + section);
    }
    for (const section of ["approach", "team", "audience", "regions", "scope"]) {
      assert(about.includes('id="' + section + '"'), "Missing About section " + section);
    }
    for (const item of ["zhouPosition", "wangPosition", "zhouName", "wangName", "principal", "coPrincipal"]) {
      assert(about.includes(copy[item][language]), "Missing team information " + item);
    }
    for (const profile of ["waynexzhou", "wangye"]) {
      assert(about.includes('href="https://fic.um.edu.mo/people/' + profile + '/"'), "Missing university profile " + profile);
    }
    for (const d of datasets) {
      const id = d.network + "-" + d.id;
      assert(guide.includes('href="/' + prefix + 'data/?network=' + d.network + '&dataset=' + d.id + '"'), "Missing guide link " + id);
      const href = 'href="/' + prefix + 'datasets/' + d.network + '/' + d.id + '/"';
      assert(home.includes(href) && docs.includes(href), "Missing dataset page link " + id);
      assert(docs.includes('id="' + id + '"'), "Missing data dictionary entry " + id);
      assert(docs.includes('href="/' + prefix + 'data/?network=' + d.network + '&dataset=' + d.id + '"'), "Missing download link " + id);
    }
    for (const page of [home, docs, data]) {
      assert(page.includes('href="/' + prefix + 'guide/"'), "Missing guide entry on " + lang);
    }
    for (const section of ["datasets", "browser", "terminal", "verify", "ethereum-check", "catalog"]) {
      assert(guide.includes('id="' + section + '"') && guide.includes('href="#' + section + '"'), "Missing guide chapter " + section);
    }
    assert(data.includes('href="/' + prefix + 'docs/#replay"'), "Missing replay link");
  }
}

console.log("Verified Chinese and English copy for " + ids.size + " datasets" +
  (process.argv.includes("--built") ? " and all 26 localized static pages." : "."));
