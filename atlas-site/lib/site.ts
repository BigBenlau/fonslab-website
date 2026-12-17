// One stable origin for both languages, independent of the preview host.
// An explicit setting also lets the site move to a custom domain without edits.
const value = process.env.ATLAS_PUBLIC_ORIGIN?.trim() || "https://atlas-finance-nine-delta.vercel.app";
const site = new URL(value);
if (site.protocol !== "https:" || site.origin !== value.replace(/\/$/,"")) {
  throw Error("ATLAS_PUBLIC_ORIGIN must be an HTTPS origin with no path, credentials or query.");
}
export const publicOrigin = site.origin;
export const preview = process.env.VERCEL_ENV === "preview" || process.env.VERCEL_ENV === "development";
