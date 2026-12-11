-- =============================================================================
-- Import-Export — schéma de la boutique (Supabase / PostgreSQL)
-- -----------------------------------------------------------------------------
-- Toutes les tables sont préfixées `ie_` : elles cohabitent sans conflit avec les
-- autres applications M-SEC hébergées dans le même projet Supabase.
--
-- Principes (repris de Herbo) :
--   * le navigateur ne fixe JAMAIS un prix ni un total : `ie_place_order` relit les
--     prix en base et calcule les totaux côté serveur ;
--   * le stock est verrouillé (`for update`) puis décrémenté dans la même transaction
--     que la commande : pas de survente, même avec deux clients en même temps ;
--   * une commande annulée remet son stock en rayon (une seule fois) ;
--   * aucune commande n'est lisible publiquement : le suivi exige la référence ET le
--     téléphone du client ;
--   * l'administration est réservée aux e-mails listés dans `ie_admins`, connectés
--     via Supabase Auth avec une adresse confirmée.
--
-- Devises : USD et CDF uniquement (ISO 4217). Montants USD en numeric(12,2),
-- montants CDF en entiers (le franc congolais n'a pas de centimes en usage).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------

create table if not exists public.ie_settings (
  id smallint primary key default 1 check (id = 1),
  shop_name text not null default 'Import-Export',
  demo_mode boolean not null default true,
  cash_on_delivery boolean not null default true,
  contact_phone text not null default '',
  whatsapp_number text not null default '',
  mpesa_number text not null default '',
  airtel_number text not null default '',
  orange_number text not null default '',
  afrimoney_number text not null default '',
  exchange_rate_cdf numeric(12,2) not null default 0 check (exchange_rate_cdf >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.ie_admins (
  email text primary key check (email = lower(email) and position('@' in email) > 1),
  created_at timestamptz not null default now()
);

create table if not exists public.ie_products (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null check (char_length(name) between 2 and 120),
  category text not null check (category in ('vetements', 'accessoires', 'electronique', 'autres')),
  description text not null default '' check (char_length(description) <= 2000),
  price_usd numeric(12,2) not null check (price_usd >= 0),
  price_cdf bigint not null check (price_cdf >= 0),
  stock integer not null default 0 check (stock >= 0),
  active boolean not null default true,
  image_url text check (image_url is null or image_url ~ '^(https://|data:image/(jpeg|png|webp);base64,)'),
  tone_from text not null default '#334155' check (tone_from ~ '^#[0-9a-fA-F]{6}$'),
  tone_to text not null default '#0ea5e9' check (tone_to ~ '^#[0-9a-fA-F]{6}$'),
  demo boolean not null default false,
  sort integer not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ie_delivery_zones (
  id text primary key check (id ~ '^[a-z0-9-]+$'),
  name text not null,
  communes text[] not null default '{}',
  fee_usd numeric(12,2) not null check (fee_usd >= 0),
  fee_cdf bigint not null check (fee_cdf >= 0),
  eta text not null default '',
  active boolean not null default true,
  demo boolean not null default false,
  sort integer not null default 100
);

create table if not exists public.ie_orders (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  customer_name text not null,
  customer_phone text not null,
  customer_email text,
  commune text not null,
  address text not null,
  notes text,
  zone_id text references public.ie_delivery_zones(id),
  zone_name text not null,
  payment_method text not null check (payment_method in ('mpesa', 'airtel', 'orange', 'afrimoney', 'card', 'cash')),
  status text not null default 'pending_payment' check (status in (
    'pending_payment', 'awaiting_confirmation', 'paid', 'preparing', 'shipped', 'delivered', 'cancelled'
  )),
  subtotal_usd numeric(12,2) not null,
  subtotal_cdf bigint not null,
  delivery_usd numeric(12,2) not null,
  delivery_cdf bigint not null,
  total_usd numeric(12,2) not null,
  total_cdf bigint not null,
  demo boolean not null default false,
  admin_note text
);

create index if not exists ie_orders_created_idx on public.ie_orders (created_at desc);
create index if not exists ie_orders_phone_idx on public.ie_orders (customer_phone, created_at desc);

create table if not exists public.ie_order_items (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.ie_orders(id) on delete cascade,
  product_id uuid references public.ie_products(id) on delete set null,
  name text not null,
  quantity integer not null check (quantity between 1 and 99),
  unit_usd numeric(12,2) not null,
  unit_cdf bigint not null,
  line_usd numeric(12,2) not null,
  line_cdf bigint not null
);

create index if not exists ie_order_items_order_idx on public.ie_order_items (order_id);

create table if not exists public.ie_stock_movements (
  id bigint generated always as identity primary key,
  product_id uuid not null references public.ie_products(id) on delete cascade,
  delta integer not null,
  reason text not null check (reason in ('order', 'cancel', 'restock', 'correction')),
  order_id uuid references public.ie_orders(id) on delete set null,
  note text,
  created_at timestamptz not null default now(),
  created_by text
);

create index if not exists ie_stock_movements_product_idx on public.ie_stock_movements (product_id, created_at desc);

-- -----------------------------------------------------------------------------
-- Fonctions utilitaires
-- -----------------------------------------------------------------------------

-- Administrateur = e-mail du jeton présent dans ie_admins (adresse confirmée par
-- Supabase Auth avant toute connexion par mot de passe).
create or replace function public.ie_is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.ie_admins a
    where a.email = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

create or replace function public.ie_touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists ie_products_touch on public.ie_products;
create trigger ie_products_touch before update on public.ie_products
  for each row execute function public.ie_touch_updated_at();

drop trigger if exists ie_orders_touch on public.ie_orders;
create trigger ie_orders_touch before update on public.ie_orders
  for each row execute function public.ie_touch_updated_at();

drop trigger if exists ie_settings_touch on public.ie_settings;
create trigger ie_settings_touch before update on public.ie_settings
  for each row execute function public.ie_touch_updated_at();

-- Chiffres du téléphone, pour comparer « +243 81 000 0000 » et « 0810000000 ».
create or replace function public.ie_phone_key(p_phone text)
returns text
language sql
immutable
set search_path = ''
as $$
  select right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 9);
$$;

-- Commande lisible par le client : jamais l'identifiant interne ni la note admin.
create or replace function public.ie_order_json(p_order_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'reference', o.reference,
    'createdAt', o.created_at,
    'status', o.status,
    'paymentMethod', o.payment_method,
    'customer', jsonb_build_object(
      'name', o.customer_name,
      'phone', o.customer_phone,
      'email', o.customer_email,
      'commune', o.commune,
      'address', o.address,
      'notes', o.notes
    ),
    'zone', jsonb_build_object('id', o.zone_id, 'name', o.zone_name),
    'subtotal', jsonb_build_object('usd', o.subtotal_usd, 'cdf', o.subtotal_cdf),
    'delivery', jsonb_build_object('usd', o.delivery_usd, 'cdf', o.delivery_cdf),
    'totals', jsonb_build_object('usd', o.total_usd, 'cdf', o.total_cdf),
    'demo', o.demo,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'productId', i.product_id,
        'name', i.name,
        'quantity', i.quantity,
        'unit', jsonb_build_object('usd', i.unit_usd, 'cdf', i.unit_cdf),
        'lineTotal', jsonb_build_object('usd', i.line_usd, 'cdf', i.line_cdf)
      ) order by i.id)
      from public.ie_order_items i where i.order_id = o.id
    ), '[]'::jsonb)
  )
  from public.ie_orders o
  where o.id = p_order_id;
$$;

-- -----------------------------------------------------------------------------
-- Passer une commande (public : anon et authenticated)
-- -----------------------------------------------------------------------------
-- p_customer : {name, phone, email?, commune, address, notes?}
-- p_items    : [{productId, quantity}, ...]
create or replace function public.ie_place_order(
  p_customer jsonb,
  p_items jsonb,
  p_payment_method text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_settings public.ie_settings;
  v_name text := btrim(coalesce(p_customer ->> 'name', ''));
  v_phone text := btrim(coalesce(p_customer ->> 'phone', ''));
  v_email text := nullif(lower(btrim(coalesce(p_customer ->> 'email', ''))), '');
  v_commune text := btrim(coalesce(p_customer ->> 'commune', ''));
  v_address text := btrim(coalesce(p_customer ->> 'address', ''));
  v_notes text := nullif(btrim(coalesce(p_customer ->> 'notes', '')), '');
  v_zone public.ie_delivery_zones;
  v_item jsonb;
  v_product public.ie_products;
  v_qty integer;
  v_order_id uuid := gen_random_uuid();
  v_reference text;
  v_sub_usd numeric(12,2) := 0;
  v_sub_cdf bigint := 0;
  v_demo boolean := false;
  v_lines jsonb := '[]'::jsonb;
  v_recent integer;
  v_attempt integer := 0;
begin
  select * into v_settings from public.ie_settings where id = 1;

  -- Validation du client
  if char_length(v_name) < 2 or char_length(v_name) > 120 then
    raise exception 'INVALID_NAME' using errcode = '22023';
  end if;
  if char_length(regexp_replace(v_phone, '\D', '', 'g')) not between 8 and 15 then
    raise exception 'INVALID_PHONE' using errcode = '22023';
  end if;
  if v_email is not null and v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    raise exception 'INVALID_EMAIL' using errcode = '22023';
  end if;
  if char_length(v_address) < 5 or char_length(v_address) > 300 then
    raise exception 'INVALID_ADDRESS' using errcode = '22023';
  end if;
  if char_length(coalesce(v_notes, '')) > 500 then
    raise exception 'INVALID_NOTES' using errcode = '22023';
  end if;

  -- Moyen de paiement
  if p_payment_method not in ('mpesa', 'airtel', 'orange', 'afrimoney', 'card', 'cash') then
    raise exception 'INVALID_PAYMENT_METHOD' using errcode = '22023';
  end if;
  if p_payment_method = 'cash' and not coalesce(v_settings.cash_on_delivery, true) then
    raise exception 'CASH_DISABLED' using errcode = '22023';
  end if;

  -- Zone de livraison déduite de la commune
  select * into v_zone
  from public.ie_delivery_zones z
  where z.active and v_commune = any (z.communes)
  order by z.sort
  limit 1;
  if v_zone.id is null then
    raise exception 'UNKNOWN_COMMUNE' using errcode = '22023';
  end if;

  -- Anti-abus simple : 10 commandes par téléphone et par heure au maximum.
  select count(*) into v_recent
  from public.ie_orders o
  where public.ie_phone_key(o.customer_phone) = public.ie_phone_key(v_phone)
    and o.created_at > now() - interval '1 hour';
  if v_recent >= 10 then
    raise exception 'TOO_MANY_ORDERS' using errcode = '22023';
  end if;

  -- Lignes
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'EMPTY_CART' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) > 50 then
    raise exception 'TOO_MANY_LINES' using errcode = '22023';
  end if;

  -- Verrouillage des produits dans un ordre stable (évite les interblocages).
  perform 1 from public.ie_products p
  where p.id in (
    select (e ->> 'productId')::uuid from jsonb_array_elements(p_items) e
  )
  order by p.id
  for update;

  for v_item in
    select e from jsonb_array_elements(p_items) e
  loop
    begin
      v_qty := (v_item ->> 'quantity')::integer;
    exception when others then
      raise exception 'INVALID_QUANTITY' using errcode = '22023';
    end;
    if v_qty is null or v_qty < 1 or v_qty > 99 then
      raise exception 'INVALID_QUANTITY' using errcode = '22023';
    end if;

    select * into v_product from public.ie_products p
    where p.id = (v_item ->> 'productId')::uuid;

    if v_product.id is null or not v_product.active then
      raise exception 'PRODUCT_UNAVAILABLE:%', coalesce(v_item ->> 'productId', '') using errcode = '22023';
    end if;
    if v_product.stock < v_qty then
      raise exception 'OUT_OF_STOCK:%', v_product.name using errcode = '22023';
    end if;

    update public.ie_products set stock = stock - v_qty where id = v_product.id;

    v_sub_usd := v_sub_usd + round(v_product.price_usd * v_qty, 2);
    v_sub_cdf := v_sub_cdf + v_product.price_cdf * v_qty;
    v_demo := v_demo or v_product.demo;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'product_id', v_product.id,
      'name', v_product.name,
      'quantity', v_qty,
      'unit_usd', v_product.price_usd,
      'unit_cdf', v_product.price_cdf
    ));
  end loop;

  -- Référence unique IE-AAAAMMJJ-XXXX
  loop
    v_attempt := v_attempt + 1;
    v_reference := 'IE-' || to_char(now() at time zone 'Africa/Kinshasa', 'YYYYMMDD') || '-' ||
      upper(substr(replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 4));
    exit when not exists (select 1 from public.ie_orders where reference = v_reference);
    if v_attempt > 10 then
      raise exception 'REFERENCE_COLLISION';
    end if;
  end loop;

  insert into public.ie_orders (
    id, reference, customer_name, customer_phone, customer_email, commune, address, notes,
    zone_id, zone_name, payment_method, status,
    subtotal_usd, subtotal_cdf, delivery_usd, delivery_cdf, total_usd, total_cdf, demo
  ) values (
    v_order_id, v_reference, v_name, v_phone, v_email, v_commune, v_address, v_notes,
    v_zone.id, v_zone.name, p_payment_method, 'pending_payment',
    v_sub_usd, v_sub_cdf, v_zone.fee_usd, v_zone.fee_cdf,
    v_sub_usd + v_zone.fee_usd, v_sub_cdf + v_zone.fee_cdf,
    v_demo or coalesce(v_settings.demo_mode, true)
  );

  insert into public.ie_order_items (order_id, product_id, name, quantity, unit_usd, unit_cdf, line_usd, line_cdf)
  select v_order_id, (l ->> 'product_id')::uuid, l ->> 'name', (l ->> 'quantity')::integer,
         (l ->> 'unit_usd')::numeric, (l ->> 'unit_cdf')::bigint,
         round((l ->> 'unit_usd')::numeric * (l ->> 'quantity')::integer, 2),
         (l ->> 'unit_cdf')::bigint * (l ->> 'quantity')::integer
  from jsonb_array_elements(v_lines) l;

  insert into public.ie_stock_movements (product_id, delta, reason, order_id)
  select (l ->> 'product_id')::uuid, -((l ->> 'quantity')::integer), 'order', v_order_id
  from jsonb_array_elements(v_lines) l;

  return public.ie_order_json(v_order_id);
end;
$$;

-- -----------------------------------------------------------------------------
-- Suivi d'une commande (public) : référence + téléphone
-- -----------------------------------------------------------------------------
create or replace function public.ie_track_order(p_reference text, p_phone text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select public.ie_order_json(o.id)
  from public.ie_orders o
  where o.reference = upper(btrim(coalesce(p_reference, '')))
    and char_length(public.ie_phone_key(p_phone)) >= 8
    and public.ie_phone_key(o.customer_phone) = public.ie_phone_key(p_phone);
$$;

-- Le client signale avoir payé par mobile money : la commande passe « à confirmer ».
-- Elle ne devient JAMAIS « payée » sans action de l'administrateur.
create or replace function public.ie_declare_payment(p_reference text, p_phone text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  update public.ie_orders o
  set status = 'awaiting_confirmation'
  where o.reference = upper(btrim(coalesce(p_reference, '')))
    and public.ie_phone_key(o.customer_phone) = public.ie_phone_key(p_phone)
    and char_length(public.ie_phone_key(p_phone)) >= 8
    and o.status = 'pending_payment'
    and o.payment_method in ('mpesa', 'airtel', 'orange', 'afrimoney')
  returning o.id into v_id;

  if v_id is null then
    raise exception 'ORDER_NOT_UPDATABLE' using errcode = '22023';
  end if;
  return public.ie_order_json(v_id);
end;
$$;

-- -----------------------------------------------------------------------------
-- Administration
-- -----------------------------------------------------------------------------

-- Changer le statut d'une commande. Une annulation remet le stock une seule fois.
create or replace function public.ie_set_order_status(p_reference text, p_status text, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.ie_orders;
begin
  if not public.ie_is_admin() then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if p_status not in ('pending_payment', 'awaiting_confirmation', 'paid', 'preparing', 'shipped', 'delivered', 'cancelled') then
    raise exception 'INVALID_STATUS' using errcode = '22023';
  end if;

  select * into v_order from public.ie_orders where reference = upper(btrim(p_reference)) for update;
  if v_order.id is null then
    raise exception 'ORDER_NOT_FOUND' using errcode = '22023';
  end if;
  if v_order.status = 'cancelled' and p_status <> 'cancelled' then
    raise exception 'ORDER_CANCELLED' using errcode = '22023';
  end if;

  if p_status = 'cancelled' and v_order.status <> 'cancelled' then
    update public.ie_products p
    set stock = p.stock + i.quantity
    from public.ie_order_items i
    where i.order_id = v_order.id and i.product_id = p.id;

    insert into public.ie_stock_movements (product_id, delta, reason, order_id, created_by)
    select i.product_id, i.quantity, 'cancel', v_order.id, auth.jwt() ->> 'email'
    from public.ie_order_items i
    where i.order_id = v_order.id and i.product_id is not null;
  end if;

  update public.ie_orders
  set status = p_status,
      admin_note = coalesce(nullif(btrim(coalesce(p_note, '')), ''), admin_note)
  where id = v_order.id;

  return public.ie_order_json(v_order.id);
end;
$$;

-- Ajuster le stock (réception d'un arrivage, inventaire, correction).
create or replace function public.ie_adjust_stock(p_product_id uuid, p_delta integer, p_reason text, p_note text default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_stock integer;
begin
  if not public.ie_is_admin() then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if p_reason not in ('restock', 'correction') then
    raise exception 'INVALID_REASON' using errcode = '22023';
  end if;
  if p_delta = 0 or abs(p_delta) > 100000 then
    raise exception 'INVALID_DELTA' using errcode = '22023';
  end if;

  update public.ie_products set stock = stock + p_delta
  where id = p_product_id
  returning stock into v_stock;

  if v_stock is null then
    raise exception 'PRODUCT_NOT_FOUND' using errcode = '22023';
  end if;

  insert into public.ie_stock_movements (product_id, delta, reason, note, created_by)
  values (p_product_id, p_delta, p_reason, nullif(btrim(coalesce(p_note, '')), ''), auth.jwt() ->> 'email');

  return v_stock;
end;
$$;

-- -----------------------------------------------------------------------------
-- Sécurité : RLS + droits
-- -----------------------------------------------------------------------------

alter table public.ie_settings enable row level security;
alter table public.ie_admins enable row level security;
alter table public.ie_products enable row level security;
alter table public.ie_delivery_zones enable row level security;
alter table public.ie_orders enable row level security;
alter table public.ie_order_items enable row level security;
alter table public.ie_stock_movements enable row level security;

drop policy if exists ie_settings_read on public.ie_settings;
create policy ie_settings_read on public.ie_settings for select to anon, authenticated using (true);
drop policy if exists ie_settings_admin on public.ie_settings;
create policy ie_settings_admin on public.ie_settings for update to authenticated
  using (public.ie_is_admin()) with check (public.ie_is_admin());

drop policy if exists ie_admins_self on public.ie_admins;
create policy ie_admins_self on public.ie_admins for select to authenticated using (public.ie_is_admin());

drop policy if exists ie_products_read on public.ie_products;
create policy ie_products_read on public.ie_products for select to anon, authenticated
  using (active or public.ie_is_admin());
drop policy if exists ie_products_insert on public.ie_products;
create policy ie_products_insert on public.ie_products for insert to authenticated
  with check (public.ie_is_admin());
drop policy if exists ie_products_update on public.ie_products;
create policy ie_products_update on public.ie_products for update to authenticated
  using (public.ie_is_admin()) with check (public.ie_is_admin());

drop policy if exists ie_zones_read on public.ie_delivery_zones;
create policy ie_zones_read on public.ie_delivery_zones for select to anon, authenticated
  using (active or public.ie_is_admin());
drop policy if exists ie_zones_write on public.ie_delivery_zones;
create policy ie_zones_write on public.ie_delivery_zones for update to authenticated
  using (public.ie_is_admin()) with check (public.ie_is_admin());

drop policy if exists ie_orders_admin on public.ie_orders;
create policy ie_orders_admin on public.ie_orders for select to authenticated using (public.ie_is_admin());
drop policy if exists ie_order_items_admin on public.ie_order_items;
create policy ie_order_items_admin on public.ie_order_items for select to authenticated using (public.ie_is_admin());
drop policy if exists ie_stock_admin on public.ie_stock_movements;
create policy ie_stock_admin on public.ie_stock_movements for select to authenticated using (public.ie_is_admin());

-- Droits de table au plus juste (RLS filtre ensuite les lignes).
revoke all on public.ie_settings, public.ie_admins, public.ie_products, public.ie_delivery_zones,
  public.ie_orders, public.ie_order_items, public.ie_stock_movements from anon, authenticated;
grant select on public.ie_settings, public.ie_products, public.ie_delivery_zones to anon, authenticated;
grant update on public.ie_settings, public.ie_delivery_zones to authenticated;
-- Le stock ne se modifie que par ie_adjust_stock / ie_place_order / annulation : pas de colonne stock en écriture directe.
grant insert (slug, name, category, description, price_usd, price_cdf, active, image_url, tone_from, tone_to, demo, sort)
  on public.ie_products to authenticated;
grant update (slug, name, category, description, price_usd, price_cdf, active, image_url, tone_from, tone_to, demo, sort)
  on public.ie_products to authenticated;
grant select on public.ie_admins, public.ie_orders, public.ie_order_items, public.ie_stock_movements to authenticated;

revoke execute on function public.ie_is_admin(), public.ie_order_json(uuid),
  public.ie_place_order(jsonb, jsonb, text), public.ie_track_order(text, text),
  public.ie_declare_payment(text, text), public.ie_set_order_status(text, text, text),
  public.ie_adjust_stock(uuid, integer, text, text) from public, anon, authenticated;
-- Supabase donne par défaut EXECUTE à anon/authenticated sur toute nouvelle fonction :
-- on le retire aussi des fonctions internes.
revoke execute on function public.ie_phone_key(text), public.ie_touch_updated_at()
  from public, anon, authenticated;
grant execute on function public.ie_place_order(jsonb, jsonb, text), public.ie_track_order(text, text),
  public.ie_declare_payment(text, text) to anon, authenticated;
-- ie_is_admin est appelée par les règles RLS de lecture du catalogue : le visiteur
-- (anon) doit pouvoir l'exécuter ; elle répond simplement « faux » pour lui.
grant execute on function public.ie_is_admin() to anon, authenticated;
grant execute on function public.ie_set_order_status(text, text, text),
  public.ie_adjust_stock(uuid, integer, text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- Données de départ (démonstration, à remplacer depuis l'administration)
-- -----------------------------------------------------------------------------
insert into public.ie_settings (id) values (1) on conflict (id) do nothing;

-- Zones de livraison de Kinshasa : TARIFS DE DÉMONSTRATION, à confirmer par Oscar.
insert into public.ie_delivery_zones (id, name, communes, fee_usd, fee_cdf, eta, demo, sort) values
  ('centre', 'Centre', array['Gombe', 'Lingwala', 'Barumbu', 'Kinshasa', 'Kintambo'], 2, 5600, '24 h', true, 10),
  ('sud', 'Centre-Sud', array['Kalamu', 'Kasa-Vubu', 'Ngiri-Ngiri', 'Lemba', 'Limete', 'Matete', 'Ngaba', 'Kisenso', 'Makala', 'Bumbu'], 3, 8400, '24 à 48 h', true, 20),
  ('ouest', 'Ouest', array['Ngaliema', 'Bandalungwa', 'Selembao', 'Mont-Ngafula'], 3, 8400, '24 à 48 h', true, 30),
  ('est', 'Est', array['Masina', 'N''djili', 'Kimbanseke', 'Nsele', 'Maluku'], 5, 14000, '48 à 72 h', true, 40)
on conflict (id) do nothing;

insert into public.ie_products (slug, name, category, description, price_usd, price_cdf, stock, tone_from, tone_to, demo, sort) values
  ('t-shirt-coton-unisexe', 'T-shirt coton unisexe', 'vetements', 'T-shirt en coton, coupe unisexe, disponible en plusieurs tailles.', 8.5, 24000, 20, '#7c3aed', '#db2777', true, 10),
  ('robe-ete-legere', 'Robe d''été légère', 'vetements', 'Robe légère pour la saison chaude, tissu souple.', 14, 39000, 12, '#f97316', '#e11d48', true, 20),
  ('veste-legere-impermeable', 'Veste légère imperméable', 'vetements', 'Veste de mi-saison avec capuche, matière déperlante.', 22, 62000, 8, '#0f766e', '#0ea5e9', true, 30),
  ('sac-a-dos-urbain', 'Sac à dos urbain', 'accessoires', 'Sac à dos avec compartiment ordinateur et poche avant.', 16, 45000, 10, '#334155', '#0ea5e9', true, 40),
  ('montre-bracelet-acier', 'Montre bracelet acier', 'accessoires', 'Montre analogique avec bracelet en acier.', 12.5, 35000, 6, '#57534e', '#a8a29e', true, 50),
  ('lunettes-de-soleil', 'Lunettes de soleil', 'accessoires', 'Lunettes de soleil avec verres teintés et étui.', 6, 17000, 25, '#b45309', '#f59e0b', true, 60),
  ('ecouteurs-sans-fil', 'Écouteurs sans fil', 'electronique', 'Écouteurs Bluetooth avec boîtier de charge.', 18, 50000, 15, '#1d4ed8', '#06b6d4', true, 70),
  ('batterie-externe-10000', 'Batterie externe 10 000 mAh', 'electronique', 'Batterie externe avec ports USB-A et USB-C.', 15, 42000, 15, '#0f172a', '#2563eb', true, 80),
  ('chargeur-usb-c-rapide', 'Chargeur USB-C rapide', 'electronique', 'Chargeur secteur USB-C avec câble inclus.', 9, 25000, 30, '#065f46', '#22c55e', true, 90)
on conflict (slug) do nothing;
