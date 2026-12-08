-- Change: tickets-etapa-1-desarrollador-cliente | Task: 3.5 | Base: crear | Por: agente | Aplicado: 2026-12-06
-- Objetivo: validación común de una tarea (sesión, existencia, alcance) y detalle de una tarea para obtener_tarea (spec listado-tareas, design D5).
-- Inverso: DROP PROCEDURE PROC_MCP_GET_TAREA; DROP PROCEDURE PRV_MCP_VALIDA_TAREA; (antes, borrar 13, que usa la validación)

SET TERM ^ ;

CREATE OR ALTER PROCEDURE PRV_MCP_VALIDA_TAREA (
  P_COD_ASIGNACION INTEGER
)
RETURNS (
  COD_ERROR     VARCHAR(20),
  ENTIDAD       VARCHAR(30),
  MENSAJE_ERROR VARCHAR(255),
  PERFIL        SMALLINT
)
AS
BEGIN
/*
  Nombre: PRV_MCP_VALIDA_TAREA
  Descripcion: PRIVADA. Validación común de los PROC_MCP_* que reciben una tarea: sesión válida,
               tarea obligatoria, existente y dentro del alcance de lectura.
  Ultima modificacion: 2026-12-06

  Postcondiciones:
  - Siempre una fila. COD_ERROR NULL = válida (PERFIL trae el perfil de la sesión).
  - Si no: NO_AUTORIZADO (sesión sin usuario válido), INVALIDO (sin tarea), NO_ENCONTRADO con
    ENTIDAD 'tarea', o SIN_ACCESO (perfil 2 siempre; perfil 1 si FN_MCP_ACCESO_TAREA(tarea, 0) = 0).
    El mensaje de SIN_ACCESO no revela datos de la tarea.
  - No modifica datos.
*/
  COD_ERROR = NULL; ENTIDAD = NULL; MENSAJE_ERROR = '';

  SELECT S.PERFIL FROM PRV_MCP_SESION S INTO :PERFIL;
  IF (ROW_COUNT = 0) THEN
  BEGIN
    COD_ERROR = 'NO_AUTORIZADO';
    MENSAJE_ERROR = 'La sesión no tiene un usuario válido o el usuario está dado de baja';
  END
  ELSE IF (P_COD_ASIGNACION IS NULL) THEN
  BEGIN
    COD_ERROR = 'INVALIDO';
    MENSAJE_ERROR = 'Falta el número de tarea';
  END
  ELSE IF (NOT EXISTS (SELECT 1 FROM ASIGNACION_JK3 A WHERE A.COD_ASIGNACION_JK3 = :P_COD_ASIGNACION)) THEN
  BEGIN
    COD_ERROR = 'NO_ENCONTRADO';
    ENTIDAD = 'tarea';
    MENSAJE_ERROR = 'La tarea ' || P_COD_ASIGNACION || ' no existe';
  END
  ELSE IF (PERFIL = 2 OR (PERFIL = 1 AND FN_MCP_ACCESO_TAREA(:P_COD_ASIGNACION, 0) = 0)) THEN
  BEGIN
    COD_ERROR = 'SIN_ACCESO';
    MENSAJE_ERROR = 'No tenés acceso a la tarea ' || P_COD_ASIGNACION;
  END

  SUSPEND;
END^

CREATE OR ALTER PROCEDURE PROC_MCP_GET_TAREA (
  P_COD_ASIGNACION INTEGER
)
RETURNS (
  RESULTADO               SMALLINT,
  MENSAJE_ERROR           VARCHAR(255),
  COD_ERROR               VARCHAR(20),
  ENTIDAD                 VARCHAR(30),
  COD_ASIGNACION_JK3      INTEGER,
  NOMBRE                  TYPE OF COLUMN ASIGNACION_JK3.NOMBRE,
  DESCRIPCION             BLOB SUB_TYPE 1,
  ESTADO_ASIGNACION       TYPE OF COLUMN ASIGNACION_JK3.ESTADO_ASIGNACION,
  PRIORIDAD               INTEGER,
  COD_TIPO_ASIGNACION_JK3 INTEGER,
  TIPO_ASIGNACION         TYPE OF COLUMN TIPO_ASIGNACION_JK3.NOMBRE,
  COD_RECLAMO             INTEGER,
  COD_CLIENTE             INTEGER,
  CLIENTE                 TYPE OF COLUMN CLIENTES.NOMBRE,
  COD_DESARROLLADOR       INTEGER,
  DESARROLLADOR           VARCHAR(100),
  COD_DESARROLLADOR_RESP  INTEGER,
  DESARROLLADOR_RESP      VARCHAR(100),
  HORAS_ESTIMADAS         INTEGER,
  FECHA_COMPROMISO        DATE,
  FECHA_FIN               TIMESTAMP,
  VENCIDA                 SMALLINT,
  DIAS_SIN_MOVIMIENTO     INTEGER,
  FECHA_HORA_CREA         TIMESTAMP
)
AS
BEGIN
/*
  Nombre: PROC_MCP_GET_TAREA
  Descripcion: PÚBLICA (MCP). Una tarea por número, con descripción completa, aunque no sea de
               quien pregunta, si está en el alcance de la sesión (spec listado-tareas).
  Ultima modificacion: 2026-12-06

  Postcondiciones:
  - Error (1 fila, RESULTADO = 0) según PRV_MCP_VALIDA_TAREA.
  - Si no, 1 fila con RESULTADO = 1 y la forma de PRV_MCP_TAREAS_BASE (incluye descansos).
  - Los comentarios los trae PROC_MCP_LIST_COMENT_TAREA. No modifica datos.
*/
  RESULTADO = 0;
  SELECT V.COD_ERROR, V.ENTIDAD, V.MENSAJE_ERROR FROM PRV_MCP_VALIDA_TAREA(:P_COD_ASIGNACION) V
  INTO :COD_ERROR, :ENTIDAD, :MENSAJE_ERROR;
  IF (COD_ERROR IS NOT NULL) THEN
  BEGIN SUSPEND; EXIT; END

  FOR
    SELECT T.COD_ASIGNACION_JK3, T.NOMBRE, T.DESCRIPCION, T.ESTADO_ASIGNACION, T.PRIORIDAD,
           T.COD_TIPO_ASIGNACION_JK3, T.TIPO_ASIGNACION, T.COD_RECLAMO, T.COD_CLIENTE, T.CLIENTE,
           T.COD_DESARROLLADOR, T.DESARROLLADOR, T.COD_DESARROLLADOR_RESP, T.DESARROLLADOR_RESP,
           T.HORAS_ESTIMADAS, T.FECHA_COMPROMISO, T.FECHA_FIN, T.VENCIDA, T.DIAS_SIN_MOVIMIENTO,
           T.FECHA_HORA_CREA
    FROM PRV_MCP_TAREAS_BASE(:P_COD_ASIGNACION, NULL, NULL, NULL, NULL, 0, NULL, NULL, NULL, 1) T
    INTO :COD_ASIGNACION_JK3, :NOMBRE, :DESCRIPCION, :ESTADO_ASIGNACION, :PRIORIDAD,
         :COD_TIPO_ASIGNACION_JK3, :TIPO_ASIGNACION, :COD_RECLAMO, :COD_CLIENTE, :CLIENTE,
         :COD_DESARROLLADOR, :DESARROLLADOR, :COD_DESARROLLADOR_RESP, :DESARROLLADOR_RESP,
         :HORAS_ESTIMADAS, :FECHA_COMPROMISO, :FECHA_FIN, :VENCIDA, :DIAS_SIN_MOVIMIENTO,
         :FECHA_HORA_CREA
  DO
  BEGIN
    RESULTADO = 1; MENSAJE_ERROR = ''; COD_ERROR = NULL;
    SUSPEND;
    EXIT;
  END

  COD_ERROR = 'NO_ENCONTRADO';
  ENTIDAD = 'tarea';
  MENSAJE_ERROR = 'La tarea ' || P_COD_ASIGNACION || ' no existe';
  SUSPEND;
END^

SET TERM ; ^
