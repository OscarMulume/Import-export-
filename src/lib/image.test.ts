import { describe, expect, it } from "vitest";
import { encodePhoto, PHOTO_MAX_BYTES, targetSize } from "./image";

const blob = (type: string, size = 100) => new Blob([new Uint8Array(size)], { type });

describe("taille des photos", () => {
  it("réduit le plus grand côté à 1000 px en gardant les proportions", () => {
    expect(targetSize(4000, 3000)).toEqual({ width: 1000, height: 750 });
    expect(targetSize(1200, 2400)).toEqual({ width: 500, height: 1000 });
  });

  it("n'agrandit jamais une petite photo", () => {
    expect(targetSize(640, 480)).toEqual({ width: 640, height: 480 });
  });
});

describe("format des photos", () => {
  it("envoie en WebP quand le navigateur sait le produire", async () => {
    const demandes: string[] = [];
    const resultat = await encodePhoto(async (type) => {
      demandes.push(type);
      return blob(type);
    });
    expect(resultat.type).toBe("image/webp");
    expect(demandes).toEqual(["image/webp"]);
  });

  it("repasse en JPEG si le navigateur renvoie un PNG à la place du WebP", async () => {
    const resultat = await encodePhoto(async (type) => blob(type === "image/webp" ? "image/png" : type));
    expect(resultat.type).toBe("image/jpeg");
  });

  it("refuse une photo qui reste au-dessus de 1 Mo", async () => {
    await expect(encodePhoto(async (type) => blob(type, PHOTO_MAX_BYTES + 1))).rejects.toThrow("trop lourde");
  });
});
