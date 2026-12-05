-- Change: equipos-desarrolladores | Task: 2.2 | Respaldo de: pendientes/02-equipo-futuro.sql
-- Estado previo (crear, 2026-12-05): las tareas 6570, 6571, 6572, 6573, 6671, 6824 y 6878, todas de
--   11116111, tenían COD_EMPRESA nulo. El equipo "FUTURO S.A." y sus integrantes no existían.
-- Deshace el script 02 completo.

UPDATE ASIGNACION_JK3
SET COD_EMPRESA = NULL
WHERE COD_ASIGNACION_JK3 IN (6570, 6571, 6572, 6573, 6671, 6824, 6878)
  AND COD_EMPRESA = 501777;

DELETE FROM EQUIPOS_DESARROLLADORES
WHERE COD_CLIENTE = 501777 AND DESCRIPCION = 'FUTURO S.A.';
