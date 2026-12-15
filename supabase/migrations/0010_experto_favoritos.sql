-- EXPERTO: búsquedas guardadas como favoritas, agrupadas en carpetas (carpeta vacía = sin carpeta).
create table if not exists public.libro_favoritos (
  id uuid primary key default gen_random_uuid(),
  coach_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  carpeta text not null default '',
  consulta text not null,
  created_at timestamptz not null default now(),
  unique (coach_id, carpeta, consulta)
);
create index if not exists libro_favoritos_coach on public.libro_favoritos (coach_id, carpeta);

alter table public.libro_favoritos enable row level security;
drop policy if exists p_libro_fav on public.libro_favoritos;
create policy p_libro_fav on public.libro_favoritos for all
  using (coach_id = auth.uid() and is_coach()) with check (coach_id = auth.uid() and is_coach());
