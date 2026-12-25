# Rapport — boutique Import-Export au niveau des leaders (mission 2, commencée le 25/12/2026)

Prompt : `PROMPT-CLAUDE-CODE-NIVEAU-PRO-2026-12-24.md`, mission 2, reprise dans l'app Claude sur demande d'Oscar
(« on peut continuer », 25/12). Base : branche `amelioration/design-pro-2026-12-24` (PR #6, non fusionnée).
Ordre choisi : ce qui a le plus d'effet sur la vente d'abord (recherche, variantes, comptes clients).

## Étapes

| Étape | Fichiers | Tests | Tag | Poussé |
|---|---|---|---|---|
| 1. Recherche, filtres et tri du catalogue | `lib/catalogue-filter.ts`, `components/catalogue-browser.tsx`, `product-grid.tsx`, pages Catalogue et rayon | 264 verts (12 nouveaux), lint et typecheck verts | `recherche-catalogue-2026-12-25` (local) | branche oui |
| 2. Vérifications à chaque demande de fusion (point 13) | `.github/workflows/ci.yml` | lint, typecheck, tests et build statique sur GitHub : verts sur la PR #6 | — | branche oui |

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
