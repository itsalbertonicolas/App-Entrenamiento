-- El entrenador puede corregir las series que registró su cliente
drop policy if exists p_sets on public.set_logs;
create policy p_sets on public.set_logs for all
  using (exists (select 1 from workout_logs l where l.id = log_id and (l.athlete_id = auth.uid() or manages(l.athlete_id))))
  with check (exists (select 1 from workout_logs l where l.id = log_id and (l.athlete_id = auth.uid() or manages(l.athlete_id))));
