-- Fase 2: bloques, superseries y circuitos en los entrenamientos, alternativas ("máquina ocupada")
-- y vídeos propios en la biblioteca de ejercicios. Se puede ejecutar más de una vez.

-- Bloque del entrenamiento al que pertenece cada ejercicio (Calentamiento, Parte principal, Vuelta a la calma…)
alter table public.workout_exercises add column if not exists block text;
-- Ejercicios seguidos con la misma letra (A, B…) forman una superserie (2) o un circuito (3 o más):
-- se hacen uno detrás de otro y el descanso va al final de la vuelta.
alter table public.workout_exercises add column if not exists group_label text;

-- Alternativas de cada ejercicio, elegidas por el entrenador (para cuando la máquina está ocupada)
alter table public.exercises add column if not exists alternatives uuid[] not null default '{}';

-- Vídeo propio del ejercicio subido a la app (además del enlace de YouTube, que se mantiene)
alter table public.exercises add column if not exists video_path text;
alter table public.exercises add column if not exists poster_path text;

-- Si el cliente cambió el ejercicio por una alternativa, de cuál venía
alter table public.set_logs add column if not exists swapped_from uuid references public.exercises(id) on delete set null;
