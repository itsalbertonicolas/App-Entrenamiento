-- Fase 3: retos para los clientes, control de cuotas y aviso del informe mensual.
-- Se puede ejecutar más de una vez.

-- RETOS -----------------------------------------------------------------------------
create table if not exists public.challenges (
  id uuid primary key default gen_random_uuid(),
  coach_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  description text,
  metric text not null check (metric in ('entrenos', 'pasos', 'cardio')), -- entrenos hechos, pasos sumados o minutos de actividad
  target numeric not null check (target > 0),
  start_date date not null default current_date,
  end_date date not null,
  athlete_ids uuid[] not null default '{}', -- vacío = todos los clientes
  created_at timestamptz not null default now()
);
alter table public.challenges enable row level security;
drop policy if exists p_challenges_coach on public.challenges;
create policy p_challenges_coach on public.challenges for all using (coach_id = auth.uid()) with check (coach_id = auth.uid());
drop policy if exists p_challenges_read on public.challenges;
create policy p_challenges_read on public.challenges for select
  using (coach_id = my_coach() and (cardinality(athlete_ids) = 0 or auth.uid() = any(athlete_ids)));
grant select, insert, update, delete on public.challenges to authenticated;

-- CUOTAS ----------------------------------------------------------------------------
-- Cuota mensual de cada cliente y día del mes en que vence. Si no hay ningún pago registrado
-- desde el último vencimiento, la cuota aparece como vencida en la Bandeja y en Negocio.
create table if not exists public.client_fees (
  athlete_id uuid primary key references public.profiles(id) on delete cascade,
  coach_id uuid not null references public.profiles(id) on delete cascade,
  amount numeric not null check (amount >= 0),
  due_day int not null default 1 check (due_day between 1 and 28),
  active boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.client_fees enable row level security;
drop policy if exists p_client_fees on public.client_fees;
create policy p_client_fees on public.client_fees for all
  using (coach_id = auth.uid() and manages(athlete_id)) with check (coach_id = auth.uid() and manages(athlete_id));
grant select, insert, update, delete on public.client_fees to authenticated;

-- INFORME MENSUAL -------------------------------------------------------------------
-- El día 1 de cada mes avisa a cada cliente activo de que ya tiene su informe del mes anterior.
create or replace function public.notify_monthly_reports() returns int
language plpgsql security definer set search_path = public as $$
declare n int; v_mes text;
begin
  v_mes := (array['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'])
           [extract(month from (now() at time zone 'Europe/Madrid') - interval '1 month')::int];
  insert into notifications (user_id, kind, title, body, link)
  select p.id, 'informe', 'Tu informe de ' || v_mes, 'Mira cómo te ha ido el mes', '/evolucion?tab=informe'
    from profiles p where p.role = 'client' and p.status = 'activo' and p.coach_id is not null;
  get diagnostics n = row_count;
  return n;
end $$;

create extension if not exists pg_cron;
select cron.unschedule(jobid) from cron.job where jobname = 'doryoku-informe-mensual';
select cron.schedule('doryoku-informe-mensual', '0 8 1 * *', 'select public.notify_monthly_reports()');
