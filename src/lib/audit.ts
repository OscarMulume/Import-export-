import type { AuditEntry } from "./store/types";

/** Noms lisibles des tables suivies dans le journal. */
const ENTITIES: Record<string, string> = {
  ie_products: "Produit",
  ie_product_variants: "Taille / couleur",
  ie_settings: "Réglages",
  ie_delivery_zones: "Zone de livraison",
  ie_admins: "Équipe",
  ie_promo_slides: "Affiche de la vitrine",
  ie_suppliers: "Fournisseur",
  ie_purchases: "Achat en Chine",
  ie_orders: "Commande",
  administration: "Administration",
};

const ACTIONS: Record<AuditEntry["action"], string> = {
  insert: "a créé",
  update: "a modifié",
  delete: "a supprimé",
  sign_in: "s’est connecté(e) à",
};

/** Champs dont la valeur ne s'affiche jamais en entier (numéros de réception de l'argent). */
const MASKED = new Set(["mpesa_number", "airtel_number", "orange_number", "afrimoney_number"]);

function show(field: string, value: string | null): string {
  if (value === null || value === "null") return "vide";
  const clean = value.replace(/^"|"$/g, "");
  if (MASKED.has(field)) return clean.length > 3 ? `…${clean.slice(-3)}` : "…";
  return clean.length > 60 ? `${clean.slice(0, 57)}…` : clean;
}

/** « aide@… a modifié Produit sac-123 » */
export function describeEntry(entry: AuditEntry): string {
  const what = ENTITIES[entry.entity] ?? entry.entity;
  return `${entry.actor} ${ACTIONS[entry.action]} ${what}${entry.entityId && entry.action !== "sign_in" ? ` ${entry.entityId.slice(0, 24)}` : ""}`;
}

/** Une ligne par champ changé : « prix USD : 16.00 → 17.00 ». */
export function describeChanges(entry: AuditEntry): string[] {
  return Object.entries(entry.changes)
    .slice(0, 12)
    .map(([field, change]) => `${field} : ${show(field, change.avant)} → ${show(field, change.apres)}`);
}

export function filterEntries(entries: AuditEntry[], query: string): AuditEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return entries;
  return entries.filter((entry) =>
    `${describeEntry(entry)} ${describeChanges(entry).join(" ")}`.toLowerCase().includes(q),
  );
}
