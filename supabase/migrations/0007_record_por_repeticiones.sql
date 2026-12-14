-- El entrenador elige en qué ejercicios el récord salta también al subir repeticiones.
alter table public.exercises add column if not exists pr_reps boolean not null default false;
