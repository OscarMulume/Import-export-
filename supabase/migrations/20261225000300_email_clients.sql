-- =============================================================================
-- Import-Export : vérification par e-mail pour les comptes clients.
-- -----------------------------------------------------------------------------
-- * Le compte reste le numéro de téléphone. Une fois connecté, le client peut lier
--   une adresse e-mail : il reçoit un code par e-mail et le tape pour la confirmer.
-- * Ensuite, à la connexion, il peut choisir de recevoir son code par e-mail plutôt
--   que par SMS. Le code part uniquement vers l'adresse déjà confirmée sur ce numéro :
--   personne ne peut se faire envoyer le code d'un autre client sur sa propre adresse.
-- * L'e-mail coûte bien moins cher qu'un SMS (offres gratuites chez Brevo ou Resend).
-- * Les codes et les e-mails restent fermés au navigateur ; seules les fonctions
--   ci-dessous y touchent. Les codes d'e-mail sont créés par la fonction Edge
--   « customer-code » (rôle service), jamais depuis le site.
-- Rejouable sans erreur. À appliquer APRÈS 20261225000100_comptes_clients.sql.
-- =============================================================================

alter table public.ie_customer_codes add column if not exists purpose text not null default 'login';
alter table public.ie_customer_codes add column if not exists email text;
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'ie_customer_codes_purpose_check'
  ) then
    alter table public.ie_customer_codes
      add constraint ie_customer_codes_purpose_check check (purpose in ('login', 'email_link'));
  end if;
end;
$$;

create table if not exists public.ie_customer_emails (
  phone_key text primary key check (char_length(phone_key) between 8 and 9),
  email text not null check (char_length(email) between 6 and 254),
  verified_at timestamptz not null default now()
);

-- Adresse nettoyée (minuscules, sans espaces) ou chaîne vide si elle n'a pas la forme d'un e-mail.
create or replace function public.ie_customer_clean_email(p_email text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when lower(btrim(coalesce(p_email, ''))) ~ '^[a-z0-9._%+''-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$'
      and char_length(btrim(p_email)) between 6 and 254
    then lower(btrim(p_email))
    else ''
  end;
$$;

-- Crée un code à 6 chiffres pour un numéro. Même limite que la connexion : 3 codes par heure et par
-- numéro, tous usages confondus, pour qu'on ne puisse pas inonder une boîte ni un téléphone.
create or replace function public.ie_customer_new_code(p_phone_key text, p_purpose text, p_email text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text;
  v_recent integer;
begin
  select count(*) into v_recent from public.ie_customer_codes c
  where c.phone_key = p_phone_key and c.created_at > now() - interval '1 hour';
  if v_recent >= 3 then
    raise exception 'TOO_MANY_CODES' using errcode = '22023';
  end if;

  -- Un seul code valable à la fois pour chaque usage.
  update public.ie_customer_codes set used_at = now()
  where phone_key = p_phone_key and used_at is null and purpose = p_purpose;

  v_code := lpad((abs(('x' || substr(replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::integer) % 1000000)::text, 6, '0');
  insert into public.ie_customer_codes (phone_key, code_hash, expires_at, purpose, email)
  values (p_phone_key, public.ie_customer_hash(p_phone_key || ':' || p_purpose || ':' || v_code),
          now() + interval '10 minutes', p_purpose, p_email);
  return v_code;
end;
$$;

-- Code de connexion par SMS (même signature qu'avant).
create or replace function public.ie_customer_issue_code(p_phone text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone text := public.ie_phone_key(p_phone);
begin
  if char_length(v_phone) < 8 then
    raise exception 'INVALID_PHONE' using errcode = '22023';
  end if;
  return public.ie_customer_new_code(v_phone, 'login', null);
end;
$$;

-- Code de connexion par e-mail : seulement vers l'adresse confirmée de ce numéro.
-- Renvoie { code, email } à la fonction Edge, qui envoie l'e-mail.
create or replace function public.ie_customer_issue_email_code(p_phone text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone text := public.ie_phone_key(p_phone);
  v_email text;
begin
  if char_length(v_phone) < 8 then
    raise exception 'INVALID_PHONE' using errcode = '22023';
  end if;
  select e.email into v_email from public.ie_customer_emails e where e.phone_key = v_phone;
  if v_email is null then
    raise exception 'NO_EMAIL' using errcode = '22023';
  end if;
  return jsonb_build_object('code', public.ie_customer_new_code(v_phone, 'login', v_email), 'email', v_email);
end;
$$;

-- Client connecté : code pour confirmer une nouvelle adresse e-mail.
create or replace function public.ie_customer_issue_link_code(p_token text, p_email text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone text := public.ie_customer_phone(p_token);
  v_email text := public.ie_customer_clean_email(p_email);
begin
  if v_email = '' then
    raise exception 'INVALID_EMAIL' using errcode = '22023';
  end if;
  return public.ie_customer_new_code(v_phone, 'email_link', v_email);
end;
$$;

-- Vérifie un code (partagé par la connexion et la confirmation d'e-mail). Renvoie la ligne du code
-- validé, ou null après une erreur comptée. Lève CODE_EXPIRED ou CODE_LOCKED.
create or replace function public.ie_customer_check_code(p_phone_key text, p_purpose text, p_code text)
returns public.ie_customer_codes
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.ie_customer_codes;
begin
  select * into v_row from public.ie_customer_codes c
  where c.phone_key = p_phone_key and c.purpose = p_purpose
    and c.used_at is null and c.expires_at > now()
  order by c.created_at desc
  limit 1
  for update;

  if v_row.id is null then
    raise exception 'CODE_EXPIRED' using errcode = '22023';
  end if;
  if v_row.attempts >= 5 then
    raise exception 'CODE_LOCKED' using errcode = '22023';
  end if;
  if v_row.code_hash <> public.ie_customer_hash(p_phone_key || ':' || p_purpose || ':' || p_code) then
    update public.ie_customer_codes set attempts = attempts + 1 where id = v_row.id;
    v_row.attempts := v_row.attempts + 1;
    v_row.used_at := null;
    v_row.id := null;
    return v_row;
  end if;
  update public.ie_customer_codes set used_at = now() where id = v_row.id;
  return v_row;
end;
$$;

-- Connexion : n'accepte que les codes de connexion (un code de confirmation d'e-mail n'ouvre rien).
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
  v_row := public.ie_customer_check_code(v_phone, 'login', p_code);
  if v_row.id is null then
    return jsonb_build_object('error', 'INVALID_CODE', 'attemptsLeft', greatest(0, 5 - v_row.attempts));
  end if;

  delete from public.ie_customer_sessions where phone_key = v_phone and expires_at <= now();
  v_token := replace(pg_catalog.gen_random_uuid()::text || pg_catalog.gen_random_uuid()::text, '-', '');
  insert into public.ie_customer_sessions (token_hash, phone_key, expires_at)
  values (public.ie_customer_hash(v_token), v_phone, v_expires);

  return jsonb_build_object('token', v_token, 'phoneKey', v_phone, 'expiresAt', v_expires);
end;
$$;

-- Confirmation de l'e-mail par le client connecté.
create or replace function public.ie_customer_confirm_email(p_token text, p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone text := public.ie_customer_phone(p_token);
  v_row public.ie_customer_codes;
begin
  if coalesce(p_code, '') !~ '^\d{6}$' then
    raise exception 'INVALID_CODE' using errcode = '22023';
  end if;
  v_row := public.ie_customer_check_code(v_phone, 'email_link', p_code);
  if v_row.id is null then
    return jsonb_build_object('error', 'INVALID_CODE', 'attemptsLeft', greatest(0, 5 - v_row.attempts));
  end if;
  insert into public.ie_customer_emails (phone_key, email, verified_at)
  values (v_phone, v_row.email, now())
  on conflict (phone_key) do update set email = excluded.email, verified_at = excluded.verified_at;
  return jsonb_build_object('email', v_row.email);
end;
$$;

create or replace function public.ie_customer_remove_email(p_token text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.ie_customer_emails where phone_key = public.ie_customer_phone(p_token);
$$;

-- Espace du client : ajoute l'e-mail confirmé.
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
    'email', (select e.email from public.ie_customer_emails e where e.phone_key = v_phone),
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

-- Sécurité : table fermée, fonctions au plus juste.
alter table public.ie_customer_emails enable row level security;
revoke all on public.ie_customer_emails from anon, authenticated;

revoke execute on function public.ie_customer_clean_email(text), public.ie_customer_new_code(text, text, text),
  public.ie_customer_check_code(text, text, text), public.ie_customer_issue_code(text),
  public.ie_customer_issue_email_code(text), public.ie_customer_issue_link_code(text, text)
  from public, anon, authenticated;
grant execute on function public.ie_customer_issue_code(text), public.ie_customer_issue_email_code(text),
  public.ie_customer_issue_link_code(text, text) to service_role;
revoke execute on function public.ie_customer_verify_code(text, text), public.ie_customer_confirm_email(text, text),
  public.ie_customer_remove_email(text), public.ie_customer_account(text) from public;
grant execute on function public.ie_customer_verify_code(text, text), public.ie_customer_confirm_email(text, text),
  public.ie_customer_remove_email(text), public.ie_customer_account(text) to anon, authenticated;

-- Vérification après application (les deux doivent renvoyer false) :
-- select has_function_privilege('anon', 'public.ie_customer_issue_email_code(text)', 'execute');
-- select has_function_privilege('anon', 'public.ie_customer_issue_link_code(text, text)', 'execute');
