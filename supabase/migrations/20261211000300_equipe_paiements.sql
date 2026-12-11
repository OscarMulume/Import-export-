-- =============================================================================
-- Import-Export — propriétaire, équipe et paiement mobile money en ligne
-- -----------------------------------------------------------------------------
-- 1. Équipe : `ie_admins` reçoit un rôle. Le propriétaire (`owner`) est seul à
--    ajouter ou retirer des administrateurs et à régler le paiement en ligne.
--    Toute personne de l'équipe doit avoir une adresse e-mail CONFIRMÉE dans
--    Supabase Auth (lien de confirmation ou connexion Google, dont l'adresse est
--    déjà vérifiée par Google).
--    Premier propriétaire, une seule fois, dans l'éditeur SQL de Supabase :
--      insert into public.ie_admins (email, role) values ('adresse@gmail.com', 'owner');
--
-- 2. Paiement en ligne : désactivé par défaut. Le navigateur ne parle jamais à
--    l'agrégateur ni ne fixe un montant : la fonction Edge `mobile-money` (clé
--    secrète côté serveur) appelle `ie_start_gateway_payment` puis
--    `ie_record_gateway_payment`, réservées au rôle `service_role`. Une commande
--    ne passe « payée » que si l'agrégateur confirme le bon montant et la bonne
--    devise.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Équipe
-- -----------------------------------------------------------------------------

alter table public.ie_admins add column if not exists role text not null default 'admin';
alter table public.ie_admins drop constraint if exists ie_admins_role_check;
alter table public.ie_admins add constraint ie_admins_role_check check (role in ('owner', 'admin'));
alter table public.ie_admins add column if not exists added_by text;

-- Rôle de la personne connectée : 'owner', 'admin' ou null (adresse non confirmée,
-- ou absente de l'équipe).
create or replace function public.ie_admin_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select a.role
  from public.ie_admins a
  join auth.users u on lower(u.email) = a.email
  where u.id = auth.uid()
    and u.email_confirmed_at is not null
    and a.email = lower(coalesce(auth.jwt() ->> 'email', ''))
  limit 1;
$$;

create or replace function public.ie_is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.ie_admin_role() is not null;
$$;

create or replace function public.ie_is_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.ie_admin_role() = 'owner', false);
$$;

create or replace function public.ie_list_admins()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.ie_is_owner() then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'email', a.email,
      'role', a.role,
      'createdAt', a.created_at,
      'confirmed', exists (
        select 1 from auth.users u where lower(u.email) = a.email and u.email_confirmed_at is not null
      )
    ) order by a.role desc, a.created_at)
    from public.ie_admins a
  ), '[]'::jsonb);
end;
$$;

create or replace function public.ie_add_admin(p_email text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if not public.ie_is_owner() then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    raise exception 'INVALID_EMAIL' using errcode = '22023';
  end if;
  insert into public.ie_admins (email, role, added_by)
  values (v_email, 'admin', auth.jwt() ->> 'email')
  on conflict (email) do nothing;
  return public.ie_list_admins();
end;
$$;

-- Retire un administrateur. Le propriétaire ne peut pas être retiré depuis l'application.
create or replace function public.ie_remove_admin(p_email text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
begin
  if not public.ie_is_owner() then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  select role into v_role from public.ie_admins where email = lower(btrim(coalesce(p_email, '')));
  if v_role is null then
    raise exception 'NOT_FOUND' using errcode = '22023';
  end if;
  if v_role = 'owner' then
    raise exception 'CANNOT_REMOVE_OWNER' using errcode = '22023';
  end if;
  delete from public.ie_admins where email = lower(btrim(p_email)) and role = 'admin';
  return public.ie_list_admins();
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Paiement mobile money en ligne
-- -----------------------------------------------------------------------------

alter table public.ie_settings add column if not exists online_payment boolean not null default false;
alter table public.ie_settings add column if not exists payment_gateway text not null default 'none';
alter table public.ie_settings drop constraint if exists ie_settings_payment_gateway_check;
alter table public.ie_settings add constraint ie_settings_payment_gateway_check
  check (payment_gateway in ('none', 'pawapay', 'flexpay'));

-- Seul le propriétaire active le paiement en ligne ou change d'agrégateur.
-- Sans « security definer » : current_user doit rester le rôle de l'appelant.
create or replace function public.ie_guard_payment_settings()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.online_payment is distinct from old.online_payment
      or new.payment_gateway is distinct from old.payment_gateway)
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

drop trigger if exists ie_settings_payment_guard on public.ie_settings;
create trigger ie_settings_payment_guard before update on public.ie_settings
  for each row execute function public.ie_guard_payment_settings();

create table if not exists public.ie_payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.ie_orders(id) on delete cascade,
  gateway text not null check (gateway in ('pawapay', 'flexpay')),
  operator text not null check (operator in ('mpesa', 'airtel', 'orange', 'afrimoney')),
  payer_phone text not null,
  amount numeric(14,2) not null check (amount > 0),
  currency text not null check (currency in ('USD', 'CDF')),
  status text not null default 'initiated' check (status in (
    'initiated', 'accepted', 'processing', 'in_reconciliation', 'completed', 'failed', 'rejected', 'review'
  )),
  provider_reference text,
  provider_transaction_id text,
  failure text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists ie_payments_order_idx on public.ie_payments (order_id, created_at desc);
create index if not exists ie_payments_provider_ref_idx on public.ie_payments (provider_reference);

drop trigger if exists ie_payments_touch on public.ie_payments;
create trigger ie_payments_touch before update on public.ie_payments
  for each row execute function public.ie_touch_updated_at();

create or replace function public.ie_payment_json(p_payment_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'paymentId', p.id,
    'reference', o.reference,
    'gateway', p.gateway,
    'operator', p.operator,
    'payerPhone', p.payer_phone,
    'amount', case when p.currency = 'CDF' then to_char(p.amount, 'FM999999999999990')
                   else to_char(p.amount, 'FM999999999990.00') end,
    'currency', p.currency,
    'status', p.status,
    'providerReference', p.provider_reference,
    'orderStatus', o.status
  )
  from public.ie_payments p
  join public.ie_orders o on o.id = p.order_id
  where p.id = p_payment_id;
$$;

-- Lancer un paiement : le client doit connaître la référence ET le téléphone de
-- la commande. Le montant vient de la commande, jamais du navigateur.
create or replace function public.ie_start_gateway_payment(
  p_reference text,
  p_phone text,
  p_operator text,
  p_currency text,
  p_payer_phone text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_settings public.ie_settings;
  v_order public.ie_orders;
  v_payment_id uuid;
  v_attempts integer;
  v_payer text := regexp_replace(coalesce(p_payer_phone, ''), '\D', '', 'g');
begin
  select * into v_settings from public.ie_settings where id = 1;
  if not coalesce(v_settings.online_payment, false) or coalesce(v_settings.payment_gateway, 'none') = 'none' then
    raise exception 'ONLINE_PAYMENT_DISABLED' using errcode = '22023';
  end if;
  if p_operator not in ('mpesa', 'airtel', 'orange', 'afrimoney') then
    raise exception 'OPERATOR_UNSUPPORTED' using errcode = '22023';
  end if;
  if v_settings.payment_gateway = 'pawapay' and p_operator = 'afrimoney' then
    raise exception 'OPERATOR_UNSUPPORTED' using errcode = '22023';
  end if;
  if p_currency not in ('USD', 'CDF') then
    raise exception 'INVALID_CURRENCY' using errcode = '22023';
  end if;
  if char_length(v_payer) not between 9 and 12 then
    raise exception 'INVALID_PHONE' using errcode = '22023';
  end if;

  select * into v_order from public.ie_orders o
  where o.reference = upper(btrim(coalesce(p_reference, '')))
    and public.ie_phone_key(o.customer_phone) = public.ie_phone_key(p_phone)
  for update;
  if v_order.id is null then
    raise exception 'NOT_FOUND' using errcode = '22023';
  end if;
  if v_order.demo then
    raise exception 'DEMO_ORDER' using errcode = '22023';
  end if;
  if v_order.status <> 'pending_payment' then
    raise exception 'ORDER_NOT_PAYABLE' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.ie_payments p
    where p.order_id = v_order.id
      and p.status in ('initiated', 'accepted', 'processing', 'in_reconciliation', 'review')
      and p.created_at > now() - interval '15 minutes'
  ) then
    raise exception 'PAYMENT_IN_PROGRESS' using errcode = '22023';
  end if;
  select count(*) into v_attempts from public.ie_payments p where p.order_id = v_order.id;
  if v_attempts >= 5 then
    raise exception 'TOO_MANY_ATTEMPTS' using errcode = '22023';
  end if;

  insert into public.ie_payments (order_id, gateway, operator, payer_phone, amount, currency)
  values (
    v_order.id,
    v_settings.payment_gateway,
    p_operator,
    v_payer,
    case when p_currency = 'USD' then v_order.total_usd else v_order.total_cdf end,
    p_currency
  )
  returning id into v_payment_id;

  return public.ie_payment_json(v_payment_id);
end;
$$;

-- Enregistrer ce que l'agrégateur a répondu (après une vérification par le serveur).
-- « completed » ne rend la commande « payée » que si montant et devise concordent ;
-- sinon le paiement passe « review » : la boutique vérifie à la main.
create or replace function public.ie_record_gateway_payment(
  p_payment_id uuid,
  p_status text,
  p_amount text default null,
  p_currency text default null,
  p_provider_transaction_id text default null,
  p_provider_reference text default null,
  p_failure text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment public.ie_payments;
  v_status text := p_status;
  v_amount numeric;
begin
  if p_status not in ('accepted', 'processing', 'in_reconciliation', 'completed', 'failed', 'rejected') then
    raise exception 'INVALID_STATUS' using errcode = '22023';
  end if;

  select * into v_payment from public.ie_payments where id = p_payment_id for update;
  if v_payment.id is null then
    raise exception 'NOT_FOUND' using errcode = '22023';
  end if;
  -- Un statut final ne change plus.
  if v_payment.status in ('completed', 'failed', 'rejected', 'review') then
    return public.ie_payment_json(v_payment.id);
  end if;

  if v_status = 'completed' then
    begin
      v_amount := nullif(btrim(coalesce(p_amount, '')), '')::numeric;
    exception when others then
      v_amount := null;
    end;
    if v_amount is null
       or upper(coalesce(p_currency, '')) <> v_payment.currency
       or round(v_amount, 2) <> round(v_payment.amount, 2) then
      v_status := 'review';
    end if;
  end if;

  update public.ie_payments set
    status = v_status,
    provider_transaction_id = coalesce(nullif(btrim(coalesce(p_provider_transaction_id, '')), ''), provider_transaction_id),
    provider_reference = coalesce(nullif(btrim(coalesce(p_provider_reference, '')), ''), provider_reference),
    failure = case
      when v_status = 'review' then 'AMOUNT_MISMATCH'
      else left(nullif(btrim(coalesce(p_failure, '')), ''), 200)
    end
  where id = v_payment.id;

  if v_status = 'completed' then
    update public.ie_orders
    set status = 'paid',
        admin_note = left(concat_ws(' · ', nullif(admin_note, ''),
          'Payé en ligne (' || v_payment.operator || ', ' || v_payment.gateway || ')'), 1000)
    where id = v_payment.order_id
      and status in ('pending_payment', 'awaiting_confirmation');
  end if;

  return public.ie_payment_json(v_payment.id);
end;
$$;

-- -----------------------------------------------------------------------------
-- Droits
-- -----------------------------------------------------------------------------

alter table public.ie_payments enable row level security;
drop policy if exists ie_payments_admin on public.ie_payments;
create policy ie_payments_admin on public.ie_payments for select to authenticated using (public.ie_is_admin());

revoke all on public.ie_payments from anon, authenticated;
grant select on public.ie_payments to authenticated;

revoke execute on function public.ie_admin_role(), public.ie_is_owner(), public.ie_list_admins(),
  public.ie_add_admin(text), public.ie_remove_admin(text), public.ie_guard_payment_settings(),
  public.ie_payment_json(uuid),
  public.ie_start_gateway_payment(text, text, text, text, text),
  public.ie_record_gateway_payment(uuid, text, text, text, text, text, text)
  from public, anon, authenticated;

-- ie_is_admin reste exécutable par anon : la politique de lecture du catalogue l'appelle.
grant execute on function public.ie_is_admin() to anon, authenticated;
grant execute on function public.ie_admin_role(), public.ie_is_owner(), public.ie_list_admins(),
  public.ie_add_admin(text), public.ie_remove_admin(text) to authenticated;
grant execute on function public.ie_start_gateway_payment(text, text, text, text, text),
  public.ie_record_gateway_payment(uuid, text, text, text, text, text, text),
  public.ie_payment_json(uuid) to service_role;
