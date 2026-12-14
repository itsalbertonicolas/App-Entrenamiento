-- Al borrar un entreno del calendario se borra también lo registrado (series, notas, vídeos).
alter table public.workout_logs drop constraint if exists workout_logs_calendar_item_id_fkey;
alter table public.workout_logs add constraint workout_logs_calendar_item_id_fkey
  foreign key (calendar_item_id) references public.calendar_items(id) on delete cascade;

-- Registros que se quedaron sueltos al borrar entrenos antes de este cambio
delete from public.workout_logs where calendar_item_id is null;
