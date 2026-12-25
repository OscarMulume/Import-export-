/**
 * Réduit une photo dans le navigateur avant l'envoi : 1000 px de côté au plus, en WebP
 * (qualité 0,8). Une photo de téléphone de plusieurs Mo devient bien plus légère, ce qui
 * garde le catalogue léger sur une connexion faible. Si le navigateur ne sait pas produire
 * de WebP (anciens Safari), la photo part en JPEG.
 */
export const PHOTO_MAX_SIZE = 1000;
export const PHOTO_QUALITY = 0.8;
export const PHOTO_MAX_BYTES = 1024 * 1024;

/** Taille finale d'une photo : on réduit sans jamais agrandir, en gardant les proportions. */
export function targetSize(width: number, height: number, maxSize = PHOTO_MAX_SIZE): { width: number; height: number } {
  const scale = Math.min(1, maxSize / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

type Encoder = (type: string, quality: number) => Promise<Blob | null>;

/**
 * Encode d'abord en WebP. Un navigateur qui ne connaît pas le WebP renvoie un PNG
 * (bien plus lourd) : dans ce cas on refait la photo en JPEG.
 */
export async function encodePhoto(encode: Encoder, quality = PHOTO_QUALITY): Promise<Blob> {
  const webp = await encode("image/webp", quality);
  const blob = webp && webp.type === "image/webp" ? webp : await encode("image/jpeg", quality);
  if (!blob) throw new Error("La photo n’a pas pu être préparée.");
  if (blob.size > PHOTO_MAX_BYTES) throw new Error("La photo reste trop lourde (plus de 1 Mo).");
  return blob;
}

export async function resizeImage(file: File, maxSize = PHOTO_MAX_SIZE, quality = PHOTO_QUALITY): Promise<Blob> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Choisissez une image (JPEG, PNG ou WebP).");
  }
  const bitmap = await createImageBitmap(file);
  const { width, height } = targetSize(bitmap.width, bitmap.height, maxSize);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Votre navigateur ne permet pas de préparer la photo.");
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return encodePhoto(
    (type, q) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, q)),
    quality,
  );
}
