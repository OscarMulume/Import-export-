import { describe, expect, it } from "vitest";
import { robotsRules, siteUrl, sitemapEntries } from "./seo";

describe("référencement", () => {
  it("prend l'adresse réglée au build, sans barre finale, et n'en invente jamais", () => {
    expect(siteUrl({ NEXT_PUBLIC_SITE_URL: "https://oscarmulume.github.io/Import-export-/" })).toBe(
      "https://oscarmulume.github.io/Import-export-",
    );
    expect(siteUrl({})).toBeNull();
    expect(siteUrl({ NEXT_PUBLIC_SITE_URL: "http://localhost:3000" })).toBeNull();
  });

  it("liste l'accueil, le catalogue et ses rayons, mais jamais l'administration ni le panier", () => {
    const urls = sitemapEntries("https://exemple.org/boutique").map((e) => e.url);
    expect(urls).toContain("https://exemple.org/boutique/");
    expect(urls).toContain("https://exemple.org/boutique/catalogue/vetements/");
    expect(urls.some((u) => u.includes("/admin") || u.includes("/panier") || u.includes("/commande"))).toBe(false);
    expect(sitemapEntries(null)).toEqual([]);
  });

  it("interdit l'indexation des pages privées et donne le plan du site", () => {
    const r = robotsRules("https://exemple.org/boutique");
    expect(r.rules[0].disallow).toEqual(["/admin/", "/panier/", "/commande/"]);
    expect(r.sitemap).toBe("https://exemple.org/boutique/sitemap.xml");
  });
});
