-- Change: tickets-etapa-1-desarrollador-cliente | Task: 2.4 | Base: crear | Por: agente | Aplicado: 2026-12-05
-- Objetivo: registros de horas con la única definición de "hora dudosa" (motivo y umbral por parámetro), filtrados por el alcance de la sesión (design D11).
-- Inverso: DROP PROCEDURE PRV_MCP_HORAS_BASE; (antes, borrar los PROC_MCP_* que la usan)

SET TERM ^ ;

CREATE OR ALTER PROCEDURE PRV_MCP_HORAS_BASE (
  P_DESDE      DATE,
  P_HASTA      DATE,
  P_UMBRAL_MIN INTEGER
)
RETURNS (
  COD_HORARIOS_DESARROLLADORES INTEGER,
  COD_DESARROLLADOR            INTEGER,
  DESARROLLADOR                VARCHAR(100),
  COD_ASIGNACION_JK3           INTEGER,
  TAREA                        TYPE OF COLUMN ASIGNACION_JK3.NOMBRE,
  COD_RECLAMO                  INTEGER,
  COD_CLIENTE                  INTEGER,
  CLIENTE                      TYPE OF COLUMN CLIENTES.NOMBRE,
  HORARIO_INICIO               TIMESTAMP,
  HORARIO_FIN                  TIMESTAMP,
  DURACION_MIN                 INTEGER,
  ES_DUDOSA                    SMALLINT,
  MOTIVO_DUDA                  VARCHAR(20),
  ES_EDITADO_MANUAL            SMALLINT
)
AS
DECLARE VARIABLE V_PERFIL SMALLINT;
DECLARE VARIABLE V_YO INTEGER;
BEGIN
/*
  Nombre: PRV_MCP_HORAS_BASE
  Descripcion: PRIVADA. Registros de HORARIOS_DESARROLLADORES con tarea, ticket, cliente,
               duración y la marca de duda. Es la única definición de "hora dudosa": la usan
               listar_horas y, en la etapa 3, métricas y facturación.
  Ultima modificacion: 2026-12-05

  Precondiciones:
  - P_UMBRAL_MIN > 0: lo pasa el MCP desde MCP_HORAS_DUDOSAS_MAX_HORAS (nunca fijo acá).
  - P_DESDE <= P_HASTA cuando ambos tienen valor (lo valida el público).

  Postcondiciones:
  - Registros con HORARIO_INICIO en [P_DESDE, P_HASTA] (cada extremo es opcional).
  - Alcance: perfil 0 todos; perfil 1 los propios y los de tareas que puede leer
    (FN_MCP_ACCESO_TAREA(tarea, 0) = 1); perfil 2 ninguno.
  - DURACION_MIN = minutos entre inicio y fin; NULL si el registro está abierto.
  - MOTIVO_DUDA (spec horas-registradas):
      'SIN_DETENER'       sin fin e iniciado antes de hoy (un registro abierto de hoy no es dudoso);
      'DURACION_EXCESIVA' cerrado y con DURACION_MIN > P_UMBRAL_MIN.
    Con los dos motivos gana SIN_DETENER. Un registro confiable trae MOTIVO_DUDA NULL y ES_DUDOSA 0.
  - Los editados a mano (ES_EDITADO_MANUAL) se listan como vienen (su tratamiento es de la etapa 3).
  - COD_CLIENTE = ASIGNACION_JK3.COD_EMPRESA; si es nulo, el cliente del ticket de la tarea.
  - No modifica datos.
*/
  V_PERFIL = FN_MCP_PERFIL();
  IF (V_PERFIL = 2) THEN
    EXIT;
  V_YO = FN_MCP_DESARROLLADOR_SESION();

  FOR
    SELECT H.COD_HORARIOS_DESARROLLADORES, H.COD_DESARROLLADOR,
           COALESCE((SELECT FIRST 1 COALESCE(U.NOMBRE, U.ALIAS)
                     FROM USUARIOS U
                     WHERE U.COD_DESARROLLADOR = H.COD_DESARROLLADOR
                     ORDER BY IIF(U.ALIAS STARTING WITH 'DEV-', 1, 0), U.COD_USUARIO), D.NOMBRE),
           H.COD_ASIGNACION_JK3, A.NOMBRE,
           IIF(TRIM(A.NRO_TICKET) SIMILAR TO '[0-9]{1,9}', CAST(TRIM(A.NRO_TICKET) AS INTEGER), NULL),
           A.COD_EMPRESA,
           H.HORARIO_INICIO, H.HORARIO_FIN, COALESCE(H.ES_EDITADO_MANUAL, 0)
    FROM HORARIOS_DESARROLLADORES H
    LEFT JOIN ASIGNACION_JK3 A ON A.COD_ASIGNACION_JK3 = H.COD_ASIGNACION_JK3
    LEFT JOIN DESARROLLADORES D ON D.COD_DESARROLLADOR = H.COD_DESARROLLADOR
    WHERE (:P_DESDE IS NULL OR H.HORARIO_INICIO >= :P_DESDE)
      AND (:P_HASTA IS NULL OR H.HORARIO_INICIO < DATEADD(1 DAY TO :P_HASTA))
      AND (:V_PERFIL = 0
           OR H.COD_DESARROLLADOR = :V_YO
           OR (H.COD_ASIGNACION_JK3 IS NOT NULL AND FN_MCP_ACCESO_TAREA(H.COD_ASIGNACION_JK3, 0) = 1))
    INTO :COD_HORARIOS_DESARROLLADORES, :COD_DESARROLLADOR, :DESARROLLADOR,
         :COD_ASIGNACION_JK3, :TAREA, :COD_RECLAMO, :COD_CLIENTE,
         :HORARIO_INICIO, :HORARIO_FIN, :ES_EDITADO_MANUAL
  DO
  BEGIN
    IF (COD_CLIENTE IS NULL AND COD_RECLAMO IS NOT NULL) THEN
      SELECT R.COD_CLIENTE FROM RECLAMOS R WHERE R.COD_RECLAMO = :COD_RECLAMO INTO :COD_CLIENTE;
    CLIENTE = NULL;
    IF (COD_CLIENTE IS NOT NULL) THEN
      SELECT C.NOMBRE FROM CLIENTES C WHERE C.COD_CLIENTE = :COD_CLIENTE INTO :CLIENTE;

    DURACION_MIN = IIF(HORARIO_FIN IS NULL, NULL, DATEDIFF(MINUTE FROM HORARIO_INICIO TO HORARIO_FIN));

    MOTIVO_DUDA = NULL;
    IF (HORARIO_FIN IS NULL AND CAST(HORARIO_INICIO AS DATE) < CURRENT_DATE) THEN
      MOTIVO_DUDA = 'SIN_DETENER';
    ELSE IF (DURACION_MIN > :P_UMBRAL_MIN) THEN
      MOTIVO_DUDA = 'DURACION_EXCESIVA';
    ES_DUDOSA = IIF(MOTIVO_DUDA IS NULL, 0, 1);

    SUSPEND;
  END
END^

SET TERM ; ^
