-- PROPOSITION · NON APPLIQUÉE · à valider par Oscar avant toute application (règle : aucune migration sans accord).
-- Rangée hors de supabase/migrations pour qu'aucun outil ne l'applique par erreur.
-- Pour l'appliquer après accord : la copier dans supabase/migrations/ puis « supabase db push », ou la coller
-- dans l'éditeur SQL du projet pos-pro-msec.
--
-- Problème (audit du 14/12, défaut C1) : tout administrateur peut changer les numéros M-Pesa, Airtel Money,
-- Orange Money et Afrimoney qui reçoivent l'argent des clients. Un administrateur malveillant pourrait y mettre
-- son propre numéro. L'écran le bloque déjà pour un non-propriétaire, mais seule la base protège vraiment.
--
-- Correction : la garde existante (ie_guard_payment_settings) refuse aussi, pour tout autre que le propriétaire,
-- un changement des quatre numéros de réception. Rien d'autre ne change.

create or replace function public.ie_guard_payment_settings()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.online_payment is distinct from old.online_payment
      or new.payment_gateway is distinct from old.payment_gateway
      or new.mpesa_number is distinct from old.mpesa_number
      or new.airtel_number is distinct from old.airtel_number
      or new.orange_number is distinct from old.orange_number
      or new.afrimoney_number is distinct from old.afrimoney_number)
     and current_user in ('anon', 'authenticated')
     and not public.ie_is_owner() then
    raise exception 'OWNER_ONLY' using errcode = '42501';
  end if;
  if new.online_payment and new.payment_gateway = 'none' then
    raise exception 'GATEWAY_REQUIRED' using errcode = '22023';
  end if;
  return new;
end;
$$;

-- Vérification après application (doit renvoyer une ligne contenant « mpesa_number ») :
-- select pg_get_functiondef('public.ie_guard_payment_settings'::regproc) like '%mpesa_number%';
