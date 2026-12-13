-- App de entrenamiento: esquema inicial
-- Pensado para un entrenador ahora y varios en el futuro: todo cuelga de coach_id.

create extension if not exists pgcrypto;

-- PERFILES ------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  role text not null default 'client' check (role in ('coach','client')),
  coach_id uuid references public.profiles(id) on delete set null,
  full_name text not null default '',
  avatar_path text,
  status text not null default 'activo' check (status in ('activo','pausado','baja')),
  goal text,
  notif_prefs jsonb not null default '{"entreno":true,"mensajes":true,"correcciones":true,"revisiones":true}',
  created_at timestamptz not null default now(),
  ended_at timestamptz
);

-- ¿Puede el usuario actual (entrenador) ver/gestionar a este deportista?
-- Un entrenador gestiona a sus clientes y a sí mismo.
create or replace function public.manages(athlete uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from profiles p
    where p.id = athlete
      and (p.coach_id = auth.uid() or (p.id = auth.uid() and p.role = 'coach'))
  )
$$;

create or replace function public.is_coach() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'coach')
$$;

create or replace function public.my_coach() returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(case when role = 'coach' then id end, coach_id) from profiles where id = auth.uid()
$$;

-- INVITACIONES Y FORMULARIO INICIAL ------------------------------------------
create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  coach_id uuid not null references public.profiles(id) on delete cascade,
  token text not null unique default encode(gen_random_bytes(9), 'base64'),
  note text,
  created_at timestamptz not null default now(),
  used_by uuid references public.profiles(id),
  used_at timestamptz
);

create table public.intake_forms (
  athlete_id uuid primary key references public.profiles(id) on delete cascade,
  answers jsonb not null default '{}',
  submitted_at timestamptz not null default now()
);

-- EJERCICIOS (los añade el entrenador, la biblioteca empieza vacía) ----------
create table public.exercises (
  id uuid primary key default gen_random_uuid(),
  coach_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  video_url text,
  muscle_group text,
  equipment text,
  instructions text,
  created_at timestamptz not null default now()
);

-- ENTRENAMIENTOS (plantillas) -------------------------------------------------
create table public.workouts (
  id uuid primary key default gen_random_uuid(),
  coach_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  notes text,
  created_at timestamptz not null default now()
);

create table public.workout_exercises (
  id uuid primary key default gen_random_uuid(),
  workout_id uuid not null references public.workouts(id) on delete cascade,
  exercise_id uuid not null references public.exercises(id) on delete restrict,
  position int not null default 0,
  sets int not null default 3,
  reps text,           -- "8-10"
  rir text,            -- "2"
  rest_seconds int default 90,
  notes text
);

-- PROGRAMAS: calendario en blanco por semanas ---------------------------------
create table public.programs (
  id uuid primary key default gen_random_uuid(),
  coach_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  weeks int not null default 4 check (weeks between 1 and 52),
  created_at timestamptz not null default now()
);

create table public.program_items (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.programs(id) on delete cascade,
  week int not null,   -- 1..weeks
  day int not null check (day between 1 and 7), -- 1 = lunes
  kind text not null check (kind in ('workout','checkin','task','rest')),
  workout_id uuid references public.workouts(id) on delete set null,
  title text
);

-- AGENDA DEL DEPORTISTA (se genera al asignar un programa o a mano) -----------
create table public.calendar_items (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references public.profiles(id) on delete cascade,
  date date not null,
  kind text not null check (kind in ('workout','checkin','task','rest')),
  workout_id uuid references public.workouts(id) on delete set null,
  program_id uuid references public.programs(id) on delete set null,
  title text,
  done_at timestamptz
);
create index on public.calendar_items (athlete_id, date);

-- REGISTRO DE ENTRENOS --------------------------------------------------------
create table public.workout_logs (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references public.profiles(id) on delete cascade,
  workout_id uuid references public.workouts(id) on delete set null,
  calendar_item_id uuid references public.calendar_items(id) on delete set null,
  performed_at timestamptz not null default now(),
  notes text
);

create table public.set_logs (
  id uuid primary key default gen_random_uuid(),
  log_id uuid not null references public.workout_logs(id) on delete cascade,
  exercise_id uuid not null references public.exercises(id) on delete restrict,
  set_number int not null,
  weight numeric,
  reps int,
  rir numeric,
  notes text
);

create table public.corrections (
  id uuid primary key default gen_random_uuid(),
  log_id uuid not null references public.workout_logs(id) on delete cascade,
  exercise_id uuid not null references public.exercises(id) on delete cascade,
  coach_id uuid not null references public.profiles(id),
  body text not null,
  created_at timestamptz not null default now(),
  seen_at timestamptz
);

-- PROGRESO CORPORAL -----------------------------------------------------------
create table public.body_metrics (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references public.profiles(id) on delete cascade,
  date date not null default current_date,
  weight numeric, steps int,
  waist numeric, hip numeric, chest numeric, arm numeric, thigh numeric,
  unique (athlete_id, date)
);

create table public.progress_photos (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references public.profiles(id) on delete cascade,
  date date not null default current_date,
  angle text check (angle in ('frontal','lateral','espalda')),
  path text not null
);

-- RECURSOS (PDF, vídeos) -------------------------------------------------------
create table public.resources (
  id uuid primary key default gen_random_uuid(),
  coach_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  kind text not null check (kind in ('pdf','video','file')),
  url text,      -- enlace (YouTube) o
  path text,     -- archivo en Storage
  created_at timestamptz not null default now()
);

create table public.resource_assignments (
  resource_id uuid references public.resources(id) on delete cascade,
  athlete_id uuid references public.profiles(id) on delete cascade,
  assigned_at timestamptz not null default now(),
  primary key (resource_id, athlete_id)
);

-- MENSAJES --------------------------------------------------------------------
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references public.profiles(id) on delete cascade,
  sender_id uuid not null references public.profiles(id),
  body text,
  kind text not null default 'text' check (kind in ('text','audio','image','video')),
  media_path text,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index on public.messages (athlete_id, created_at);

-- PAGOS (registro manual) -----------------------------------------------------
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  coach_id uuid not null references public.profiles(id) on delete cascade,
  athlete_id uuid not null references public.profiles(id) on delete cascade,
  amount numeric not null,
  paid_on date not null default current_date,
  note text
);

-- NOTIFICACIONES --------------------------------------------------------------
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null,
  title text not null,
  body text,
  link text,
  created_at timestamptz not null default now(),
  read_at timestamptz
);

-- RLS ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.invitations enable row level security;
alter table public.intake_forms enable row level security;
alter table public.exercises enable row level security;
alter table public.workouts enable row level security;
alter table public.workout_exercises enable row level security;
alter table public.programs enable row level security;
alter table public.program_items enable row level security;
alter table public.calendar_items enable row level security;
alter table public.workout_logs enable row level security;
alter table public.set_logs enable row level security;
alter table public.corrections enable row level security;
alter table public.body_metrics enable row level security;
alter table public.progress_photos enable row level security;
alter table public.resources enable row level security;
alter table public.resource_assignments enable row level security;
alter table public.messages enable row level security;
alter table public.payments enable row level security;
alter table public.notifications enable row level security;

-- Perfiles: cada uno el suyo; el entrenador los de sus clientes.
create policy p_profiles_read on public.profiles for select using (id = auth.uid() or manages(id) or id = my_coach());
create policy p_profiles_update_self on public.profiles for update using (id = auth.uid())
  with check (id = auth.uid() and role = (select role from profiles where id = auth.uid()) and coach_id is not distinct from (select coach_id from profiles where id = auth.uid()));
create policy p_profiles_update_coach on public.profiles for update using (manages(id));

create policy p_inv on public.invitations for all using (coach_id = auth.uid()) with check (coach_id = auth.uid());
create policy p_intake on public.intake_forms for all using (athlete_id = auth.uid() or manages(athlete_id)) with check (athlete_id = auth.uid());

-- Contenido del entrenador: lo gestiona él; sus clientes lo leen.
create policy p_ex_coach on public.exercises for all using (coach_id = auth.uid()) with check (coach_id = auth.uid());
create policy p_ex_read on public.exercises for select using (coach_id = my_coach());
create policy p_wo_coach on public.workouts for all using (coach_id = auth.uid()) with check (coach_id = auth.uid());
create policy p_wo_read on public.workouts for select using (coach_id = my_coach());
create policy p_woe_coach on public.workout_exercises for all
  using (exists (select 1 from workouts w where w.id = workout_id and w.coach_id = auth.uid()))
  with check (exists (select 1 from workouts w where w.id = workout_id and w.coach_id = auth.uid()));
create policy p_woe_read on public.workout_exercises for select
  using (exists (select 1 from workouts w where w.id = workout_id and w.coach_id = my_coach()));
create policy p_prog on public.programs for all using (coach_id = auth.uid()) with check (coach_id = auth.uid());
create policy p_prog_items on public.program_items for all
  using (exists (select 1 from programs p where p.id = program_id and p.coach_id = auth.uid()))
  with check (exists (select 1 from programs p where p.id = program_id and p.coach_id = auth.uid()));
create policy p_res_coach on public.resources for all using (coach_id = auth.uid()) with check (coach_id = auth.uid());
create policy p_res_read on public.resources for select
  using (exists (select 1 from resource_assignments ra where ra.resource_id = id and ra.athlete_id = auth.uid()));
create policy p_resa on public.resource_assignments for all using (manages(athlete_id) or athlete_id = auth.uid()) with check (manages(athlete_id));

-- Datos del deportista: él y su entrenador.
create policy p_cal_read on public.calendar_items for select using (athlete_id = auth.uid() or manages(athlete_id));
create policy p_cal_coach on public.calendar_items for all using (manages(athlete_id)) with check (manages(athlete_id));
create policy p_cal_done on public.calendar_items for update using (athlete_id = auth.uid()) with check (athlete_id = auth.uid());

create policy p_logs on public.workout_logs for all using (athlete_id = auth.uid() or manages(athlete_id)) with check (athlete_id = auth.uid());
create policy p_sets on public.set_logs for all
  using (exists (select 1 from workout_logs l where l.id = log_id and (l.athlete_id = auth.uid() or manages(l.athlete_id))))
  with check (exists (select 1 from workout_logs l where l.id = log_id and l.athlete_id = auth.uid()));
create policy p_corr_coach on public.corrections for all
  using (exists (select 1 from workout_logs l where l.id = log_id and manages(l.athlete_id)))
  with check (coach_id = auth.uid() and exists (select 1 from workout_logs l where l.id = log_id and manages(l.athlete_id)));
create policy p_corr_read on public.corrections for select
  using (exists (select 1 from workout_logs l where l.id = log_id and l.athlete_id = auth.uid()));
create policy p_corr_seen on public.corrections for update
  using (exists (select 1 from workout_logs l where l.id = log_id and l.athlete_id = auth.uid()));

create policy p_metrics on public.body_metrics for all using (athlete_id = auth.uid() or manages(athlete_id)) with check (athlete_id = auth.uid() or manages(athlete_id));
create policy p_photos on public.progress_photos for all using (athlete_id = auth.uid() or manages(athlete_id)) with check (athlete_id = auth.uid());

create policy p_msgs_read on public.messages for select using (athlete_id = auth.uid() or manages(athlete_id));
create policy p_msgs_send on public.messages for insert with check (sender_id = auth.uid() and (athlete_id = auth.uid() or manages(athlete_id)));
create policy p_msgs_mark on public.messages for update using (athlete_id = auth.uid() or manages(athlete_id));

create policy p_pay on public.payments for all using (coach_id = auth.uid()) with check (coach_id = auth.uid() and manages(athlete_id));
create policy p_notif on public.notifications for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ALTA DE USUARIOS E INVITACIONES -------------------------------------------------
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, full_name) values (new.id, coalesce(new.raw_user_meta_data->>'full_name', ''));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- El cliente acepta el enlace: queda vinculado a su entrenador.
create or replace function public.accept_invitation(p_token text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_coach uuid;
begin
  update invitations set used_by = auth.uid(), used_at = now()
   where token = p_token and used_by is null
   returning coach_id into v_coach;
  if v_coach is null then raise exception 'Invitación no válida o ya usada'; end if;
  update profiles set coach_id = v_coach where id = auth.uid() and role = 'client';
  insert into notifications (user_id, kind, title, body, link)
    values (v_coach, 'alta', 'Nuevo cliente', 'Alguien ha aceptado tu invitación', '/entrenador/clientes');
  return v_coach;
end $$;

-- Asignar programa: vuelca el calendario del programa a la agenda del deportista.
create or replace function public.assign_program(p_program uuid, p_athlete uuid, p_start date) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not exists (select 1 from programs where id = p_program and coach_id = auth.uid()) or not manages(p_athlete) then
    raise exception 'Sin permiso';
  end if;
  insert into calendar_items (athlete_id, date, kind, workout_id, program_id, title)
  select p_athlete, p_start + ((week - 1) * 7 + (day - 1)), kind, workout_id, p_program, title
    from program_items where program_id = p_program;
  get diagnostics n = row_count;
  return n;
end $$;

-- NOTIFICACIONES AUTOMÁTICAS (respetan las preferencias de cada uno) --------------
create or replace function public.notify(p_user uuid, p_pref text, p_kind text, p_title text, p_body text, p_link text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if coalesce((select (notif_prefs->>p_pref)::boolean from profiles where id = p_user), true) then
    insert into notifications (user_id, kind, title, body, link) values (p_user, p_kind, p_title, p_body, p_link);
  end if;
end $$;

create or replace function public.on_correction() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_athlete uuid; v_ex text;
begin
  select athlete_id into v_athlete from workout_logs where id = new.log_id;
  select name into v_ex from exercises where id = new.exercise_id;
  perform notify(v_athlete, 'correcciones', 'correccion', 'Tu entrenamiento ha sido corregido', v_ex, '/registro/' || new.log_id);
  return new;
end $$;
create trigger trg_correction after insert on public.corrections for each row execute function public.on_correction();

create or replace function public.on_message() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_to uuid;
begin
  if new.sender_id = new.athlete_id then
    select coach_id into v_to from profiles where id = new.athlete_id;
  else
    v_to := new.athlete_id;
  end if;
  if v_to is not null and v_to <> new.sender_id then
    perform notify(v_to, 'mensajes', 'mensaje', 'Nuevo mensaje', left(coalesce(new.body, 'Archivo adjunto'), 80), '/mensajes');
  end if;
  return new;
end $$;
create trigger trg_message after insert on public.messages for each row execute function public.on_message();

-- Cumplimiento: % de tareas programadas hechas en un periodo.
create or replace view public.adherence with (security_invoker = on) as
select athlete_id,
       date_trunc('week', date)::date as week,
       date_trunc('month', date)::date as month,
       count(*) filter (where kind <> 'rest') as planned,
       count(*) filter (where kind <> 'rest' and done_at is not null) as done
from public.calendar_items
where date <= current_date
group by athlete_id, date_trunc('week', date), date_trunc('month', date);

-- Mensajería en tiempo real
alter publication supabase_realtime add table public.messages, public.notifications;

-- ALMACENAMIENTO: fotos de progreso, adjuntos de chat y recursos (privados)
insert into storage.buckets (id, name, public) values ('media', 'media', false) on conflict do nothing;
-- Ruta: <athlete_id>/... ; acceso del propio deportista y de su entrenador.
create policy st_media_rw on storage.objects for all
  using (bucket_id = 'media' and (
    (storage.foldername(name))[1]::uuid = auth.uid() or manages((storage.foldername(name))[1]::uuid)))
  with check (bucket_id = 'media' and (
    (storage.foldername(name))[1]::uuid = auth.uid() or manages((storage.foldername(name))[1]::uuid)));
-- Recursos del entrenador: <coach_id>/recursos/... legibles por sus clientes.
create policy st_media_recursos_read on storage.objects for select
  using (bucket_id = 'media' and (storage.foldername(name))[2] = 'recursos'
         and (storage.foldername(name))[1]::uuid = my_coach());

-- PERMISOS: los proyectos nuevos de Supabase ya no los dan por defecto. Las reglas RLS siguen protegiendo cada fila.
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant usage, select on sequences to authenticated;
alter default privileges in schema public grant execute on functions to authenticated;
