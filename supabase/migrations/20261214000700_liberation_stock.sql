-- =============================================================================
-- Import-Export — libération du stock des commandes non payées (audit du 14/12, défaut I1)
-- -----------------------------------------------------------------------------
-- Une commande réserve son stock dès qu'elle est passée. Sans délai, de fausses
-- commandes jamais payées pouvaient bloquer tout le stock. Désormais, une commande
-- mobile money restée « en attente de paiement » plus de `unpaid_release_hours`
-- heures (24 par défaut, réglable de 1 à 168 dans l'administration) est annulée et
-- son stock revient en rayon.
-- Jamais touchées : le paiement à la livraison, une commande dont le client a
-- déclaré le paiement (« à confirmer »), une commande dont un paiement en ligne est
-- en cours chez l'agrégateur.
-- Pas de tâche planifiée : la boutique appelle ie_release_expired_orders() à chaque
-- chargement du catalogue, avant chaque commande et à l'ouverture des commandes
-- dans l'administration. L'appel est sans danger : il n'applique que cette règle.
-- À appliquer seulement avec l'accord d'Oscar (carte de validation Supabase).
-- =============================================================================

alter table public.ie_settings add column if not exists unpaid_release_hours integer not null default 24;
alter table public.ie_settings drop constraint if exists ie_settings_unpaid_release_hours_check;
alter table public.ie_settings add constraint ie_settings_unpaid_release_hours_check
  check (unpaid_release_hours between 1 and 168);

create index if not exists ie_orders_pending_idx on public.ie_orders (created_at) where status = 'pending_payment';

create or replace function public.ie_release_expired_orders()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hours integer;
  v_order record;
  v_count integer := 0;
begin
  select coalesce(unpaid_release_hours, 24) into v_hours from public.ie_settings where id = 1;
  v_hours := coalesce(v_hours, 24);

  for v_order in
    select o.id
    from public.ie_orders o
    where o.status = 'pending_payment'
      and o.payment_method <> 'cash'
      and o.created_at < now() - make_interval(hours => v_hours)
      and not exists (
        select 1 from public.ie_payments p
        where p.order_id = o.id
          and p.status in ('initiated', 'accepted', 'processing', 'in_reconciliation', 'review')
      )
    order by o.created_at
    limit 200
    for update of o skip locked
  loop
    update public.ie_products p
    set stock = p.stock + i.quantity
    from public.ie_order_items i
    where i.order_id = v_order.id and i.product_id = p.id;

    insert into public.ie_stock_movements (product_id, delta, reason, order_id, created_by)
    select i.product_id, i.quantity, 'cancel', v_order.id, 'automatique'
    from public.ie_order_items i
    where i.order_id = v_order.id and i.product_id is not null;

    update public.ie_orders
    set status = 'cancelled',
        admin_note = left(concat_ws(' · ', nullif(admin_note, ''),
          'Annulée automatiquement : non payée après ' || v_hours || ' h, stock remis en rayon.'), 1000)
    where id = v_order.id;

    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

revoke execute on function public.ie_release_expired_orders() from public, anon, authenticated;
grant execute on function public.ie_release_expired_orders() to anon, authenticated;
