import type { MetadataRoute } from "next";
import datasets from "@/lib/datasets.json";
import { publicOrigin } from "@/lib/site";
import { locales } from "@/lib/i18n";

export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  const pages = ["", "about/", "data/", "docs/", "guide/",
    ...datasets.map(d => "datasets/" + d.network + "/" + d.id + "/")];
  return Object.values(locales).flatMap(locale =>
    pages.map(page => ({url:publicOrigin + locale.path + page})));
}
