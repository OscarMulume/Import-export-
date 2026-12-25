# Fonction `order-notify` : suivi de commande envoyé au client

Elle envoie au client, par SMS et par e-mail (s'il en a donné un), le message de l'étape où en est sa
commande : commande reçue, paiement reçu, colis en route, livré, annulé. Le texte est le même que celui des
boutons WhatsApp et SMS de l'administration.

**Rien ne part tout seul.** Un membre de l'équipe appuie sur « Envoyer au client » dans la commande.
La fonction vérifie qu'il fait partie de l'équipe et n'envoie jamais deux fois le même message pour la même
étape (table `ie_order_notifications`).

## Pour l'ouvrir

1. Appliquer `20261225000700_notifications_commandes.sql`.
2. Brancher un fournisseur SMS ou e-mail (mêmes secrets que `customer-code`, voir son README).
3. Déployer : `supabase functions deploy order-notify`.
4. Mettre le secret `ORDER_NOTIFY_ENABLED=oui`. Sans lui, le bouton n'apparaît pas.
5. Facultatif : `SITE_URL` (adresse publique du site, pour le lien de suivi ; sans elle le lien est retiré)
   et `SHOP_NAME` (par défaut « Import-Export »).

## Coût

Chaque SMS est payé au fournisseur (prix vers la RDC relevés le 25/12/2026 dans le README de `customer-code`).
Les e-mails restent gratuits dans les limites de Brevo ou Resend.
