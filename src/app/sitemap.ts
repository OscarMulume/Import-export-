import type { MetadataRoute } from "next";
import { siteUrl, sitemapEntries } from "@/lib/seo";

export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  return sitemapEntries(siteUrl());
}
