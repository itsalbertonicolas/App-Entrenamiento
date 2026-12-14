-- Planificación del cliente: nuevos tipos de tarea en el calendario
alter table public.calendar_items drop constraint if exists calendar_items_kind_check;
alter table public.calendar_items add constraint calendar_items_kind_check
  check (kind in ('workout','checkin','task','rest','form','video','document','message','cardio'));
alter table public.calendar_items add column if not exists details text;       -- preguntas del formulario (una por línea) o texto del mensaje
alter table public.calendar_items add column if not exists response jsonb;     -- respuestas del cliente al formulario
alter table public.calendar_items add column if not exists resource_id uuid references public.resources(id) on delete set null;

-- Mensajes programados: se envían al chat cuando llega su día (lo llama la app al abrirse)
create or replace function public.deliver_due_messages() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with due as (
    update calendar_items c set done_at = now()
     where c.kind = 'message' and c.done_at is null and c.date <= (now() at time zone 'Europe/Madrid')::date
       and (c.athlete_id = auth.uid() or manages(c.athlete_id))
    returning c.athlete_id, c.details
  )
  insert into messages (athlete_id, sender_id, kind, body)
  select d.athlete_id, coalesce(p.coach_id, d.athlete_id), 'text', d.details
    from due d join profiles p on p.id = d.athlete_id
   where coalesce(d.details, '') <> '';
  get diagnostics n = row_count;
  return n;
end $$;
grant execute on function public.deliver_due_messages() to authenticated;
