# Import-Export

Boutique en ligne de vêtements, accessoires et électronique importés de Chine, livrés en République
démocratique du Congo. Les prix sont affichés en **USD** et en **CDF (FC)**.

> **État** : socle en construction. Le catalogue, les prix et les visuels sont en **mode démonstration**
> tant qu'Oscar n'a pas fourni les données réelles. Voir « À confirmer » plus bas.

## Stack

- Next.js 16 (App Router) + React 19
- TypeScript
- Tailwind CSS v4
- Supabase (optionnel, pour les commandes et comptes)
- Vitest (tests unitaires)

## Démarrage

```bash
npm install
cp .env.example .env.local
npm run dev
```

Ouvrir http://localhost:3000.

## Scripts

| Commande | Rôle |
|---|---|
| `npm run dev` | Serveur de développement |
| `npm run build` | Build de production |
| `npm run start` | Serveur de production |
| `npm run lint` | ESLint |
| `npm run typecheck` | Vérification TypeScript |
| `npm test` | Tests unitaires (Vitest) |

## Paiement

Le module de paiement est **provider-agnostique** :

- **Mode démonstration** (`NEXT_PUBLIC_DEMO_MODE=true`) : aucun débit réel, statuts explicitement de démo.
- **Flutterwave (carte)** : clé publique côté navigateur + vérification **serveur** avec la clé secrète
  via la fonction Edge `supabase/functions/verify-payment`. Sans vérification serveur réussie, la
  commande reste **en attente** — jamais « payée ». Le montant carte est débité en **USD** (le montant
  en FC reste affiché à titre indicatif).
- **Mobile money manuel** : instructions + référence ; la commande reste « en attente de confirmation »
  jusqu'à validation manuelle.

La vérification serveur est fournie comme fonction Edge Supabase (compatible export statique) :

```bash
supabase functions deploy verify-payment
supabase secrets set FLUTTERWAVE_SECRET_KEY=...
```

Puis renseigner `NEXT_PUBLIC_PAYMENT_VERIFY_URL`. Le schéma de commandes est dans
`supabase/schema.sql` (écritures via `service_role`, jamais depuis le navigateur).

Opérateurs pris en charge (RDC uniquement) : M-Pesa, Airtel Money, Orange Money, Afrimoney.

**Mobile money en ligne (coupé par défaut)** : fonction Edge `supabase/functions/mobile-money`, avec
pawaPay (M-Pesa, Airtel Money, Orange Money) ou FlexPay (les mêmes plus Afrimoney). Le client saisit son
numéro, confirme sur son téléphone, et la commande passe « payée » seulement après confirmation de
l'opérateur pour le montant exact. Activation réservée au propriétaire dans `/admin > Réglages`, après
ouverture d'un compte marchand. Détails : `supabase/functions/mobile-money/README.md`.

## Boutique : base de données, stock et administration

Le schéma de la boutique est dans `supabase/migrations/` (tables préfixées `ie_`) :

- `20261211000000_boutique.sql` : réglages, administrateurs, produits, zones de livraison de Kinshasa
  (24 communes en 4 zones), commandes, lignes, mouvements de stock, et les fonctions
  `ie_place_order`, `ie_track_order`, `ie_declare_payment`, `ie_set_order_status`, `ie_adjust_stock`.
  Les totaux et le stock sont calculés **côté base** ; le navigateur ne peut ni écrire le stock ni lire
  les commandes des autres.
- `20261211000100_boutique_photos.sql` : stockage public `ie-produits` pour les photos (1 Mo max).
- `20261211000200_achats.sql` : fiches fournisseurs (contacts, WeChat, conditions) et achats
  (brouillon → commandé → payé → en transit → à la douane → arrivé), avec transport (mode, transitaire,
  numéro de suivi, dates) et douane (déclaration, déclarant). À l'arrivée, les quantités entrent en stock une seule fois, avec un mouvement tracé. Prix
  d'achat et marges visibles uniquement par l'administrateur.

Ces migrations sont testées dans Vitest avec PGlite (`src/lib/store/boutique-sql.test.ts`). Les écrans
d'administration et de commande sont testés avec jsdom et Testing Library.

- `20261211000300_equipe_paiements.sql` : propriétaire et équipe (rôles `owner` / `admin`), réglages du
  paiement en ligne (modifiables par le propriétaire seul) et journal des paiements mobile money.
- `20261211000400_vitrine_messages.sql` : affiches du carrousel « meilleurs produits » de l'accueil (le
  visiteur ne lit que les affiches actives) et journal des échanges avec chaque fournisseur (réservé à
  l'équipe, auteur imposé par la base, aucune suppression).
- `20261214000500_chat.sql` : discussion entre un client et la boutique. Le client écrit depuis la bulle
  « Aide et discussion » sans compte ; il reçoit un jeton gardé dans son navigateur (la base ne garde que
  son empreinte). Seule l'équipe lit les discussions et répond, par fonctions contrôlées ; limites contre
  les envois en masse (3 discussions par numéro et par heure, 20 messages client par 10 minutes).
- `20261214000600_numeros_paiement_proprietaire.sql` : seul le propriétaire peut changer les numéros de
  réception mobile money (un administrateur reçoit `OWNER_ONLY`).
- `20261214000700_liberation_stock.sql` : une commande mobile money non payée est annulée et son stock
  remis en rayon après un délai réglable (24 h par défaut, de 1 à 168 h, réglage « Libérer le stock… »).
  Le paiement à la livraison et les paiements en cours de vérification ne sont jamais touchés.
- `20261214000800_livraison_suivi.sql` : suivi du colis. L'équipe confie une commande à un livreur, qui
  reçoit un lien secret (empreinte seule en base) vers **`/livreur/`** ; il choisit lui-même de partager sa
  position, seulement pendant la livraison. Seule la dernière position est gardée (au plus toutes les
  10 s), effacée à la remise. Le client la voit sur une carte OpenStreetMap dans **Suivi de commande**.
- `20261214000900_double_authentification.sql` : un membre qui active la double authentification (code
  d'application, TOTP) n'a plus ses droits sans ce code ; sans activation, rien ne change.

Toutes ces migrations sont écrites pour que le site fonctionne aussi tant qu'elles ne sont pas appliquées
(fonctions absentes ignorées). Elles s'appliquent dans l'ordre des numéros.
État au 14/12/2026 : les migrations 500 à 900 sont appliquées sur le projet Supabase en ligne.

Administration : page **`/admin`** (non indexée, absente du menu). Connexion avec **Google (Gmail)**,
par **lien reçu par e-mail**, ou par mot de passe. L'accès exige une adresse **confirmée** et présente
dans la table des administrateurs. Le propriétaire est déclaré une seule fois dans la base :

```sql
insert into public.ie_admins (email, role) values ('adresse-du-proprietaire@gmail.com', 'owner');
```

Il ajoute ensuite son équipe dans l'onglet **Équipe** ; le propriétaire ne peut pas être retiré.
Dans le tableau de bord Supabase : *Authentication > Sign In / Providers* : activer **Google** (identifiants
OAuth créés dans Google Cloud) et laisser **Confirm email** activé ; ajouter l'adresse du site dans
*URL Configuration > Redirect URLs*.

Onglets : Résumé (paiements à confirmer, commandes à préparer, ventes encaissées, stock bas, argent
engagé chez le fournisseur, marchandises attendues sous 14 jours), Fournisseurs (fiches et historique
d'achat, bouton WhatsApp, journal des échanges), Vitrine (affiches du carrousel : ajouter, réordonner,
masquer, retirer), Équipe (propriétaire seulement), Achats en Chine (coût de revient avec transport, douane et autres frais
répartis, marge par article, aide-mémoire d'achat), Commandes (confirmer un paiement, préparer, expédier, livrer, annuler avec remise en stock),
Discussions (messages des clients, messages non lus, réponse, lien WhatsApp vers le client, fermer ou rouvrir ;
rafraîchi toutes les 15 secondes),
Produits et stock (photos, prix USD/CDF, arrivages), Livraison (frais par zone), Réglages (numéros
mobile money, WhatsApp, paiement à la livraison, mode démonstration).

Dans chaque commande : **Prévenir le client** (message prêt pour l'étape en cours, envoyé en un geste par
WhatsApp ou SMS depuis le téléphone de l'équipe, au seul numéro du client ; gratuit, rien ne part tout
seul) et **Confier au livreur** (lien du livreur à envoyer par WhatsApp, arrêt du suivi). Un envoi
entièrement automatique demanderait un fournisseur payant (WhatsApp Business Platform ou service SMS).

Côté client : **Mon espace** (`/compte/`, sans compte ni mot de passe) liste les commandes passées depuis
ce navigateur, leur état à jour et le suivi, et ouvre la discussion avec la boutique. Le visuel de partage
(`/partage.png`, 1200 × 630) s'affiche quand un lien de la boutique est partagé sur WhatsApp ou Facebook.

## Codes QR

Fabriqués dans le navigateur avec la bibliothèque libre `qrcode` : gratuit, sans service extérieur, hors ligne.
Un code ne contient qu'une adresse publique (jamais de téléphone, de jeton ni de montant).

- **Commande** : page de confirmation et « Mon espace » ; le code ouvre le suivi (le téléphone reste demandé).
- **Produit** : « Partager ce produit par code QR » sur chaque fiche.
- **Site** : « Partager la boutique (code QR) » dans le pied de chaque page.
- **Boutique** : administration, onglet Vitrine, code à imprimer (affiches, autocollants, sacs).
- **Colis** : dans chaque commande de l'administration, code à coller sur le paquet.
- **Livreur** : à la remise, il peut scanner le code que montre le client (lecteur QR du navigateur quand le
  téléphone en a un, sinon saisie de la référence). Facultatif ; rien n'est enregistré.
- Chaque code se télécharge en PNG, ou se partage quand le téléphone le permet.

## Données et sauvegarde

- Sans Supabase configuré, la boutique tourne en démonstration locale (`localStorage`).
- Avec Supabase, appliquer les migrations puis renseigner `NEXT_PUBLIC_SUPABASE_URL` et
  `NEXT_PUBLIC_SUPABASE_ANON_KEY` (variables du dépôt GitHub pour le déploiement).
- Les données ne sont **pas** sauvegardées par GitHub. Export régulier conseillé :

```bash
pg_dump "$DATABASE_URL" --schema=public --table='public.ie_*' --data-only > sauvegarde-boutique.sql
```

  ou, dans le tableau de bord Supabase, Table Editor > table > Export to CSV (`ie_orders`,
  `ie_order_items`, `ie_products`).
- `supabase/schema.sql` est l’ancien schéma de commandes (paiement carte Flutterwave), conservé pour la
  fonction `verify-payment` ; il n’est pas utilisé par la boutique actuelle.

## Déploiement

Le site est publié automatiquement sur GitHub Pages par `.github/workflows/pages.yml` à chaque push sur
`main` : **https://oscarmulume.github.io/Import-export-/**.

- Source Pages : « GitHub Actions ».
- Build : `NEXT_OUTPUT=export` et `NEXT_PUBLIC_BASE_PATH=/Import-export-` (sous-chemin du dépôt).
- Le workflow enchaîne lint, typecheck, tests, build statique, puis publie `out/`.

En local, l'export statique se lance ainsi (PowerShell) :

```powershell
$env:NEXT_OUTPUT="export"
$env:NEXT_PUBLIC_BASE_PATH="/Import-export-"
npm run build
```

Le dossier `out/` peut être publié tel quel. Pour les paiements réels (vérification serveur), la fonction
Edge Supabase reste nécessaire ; le reste du site peut rester statique.

## À confirmer (blocages)

- Nom commercial définitif de la boutique et adresse de contact.
- Liste réelle des produits avec prix USD et CDF, et photos fournies par Oscar.
- Clés Flutterwave (publique + secrète) et numéros mobile money.
- Logos officiels des moyens de paiement (fichiers SVG fournis/validés).
- Frais de livraison réels par zone (valeurs de démonstration à confirmer dans /admin).
- Choix d’un prestataire de paiement en ligne (désactivé tant qu’il n’est pas validé).

© 2026 M-SEC Technology Consulting — Mulume Izuba Oscar. Tous droits réservés.
