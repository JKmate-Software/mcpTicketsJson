-- Change: tickets-etapa-1-desarrollador-cliente | Task: 4.9 | Base: crear | Por: agente | Aplicado: 2026-12-06
-- Objetivo: alta de una tarea para crear_tarea sobre SET_ASIGNACION_JK3, con la identidad forzada desde la sesión (spec escritura-tareas, design D1, D3 y D14).
-- Inverso: DROP PROCEDURE PROC_MCP_INS_TAREA;

SET TERM ^ ;

CREATE OR ALTER PROCEDURE PROC_MCP_INS_TAREA (
  P_NOMBRE            VARCHAR(200),
  P_DESCRIPCION       BLOB SUB_TYPE 1,
  P_COD_DESARROLLADOR INTEGER,
  P_COD_RECLAMO       INTEGER,
  P_COD_TIPO          INTEGER,
  P_HORAS_ESTIMADAS   INTEGER,
  P_FECHA_COMPROMISO  DATE,
  P_PRIORIDAD         INTEGER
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
DECLARE VARIABLE V_PERFIL SMALLINT;
DECLARE VARIABLE V_DES_SESION INTEGER;
DECLARE VARIABLE V_CAP_TAREAS SMALLINT;
DECLARE VARIABLE V_SOLO_LECTURA SMALLINT;
DECLARE VARIABLE V_DES_DESTINO INTEGER;
DECLARE VARIABLE V_RES_NEGOCIO INTEGER;
DECLARE VARIABLE V_MSJ_NEGOCIO VARCHAR(300);
DECLARE VARIABLE V_COD_NUEVO INTEGER;
BEGIN
/*
  Nombre: PROC_MCP_INS_TAREA
  Descripcion: PÚBLICA (MCP). Crea una tarea (crear_tarea) delegando en SET_ASIGNACION_JK3. El
               usuario y el desarrollador creador salen de PRV_MCP_SESION: no hay parámetro para
               ninguno de los dos (design D1).
  Ultima modificacion: 2026-12-06

  Precondiciones:
  - Los nombres (desarrollador, tipo) ya vienen resueltos a código por la tool (design D4).
  - La tool abre la transacción y hace commit o rollback; con previsualizar hace rollback siempre
    (design D3). Este SP no hace commit.

  Postcondiciones:
  - Error (1 fila, RESULTADO = 0), sin grabar nada:
      NO_AUTORIZADO  sesión sin usuario válido.
      SOLO_LECTURA   la sesión no tiene ninguna capacidad de escritura.
      SIN_ACCESO     sin gestionarTareas (con mensaje propio si falta el desarrollador asociado),
                     desarrollador destino o ticket fuera del alcance.
      INVALIDO       nombre vacío, horas estimadas negativas.
      NO_ENCONTRADO  ENTIDAD 'desarrollador', 'ticket' o 'tipoTarea'.
  - P_COD_DESARROLLADOR NULL = el desarrollador de la sesión ("yo").
  - Si SET_ASIGNACION_JK3 responde RESULTADO <> 1, sale con INVALIDO y su mensaje: la tool hace
    rollback. EXC_MCP_SIN_ACCESO de los SP de negocio se propaga (la tool la traduce a SIN_ACCESO).
  - Éxito: 1 fila con RESULTADO = 1 y la tarea creada con la forma de PROC_MCP_GET_TAREA.
*/
  RESULTADO = 0;
  MENSAJE_ERROR = '';

  SELECT S.PERFIL, S.COD_DESARROLLADOR, S.CAP_GESTIONAR_TAREAS, S.SOLO_LECTURA
  FROM PRV_MCP_SESION S
  INTO :V_PERFIL, :V_DES_SESION, :V_CAP_TAREAS, :V_SOLO_LECTURA;
  IF (ROW_COUNT = 0) THEN
  BEGIN
    COD_ERROR = 'NO_AUTORIZADO';
    MENSAJE_ERROR = 'La sesión no tiene un usuario válido o el usuario está dado de baja';
    SUSPEND; EXIT;
  END

  IF (V_SOLO_LECTURA = 1) THEN
  BEGIN
    COD_ERROR = 'SOLO_LECTURA';
    MENSAJE_ERROR = 'El usuario solo tiene permisos de lectura';
    SUSPEND; EXIT;
  END

  IF (V_CAP_TAREAS = 0) THEN
  BEGIN
    COD_ERROR = 'SIN_ACCESO';
    IF (V_PERFIL <> 2 AND V_DES_SESION IS NULL) THEN
      MENSAJE_ERROR = 'El usuario no tiene un desarrollador asociado: no puede gestionar tareas';
    ELSE
      MENSAJE_ERROR = 'El usuario no puede gestionar tareas';
    SUSPEND; EXIT;
  END

  IF (TRIM(COALESCE(P_NOMBRE, '')) = '') THEN
  BEGIN
    COD_ERROR = 'INVALIDO';
    MENSAJE_ERROR = 'Falta el nombre de la tarea';
    SUSPEND; EXIT;
  END

  IF (P_HORAS_ESTIMADAS < 0) THEN
  BEGIN
    COD_ERROR = 'INVALIDO';
    MENSAJE_ERROR = 'Las horas estimadas no pueden ser negativas';
    SUSPEND; EXIT;
  END

  V_DES_DESTINO = COALESCE(P_COD_DESARROLLADOR, V_DES_SESION);
  IF (NOT EXISTS (SELECT 1 FROM DESARROLLADORES D WHERE D.COD_DESARROLLADOR = :V_DES_DESTINO)) THEN
  BEGIN
    COD_ERROR = 'NO_ENCONTRADO';
    ENTIDAD = 'desarrollador';
    MENSAJE_ERROR = 'El desarrollador ' || V_DES_DESTINO || ' no existe';
    SUSPEND; EXIT;
  END
  IF (V_PERFIL <> 0 AND FN_MCP_ACCESO_DESARROLLADOR(:V_DES_DESTINO) = 0) THEN
  BEGIN
    COD_ERROR = 'SIN_ACCESO';
    MENSAJE_ERROR = 'No podés asignarle tareas al desarrollador ' || V_DES_DESTINO;
    SUSPEND; EXIT;
  END

  IF (P_COD_RECLAMO IS NOT NULL) THEN
  BEGIN
    IF (NOT EXISTS (SELECT 1 FROM RECLAMOS R WHERE R.COD_RECLAMO = :P_COD_RECLAMO)) THEN
    BEGIN
      COD_ERROR = 'NO_ENCONTRADO';
      ENTIDAD = 'ticket';
      MENSAJE_ERROR = 'El ticket ' || P_COD_RECLAMO || ' no existe';
      SUSPEND; EXIT;
    END
    IF (FN_MCP_ACCESO_TICKET(:P_COD_RECLAMO) = 0) THEN
    BEGIN
      COD_ERROR = 'SIN_ACCESO';
      MENSAJE_ERROR = 'No tenés acceso al ticket ' || P_COD_RECLAMO;
      SUSPEND; EXIT;
    END
  END

  IF (P_COD_TIPO IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM TIPO_ASIGNACION_JK3 T WHERE T.COD_TIPO_ASIGNACION_JK3 = :P_COD_TIPO)) THEN
  BEGIN
    COD_ERROR = 'NO_ENCONTRADO';
    ENTIDAD = 'tipoTarea';
    MENSAJE_ERROR = 'El tipo de tarea ' || P_COD_TIPO || ' no existe';
    SUSPEND; EXIT;
  END

  SELECT N.RESULTADO, N.MENSAJE, N.COD_ASIGNACION_JK3_NUEVO
  FROM SET_ASIGNACION_JK3(
         :P_COD_RECLAMO,        /* NRO_TICKET (VARCHAR: se castea) */
         :V_DES_DESTINO,        /* COD_DESARROLLADOR */
         TRIM(:P_NOMBRE),       /* NOMBRE */
         :P_DESCRIPCION,        /* DESCRIPCION */
         :V_DES_SESION,         /* COD_DESARROLLADOR_CREA: siempre la sesión */
         :P_HORAS_ESTIMADAS,    /* HORAS_ESTIMADAS */
         0,                     /* ES_DESCANSO */
         :P_PRIORIDAD,          /* PRIORIDAD */
         :P_COD_TIPO,           /* COD_TIPO_ASIGNACION_JK3 */
         NULL,                  /* COD_PROCESO_SISTEMA */
         NULL,                  /* COD_EMPRESA: SET_ASIGNACION_JK3 toma el cliente del ticket */
         NULL,                  /* COD_DESARROLLADOR_RESP */
         :P_FECHA_COMPROMISO) N /* FECHA_COMPROMISO */
  INTO :V_RES_NEGOCIO, :V_MSJ_NEGOCIO, :V_COD_NUEVO;

  IF (COALESCE(V_RES_NEGOCIO, 0) <> 1 OR V_COD_NUEVO IS NULL) THEN
  BEGIN
    COD_ERROR = 'INVALIDO';
    MENSAJE_ERROR = COALESCE(NULLIF(TRIM(V_MSJ_NEGOCIO), ''), 'No se pudo crear la tarea');
    SUSPEND; EXIT;
  END

  FOR
    SELECT T.COD_ASIGNACION_JK3, T.NOMBRE, T.DESCRIPCION, T.ESTADO_ASIGNACION, T.PRIORIDAD,
           T.COD_TIPO_ASIGNACION_JK3, T.TIPO_ASIGNACION, T.COD_RECLAMO, T.COD_CLIENTE, T.CLIENTE,
           T.COD_DESARROLLADOR, T.DESARROLLADOR, T.COD_DESARROLLADOR_RESP, T.DESARROLLADOR_RESP,
           T.HORAS_ESTIMADAS, T.FECHA_COMPROMISO, T.FECHA_FIN, T.VENCIDA, T.DIAS_SIN_MOVIMIENTO,
           T.FECHA_HORA_CREA
    FROM PRV_MCP_TAREAS_BASE(:V_COD_NUEVO, NULL, NULL, NULL, NULL, 0, NULL, NULL, NULL, 1) T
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

  /* Creada pero fuera del alcance de lectura de la sesión: no debería pasar (el destino ya se
     validó). Se informa el número para no perder la referencia. */
  RESULTADO = 1;
  COD_ASIGNACION_JK3 = V_COD_NUEVO;
  SUSPEND;
END^

SET TERM ; ^
