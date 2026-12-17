-- Un solo aviso al cliente cuando el entrenador corrige varios ejercicios del mismo entreno seguidos
-- (p. ej. con «👌 Todo correcto»). Se puede ejecutar más de una vez.
create or replace function public.on_correction() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_athlete uuid; v_ex text;
begin
  select athlete_id into v_athlete from workout_logs where id = new.log_id;
  if exists (select 1 from notifications where user_id = v_athlete and kind = 'correccion'
             and link = '/registro/' || new.log_id and created_at > now() - interval '2 minutes') then
    return new;
  end if;
  select name into v_ex from exercises where id = new.exercise_id;
  perform notify(v_athlete, 'correcciones', 'correccion', 'Tu entrenamiento ha sido corregido', v_ex, '/registro/' || new.log_id);
  return new;
end $$;
