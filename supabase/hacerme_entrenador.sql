-- Ejecuta esto UNA vez en Supabase (SQL Editor) después de crear tu cuenta en la app.
-- Cambia el correo por el tuyo.
update public.profiles
   set role = 'coach'
 where id = (select id from auth.users where email = 'TU-CORREO@ejemplo.com');
