# Rapport — design professionnel de la boutique (24/12/2026)

Mission 3 du prompt du 19/12/2026 (`PROMPT-CLAUDE-CODE-SUITE-2026-12-19.md`), reprise le 24/12 dans l'app Claude.
Avant de commencer : aucune branche, aucun commit ni aucune PR sur ce dépôt depuis le 18/12 (fusion de la PR #5),
donc la mission n'avait pas été commencée sur le PC. Branche : `amelioration/design-pro-2026-12-24`, partie de `main`.

## Ce qui change

| Partie | Avant | Après |
|---|---|---|
| Typographie | tailles écrites page par page (`text-3xl`, `text-4xl md:text-6xl`…) | une seule échelle dans `globals.css` : `text-display` (accueil), `text-section` (titres de page et de section), `text-title`, `text-eyebrow` (petit sur-titre), `text-price` (chiffres alignés). Tous les `h1` l'utilisent. |
| Carte produit | image de hauteur fixe, prix « USD · FC » sur une ligne | photo au format 4:3, rayon en sur-titre, nom sur 2 lignes au plus, prix USD en grand et FC dessous, « Prix démo » posé sur la photo |
| Fiche produit | prix, boutons et description mélangés | colonne photo fixe à l'écran sur ordinateur, prix USD/FC en grand avec les boutons dans le même bloc, description à largeur de lecture, encadré Paiement · Livraison · Suivi (textes repris de l'accueil, rien d'ajouté) |
| Photos envoyées par l'administration | JPEG, 1000 px de large au plus | **WebP** qualité 0,8, 1000 px sur le plus grand côté ; JPEG si le navigateur ne sait pas faire de WebP. Le stockage Supabase accepte déjà `image/webp`. |
| Chargement des photos | — | `fetchpriority="high"` sur la photo principale d'une fiche ; squelette du catalogue à la hauteur des nouvelles cartes (moins de sauts de page). |
| Accueil | — | section **Produit vedette** avec la vue éclatée 3D, juste après l'en-tête |

## Vue éclatée 3D du produit vedette

- **Produit choisi :** celui de la première affiche visible de la Vitrine, sinon le premier produit en vente qui a une
  vraie photo, sinon le premier produit en vente. Aucun visuel inventé : sans photo, c'est le visuel « Photo à venir »
  déjà utilisé partout.
- **Effet :** au défilement, la fiche se penche, la photo se sépare en trois bandes, puis le cadre et l'étiquette de
  prix avancent en profondeur ; l'effet s'ouvre sur le premier tiers de la section, reste ouvert, puis se referme.
- **Technique :** calques CSS 3D seulement (pas de three.js). Le script n'écoute le défilement que quand la section
  est proche de l'écran.
- **Image fixe** (rien ne bouge, section de hauteur normale) si : `prefers-reduced-motion`, `navigator.deviceMemory <= 2`,
  connexion `slow-2g`, `2g` ou `3g`, ou mode économie de données. Le HTML de départ est toujours l'image fixe.
- **Poids ajouté au premier chargement de l'accueil :** environ **1,9 Ko gzip** (limite demandée : 300 Ko).

## Mesures

| Mesure (export statique, `NEXT_PUBLIC_BASE_PATH=/Import-export-`) | Avant | Après |
|---|---|---|
| Accueil : JS + CSS du premier chargement | 696,8 Ko bruts, 213,8 Ko gzip | 704,0 Ko bruts, 215,7 Ko gzip |
| Fiche produit : JS + CSS | 694,6 Ko bruts, 213,1 Ko gzip | 698,5 Ko bruts, 214,1 Ko gzip |
| CSS total | 10,8 Ko gzip | 11,4 Ko gzip |

**Lighthouse mobile : non mesuré ici.** Cet environnement n'a pas de navigateur (le téléchargement de Chrome est
bloqué) et le quota gratuit de PageSpeed Insights était épuisé le 24/12. À faire :
- **avant :** sur https://pagespeed.web.dev avec https://oscarmulume.github.io/Import-export-/ (version en ligne = `main`) ;
- **après :** même mesure une fois la branche publiée, ou `npx lighthouse http://localhost:3000 --preset=perf --form-factor=mobile`
  sur le PC après `npm run build && npx serve out`.
Les captures Playwright de l'effet à 3 moments n'ont pas pu être faites pour la même raison.

## Migration « numéros de paiement réservés au propriétaire »

Le prompt du 19/12 demandait de préparer `docs/migrations-proposees/20261214000000_numeros_paiement_proprietaire.sql`.
Ce fichier n'existe pas : la migration est `supabase/migrations/20261214000600_numeros_paiement_proprietaire.sql`,
et elle est **déjà appliquée** sur le projet `pos-pro-msec` (version `20261214140315`, nom `ie_numeros_paiement_proprietaire`,
lue le 24/12 dans la liste des migrations en ligne). Rien à faire.

## Étapes

| Étape | Fichiers | Tests | Commit | Tag | Poussé |
|---|---|---|---|---|---|
| Design, photos WebP, vue éclatée 3D | `globals.css`, `page.tsx` et les 9 pages, `product-card.tsx`, `product-detail.tsx`, `product-visual.tsx`, `product-grid.tsx`, `promo-carousel.tsx`, `featured-exploded.tsx`, `lib/image.ts`, `lib/motion.ts`, `lib/promo.ts` | lint, typecheck, 232 tests (35 fichiers) verts, dont 21 nouveaux | voir `git log` | `design-boutique-2026-12-24` (local : le proxy refuse les tags, comme le 14/12) | branche oui, tag non |

Vérificateur `@verificateur` (AGENTS.md §6.10) : non disponible dans l'app Claude ; relecture faite à la main.

## Ce qui n'a pas pu être fait

- Lighthouse avant/après et captures de l'effet : pas de navigateur ici (voir plus haut).
- Photos à plusieurs tailles (une petite pour les cartes, une grande pour la fiche) : il faudrait soit la
  transformation d'images de Supabase (offre payante), soit enregistrer deux fichiers par photo. Les photos déjà
  en ligne restent en JPEG ; elles passent en WebP quand on les renvoie.

## Étape 2 — le client est prévenu quand sa commande change d'étape (24/12, « continuer tout en faisant les push »)

- **Suivi de commande** et **Mon espace** relisent l'état des commandes en cours toutes les minutes, seulement tant que
  la page est ouverte et visible et que le téléphone est en ligne ; tout de suite au retour sur l'onglet ou du réseau.
  Rien ne tourne quand le client ne regarde pas, et une commande livrée ou annulée n'est plus relue.
- Quand l'étape change, un bandeau apparaît dans la page (« Commande … : votre colis est en route… ») et l'onglet
  affiche « (1) » jusqu'à ce que le client appuie sur « Vu ». L'heure de la dernière vérification est affichée.
- Aucune migration, aucun service payant. Ce n'est pas une notification sur le téléphone quand la page est fermée :
  il faudrait un service worker et des notifications « push » envoyées par la boutique (fonction Edge Supabase et clés
  VAPID), à décider avec Oscar. Les messages WhatsApp/SMS prêts pour l'équipe (`lib/notify.ts`) restent en place.
- Fichiers : `lib/order-watch.ts`, `lib/use-poll-while-visible.ts`, `order-lookup.tsx`, `customer-space.tsx`.
  Tests : 9 nouveaux (241 au total, 37 fichiers), lint et typecheck verts.

## Étape 3 — panier et commande au même design (24/12, « continuer »)

- Nouveau composant `PriceStack` : le montant en dollars en premier, les francs congolais dessous, chiffres alignés.
  Utilisé pour chaque ligne du panier, le sous-total du panier, le total de la commande et l'écran de confirmation
  (à la place de « Total USD » et « Total CDF » sur deux lignes séparées).
- Titres du panier et de la commande sur l'échelle typographique (`text-title`, `text-section`).
- Cibles tactiles du panier mises à 44 px (AGENTS.md §5) : boutons − et + (32 px avant), « Retirer » et « Vider le panier ».
- Poids : page Panier 213,3 → 214,4 Ko gzip de JS/CSS.
- Tests : 3 nouveaux (244 au total, 39 fichiers), lint et typecheck verts.

## Étape 4 — catalogue hors ligne (24/12, choix d'Oscar « Catalogue hors ligne »)

- Les données du catalogue étaient déjà gardées dans le navigateur (`ie.cache.v1`) ; il manquait les pages elles-mêmes et
  les photos. Nouveau service worker `public/sw.js`, installé après le premier chargement, seulement sur le site publié :
  - pages : réseau d'abord, copie gardée si le réseau ne répond pas ; l'accueil, le catalogue, la fiche produit, le panier,
    le suivi, Mon espace et l'aide sont gardés dès l'installation (environ 40 Ko, une seule fois) ; une fiche produit
    jamais ouverte s'affiche quand même, car elle lit le catalogue gardé ;
  - fichiers `/_next/static/` (nom unique par version) : copie gardée d'abord ;
  - photos du stockage public Supabase : copie gardée et mise à jour en arrière-plan, 40 photos au plus ;
  - jamais gardé : administration, page du livreur, appels à la base (rest, auth, functions), envois (POST), fichier d'état.
- Bandeau « Pas de connexion » en haut du site quand le téléphone perd le réseau.
- Commande : sans réseau (boutique branchée sur Supabase), le bouton devient « En attente du réseau… » et les
  informations saisies restent sur la page ; rien n'est perdu ni annoncé comme envoyé.
- Une nouvelle version du site remplace l'ancienne copie dès que le client est en ligne (pages réseau d'abord ;
  anciennes copies effacées quand la version du service worker change).
- Poids : +0,3 Ko gzip au premier chargement de l'accueil (216,1 Ko au total), `sw.js` téléchargé ensuite (≈ 2 Ko).
- Non testé ici : le fonctionnement réel dans un téléphone sans réseau (pas de navigateur dans cet environnement).
  Les règles du service worker sont testées dans Node (7 tests), le bandeau dans jsdom.
- Tests : 8 nouveaux (252 au total, 41 fichiers), lint et typecheck verts.

## Questions pour Oscar

1. Publier la branche (fusion dans `main`, qui déclenche GitHub Pages) ?
2. Pour les photos à deux tailles : garder une seule taille, ou enregistrer une petite copie en plus ?
3. Voulez-vous des notifications sur le téléphone même page fermée (push web, gratuit mais avec une fonction Edge à mettre en ligne) ?

## Arrêts

Rien n'est fusionné ni publié. Aucune migration appliquée. Le paiement en ligne reste coupé.
