import QRCode from "qrcode";

/**
 * Codes QR de la boutique, fabriqués dans le navigateur (bibliothèque libre « qrcode », aucun service extérieur,
 * fonctionne hors ligne). Un code QR ne contient qu'une adresse publique : jamais de téléphone, de jeton ou de
 * montant, pour qu'une photo du code ne révèle rien de privé.
 */

export const QR_OPTIONS = { errorCorrectionLevel: "M", margin: 2 } as const;

/** Image SVG du code, en adresse data: directement utilisable dans une balise <img>. */
export async function qrSvgDataUrl(text: string): Promise<string> {
  const svg = await QRCode.toString(text, { ...QR_OPTIONS, type: "svg", color: { dark: "#0b1220", light: "#ffffff" } });
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** Image PNG du code (pour le téléchargement, l'impression ou WhatsApp). */
export async function qrPngDataUrl(text: string, width = 1024): Promise<string> {
  return QRCode.toDataURL(text, { ...QR_OPTIONS, width, color: { dark: "#0b1220", light: "#ffffff" } });
}

/** Adresse de la fiche d'un produit. */
export function productLink(base: string, slug: string): string {
  return `${base}/produit/?slug=${encodeURIComponent(slug)}`;
}

/** Adresse de l'accueil de la boutique. */
export function shopLink(base: string): string {
  return `${base}/`;
}

/** Forme d'une référence de commande : IE-AAAAMMJJ-XXXX. */
export const ORDER_REFERENCE_PATTERN = /^IE-\d{8}-[0-9A-Z]{4}$/;

/**
 * Référence de commande lue dans un code scanné : soit l'adresse de suivi (…/suivi/?ref=IE-…), soit la référence
 * seule. Renvoie null si le code n'est pas celui d'une commande de la boutique.
 */
export function referenceFromScan(raw: string): string | null {
  const text = raw.trim();
  const direct = text.toUpperCase();
  if (ORDER_REFERENCE_PATTERN.test(direct)) return direct;
  try {
    const url = new URL(text);
    if (!/\/suivi\/?$/.test(url.pathname)) return null;
    const ref = (url.searchParams.get("ref") ?? "").trim().toUpperCase();
    return ORDER_REFERENCE_PATTERN.test(ref) ? ref : null;
  } catch {
    return null;
  }
}

/** Nom de fichier sûr pour un téléchargement. */
export function qrFileName(label: string): string {
  const safe = label
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `qr-${safe || "import-export"}.png`;
}
