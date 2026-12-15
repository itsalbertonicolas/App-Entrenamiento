-- EXPERTO: los favoritos guardan lo que respondió el libro (una página o una respuesta de la IA), no la pregunta.
-- tipo: 'pagina' (pagina = número), 'respuesta' (texto + paginas citadas) o 'consulta' (búsquedas guardadas antes de este cambio).
alter table public.libro_favoritos
  add column if not exists tipo text not null default 'consulta',
  add column if not exists pagina int,
  add column if not exists texto text not null default '',
  add column if not exists paginas int[] not null default '{}';
alter table public.libro_favoritos drop constraint if exists libro_favoritos_coach_id_carpeta_consulta_key;
