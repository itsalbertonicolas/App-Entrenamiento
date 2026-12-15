-- EXPERTO: imagen original de cada página (nombre del archivo en el visor online del libro), para ver gráficas y fotos.
-- Las imágenes no se copian: la app las enlaza desde el visor del libro.
alter table public.libro_paginas add column if not exists imagen text not null default '';
