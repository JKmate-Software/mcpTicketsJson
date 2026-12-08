-- Change: tickets-etapa-3-facturacion-metricas | Task: 1.4 | Base: crear | Por: agente | Aplicado: 2026-12-07
-- Objetivo: única definición de qué desarrolladores puede medir la sesión (verMetricasDeOtros) y con qué límite de cliente, para métricas y el filtro por equipo (design D5).
-- Inverso: DROP PROCEDURE PRV_MCP_ALCANCE_METRICAS; (antes, borrar los PROC_MCP_* que la usan)

SET TERM ^ ;

CREATE OR ALTER PROCEDURE PRV_MCP_ALCANCE_METRICAS
RETURNS (
  COD_DESARROLLADOR  INTEGER,
  COD_CLIENTE_LIMITE INTEGER
)
AS
DECLARE VARIABLE V_ALCANCE SMALLINT;
DECLARE VARIABLE V_YO INTEGER;
BEGIN
/*
  Nombre: PRV_MCP_ALCANCE_METRICAS
  Descripcion: PRIVADA. Desarrolladores cuyas métricas puede ver la sesión del MCP de tickets, con
               el cliente al que quedan limitadas. Es la única definición de la capacidad
               verMetricasDeOtros (design D5 de mapa-tools-tickets y de
               tickets-etapa-3-facturacion-metricas). Lee ALCANCE_METRICAS de PRV_MCP_SESION.
  Ultima modificacion: 2026-12-07

  Precondiciones: ninguna.

  Postcondiciones:
  - Cero filas si no hay sesión válida.
  - ALCANCE_METRICAS = 2 (ES_ADMIN): todos los DESARROLLADORES (también los inactivos, para que
    las métricas históricas los incluyan), con COD_CLIENTE_LIMITE NULL.
  - ALCANCE_METRICAS = 1 (líder de algún equipo activo): el desarrollador de la sesión con límite
    NULL, y los integrantes de los equipos activos (FECHA_BAJA NULL) que lidera:
      * integrante de algún equipo interno (COD_CLIENTE NULL) del líder: una fila con límite NULL;
      * si solo integra equipos externos del líder: una fila por cada cliente de esos equipos
        (COD_CLIENTE_LIMITE = cliente del equipo). Quien consume la lista cuenta una tarea si
        existe una fila del desarrollador con límite NULL o igual al cliente de la tarea.
  - ALCANCE_METRICAS = 0: solo el desarrollador de la sesión, si tiene uno, con límite NULL.
  - Un mismo desarrollador nunca aparece con límite NULL y con un cliente a la vez.
  - No modifica datos.
*/
  SELECT FIRST 1 S.ALCANCE_METRICAS, S.COD_DESARROLLADOR
  FROM PRV_MCP_SESION S
  INTO :V_ALCANCE, :V_YO;
  IF (V_ALCANCE IS NULL) THEN
    EXIT;

  IF (V_ALCANCE = 2) THEN
  BEGIN
    COD_CLIENTE_LIMITE = NULL;
    FOR
      SELECT D.COD_DESARROLLADOR
      FROM DESARROLLADORES D
      INTO :COD_DESARROLLADOR
    DO
      SUSPEND;
    EXIT;
  END

  IF (V_YO IS NULL) THEN
    EXIT;

  COD_DESARROLLADOR = V_YO;
  COD_CLIENTE_LIMITE = NULL;
  SUSPEND;

  IF (V_ALCANCE <> 1) THEN
    EXIT;

  /* Integrantes de algún equipo interno del líder: sin límite. */
  FOR
    SELECT DISTINCT I.COD_DESARROLLADOR
    FROM EQUIPOS_DESARROLLADORES E
    JOIN EQUIPOS_DES_INTEGRANTES I ON I.COD_EQUIPO_DES = E.COD_EQUIPO_DES
    WHERE E.COD_DESARROLLADOR_LIDER = :V_YO
      AND E.FECHA_BAJA IS NULL
      AND E.COD_CLIENTE IS NULL
      AND I.COD_DESARROLLADOR <> :V_YO
    INTO :COD_DESARROLLADOR
  DO
  BEGIN
    COD_CLIENTE_LIMITE = NULL;
    SUSPEND;
  END

  /* Integrantes solo de equipos externos del líder: una fila por cliente. */
  FOR
    SELECT DISTINCT I.COD_DESARROLLADOR, E.COD_CLIENTE
    FROM EQUIPOS_DESARROLLADORES E
    JOIN EQUIPOS_DES_INTEGRANTES I ON I.COD_EQUIPO_DES = E.COD_EQUIPO_DES
    WHERE E.COD_DESARROLLADOR_LIDER = :V_YO
      AND E.FECHA_BAJA IS NULL
      AND E.COD_CLIENTE IS NOT NULL
      AND I.COD_DESARROLLADOR <> :V_YO
      AND NOT EXISTS (
        SELECT 1
        FROM EQUIPOS_DESARROLLADORES E2
        JOIN EQUIPOS_DES_INTEGRANTES I2 ON I2.COD_EQUIPO_DES = E2.COD_EQUIPO_DES
        WHERE E2.COD_DESARROLLADOR_LIDER = :V_YO
          AND E2.FECHA_BAJA IS NULL
          AND E2.COD_CLIENTE IS NULL
          AND I2.COD_DESARROLLADOR = I.COD_DESARROLLADOR)
    INTO :COD_DESARROLLADOR, :COD_CLIENTE_LIMITE
  DO
    SUSPEND;
END^

SET TERM ; ^
