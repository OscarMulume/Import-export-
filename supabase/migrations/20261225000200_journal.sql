-- =============================================================================
-- Import-Export — journal des actions (traçabilité), demande d'Oscar du 25/12/2026
-- À appliquer seulement avec l'accord d'Oscar (carte de validation Supabase). Additif et rejouable.
-- -----------------------------------------------------------------------------
-- * Chaque changement dans l'administration est écrit dans ie_audit_log : qui (adresse du compte),
--   quand, quoi (table, ligne) et les champs changés (avant → après).
-- * Tables suivies : produits, variantes, réglages, zones de livraison, équipe, affiches, fournisseurs,
--   achats, et le statut des commandes (pas les données personnelles des clients).
-- * Les connexions de l'équipe sont aussi notées (ie_log_admin_sign_in, appelée après la connexion).
-- * Journal en ajout seul : personne ne peut le modifier ni l'effacer, même le propriétaire.
--   Seul le propriétaire le lit.
-- =============================================================================

create table if not exists public.ie_audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor text not null,
  action text not null check (action in ('insert', 'update', 'delete', 'sign_in')),
  entity text not null,
  entity_id text,
  changes jsonb not null default '{}'::jsonb
);
create index if not exists ie_audit_log_at_idx on public.ie_audit_log (at desc);
create index if not exists ie_audit_log_entity_idx on public.ie_audit_log (entity, entity_id);

-- Qui agit : l'adresse du compte connecté, « client » pour un visiteur, « automatique » pour la base.
create or replace function public.ie_audit_actor()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    nullif(auth.jwt() ->> 'email', ''),
    case when current_user in ('anon', 'authenticated') then 'client' else 'automatique' end
  );
$$;

-- Déclencheur commun. TG_ARGV[0] : champs suivis séparés par des virgules, ou « * » pour tous.
-- Les champs techniques (dates de mise à jour) ne sont jamais notés.
create or replace function public.ie_audit_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) else '{}'::jsonb end;
  v_new jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) else '{}'::jsonb end;
  v_fields text[] := string_to_array(coalesce(tg_argv[0], '*'), ',');
  v_changes jsonb := '{}'::jsonb;
  v_key text;
  v_id text;
begin
  for v_key in select jsonb_object_keys(v_old || v_new) loop
    continue when v_key in ('updated_at', 'created_at');
    continue when v_fields <> array['*'] and not (v_key = any (v_fields));
    if (v_old -> v_key) is distinct from (v_new -> v_key) then
      v_changes := v_changes || jsonb_build_object(v_key, jsonb_build_object(
        'avant', case when tg_op = 'INSERT' then null else left((v_old -> v_key)::text, 200) end,
        'apres', case when tg_op = 'DELETE' then null else left((v_new -> v_key)::text, 200) end
      ));
    end if;
  end loop;

  if tg_op = 'UPDATE' and v_changes = '{}'::jsonb then
    return null;
  end if;

  v_id := coalesce(v_new ->> 'reference', v_old ->> 'reference', v_new ->> 'id', v_old ->> 'id',
                   v_new ->> 'email', v_old ->> 'email');
  insert into public.ie_audit_log (actor, action, entity, entity_id, changes)
  values (public.ie_audit_actor(), lower(tg_op), tg_table_name, v_id, v_changes);
  return null;
end;
$$;

do $$
declare
  v_item record;
begin
  for v_item in
    select * from (values
      ('ie_products', '*'),
      ('ie_product_variants', '*'),
      ('ie_settings', '*'),
      ('ie_delivery_zones', '*'),
      ('ie_admins', '*'),
      ('ie_promo_slides', '*'),
      ('ie_suppliers', '*'),
      ('ie_purchases', 'status,supplier_id,supplier_name,transport_mode,expected_at'),
      ('ie_orders', 'status,admin_note')
    ) as t(tbl, fields)
  loop
    if to_regclass('public.' || v_item.tbl) is null then
      continue;
    end if;
    execute format('drop trigger if exists ie_audit on public.%I', v_item.tbl);
    -- Une commande passée par un client n'est pas notée (données personnelles) : seulement ses changements.
    if v_item.tbl = 'ie_orders' then
      execute format(
        'create trigger ie_audit after update on public.%I for each row execute function public.ie_audit_row(%L)',
        v_item.tbl, v_item.fields);
    else
      execute format(
        'create trigger ie_audit after insert or update or delete on public.%I for each row execute function public.ie_audit_row(%L)',
        v_item.tbl, v_item.fields);
    end if;
  end loop;
end;
$$;

-- Connexion d'un membre de l'équipe (appelée par l'écran après une connexion réussie).
create or replace function public.ie_log_admin_sign_in()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.ie_is_admin() then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  -- Une seule ligne par membre et par tranche de 10 minutes (pas de remplissage par rafraîchissement).
  if exists (
    select 1 from public.ie_audit_log l
    where l.action = 'sign_in' and l.actor = public.ie_audit_actor() and l.at > now() - interval '10 minutes'
  ) then
    return;
  end if;
  insert into public.ie_audit_log (actor, action, entity, changes)
  values (public.ie_audit_actor(), 'sign_in', 'administration', '{}'::jsonb);
end;
$$;

-- Lecture : le propriétaire seul. Aucune écriture directe.
alter table public.ie_audit_log enable row level security;
drop policy if exists ie_audit_log_owner on public.ie_audit_log;
create policy ie_audit_log_owner on public.ie_audit_log for select to authenticated using (public.ie_is_owner());
revoke all on public.ie_audit_log from anon, authenticated;
grant select on public.ie_audit_log to authenticated;

revoke execute on function public.ie_audit_actor(), public.ie_audit_row() from public, anon, authenticated;
revoke execute on function public.ie_log_admin_sign_in() from public, anon;
grant execute on function public.ie_log_admin_sign_in() to authenticated;

-- Vérification après application (doit renvoyer au moins 9 déclencheurs « ie_audit ») :
-- select count(*) from pg_trigger where tgname = 'ie_audit';
