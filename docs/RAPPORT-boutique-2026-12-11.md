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
| 5. Paiement mobile money en ligne (coupé par défaut), connexion Google + lien e-mail, propriétaire et équipe, fournisseurs, transport et douane | `supabase/migrations/20261211000200_achats.sql`, `20261211000300_equipe_paiements.sql`, `supabase/functions/mobile-money/*`, `src/lib/payments/*`, `src/components/admin/{suppliers,team}-panel.tsx`, `online-payment-panel.tsx` | lint + typecheck + 132 tests (dont 31 SQL) + export statique verts | voir `git log` | `v0.4.0-paiements-equipe` (local) | voir plus bas |
| 6. Carrousel « meilleurs produits » (accueil + onglet Vitrine), WhatsApp et journal des échanges fournisseurs | `supabase/migrations/20261211000400_vitrine_messages.sql`, `src/lib/promo.ts`, `src/components/promo-carousel.tsx`, `src/components/admin/{showcase-panel,supplier-thread}.tsx` | lint + typecheck + 145 tests (dont 35 SQL) + export statique verts | voir `git log` | `v0.5.0-vitrine` (local) | oui (branche, fusionnée dans `main` le 14/12) |
| 7. Chat client ↔ boutique (bulle « Aide et discussion » > « Écrire à la boutique », onglet Discussions dans l'admin) | `supabase/migrations/20261214000500_chat.sql`, `src/lib/chat.ts`, `src/components/shop-chat.tsx`, `src/components/store-bot.tsx`, `src/components/admin/chat-panel.tsx`, `src/lib/store/*` | lint + typecheck + 156 tests (dont 40 SQL) + export statique verts | voir `git log` | `v0.6.0-chat` (local) | oui (branche `feat/chat-boutique`) ; migration 500 NON appliquée en ligne, en attente de l'accord d'Oscar |

## Mise en ligne du 14/12

- Accord d'Oscar à 10:52 UTC. Migrations 200 (achats), 300 (équipe et paiements) et 400 (vitrine et
  échanges) appliquées sur la base en ligne ; propriétaire déclaré avec son adresse Gmail ; paiement en
  ligne laissé coupé. Seuls des objets `ie_*` ont été touchés.
- PR #1 fusionnée dans `main` (commit e74e052) : le déploiement GitHub Pages part de cette fusion.
- Reste à faire par Oscar : variables du dépôt (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`)
  et adresse du site dans Supabase *URL Configuration* ; première connexion pour créer son compte.
- Chat : construit en démonstration ; rien n'est en ligne pour le chat sans l'accord d'Oscar.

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

## Étape 5 (demande d'Oscar, 11/12 18:41 Kinshasa)

- Paiement en ligne : pawaPay (M-Pesa, Airtel Money, Orange Money) et FlexPay (les mêmes + Afrimoney)
  branchés mais **coupés** ; activation par le propriétaire seul, après ouverture d'un compte marchand.
  Wave : agrément annoncé le 17/11/2026, pas encore ouvert au public, aucune API : non intégré.
- Administration : connexion Google (Gmail) et lien e-mail ; adresse confirmée obligatoire ; rôles
  propriétaire / administrateur ; le propriétaire gère l'équipe et le paiement en ligne.
- Achats : fiches fournisseurs, statut « À la douane », transport et douane par achat, arrivées attendues
  dans le résumé.
- Rien n'est appliqué en ligne : les migrations `achats` et `equipe_paiements` attendent le feu vert
  d'Oscar ; la fonction `mobile-money` n'est pas déployée.
- Non testé localement : la fonction Edge (Deno absent), la connexion Google réelle, l'appel réel aux API
  pawaPay et FlexPay (aucun compte marchand).
- Hors de cette mission : la messagerie mail sécurisée pour l'application Laïka (tâche séparée).

## Étape 6 (mise en pause le 11/12, reprise et terminée le 14/12)

Oscar a donné le feu vert pour la mise en ligne, puis a fait passer l'application Malaïka en priorité.
Travail mis en lieu sûr, rien appliqué en ligne :

- Fait le 14/12 : carrousel « meilleurs produits » sur l'accueil (défilement toutes les 6 s, arrêté si
  l'appareil demande moins d'animations, boutons de 44 px), onglet Vitrine dans l'admin, bouton WhatsApp et
  journal des échanges sur chaque fiche fournisseur. Rien n'est envoyé depuis la boutique : le bouton
  WhatsApp ouvre l'application avec le texte, et l'échange est noté.
- Reste : mise en ligne (migrations 200 à 400, compte propriétaire, variables Pages, fusion de la PR,
  réglages de connexion Supabase), sur accord d'Oscar au moment de le faire.
- Wave : agréé le 17/11/2026 ; aucune source ne montre encore une ouverture au public en RDC. Wave a une
  API de paiement documentée (docs.wave.com/checkout), mais les exemples sont en XOF et le CDF n'y figure
  pas ; une clé s'obtient depuis un compte Wave Business. À intégrer quand Oscar aura ce compte en RDC.
- Adresse e-mail professionnelle gratuite : il faut d'abord un nom de domaine (payant). Ensuite : Zoho Mail
  « Forever Free » (5 utilisateurs, 5 Go, sans IMAP, selon les régions) ou Cloudflare Email Routing
  (réception gratuite renvoyée vers Gmail). Sans domaine : une adresse Gmail dédiée à la boutique.

## Questions pour Oscar

1. Produits réels : nom, catégorie, prix USD et CDF, quantité reçue, photos.
2. Numéros de réception M-Pesa / Airtel Money / Orange Money / Afrimoney et numéro WhatsApp.
3. Frais de livraison réels par zone (centre, sud, ouest, est) et délais.
4. Paiement à la livraison : à garder activé ou non.
5. Prestataire de paiement en ligne à retenir : pawaPay ou FlexPay (compte marchand à ouvrir par Oscar).
6. « J'ai plusieurs formats de… » et « les fournisseurs, je ne verrai pas » : phrases incomplètes, à préciser.
