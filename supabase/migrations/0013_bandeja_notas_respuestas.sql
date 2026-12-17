-- Fase 1 (parte 2): notas privadas y etiquetas por cliente, plantillas de formulario,
-- respuestas rápidas y automáticas en el chat, y "visto" en formularios para la bandeja.
-- Se puede ejecutar más de una vez sin romper nada.

-- NOTAS PRIVADAS Y ETIQUETAS (solo las ve el entrenador, nunca el cliente) -----------
create table if not exists public.client_notes (
  athlete_id uuid primary key references public.profiles(id) on delete cascade,
  coach_id uuid not null references public.profiles(id) on delete cascade,
  notes text not null default '',
  tags text[] not null default '{}',
  updated_at timestamptz not null default now()
);
alter table public.client_notes enable row level security;
drop policy if exists p_client_notes on public.client_notes;
create policy p_client_notes on public.client_notes for all
  using (coach_id = auth.uid() and manages(athlete_id))
  with check (coach_id = auth.uid() and manages(athlete_id));
grant select, insert, update, delete on public.client_notes to authenticated;

-- PLANTILLAS DE FORMULARIO (además de las de serie: revisión semanal y mensual) --------
create table if not exists public.form_templates (
  id uuid primary key default gen_random_uuid(),
  coach_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  questions text not null,              -- una pregunta por línea
  created_at timestamptz not null default now()
);
alter table public.form_templates enable row level security;
drop policy if exists p_form_templates on public.form_templates;
create policy p_form_templates on public.form_templates for all using (coach_id = auth.uid()) with check (coach_id = auth.uid());
grant select, insert, update, delete on public.form_templates to authenticated;

-- Formulario respondido que el entrenador ya ha revisado (para vaciar la bandeja)
alter table public.calendar_items add column if not exists reviewed_at timestamptz;

-- RESPUESTAS RÁPIDAS Y AUTOMÁTICAS ---------------------------------------------------
create table if not exists public.quick_replies (
  id uuid primary key default gen_random_uuid(),
  coach_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  body text not null,
  keywords text[] not null default '{}', -- palabras que activan la respuesta automática
  auto boolean not null default false,   -- si está activa, se envía sola cuando el mensaje del cliente contiene una palabra clave
  created_at timestamptz not null default now()
);
alter table public.quick_replies enable row level security;
drop policy if exists p_quick_replies on public.quick_replies;
create policy p_quick_replies on public.quick_replies for all using (coach_id = auth.uid()) with check (coach_id = auth.uid());
grant select, insert, update, delete on public.quick_replies to authenticated;

-- Marca los mensajes que ha enviado la app sola
alter table public.messages add column if not exists auto boolean not null default false;

create or replace function public.norm_text(t text) returns text
language sql immutable as $$
  select translate(lower(coalesce(t, '')), 'áéíóúüñàèìòù', 'aeiouunaeiou')
$$;

-- Cuando un cliente escribe, si su mensaje contiene una palabra clave de una respuesta
-- automática, la app contesta sola en nombre del entrenador (como mucho una vez cada 12 h
-- por respuesta y cliente). Si no hay ninguna, el mensaje le llega al entrenador como siempre.
create or replace function public.on_message_auto_reply() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_coach uuid; v_reply record;
begin
  if new.sender_id <> new.athlete_id or new.kind <> 'text' or coalesce(new.body, '') = '' then return new; end if;
  select coach_id into v_coach from profiles where id = new.athlete_id;
  if v_coach is null then return new; end if;
  select q.id, q.body into v_reply
    from quick_replies q, unnest(q.keywords) k
   where q.coach_id = v_coach and q.auto and length(trim(k)) > 1
     and position(norm_text(trim(k)) in norm_text(new.body)) > 0
   order by length(k) desc
   limit 1;
  if v_reply.id is null then return new; end if;
  if exists (select 1 from messages m where m.athlete_id = new.athlete_id and m.auto and m.body = v_reply.body
              and m.created_at > now() - interval '12 hours') then return new; end if;
  insert into messages (athlete_id, sender_id, kind, body, auto) values (new.athlete_id, v_coach, 'text', v_reply.body, true);
  return new;
end $$;

drop trigger if exists trg_message_auto_reply on public.messages;
create trigger trg_message_auto_reply after insert on public.messages for each row execute function public.on_message_auto_reply();
