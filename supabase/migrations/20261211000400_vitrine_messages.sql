-- Vitrine et échanges fournisseurs (Import-Export)
--
-- 1) ie_promo_slides : le carrousel « meilleurs produits » de la page d'accueil.
--    Le visiteur lit seulement les affiches actives ; l'équipe d'administration
--    les crée, les modifie, les réordonne et les retire.
-- 2) ie_supplier_messages : journal des échanges avec chaque fournisseur
--    (WhatsApp, WeChat, e-mail, appel). Rien n'est envoyé depuis la base :
--    l'administrateur note ce qu'il a écrit ou reçu. L'envoi direct viendra
--    avec la messagerie intégrée. Aucune suppression : c'est un historique.
--
-- Idempotente : peut être rejouée sans effet de bord.

create table if not exists public.ie_promo_slides (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 2 and 80),
  subtitle text not null default '' check (char_length(subtitle) <= 160),
  image_url text check (image_url is null or char_length(image_url) <= 500),
  product_id uuid references public.ie_products(id) on delete set null,
  position integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists ie_promo_slides_touch on public.ie_promo_slides;
create trigger ie_promo_slides_touch before update on public.ie_promo_slides
  for each row execute function public.ie_touch_updated_at();

create table if not exists public.ie_supplier_messages (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.ie_suppliers(id) on delete cascade,
  direction text not null check (direction in ('out', 'in')),
  channel text not null check (channel in ('whatsapp', 'wechat', 'email', 'phone', 'other')),
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  created_by text,
  created_at timestamptz not null default now()
);

create index if not exists ie_supplier_messages_supplier on public.ie_supplier_messages (supplier_id, created_at);

-- L'auteur est toujours l'adresse de la session, jamais une valeur du navigateur.
create or replace function public.ie_stamp_supplier_message()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.created_by := nullif(coalesce(auth.jwt() ->> 'email', ''), '');
  new.created_at := now();
  return new;
end;
$$;

drop trigger if exists ie_supplier_messages_stamp on public.ie_supplier_messages;
create trigger ie_supplier_messages_stamp before insert on public.ie_supplier_messages
  for each row execute function public.ie_stamp_supplier_message();

alter table public.ie_promo_slides enable row level security;
alter table public.ie_supplier_messages enable row level security;

drop policy if exists ie_promo_slides_read on public.ie_promo_slides;
create policy ie_promo_slides_read on public.ie_promo_slides for select to anon, authenticated
  using (active or public.ie_is_admin());
drop policy if exists ie_promo_slides_insert on public.ie_promo_slides;
create policy ie_promo_slides_insert on public.ie_promo_slides for insert to authenticated
  with check (public.ie_is_admin());
drop policy if exists ie_promo_slides_update on public.ie_promo_slides;
create policy ie_promo_slides_update on public.ie_promo_slides for update to authenticated
  using (public.ie_is_admin()) with check (public.ie_is_admin());
drop policy if exists ie_promo_slides_delete on public.ie_promo_slides;
create policy ie_promo_slides_delete on public.ie_promo_slides for delete to authenticated
  using (public.ie_is_admin());

drop policy if exists ie_supplier_messages_read on public.ie_supplier_messages;
create policy ie_supplier_messages_read on public.ie_supplier_messages for select to authenticated
  using (public.ie_is_admin());
drop policy if exists ie_supplier_messages_insert on public.ie_supplier_messages;
create policy ie_supplier_messages_insert on public.ie_supplier_messages for insert to authenticated
  with check (public.ie_is_admin());

revoke all on public.ie_promo_slides, public.ie_supplier_messages from anon, authenticated;
grant select on public.ie_promo_slides to anon, authenticated;
grant insert (title, subtitle, image_url, product_id, position, active),
  update (title, subtitle, image_url, product_id, position, active),
  delete on public.ie_promo_slides to authenticated;
grant select on public.ie_supplier_messages to authenticated;
grant insert (supplier_id, direction, channel, body) on public.ie_supplier_messages to authenticated;

revoke execute on function public.ie_stamp_supplier_message() from public, anon, authenticated;
