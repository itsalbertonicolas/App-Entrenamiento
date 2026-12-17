-- Vídeos de técnica: cada vídeo tiene que ir ligado a un ejercicio que el cliente haya hecho en ese entreno
-- (con al menos una serie registrada). Se puede ejecutar más de una vez.
drop policy if exists p_tv_insert on public.technique_videos;
create policy p_tv_insert on public.technique_videos for insert with check (
  athlete_id = auth.uid()
  and exercise_id is not null
  and exists (select 1 from workout_logs l where l.id = log_id and l.athlete_id = auth.uid())
  and exists (select 1 from set_logs s where s.log_id = technique_videos.log_id and s.exercise_id = technique_videos.exercise_id)
);

-- Limpieza: vídeos sin ejercicio de entrenos que no tienen ninguna serie (no se pueden corregir)
delete from public.technique_videos t
where t.exercise_id is null
  and not exists (select 1 from set_logs s where s.log_id = t.log_id);
