import { activeVariants, hasVariants, type Product, type ProductVariant } from "./catalogue";
import { addPrices, multiplyPrice, type Money } from "./money";

export const CART_STORAGE_KEY = "ie.cart.v1";
export const CART_MAX_QTY = 99;

export type CartLine = {
  productId: string;
  quantity: number;
  /** Taille / couleur choisie, pour un produit à variantes. */
  variantId?: string;
};

export type ResolvedCartLine = {
  /** Clé unique de la ligne (produit, ou produit + variante). */
  key: string;
  product: Product;
  variant?: ProductVariant;
  /** Stock disponible pour cette ligne (celui de la variante s'il y en a une). */
  available: number;
  quantity: number;
  lineTotal: Money;
};

/** Clé d'une ligne : l'identifiant du produit seul, ou « produit::variante ». */
export function lineKey(productId: string, variantId?: string): string {
  return variantId ? `${productId}::${variantId}` : productId;
}

const keyOf = (line: CartLine) => lineKey(line.productId, line.variantId);

function clampQuantity(quantity: number): number {
  if (!Number.isFinite(quantity)) return 1;
  return Math.max(1, Math.min(CART_MAX_QTY, Math.floor(quantity)));
}

export function addLine(lines: CartLine[], productId: string, quantity = 1, variantId?: string): CartLine[] {
  const qty = clampQuantity(quantity);
  const key = lineKey(productId, variantId);
  const existing = lines.find((line) => keyOf(line) === key);

  if (!existing) {
    return [...lines, variantId ? { productId, quantity: qty, variantId } : { productId, quantity: qty }];
  }

  return lines.map((line) =>
    keyOf(line) === key
      ? { ...line, quantity: Math.min(CART_MAX_QTY, line.quantity + qty) }
      : line,
  );
}

/** `key` : la clé de la ligne (lineKey), c'est-à-dire l'identifiant du produit pour un produit sans variante. */
export function setLineQuantity(lines: CartLine[], key: string, quantity: number): CartLine[] {
  if (!Number.isFinite(quantity) || quantity <= 0) {
    return removeLine(lines, key);
  }

  const qty = clampQuantity(quantity);
  return lines.map((line) => (keyOf(line) === key ? { ...line, quantity: qty } : line));
}

export function removeLine(lines: CartLine[], key: string): CartLine[] {
  return lines.filter((line) => keyOf(line) !== key);
}

export function cartCount(lines: CartLine[]): number {
  return lines.reduce((total, line) => total + line.quantity, 0);
}

/**
 * Lignes du panier dont le produit existe et est en vente. Pour un produit à variantes, la ligne doit
 * nommer une variante active de ce produit ; sinon elle est écartée (le client choisit à nouveau).
 */
export function resolveCart(lines: CartLine[], products: Product[]): ResolvedCartLine[] {
  const byId = new Map(products.map((product) => [product.id, product]));
  return lines.flatMap((line) => {
    const product = byId.get(line.productId);
    if (!product || !product.active) return [];
    let variant: ProductVariant | undefined;
    if (hasVariants(product)) {
      variant = activeVariants(product).find((v) => v.id === line.variantId);
      if (!variant) return [];
    } else if (line.variantId) {
      return [];
    }
    return [
      {
        key: keyOf(line),
        product,
        variant,
        available: variant ? variant.stock : product.stock,
        quantity: line.quantity,
        lineTotal: multiplyPrice(product.price, line.quantity),
      },
    ];
  });
}

export function cartTotals(lines: CartLine[], products: Product[]): Money {
  return addPrices(resolveCart(lines, products).map((line) => line.lineTotal));
}

/** Lignes dont la quantité dépasse le stock disponible. */
export function stockIssues(
  resolved: ResolvedCartLine[],
): { key: string; productId: string; name: string; available: number }[] {
  return resolved
    .filter(({ available, quantity }) => quantity > available)
    .map(({ key, product, variant, available }) => ({
      key,
      productId: product.id,
      name: variant ? `${product.name} — ${variant.label}` : product.name,
      available,
    }));
}

export function parseCart(value: unknown): CartLine[] {
  if (!Array.isArray(value)) return [];

  const seen = new Set<string>();
  const result: CartLine[] = [];

  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const { productId, quantity, variantId } = item as Record<string, unknown>;

    if (typeof productId !== "string" || !productId || productId.length > 64) continue;
    if (variantId !== undefined && (typeof variantId !== "string" || !variantId || variantId.length > 64)) continue;
    const key = lineKey(productId, variantId as string | undefined);
    if (seen.has(key)) continue;
    if (typeof quantity !== "number" || !Number.isFinite(quantity)) continue;

    seen.add(key);
    result.push(
      typeof variantId === "string"
        ? { productId, quantity: clampQuantity(quantity), variantId }
        : { productId, quantity: clampQuantity(quantity) },
    );
  }

  return result;
}
