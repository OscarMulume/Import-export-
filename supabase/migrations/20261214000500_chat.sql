-- =============================================================================
-- Import-Export — chat entre les clients et la boutique
-- -----------------------------------------------------------------------------
-- Un client ouvre une discussion depuis le site (nom, téléphone, premier message).
-- Il reçoit un jeton secret, gardé dans son navigateur : c'est lui seul qui permet
-- de relire la discussion et d'y écrire. La base ne garde que l'empreinte SHA-256
-- du jeton. Les visiteurs n'ont aucun accès direct aux tables : tout passe par
-- les fonctions ci-dessous, avec des limites contre les abus.
-- L'équipe (ie_is_admin) lit toutes les discussions et répond.
-- Rien n'est supprimé : une discussion se ferme, et se rouvre si le client réécrit.
-- =============================================================================

create table if not exists public.ie_chat_threads (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  customer_name text not null check (char_length(customer_name) between 2 and 120),
  customer_phone text not null check (char_length(customer_phone) between 8 and 40),
  status text not null default 'open' check (status in ('open', 'closed')),
  shop_unread integer not null default 0 check (shop_unread >= 0),
  customer_unread integer not null default 0 check (customer_unread >= 0),
  last_message_at timestamptz not null default now(),
  last_preview text not null default '' check (char_length(last_preview) <= 140),
  created_at timestamptz not null default now()
);

create index if not exists ie_chat_threads_last_idx on public.ie_chat_threads (last_message_at desc);

create table if not exists public.ie_chat_messages (
  id bigint generated always as identity primary key,
  thread_id uuid not null references public.ie_chat_threads(id) on delete cascade,
  sender text not null check (sender in ('customer', 'shop')),
  body text not null check (char_length(body) between 1 and 1000),
  author text,
  created_at timestamptz not null default now()
);

create index if not exists ie_chat_messages_thread_idx on public.ie_chat_messages (thread_id, id);

create or replace function public.ie_chat_token_hash(p_token text)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(pg_catalog.sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex');
$$;

create or replace function public.ie_chat_message_json(m public.ie_chat_messages)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', m.id::text,
    'threadId', m.thread_id,
    'sender', m.sender,
    'body', m.body,
    'createdAt', m.created_at
  );
$$;

create or replace function public.ie_chat_thread_json(t public.ie_chat_threads)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', t.id,
    'customerName', t.customer_name,
    'customerPhone', t.customer_phone,
    'status', t.status,
    'shopUnread', t.shop_unread,
    'customerUnread', t.customer_unread,
    'lastMessageAt', t.last_message_at,
    'lastPreview', t.last_preview,
    'createdAt', t.created_at
  );
$$;

-- Le client voit sa discussion et ses 200 derniers messages ; ses non-lus repassent à zéro.
create or replace function public.ie_chat_customer(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_thread public.ie_chat_threads;
begin
  if char_length(coalesce(p_token, '')) < 32 then
    return null;
  end if;
  update public.ie_chat_threads set customer_unread = 0
  where token_hash = public.ie_chat_token_hash(p_token)
  returning * into v_thread;
  if v_thread.id is null then
    return null;
  end if;
  return jsonb_build_object(
    'thread', public.ie_chat_thread_json(v_thread),
    'messages', coalesce((
      select jsonb_agg(public.ie_chat_message_json(m) order by m.id)
      from (
        select * from public.ie_chat_messages
        where thread_id = v_thread.id
        order by id desc
        limit 200
      ) m
    ), '[]'::jsonb)
  );
end;
$$;

-- Ouvrir une discussion. Le jeton n'est renvoyé qu'une fois, ici.
create or replace function public.ie_chat_open(p_name text, p_phone text, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_phone text := btrim(coalesce(p_phone, ''));
  v_body text := btrim(coalesce(p_body, ''));
  v_digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_token text;
  v_thread_id uuid;
begin
  if char_length(v_name) not between 2 and 120 then
    raise exception 'INVALID_NAME' using errcode = '22023';
  end if;
  if v_phone !~ '^[+]?[0-9\s().-]+$' or char_length(v_digits) not between 8 and 15 then
    raise exception 'INVALID_PHONE' using errcode = '22023';
  end if;
  if char_length(v_body) not between 1 and 1000 then
    raise exception 'INVALID_MESSAGE' using errcode = '22023';
  end if;
  -- Limites : 3 discussions par numéro et par heure, 60 nouvelles discussions par heure en tout.
  if (select count(*) from public.ie_chat_threads
      where public.ie_phone_key(customer_phone) = public.ie_phone_key(v_phone)
        and created_at > now() - interval '1 hour') >= 3
     or (select count(*) from public.ie_chat_threads
      where created_at > now() - interval '1 hour') >= 60 then
    raise exception 'TOO_MANY_MESSAGES' using errcode = '22023';
  end if;

  v_token := replace(pg_catalog.gen_random_uuid()::text || pg_catalog.gen_random_uuid()::text, '-', '');
  insert into public.ie_chat_threads (token_hash, customer_name, customer_phone, shop_unread, last_preview)
  values (public.ie_chat_token_hash(v_token), v_name, v_phone, 1, left(v_body, 140))
  returning id into v_thread_id;
  insert into public.ie_chat_messages (thread_id, sender, body) values (v_thread_id, 'customer', v_body);

  return jsonb_build_object('token', v_token) || public.ie_chat_customer(v_token);
end;
$$;

-- Le client écrit dans sa discussion (20 messages par 10 minutes au plus).
create or replace function public.ie_chat_customer_send(p_token text, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_body text := btrim(coalesce(p_body, ''));
  v_thread public.ie_chat_threads;
  v_message public.ie_chat_messages;
begin
  if char_length(v_body) not between 1 and 1000 then
    raise exception 'INVALID_MESSAGE' using errcode = '22023';
  end if;
  select * into v_thread from public.ie_chat_threads
  where token_hash = public.ie_chat_token_hash(p_token) and char_length(coalesce(p_token, '')) >= 32
  for update;
  if v_thread.id is null then
    raise exception 'NOT_FOUND' using errcode = '22023';
  end if;
  if (select count(*) from public.ie_chat_messages
      where thread_id = v_thread.id and sender = 'customer'
        and created_at > now() - interval '10 minutes') >= 20 then
    raise exception 'TOO_MANY_MESSAGES' using errcode = '22023';
  end if;

  insert into public.ie_chat_messages (thread_id, sender, body)
  values (v_thread.id, 'customer', v_body)
  returning * into v_message;
  update public.ie_chat_threads set
    status = 'open',
    shop_unread = shop_unread + 1,
    last_message_at = v_message.created_at,
    last_preview = left(v_body, 140)
  where id = v_thread.id;
  return public.ie_chat_message_json(v_message);
end;
$$;

-- L'équipe répond.
create or replace function public.ie_chat_reply(p_thread_id uuid, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_body text := btrim(coalesce(p_body, ''));
  v_message public.ie_chat_messages;
begin
  if not public.ie_is_admin() then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if char_length(v_body) not between 1 and 1000 then
    raise exception 'INVALID_MESSAGE' using errcode = '22023';
  end if;
  if not exists (select 1 from public.ie_chat_threads where id = p_thread_id) then
    raise exception 'NOT_FOUND' using errcode = '22023';
  end if;
  insert into public.ie_chat_messages (thread_id, sender, body, author)
  values (p_thread_id, 'shop', v_body, auth.jwt() ->> 'email')
  returning * into v_message;
  update public.ie_chat_threads set
    customer_unread = customer_unread + 1,
    shop_unread = 0,
    last_message_at = v_message.created_at,
    last_preview = left(v_body, 140)
  where id = p_thread_id;
  return public.ie_chat_message_json(v_message);
end;
$$;

-- L'équipe ouvre une discussion (non-lus à zéro) ou la ferme / la rouvre.
create or replace function public.ie_chat_mark_read(p_thread_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.ie_is_admin() then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  update public.ie_chat_threads set shop_unread = 0 where id = p_thread_id;
end;
$$;

create or replace function public.ie_chat_set_status(p_thread_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.ie_is_admin() then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if p_status not in ('open', 'closed') then
    raise exception 'INVALID_STATUS' using errcode = '22023';
  end if;
  update public.ie_chat_threads set status = p_status where id = p_thread_id;
end;
$$;

alter table public.ie_chat_threads enable row level security;
alter table public.ie_chat_messages enable row level security;

drop policy if exists ie_chat_threads_admin on public.ie_chat_threads;
create policy ie_chat_threads_admin on public.ie_chat_threads for select to authenticated
  using (public.ie_is_admin());
drop policy if exists ie_chat_messages_admin on public.ie_chat_messages;
create policy ie_chat_messages_admin on public.ie_chat_messages for select to authenticated
  using (public.ie_is_admin());

-- Lecture seule pour l'équipe, sans l'empreinte du jeton ; aucune écriture directe.
revoke all on public.ie_chat_threads, public.ie_chat_messages from anon, authenticated;
grant select (id, customer_name, customer_phone, status, shop_unread, customer_unread,
  last_message_at, last_preview, created_at) on public.ie_chat_threads to authenticated;
grant select on public.ie_chat_messages to authenticated;

revoke execute on function public.ie_chat_token_hash(text),
  public.ie_chat_message_json(public.ie_chat_messages),
  public.ie_chat_thread_json(public.ie_chat_threads),
  public.ie_chat_customer(text), public.ie_chat_open(text, text, text),
  public.ie_chat_customer_send(text, text), public.ie_chat_reply(uuid, text),
  public.ie_chat_mark_read(uuid), public.ie_chat_set_status(uuid, text)
  from public, anon, authenticated;
grant execute on function public.ie_chat_customer(text), public.ie_chat_open(text, text, text),
  public.ie_chat_customer_send(text, text) to anon, authenticated;
grant execute on function public.ie_chat_reply(uuid, text), public.ie_chat_mark_read(uuid),
  public.ie_chat_set_status(uuid, text) to authenticated;
