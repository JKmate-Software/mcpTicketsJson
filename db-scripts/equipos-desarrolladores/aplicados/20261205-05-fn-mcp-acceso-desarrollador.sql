-- Change: equipos-desarrolladores | Task: 3.3 | Base: crear | Por: agente | Aplicado: 2026-12-05
-- Objetivo: FN_MCP_ACCESO_DESARROLLADOR: para perfil 1, compañero = comparte un equipo externo activo (design D4), en lugar de compartir un cliente en MCP_USUARIOS_CLIENTES. Misma firma.
-- Inverso: ver rollback/05-fn-mcp-acceso-desarrollador-rollback.sql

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
               (los dos participan, FN_MCP_PARTICIPA_EQUIPO, de un mismo equipo externo activo).
               Ojo: con un interno prestado, "1" no habilita todas sus tareas; los listados
               filtran ademas por FN_MCP_ACCESO_TAREA (design D5).
               Perfil 2: nunca (sin tareas).
  Ultima modificacion: 2026-12-05
*/
DECLARE VARIABLE V_PERFIL SMALLINT;
DECLARE VARIABLE V_YO INTEGER;
BEGIN
  V_PERFIL = FN_MCP_PERFIL();
  IF (V_PERFIL = 0) THEN
    RETURN 1;

  IF (V_PERFIL <> 1 OR P_COD_DESARROLLADOR IS NULL) THEN
    RETURN 0;

  V_YO = FN_MCP_DESARROLLADOR_SESION();
  IF (V_YO IS NULL) THEN
    RETURN 0;

  IF (P_COD_DESARROLLADOR = V_YO) THEN
    RETURN 1;

  IF (EXISTS (SELECT 1
              FROM EQUIPOS_DESARROLLADORES E
              WHERE E.COD_CLIENTE IS NOT NULL
                AND E.FECHA_BAJA IS NULL
                AND FN_MCP_PARTICIPA_EQUIPO(E.COD_EQUIPO_DES, :V_YO) = 1
                AND FN_MCP_PARTICIPA_EQUIPO(E.COD_EQUIPO_DES, :P_COD_DESARROLLADOR) = 1)) THEN
    RETURN 1;

  RETURN 0;
END^

SET TERM ; ^
