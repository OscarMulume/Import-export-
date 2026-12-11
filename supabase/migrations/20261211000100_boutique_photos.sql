-- =============================================================================
-- Import-Export — photos des produits (Supabase Storage)
-- -----------------------------------------------------------------------------
-- Dossier public « ie-produits » : tout le monde peut VOIR les photos (catalogue),
-- seul un administrateur de la boutique (public.ie_is_admin()) peut en AJOUTER,
-- REMPLACER ou SUPPRIMER. 1 Mo maximum par photo (elles sont réduites dans le
-- navigateur avant l'envoi), formats JPEG, PNG ou WebP.
-- =============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ie-produits', 'ie-produits', true, 1048576, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists ie_produits_admin_insert on storage.objects;
create policy ie_produits_admin_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'ie-produits' and public.ie_is_admin());

drop policy if exists ie_produits_admin_update on storage.objects;
create policy ie_produits_admin_update on storage.objects for update to authenticated
  using (bucket_id = 'ie-produits' and public.ie_is_admin())
  with check (bucket_id = 'ie-produits' and public.ie_is_admin());

drop policy if exists ie_produits_admin_delete on storage.objects;
create policy ie_produits_admin_delete on storage.objects for delete to authenticated
  using (bucket_id = 'ie-produits' and public.ie_is_admin());
