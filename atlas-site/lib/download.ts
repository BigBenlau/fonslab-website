import type { Release } from "./catalog";

// The filename + digest are catalog validated. Escape apostrophes even in a
// configured base path. A credential is supplied only at execution time.
export function downloadCommand(file: Release, url: string) {
  const name = file.fileName ?? file.path.replaceAll("/", "-") + ".ndjson.gz";
  const hash = file.sha256;
  return [
    'curl --fail --retry 3 -H "Authorization: Bearer $ATLAS_TOKEN" \\',
    '  -H "X-Atlas-SHA256: ' + hash + '" \\',
    "  --output '" + name + "' '" + url.replaceAll("'", "%27") + "' &&",
    "printf '%s  %s\\n' '" + hash + "' '" + name + "' |",
    "  (if command -v sha256sum >/dev/null; then sha256sum -c -; else shasum -a 256 -c -; fi)",
  ].join("\n");
}
