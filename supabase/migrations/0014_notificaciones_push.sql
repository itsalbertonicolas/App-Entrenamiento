-- Notificaciones push con la app cerrada.
-- Cada aviso que se guarda en "notifications" (mensaje nuevo, corrección, recordatorio…) se envía también
-- como notificación push a los móviles donde el usuario las haya activado.
-- Cómo funciona: Supabase avisa a la función /api/push de Cloudflare con el id del aviso (extensión pg_net);
-- la función pide los datos con push_take (solo sirve una vez y durante 5 minutos) y los envía cifrados.
-- Se puede ejecutar más de una vez.

create extension if not exists pg_net;

-- Dirección de la app publicada (cámbiala aquí si usas un dominio propio)
create table if not exists public.app_config (key text primary key, value text not null);
alter table public.app_config enable row level security; -- sin políticas: nadie la lee desde la app
insert into public.app_config (key, value) values ('site_url', 'https://app-entrenamiento.pages.dev') on conflict (key) do nothing;

-- MÓVILES SUSCRITOS ---------------------------------------------------------------
create table if not exists public.push_subscriptions (
  endpoint text primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
drop policy if exists p_push_own on public.push_subscriptions;
create policy p_push_own on public.push_subscriptions for all using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.push_subscriptions to authenticated;

alter table public.notifications add column if not exists pushed_at timestamptz;

-- Al guardar un aviso, si el usuario tiene algún móvil suscrito, se pide a Cloudflare que lo envíe
create or replace function public.on_notification_push() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_url text;
begin
  if not exists (select 1 from push_subscriptions where user_id = new.user_id) then return new; end if;
  select value into v_url from app_config where key = 'site_url';
  perform net.http_post(
    url := coalesce(v_url, 'https://app-entrenamiento.pages.dev') || '/api/push',
    body := jsonb_build_object('id', new.id),
    headers := '{"Content-Type": "application/json"}'::jsonb
  );
  return new;
exception when others then
  return new; -- un fallo al enviar el push nunca impide guardar el aviso
end $$;
drop trigger if exists trg_notification_push on public.notifications;
create trigger trg_notification_push after insert on public.notifications for each row execute function public.on_notification_push();

-- Datos para enviar un aviso: solo una vez y solo en los 5 minutos siguientes a crearlo
create or replace function public.push_take(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n record;
begin
  update notifications set pushed_at = now()
   where id = p_id and pushed_at is null and created_at > now() - interval '5 minutes'
  returning id, user_id, title, body, link into n;
  if n.id is null then return null; end if;
  return jsonb_build_object(
    'title', n.title, 'body', n.body, 'link', n.link,
    'subs', coalesce((select jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth))
                        from push_subscriptions s where s.user_id = n.user_id), '[]'::jsonb));
end $$;
grant execute on function public.push_take(uuid) to anon, authenticated;

-- Borra los móviles que ya no aceptan avisos (app desinstalada, permiso quitado…)
create or replace function public.push_gone(p_id uuid, p_endpoints text[]) returns void
language sql security definer set search_path = public as $$
  delete from push_subscriptions s using notifications n
   where n.id = p_id and s.user_id = n.user_id and s.endpoint = any(p_endpoints);
$$;
grant execute on function public.push_gone(uuid, text[]) to anon, authenticated;

-- AVISOS AUTOMÁTICOS CON LA APP CERRADA (cada hora, con pg_cron) ----------------------
-- 1) Mensajes programados en el calendario: se envían al chat aunque nadie abra la app.
create or replace function public.deliver_all_due_messages() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with due as (
    update calendar_items c set done_at = now()
     where c.kind = 'message' and c.done_at is null and c.date <= (now() at time zone 'Europe/Madrid')::date
    returning c.athlete_id, c.details
  )
  insert into messages (athlete_id, sender_id, kind, body)
  select d.athlete_id, coalesce(p.coach_id, d.athlete_id), 'text', d.details
    from due d join profiles p on p.id = d.athlete_id
   where coalesce(d.details, '') <> '';
  get diagnostics n = row_count;
  return n;
end $$;

-- 2) Recordatorio de entreno a la hora que cada cliente eligió en su perfil (por defecto, 9:00).
create or replace function public.send_training_reminders() returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0; r record; v_today date := (now() at time zone 'Europe/Madrid')::date;
        v_hour int := extract(hour from now() at time zone 'Europe/Madrid');
begin
  for r in
    select distinct on (c.athlete_id) c.athlete_id, c.id, coalesce(w.name, c.title, 'tu entrenamiento') as name
      from calendar_items c
      join profiles p on p.id = c.athlete_id
      left join workouts w on w.id = c.workout_id
     where c.date = v_today and c.kind = 'workout' and c.done_at is null and p.status = 'activo'
       and coalesce((p.notif_prefs->>'entreno')::boolean, true)
       and coalesce((p.notif_prefs->>'hora_entreno')::int, 9) = v_hour
       and not exists (select 1 from notifications x where x.user_id = c.athlete_id and x.kind = 'recordatorio'
                        and (x.created_at at time zone 'Europe/Madrid')::date = v_today)
  loop
    insert into notifications (user_id, kind, title, body, link) values (r.athlete_id, 'recordatorio', 'Hoy te toca entrenar', r.name, '/entreno/' || r.id);
    n := n + 1;
  end loop;
  return n;
end $$;

-- Programa las dos tareas cada hora en punto (si pg_cron no está activado, actívalo en
-- Database → Extensions → pg_cron y vuelve a ejecutar solo estas líneas).
create extension if not exists pg_cron;
select cron.unschedule(jobid) from cron.job where jobname in ('doryoku-mensajes', 'doryoku-recordatorios');
select cron.schedule('doryoku-mensajes', '1 * * * *', 'select public.deliver_all_due_messages()');
select cron.schedule('doryoku-recordatorios', '2 * * * *', 'select public.send_training_reminders()');
