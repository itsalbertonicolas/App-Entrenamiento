-- Avisos de correcciones (se puede ejecutar más de una vez):
-- 1) Un solo aviso cuando el entrenador corrige varios ejercicios del mismo entreno seguidos («👌 Todo correcto»).
-- 2) Las correcciones que se envían al chat (rápidas «👌» y en vídeo) abren Mensajes al tocar el aviso.
create or replace function public.on_correction() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_athlete uuid; v_ex text; v_chat boolean;
begin
  select athlete_id into v_athlete from workout_logs where id = new.log_id;
  v_chat := new.video_path is not null or new.body like '👌%';
  if exists (select 1 from notifications where user_id = v_athlete and kind = 'correccion'
             and created_at > now() - interval '2 minutes'
             and link = case when v_chat then '/mensajes' else '/registro/' || new.log_id end) then
    return new;
  end if;
  select name into v_ex from exercises where id = new.exercise_id;
  if v_chat and new.body like '👌%' then
    perform notify(v_athlete, 'correcciones', 'correccion', '👌 Técnica correcta', v_ex, '/mensajes');
  elsif v_chat then
    perform notify(v_athlete, 'correcciones', 'correccion', 'Tienes una corrección en vídeo', v_ex, '/mensajes');
  else
    perform notify(v_athlete, 'correcciones', 'correccion', 'Tu entrenamiento ha sido corregido', v_ex, '/registro/' || new.log_id);
  end if;
  return new;
end $$;
