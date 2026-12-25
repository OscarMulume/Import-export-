# Rapport — boutique Import-Export au niveau des leaders (mission 2, commencée le 25/12/2026)

Prompt : `PROMPT-CLAUDE-CODE-NIVEAU-PRO-2026-12-24.md`, mission 2, reprise dans l'app Claude sur demande d'Oscar
(« on peut continuer », 25/12). Base : branche `amelioration/design-pro-2026-12-24` (PR #6, non fusionnée).
Ordre choisi : ce qui a le plus d'effet sur la vente d'abord (recherche, variantes, comptes clients).

## Étapes

| Étape | Fichiers | Tests | Tag | Poussé |
|---|---|---|---|---|
| 1. Recherche, filtres et tri du catalogue | `lib/catalogue-filter.ts`, `components/catalogue-browser.tsx`, `product-grid.tsx`, pages Catalogue et rayon | 264 verts (12 nouveaux), lint et typecheck verts | `recherche-catalogue-2026-12-25` (local) | branche oui |
| 2. Vérifications à chaque demande de fusion (point 13) | `.github/workflows/ci.yml` | lint, typecheck, tests et build statique sur GitHub : verts sur la PR #6 | — | branche oui |
| 4. Comptes clients sans mot de passe (point 2) | `supabase/migrations/20261225000100_comptes_clients.sql`, `supabase/functions/customer-code/`, `lib/customer-account.ts`, `lib/use-customer-session.ts`, `components/customer-account-panel.tsx`, Mon espace, commande | 292 verts (10 nouveaux, dont 7 en PostgreSQL) | — | branche oui ; **migration non appliquée, fonction Edge non déployée (ARRÊT)** |
| 5. Bot de la boutique amélioré (demande d'Oscar du 25/12) | `lib/bot.ts`, `components/store-bot.tsx` | 298 verts (6 nouveaux) | — | branche oui |
| 6. Journal des actions, traçabilité (demande d'Oscar du 25/12, point 12) | `supabase/migrations/20261225000200_journal.sql`, `lib/audit.ts`, `components/admin/journal-panel.tsx`, onglet Journal | 306 verts (8 nouveaux, dont 5 en PostgreSQL) | — | branche oui ; **migration non appliquée (ARRÊT)** |
| 7. Vérification par e-mail et envoi réel des SMS et e-mails (demande d'Oscar du 25/12) | `supabase/migrations/20261225000300_email_clients.sql`, `supabase/functions/_shared/messaging.ts`, `supabase/functions/customer-code/` (fonction et README), `lib/customer-account.ts`, `components/customer-account-panel.tsx`, les deux sources de données | 331 verts (25 nouveaux, dont 6 en PostgreSQL) | — | branche oui ; **migration non appliquée, fonction non déployée, aucun compte ouvert, aucune clé (ARRÊT)** |
| 8. Avis clients vérifiés et modérés (point 6) | `supabase/migrations/20261225000400_avis.sql`, `lib/reviews.ts`, `components/stars.tsx`, `product-reviews.tsx`, `review-form.tsx`, `admin/reviews-panel.tsx`, fiche produit, suivi de commande, onglet Avis clients | 339 verts (8 nouveaux, dont 5 en PostgreSQL), build statique vert | — | branche oui ; **migration non appliquée (ARRÊT)** |
| 9. Codes promo (point 5) et correction des variantes à la commande | `supabase/migrations/20261225000500_codes_promo.sql` (générée par un script depuis la fonction de commande des variantes), `lib/promo-codes.ts`, `components/admin/promo-codes-panel.tsx`, commande, suivi, administration des commandes | 350 verts (11 nouveaux, dont 6 en PostgreSQL) | — | branche oui ; **migration non appliquée (ARRÊT)** |
| 10. Précommande avec acompte (point 7), éteinte par défaut | `supabase/migrations/20261225000600_precommandes.sql`, `lib/preorder.ts`, `components/preorder-panel.tsx`, `preorder-card.tsx`, `admin/preorders-panel.tsx`, fiche produit, suivi, onglet Précommandes | 358 verts (8 nouveaux, dont 5 en PostgreSQL), build statique vert | — | branche oui ; **migration non appliquée (ARRÊT)** |
| 11. Étoiles des avis sur les cartes et liste d'envies | `components/card-rating.tsx`, `lib/use-review-summaries.ts`, `lib/wishlist.ts`, `lib/use-wishlist.ts`, `components/wishlist-button.tsx`, `wishlist-view.tsx`, page `/envies`, carte et fiche produit | 361 verts (3 nouveaux), build statique vert | — | branche oui ; aucune migration |
| 12. SMS et e-mails de suivi de commande au client, éteints par défaut | `supabase/migrations/20261225000700_notifications_commandes.sql`, `supabase/functions/order-notify/` (fonction et README), `supabase/functions/_shared/order-messages.ts`, `components/admin/order-delivery.tsx` | 365 verts (4 nouveaux, dont 1 en PostgreSQL) | — | branche oui ; **migration non appliquée, fonction non déployée (ARRÊT)** |
| 3. Variantes produit, taille et couleur (point 4) | `supabase/migrations/20261225000000_variantes.sql`, `lib/catalogue.ts`, `lib/cart.ts`, les deux sources de données, fiche produit, carte produit, panier, commande, administration | 282 verts (18 nouveaux, dont 9 en PostgreSQL), lint et typecheck verts | — | branche oui ; **migration non appliquée (ARRÊT)** |

### 1. Recherche, filtres et tri

- Recherche dans le nom et la description, sans tenir compte des accents ni des majuscules ; « sacs » trouve « sac ».
  Tous les mots tapés doivent se retrouver ; les produits dont le nom correspond passent en premier.
- Filtres « En stock seulement » et prix minimum / maximum en USD ; tri par pertinence, prix croissant ou
  décroissant, nom. Le nombre d'articles trouvés est annoncé (aussi aux lecteurs d'écran).
- Tout se fait dans le navigateur, sur le catalogue déjà chargé : rien ne part sur le réseau à chaque lettre, et la
  recherche marche hors ligne. Les choix restent dans l'adresse (`?q=sac&stock=1&max=20&tri=prix-croissant`) :
  un lien partagé sur WhatsApp ouvre la même recherche.
- Poids : page Catalogue 212,8 → 216,0 Ko gzip de JS/CSS (avec les étapes du 24/12).
- **Non fait : filtre « délai d'arrivée ».** Les produits n'ont aucun champ de délai aujourd'hui ; il viendra avec
  le point 7 du prompt (date calculée depuis les achats en cours, jamais inventée).

### 3. Variantes produit (taille, couleur) avec un stock chacune

- **Fiche produit :** le client choisit sa taille ou sa couleur avant « Ajouter au panier » ; une variante épuisée
  est barrée et ne se choisit pas ; s'il n'y en a qu'une, elle est choisie d'office. La carte du catalogue mène à la
  fiche (« Choisir taille ou couleur »).
- **Panier et commande :** une ligne par variante (deux tailles du même t-shirt = deux lignes), stock vérifié sur la
  variante, ligne de commande nommée « Produit — Variante » (visible partout : suivi, administration, messages).
- **Administration :** dans Produits et stock, « Ajouter des tailles ou des couleurs » (taille, couleur, libellé),
  stock de chaque variante (+ Arrivage / − Retirer, tracé), « Cacher » une variante. Le stock du produit devient la
  somme de ses variantes ; régler le stock du produit entier est alors refusé.
- **Base (migration écrite et testée dans PGlite, NON appliquée) :** `20261225000000_variantes.sql`. Table
  `ie_product_variants` (lecture publique des variantes actives, aucune écriture directe), `ie_place_order`
  redéfinie (variante obligatoire, stock verrouillé puis décrémenté), retour du stock des variantes à toute
  annulation (par l'équipe ou automatique), `ie_save_variant` et `ie_adjust_variant_stock` réservées à l'équipe.
  Correction au passage : une annulation avec deux lignes du même produit remettait une seule ligne en stock
  (`update … from`) ; pour un produit à variantes, le stock est maintenant recalculé.
- **Tant que la migration n'est pas appliquée,** le site publié fonctionne comme avant (aucune variante lue).
- **Limite :** l'arrivée d'un achat fournisseur s'ajoute au produit, pas à une variante (TODO : arrivages par
  variante) ; pour un produit à variantes, l'équipe règle le stock de chaque variante.
- **Commande pour l'appliquer (après le oui d'Oscar) :** appliquer le fichier
  `supabase/migrations/20261225000000_variantes.sql` sur le projet `pos-pro-msec` (carte de validation Supabase),
  puis la requête de vérification en fin de fichier.

### 4. Comptes clients sans mot de passe

- **Mon espace → Mon compte :** le client tape son numéro, reçoit un code à 6 chiffres, le tape, et retrouve
  **toutes** les commandes passées avec ce numéro (sur n'importe quel téléphone), plus jusqu'à 5 adresses
  enregistrées. « Se déconnecter » ferme la session. La commande sans compte reste possible.
- **Commande :** un client connecté choisit une adresse enregistrée, qui remplit la commune et l'adresse.
- **Sécurité :** code valable 10 minutes, 5 essais, 3 codes par numéro et par heure ; la base ne garde que
  l'empreinte (sha256) du code et du jeton ; session de 30 jours ; tables fermées, tout passe par des fonctions.
  **Un visiteur ne peut jamais créer un code depuis le navigateur** : seule la fonction Edge `customer-code`
  (rôle service) le peut, et elle l'envoie.
- **Interrupteur éteint :** sans `CUSTOMER_CODE_PROVIDER`, la fonction Edge refuse et le site affiche « La connexion
  par code n'est pas encore ouverte ». Mode `simule` : code écrit dans les journaux Supabase (pour un essai par
  Oscar seul, jamais avec de vrais clients). En démonstration locale, le code est montré à l'écran.
- **À fournir par Oscar :** le fournisseur SMS ou WhatsApp (TODO dans la fonction Edge), puis son accord pour
  appliquer `20261225000100_comptes_clients.sql` et déployer `customer-code`.

### 5. Bot de la boutique (bulle « Aide et discussion »)

Le bot d'Oscar est l'assistant de la bulle d'aide (`lib/bot.ts`, réponses par règles, sans IA externe). Il sait maintenant :
- trouver un article par son nom, avec son prix en USD et en FC, son stock et ses tailles ou couleurs disponibles ;
- répondre à un budget (« moins de 20 $ », « sous 10 dollars ») avec les articles en stock, du moins cher au plus cher ;
- donner les frais et le délai de livraison de la commune nommée, lus dans les zones réglées par la boutique
  (avec « tarif de démonstration » tant que la zone est en démo) ;
- ouvrir le suivi d'une référence collée (IE-…) ; expliquer le compte sans mot de passe ;
- passer la main à une personne : bouton « Écrire à la boutique » qui ouvre la discussion intégrée ;
- boutons et liens de 44 px. Aucun contact, prix ou délai inventé.

### 6. Journal des actions (traçabilité)

- Chaque changement fait dans l'administration est écrit dans `ie_audit_log` par la base elle-même (déclencheurs) :
  qui (adresse du compte), quand, quelle table et quelle ligne, et les champs changés avant → après.
  Suivis : produits, tailles/couleurs, réglages (dont les numéros de réception de l'argent), zones, équipe,
  affiches, fournisseurs, achats, et le statut des commandes. Les commandes passées par les clients et leurs
  données personnelles ne sont pas notées.
- Les connexions de l'équipe sont notées (une ligne par membre et par 10 minutes).
- Ajout seul : personne ne peut modifier ni effacer le journal, même le propriétaire. Lecture par le propriétaire
  seulement, dans le nouvel onglet **Journal** (recherche par personne, produit ou commande ; numéros d'argent
  masqués à l'écran). En démonstration locale, le journal reste vide.

### 7. Vérification par e-mail et envoi réel des SMS et e-mails

- Le client connecté peut lier une adresse e-mail : il reçoit un code par e-mail et le tape pour la confirmer.
  Ensuite, à la connexion, il choisit « Par SMS » ou « Par e-mail ». Le code par e-mail part **seulement** vers
  l'adresse déjà confirmée sur ce numéro : personne ne peut se faire envoyer le code d'un autre client.
- Un code de confirmation d'e-mail n'ouvre jamais de session, et l'inverse non plus. Même limite partagée :
  3 codes par heure et par numéro, 5 essais par code, 10 minutes.
- Envoi réel branché, éteint par défaut, sur quatre fournisseurs : Plivo ou Twilio pour les SMS, Brevo ou Resend
  pour les e-mails. Mode `simule` pour un essai : le message s'écrit dans les journaux, rien ne part.
  Un fournisseur à qui il manque un secret reste éteint. Les journaux ne montrent jamais un numéro entier ni une clé.
- Textes des messages : `codeSms` et `codeEmail` dans `supabase/functions/_shared/messaging.ts` (aucun lien dans
  l'e-mail, pour ne ressembler à aucun hameçonnage). À relire par Oscar avant le premier envoi réel.
- Prix relevés le 25/12/2026 :
  - E-mail : Brevo gratuit jusqu'à 300 par jour (https://www.brevo.com/features/email-api/) ;
    Resend gratuit jusqu'à 3 000 par mois (https://resend.com/pricing), mais demande un domaine à soi.
  - SMS vers la RDC : Plivo dès 0,0842 $ sur Vodacom, jusqu'à 0,4411 $ selon le réseau
    (https://www.plivo.com/sms/pricing/cd/) ; Twilio 0,2994 $ (https://www.twilio.com/en-us/sms/pricing/cd).
  - L'API SMS d'Orange RDC est marquée « dépréciée » sur son site : non branchée.
- **ARRÊT :** appliquer `20261225000300_email_clients.sql` (après `000100`), déployer `customer-code`, ouvrir un
  compte chez un fournisseur et mettre les secrets. Marche à suivre : `supabase/functions/customer-code/README.md`.

### 8. Avis clients vérifiés

- Seul un client dont la commande est **livrée** peut noter un produit de cette commande, une fois par produit.
  Il le fait depuis le suivi de commande (référence et numéro, comme pour suivre le colis). Aucun faux avis
  possible, et aucun avis n'est inventé : la fiche affiche « Pas encore d'avis » tant qu'il n'y en a pas.
- Un avis arrive « À vérifier » dans le nouvel onglet **Avis clients** de l'administration ; il n'est visible
  qu'après « Publier ». « Masquer » le retire. Le journal note qui publie ou masque.
- Sur la fiche produit : note moyenne, nombre d'avis, texte, prénom et initiale du nom, date et « Achat vérifié ».
  Jamais le numéro, l'adresse ni la référence de la commande. Étoiles lues par les lecteurs d'écran, choix de la
  note au clavier avec des cibles de 44 px.
- Pas encore fait : les étoiles sur les cartes du catalogue (le résumé est prêt côté base : `ie_review_summaries`).
- **ARRÊT :** appliquer `20261225000400_avis.sql` (après `000200`).

### 9. Codes promo

- L'équipe crée des codes dans le nouvel onglet **Codes promo** : pourcentage de 1 à 90 %, ou montant fixe en USD
  et en FC ; début, fin, minimum d'achat et nombre d'utilisations facultatifs. Chaque création ou changement est
  noté au journal.
- Le client tape le code dans « Votre commande » ; la réduction s'affiche, puis la base la **recalcule** sur ses
  propres prix au moment de la commande. Elle porte sur les articles seulement, jamais sur la livraison, et ne
  dépasse jamais le sous-total. Le code est compté dans la même opération que la commande ; une commande annulée
  (à la main ou faute de paiement) rend son utilisation.
- Le site peut seulement vérifier un code : la liste des codes n'est lisible que par l'équipe.
- Limite connue : quelqu'un pourrait essayer des codes un par un sur la vérification. Choisir des codes peu
  devinables pour les grosses réductions et mettre un nombre d'utilisations.
- **Correction trouvée en route :** la page de commande n'envoyait pas la taille ou la couleur choisie, donc un
  produit à variantes aurait été refusé à la commande. C'est corrigé et couvert par un test.
- Pas fait : liste d'envies (à faire après la précommande si Oscar la veut toujours).
- **ARRÊT :** appliquer `20261225000500_codes_promo.sql` (après `000000` et `000200`).

### 10. Précommande avec acompte

- **Éteinte par défaut.** Seul le propriétaire l'ouvre, dans l'onglet **Précommandes**, et choisit l'acompte
  (10 à 100 %, 30 % proposé). Tant qu'elle est fermée, le site ne change pas.
- Un produit épuisé, sans tailles ni couleurs, devient précommandable seulement s'il fait partie d'un achat en
  cours dans « Achats en Chine » (commandé, payé, expédié ou en douane). La quantité possible est celle de
  l'arrivage moins ce qui est déjà précommandé. La date affichée est la date d'arrivée prévue saisie sur l'achat ;
  sans date, le site dit « Date d'arrivée à confirmer ». Rien n'est inventé.
- Le client paie l'acompte par mobile money **comme aujourd'hui** (envoi au numéro de la boutique, puis « J'ai
  envoyé l'acompte »). Aucun paiement en ligne n'est ajouté, et le paiement à la livraison n'est pas proposé pour
  un acompte. La précommande se suit avec sa référence PR-… dans « Suivi de commande ».
- L'équipe marque « Acompte reçu », puis, une fois l'achat reçu, « Transformer en commande » : la commande IE-…
  est créée par la même fonction que toutes les commandes (stock pris à ce moment), passe en préparation, et sa
  note indique l'acompte reçu et le reste à payer.
- Les précommandes ont leur propre table : la libération des commandes non payées et les annulations de
  commandes ne sont pas touchées. Tout changement est noté au journal.
- Limite remarquée : un achat fournisseur reçu ajoute du stock au produit, pas à ses tailles ou couleurs. Pour un
  produit à variantes, le stock reçu se règle encore taille par taille dans « Produits et stock ».
- **ARRÊT :** appliquer `20261225000600_precommandes.sql` (après `000500`), puis ouvrir la précommande si Oscar
  le souhaite.

### 11. Étoiles et liste d'envies

- Les cartes du catalogue montrent la note moyenne et le nombre d'avis publiés, seulement s'il y en a. Un seul
  appel pour toute la page, relu après 5 minutes ou dès qu'un avis est publié ou masqué.
- Un cœur sur chaque carte et sur la fiche ajoute le produit à « Mes envies » (nouvelle page, dans le menu). La
  liste reste dans ce navigateur, 50 produits au plus ; rien n'est envoyé et aucun compte n'est demandé.
  La page n'est pas indexée par les moteurs de recherche.

### 12. Suivi de commande envoyé au client par SMS ou e-mail

- Dans chaque commande, à côté des boutons WhatsApp et SMS du téléphone, un bouton « Envoyer au client par SMS »
  (et e-mail si le client en a donné un) apparaît **seulement** quand le propriétaire a branché un fournisseur et
  mis `ORDER_NOTIFY_ENABLED=oui`. En démonstration et tant que ce n'est pas fait, rien ne change.
- Rien ne part tout seul : un membre de l'équipe appuie sur le bouton. La fonction vérifie qu'il est de l'équipe,
  lit la commande côté serveur, et n'envoie jamais deux fois le même message pour la même étape.
- Le texte est exactement celui des boutons WhatsApp et SMS (un test le vérifie à chaque étape).
- **ARRÊT :** appliquer `20261225000700_notifications_commandes.sql`, déployer `order-notify` et mettre les
  secrets. Marche à suivre : `supabase/functions/order-notify/README.md`.

## Ordre d'application des migrations (aucune n'est appliquée)

1. `20261225000000_variantes.sql`
2. `20261225000100_comptes_clients.sql`
3. `20261225000200_journal.sql`
4. `20261225000300_email_clients.sql`
5. `20261225000400_avis.sql`
6. `20261225000500_codes_promo.sql`
7. `20261225000600_precommandes.sql`
8. `20261225000700_notifications_commandes.sql`

Chaque migration est rejouée deux fois de suite dans les tests (PGlite) sans erreur.

