# Fonction `customer-code` : codes de connexion des clients

Elle envoie le code à 6 chiffres qui sert à se connecter à « Mon compte », par SMS ou par e-mail,
et le code qui confirme l'adresse e-mail d'un client.

**Rien n'est envoyé tant qu'Oscar n'a pas mis les secrets.** Sans `SMS_PROVIDER` ni `EMAIL_PROVIDER`,
la fonction répond « LOGIN_UNAVAILABLE » et le site dit que la connexion par code n'est pas encore ouverte.
Commander sans compte reste toujours possible.

## Ce qu'il faut, dans l'ordre

1. Appliquer les migrations `20261225000100_comptes_clients.sql` puis `20261225000300_email_clients.sql`.
2. Déployer la fonction : `supabase functions deploy customer-code`.
3. Choisir les envois et mettre les secrets (Supabase, Edge Functions, Secrets), voir plus bas.
4. Faire un essai avec `simule` d'abord : le code s'écrit dans les journaux de la fonction, rien ne part.

## E-mail (recommandé pour commencer : gratuit)

| Fournisseur | Offre gratuite (relevée le 25/12/2026) | Secrets |
| --- | --- | --- |
| Brevo | 300 e-mails par jour, sans carte bancaire. https://www.brevo.com/features/email-api/ | `EMAIL_PROVIDER=brevo`, `BREVO_API_KEY`, `EMAIL_FROM` |
| Resend | 3 000 e-mails par mois, 100 par jour. https://resend.com/pricing | `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, `EMAIL_FROM` |

- `EMAIL_FROM` est l'adresse d'expédition. Elle doit être confirmée chez le fournisseur.
  Resend demande un nom de domaine à soi pour écrire à des clients ; Brevo accepte aussi une adresse
  expéditeur confirmée, mais un domaine à soi évite que les e-mails tombent dans les indésirables.
- `EMAIL_FROM_NAME` est facultatif (par défaut « Import-Export »).
- Texte exact des e-mails : fonction `codeEmail` dans `../_shared/messaging.ts`. Il ne contient aucun lien.

## SMS (payant, à chaque message)

| Fournisseur | Prix vers la RDC (relevé le 25/12/2026) | Secrets |
| --- | --- | --- |
| Plivo | dès 0,0842 $ (Vodacom), jusqu'à 0,4411 $ selon le réseau. https://www.plivo.com/sms/pricing/cd/ | `SMS_PROVIDER=plivo`, `PLIVO_AUTH_ID`, `PLIVO_AUTH_TOKEN`, `SMS_FROM` |
| Twilio | 0,2994 $ par SMS, nom d'expéditeur gratuit. https://www.twilio.com/en-us/sms/pricing/cd | `SMS_PROVIDER=twilio`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `SMS_FROM` |

- `SMS_FROM` est le nom d'expéditeur (par exemple un nom court de la boutique) ou un numéro fourni
  par le fournisseur. Les règles d'enregistrement du nom d'expéditeur en RDC sont à vérifier avec le
  fournisseur au moment d'ouvrir le compte.
- Seuls les numéros congolais (+243, 8 ou 9 après l'indicatif) reçoivent un SMS.

## Sécurité

- Le code n'existe que dans la base, haché. Le navigateur ne le voit jamais.
- 3 codes par heure et par numéro au plus, 5 essais par code, 10 minutes de validité.
- Un code par e-mail ne part que vers l'adresse **déjà confirmée** sur ce numéro.
- Les journaux montrent la fin du numéro ou le début de l'adresse, jamais le numéro entier ni une clé.
- Un fournisseur à qui il manque un secret reste éteint, et le secret manquant est nommé dans les journaux.
