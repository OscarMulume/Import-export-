import { categories } from "./site";

/**
 * Adresse publique du site, réglée au build (NEXT_PUBLIC_SITE_URL), sans barre finale.
 * Vide si le réglage manque : on ne fabrique jamais d'adresse.
 */
export function siteUrl(env: Record<string, string | undefined> = process.env): string | null {
  const brute = env.NEXT_PUBLIC_SITE_URL?.trim();
  if (!brute || !/^https?:\/\/[^\s]+$/.test(brute) || brute.includes("localhost")) return null;
  return brute.replace(/\/+$/, "");
}

/** Pages publiques à indexer. L'administration, le panier et la commande en sont exclus. */
export const PAGES_PUBLIQUES = ["/", "/catalogue/", ...categories.map((c) => `/catalogue/${c.slug}/`), "/suivi/", "/aide/"];

export const PAGES_PRIVEES = ["/admin/", "/panier/", "/commande/", "/livreur/", "/compte/", "/envies/"];

export function sitemapEntries(base: string | null, maintenant = new Date()) {
  if (!base) return [];
  return PAGES_PUBLIQUES.map((chemin) => ({
    url: `${base}${chemin === "/" ? "/" : chemin}`,
    lastModified: maintenant,
    changeFrequency: chemin === "/" || chemin.startsWith("/catalogue") ? ("daily" as const) : ("monthly" as const),
    priority: chemin === "/" ? 1 : chemin.startsWith("/catalogue") ? 0.8 : 0.5,
  }));
}

export function robotsRules(base: string | null) {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: PAGES_PRIVEES }],
    ...(base ? { sitemap: `${base}/sitemap.xml` } : {}),
  };
}

/** Visuel de partage généré au build (src/app/partage.png/route.tsx). */
export const SHARE_IMAGE_PATH = "/partage.png";
export const SHARE_IMAGE_SIZE = { width: 1200, height: 630 } as const;
