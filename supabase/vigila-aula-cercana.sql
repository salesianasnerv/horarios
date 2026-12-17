-- Horarios · «Vigila el profesor/a de un aula cercana» (cuando no hay sustituto).
-- Ejecutar en el SQL Editor de Supabase. Se puede ejecutar más de una vez.
--
-- Qué cambia: una columna nueva, «vigila», en las sustituciones (hor_coberturas). Guarda quién vigila la clase
-- y desde qué aula: {"docente_id": "...", "aula": "2.4"}. Las filas que ya hay no cambian (se quedan vacías).
-- Los permisos no cambian: hor_coberturas sigue con las mismas políticas (lectura del personal, escritura de jefatura).
-- No cuenta como sustitución en el contador (esa persona sigue dando su propia clase).
--
-- Para deshacerlo: alter table hor_coberturas drop column if exists vigila;

alter table hor_coberturas add column if not exists vigila jsonb;
comment on column hor_coberturas.vigila is 'Sin sustituto: profesor/a de un aula cercana que vigila la clase {docente_id, aula}';
notify pgrst, 'reload schema';
