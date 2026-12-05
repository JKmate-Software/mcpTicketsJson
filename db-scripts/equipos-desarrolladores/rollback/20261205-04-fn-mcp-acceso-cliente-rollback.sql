-- Change: equipos-desarrolladores | Task: 3.1 | Respaldo de: pendientes/04-fn-mcp-acceso-cliente.sql
-- Objetivo: restaurar la función FN_MCP_ACCESO_CLIENTE tal como estaba en crear antes del change.
-- Extraído de RDB$FUNCTION_SOURCE / RDB$FUNCTION_ARGUMENTS el 2026-12-05.

SET TERM ^ ;

CREATE OR ALTER FUNCTION FN_MCP_ACCESO_CLIENTE (
  P_COD_CLIENTE INTEGER
)
RETURNS SMALLINT
AS
/*
  Nombre: FN_MCP_ACCESO_CLIENTE
  Descripcion: 1 si el usuario de la sesion puede ver el cliente P_COD_CLIENTE.
               Perfil 0: siempre 1. Perfil 1: clientes en MCP_USUARIOS_CLIENTES.
               Perfil 2: clientes en CLIENTES_USUARIOS. Cliente NULL = 0.
  Ultima modificacion: 2026-11-21
*/
DECLARE VARIABLE V_PERFIL SMALLINT;
DECLARE VARIABLE V_COD_USUARIO INTEGER;
BEGIN
  V_PERFIL = FN_MCP_PERFIL();
  IF (V_PERFIL = 0) THEN
    RETURN 1;

  IF (P_COD_CLIENTE IS NULL) THEN
    RETURN 0;

  V_COD_USUARIO = CAST(RDB$GET_CONTEXT('USER_SESSION', 'COD_USUARIO') AS INTEGER);

  IF (V_PERFIL = 1) THEN
  BEGIN
    IF (EXISTS (SELECT 1
                FROM MCP_USUARIOS_CLIENTES X
                WHERE X.COD_USUARIO = :V_COD_USUARIO
                  AND X.COD_CLIENTE = :P_COD_CLIENTE)) THEN
      RETURN 1;
  END
  ELSE
  BEGIN
    IF (EXISTS (SELECT 1
                FROM CLIENTES_USUARIOS CU
                WHERE CU.COD_USUARIO = :V_COD_USUARIO
                  AND CU.COD_CLIENTE = :P_COD_CLIENTE)) THEN
      RETURN 1;
  END

  RETURN 0;
END^

SET TERM ; ^
