-- Change: equipos-desarrolladores | Task: 3.1 | Respaldo de: pendientes/06-fn-mcp-acceso-tarea.sql
-- Objetivo: restaurar la función FN_MCP_ACCESO_TAREA tal como estaba en crear antes del change.
-- Extraído de RDB$FUNCTION_SOURCE / RDB$FUNCTION_ARGUMENTS el 2026-12-05.

SET TERM ^ ;

CREATE OR ALTER FUNCTION FN_MCP_ACCESO_TAREA (
  P_COD_ASIGNACION_JK3 INTEGER,
  P_SOLO_PROPIA SMALLINT
)
RETURNS SMALLINT
AS
/*
  Nombre: FN_MCP_ACCESO_TAREA
  Descripcion: 1 si el usuario de la sesion puede acceder a la tarea P_COD_ASIGNACION_JK3.
               P_SOLO_PROPIA = 1: solo si la tarea esta asignada a el (editar, mover).
               P_SOLO_PROPIA = 0: propia o de un companero (leer, comentar).
               Perfil 2: nunca.
  Ultima modificacion: 2026-11-21
*/
DECLARE VARIABLE V_PERFIL SMALLINT;
DECLARE VARIABLE V_COD_DESARROLLADOR_TAREA INTEGER;
BEGIN
  V_PERFIL = FN_MCP_PERFIL();
  IF (V_PERFIL = 0) THEN
    RETURN 1;

  IF (V_PERFIL <> 1) THEN
    RETURN 0;

  V_COD_DESARROLLADOR_TAREA = NULL;
  SELECT A.COD_DESARROLLADOR
  FROM ASIGNACION_JK3 A
  WHERE A.COD_ASIGNACION_JK3 = :P_COD_ASIGNACION_JK3
  INTO :V_COD_DESARROLLADOR_TAREA;

  IF (V_COD_DESARROLLADOR_TAREA IS NULL) THEN
    RETURN 0;

  IF (COALESCE(P_SOLO_PROPIA, 1) = 1) THEN
    RETURN IIF(V_COD_DESARROLLADOR_TAREA = FN_MCP_DESARROLLADOR_SESION(), 1, 0);

  RETURN FN_MCP_ACCESO_DESARROLLADOR(:V_COD_DESARROLLADOR_TAREA);
END^

SET TERM ; ^
