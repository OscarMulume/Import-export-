# Audit et améliorations de la boutique — 14/12/2026

Dépôt `OscarMulume/Import-export-`, branche `amelioration/audit-admin-2026-12-14`, partie de `main` (`e74e052`).
Base : projet Supabase `pos-pro-msec`, tables `public.ie_*`. Rien n'a été publié, aucune migration appliquée,
le paiement en ligne n'a pas été touché.

> **Nom à confirmer.** La demande parle de « boutique HERBO », mais ce dépôt est la boutique **Import-Export**
> (vêtements, accessoires, électronique importés de Chine). Herbo, la boutique de médicaments traditionnels,
> est un autre dépôt (`OscarMulume/herbo`). L'audit porte sur Import-Export, le dépôt nommé dans la demande.

## 1. Méthode

- **Code.** `npm run lint`, `npm run typecheck`, `npm test`, puis build statique comme sur GitHub Pages.
- **Navigateur.**
  - Playwright sur le site construit, à 360 px et 1 280 px, avec axe-core (WCAG 2 A et AA).
  - Parcours complet : accueil, fiche produit, ajout au panier, panier, commande, suivi, aide, administration.
- **Base en ligne, en lecture seule.**
  - Droits de chaque table (RLS), politiques, fonctions et droits d'exécution.
  - Espace de stockage des photos, alertes de sécurité Supabase.
  - Données présentes : 9 produits, tous de démonstration ; 0 commande ; mode démonstration activé.
- **Non vérifié.**
  - Le site publié lui-même : l'adresse n'est pas joignable depuis cet environnement.
  - Les variables du dépôt GitHub : l'API Actions est fermée ici.

## 2. Rapport d'audit, par gravité

### Critique

| # | Constat | Preuve | État |
|---|---|---|---|
| C1 | **Tout administrateur peut changer les numéros M-Pesa, Airtel Money, Orange Money et Afrimoney** qui reçoivent l'argent des clients. Un membre de l'équipe pourrait y mettre son propre numéro. Seuls le paiement en ligne et le choix de l'agrégateur étaient réservés au propriétaire. | `ie_guard_payment_settings` ; test PGlite « sans la proposition, un administrateur peut changer le numéro M-Pesa » | **Écran corrigé** (champs bloqués hors propriétaire). **Base : correction prête, non appliquée** (`docs/migrations-proposees/20261214000000_numeros_paiement_proprietaire.sql`, testée). |

### Important

| # | Constat | État |
|---|---|---|
| I1 | **Le stock est réservé dès la commande, sans délai d'expiration.** La limite est de quelques commandes par téléphone et par heure. En changeant de numéro, une personne peut bloquer tout le stock avec de fausses commandes jamais payées. | Non corrigé : il faut choisir un délai de libération (question 2), puis une migration. |
| I2 | **Page trop lourde sur connexion lente.** Le client Supabase (77 Ko compressés) était chargé sur toutes les pages : 253 Ko de JavaScript compressé pour l'accueil. | **Corrigé** : le client n'est plus dans le chargement initial, il est téléchargé au premier besoin, et retéléchargé après une coupure réseau. Accueil mesuré à 191 Ko (−62 Ko ; le reste du module est partagé avec d'autres pages). Test `lazy-backend.test.ts`. |
| I3 | **Référencement incomplet.** Il manquait le plan du site, `robots.txt`, l'adresse de base, l'adresse de partage (`og:url`) et la carte de partage. | **Corrigé** (`sitemap.xml`, `robots.txt`, `metadataBase`, `og:url`, carte « summary » ; panier et commande marqués « ne pas indexer »). Test `seo.test.ts`. |
| I4 | **Pas d'image de partage** pour WhatsApp et Facebook : aucun visuel de la marque n'est fourni. | Non corrigé : aucun visuel n'est inventé (question 3). |
| I5 | **Fiches produit non indexables une par une** : l'adresse est `/produit/?id=…`, et le contenu n'est chargé qu'une fois la page ouverte. | Non corrigé : il faut des pages produit générées au build, une fois le vrai catalogue saisi. |
| I6 | **Connexion des administrateurs.** La protection contre les mots de passe compromis est désactivée dans Supabase Auth, et il n'y a pas de double authentification pour le propriétaire. | Non corrigé : réglage de votre compte Supabase (question 4). |
| I7 | **Tableau de bord.** Le nombre de commandes du jour manquait, et le jour était calculé en heure UTC. | **Corrigé** : tuile « Commandes du jour », calculée à l'heure de Kinshasa. Test dans `purchases.test.ts`. |
| I8 | **Discussions avec les clients absentes de l'administration.** Elles passent par WhatsApp, sans trace dans la boutique. | Écran honnête ajouté, avec le bouton WhatsApp. Une vraie messagerie demanderait une table, donc une migration (question 5). |
| I9 | **La boutique en ligne est encore en démonstration** : 9 produits de démonstration actifs, `demo_mode = true`. | En attente des vrais produits, prix, photos et numéros. |
| I10 | **Variables du dépôt GitHub non vérifiables d'ici.** Si elles manquent, le site publié tourne en démonstration locale, et `/admin` s'ouvre sans connexion (les données restent dans le navigateur du visiteur). | L'espace « Gestion du code » affiche maintenant les réglages présents ou manquants. |

### Mineur

| # | Constat | État |
|---|---|---|
| M1 | Pastilles « 01, 02… » de l'accueil : contraste de 4,44 au lieu de 4,5. | **Corrigé** ; test `contraste.test.ts`. |
| M2 | Liens du pied de page et onglets de l'administration de moins de 44 px de haut. | Onglets de l'administration à 44 px. Pied de page non traité. |
| M3 | `robots.txt` placé sous `/Import-export-/` : les moteurs ne le lisent qu'à la racine d'un domaine. | Sans effet tant qu'il n'y a pas de domaine propre. Le plan du site reste utile (à déclarer dans Google Search Console). |
| M4 | Deux rôles seulement dans l'équipe (propriétaire, administrateur) : pas de rôle limité, de type gérant ou vendeur. | Proposition au plan (étape 6). |
| M5 | Gros fichiers (`supabase-backend.ts` 701 lignes, `local-backend.ts` 686, `purchases-panel.tsx` 689). Les deux modes (démo et Supabase) sont écrits deux fois, et c'est voulu. | Non traité : pas de refonte sans besoin. |
| M6 | Pas de mesure de couverture des tests (outil non installé). | 166 tests, dont 37 sur la base réelle (PGlite). |

### Ce qui est solide

- **Tables :** la RLS est active sur les 13 tables `ie_*`. Les commandes, paiements, achats, fournisseurs, mouvements de stock et l'équipe sont lisibles par les seuls administrateurs.
- **Fonctions :**
  - Toutes les fonctions `SECURITY DEFINER` ont un `search_path` fixé.
  - Le visiteur anonyme ne peut que commander, suivre une commande (référence + téléphone) et déclarer un paiement.
  - La file de paiement et les écritures sensibles sont réservées au serveur.
- **Photos :** dossier public en lecture seule. L'écriture est réservée aux administrateurs, limitée à 1 Mo et aux formats JPEG, PNG et WebP.
- **Clés :** aucune clé secrète dans le code. La clé publique Supabase passe par une variable. La vérification des paiements se fait côté serveur.
- **Parcours client sur téléphone (360 px)** : complet, sans défilement horizontal, sans erreur JavaScript. Tous les champs de la commande ont un libellé.
- **Qualité du code :** lint, typecheck et tests sont verts.

## 3. Administration en deux espaces (fait)

- **Gestion du site** (gérant), menu propre :
  - tableau de bord (commandes du jour, paiements à confirmer, à préparer, en livraison, ventes, ruptures) ;
  - commandes ; produits et stock ; vitrine ; discussions ; fournisseurs ; achats en Chine ; livraison ;
  - paiements et réglages ;
  - équipe et rôles (propriétaire).
- **Gestion du code** (propriétaire seulement) :
  - version en ligne et date de publication ;
  - état du dernier déploiement GitHub Pages (API publique de GitHub, sans clé), avec alerte si un déploiement plus récent existe ;
  - 10 derniers changements du code ;
  - migrations du dépôt, avec le lien Supabase pour voir celles qui sont appliquées ou en attente ;
  - réglages présents ou manquants, sans jamais leur valeur ;
  - résultat des tests du déploiement ;
  - liens vers GitHub et Supabase.
- **Source des informations :**
  - elles viennent de `etat-deploiement.json`, créé par `scripts/etat-deploiement.mjs` pendant le déploiement ;
  - un test vérifie qu'aucune valeur de réglage, ni l'adresse ni le nom du projet Supabase, n'y figure ;
  - ces informations sont publiques (le fichier est lisible par tous) : seul l'écran est réservé au propriétaire.
- **Limite.** L'état réel des migrations dans la base et les alertes de sécurité Supabase ne peuvent pas être lus par un site statique sans clé : l'espace donne le lien direct.

## 4. Plan des améliorations, dans l'ordre

1. **C1 (base).** Valider puis appliquer la proposition des numéros réservés au propriétaire. Elle est prête et testée.
2. **I1.** Choisir le délai après lequel une commande non payée libère son stock (par exemple 24 h). J'écris la migration et son test, puis vous l'appliquez après accord.
3. **I6.** Activer dans Supabase la protection contre les mots de passe compromis, et la double authentification du propriétaire.
4. **I9.** Saisir les vrais produits, prix et photos, et les numéros de réception, puis couper le mode démonstration.
5. **I4, I5.** Fournir un visuel de marque pour les partages, puis générer une page par produit au build.
6. **M4.** Créer des rôles fins dans l'équipe (gérant, vendeur), avec les droits correspondants (migration).
7. **I8.** Messagerie client dans la boutique, si vous la voulez (migration).
8. Un domaine propre, pour que `robots.txt` soit lu et pour une adresse plus simple.

## 5. Ce qui reste à valider de votre côté

- [ ] Ouvrir la PR et regarder la CI (lint, typecheck, tests, build).
- [ ] Après fusion et publication (avec votre accord), ouvrir `/admin`, puis « Gestion du code ». Vérifier la version, le déploiement et les réglages présents.
- [ ] Vérifier sur un vrai téléphone : commande complète, puis suivi.
- [ ] Partager le lien du site sur WhatsApp : titre et description doivent s'afficher (sans image tant qu'aucun visuel n'est fourni).

## 6. Questions pour Oscar

1. Le nom : Import-Export, ou faut-il renommer la boutique en Herbo ? (Herbo est aujourd'hui un autre dépôt.)
2. Après combien d'heures une commande non payée doit-elle libérer son stock ?
3. Avez-vous un visuel de marque (logo ou photo, 1 200 × 630 px) pour les partages ?
4. Activez-vous la protection contre les mots de passe compromis et la double authentification ? Ce sont des réglages Supabase de votre compte.
5. Voulez-vous une vraie messagerie client dans la boutique, ou WhatsApp suffit-il ?

## 7. Étapes

| Étape | Fichiers | Tests | Commit | Tag | Poussé |
|---|---|---|---|---|---|
| Audit, deux espaces d'administration, corrections C1 (écran), I2, I3, I7, M1, proposition de migration C1, réserves du vérificateur | voir la PR | lint, typecheck, 166 tests verts (22 fichiers) ; build statique vérifié en local (polices remplacées pour ce seul essai, l'environnement ne joint pas Google Fonts) | voir la PR | aucun (le proxy de session refuse les tags) | branche : voir la PR |

**Vérification indépendante :** voir le §8.

## 8. Vérification indépendante

Sous-agent d'un autre modèle (Sonnet) : relecture du diff complet, lint, typecheck et tests relancés de son côté.

**Verdict : CORRECTIONS REQUISES**, sans point bloquant pour la sécurité. Toutes les corrections ont été faites :
1. **Chargement différé.** Un échec de téléchargement restait gardé pour toujours. Il est maintenant réessayé au prochain appel (test ajouté). Les propriétés spéciales (symboles) sont ignorées.
2. **Nom du projet Supabase.** Le fichier d'état public le contenait. Il est retiré : le lien vers Supabase est maintenant générique, et un test le vérifie.
3. **Texte de l'espace « Gestion du code ».** Il dit maintenant que l'écran est réservé au propriétaire, mais que les informations sont publiques.
4. **Rapport.** Le §8 est ajouté, la colonne « poussé » est corrigée, et l'écart entre 77 Ko et 62 Ko est expliqué.
5. **Suggestions appliquées.** Le panier et la commande sont marqués « ne pas indexer », et la constante de `layout.tsx` est placée après les imports.

Points confirmés par le vérificateur :
- la proposition de migration est identique à la fonction d'origine, aux quatre numéros près ;
- le workflow est valide, et le fichier d'état est bien publié avec le site ;
- l'espace « Gestion du code » est inaccessible à un non-propriétaire dans l'interface ;
- aucune affirmation fausse dans les textes.

