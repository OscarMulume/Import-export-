-- =============================================================================
-- Import-Export — achats auprès du fournisseur (Chine)
-- -----------------------------------------------------------------------------
-- Un achat suit les étapes : brouillon → commandé → payé → en transit → à la douane
-- → arrivé. Chaque achat peut être lié à une fiche fournisseur et porte le suivi du
-- transport (mode, transitaire, numéro de suivi, dates) et de la douane. À l'arrivée, chaque ligne liée à un produit du catalogue entre en stock, une
-- seule fois, avec un mouvement de stock tracé. Les achats ne sont visibles que
-- par l'administrateur : prix d'achat et marges ne sont jamais publics.
-- Les écritures passent uniquement par les fonctions ci-dessous.
-- =============================================================================

create table if not exists public.ie_suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 120),
  country text not null default 'Chine' check (char_length(country) between 2 and 60),
  city text not null default '' check (char_length(city) <= 60),
  contact_name text not null default '' check (char_length(contact_name) <= 120),
  phone text not null default '' check (char_length(phone) <= 40),
  wechat text not null default '' check (char_length(wechat) <= 60),
  email text not null default '' check (email = '' or email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'),
  website text not null default '' check (website = '' or website ~ '^https?://'),
  products text not null default '' check (char_length(products) <= 300),
  payment_terms text not null default '' check (char_length(payment_terms) <= 300),
  notes text not null default '' check (char_length(notes) <= 1000),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ie_purchases (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  supplier text not null check (char_length(supplier) between 2 and 120),
  ordered_on date not null,
  supplier_id uuid references public.ie_suppliers(id) on delete set null,
  status text not null default 'draft' check (status in ('draft', 'ordered', 'paid', 'shipped', 'customs', 'received', 'cancelled')),
  transport_mode text check (transport_mode is null or transport_mode in ('sea', 'air', 'express', 'road')),
  forwarder text not null default '' check (char_length(forwarder) <= 120),
  tracking_number text not null default '' check (char_length(tracking_number) <= 120),
  shipped_on date,
  expected_on date,
  customs_declaration text not null default '' check (char_length(customs_declaration) <= 120),
  customs_agent text not null default '' check (char_length(customs_agent) <= 120),
  shipping_usd numeric(12,2) not null default 0 check (shipping_usd >= 0),
  customs_usd numeric(12,2) not null default 0 check (customs_usd >= 0),
  other_usd numeric(12,2) not null default 0 check (other_usd >= 0),
  notes text not null default '' check (char_length(notes) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  received_at timestamptz,
  created_by text
);

create index if not exists ie_purchases_created_idx on public.ie_purchases (created_at desc);

create table if not exists public.ie_purchase_items (
  id bigint generated always as identity primary key,
  purchase_id uuid not null references public.ie_purchases(id) on delete cascade,
  product_id uuid references public.ie_products(id) on delete set null,
  label text not null check (char_length(label) between 1 and 120),
  quantity integer not null check (quantity between 1 and 100000),
  unit_cost_usd numeric(12,2) not null check (unit_cost_usd >= 0)
);

create index if not exists ie_purchase_items_purchase_idx on public.ie_purchase_items (purchase_id);

-- Les arrivages fournisseur ont leur propre motif dans l'historique du stock.
alter table public.ie_stock_movements add column if not exists purchase_id uuid
  references public.ie_purchases(id) on delete set null;
alter table public.ie_stock_movements drop constraint if exists ie_stock_movements_reason_check;
alter table public.ie_stock_movements add constraint ie_stock_movements_reason_check
  check (reason in ('order', 'cancel', 'restock', 'correction', 'purchase'));

drop trigger if exists ie_suppliers_touch on public.ie_suppliers;
create trigger ie_suppliers_touch before update on public.ie_suppliers
  for each row execute function public.ie_touch_updated_at();

drop trigger if exists ie_purchases_touch on public.ie_purchases;
create trigger ie_purchases_touch before update on public.ie_purchases
  for each row execute function public.ie_touch_updated_at();

create or replace function public.ie_purchase_json(p_purchase_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'reference', p.reference,
    'supplier', p.supplier,
    'supplierId', p.supplier_id,
    'transportMode', p.transport_mode,
    'forwarder', p.forwarder,
    'trackingNumber', p.tracking_number,
    'shippedOn', to_char(p.shipped_on, 'YYYY-MM-DD'),
    'expectedOn', to_char(p.expected_on, 'YYYY-MM-DD'),
    'customsDeclaration', p.customs_declaration,
    'customsAgent', p.customs_agent,
    'orderedOn', to_char(p.ordered_on, 'YYYY-MM-DD'),
    'status', p.status,
    'shippingUsd', p.shipping_usd,
    'customsUsd', p.customs_usd,
    'otherUsd', p.other_usd,
    'notes', p.notes,
    'createdAt', p.created_at,
    'receivedAt', p.received_at,
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object(
        'productId', i.product_id,
        'label', i.label,
        'quantity', i.quantity,
        'unitCostUsd', i.unit_cost_usd
      ) order by i.id)
      from public.ie_purchase_items i where i.purchase_id = p.id
    ), '[]'::jsonb)
  )
  from public.ie_purchases p
  where p.id = p_purchase_id;
$$;

-- Créer ou modifier un achat (tant qu'il n'est ni arrivé ni annulé).
-- p : {reference?, supplierId?, supplier, orderedOn, shippingUsd, customsUsd, otherUsd,
--      notes, transportMode?, forwarder?, trackingNumber?, shippedOn?, expectedOn?,
--      customsDeclaration?, customsAgent?, lines: [{productId?, label, quantity, unitCostUsd}]}
-- Avec supplierId, le nom du fournisseur est repris de sa fiche.
create or replace function public.ie_save_purchase(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_status text;
  v_reference text := nullif(upper(btrim(coalesce(p ->> 'reference', ''))), '');
  v_line jsonb;
  v_product_id uuid;
  v_attempt integer := 0;
  v_supplier_id uuid := nullif(p ->> 'supplierId', '')::uuid;
  v_supplier text := btrim(coalesce(p ->> 'supplier', ''));
  v_mode text := nullif(btrim(coalesce(p ->> 'transportMode', '')), '');
begin
  if not public.ie_is_admin() then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if v_supplier_id is not null then
    select s.name into v_supplier from public.ie_suppliers s where s.id = v_supplier_id;
    if v_supplier is null then
      raise exception 'SUPPLIER_NOT_FOUND' using errcode = '22023';
    end if;
  end if;
  if jsonb_typeof(p -> 'lines') <> 'array' or jsonb_array_length(p -> 'lines') = 0 then
    raise exception 'EMPTY_PURCHASE' using errcode = '22023';
  end if;
  if jsonb_array_length(p -> 'lines') > 100 then
    raise exception 'TOO_MANY_LINES' using errcode = '22023';
  end if;

  if v_reference is not null then
    select id, status into v_id, v_status from public.ie_purchases where reference = v_reference for update;
    if v_id is null then
      raise exception 'PURCHASE_NOT_FOUND' using errcode = '22023';
    end if;
    if v_status in ('received', 'cancelled') then
      raise exception 'PURCHASE_LOCKED' using errcode = '22023';
    end if;
    update public.ie_purchases set
      supplier = v_supplier,
      supplier_id = v_supplier_id,
      ordered_on = (p ->> 'orderedOn')::date,
      shipping_usd = coalesce((p ->> 'shippingUsd')::numeric, 0),
      customs_usd = coalesce((p ->> 'customsUsd')::numeric, 0),
      other_usd = coalesce((p ->> 'otherUsd')::numeric, 0),
      notes = btrim(coalesce(p ->> 'notes', ''))
    where id = v_id;
    delete from public.ie_purchase_items where purchase_id = v_id;
  else
    loop
      v_attempt := v_attempt + 1;
      v_reference := 'ACH-' || to_char(now() at time zone 'Africa/Kinshasa', 'YYYYMMDD') || '-' ||
        upper(substr(replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 4));
      exit when not exists (select 1 from public.ie_purchases where reference = v_reference);
      if v_attempt > 10 then
        raise exception 'REFERENCE_COLLISION';
      end if;
    end loop;
    insert into public.ie_purchases (reference, supplier, supplier_id, ordered_on, shipping_usd, customs_usd, other_usd, notes, created_by)
    values (
      v_reference,
      v_supplier,
      v_supplier_id,
      (p ->> 'orderedOn')::date,
      coalesce((p ->> 'shippingUsd')::numeric, 0),
      coalesce((p ->> 'customsUsd')::numeric, 0),
      coalesce((p ->> 'otherUsd')::numeric, 0),
      btrim(coalesce(p ->> 'notes', '')),
      auth.jwt() ->> 'email'
    )
    returning id into v_id;
  end if;

  -- Transport et douane : modifiables tant que l'achat n'est ni arrivé ni annulé.
  update public.ie_purchases set
    transport_mode = v_mode,
    forwarder = btrim(coalesce(p ->> 'forwarder', '')),
    tracking_number = btrim(coalesce(p ->> 'trackingNumber', '')),
    shipped_on = nullif(p ->> 'shippedOn', '')::date,
    expected_on = nullif(p ->> 'expectedOn', '')::date,
    customs_declaration = btrim(coalesce(p ->> 'customsDeclaration', '')),
    customs_agent = btrim(coalesce(p ->> 'customsAgent', ''))
  where id = v_id;

  for v_line in select e from jsonb_array_elements(p -> 'lines') e
  loop
    v_product_id := nullif(v_line ->> 'productId', '')::uuid;
    if v_product_id is not null and not exists (select 1 from public.ie_products where id = v_product_id) then
      raise exception 'PRODUCT_NOT_FOUND' using errcode = '22023';
    end if;
    insert into public.ie_purchase_items (purchase_id, product_id, label, quantity, unit_cost_usd)
    values (
      v_id,
      v_product_id,
      btrim(coalesce(v_line ->> 'label', '')),
      (v_line ->> 'quantity')::integer,
      (v_line ->> 'unitCostUsd')::numeric
    );
  end loop;

  return public.ie_purchase_json(v_id);
end;
$$;

-- Faire avancer un achat. « received » met le stock à jour, une seule fois.
create or replace function public.ie_set_purchase_status(p_reference text, p_status text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_purchase public.ie_purchases;
  v_flow text[] := array['draft', 'ordered', 'paid', 'shipped', 'customs', 'received'];
begin
  if not public.ie_is_admin() then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if p_status not in ('draft', 'ordered', 'paid', 'shipped', 'customs', 'received', 'cancelled') then
    raise exception 'INVALID_STATUS' using errcode = '22023';
  end if;

  select * into v_purchase from public.ie_purchases
  where reference = upper(btrim(coalesce(p_reference, ''))) for update;
  if v_purchase.id is null then
    raise exception 'PURCHASE_NOT_FOUND' using errcode = '22023';
  end if;
  if v_purchase.status in ('received', 'cancelled') then
    raise exception 'PURCHASE_LOCKED' using errcode = '22023';
  end if;
  if p_status <> 'cancelled'
     and array_position(v_flow, p_status) <= array_position(v_flow, v_purchase.status) then
    raise exception 'INVALID_TRANSITION' using errcode = '22023';
  end if;

  if p_status = 'received' then
    update public.ie_products pr
    set stock = pr.stock + t.qty
    from (
      select i.product_id, sum(i.quantity)::integer as qty
      from public.ie_purchase_items i
      where i.purchase_id = v_purchase.id and i.product_id is not null
      group by i.product_id
    ) t
    where pr.id = t.product_id;

    insert into public.ie_stock_movements (product_id, delta, reason, purchase_id, note, created_by)
    select i.product_id, i.quantity, 'purchase', v_purchase.id, v_purchase.reference, auth.jwt() ->> 'email'
    from public.ie_purchase_items i
    where i.purchase_id = v_purchase.id and i.product_id is not null;
  end if;

  update public.ie_purchases
  set status = p_status,
      received_at = case when p_status = 'received' then now() else received_at end
  where id = v_purchase.id;

  return public.ie_purchase_json(v_purchase.id);
end;
$$;

-- Créer ou modifier une fiche fournisseur. Pas de suppression : on la désactive.
-- p : {id?, name, country, city, contactName, phone, wechat, email, website,
--      products, paymentTerms, notes, active}
create or replace function public.ie_save_supplier(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_row public.ie_suppliers;
begin
  if not public.ie_is_admin() then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if v_id is not null then
    update public.ie_suppliers set
      name = btrim(coalesce(p ->> 'name', '')),
      country = btrim(coalesce(nullif(p ->> 'country', ''), 'Chine')),
      city = btrim(coalesce(p ->> 'city', '')),
      contact_name = btrim(coalesce(p ->> 'contactName', '')),
      phone = btrim(coalesce(p ->> 'phone', '')),
      wechat = btrim(coalesce(p ->> 'wechat', '')),
      email = lower(btrim(coalesce(p ->> 'email', ''))),
      website = btrim(coalesce(p ->> 'website', '')),
      products = btrim(coalesce(p ->> 'products', '')),
      payment_terms = btrim(coalesce(p ->> 'paymentTerms', '')),
      notes = btrim(coalesce(p ->> 'notes', '')),
      active = coalesce((p ->> 'active')::boolean, true)
    where id = v_id
    returning * into v_row;
    if v_row.id is null then
      raise exception 'SUPPLIER_NOT_FOUND' using errcode = '22023';
    end if;
    -- Le nom affiché des achats en cours suit la fiche.
    update public.ie_purchases set supplier = v_row.name
    where supplier_id = v_row.id and status not in ('received', 'cancelled');
  else
    insert into public.ie_suppliers (name, country, city, contact_name, phone, wechat, email, website,
      products, payment_terms, notes, active)
    values (
      btrim(coalesce(p ->> 'name', '')),
      btrim(coalesce(nullif(p ->> 'country', ''), 'Chine')),
      btrim(coalesce(p ->> 'city', '')),
      btrim(coalesce(p ->> 'contactName', '')),
      btrim(coalesce(p ->> 'phone', '')),
      btrim(coalesce(p ->> 'wechat', '')),
      lower(btrim(coalesce(p ->> 'email', ''))),
      btrim(coalesce(p ->> 'website', '')),
      btrim(coalesce(p ->> 'products', '')),
      btrim(coalesce(p ->> 'paymentTerms', '')),
      btrim(coalesce(p ->> 'notes', '')),
      coalesce((p ->> 'active')::boolean, true)
    )
    returning * into v_row;
  end if;
  return to_jsonb(v_row);
end;
$$;

alter table public.ie_suppliers enable row level security;
drop policy if exists ie_suppliers_admin on public.ie_suppliers;
create policy ie_suppliers_admin on public.ie_suppliers for select to authenticated using (public.ie_is_admin());

alter table public.ie_purchases enable row level security;
alter table public.ie_purchase_items enable row level security;

drop policy if exists ie_purchases_admin on public.ie_purchases;
create policy ie_purchases_admin on public.ie_purchases for select to authenticated using (public.ie_is_admin());
drop policy if exists ie_purchase_items_admin on public.ie_purchase_items;
create policy ie_purchase_items_admin on public.ie_purchase_items for select to authenticated using (public.ie_is_admin());

revoke all on public.ie_suppliers, public.ie_purchases, public.ie_purchase_items from anon, authenticated;
grant select on public.ie_suppliers, public.ie_purchases, public.ie_purchase_items to authenticated;

revoke execute on function public.ie_purchase_json(uuid), public.ie_save_purchase(jsonb),
  public.ie_set_purchase_status(text, text), public.ie_save_supplier(jsonb) from public, anon, authenticated;
grant execute on function public.ie_save_purchase(jsonb), public.ie_set_purchase_status(text, text),
  public.ie_save_supplier(jsonb) to authenticated;
