-- Actividades adicionales que registra el deportista (caminar, pádel, bici...).
create table if not exists public.activities (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references public.profiles(id) on delete cascade,
  date date not null default current_date,
  kind text not null,
  duration_min int not null check (duration_min > 0 and duration_min <= 1440),
  intensity text check (intensity in ('suave','moderada','intensa')),
  distance_km numeric(6,2),
  calories int,
  avg_hr int,
  feeling int check (feeling between 1 and 10),
  notes text,
  created_at timestamptz not null default now()
);
create index if not exists activities_athlete_date on public.activities (athlete_id, date);
alter table public.activities enable row level security;
create policy p_activities on public.activities for all
  using (athlete_id = auth.uid() or manages(athlete_id))
  with check (athlete_id = auth.uid() or manages(athlete_id));
grant select, insert, update, delete on public.activities to authenticated;
