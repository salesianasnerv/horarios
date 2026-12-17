-- Horarios · Mandar el parte de sustituciones a Teams «ahora», y elegir la hora del envío automático (7:30 por defecto).
-- Ejecutar en el SQL Editor de Supabase DESPUÉS de supabase/teams.sql. Se puede ejecutar más de una vez.
--
-- Qué cambia:
--   · Función nueva hor_teams_enviar_ahora(curso, día): solo jefatura (hor_es_admin). Marca el parte de ese día
--     como pendiente y pide a la función «hor-teams» que lo mande ya (el mismo bot y el mismo canal que a las 7:30).
--     Solo días de hoy en adelante. No toca ausencias ni sustituciones: solo la tabla de partes.
--   · La hora del envío automático se puede cambiar (por defecto, 7:30): funciones hor_teams_hora y hor_guardar_hora_teams.
--   · El envío automático también manda el parte del día si se mandó por adelantado (antes de esa hora) y después
--     ha cambiado. Si nadie toca nada, todo sigue igual que antes (7:30).
--
-- Para deshacerlo: ejecutar otra vez supabase/teams.sql (deja el envío de las 7:30 como estaba) y
--   drop function if exists hor_teams_enviar_ahora(text, date), hor_teams_hora(), hor_guardar_hora_teams(text);
--   delete from hor_secretos where clave = 'teams_hora';

create or replace function hor_teams_enviar_ahora(curso text, dia date) returns bigint
language plpgsql security definer set search_path = public as $$
declare hoy date := (now() at time zone 'Europe/Madrid')::date;
begin
  if not hor_es_admin() then raise exception 'Solo jefatura puede mandar el parte a Teams'; end if;
  if not exists (select 1 from hor_secretos where clave = 'teams_webhook') then
    raise exception 'Todavía no hay ningún canal de Teams configurado';
  end if;
  if dia < hoy then raise exception 'Solo se pueden mandar los partes de hoy en adelante'; end if;
  update hor_teams_partes set enviado = null, resultado = null where curso_id = curso and fecha = dia;
  if not found then raise exception 'Ese día no hay parte de sustituciones'; end if;
  return hor_teams_mandar(dia);
end $$;

revoke execute on function hor_teams_enviar_ahora(text, date) from public, anon;
grant execute on function hor_teams_enviar_ahora(text, date) to authenticated;

-- Hora del envío automático: por defecto 7:30; jefatura la puede cambiar en la web (ventana «Teams»).
-- Se guarda en hor_secretos (clave «teams_hora», formato HH:MM). Entre 06:00 y 14:00, de 5 en 5 minutos.
create or replace function hor_teams_hora() returns text
language sql security definer stable set search_path = public as $$
  select coalesce((select valor from hor_secretos where clave = 'teams_hora'), '07:30');
$$;

create or replace function hor_guardar_hora_teams(hora text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not hor_es_admin() then raise exception 'Solo jefatura puede cambiar la hora del envío'; end if;
  hora := trim(coalesce(hora, ''));
  if hora !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or hora < '06:00' or hora > '14:00' or right(hora, 1) not in ('0', '5') then
    raise exception 'La hora tiene que estar entre las 06:00 y las 14:00, de 5 en 5 minutos';
  end if;
  insert into hor_secretos (clave, valor) values ('teams_hora', hora)
  on conflict (clave) do update set valor = excluded.valor;
end $$;

revoke execute on function hor_teams_hora(), hor_guardar_hora_teams(text) from public, anon;
grant execute on function hor_teams_hora(), hor_guardar_hora_teams(text) to authenticated;

-- Envío diario (sustituye al de supabase/teams.sql). pg_cron lo lanza cada 5 minutos de lunes a viernes por la
-- mañana; solo hace algo en los 15 minutos siguientes a la hora elegida (hora de Sevilla, invierno o verano).
-- Manda el parte del día si no se ha mandado, o si se mandó por adelantado (antes de esa hora) y ha cambiado después.
create or replace function hor_teams_envio_diario() returns void
language plpgsql security definer set search_path = public as $$
declare
  ahora timestamp := now() at time zone 'Europe/Madrid';
  hora time := hor_teams_hora()::time;
begin
  if ahora::time < hora or ahora::time > hora + interval '15 minutes' then return; end if;
  update hor_teams_partes set enviado = null, resultado = null
   where fecha = ahora::date and enviado is not null
     and actualizado > enviado
     and enviado < ((ahora::date + hora - interval '5 minutes') at time zone 'Europe/Madrid');
  perform hor_teams_mandar(ahora::date);
end $$;

revoke execute on function hor_teams_envio_diario() from public, anon, authenticated;

-- Cada 5 minutos, de lunes a viernes, de 4:00 a 13:55 UTC (cubre de 6:00 a 14:15 en Sevilla en invierno y en verano)
select cron.unschedule('hor-teams-parte') where exists (select 1 from cron.job where jobname = 'hor-teams-parte');
select cron.schedule('hor-teams-parte', '*/5 4-13 * * 1-5', 'select hor_teams_envio_diario()');
