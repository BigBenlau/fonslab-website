import assert from "node:assert/strict";
import test from "node:test";

test("Vercel proxies only account requests to an explicitly configured archive origin", async (t) => {
  const service = "https://files.example.test";
  const previous = process.env;
  process.env = { ...previous };
  t.after(() => { process.env = previous; });
  delete process.env.ATLAS_ACCESS_ORIGIN;
  process.env.NEXT_PUBLIC_ARCHIVE_BASE_URL = service + "/archive/";
  const first = await import("../vercel.ts?no-login");
  assert.deepEqual(first.config.rewrites, []);
  process.env.ATLAS_ACCESS_ORIGIN = service;
  const { config } = await import("../vercel.ts?configured");
  const routes = ["session", "login", "register", "logout", "ticket", "cli", "apply", "request-code", "verify", "reset"].map(name => "/access/" + name);
  assert.deepEqual(config.rewrites.map(r => r.source).sort(), routes.sort());
  for (const rule of config.rewrites) assert.equal(rule.destination, service + rule.source);
  process.env.ATLAS_ACCESS_ORIGIN = "https://other.example.test";
  await assert.rejects(import("../vercel.ts?mismatch"));
  process.env.ATLAS_ACCESS_ORIGIN = "http://files.example.test";
  process.env.NEXT_PUBLIC_ARCHIVE_BASE_URL = "http://files.example.test/archive";
  await assert.rejects(import("../vercel.ts?insecure"));
});
