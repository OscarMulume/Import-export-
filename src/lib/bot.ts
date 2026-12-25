import { activeVariants, demoProducts, sellableStock, type Product } from "./catalogue";
import { normalize } from "./catalogue-filter";
import { formatCdf, formatUsd } from "./money";
import { site } from "./site";
import type { DeliveryZone } from "./store/types";

export type BotLink = {
  label: string;
  href: string;
  /** Action dans la bulle au lieu d'un lien : ouvrir la discussion avec une personne de la boutique. */
  action?: "open-shop-chat";
};

export type BotReply = {
  text: string;
  links?: BotLink[];
  suggestions?: string[];
};

/** Ce que le bot sait de la boutique en plus du catalogue (zones de livraison réelles). */
export type BotContext = { zones?: DeliveryZone[] };

const defaultSuggestions = [
  "Catalogue",
  "Paiement",
  "Suivi de commande",
  "Livraison",
  "Parler à un humain",
];

export const botWelcome: BotReply = {
  text: "Bonjour ! Je suis l’assistant de la boutique. Demandez-moi un produit (« sac à moins de 20 $ »), les frais de livraison de votre commune, ou collez la référence de votre commande. Réponses automatiques, sans IA externe.",
  suggestions: defaultSuggestions,
};

const HUMAN_LINK: BotLink = { label: "Écrire à la boutique", href: "#discussion", action: "open-shop-chat" };

/** Mots trop courants pour chercher un produit. */
const STOP_WORDS = new Set(
  "je tu il nous vous un une des les le la de du d l au aux et ou a en pour avec sans sur dans est sont cherche cherchez veux voudrais voudrai acheter achete prix combien cout coute avez vous ai il y a quel quelle quels quelles moins plus que qui quoi bonjour svp merci stp un peu tres bien bon dollar dollars usd fc francs franc max maximum mon ma mes ton ta tes son sa ses comment me te se ce cet cette ces ici cela ca est-ce faire fait peux peut pouvez savoir".split(
    " ",
  ),
);

const REFERENCE = /\bIE-\d{8}-[A-Z0-9]{4}\b/i;

function productLabel(product: Product): string {
  return `${product.name} — ${formatUsd(product.price.usd)} · ${formatCdf(product.price.cdf)}`;
}

function stockText(product: Product): string {
  const stock = sellableStock(product);
  if (stock <= 0) return "rupture de stock";
  if (stock <= 3) return `plus que ${stock}`;
  return "en stock";
}

function productHref(product: Product): string {
  return `/produit?slug=${encodeURIComponent(product.slug)}`;
}

/** Budget dit en clair : « moins de 20 $ », « sous 15 dollars », « max 30 ». */
export function budgetFrom(text: string): number | null {
  const match = /(?:moins de|sous|max(?:imum)?|pas plus de|budget(?: de)?|jusqu'?a)\s*(\d+(?:[.,]\d+)?)/.exec(text);
  if (!match) return null;
  const value = Number(match[1].replace(",", "."));
  return Number.isFinite(value) && value > 0 ? value : null;
}

/** Produits dont le nom (surtout) ou la description contient les mots utiles de la question. */
export function findProducts(text: string, products: Product[]): Product[] {
  const words = text
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/[\s]+/)
    .filter((word) => word.length >= 3 && !STOP_WORDS.has(word) && !/^\d+$/.test(word));
  if (words.length === 0) return [];
  const stem = (word: string) => (word.length > 3 && /[sx]$/.test(word) ? word.slice(0, -1) : word);
  // Un mot de 3 lettres (« sac ») doit être un mot entier ; un mot plus long peut être le début d'un autre.
  const has = (haystack: string, word: string) =>
    word.length <= 3 ? new RegExp(`(^|[^a-z0-9])${word}([^a-z0-9]|$)`).test(haystack) : haystack.includes(word) || haystack.includes(stem(word));
  return products
    .filter((p) => p.active)
    .map((product, index) => {
      const name = normalize(`${product.name} ${product.slug}`);
      const description = normalize(product.description);
      let score = 0;
      for (const word of words) {
        if (has(name, word)) score += 3;
        else if (has(description, word)) score += 1;
      }
      return { product, index, score, inName: words.some((w) => has(name, w)) };
    })
    .filter((item) => item.score > 0 && item.inName)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((item) => item.product);
}

function communeIn(text: string, zones: DeliveryZone[]): { commune: string; zone: DeliveryZone } | null {
  for (const zone of zones) {
    if (!zone.active) continue;
    for (const commune of zone.communes) {
      const key = normalize(commune).replace(/'/g, " ");
      if (new RegExp(`(^|[^a-z])${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z]|$)`).test(text)) {
        return { commune, zone };
      }
    }
  }
  return null;
}

export function answerBot(message: string, products: Product[] = demoProducts, context: BotContext = {}): BotReply {
  const text = normalize(message);
  const zones = context.zones ?? [];

  // 1. Une référence de commande collée : le suivi s'ouvre directement sur elle.
  const reference = REFERENCE.exec(message)?.[0]?.toUpperCase();
  if (reference) {
    return {
      text: `Je vous ouvre le suivi de la commande ${reference}. Par sécurité, la page vous demande le téléphone utilisé pour commander.`,
      links: [{ label: `Suivre ${reference}`, href: `/suivi?ref=${encodeURIComponent(reference)}` }],
      suggestions: ["Livraison", "Paiement", "Parler à un humain"],
    };
  }

  // 2. Une commune de Kinshasa : les frais et le délai de sa zone, tels que réglés par la boutique.
  const place = zones.length > 0 ? communeIn(text, zones) : null;
  if (place) {
    const { commune, zone } = place;
    return {
      text: `Livraison à ${commune} (zone ${zone.name}) : ${formatUsd(zone.fee.usd)} · ${formatCdf(zone.fee.cdf)}${
        zone.eta ? `, délai indicatif ${zone.eta}` : ""
      }.${zone.demo ? " Tarif de démonstration, à confirmer par la boutique." : ""} Les frais s’ajoutent au total de la commande.`,
      links: [{ label: "Passer commande", href: "/commande" }],
      suggestions: ["Catalogue", "Paiement", "Suivi de commande"],
    };
  }

  // 3. Un budget : les articles en stock jusqu'à ce prix, du moins cher au plus cher.
  const budget = budgetFrom(text);
  if (budget !== null) {
    const wanted = findProducts(text, products);
    const pool = (wanted.length > 0 ? wanted : products.filter((p) => p.active))
      .filter((p) => sellableStock(p) > 0 && p.price.usd <= budget)
      .sort((a, b) => a.price.usd - b.price.usd);
    if (pool.length === 0) {
      return {
        text: `Je n’ai pas d’article en stock à ${formatUsd(budget)} ou moins pour cette recherche.`,
        links: [{ label: "Voir tout le catalogue", href: `/catalogue?tri=prix-croissant` }],
        suggestions: ["Catalogue", "Parler à un humain"],
      };
    }
    return {
      text: `${pool.length} article${pool.length > 1 ? "s" : ""} en stock à ${formatUsd(budget)} ou moins.${pool.some((p) => p.demo) ? " Certains prix sont des prix de démonstration." : ""}`,
      links: pool.slice(0, 4).map((product) => ({ label: productLabel(product), href: productHref(product) })),
      suggestions: ["Livraison", "Paiement", "Suivi de commande"],
    };
  }

  // 4. Un produit nommé : prix, stock et tailles ou couleurs.
  const matches = findProducts(text, products);
  if (matches.length > 0) {
    const first = matches[0];
    const variants = activeVariants(first).filter((v) => v.stock > 0);
    const detail =
      matches.length === 1
        ? ` ${first.name} : ${formatUsd(first.price.usd)} · ${formatCdf(first.price.cdf)}, ${stockText(first)}.${
            variants.length > 0 ? ` Disponible en ${variants.map((v) => v.label).join(", ")}.` : ""
          }`
        : "";
    return {
      text: `J’ai trouvé ${matches.length} produit${matches.length > 1 ? "s" : ""} correspondant.${detail}${matches.some((p) => p.demo) ? " Certains prix sont des prix de démonstration." : ""}`,
      links: matches.slice(0, 4).map((product) => ({ label: productLabel(product), href: productHref(product) })),
      suggestions: ["Voir tout le catalogue", "Livraison", "Paiement"],
    };
  }

  if (/(paiement|payer|mpesa|airtel|orange|afrimoney|carte|flutterwave|mobile money)/.test(text)) {
    return {
      text: "Vous pouvez payer à la livraison, ou par mobile money en RDC (M-Pesa, Airtel Money, Orange Money, Afrimoney) lorsque le numéro de la boutique est indiqué. La carte bancaire sera proposée plus tard. Aucune commande n’est marquée payée sans confirmation de la boutique.",
      links: [
        { label: "Passer commande", href: "/commande" },
        { label: "Aide", href: "/aide" },
      ],
      suggestions: ["Catalogue", "Suivi de commande", "Parler à un humain"],
    };
  }

  if (/(compte|connexion|connecter|mot de passe|mes commandes|adresse)/.test(text)) {
    return {
      text: "Pas besoin de mot de passe : dans Mon espace, vous vous connectez avec un code reçu sur votre téléphone et retrouvez toutes vos commandes et vos adresses. Vous pouvez aussi commander sans compte.",
      links: [{ label: "Mon espace", href: "/compte" }],
      suggestions: ["Suivi de commande", "Catalogue", "Parler à un humain"],
    };
  }

  if (/(suivi|suivre|reference|commande|colis|livreur)/.test(text)) {
    return {
      text: "Le suivi se fait avec la référence de commande et le numéro de téléphone utilisé pour commander. Collez votre référence ici (IE-…) pour l’ouvrir directement.",
      links: [{ label: "Suivre une commande", href: "/suivi" }],
      suggestions: ["Catalogue", "Paiement", "Livraison"],
    };
  }

  if (/(livraison|livrer|expedition|delai)/.test(text)) {
    return {
      text: "Nous livrons dans les 24 communes de Kinshasa. Les frais dépendent de votre commune et sont affichés avant de valider la commande. Écrivez le nom de votre commune pour connaître ses frais.",
      links: [
        { label: "Passer commande", href: "/commande" },
        { label: "Voir l’aide", href: "/aide" },
      ],
      suggestions: ["Gombe", "Limete", "Ngaliema", "Masina"],
    };
  }

  if (/(prix|tarif|combien|cout|cher)/.test(text)) {
    return {
      text: "Chaque prix est affiché en dollars (USD) et en francs congolais (FC). Les frais de livraison s’ajoutent selon votre commune. Donnez-moi un budget (« moins de 20 $ ») pour voir les articles.",
      links: [{ label: "Voir le catalogue", href: "/catalogue" }],
      suggestions: ["Moins de 10 $", "Moins de 20 $", "Livraison"],
    };
  }

  if (/(stock|disponible|dispo)/.test(text)) {
    return {
      text: "Chaque fiche indique si l’article est en stock. Dans le catalogue, cochez « En stock seulement ».",
      links: [{ label: "Articles en stock", href: "/catalogue?stock=1" }],
      suggestions: ["Catalogue", "Moins de 20 $", "Parler à un humain"],
    };
  }

  if (/(retour|remboursement|echange)/.test(text)) {
    return {
      text: "La politique de retour et de remboursement sera publiée avant l’ouverture. Je ne peux pas confirmer de conditions pour l’instant.",
      links: [{ label: "Aide", href: "/aide" }, HUMAN_LINK],
      suggestions: ["Paiement", "Livraison", "Parler à un humain"],
    };
  }

  if (/(humain|contact|parler|email|telephone|appeler|quelqu)/.test(text)) {
    const links: BotLink[] = [HUMAN_LINK];
    if (site.contactEmail) links.push({ label: "Écrire un e-mail", href: `mailto:${site.contactEmail}` });
    return {
      text: "Une personne de la boutique peut vous répondre dans l’onglet « Écrire à la boutique », aux heures d’ouverture.",
      links,
      suggestions: ["Catalogue", "Paiement", "Suivi de commande"],
    };
  }

  if (/(catalogue|produit|article|vetement|accessoire|electronique)/.test(text)) {
    return {
      text: "Le catalogue contient des vêtements, accessoires, de l’électronique et d’autres arrivages.",
      links: [
        { label: "Voir le catalogue", href: "/catalogue" },
        { label: "Vêtements", href: "/catalogue/vetements" },
        { label: "Accessoires", href: "/catalogue/accessoires" },
        { label: "Électronique", href: "/catalogue/electronique" },
      ],
      suggestions: ["Moins de 20 $", "Livraison", "Suivi de commande"],
    };
  }

  return {
    text: "Je n’ai pas de réponse fiable pour cette question. Je peux vous aider sur le catalogue, les paiements, le suivi ou la livraison, ou vous mettre en relation avec la boutique.",
    links: [{ label: "Aide", href: "/aide" }, HUMAN_LINK],
    suggestions: defaultSuggestions,
  };
}
