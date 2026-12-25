-- =============================================================================
-- Import-Export : envois automatiques de suivi de commande (SMS ou e-mail au client).
-- -----------------------------------------------------------------------------
-- * La fonction Edge « order-notify » envoie le message de l'étape quand un membre de
--   l'équipe le demande. Elle reste ÉTEINTE tant que le secret ORDER_NOTIFY_ENABLED n'est
--   pas mis à « oui » et qu'aucun fournisseur SMS ou e-mail n'est branché.
-- * Cette table garde une trace de chaque envoi : jamais deux fois le même message pour
--   la même étape et le même canal, même si l'on appuie deux fois.
-- * Lecture par l'équipe ; écriture seulement par la fonction Edge (rôle service).
-- Rejouable sans erreur.
-- =============================================================================

create table if not exists public.ie_order_notifications (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.ie_orders(id) on delete cascade,
  status text not null,
  channel text not null check (channel in ('sms', 'email')),
  sent_by text,
  provider_id text,
  ok boolean not null default false,
  error text,
  created_at timestamptz not null default now(),
  unique (order_id, status, channel)
);
create index if not exists ie_order_notifications_order_idx on public.ie_order_notifications (order_id);

alter table public.ie_order_notifications enable row level security;
drop policy if exists ie_order_notifications_admin on public.ie_order_notifications;
create policy ie_order_notifications_admin on public.ie_order_notifications for select to authenticated
  using (public.ie_is_admin());
revoke all on public.ie_order_notifications from anon, authenticated;
grant select on public.ie_order_notifications to authenticated;
