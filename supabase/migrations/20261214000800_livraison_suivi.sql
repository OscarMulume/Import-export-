-- =============================================================================
-- Import-Export — suivi du colis sur une carte
-- -----------------------------------------------------------------------------
-- 1. L'équipe confie une commande à un livreur (`ie_delivery_start`). La base crée
--    un lien secret pour le livreur ; elle n'en garde que l'empreinte (sha256).
--    La commande passe « en livraison ».
-- 2. Le livreur ouvre le lien sur son téléphone et choisit lui-même de partager sa
--    position (`ie_courier_ping`). Seule la DERNIÈRE position est gardée, jamais un
--    historique, et elle est effacée à la fin de la livraison.
-- 3. Le client voit cette position sur une carte (OpenStreetMap, gratuite) avec sa
--    référence ET son téléphone (`ie_track_delivery`), seulement pendant la livraison.
-- À appliquer seulement avec l'accord d'Oscar (carte de validation Supabase).
-- =============================================================================

create table if not exists public.ie_deliveries (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.ie_orders(id) on delete cascade,
  token_hash text not null unique,
  courier_name text not null check (char_length(courier_name) between 2 and 60),
  status text not null default 'active' check (status in ('active', 'done', 'stopped')),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  last_lat double precision check (last_lat between -90 and 90),
  last_lng double precision check (last_lng between -180 and 180),
  last_accuracy real check (last_accuracy >= 0),
  last_at timestamptz,
  created_by text
);

-- Empreinte d'un jeton (même méthode que le chat).
create or replace function public.ie_delivery_token_hash(p_token text)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(pg_catalog.sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex');
$$;

create or replace function public.ie_delivery_json(p_delivery public.ie_deliveries)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'status', p_delivery.status,
    'courierName', p_delivery.courier_name,
    'startedAt', p_delivery.started_at,
    'endedAt', p_delivery.ended_at,
    'position', case when p_delivery.last_lat is null then null else jsonb_build_object(
      'lat', p_delivery.last_lat,
      'lng', p_delivery.last_lng,
      'accuracy', p_delivery.last_accuracy,
      'at', p_delivery.last_at
    ) end
  );
$$;

-- Équipe : confier une commande à un livreur. Renvoie le jeton du lien (une seule fois).
create or replace function public.ie_delivery_start(p_reference text, p_courier_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.ie_orders;
  v_name text := btrim(coalesce(p_courier_name, ''));
  v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_delivery public.ie_deliveries;
begin
  if not public.ie_is_admin() then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if char_length(v_name) not between 2 and 60 then
    raise exception 'INVALID_NAME' using errcode = '22023';
  end if;
  select * into v_order from public.ie_orders where reference = upper(btrim(coalesce(p_reference, ''))) for update;
  if v_order.id is null then
    raise exception 'ORDER_NOT_FOUND' using errcode = '22023';
  end if;
  if v_order.status in ('cancelled', 'delivered') then
    raise exception 'ORDER_NOT_UPDATABLE' using errcode = '22023';
  end if;
  -- Une commande mobile money doit être payée avant de partir.
  if v_order.payment_method <> 'cash' and v_order.status in ('pending_payment', 'awaiting_confirmation') then
    raise exception 'ORDER_NOT_PAID' using errcode = '22023';
  end if;

  insert into public.ie_deliveries (order_id, token_hash, courier_name, created_by)
  values (v_order.id, public.ie_delivery_token_hash(v_token), v_name, auth.jwt() ->> 'email')
  on conflict (order_id) do update
    set token_hash = excluded.token_hash,
        courier_name = excluded.courier_name,
        status = 'active',
        started_at = now(),
        ended_at = null,
        last_lat = null,
        last_lng = null,
        last_accuracy = null,
        last_at = null,
        created_by = excluded.created_by
  returning * into v_delivery;

  update public.ie_orders set status = 'shipped' where id = v_order.id and status <> 'shipped';

  return jsonb_build_object('token', v_token, 'delivery', public.ie_delivery_json(v_delivery));
end;
$$;

-- Équipe : arrêter le suivi (sans changer la commande). La position est effacée.
create or replace function public.ie_delivery_stop(p_reference text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.ie_is_admin() then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  update public.ie_deliveries d
  set status = 'stopped', ended_at = now(), last_lat = null, last_lng = null, last_accuracy = null, last_at = null
  from public.ie_orders o
  where o.id = d.order_id and o.reference = upper(btrim(coalesce(p_reference, ''))) and d.status = 'active';
end;
$$;

-- Livreur : ce qu'il doit savoir pour livrer (adresse, téléphone, montant à encaisser).
create or replace function public.ie_courier_view(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'reference', o.reference,
    'customerName', o.customer_name,
    'customerPhone', o.customer_phone,
    'commune', o.commune,
    'address', o.address,
    'notes', o.notes,
    'paymentMethod', o.payment_method,
    'orderStatus', o.status,
    'totalUsd', o.total_usd,
    'totalCdf', o.total_cdf,
    'delivery', public.ie_delivery_json(d)
  )
  from public.ie_deliveries d
  join public.ie_orders o on o.id = d.order_id
  where d.token_hash = public.ie_delivery_token_hash(p_token)
    and char_length(coalesce(p_token, '')) >= 32;
$$;

-- Livreur : envoyer sa position (au plus une fois toutes les 10 secondes).
create or replace function public.ie_courier_ping(p_token text, p_lat double precision, p_lng double precision, p_accuracy real)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_delivery public.ie_deliveries;
begin
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'INVALID_POSITION' using errcode = '22023';
  end if;
  select * into v_delivery from public.ie_deliveries
  where token_hash = public.ie_delivery_token_hash(p_token) and char_length(coalesce(p_token, '')) >= 32
  for update;
  if v_delivery.id is null or v_delivery.status <> 'active' then
    raise exception 'NOT_FOUND' using errcode = '22023';
  end if;
  if v_delivery.last_at is not null and v_delivery.last_at > now() - interval '10 seconds' then
    return public.ie_delivery_json(v_delivery);
  end if;
  update public.ie_deliveries
  set last_lat = p_lat, last_lng = p_lng, last_accuracy = greatest(coalesce(p_accuracy, 0), 0), last_at = now()
  where id = v_delivery.id
  returning * into v_delivery;
  return public.ie_delivery_json(v_delivery);
end;
$$;

-- Livreur : colis remis. La commande passe « livrée » et la position est effacée.
create or replace function public.ie_courier_finish(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_delivery public.ie_deliveries;
begin
  update public.ie_deliveries
  set status = 'done', ended_at = now(), last_lat = null, last_lng = null, last_accuracy = null, last_at = null
  where token_hash = public.ie_delivery_token_hash(p_token)
    and char_length(coalesce(p_token, '')) >= 32
    and status = 'active'
  returning * into v_delivery;
  if v_delivery.id is null then
    raise exception 'NOT_FOUND' using errcode = '22023';
  end if;
  update public.ie_orders set status = 'delivered' where id = v_delivery.order_id and status = 'shipped';
  return public.ie_delivery_json(v_delivery);
end;
$$;

-- Client : position du colis, avec la référence ET le téléphone de la commande.
create or replace function public.ie_track_delivery(p_reference text, p_phone text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select public.ie_delivery_json(d)
  from public.ie_orders o
  join public.ie_deliveries d on d.order_id = o.id
  where o.reference = upper(btrim(coalesce(p_reference, '')))
    and char_length(public.ie_phone_key(p_phone)) >= 8
    and public.ie_phone_key(o.customer_phone) = public.ie_phone_key(p_phone);
$$;

-- -----------------------------------------------------------------------------
-- Droits : aucune lecture ni écriture directe ; tout passe par les fonctions.
-- -----------------------------------------------------------------------------
alter table public.ie_deliveries enable row level security;
drop policy if exists ie_deliveries_admin on public.ie_deliveries;
create policy ie_deliveries_admin on public.ie_deliveries for select to authenticated using (public.ie_is_admin());
revoke all on public.ie_deliveries from anon, authenticated;
grant select (id, order_id, courier_name, status, started_at, ended_at, last_lat, last_lng, last_accuracy, last_at, created_by)
  on public.ie_deliveries to authenticated;

revoke execute on function public.ie_delivery_token_hash(text), public.ie_delivery_json(public.ie_deliveries),
  public.ie_delivery_start(text, text), public.ie_delivery_stop(text), public.ie_courier_view(text),
  public.ie_courier_ping(text, double precision, double precision, real), public.ie_courier_finish(text),
  public.ie_track_delivery(text, text) from public, anon, authenticated;
grant execute on function public.ie_courier_view(text),
  public.ie_courier_ping(text, double precision, double precision, real), public.ie_courier_finish(text),
  public.ie_track_delivery(text, text) to anon, authenticated;
grant execute on function public.ie_delivery_start(text, text), public.ie_delivery_stop(text) to authenticated;
