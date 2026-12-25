-- =============================================================================
-- Import-Export : précommande avec acompte, sur les arrivages en cours.
-- -----------------------------------------------------------------------------
-- * ÉTEINT PAR DÉFAUT : rien ne change sur le site tant que le propriétaire n'a pas
--   activé la précommande (ie_save_preorder_settings).
-- * Un produit épuisé peut être précommandé seulement s'il fait partie d'un achat
--   fournisseur en cours (commandé, payé, expédié ou en douane). La quantité possible
--   est celle de l'arrivage moins ce qui est déjà précommandé. La date affichée est la
--   date d'arrivée prévue saisie sur l'achat ; sans date, le site dit « à confirmer ».
-- * Le client paie un acompte (pourcentage choisi par le propriétaire) par mobile money,
--   comme aujourd'hui : il envoie l'argent au numéro de la boutique puis le déclare.
--   Aucun paiement en ligne n'est ajouté.
-- * Quand l'arrivage est reçu, l'équipe transforme la précommande en commande normale :
--   le stock est alors pris comme pour toute commande, et l'acompte est noté sur la commande.
-- * Les précommandes ont leur propre table : les règles des commandes (stock, libération
--   des commandes non payées, annulation) ne changent pas.
-- Rejouable sans erreur. À appliquer APRÈS 20261225000500_codes_promo.sql.
-- =============================================================================

create table if not exists public.ie_preorder_settings (
  id smallint primary key default 1 check (id = 1),
  enabled boolean not null default false,
  deposit_percent integer not null default 30 check (deposit_percent between 10 and 100),
  updated_at timestamptz not null default now()
);
insert into public.ie_preorder_settings (id) values (1) on conflict (id) do nothing;

create table if not exists public.ie_preorders (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  created_at timestamptz not null default now(),
  customer_name text not null,
  customer_phone text not null,
  commune text not null,
  address text not null,
  product_id uuid not null references public.ie_products(id) on delete restrict,
  product_name text not null,
  quantity integer not null check (quantity between 1 and 20),
  unit_usd numeric(12,2) not null,
  unit_cdf bigint not null,
  total_usd numeric(12,2) not null,
  total_cdf bigint not null,
  deposit_percent integer not null,
  deposit_usd numeric(12,2) not null,
  deposit_cdf bigint not null,
  payment_method text not null check (payment_method in ('mpesa', 'airtel', 'orange', 'afrimoney')),
  expected_on date,
  status text not null default 'awaiting_deposit' check (status in (
    'awaiting_deposit', 'deposit_declared', 'confirmed', 'converted', 'cancelled'
  )),
  order_reference text,
  admin_note text
);
create index if not exists ie_preorders_product_idx on public.ie_preorders (product_id, status);
create index if not exists ie_preorders_created_idx on public.ie_preorders (created_at desc);

-- Arrivages en cours par produit (sans variantes), moins les précommandes encore ouvertes.
create or replace function public.ie_preorder_capacity()
returns table (product_id uuid, available integer, expected_on date)
language sql
stable
security definer
set search_path = ''
as $$
  with incoming as (
    select i.product_id, sum(i.quantity)::integer as qty, min(p.expected_on) as expected_on
    from public.ie_purchase_items i
    join public.ie_purchases p on p.id = i.purchase_id
    where p.status in ('ordered', 'paid', 'shipped', 'customs') and i.product_id is not null
    group by i.product_id
  ),
  taken as (
    select r.product_id, sum(r.quantity)::integer as qty
    from public.ie_preorders r
    where r.status in ('awaiting_deposit', 'deposit_declared', 'confirmed')
    group by r.product_id
  )
  select pr.id, greatest(0, inc.qty - coalesce(t.qty, 0)), inc.expected_on
  from incoming inc
  join public.ie_products pr on pr.id = inc.product_id
  left join taken t on t.product_id = inc.product_id
  where pr.active
    and pr.stock = 0
    and not exists (select 1 from public.ie_product_variants v where v.product_id = pr.id and v.active);
$$;

-- Ce que le site doit savoir : précommande ouverte ou non, acompte, produits concernés.
create or replace function public.ie_preorder_info()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when s.enabled then jsonb_build_object(
    'enabled', true,
    'depositPercent', s.deposit_percent,
    'products', coalesce((
      select jsonb_object_agg(c.product_id, jsonb_build_object('available', c.available, 'expectedOn', c.expected_on))
      from public.ie_preorder_capacity() c
      where c.available > 0
    ), '{}'::jsonb)
  ) else jsonb_build_object('enabled', false, 'depositPercent', s.deposit_percent, 'products', '{}'::jsonb) end
  from public.ie_preorder_settings s
  where s.id = 1;
$$;

create or replace function public.ie_preorder_json(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'reference', r.reference,
    'createdAt', r.created_at,
    'status', r.status,
    'productId', r.product_id,
    'productName', r.product_name,
    'quantity', r.quantity,
    'total', jsonb_build_object('usd', r.total_usd, 'cdf', r.total_cdf),
    'deposit', jsonb_build_object('usd', r.deposit_usd, 'cdf', r.deposit_cdf),
    'depositPercent', r.deposit_percent,
    'paymentMethod', r.payment_method,
    'expectedOn', r.expected_on,
    'orderReference', r.order_reference,
    'customer', jsonb_build_object('name', r.customer_name, 'phone', r.customer_phone, 'commune', r.commune, 'address', r.address)
  )
  from public.ie_preorders r
  where r.id = p_id;
$$;

-- Précommande d'un client.
create or replace function public.ie_place_preorder(
  p_customer jsonb,
  p_product_id uuid,
  p_quantity integer,
  p_payment_method text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_settings public.ie_preorder_settings;
  v_name text := btrim(coalesce(p_customer ->> 'name', ''));
  v_phone text := btrim(coalesce(p_customer ->> 'phone', ''));
  v_commune text := btrim(coalesce(p_customer ->> 'commune', ''));
  v_address text := btrim(coalesce(p_customer ->> 'address', ''));
  v_product public.ie_products;
  v_capacity record;
  v_recent integer;
  v_reference text;
  v_attempt integer := 0;
  v_id uuid;
  v_total_usd numeric(12,2);
  v_total_cdf bigint;
begin
  select * into v_settings from public.ie_preorder_settings where id = 1;
  if not coalesce(v_settings.enabled, false) then
    raise exception 'PREORDER_CLOSED' using errcode = '22023';
  end if;
  if char_length(v_name) < 2 or char_length(v_name) > 120 then
    raise exception 'INVALID_NAME' using errcode = '22023';
  end if;
  if char_length(public.ie_phone_key(v_phone)) < 8 then
    raise exception 'INVALID_PHONE' using errcode = '22023';
  end if;
  if char_length(v_address) < 5 or char_length(v_address) > 300 then
    raise exception 'INVALID_ADDRESS' using errcode = '22023';
  end if;
  if not exists (select 1 from public.ie_delivery_zones z where z.active and v_commune = any (z.communes)) then
    raise exception 'UNKNOWN_COMMUNE' using errcode = '22023';
  end if;
  if p_payment_method not in ('mpesa', 'airtel', 'orange', 'afrimoney') then
    raise exception 'INVALID_PAYMENT_METHOD' using errcode = '22023';
  end if;
  if p_quantity is null or p_quantity < 1 or p_quantity > 20 then
    raise exception 'INVALID_QUANTITY' using errcode = '22023';
  end if;

  select count(*) into v_recent from public.ie_preorders r
  where public.ie_phone_key(r.customer_phone) = public.ie_phone_key(v_phone) and r.created_at > now() - interval '1 hour';
  if v_recent >= 5 then
    raise exception 'TOO_MANY_ORDERS' using errcode = '22023';
  end if;

  -- Verrou sur le produit : deux précommandes simultanées ne dépassent pas l'arrivage.
  select * into v_product from public.ie_products p where p.id = p_product_id for update;
  if v_product.id is null or not v_product.active then
    raise exception 'PRODUCT_UNAVAILABLE' using errcode = '22023';
  end if;
  select * into v_capacity from public.ie_preorder_capacity() c where c.product_id = p_product_id;
  if v_capacity.product_id is null then
    raise exception 'PREORDER_UNAVAILABLE' using errcode = '22023';
  end if;
  if v_capacity.available < p_quantity then
    raise exception 'PREORDER_LIMIT:%', v_capacity.available using errcode = '22023';
  end if;

  loop
    v_attempt := v_attempt + 1;
    v_reference := 'PR-' || to_char(now() at time zone 'Africa/Kinshasa', 'YYYYMMDD') || '-' ||
      upper(substr(replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 4));
    exit when not exists (select 1 from public.ie_preorders where reference = v_reference);
    if v_attempt > 10 then
      raise exception 'REFERENCE_COLLISION';
    end if;
  end loop;

  v_total_usd := round(v_product.price_usd * p_quantity, 2);
  v_total_cdf := v_product.price_cdf * p_quantity;
  insert into public.ie_preorders (
    reference, customer_name, customer_phone, commune, address, product_id, product_name, quantity,
    unit_usd, unit_cdf, total_usd, total_cdf, deposit_percent, deposit_usd, deposit_cdf, payment_method, expected_on
  ) values (
    v_reference, v_name, v_phone, v_commune, v_address, v_product.id, v_product.name, p_quantity,
    v_product.price_usd, v_product.price_cdf, v_total_usd, v_total_cdf, v_settings.deposit_percent,
    round(v_total_usd * v_settings.deposit_percent / 100.0, 2), round(v_total_cdf * v_settings.deposit_percent / 100.0),
    p_payment_method, v_capacity.expected_on
  ) returning id into v_id;
  return public.ie_preorder_json(v_id);
end;
$$;

-- Suivi par le client (référence et numéro), et déclaration de l'acompte envoyé.
create or replace function public.ie_track_preorder(p_reference text, p_phone text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select public.ie_preorder_json(r.id)
  from public.ie_preorders r
  where r.reference = upper(btrim(coalesce(p_reference, '')))
    and char_length(public.ie_phone_key(p_phone)) >= 8
    and public.ie_phone_key(r.customer_phone) = public.ie_phone_key(p_phone);
$$;

create or replace function public.ie_declare_deposit(p_reference text, p_phone text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  update public.ie_preorders r set status = 'deposit_declared'
  where r.reference = upper(btrim(coalesce(p_reference, '')))
    and char_length(public.ie_phone_key(p_phone)) >= 8
    and public.ie_phone_key(r.customer_phone) = public.ie_phone_key(p_phone)
    and r.status = 'awaiting_deposit'
  returning r.id into v_id;
  if v_id is null then
    raise exception 'ORDER_NOT_UPDATABLE' using errcode = '22023';
  end if;
  return public.ie_preorder_json(v_id);
end;
$$;

-- Équipe : liste, acompte reçu, annulation.
create or replace function public.ie_admin_preorders()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.ie_is_admin() then
    raise exception 'NOT_ADMIN' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(public.ie_preorder_json(r.id) || jsonb_build_object('adminNote', r.admin_note) order by r.created_at desc)
    from (select * from public.ie_preorders order by created_at desc limit 300) r
  ), '[]'::jsonb);
end;
$$;

create or replace function public.ie_set_preorder_status(p_reference text, p_status text, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.ie_preorders;
begin
  if not public.ie_is_admin() then
    raise exception 'NOT_ADMIN' using errcode = '42501';
  end if;
  if p_status not in ('confirmed', 'cancelled') then
    raise exception 'INVALID_STATUS' using errcode = '22023';
  end if;
  select * into v_row from public.ie_preorders where reference = upper(btrim(coalesce(p_reference, ''))) for update;
  if v_row.id is null then
    raise exception 'PREORDER_NOT_FOUND' using errcode = '22023';
  end if;
  if v_row.status in ('converted', 'cancelled') then
    raise exception 'PREORDER_LOCKED' using errcode = '22023';
  end if;
  update public.ie_preorders
  set status = p_status, admin_note = coalesce(nullif(btrim(coalesce(p_note, '')), ''), admin_note)
  where id = v_row.id;
  return public.ie_preorder_json(v_row.id);
end;
$$;

-- L'arrivage est là : la précommande devient une commande normale (le stock est pris à ce moment).
-- Passe par ie_place_order : mêmes contrôles de stock, même référence IE-…, même suivi.
create or replace function public.ie_convert_preorder(p_reference text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.ie_preorders;
  v_order jsonb;
  v_note text;
begin
  if not public.ie_is_admin() then
    raise exception 'NOT_ADMIN' using errcode = '42501';
  end if;
  select * into v_row from public.ie_preorders where reference = upper(btrim(coalesce(p_reference, ''))) for update;
  if v_row.id is null then
    raise exception 'PREORDER_NOT_FOUND' using errcode = '22023';
  end if;
  if v_row.status <> 'confirmed' then
    raise exception 'PREORDER_NOT_CONFIRMED' using errcode = '22023';
  end if;

  v_order := public.ie_place_order(
    jsonb_build_object('name', v_row.customer_name, 'phone', v_row.customer_phone,
                       'commune', v_row.commune, 'address', v_row.address),
    jsonb_build_array(jsonb_build_object('productId', v_row.product_id, 'quantity', v_row.quantity)),
    v_row.payment_method
  );
  v_note := 'Précommande ' || v_row.reference || ' : acompte de ' || v_row.deposit_usd || ' USD ('
    || v_row.deposit_cdf || ' FC) reçu. Reste à payer : '
    || ((v_order -> 'totals' ->> 'usd')::numeric - v_row.deposit_usd) || ' USD ('
    || ((v_order -> 'totals' ->> 'cdf')::bigint - v_row.deposit_cdf) || ' FC), livraison comprise.';
  -- Acompte reçu : la commande passe en préparation (elle ne sera pas libérée faute de paiement).
  update public.ie_orders set admin_note = v_note, status = 'preparing' where reference = v_order ->> 'reference';
  v_order := public.ie_order_json((select o.id from public.ie_orders o where o.reference = v_order ->> 'reference'));
  update public.ie_preorders set status = 'converted', order_reference = v_order ->> 'reference' where id = v_row.id;
  return v_order;
end;
$$;

-- Propriétaire : ouvrir ou fermer la précommande, choisir l'acompte.
create or replace function public.ie_save_preorder_settings(p_enabled boolean, p_deposit_percent integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.ie_is_owner() then
    raise exception 'NOT_OWNER' using errcode = '42501';
  end if;
  if p_deposit_percent is null or p_deposit_percent not between 10 and 100 then
    raise exception 'INVALID_DEPOSIT' using errcode = '22023';
  end if;
  update public.ie_preorder_settings
  set enabled = coalesce(p_enabled, false), deposit_percent = p_deposit_percent, updated_at = now()
  where id = 1;
  return public.ie_preorder_info();
end;
$$;

-- Traçabilité.
do $$
begin
  if to_regprocedure('public.ie_audit_row()') is not null then
    drop trigger if exists ie_audit on public.ie_preorder_settings;
    create trigger ie_audit after update on public.ie_preorder_settings
      for each row execute function public.ie_audit_row('enabled,deposit_percent');
    drop trigger if exists ie_audit on public.ie_preorders;
    create trigger ie_audit after update on public.ie_preorders
      for each row execute function public.ie_audit_row('status,admin_note,order_reference');
  end if;
end;
$$;

-- Sécurité : tables fermées, tout passe par les fonctions.
alter table public.ie_preorder_settings enable row level security;
alter table public.ie_preorders enable row level security;
revoke all on public.ie_preorder_settings, public.ie_preorders from anon, authenticated;

revoke execute on function public.ie_preorder_capacity(), public.ie_preorder_json(uuid) from public, anon, authenticated;
revoke execute on function public.ie_preorder_info(), public.ie_place_preorder(jsonb, uuid, integer, text),
  public.ie_track_preorder(text, text), public.ie_declare_deposit(text, text), public.ie_admin_preorders(),
  public.ie_set_preorder_status(text, text, text), public.ie_convert_preorder(text),
  public.ie_save_preorder_settings(boolean, integer) from public;
grant execute on function public.ie_preorder_info(), public.ie_place_preorder(jsonb, uuid, integer, text),
  public.ie_track_preorder(text, text), public.ie_declare_deposit(text, text) to anon, authenticated;
grant execute on function public.ie_admin_preorders(), public.ie_set_preorder_status(text, text, text),
  public.ie_convert_preorder(text), public.ie_save_preorder_settings(boolean, integer) to authenticated;
