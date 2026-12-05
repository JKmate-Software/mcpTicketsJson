-- Change: equipos-desarrolladores | Task: 3.3 | Base: crear | Por: agente | Aplicado: 2026-12-05
-- Objetivo: FN_MCP_ACCESO_CLIENTE lee los equipos externos activos para el perfil 1, en lugar de MCP_USUARIOS_CLIENTES (design D4). Misma firma.
-- Inverso: ver rollback/04-fn-mcp-acceso-cliente-rollback.sql

SET TERM ^ ;

CREATE OR ALTER FUNCTION FN_MCP_ACCESO_CLIENTE (
  P_COD_CLIENTE INTEGER
)
RETURNS SMALLINT
AS
/*
  Nombre: FN_MCP_ACCESO_CLIENTE
  Descripcion: 1 si el usuario de la sesion puede ver el cliente P_COD_CLIENTE.
               Perfil 0: siempre 1. Perfil 1: su desarrollador participa (FN_MCP_PARTICIPA_EQUIPO)
               de un equipo externo activo de ese cliente (EQUIPOS_DESARROLLADORES con
               COD_CLIENTE = P_COD_CLIENTE y FECHA_BAJA nula); sin desarrollador, 0.
               Perfil 2: clientes en CLIENTES_USUARIOS. Cliente NULL = 0.
  Ultima modificacion: 2026-12-05
*/
DECLARE VARIABLE V_PERFIL SMALLINT;
DECLARE VARIABLE V_COD_USUARIO INTEGER;
DECLARE VARIABLE V_YO INTEGER;
BEGIN
  V_PERFIL = FN_MCP_PERFIL();
  IF (V_PERFIL = 0) THEN
    RETURN 1;

  IF (P_COD_CLIENTE IS NULL) THEN
    RETURN 0;

  IF (V_PERFIL = 1) THEN
  BEGIN
    V_YO = FN_MCP_DESARROLLADOR_SESION();
    IF (V_YO IS NULL) THEN
      RETURN 0;

    IF (EXISTS (SELECT 1
                FROM EQUIPOS_DESARROLLADORES E
                WHERE E.COD_CLIENTE = :P_COD_CLIENTE
                  AND E.FECHA_BAJA IS NULL
                  AND FN_MCP_PARTICIPA_EQUIPO(E.COD_EQUIPO_DES, :V_YO) = 1)) THEN
      RETURN 1;
  END
  ELSE
  BEGIN
    V_COD_USUARIO = CAST(RDB$GET_CONTEXT('USER_SESSION', 'COD_USUARIO') AS INTEGER);
    IF (EXISTS (SELECT 1
                FROM CLIENTES_USUARIOS CU
                WHERE CU.COD_USUARIO = :V_COD_USUARIO
                  AND CU.COD_CLIENTE = :P_COD_CLIENTE)) THEN
      RETURN 1;
  END

  RETURN 0;
END^

SET TERM ; ^
