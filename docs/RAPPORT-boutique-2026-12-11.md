# Rapport — Boutique complète Import-Export (2026-12-11)

Mission : rendre la boutique Import-Export (achat en Chine, vente à Kinshasa) utilisable pour de vrai :
catalogue géré, stock, livraison dans Kinshasa, commandes, paiement mobile money manuel ou à la
livraison, administration, puis mise en ligne (GitHub Pages + Supabase, offres gratuites uniquement).

| Étape | Fichiers | Tests | Commit | Tag | Poussé |
|---|---|---|---|---|---|
| 1. Base boutique (produits, stock, zones, commandes, RPC) | `supabase/migrations/*`, `src/lib/store/*` | 14 tests SQL PGlite + 79 au total | voir `git log` | `v0.2.0-boutique` | oui (branche `feat/boutique-complete`) |
| 2. Parcours client branché sur la base | `checkout-flow`, `order-lookup`, `product-grid`, `product-detail`, `cart*` | 79 verts | idem | idem | oui |
| 3. Administration `/admin` (commandes, produits/photos/stock, livraison, réglages) | `src/components/admin/*`, `src/app/admin/page.tsx` | lint + typecheck + 79 tests + export statique verts | idem | idem | oui |

| 4. Achats en Chine, coût de revient, marge, résumé admin, tests d'écrans | `supabase/migrations/20261211000200_achats.sql`, `src/lib/purchases.ts`, `src/components/admin/purchases-panel.tsx`, `dashboard-panel.tsx`, tests jsdom | 101 verts (dont 20 SQL, 5 écrans) | voir `git log` | non poussé (voir plus bas) | oui (branche) |

## Mise en ligne

- 11:34 (Kinshasa 12:34) : les tables de la boutique (`ie_*`, sans les achats) et le dossier photos ont été
  créés dans le projet Supabase gratuit existant, avant la consigne d'Oscar de terminer d'abord le
  développement. Elles sont vides de vraies données (seulement les produits et zones de démonstration)
  et ne sont utilisées par aucun site public. Rien n'a été supprimé ni modifié dans les autres tables.
- Correctif appliqué au passage : le visiteur doit pouvoir exécuter `ie_is_admin()` pour lire le
  catalogue (test ajouté).
- Depuis la consigne d'Oscar (11:34:59 UTC) : plus aucune mise en ligne. La migration des achats n'est
  pas appliquée, `main` n'est pas modifiée, le site GitHub Pages reste l'ancienne version.
- Les tags Git ne peuvent pas être poussés depuis cet environnement (refus du proxy) : ils existent en
  local (`v0.2.0-boutique`, `v0.3.0-achats`) et seront à pousser depuis le poste d'Oscar
  (`git push origin --tags`).
- Les variables du dépôt GitHub (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`) ne
  peuvent pas être créées depuis cet environnement : à créer par Oscar le jour de la mise en ligne.

## Vérifications locales

- `npm run lint` : OK. `npm run typecheck` : OK. `npx vitest run` : 101 tests OK (étape 4).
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
