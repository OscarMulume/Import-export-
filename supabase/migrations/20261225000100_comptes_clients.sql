-- =============================================================================
-- Import-Export — comptes clients sans mot de passe (connexion par code reçu par SMS ou WhatsApp)
-- Mission 2, point 2 du prompt « niveau pro » du 24/12/2026.
-- À appliquer seulement avec l'accord d'Oscar (carte de validation Supabase). Additif et rejouable.
-- -----------------------------------------------------------------------------
-- * Le compte, c'est le numéro de téléphone : le client reçoit un code à 6 chiffres, le tape, et retrouve
--   toutes ses commandes passées avec ce numéro (sur n'importe quel téléphone) et ses adresses enregistrées.
-- * La commande sans compte reste possible, exactement comme avant.
-- * Le code est créé SEULEMENT par la fonction Edge `customer-code` (rôle service), qui l'envoie par SMS ou
--   WhatsApp. Un visiteur ne peut jamais obtenir un code depuis le navigateur. Tant qu'aucun fournisseur
--   n'est choisi (variable SMS_PROVIDER et EMAIL_PROVIDER absentes, voir 20261225000300), la fonction Edge refuse : la connexion par code
--   reste fermée en ligne, rien n'est envoyé.
-- * Code valable 10 minutes, 5 essais au plus, 3 codes par numéro et par heure.
-- * La base ne garde que l'empreinte du code et du jeton de session (sha256), jamais leur valeur.
-- * Session de 30 jours, révocable (« Se déconnecter »). Tables fermées : tout passe par des fonctions.
-- =============================================================================

create table if not exists public.ie_customer_codes (
  id uuid primary key default gen_random_uuid(),
  phone_key text not null check (char_length(phone_key) between 8 and 9),
  code_hash text not null,
  attempts integer not null default 0,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists ie_customer_codes_phone_idx on public.ie_customer_codes (phone_key, created_at desc);

create table if not exists public.ie_customer_sessions (
  token_hash text primary key,
  phone_key text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists ie_customer_sessions_phone_idx on public.ie_customer_sessions (phone_key);

create table if not exists public.ie_customer_addresses (
  id uuid primary key default gen_random_uuid(),
  phone_key text not null,
  label text not null check (char_length(btrim(label)) between 1 and 40),
  commune text not null,
  address text not null check (char_length(btrim(address)) between 5 and 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ie_customer_addresses_phone_idx on public.ie_customer_addresses (phone_key, created_at);

create or replace function public.ie_customer_hash(p_value text)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(pg_catalog.sha256(convert_to(coalesce(p_value, ''), 'UTF8')), 'hex');
$$;

-- Numéro de la session, ou erreur si le jeton est faux ou expiré.
create or replace function public.ie_customer_phone(p_token text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_phone text;
begin
  if char_length(coalesce(p_token, '')) < 32 then
    raise exception 'SESSION_EXPIRED' using errcode = '28000';
  end if;
  select s.phone_key into v_phone
  from public.ie_customer_sessions s
  where s.token_hash = public.ie_customer_hash(p_token) and s.expires_at > now();
  if v_phone is null then
    raise exception 'SESSION_EXPIRED' using errcode = '28000';
  end if;
  return v_phone;
end;
$$;

-- Crée un code (appelée seulement par la fonction Edge qui l'envoie). Renvoie le code en clair à l'appelant.
create or replace function public.ie_customer_issue_code(p_phone text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone text := public.ie_phone_key(p_phone);
  v_code text;
  v_recent integer;
begin
  if char_length(v_phone) < 8 then
    raise exception 'INVALID_PHONE' using errcode = '22023';
  end if;
  select count(*) into v_recent from public.ie_customer_codes c
  where c.phone_key = v_phone and c.created_at > now() - interval '1 hour';
  if v_recent >= 3 then
    raise exception 'TOO_MANY_CODES' using errcode = '22023';
  end if;

  -- Un seul code valable à la fois.
  update public.ie_customer_codes set used_at = now()
  where phone_key = v_phone and used_at is null;

  v_code := lpad((abs(('x' || substr(replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::integer) % 1000000)::text, 6, '0');
  insert into public.ie_customer_codes (phone_key, code_hash, expires_at)
  values (v_phone, public.ie_customer_hash(v_phone || ':' || v_code), now() + interval '10 minutes');
  return v_code;
end;
$$;

-- Le client tape le code : il reçoit un jeton de session (gardé dans son navigateur).
create or replace function public.ie_customer_verify_code(p_phone text, p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone text := public.ie_phone_key(p_phone);
  v_row public.ie_customer_codes;
  v_token text;
  v_expires timestamptz := now() + interval '30 days';
begin
  if char_length(v_phone) < 8 or coalesce(p_code, '') !~ '^\d{6}$' then
    raise exception 'INVALID_CODE' using errcode = '22023';
  end if;

  select * into v_row from public.ie_customer_codes c
  where c.phone_key = v_phone and c.used_at is null and c.expires_at > now()
  order by c.created_at desc
  limit 1
  for update;

  if v_row.id is null then
    raise exception 'CODE_EXPIRED' using errcode = '22023';
  end if;
  if v_row.attempts >= 5 then
    raise exception 'CODE_LOCKED' using errcode = '22023';
  end if;
  if v_row.code_hash <> public.ie_customer_hash(v_phone || ':' || p_code) then
    update public.ie_customer_codes set attempts = attempts + 1 where id = v_row.id;
    return jsonb_build_object('error', 'INVALID_CODE', 'attemptsLeft', greatest(0, 4 - v_row.attempts));
  end if;

  update public.ie_customer_codes set used_at = now() where id = v_row.id;
  delete from public.ie_customer_sessions where phone_key = v_phone and expires_at <= now();
  v_token := replace(pg_catalog.gen_random_uuid()::text || pg_catalog.gen_random_uuid()::text, '-', '');
  insert into public.ie_customer_sessions (token_hash, phone_key, expires_at)
  values (public.ie_customer_hash(v_token), v_phone, v_expires);

  return jsonb_build_object('token', v_token, 'phoneKey', v_phone, 'expiresAt', v_expires);
end;
$$;

-- Espace du client connecté : ses commandes (tous appareils) et ses adresses.
create or replace function public.ie_customer_account(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_phone text := public.ie_customer_phone(p_token);
begin
  return jsonb_build_object(
    'phoneKey', v_phone,
    'orders', coalesce((
      select jsonb_agg(public.ie_order_json(o.id) order by o.created_at desc)
      from (
        select o.id, o.created_at from public.ie_orders o
        where public.ie_phone_key(o.customer_phone) = v_phone
        order by o.created_at desc
        limit 50
      ) o
    ), '[]'::jsonb),
    'addresses', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'label', a.label, 'commune', a.commune, 'address', a.address)
                       order by a.created_at)
      from public.ie_customer_addresses a
      where a.phone_key = v_phone
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.ie_customer_save_address(
  p_token text,
  p_id uuid,
  p_label text,
  p_commune text,
  p_address text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone text := public.ie_customer_phone(p_token);
  v_label text := btrim(coalesce(p_label, ''));
  v_commune text := btrim(coalesce(p_commune, ''));
  v_address text := btrim(coalesce(p_address, ''));
  v_row public.ie_customer_addresses;
begin
  if char_length(v_label) not between 1 and 40 then
    raise exception 'INVALID_LABEL' using errcode = '22023';
  end if;
  if char_length(v_address) not between 5 and 300 then
    raise exception 'INVALID_ADDRESS' using errcode = '22023';
  end if;
  if not exists (select 1 from public.ie_delivery_zones z where z.active and v_commune = any (z.communes)) then
    raise exception 'UNKNOWN_COMMUNE' using errcode = '22023';
  end if;

  if p_id is null then
    if (select count(*) from public.ie_customer_addresses a where a.phone_key = v_phone) >= 5 then
      raise exception 'TOO_MANY_ADDRESSES' using errcode = '22023';
    end if;
    insert into public.ie_customer_addresses (phone_key, label, commune, address)
    values (v_phone, v_label, v_commune, v_address)
    returning * into v_row;
  else
    update public.ie_customer_addresses
    set label = v_label, commune = v_commune, address = v_address, updated_at = now()
    where id = p_id and phone_key = v_phone
    returning * into v_row;
    if v_row.id is null then
      raise exception 'ADDRESS_NOT_FOUND' using errcode = '22023';
    end if;
  end if;

  return jsonb_build_object('id', v_row.id, 'label', v_row.label, 'commune', v_row.commune, 'address', v_row.address);
end;
$$;

create or replace function public.ie_customer_delete_address(p_token text, p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone text := public.ie_customer_phone(p_token);
begin
  delete from public.ie_customer_addresses where id = p_id and phone_key = v_phone;
end;
$$;

create or replace function public.ie_customer_sign_out(p_token text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.ie_customer_sessions where token_hash = public.ie_customer_hash(p_token);
$$;

-- Sécurité : tables fermées, fonctions au plus juste.
alter table public.ie_customer_codes enable row level security;
alter table public.ie_customer_sessions enable row level security;
alter table public.ie_customer_addresses enable row level security;
revoke all on public.ie_customer_codes, public.ie_customer_sessions, public.ie_customer_addresses
  from anon, authenticated;

revoke execute on function public.ie_customer_hash(text), public.ie_customer_phone(text),
  public.ie_customer_issue_code(text) from public, anon, authenticated;
grant execute on function public.ie_customer_issue_code(text) to service_role;
revoke execute on function public.ie_customer_verify_code(text, text), public.ie_customer_account(text),
  public.ie_customer_save_address(text, uuid, text, text, text), public.ie_customer_delete_address(text, uuid),
  public.ie_customer_sign_out(text) from public;
grant execute on function public.ie_customer_verify_code(text, text), public.ie_customer_account(text),
  public.ie_customer_save_address(text, uuid, text, text, text), public.ie_customer_delete_address(text, uuid),
  public.ie_customer_sign_out(text) to anon, authenticated;

-- Vérification après application (doit renvoyer false : un visiteur ne peut pas créer de code) :
-- select has_function_privilege('anon', 'public.ie_customer_issue_code(text)', 'execute');
