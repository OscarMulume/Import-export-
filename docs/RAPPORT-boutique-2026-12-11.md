# Rapport — Boutique complète Import-Export (2026-12-11)

Mission : rendre la boutique Import-Export (achat en Chine, vente à Kinshasa) utilisable pour de vrai :
catalogue géré, stock, livraison dans Kinshasa, commandes, paiement mobile money manuel ou à la
livraison, administration, puis mise en ligne (GitHub Pages + Supabase, offres gratuites uniquement).

| Étape | Fichiers | Tests | Commit | Tag | Poussé |
|---|---|---|---|---|---|
| 1. Base boutique (produits, stock, zones, commandes, RPC) | `supabase/migrations/*`, `src/lib/store/*` | 14 tests SQL PGlite + 79 au total | voir `git log` | `v0.2.0-boutique` | oui (branche `feat/boutique-complete`) |
| 2. Parcours client branché sur la base | `checkout-flow`, `order-lookup`, `product-grid`, `product-detail`, `cart*` | 79 verts | idem | idem | oui |
| 3. Administration `/admin` (commandes, produits/photos/stock, livraison, réglages) | `src/components/admin/*`, `src/app/admin/page.tsx` | lint + typecheck + 79 tests + export statique verts | idem | idem | oui |

## Vérifications locales

- `npm run lint` : OK. `npm run typecheck` : OK. `npx vitest run` : 9 fichiers, 79 tests OK.
- `NEXT_OUTPUT=export NEXT_PUBLIC_BASE_PATH=/Import-export- npm run build` : 15 pages statiques, OK.
- Règles SQL testées : totaux et stock calculés côté base, rupture de stock, commune inconnue, paiement à
  la livraison désactivé, interdiction d'écrire le stock depuis le navigateur, suivi par référence +
  téléphone, déclaration de paiement puis confirmation admin, annulation avec remise en stock unique,
  limite de 10 commandes/heure par téléphone.
- Non testé localement : la politique de stockage des photos (Supabase Storage absent de PGlite).

## Choix

- Hébergement : GitHub Pages (AGENTS.md interdit Vercel Hobby pour un usage commercial).
- Base : projet Supabase gratuit existant, tables préfixées `ie_` (aucune table existante modifiée).
- Paiement en ligne (carte) : désactivé tant qu'Oscar n'a pas choisi un prestataire.
- Frais de livraison et produits : valeurs de **démonstration**, marquées comme telles, à remplacer
  dans `/admin`.

## Questions pour Oscar

1. Produits réels : nom, catégorie, prix USD et CDF, quantité reçue, photos.
2. Numéros de réception M-Pesa / Airtel Money / Orange Money / Afrimoney et numéro WhatsApp.
3. Frais de livraison réels par zone (centre, sud, ouest, est) et délais.
4. Paiement à la livraison : à garder activé ou non.
5. Prestataire de paiement en ligne à retenir, le cas échéant.
