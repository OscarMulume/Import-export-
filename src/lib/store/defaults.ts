import { RELEASE_DEFAULT_HOURS } from "../stock-release";
import { demoProducts } from "../catalogue";
import { demoSlides } from "../promo";
import { site } from "../site";
import { demoZones } from "./kinshasa";
import type { StoreSettings, StoreSnapshot } from "./types";

/** Réglages par défaut : rien d'inventé, les numéros vides = « non configuré ». */
export function defaultSettings(): StoreSettings {
  return {
    shopName: site.name,
    demoMode: site.demoMode,
    cashOnDelivery: true,
    contactPhone: "",
    whatsappNumber: (process.env.NEXT_PUBLIC_WHATSAPP_NUMBER ?? "").trim(),
    mobileMoney: {
      mpesa: (process.env.NEXT_PUBLIC_MPESA_NUMBER ?? "").trim(),
      airtel: (process.env.NEXT_PUBLIC_AIRTEL_NUMBER ?? "").trim(),
      orange: (process.env.NEXT_PUBLIC_ORANGE_NUMBER ?? "").trim(),
      afrimoney: (process.env.NEXT_PUBLIC_AFRIMONEY_NUMBER ?? "").trim(),
    },
    exchangeRateCdf: 0,
    onlinePayment: false,
    paymentGateway: "none",
    unpaidReleaseHours: RELEASE_DEFAULT_HOURS,
  };
}

export function demoSnapshot(): StoreSnapshot {
  const products = demoProducts.map((product) => ({ ...product, tone: { ...product.tone } }));
  return {
    products,
    slides: demoSlides(products),
    zones: demoZones.map((zone) => ({ ...zone, communes: [...zone.communes], fee: { ...zone.fee } })),
    settings: defaultSettings(),
  };
}

/** Lien WhatsApp vers la boutique, ou null si aucun numéro n'est configuré. */
export function whatsappLink(number: string, text: string): string | null {
  const digits = number.replace(/\D/g, "");
  if (digits.length < 8) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}
