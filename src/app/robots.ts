import type { MetadataRoute } from "next";
import { robotsRules, siteUrl } from "@/lib/seo";

export const dynamic = "force-static";

export default function robots(): MetadataRoute.Robots {
  return robotsRules(siteUrl());
}
