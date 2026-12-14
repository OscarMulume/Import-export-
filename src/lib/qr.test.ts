import { describe, expect, it } from "vitest";
import { productLink, qrFileName, qrPngDataUrl, qrSvgDataUrl, referenceFromScan, shopLink } from "./qr";
import { trackingLink } from "./notify";

const base = "https://oscarmulume.github.io/Import-export-";

describe("codes QR", () => {
  it("fabrique une image SVG et une image PNG sans service extérieur", async () => {
    const svg = await qrSvgDataUrl(shopLink(base));
    expect(svg.startsWith("data:image/svg+xml")).toBe(true);
    expect(decodeURIComponent(svg)).toContain("<svg");
    const png = await qrPngDataUrl(shopLink(base), 256);
    expect(png.startsWith("data:image/png;base64,")).toBe(true);
  });

  it("donne les adresses du produit et de la boutique", () => {
    expect(productLink(base, "montre noire")).toBe(`${base}/produit/?slug=montre%20noire`);
    expect(shopLink(base)).toBe(`${base}/`);
  });

  it("retrouve la référence d'une commande depuis son code", () => {
    expect(referenceFromScan(trackingLink(base, "IE-20261214-AB12"))).toBe("IE-20261214-AB12");
    expect(referenceFromScan("  ie-20261214-ab12 ")).toBe("IE-20261214-AB12");
    expect(referenceFromScan(productLink(base, "montre"))).toBeNull();
    expect(referenceFromScan("https://exemple.test/suivi/?ref=pas-une-ref")).toBeNull();
    expect(referenceFromScan("bonjour")).toBeNull();
  });

  it("propose un nom de fichier sûr", () => {
    expect(qrFileName("Montre élégante n°2")).toBe("qr-montre-elegante-n-2.png");
    expect(qrFileName("###")).toBe("qr-import-export.png");
  });
});
