-- Horarios · Mandar el parte de sustituciones a Teams «ahora», además del envío automático de las 7:30.
-- Ejecutar en el SQL Editor de Supabase DESPUÉS de supabase/teams.sql. Se puede ejecutar más de una vez.
--
-- Qué cambia:
--   · Función nueva hor_teams_enviar_ahora(curso, día): solo jefatura (hor_es_admin). Marca el parte de ese día
--     como pendiente y pide a la función «hor-teams» que lo mande ya (el mismo bot y el mismo canal que a las 7:30).
--     Solo días de hoy en adelante. No toca ausencias ni sustituciones: solo la tabla de partes.
--   · El envío de las 7:30 también manda el parte del día si se mandó por adelantado (antes de las 7:25 de ese día)
--     y después ha cambiado. Si nadie ha mandado nada a mano, todo sigue igual que antes.
--
-- Para deshacerlo: ejecutar otra vez supabase/teams.sql (deja el envío de las 7:30 como estaba) y
--   drop function if exists hor_teams_enviar_ahora(text, date);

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

-- Envío diario de las 7:30 (sustituye al de supabase/teams.sql): igual que antes, y además vuelve a mandar el parte
-- del día si se mandó por adelantado y ha cambiado después.
create or replace function hor_teams_envio_diario() returns void
language plpgsql security definer set search_path = public as $$
declare ahora timestamp := now() at time zone 'Europe/Madrid';
begin
  if ahora::time < '07:25' or ahora::time > '07:45' then return; end if;
  update hor_teams_partes set enviado = null, resultado = null
   where fecha = ahora::date and enviado is not null
     and actualizado > enviado
     and enviado < ((ahora::date + time '07:25') at time zone 'Europe/Madrid');
  perform hor_teams_mandar(ahora::date);
end $$;

revoke execute on function hor_teams_envio_diario() from public, anon, authenticated;
