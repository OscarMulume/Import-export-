-- =============================================================================
-- Import-Export — variantes de produit (taille, couleur) avec un stock par variante
-- Mission 2, point 4 du prompt « niveau pro » du 24/12/2026.
-- À appliquer seulement avec l'accord d'Oscar (carte de validation Supabase). Additif et rejouable.
-- -----------------------------------------------------------------------------
-- * Une variante a un libellé (« M · Noir »), une taille et une couleur facultatives, et son stock.
-- * Pour un produit qui a des variantes actives, le stock du produit est TOUJOURS la somme du stock
--   de ses variantes actives (déclencheur) : les écrans et les règles existantes continuent de marcher.
-- * Commande : la variante est obligatoire pour un tel produit ; son stock est verrouillé puis décrémenté
--   dans la même transaction ; la ligne de commande garde le nom « Produit — Variante ».
-- * Annulation (par l'équipe ou automatique après le délai de paiement) : le stock de chaque variante
--   revient une seule fois, au passage de la commande à « annulée ».
-- * Le stock d'une variante ne s'écrit que par ie_adjust_variant_stock (tracé dans ie_stock_movements).
-- Limite connue : l'arrivée d'un achat fournisseur ajoute au produit, pas à une variante ; pour un produit
-- à variantes, le déclencheur garde la somme des variantes, donc l'équipe règle ensuite le stock de chaque
-- variante (TODO : arrivages par variante).
-- =============================================================================

create table if not exists public.ie_product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.ie_products(id) on delete cascade,
  label text not null check (char_length(btrim(label)) between 1 and 60),
  size text check (size is null or char_length(size) <= 30),
  color text check (color is null or char_length(color) <= 30),
  stock integer not null default 0 check (stock >= 0),
  sort integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (product_id, label)
);
create index if not exists ie_product_variants_product_idx on public.ie_product_variants (product_id, sort);

alter table public.ie_order_items add column if not exists variant_id uuid
  references public.ie_product_variants(id) on delete set null;
alter table public.ie_stock_movements add column if not exists variant_id uuid
  references public.ie_product_variants(id) on delete set null;

-- Stock du produit = somme de ses variantes actives (s'il en a).
create or replace function public.ie_products_variant_stock()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.ie_product_variants v where v.product_id = new.id and v.active) then
    select coalesce(sum(v.stock), 0)::integer into new.stock
    from public.ie_product_variants v
    where v.product_id = new.id and v.active;
  end if;
  return new;
end;
$$;

drop trigger if exists ie_products_variant_stock on public.ie_products;
create trigger ie_products_variant_stock
  before update on public.ie_products
  for each row execute function public.ie_products_variant_stock();

-- Annulation : le stock des variantes revient une seule fois, quel que soit le chemin d'annulation.
create or replace function public.ie_orders_cancel_variants()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.ie_product_variants v
  set stock = v.stock + a.qty
  from (
    select i.variant_id, sum(i.quantity)::integer as qty
    from public.ie_order_items i
    where i.order_id = new.id and i.variant_id is not null
    group by i.variant_id
  ) a
  where v.id = a.variant_id;

  -- Recalcule le stock des produits concernés (le déclencheur ci-dessus fait la somme).
  update public.ie_products p set stock = p.stock
  where p.id in (
    select i.product_id from public.ie_order_items i where i.order_id = new.id and i.variant_id is not null
  );
  return new;
end;
$$;

drop trigger if exists ie_orders_cancel_variants on public.ie_orders;
create trigger ie_orders_cancel_variants
  after update of status on public.ie_orders
  for each row
  when (new.status = 'cancelled' and old.status is distinct from 'cancelled')
  execute function public.ie_orders_cancel_variants();

-- Créer ou modifier une variante (pas son stock). Réservé à l'équipe.
create or replace function public.ie_save_variant(
  p_product_id uuid,
  p_id uuid,
  p_label text,
  p_size text default null,
  p_color text default null,
  p_sort integer default 0,
  p_active boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.ie_product_variants;
  v_label text := btrim(coalesce(p_label, ''));
begin
  if not public.ie_is_admin() then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if char_length(v_label) not between 1 and 60 then
    raise exception 'INVALID_LABEL' using errcode = '22023';
  end if;
  if not exists (select 1 from public.ie_products p where p.id = p_product_id) then
    raise exception 'PRODUCT_NOT_FOUND' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.ie_product_variants v
    where v.product_id = p_product_id and lower(v.label) = lower(v_label) and v.id is distinct from p_id
  ) then
    raise exception 'DUPLICATE_VARIANT' using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.ie_product_variants (product_id, label, size, color, sort, active)
    values (p_product_id, v_label, nullif(btrim(coalesce(p_size, '')), ''), nullif(btrim(coalesce(p_color, '')), ''),
            coalesce(p_sort, 0), coalesce(p_active, true))
    returning * into v_row;
  else
    update public.ie_product_variants
    set label = v_label,
        size = nullif(btrim(coalesce(p_size, '')), ''),
        color = nullif(btrim(coalesce(p_color, '')), ''),
        sort = coalesce(p_sort, 0),
        active = coalesce(p_active, true)
    where id = p_id and product_id = p_product_id
    returning * into v_row;
    if v_row.id is null then
      raise exception 'VARIANT_NOT_FOUND' using errcode = '22023';
    end if;
  end if;

  update public.ie_products p set stock = p.stock where p.id = p_product_id;
  return to_jsonb(v_row);
end;
$$;

-- Ajuster le stock d'une variante (arrivage, inventaire, correction), tracé.
create or replace function public.ie_adjust_variant_stock(p_variant_id uuid, p_delta integer, p_reason text, p_note text default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_variant public.ie_product_variants;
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

  select * into v_variant from public.ie_product_variants where id = p_variant_id for update;
  if v_variant.id is null then
    raise exception 'VARIANT_NOT_FOUND' using errcode = '22023';
  end if;
  if v_variant.stock + p_delta < 0 then
    raise exception 'NEGATIVE_STOCK' using errcode = '22023';
  end if;

  update public.ie_product_variants set stock = stock + p_delta where id = p_variant_id
  returning * into v_variant;
  update public.ie_products p set stock = p.stock where p.id = v_variant.product_id;

  insert into public.ie_stock_movements (product_id, variant_id, delta, reason, note, created_by)
  values (v_variant.product_id, v_variant.id, p_delta, p_reason, nullif(btrim(coalesce(p_note, '')), ''), auth.jwt() ->> 'email');

  return v_variant.stock;
end;
$$;

-- Commande : redéfinie pour les variantes (le reste est identique à 20261211000000_boutique.sql).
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
  v_variant public.ie_product_variants;
  v_has_variants boolean;
  v_line_name text;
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

  -- Puis les variantes demandées, dans le même ordre stable.
  perform 1 from public.ie_product_variants v
  where v.id in (
    select nullif(e ->> 'variantId', '')::uuid from jsonb_array_elements(p_items) e
  )
  order by v.id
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
    -- Produit avec tailles / couleurs : la variante est obligatoire et porte son propre stock.
    v_variant := null;
    v_line_name := v_product.name;
    select exists (
      select 1 from public.ie_product_variants v where v.product_id = v_product.id and v.active
    ) into v_has_variants;

    if v_has_variants then
      select * into v_variant from public.ie_product_variants v
      where v.id = nullif(v_item ->> 'variantId', '')::uuid and v.product_id = v_product.id;
      if v_variant.id is null or not v_variant.active then
        raise exception 'VARIANT_REQUIRED:%', v_product.name using errcode = '22023';
      end if;
      v_line_name := v_product.name || ' — ' || v_variant.label;
      if v_variant.stock < v_qty then
        raise exception 'OUT_OF_STOCK:%', v_line_name using errcode = '22023';
      end if;
      update public.ie_product_variants set stock = stock - v_qty where id = v_variant.id;
    elsif v_product.stock < v_qty then
      raise exception 'OUT_OF_STOCK:%', v_product.name using errcode = '22023';
    end if;

    -- Pour un produit à variantes, le déclencheur recalcule le stock du produit (somme des variantes).
    update public.ie_products set stock = stock - v_qty where id = v_product.id;

    v_sub_usd := v_sub_usd + round(v_product.price_usd * v_qty, 2);
    v_sub_cdf := v_sub_cdf + v_product.price_cdf * v_qty;
    v_demo := v_demo or v_product.demo;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'product_id', v_product.id,
      'variant_id', v_variant.id,
      'name', v_line_name,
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

  insert into public.ie_order_items (order_id, product_id, variant_id, name, quantity, unit_usd, unit_cdf, line_usd, line_cdf)
  select v_order_id, (l ->> 'product_id')::uuid, nullif(l ->> 'variant_id', '')::uuid, l ->> 'name', (l ->> 'quantity')::integer,
         (l ->> 'unit_usd')::numeric, (l ->> 'unit_cdf')::bigint,
         round((l ->> 'unit_usd')::numeric * (l ->> 'quantity')::integer, 2),
         (l ->> 'unit_cdf')::bigint * (l ->> 'quantity')::integer
  from jsonb_array_elements(v_lines) l;

  insert into public.ie_stock_movements (product_id, variant_id, delta, reason, order_id)
  select (l ->> 'product_id')::uuid, nullif(l ->> 'variant_id', '')::uuid, -((l ->> 'quantity')::integer), 'order', v_order_id
  from jsonb_array_elements(v_lines) l;

  return public.ie_order_json(v_order_id);
end;
$$;

-- Ajustement du stock produit : refusé pour un produit à variantes (le reste est identique).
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
  -- Un produit à tailles / couleurs se règle variante par variante (ie_adjust_variant_stock).
  if exists (select 1 from public.ie_product_variants v where v.product_id = p_product_id and v.active) then
    raise exception 'USE_VARIANT_STOCK' using errcode = '22023';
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

-- Sécurité : lecture publique des variantes actives d'un produit en vente ; aucune écriture directe.
alter table public.ie_product_variants enable row level security;
drop policy if exists ie_product_variants_read on public.ie_product_variants;
create policy ie_product_variants_read on public.ie_product_variants for select to anon, authenticated
  using (
    (active and exists (select 1 from public.ie_products p where p.id = product_id and p.active))
    or public.ie_is_admin()
  );

revoke all on public.ie_product_variants from anon, authenticated;
grant select on public.ie_product_variants to anon, authenticated;

revoke execute on function public.ie_products_variant_stock(), public.ie_orders_cancel_variants()
  from public, anon, authenticated;
revoke execute on function public.ie_save_variant(uuid, uuid, text, text, text, integer, boolean),
  public.ie_adjust_variant_stock(uuid, integer, text, text) from public, anon;
grant execute on function public.ie_save_variant(uuid, uuid, text, text, text, integer, boolean),
  public.ie_adjust_variant_stock(uuid, integer, text, text) to authenticated;
-- ie_place_order et ie_adjust_stock gardent leurs droits (create or replace ne les change pas).

-- Vérification après application (doit renvoyer true) :
-- select to_regclass('public.ie_product_variants') is not null
--    and exists (select 1 from pg_trigger where tgname = 'ie_orders_cancel_variants');
