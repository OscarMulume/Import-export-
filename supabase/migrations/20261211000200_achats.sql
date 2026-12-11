-- =============================================================================
-- Import-Export — achats auprès du fournisseur (Chine)
-- -----------------------------------------------------------------------------
-- Un achat suit les étapes : brouillon → commandé → payé → en transit → arrivé.
-- À l'arrivée, chaque ligne liée à un produit du catalogue entre en stock, une
-- seule fois, avec un mouvement de stock tracé. Les achats ne sont visibles que
-- par l'administrateur : prix d'achat et marges ne sont jamais publics.
-- Les écritures passent uniquement par les fonctions ci-dessous.
-- =============================================================================

create table if not exists public.ie_purchases (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  supplier text not null check (char_length(supplier) between 2 and 120),
  ordered_on date not null,
  status text not null default 'draft' check (status in ('draft', 'ordered', 'paid', 'shipped', 'received', 'cancelled')),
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
-- p : {reference?, supplier, orderedOn, shippingUsd, customsUsd, otherUsd, notes,
--      lines: [{productId?, label, quantity, unitCostUsd}]}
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
begin
  if not public.ie_is_admin() then
    raise exception 'FORBIDDEN' using errcode = '42501';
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
      supplier = btrim(p ->> 'supplier'),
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
    insert into public.ie_purchases (reference, supplier, ordered_on, shipping_usd, customs_usd, other_usd, notes, created_by)
    values (
      v_reference,
      btrim(p ->> 'supplier'),
      (p ->> 'orderedOn')::date,
      coalesce((p ->> 'shippingUsd')::numeric, 0),
      coalesce((p ->> 'customsUsd')::numeric, 0),
      coalesce((p ->> 'otherUsd')::numeric, 0),
      btrim(coalesce(p ->> 'notes', '')),
      auth.jwt() ->> 'email'
    )
    returning id into v_id;
  end if;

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
  v_flow text[] := array['draft', 'ordered', 'paid', 'shipped', 'received'];
begin
  if not public.ie_is_admin() then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if p_status not in ('draft', 'ordered', 'paid', 'shipped', 'received', 'cancelled') then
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

alter table public.ie_purchases enable row level security;
alter table public.ie_purchase_items enable row level security;

drop policy if exists ie_purchases_admin on public.ie_purchases;
create policy ie_purchases_admin on public.ie_purchases for select to authenticated using (public.ie_is_admin());
drop policy if exists ie_purchase_items_admin on public.ie_purchase_items;
create policy ie_purchase_items_admin on public.ie_purchase_items for select to authenticated using (public.ie_is_admin());

revoke all on public.ie_purchases, public.ie_purchase_items from anon, authenticated;
grant select on public.ie_purchases, public.ie_purchase_items to authenticated;

revoke execute on function public.ie_purchase_json(uuid), public.ie_save_purchase(jsonb),
  public.ie_set_purchase_status(text, text) from public, anon, authenticated;
grant execute on function public.ie_save_purchase(jsonb), public.ie_set_purchase_status(text, text) to authenticated;
