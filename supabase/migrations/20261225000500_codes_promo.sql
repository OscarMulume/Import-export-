-- =============================================================================
-- Import-Export : codes promo.
-- -----------------------------------------------------------------------------
-- * L'équipe crée des codes : pourcentage (1 à 90 %) ou montant fixe (en USD et en FC).
--   Chaque code peut avoir une date de début, une date de fin, un minimum d'achat (USD)
--   et un nombre d'utilisations maximum.
-- * Le client tape le code au moment de commander. La réduction est recalculée par la
--   base, sur les prix de la base, jamais sur ce que le navigateur envoie. Elle ne porte
--   que sur les articles, pas sur la livraison, et ne dépasse jamais le sous-total.
-- * Le code est compté dans la même transaction que la commande ; une commande annulée
--   rend son utilisation.
-- * Le site peut seulement vérifier un code (aperçu) : il ne lit jamais la liste.
-- Rejouable sans erreur. À appliquer APRÈS 20261225000000_variantes.sql et 20261225000200_journal.sql.
-- =============================================================================

create table if not exists public.ie_promo_codes (
  code text primary key check (code ~ '^[A-Z0-9][A-Z0-9-]{2,19}$'),
  kind text not null check (kind in ('percent', 'amount')),
  percent integer check (percent between 1 and 90),
  amount_usd numeric(12,2) check (amount_usd > 0),
  amount_cdf bigint check (amount_cdf > 0),
  min_subtotal_usd numeric(12,2) not null default 0 check (min_subtotal_usd >= 0),
  starts_at timestamptz,
  ends_at timestamptz,
  max_uses integer check (max_uses > 0),
  uses integer not null default 0 check (uses >= 0),
  active boolean not null default true,
  note text not null default '' check (char_length(note) <= 200),
  created_at timestamptz not null default now(),
  check (
    (kind = 'percent' and percent is not null and amount_usd is null and amount_cdf is null)
    or (kind = 'amount' and percent is null and amount_usd is not null and amount_cdf is not null)
  ),
  check (ends_at is null or starts_at is null or ends_at > starts_at)
);

alter table public.ie_orders add column if not exists promo_code text;
alter table public.ie_orders add column if not exists discount_usd numeric(12,2) not null default 0;
alter table public.ie_orders add column if not exists discount_cdf bigint not null default 0;

-- Vérifie qu'un code est utilisable pour ce sous-total. Lève PROMO_INVALID, PROMO_EXPIRED,
-- PROMO_USED_UP ou PROMO_MIN_NOT_MET:<minimum en USD>.
create or replace function public.ie_promo_check(p_promo public.ie_promo_codes, p_subtotal_usd numeric)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_promo.code is null or not p_promo.active or (p_promo.starts_at is not null and p_promo.starts_at > now()) then
    raise exception 'PROMO_INVALID' using errcode = '22023';
  end if;
  if p_promo.ends_at is not null and p_promo.ends_at <= now() then
    raise exception 'PROMO_EXPIRED' using errcode = '22023';
  end if;
  if p_promo.max_uses is not null and p_promo.uses >= p_promo.max_uses then
    raise exception 'PROMO_USED_UP' using errcode = '22023';
  end if;
  if coalesce(p_subtotal_usd, 0) < p_promo.min_subtotal_usd then
    raise exception 'PROMO_MIN_NOT_MET:%', p_promo.min_subtotal_usd using errcode = '22023';
  end if;
end;
$$;

-- Réduction en USD et en FC, plafonnée au sous-total.
create or replace function public.ie_promo_discount(p_promo public.ie_promo_codes, p_subtotal_usd numeric, p_subtotal_cdf bigint)
returns table (usd numeric(12,2), cdf bigint)
language sql
immutable
set search_path = ''
as $$
  select
    case when p_promo.kind = 'percent'
      then round(p_subtotal_usd * p_promo.percent / 100.0, 2)
      else least(p_promo.amount_usd, p_subtotal_usd) end::numeric(12,2),
    case when p_promo.kind = 'percent'
      then round(p_subtotal_cdf * p_promo.percent / 100.0)
      else least(p_promo.amount_cdf, p_subtotal_cdf) end::bigint;
$$;

-- Aperçu pour le panier : le site envoie le code et le sous-total affiché ; la vraie
-- réduction est recalculée au moment de la commande.
create or replace function public.ie_promo_preview(p_code text, p_subtotal_usd numeric, p_subtotal_cdf bigint)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_promo public.ie_promo_codes;
  v_usd numeric(12,2);
  v_cdf bigint;
begin
  select * into v_promo from public.ie_promo_codes c where c.code = upper(btrim(coalesce(p_code, '')));
  perform public.ie_promo_check(v_promo, p_subtotal_usd);
  select d.usd, d.cdf into v_usd, v_cdf from public.ie_promo_discount(v_promo, p_subtotal_usd, p_subtotal_cdf) d;
  return jsonb_build_object(
    'code', v_promo.code,
    'kind', v_promo.kind,
    'percent', v_promo.percent,
    'discount', jsonb_build_object('usd', v_usd, 'cdf', v_cdf)
  );
end;
$$;

-- Commande : même fonction que dans 20261225000000_variantes.sql, avec le code promo
-- (lu dans p_customer.promoCode, pour garder la même signature et les mêmes droits).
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
  v_promo_code text := nullif(upper(btrim(coalesce(p_customer ->> 'promoCode', ''))), '');
  v_promo public.ie_promo_codes;
  v_disc_usd numeric(12,2) := 0;
  v_disc_cdf bigint := 0;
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

  -- Code promo : vérifié et compté ici, dans la même transaction que la commande.
  if v_promo_code is not null then
    select * into v_promo from public.ie_promo_codes c where c.code = v_promo_code for update;
    perform public.ie_promo_check(v_promo, v_sub_usd);
    select d.usd, d.cdf into v_disc_usd, v_disc_cdf from public.ie_promo_discount(v_promo, v_sub_usd, v_sub_cdf) d;
    update public.ie_promo_codes set uses = uses + 1 where code = v_promo.code;
  end if;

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
    subtotal_usd, subtotal_cdf, delivery_usd, delivery_cdf, total_usd, total_cdf, demo,
    promo_code, discount_usd, discount_cdf
  ) values (
    v_order_id, v_reference, v_name, v_phone, v_email, v_commune, v_address, v_notes,
    v_zone.id, v_zone.name, p_payment_method, 'pending_payment',
    v_sub_usd, v_sub_cdf, v_zone.fee_usd, v_zone.fee_cdf,
    v_sub_usd - v_disc_usd + v_zone.fee_usd, v_sub_cdf - v_disc_cdf + v_zone.fee_cdf,
    v_demo or coalesce(v_settings.demo_mode, true),
    v_promo.code, v_disc_usd, v_disc_cdf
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

-- Commande lisible par le client : ajoute la réduction et le code utilisé.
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
    'discount', jsonb_build_object('usd', o.discount_usd, 'cdf', o.discount_cdf),
    'promoCode', o.promo_code,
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

-- Une commande annulée rend son utilisation du code.
create or replace function public.ie_promo_release()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'cancelled' and old.status <> 'cancelled' and new.promo_code is not null then
    update public.ie_promo_codes set uses = greatest(0, uses - 1) where code = new.promo_code;
  end if;
  return new;
end;
$$;

drop trigger if exists ie_promo_release on public.ie_orders;
create trigger ie_promo_release after update of status on public.ie_orders
  for each row execute function public.ie_promo_release();

-- Traçabilité : chaque code créé, changé ou supprimé est noté au journal.
do $$
begin
  if to_regprocedure('public.ie_audit_row()') is not null then
    drop trigger if exists ie_audit on public.ie_promo_codes;
    create trigger ie_audit after insert or update or delete on public.ie_promo_codes
      for each row execute function public.ie_audit_row('code,kind,percent,amount_usd,amount_cdf,min_subtotal_usd,starts_at,ends_at,max_uses,active');
  end if;
end;
$$;

-- Sécurité : la liste des codes est réservée à l'équipe ; le site ne fait que vérifier un code.
alter table public.ie_promo_codes enable row level security;
drop policy if exists ie_promo_codes_admin on public.ie_promo_codes;
create policy ie_promo_codes_admin on public.ie_promo_codes for all to authenticated
  using (public.ie_is_admin()) with check (public.ie_is_admin());
revoke all on public.ie_promo_codes from anon, authenticated;
grant select, delete on public.ie_promo_codes to authenticated;
grant insert (code, kind, percent, amount_usd, amount_cdf, min_subtotal_usd, starts_at, ends_at, max_uses, active, note)
  on public.ie_promo_codes to authenticated;
grant update (kind, percent, amount_usd, amount_cdf, min_subtotal_usd, starts_at, ends_at, max_uses, active, note)
  on public.ie_promo_codes to authenticated;

revoke execute on function public.ie_promo_check(public.ie_promo_codes, numeric),
  public.ie_promo_discount(public.ie_promo_codes, numeric, bigint), public.ie_promo_release()
  from public, anon, authenticated;
revoke execute on function public.ie_promo_preview(text, numeric, bigint) from public;
grant execute on function public.ie_promo_preview(text, numeric, bigint) to anon, authenticated;
-- ie_place_order et ie_order_json gardent leurs droits (create or replace ne les change pas).
