import type { MetadataRoute } from "next";
import { publicOrigin, preview } from "@/lib/site";

export const dynamic = "force-static";

export default function robots(): MetadataRoute.Robots {
  return preview ? { rules: { userAgent: "*", disallow: "/" } } : {
    rules: { userAgent: "*", allow: "/", disallow: ["/access/", "/archive/"] },
    sitemap: publicOrigin + "/sitemap.xml",
  };
}
