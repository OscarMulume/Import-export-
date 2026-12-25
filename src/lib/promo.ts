import type { Product } from "./catalogue";

/** Une affiche du carrousel « meilleurs produits » de la page d'accueil. */
export type PromoSlide = {
  id: string;
  title: string;
  subtitle: string;
  /** Photo propre à l'affiche ; sinon la photo du produit lié. */
  imageUrl: string | null;
  productId: string | null;
  position: number;
  active: boolean;
};

export type PromoSlideDraft = Omit<PromoSlide, "id"> & { id?: string };

export const MAX_ACTIVE_SLIDES = 8;

export function emptySlide(position = 0): PromoSlideDraft {
  return { title: "", subtitle: "", imageUrl: null, productId: null, position, active: true };
}

export function validateSlide(draft: PromoSlideDraft): string[] {
  const errors: string[] = [];
  const title = draft.title.trim();
  if (title.length < 2 || title.length > 80) errors.push("Donnez un titre à l’affiche (2 à 80 caractères).");
  if (draft.subtitle.length > 160) errors.push("Le texte sous le titre est trop long (160 caractères au plus).");
  if (!draft.imageUrl && !draft.productId) errors.push("Choisissez une photo ou un produit à montrer.");
  if (draft.imageUrl && draft.imageUrl.length > 500 && !draft.imageUrl.startsWith("data:")) {
    errors.push("L’adresse de la photo est trop longue.");
  }
  return errors;
}

export function sortSlides(slides: PromoSlide[]): PromoSlide[] {
  return [...slides].sort((a, b) => a.position - b.position || a.title.localeCompare(b.title, "fr"));
}

/** Affiches visibles par les clients : actives, dans l'ordre, liées à un produit encore en vente. */
export function visibleSlides(slides: PromoSlide[] | undefined, products: Product[]): PromoSlide[] {
  const onSale = new Set(products.filter((p) => p.active).map((p) => p.id));
  return sortSlides(slides ?? [])
    .filter((slide) => slide.active)
    .filter((slide) => (slide.productId ? onSale.has(slide.productId) : Boolean(slide.imageUrl)))
    .slice(0, MAX_ACTIVE_SLIDES);
}

/**
 * Nouvel ordre après avoir monté (-1) ou descendu (+1) une affiche.
 * Renvoie seulement les affiches dont la position change.
 */
export function moveSlide(slides: PromoSlide[], id: string, step: -1 | 1): PromoSlide[] {
  const ordered = sortSlides(slides);
  const index = ordered.findIndex((s) => s.id === id);
  const target = index + step;
  if (index === -1 || target < 0 || target >= ordered.length) return [];
  const swapped = [...ordered];
  [swapped[index], swapped[target]] = [swapped[target], swapped[index]];
  return swapped
    .map((slide, position) => ({ ...slide, position }))
    .filter((slide) => ordered.find((s) => s.id === slide.id)?.position !== slide.position);
}

/** Affiches de démonstration : les premiers produits du catalogue, sans rien inventer. */
export function demoSlides(products: Product[]): PromoSlide[] {
  return products
    .filter((p) => p.active)
    .slice(0, 3)
    .map((product, position) => ({
      id: `demo-${product.id}`,
      title: product.name,
      subtitle: product.description.slice(0, 160),
      imageUrl: null,
      productId: product.id,
      position,
      active: true,
    }));
}

/**
 * Produit vedette de l'accueil (vue éclatée) : celui de la première affiche visible,
 * sinon le premier produit en vente qui a une vraie photo, sinon le premier produit en vente.
 */
export function featuredProduct(slides: PromoSlide[] | undefined, products: Product[]): Product | undefined {
  const onSale = products.filter((p) => p.active);
  const fromSlide = visibleSlides(slides, products).find((slide) => slide.productId);
  const linked = fromSlide ? onSale.find((p) => p.id === fromSlide.productId) : undefined;
  return linked ?? onSale.find((p) => Boolean(p.imageUrl)) ?? onSale[0];
}
