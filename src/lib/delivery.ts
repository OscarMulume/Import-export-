/**
 * Suivi du colis sur une carte.
 *
 * L'équipe confie une commande à un livreur et lui envoie un lien secret. Le livreur choisit lui-même de
 * partager sa position depuis ce lien, seulement pendant la livraison. Le client voit la dernière position
 * avec sa référence et son téléphone. Aucun historique n'est gardé, la position est effacée à la remise.
 * Carte : OpenStreetMap (gratuite, attribution obligatoire), chargée seulement quand il y a une position.
 */

export type DeliveryStatus = "active" | "done" | "stopped";

export type DeliveryPosition = {
  lat: number;
  lng: number;
  /** Précision annoncée par le téléphone, en mètres. */
  accuracy: number;
  at: string;
};

export type DeliveryTracking = {
  status: DeliveryStatus;
  courierName: string;
  startedAt: string;
  endedAt: string | null;
  position: DeliveryPosition | null;
};

export type StartedDelivery = { token: string; delivery: DeliveryTracking };

export type CourierView = {
  reference: string;
  customerName: string;
  customerPhone: string;
  commune: string;
  address: string;
  notes: string | null;
  paymentMethod: string;
  orderStatus: string;
  totals: { usd: number; cdf: number };
  delivery: DeliveryTracking;
};

/** Le livreur envoie sa position au plus toutes les 20 secondes ; le client rafraîchit toutes les 20 secondes. */
export const COURIER_PING_MS = 20_000;
export const TRACK_REFRESH_MS = 20_000;
/** Au-delà, la position affichée est signalée comme ancienne. */
export const STALE_POSITION_MS = 5 * 60_000;

export const LOCAL_COURIER_TOKEN_PATTERN = /^[a-f0-9]{32,128}$/;

export function isValidPosition(lat: number, lng: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

export function validateCourierName(name: string): string | null {
  const trimmed = name.trim();
  return trimmed.length >= 2 && trimmed.length <= 60 ? null : "Indiquez le nom du livreur (2 à 60 caractères).";
}

/** Lien à envoyer au livreur. `origin` + `basePath` de la boutique, jeton dans le fragment (#) : jamais envoyé au serveur web. */
export function courierLink(siteBase: string, token: string): string {
  return `${siteBase.replace(/\/+$/, "")}/livreur/#${token}`;
}

/** Lit le jeton du livreur dans l'adresse (fragment). */
export function readCourierToken(hash: string): string | null {
  const token = hash.replace(/^#/, "").trim().toLowerCase();
  return LOCAL_COURIER_TOKEN_PATTERN.test(token) ? token : null;
}

export function positionAge(position: DeliveryPosition, now: Date = new Date()): number {
  const at = Date.parse(position.at);
  return Number.isNaN(at) ? Number.POSITIVE_INFINITY : Math.max(0, now.getTime() - at);
}

export function describeAge(ms: number): string {
  if (!Number.isFinite(ms)) return "heure inconnue";
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return "il y a moins d’une minute";
  if (minutes < 60) return `il y a ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return `il y a ${hours} h`;
}

/** Lien OpenStreetMap vers la position (pour ouvrir dans une application de cartes). */
export function openStreetMapLink(position: Pick<DeliveryPosition, "lat" | "lng">): string {
  const lat = position.lat.toFixed(5);
  const lng = position.lng.toFixed(5);
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=16/${lat}/${lng}`;
}
