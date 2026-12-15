-- EXPERTO: el libro del curso, página a página, para consultarlo desde el panel del entrenador.
-- Cada entrenador guarda su propia copia (solo él puede leerla). Búsqueda de texto completo en español.

create table if not exists public.libro_paginas (
  coach_id uuid not null references public.profiles(id) on delete cascade,
  n int not null,                 -- número de página del libro
  titulo text not null default '',
  texto text not null default '',
  fts tsvector generated always as (
    setweight(to_tsvector('spanish', coalesce(titulo, '')), 'A') || setweight(to_tsvector('spanish', coalesce(texto, '')), 'B')
  ) stored,
  primary key (coach_id, n)
);
create index if not exists libro_paginas_fts on public.libro_paginas using gin (fts);

alter table public.libro_paginas enable row level security;
drop policy if exists p_libro on public.libro_paginas;
create policy p_libro on public.libro_paginas for all
  using (coach_id = auth.uid() and is_coach()) with check (coach_id = auth.uid() and is_coach());

-- Páginas más relevantes para una consulta, con fragmentos literales donde aparecen las palabras (marcadas entre [[ ]]).
-- Primero busca todas las palabras; si no hay nada, cualquiera de ellas. Todo gratis, dentro de Postgres.
drop function if exists public.buscar_libro(text, int);
create or replace function public.buscar_libro(q text, k int default 10)
returns table (n int, titulo text, fragmento text, rank real)
language plpgsql stable security invoker set search_path = public as $$
declare
  tsq tsquery := websearch_to_tsquery('spanish', q);
  opts text := 'StartSel=[[, StopSel=]], MaxFragments=3, MaxWords=45, MinWords=20, FragmentDelimiter=" … "';
begin
  return query
    select p.n, p.titulo, ts_headline('spanish', p.texto, tsq, opts), ts_rank_cd(p.fts, tsq)
    from libro_paginas p where p.coach_id = auth.uid() and p.fts @@ tsq
    order by 4 desc limit k;
  if not found then
    tsq := nullif(replace(plainto_tsquery('spanish', q)::text, '&', '|'), '')::tsquery;
    if tsq is null then return; end if;
    return query
      select p.n, p.titulo, ts_headline('spanish', p.texto, tsq, opts), ts_rank_cd(p.fts, tsq)
      from libro_paginas p where p.coach_id = auth.uid() and p.fts @@ tsq
      order by 4 desc limit k;
  end if;
end $$;
