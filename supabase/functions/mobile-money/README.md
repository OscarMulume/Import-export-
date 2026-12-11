# Fonction `mobile-money` — paiement mobile money en ligne (RDC)

Coupé par défaut. Rien n'est débité tant que le propriétaire n'a pas, dans `/admin > Réglages` :
1. choisi un prestataire (pawaPay ou FlexPay) ;
2. activé « Paiement mobile money en ligne ».

Seul le compte **propriétaire** peut changer ces deux réglages (règle vérifiée dans la base).

## Prestataires (vérifié le 11/12/2026)

| Prestataire | Opérateurs RDC | Devises | État de l'intégration |
|---|---|---|---|
| pawaPay (API v2) | M-Pesa (Vodacom), Airtel Money, Orange Money | CDF, USD | Champs conformes à la documentation publique ; testable en bac à sable |
| FlexPay (agrégateur congolais) | M-Pesa, Airtel Money, Orange Money, Afrimoney | CDF, USD | **TODO** : adresses et champs exacts à confirmer avec la documentation remise à l'ouverture du compte marchand |
| Wave | — | — | Non intégré : agrément de la Banque centrale annoncé le 17/11/2026, service pas encore ouvert au public, aucune API marchande publiée pour la RDC |

MTN MoMo et Moov Money n'existent pas en RDC.

## Règles de sécurité

- Le montant vient de la commande enregistrée en base, jamais du navigateur.
- Un rappel (callback) du prestataire n'est jamais cru tel quel : la fonction redemande le statut à l'API.
- Une commande passe « payée » seulement si le prestataire confirme le paiement **et** que le montant et la
  devise sont exactement ceux de la commande ; sinon le paiement est mis « à vérifier ».
- Les commandes de démonstration sont refusées. 5 tentatives au plus par commande, une à la fois.

## Déploiement (quand Oscar le décidera, pas avant)

Prérequis : compte marchand ouvert par Oscar chez le prestataire choisi, migrations
`20261211000200_achats.sql` et `20261211000300_equipe_paiements.sql` appliquées.

```bash
supabase functions deploy mobile-money --no-verify-jwt
# pawaPay
supabase secrets set PAWAPAY_API_TOKEN=<jeton>            # jamais dans le dépôt
supabase secrets set PAWAPAY_BASE_URL=https://api.sandbox.pawapay.io   # bac à sable ; production : https://api.pawapay.io
# ou FlexPay
supabase secrets set FLEXPAY_TOKEN=<jeton> FLEXPAY_MERCHANT=<code marchand>
supabase secrets set FLEXPAY_PAYMENT_URL=<adresse fournie par FlexPay> FLEXPAY_CHECK_URL=<adresse fournie par FlexPay>
```

`SUPABASE_URL` et `SUPABASE_SERVICE_ROLE_KEY` sont fournis automatiquement aux fonctions Edge.

Adresse de rappel à déclarer chez le prestataire :

- pawaPay : `<SUPABASE_URL>/functions/v1/mobile-money?callback=pawapay`
- FlexPay : `<SUPABASE_URL>/functions/v1/mobile-money?callback=flexpay`

## Non testé localement

Deno n'est pas installé dans l'environnement de développement : la fonction elle-même n'a pas été
exécutée. La logique qu'elle utilise (`supabase/functions/_shared/mobile-money.ts`) et les fonctions SQL
sont couvertes par Vitest (`src/lib/payments/*.test.ts`, `src/lib/store/boutique-sql.test.ts`).
