import type { DeliveryZone } from "./types";

/**
 * Les 24 communes de la ville-province de Kinshasa.
 * Source : découpage administratif de Kinshasa (4 districts, 24 communes).
 */
export const KINSHASA_COMMUNES = [
  "Bandalungwa",
  "Barumbu",
  "Bumbu",
  "Gombe",
  "Kalamu",
  "Kasa-Vubu",
  "Kimbanseke",
  "Kinshasa",
  "Kintambo",
  "Kisenso",
  "Lemba",
  "Limete",
  "Lingwala",
  "Makala",
  "Maluku",
  "Masina",
  "Matete",
  "Mont-Ngafula",
  "N'djili",
  "Ngaba",
  "Ngaliema",
  "Ngiri-Ngiri",
  "Nsele",
  "Selembao",
] as const;

export type KinshasaCommune = (typeof KINSHASA_COMMUNES)[number];

export function isKinshasaCommune(value: string): value is KinshasaCommune {
  return (KINSHASA_COMMUNES as readonly string[]).includes(value);
}

/**
 * Zones et frais de livraison de DÉMONSTRATION.
 *
 * TODO(Oscar) : confirmer les frais réels (moto, taxi-bus, livreur) et les délais.
 * Les mêmes valeurs sont semées dans la base Supabase et restent modifiables
 * depuis l'administration (/admin).
 */
export const demoZones: DeliveryZone[] = [
  {
    id: "centre",
    name: "Centre",
    communes: ["Gombe", "Lingwala", "Barumbu", "Kinshasa", "Kintambo"],
    fee: { usd: 2, cdf: 5600 },
    eta: "24 h",
    active: true,
    demo: true,
  },
  {
    id: "sud",
    name: "Centre-Sud",
    communes: [
      "Kalamu",
      "Kasa-Vubu",
      "Ngiri-Ngiri",
      "Lemba",
      "Limete",
      "Matete",
      "Ngaba",
      "Kisenso",
      "Makala",
      "Bumbu",
    ],
    fee: { usd: 3, cdf: 8400 },
    eta: "24 à 48 h",
    active: true,
    demo: true,
  },
  {
    id: "ouest",
    name: "Ouest",
    communes: ["Ngaliema", "Bandalungwa", "Selembao", "Mont-Ngafula"],
    fee: { usd: 3, cdf: 8400 },
    eta: "24 à 48 h",
    active: true,
    demo: true,
  },
  {
    id: "est",
    name: "Est",
    communes: ["Masina", "N'djili", "Kimbanseke", "Nsele", "Maluku"],
    fee: { usd: 5, cdf: 14000 },
    eta: "48 à 72 h",
    active: true,
    demo: true,
  },
];

/** Zone active qui dessert la commune, ou undefined. */
export function zoneForCommune(zones: DeliveryZone[], commune: string): DeliveryZone | undefined {
  return zones.find((zone) => zone.active && zone.communes.includes(commune));
}
