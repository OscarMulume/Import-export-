# Rapport — améliorations de la boutique Import-Export (14/12/2026)

Branche : `amelioration/boutique-complete`, partie de l'audit (`amelioration/audit-admin-2026-12-14`) fusionné avec
le chat (`feat/chat-boutique`). Rien n'est encore publié sur `main` ni appliqué sur la base en ligne : chaque
migration attend l'accord d'Oscar.

| Étape | Fichiers principaux | Tests | Commit | Tag | Poussé |
|---|---|---|---|---|---|
| 1. Fusion audit + chat | admin-app.tsx, chat-panel.tsx, boutique-sql.test.ts | 177 verts | ec75b11 | — | oui (branche) |
| 2. Numéros mobile money réservés au propriétaire, stock libéré après 24 h sans paiement (réglable de 1 à 168 h) | migrations 600 et 700, stock-release.ts, backends, settings-panels.tsx | 181 verts | 52e411f | — | oui (branche) |
| 3. Visuel de partage 1200 × 630 pour WhatsApp et Facebook | app/partage.png/route.tsx, layout.tsx, seo.ts | 182 verts | ae424b5 | — | oui (branche) |
| 4. Suivi du colis sur une carte et messages au client | migration 800, delivery.ts, notify.ts, courier-app.tsx, delivery-tracker.tsx, delivery-map.tsx, admin/order-delivery.tsx | 194 verts, lint, typecheck, export statique | voir journal git | v0.7.0-suivi-colis (local) | oui (branche) ; tag : refusé par le proxy |
| 5. Mon espace client (sans compte) et double authentification de l’administration | last-order.ts, customer-space.tsx, app/compte, migration 900, second-factor.tsx, admin-app.tsx | 201 verts, lint, typecheck, export statique | voir journal git | v0.8.0-espace-client (local) | oui (branche) ; tag : refusé par le proxy |
| 6. Mise en ligne : 5 migrations (500 à 900) appliquées sur Supabase après accord d’Oscar, fusion dans main (PR #3, b4e92e9), déploiement GitHub Pages réussi, page Mon espace vérifiée en ligne | rapport, README | 201 verts (inchangé) | voir journal git | — | oui (main) |
| 7. Codes QR partout : commande (confirmation, Mon espace), produit, boutique (admin), colis (admin), vérification par le livreur | lib/qr.ts, qr-code.tsx, courier-scan.tsx, admin/parcel-qr.tsx, checkout-flow, customer-space, product-detail, showcase-panel, orders-panel, courier-app | 208 verts, lint, typecheck, export statique | voir journal git | v0.9.0-codes-qr (local) | oui ; tag : refusé par le proxy |
| 8. Code QR public pour partager le site (pied de chaque page) et test de relecture des codes (boutique, produit, commande) | share-site-qr.tsx, site-footer.tsx, qr-scan.test.ts | 211 verts, lint, typecheck, export statique | voir journal git | — | oui (main) |

## Ce que fait l'étape 4

- **Livreur** : l'équipe confie une commande (payée, ou à payer à la livraison) à un livreur et lui envoie un lien
  secret par WhatsApp. Sur `/livreur/`, le livreur choisit lui-même « Partager ma position » ; seule la dernière
  position est gardée, au plus une fois toutes les 10 s, et elle est effacée à la remise ou à l'arrêt du suivi.
- **Client** : sur la page Suivi (référence + téléphone), une carte OpenStreetMap montre la dernière position quand
  le colis est en route. Carte gratuite, chargée seulement à ce moment, avec l'attribution obligatoire.
- **Messages au client** : dans chaque commande, l'admin voit le message prêt pour l'étape en cours (reçue, paiement
  reçu, en préparation, en route avec le lien de suivi, livrée, annulée) et l'envoie en un geste par WhatsApp ou SMS
  depuis son téléphone, au seul numéro du client. Gratuit ; rien ne part tout seul.
- Un envoi entièrement automatique demanderait un fournisseur payant (WhatsApp Business Platform de Meta, ou un
  service SMS) : non fait, tarifs à vérifier avec Oscar avant tout choix.

## Ce que fait l'étape 5

- **Mon espace** (`/compte/`, dans le menu) : les commandes passées depuis ce navigateur (20 au plus), leur état
  à jour, « Suivre la commande » ou « Voir le colis sur la carte », et « Écrire à la boutique » qui ouvre la
  discussion. Pas de compte client : rien de plus n'est demandé, et le client peut effacer la liste de l'appareil.
- **Double authentification** de l'administration (code d'une application gratuite, TOTP de Supabase Auth) :
  activable par chaque membre dans l'administration ; ensuite un code est demandé à chaque connexion et la base
  refuse les droits sans lui (migration 900). Sans activation, rien ne change.
- Réglages du compte Supabase d'Oscar non modifiés (protection des mots de passe divulgués, etc.) : à faire par
  lui, étapes dans le message de fin.

## Ce qui n'a pas pu être testé ici

- La géolocalisation réelle d'un téléphone et l'affichage des tuiles OpenStreetMap (le navigateur de test n'ouvre
  pas le site local) : la logique est testée (PostgreSQL via PGlite, mode démonstration), pas l'écran sur un vrai
  téléphone.
- Les tags ne peuvent pas être poussés depuis cet environnement (refus du proxy) : ils restent locaux.
- `npm audit` signale 2 failles dans des outils de développement (cross-spawn, minimatch), déjà présentes avant
  cette étape, sans effet sur le site publié.

## Ce que fait l'étape 6 (mise en ligne, 14/12/2026)

- Les 5 mises à jour de la base sont appliquées sur le projet Supabase en ligne, chacune avec l'accord d'Oscar :
  `ie_chat`, `ie_numeros_paiement_proprietaire`, `ie_liberation_stock`, `ie_livraison_suivi`,
  `ie_double_authentification`. Avant la 700 : aucune commande Mobile Money en attente ; avant la 900 : aucun
  membre de l'administration n'avait encore de double authentification, donc personne n'est bloqué.
- La branche est fusionnée dans `main` (PR #3) ; le déploiement GitHub Pages a réussi et la page « Mon espace »
  s'affiche sur https://oscarmulume.github.io/Import-export-/compte/.
- Le site publié reste en **mode démonstration** tant que les variables `NEXT_PUBLIC_SUPABASE_URL` et
  `NEXT_PUBLIC_SUPABASE_ANON_KEY` ne sont pas ajoutées dans les variables Actions du dépôt (réglage d'Oscar),
  puis le workflow relancé.

## Ce que fait l'étape 7 (codes QR, demande d'Oscar du 14/12/2026)

- Code QR de chaque commande (confirmation et Mon espace), de chaque produit, de la boutique (onglet Vitrine) et
  de chaque colis (dans la commande, côté administration), téléchargeable en PNG ou partageable.
- Le livreur peut vérifier le colis en scannant le code du client, ou en tapant la référence ; c'est facultatif.
- Les codes ne contiennent qu'une adresse publique ; aucune donnée privée. Paiement Mobile Money par QR : non fait
  (pas demandé ; demanderait l'accord des opérateurs).
- Non testé ici : la lecture réelle par la caméra d'un téléphone (le lecteur QR du navigateur n'existe pas dans
  l'environnement de test) ; la logique de vérification et la saisie manuelle sont testées.

## Ce que fait l'étape 8 (demande d'Oscar du 15/12/2026)

- Un code QR « Partager la boutique » dans le pied de chaque page, téléchargeable ou partageable.
- Un test fabrique les codes comme le site puis les relit avec un lecteur QR (jsQR, outil de test) : le code de la
  boutique ouvre l'accueil, celui d'un produit ouvre sa fiche, celui d'une commande donne sa référence.
