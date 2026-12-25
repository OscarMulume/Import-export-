-- =============================================================================
-- Import-Export : avis clients vérifiés et modérés.
-- -----------------------------------------------------------------------------
-- * Seul un client dont la commande est LIVRÉE peut laisser un avis, et seulement sur un
--   produit de cette commande, une fois par produit et par commande. Il prouve que c'est
--   lui avec la référence de la commande et son numéro, comme pour le suivi.
-- * Un avis arrive « en attente » : il n'est visible sur le site qu'après accord de l'équipe.
--   L'équipe peut le publier ou le masquer ; le journal note qui l'a fait.
-- * Sur le site, on montre la note, le texte, le prénom et l'initiale du nom, et la date.
--   Jamais le numéro, l'adresse ni la référence de la commande.
-- Rejouable sans erreur. À appliquer APRÈS 20261225000200_journal.sql.
-- =============================================================================

create table if not exists public.ie_reviews (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.ie_products(id) on delete cascade,
  order_id uuid not null references public.ie_orders(id) on delete cascade,
  rating integer not null check (rating between 1 and 5),
  body text not null default '' check (char_length(body) <= 1000),
  author text not null check (char_length(author) between 1 and 60),
  status text not null default 'pending' check (status in ('pending', 'published', 'hidden')),
  created_at timestamptz not null default now(),
  moderated_at timestamptz,
  unique (order_id, product_id)
);
create index if not exists ie_reviews_product_idx on public.ie_reviews (product_id, status, created_at desc);
create index if not exists ie_reviews_status_idx on public.ie_reviews (status, created_at desc);

-- « Marie Kabila » devient « Marie K. ».
create or replace function public.ie_review_author(p_name text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when array_length(regexp_split_to_array(btrim(coalesce(p_name, '')), '\s+'), 1) > 1
      then left(split_part(btrim(p_name), ' ', 1), 40) || ' '
           || upper(left((regexp_split_to_array(btrim(p_name), '\s+'))[2], 1)) || '.'
    when btrim(coalesce(p_name, '')) <> '' then left(btrim(p_name), 40)
    else 'Client'
  end;
$$;

-- Avis d'un client : commande livrée, produit de la commande, référence et numéro qui correspondent.
create or replace function public.ie_submit_review(
  p_reference text,
  p_phone text,
  p_product_id uuid,
  p_rating integer,
  p_body text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.ie_orders;
  v_body text := btrim(coalesce(p_body, ''));
  v_id uuid;
begin
  if p_rating is null or p_rating not between 1 and 5 then
    raise exception 'INVALID_RATING' using errcode = '22023';
  end if;
  if char_length(v_body) > 1000 then
    raise exception 'REVIEW_TOO_LONG' using errcode = '22023';
  end if;

  select * into v_order from public.ie_orders o
  where o.reference = upper(btrim(coalesce(p_reference, '')))
    and char_length(public.ie_phone_key(p_phone)) >= 8
    and public.ie_phone_key(o.customer_phone) = public.ie_phone_key(p_phone);
  if v_order.id is null then
    raise exception 'ORDER_NOT_FOUND' using errcode = '22023';
  end if;
  if v_order.status <> 'delivered' then
    raise exception 'NOT_DELIVERED' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.ie_order_items i where i.order_id = v_order.id and i.product_id = p_product_id
  ) then
    raise exception 'NOT_IN_ORDER' using errcode = '22023';
  end if;
  if exists (select 1 from public.ie_reviews r where r.order_id = v_order.id and r.product_id = p_product_id) then
    raise exception 'ALREADY_REVIEWED' using errcode = '22023';
  end if;

  insert into public.ie_reviews (product_id, order_id, rating, body, author)
  values (p_product_id, v_order.id, p_rating, v_body, public.ie_review_author(v_order.customer_name))
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'status', 'pending');
end;
$$;

-- Produits d'une commande livrée que le client peut encore noter.
create or replace function public.ie_reviewable_products(p_reference text, p_phone text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('productId', x.product_id, 'name', x.name) order by x.name), '[]'::jsonb)
  from (
    select distinct on (i.product_id) i.product_id, split_part(i.name, ' — ', 1) as name
    from public.ie_orders o
    join public.ie_order_items i on i.order_id = o.id
    where o.reference = upper(btrim(coalesce(p_reference, '')))
      and char_length(public.ie_phone_key(p_phone)) >= 8
      and public.ie_phone_key(o.customer_phone) = public.ie_phone_key(p_phone)
      and o.status = 'delivered'
      and i.product_id is not null
      and not exists (select 1 from public.ie_reviews r where r.order_id = o.id and r.product_id = i.product_id)
  ) x;
$$;

-- Avis publiés d'un produit (les 20 plus récents), avec la moyenne et le nombre.
create or replace function public.ie_product_reviews(p_product_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'count', (select count(*) from public.ie_reviews r where r.product_id = p_product_id and r.status = 'published'),
    'average', (select round(avg(r.rating)::numeric, 1) from public.ie_reviews r
                where r.product_id = p_product_id and r.status = 'published'),
    'reviews', coalesce((
      select jsonb_agg(jsonb_build_object('rating', r.rating, 'body', r.body, 'author', r.author, 'createdAt', r.created_at)
                       order by r.created_at desc)
      from (
        select * from public.ie_reviews r
        where r.product_id = p_product_id and r.status = 'published'
        order by r.created_at desc
        limit 20
      ) r
    ), '[]'::jsonb)
  );
$$;

-- Notes moyennes de tout le catalogue, pour les cartes produits.
create or replace function public.ie_review_summaries()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(s.product_id, jsonb_build_object('count', s.n, 'average', s.average)), '{}'::jsonb)
  from (
    select r.product_id, count(*) as n, round(avg(r.rating)::numeric, 1) as average
    from public.ie_reviews r
    where r.status = 'published'
    group by r.product_id
  ) s;
$$;

-- Modération par l'équipe.
create or replace function public.ie_moderate_review(p_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.ie_is_admin() then
    raise exception 'NOT_ADMIN' using errcode = '42501';
  end if;
  if p_status not in ('published', 'hidden', 'pending') then
    raise exception 'INVALID_STATUS' using errcode = '22023';
  end if;
  update public.ie_reviews set status = p_status, moderated_at = now() where id = p_id;
  if not found then
    raise exception 'REVIEW_NOT_FOUND' using errcode = '22023';
  end if;
end;
$$;

-- Liste pour l'équipe (sans numéro ni adresse du client).
create or replace function public.ie_admin_reviews(p_status text default null)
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
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'productId', r.product_id, 'productName', p.name, 'reference', o.reference,
      'rating', r.rating, 'body', r.body, 'author', r.author, 'status', r.status, 'createdAt', r.created_at
    ) order by r.created_at desc)
    from (
      select * from public.ie_reviews r
      where p_status is null or r.status = p_status
      order by r.created_at desc
      limit 200
    ) r
    join public.ie_products p on p.id = r.product_id
    join public.ie_orders o on o.id = r.order_id
  ), '[]'::jsonb);
end;
$$;

-- Traçabilité : qui publie ou masque un avis.
do $$
begin
  if to_regprocedure('public.ie_audit_row()') is not null then
    drop trigger if exists ie_audit on public.ie_reviews;
    create trigger ie_audit after update on public.ie_reviews
      for each row execute function public.ie_audit_row('status');
  end if;
end;
$$;

-- Sécurité : table fermée, tout passe par les fonctions.
alter table public.ie_reviews enable row level security;
revoke all on public.ie_reviews from anon, authenticated;

revoke execute on function public.ie_review_author(text) from public, anon, authenticated;
revoke execute on function public.ie_submit_review(text, text, uuid, integer, text), public.ie_reviewable_products(text, text),
  public.ie_product_reviews(uuid), public.ie_review_summaries(), public.ie_moderate_review(uuid, text),
  public.ie_admin_reviews(text) from public;
grant execute on function public.ie_submit_review(text, text, uuid, integer, text), public.ie_reviewable_products(text, text),
  public.ie_product_reviews(uuid), public.ie_review_summaries() to anon, authenticated;
grant execute on function public.ie_moderate_review(uuid, text), public.ie_admin_reviews(text) to authenticated;
