-- Vídeos de técnica que sube el cliente en un entreno (se borran solos a los 14 días)
create table if not exists public.technique_videos (
  id uuid primary key default gen_random_uuid(),
  log_id uuid not null references public.workout_logs(id) on delete cascade,
  athlete_id uuid not null references public.profiles(id) on delete cascade,
  exercise_id uuid references public.exercises(id) on delete set null,
  path text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days'
);
create index if not exists technique_videos_log on public.technique_videos (log_id);
alter table public.technique_videos enable row level security;
create policy p_tv_read on public.technique_videos for select using (athlete_id = auth.uid() or manages(athlete_id));
create policy p_tv_insert on public.technique_videos for insert with check (
  athlete_id = auth.uid() and exists (select 1 from workout_logs l where l.id = log_id and l.athlete_id = auth.uid()));
create policy p_tv_delete on public.technique_videos for delete using (athlete_id = auth.uid() or manages(athlete_id));
grant select, insert, delete on public.technique_videos to authenticated;

-- Correcciones en vídeo (pantalla + voz + dibujos)
alter table public.corrections add column if not exists video_path text;
alter table public.corrections add column if not exists technique_video_id uuid references public.technique_videos(id) on delete set null;

-- Mensaje del chat ligado a una corrección: no envía un segundo aviso (ya avisa la corrección)
alter table public.messages add column if not exists correction_id uuid references public.corrections(id) on delete set null;
create or replace function public.on_message() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_to uuid;
begin
  if new.correction_id is not null then return new; end if;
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
