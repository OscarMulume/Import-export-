-- =============================================================================
-- Boutique Import-Export : double authentification de l'administration (14/12/2026)
-- =============================================================================
-- Un membre de l'équipe peut activer un code à usage unique (application d'authentification
-- type Google Authenticator, TOTP, gratuit dans Supabase Auth). Dès qu'il a un facteur vérifié,
-- ses droits d'administration exigent une session validée avec ce code (niveau « aal2 ») :
-- un mot de passe ou un lien e-mail volé ne suffit plus pour ouvrir les commandes.
-- Sans facteur activé, rien ne change (aucun risque de blocage à l'application de la migration).
-- Additif : redéfinit seulement public.ie_admin_role(), que ie_is_admin() et ie_is_owner() appellent.

create or replace function public.ie_admin_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select a.role
  from public.ie_admins a
  join auth.users u on lower(u.email) = a.email
  where u.id = auth.uid()
    and u.email_confirmed_at is not null
    and a.email = lower(coalesce(auth.jwt() ->> 'email', ''))
    and (
      coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
      or not exists (
        select 1 from auth.mfa_factors f
        where f.user_id = u.id and f.status = 'verified'
      )
    )
  limit 1;
$$;

comment on function public.ie_admin_role() is
  'Rôle du membre connecté (owner/admin) ; exige le code de double authentification si le membre l''a activée.';

-- Droits inchangés (create or replace les conserve) : rappelés pour un dépôt neuf.
revoke execute on function public.ie_admin_role() from public, anon;
grant execute on function public.ie_admin_role() to authenticated;
