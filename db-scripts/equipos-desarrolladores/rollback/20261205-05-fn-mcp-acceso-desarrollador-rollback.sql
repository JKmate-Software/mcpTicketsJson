-- Change: equipos-desarrolladores | Task: 3.1 | Respaldo de: pendientes/05-fn-mcp-acceso-desarrollador.sql
-- Objetivo: restaurar la función FN_MCP_ACCESO_DESARROLLADOR tal como estaba en crear antes del change.
-- Extraído de RDB$FUNCTION_SOURCE / RDB$FUNCTION_ARGUMENTS el 2026-12-05.

SET TERM ^ ;

CREATE OR ALTER FUNCTION FN_MCP_ACCESO_DESARROLLADOR (
  P_COD_DESARROLLADOR INTEGER
)
RETURNS SMALLINT
AS
/*
  Nombre: FN_MCP_ACCESO_DESARROLLADOR
  Descripcion: 1 si el usuario de la sesion puede ver las tareas del desarrollador
               P_COD_DESARROLLADOR. Perfil 0: siempre. Perfil 1: el propio o un companero
               (otro usuario que comparte al menos un cliente en MCP_USUARIOS_CLIENTES).
               Perfil 2: nunca (sin tareas).
  Ultima modificacion: 2026-11-21
*/
DECLARE VARIABLE V_PERFIL SMALLINT;
BEGIN
  V_PERFIL = FN_MCP_PERFIL();
  IF (V_PERFIL = 0) THEN
    RETURN 1;

  IF (V_PERFIL <> 1 OR P_COD_DESARROLLADOR IS NULL) THEN
    RETURN 0;

  IF (P_COD_DESARROLLADOR = FN_MCP_DESARROLLADOR_SESION()) THEN
    RETURN 1;

  IF (EXISTS (SELECT 1
              FROM MCP_USUARIOS_CLIENTES MIO
              JOIN MCP_USUARIOS_CLIENTES OTRO ON OTRO.COD_CLIENTE = MIO.COD_CLIENTE
              JOIN USUARIOS U ON U.COD_USUARIO = OTRO.COD_USUARIO
              WHERE MIO.COD_USUARIO = CAST(RDB$GET_CONTEXT('USER_SESSION', 'COD_USUARIO') AS INTEGER)
                AND U.COD_DESARROLLADOR = :P_COD_DESARROLLADOR)) THEN
    RETURN 1;

  RETURN 0;
END^

SET TERM ; ^
