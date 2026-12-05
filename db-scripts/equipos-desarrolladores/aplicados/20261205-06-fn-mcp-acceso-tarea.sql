-- Change: equipos-desarrolladores | Task: 3.3 | Base: crear | Por: agente | Aplicado: 2026-12-05
-- Objetivo: FN_MCP_ACCESO_TAREA: para perfil 1 en modo 0, la tarea de un compañero solo si comparten un equipo externo activo del cliente de la tarea (design D4). Modo 1 sin cambios. Misma firma.
-- Inverso: ver rollback/06-fn-mcp-acceso-tarea-rollback.sql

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
               P_SOLO_PROPIA = 0: propia, o de un companero con el que participa
               (FN_MCP_PARTICIPA_EQUIPO) de un equipo externo activo DEL CLIENTE DE LA TAREA
               (leer, comentar). Cliente de la tarea: ASIGNACION_JK3.COD_EMPRESA; si es nulo y
               NRO_TICKET es numerico, RECLAMOS.COD_CLIENTE. Sin cliente: solo la propia.
               Perfil 0: siempre. Perfil 2: nunca.
  Ultima modificacion: 2026-12-05
*/
DECLARE VARIABLE V_PERFIL SMALLINT;
DECLARE VARIABLE V_YO INTEGER;
DECLARE VARIABLE V_COD_DESARROLLADOR_TAREA INTEGER;
DECLARE VARIABLE V_COD_CLIENTE INTEGER;
DECLARE VARIABLE V_NRO_TICKET VARCHAR(20);
BEGIN
  V_PERFIL = FN_MCP_PERFIL();
  IF (V_PERFIL = 0) THEN
    RETURN 1;

  IF (V_PERFIL <> 1) THEN
    RETURN 0;

  V_COD_DESARROLLADOR_TAREA = NULL;
  V_COD_CLIENTE = NULL;
  V_NRO_TICKET = NULL;
  SELECT A.COD_DESARROLLADOR, A.COD_EMPRESA, TRIM(A.NRO_TICKET)
  FROM ASIGNACION_JK3 A
  WHERE A.COD_ASIGNACION_JK3 = :P_COD_ASIGNACION_JK3
  INTO :V_COD_DESARROLLADOR_TAREA, :V_COD_CLIENTE, :V_NRO_TICKET;

  IF (V_COD_DESARROLLADOR_TAREA IS NULL) THEN
    RETURN 0;

  V_YO = FN_MCP_DESARROLLADOR_SESION();
  IF (V_YO IS NULL) THEN
    RETURN 0;

  IF (V_COD_DESARROLLADOR_TAREA = V_YO) THEN
    RETURN 1;

  IF (COALESCE(P_SOLO_PROPIA, 1) = 1) THEN
    RETURN 0;

  IF (V_COD_CLIENTE IS NULL AND V_NRO_TICKET SIMILAR TO '[0-9]{1,9}') THEN
    SELECT R.COD_CLIENTE
    FROM RECLAMOS R
    WHERE R.COD_RECLAMO = CAST(:V_NRO_TICKET AS INTEGER)
    INTO :V_COD_CLIENTE;

  IF (V_COD_CLIENTE IS NULL) THEN
    RETURN 0;

  IF (EXISTS (SELECT 1
              FROM EQUIPOS_DESARROLLADORES E
              WHERE E.COD_CLIENTE = :V_COD_CLIENTE
                AND E.FECHA_BAJA IS NULL
                AND FN_MCP_PARTICIPA_EQUIPO(E.COD_EQUIPO_DES, :V_YO) = 1
                AND FN_MCP_PARTICIPA_EQUIPO(E.COD_EQUIPO_DES, :V_COD_DESARROLLADOR_TAREA) = 1)) THEN
    RETURN 1;

  RETURN 0;
END^

SET TERM ; ^
