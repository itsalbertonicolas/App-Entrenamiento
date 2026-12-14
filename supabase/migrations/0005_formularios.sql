-- Formularios y recordatorios en el calendario del cliente
alter table public.calendar_items drop constraint if exists calendar_items_kind_check;
alter table public.calendar_items add constraint calendar_items_kind_check check (kind in ('workout','checkin','task','rest','form'));
alter table public.calendar_items add column if not exists details text;     -- preguntas del formulario (una por línea) o texto del recordatorio
alter table public.calendar_items add column if not exists response jsonb;   -- respuestas del cliente al formulario
