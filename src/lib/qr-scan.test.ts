import jsQR from "jsqr";
import { PNG } from "pngjs";
import QRCode from "qrcode";
import { describe, expect, it } from "vitest";
import { trackingLink } from "./notify";
import { productLink, QR_OPTIONS, referenceFromScan, shopLink } from "./qr";

const base = "https://oscarmulume.github.io/Import-export-";

/** Fabrique le code comme le site, puis le relit comme le ferait l'appareil photo d'un téléphone. */
async function scan(text: string): Promise<string | null> {
  const buffer = await QRCode.toBuffer(text, { ...QR_OPTIONS, width: 400 });
  const png = PNG.sync.read(buffer);
  return jsQR(new Uint8ClampedArray(png.data), png.width, png.height)?.data ?? null;
}

describe("les codes QR se relisent", () => {
  it("le code de la boutique ouvre l'accueil", async () => {
    expect(await scan(shopLink(base))).toBe(`${base}/`);
  });

  it("le code d'un produit ouvre sa fiche", async () => {
    expect(await scan(productLink(base, "t-shirt-coton-unisexe"))).toBe(
      `${base}/produit/?slug=t-shirt-coton-unisexe`,
    );
  });

  it("le code d'une commande donne sa référence au livreur", async () => {
    const read = await scan(trackingLink(base, "IE-20261215-7F3A"));
    expect(read).toBe(`${base}/suivi/?ref=IE-20261215-7F3A`);
    expect(referenceFromScan(read ?? "")).toBe("IE-20261215-7F3A");
  });
});
