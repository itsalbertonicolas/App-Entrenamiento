-- Valoración del entreno (lo duro que fue, 1 a 10)
alter table public.workout_logs add column if not exists rating int check (rating between 1 and 10);
