-- Fase 4: el cliente puede borrar su cuenta desde su perfil.
-- Se borra su usuario y, en cascada, todos sus datos (perfil, formularios, entrenos, medidas, fotos, mensajes…).
-- Los archivos (fotos, vídeos, audios) los borra antes la función /api/cuenta de Cloudflare.
-- Se puede ejecutar más de una vez.

create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = public, auth as $$
declare v_me uuid := auth.uid(); v_coach uuid; v_name text;
begin
  if v_me is null then raise exception 'No has iniciado sesión'; end if;
  select coach_id, full_name into v_coach, v_name from profiles where id = v_me and role = 'client';
  if not found then raise exception 'Solo los clientes pueden borrar su cuenta desde la app'; end if;
  -- Referencias que no se borran solas
  update invitations set used_by = null where used_by = v_me;
  delete from messages where sender_id = v_me;
  -- Aviso al entrenador
  if v_coach is not null then
    insert into notifications (user_id, kind, title, body, link)
    values (v_coach, 'baja', v_name || ' ha borrado su cuenta', 'Sus datos se han eliminado de la app', '/entrenador/clientes');
  end if;
  delete from auth.users where id = v_me; -- borra en cascada el perfil y todos sus datos
end $$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
