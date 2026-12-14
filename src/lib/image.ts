/**
 * Réduit une photo dans le navigateur avant l'envoi : 1000 px de large au plus,
 * JPEG qualité 0,8. Une photo de téléphone de 4 Mo devient ~100 à 200 Ko,
 * ce qui garde le catalogue léger sur une connexion faible.
 */
export async function resizeImage(file: File, maxSize = 1000, quality = 0.8): Promise<Blob> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Choisissez une image (JPEG, PNG ou WebP).");
  }
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSize / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Votre navigateur ne permet pas de préparer la photo.");
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  if (!blob) throw new Error("La photo n’a pas pu être préparée.");
  if (blob.size > 1024 * 1024) throw new Error("La photo reste trop lourde (plus de 1 Mo).");
  return blob;
}
