-- Change: tickets-etapa-1-desarrollador-cliente | Task: 4.9 | Base: crear | Por: agente | Aplicado: 2026-12-06
-- Objetivo: avance de una tarea en una llamada para registrar_avance_tarea: comentario sin duplicar, estado y mensaje al cliente opcional (spec escritura-tareas, design D8 y D14).
-- Inverso: DROP PROCEDURE PROC_MCP_INS_AVANCE_TAREA;

SET TERM ^ ;

CREATE OR ALTER PROCEDURE PROC_MCP_INS_AVANCE_TAREA (
  P_COD_ASIGNACION  INTEGER,
  P_COMENTARIO      BLOB SUB_TYPE 1,
  P_ESTADO          VARCHAR(35),
  P_MENSAJE_CLIENTE BLOB SUB_TYPE 1
)
RETURNS (
  RESULTADO               SMALLINT,
  MENSAJE_ERROR           VARCHAR(255),
  COD_ERROR               VARCHAR(20),
  ENTIDAD                 VARCHAR(30),
  COD_MENSAJES_ASIGNACION INTEGER,
  YA_EXISTIA              SMALLINT,
  ESTADO_ASIGNACION       VARCHAR(35),
  COD_RECLAMO             INTEGER,
  COD_MENSAJE_CLIENTE     INTEGER
)
AS
DECLARE VARIABLE V_PERFIL SMALLINT;
DECLARE VARIABLE V_COD_USUARIO INTEGER;
DECLARE VARIABLE V_DES_SESION INTEGER;
DECLARE VARIABLE V_CAP_TAREAS SMALLINT;
DECLARE VARIABLE V_CAP_MENSAJE SMALLINT;
DECLARE VARIABLE V_SOLO_LECTURA SMALLINT;
DECLARE VARIABLE V_NRO_TICKET VARCHAR(20);
DECLARE VARIABLE V_DES_DUENO INTEGER;
DECLARE VARIABLE V_RES_NEGOCIO INTEGER;
DECLARE VARIABLE V_MSJ_NEGOCIO VARCHAR(300);
DECLARE VARIABLE V_OK SMALLINT;
DECLARE VARIABLE V_ESTADO_EFECTIVO VARCHAR(35);
BEGIN
/*
  Nombre: PROC_MCP_INS_AVANCE_TAREA
  Descripcion: PÚBLICA (MCP). Registra el avance de una tarea (registrar_avance_tarea): comentario,
               estado opcional y mensaje opcional al cliente en el ticket de la tarea (design D8).
               Usuario y desarrollador salen de PRV_MCP_SESION.
  Ultima modificacion: 2026-12-06

  Precondiciones:
  - La tool abre la transacción y hace commit o rollback de todo (design D3). Este SP no hace commit.

  Postcondiciones:
  - Error (1 fila, RESULTADO = 0). Todo lo que se valida acá corre antes de grabar:
      NO_AUTORIZADO, SOLO_LECTURA, SIN_ACCESO (sin gestionarTareas; tarea fuera del alcance; con
      mensaje: sin mensajeAlCliente o ticket fuera del alcance), INVALIDO (comentario vacío,
      estado fuera de la lista, mensaje en una tarea sin ticket, mensaje de más de 3000
      caracteres, error de un SP de negocio con su mensaje), NO_ENCONTRADO con ENTIDAD 'tarea'.
  - Comentario: si la tarea ya tiene uno con el mismo texto, no inserta y devuelve YA_EXISTIA = 1
    con su código. Si no, PROC_INSERT_MENSAJES_ASIGNACION con COD_CATEGORIA_MENSAJE NULL (como la
    mayoría de los comentarios de JK3, decidido el 2026-12-06) y el código se recupera con el
    último de la tarea y el usuario.
  - Estado: SET_ORDEN_KANBAN_ASIGNACION con el desarrollador dueño de la tarea, arriba de la
    columna. ESTADO_ASIGNACION es el estado efectivo (el actual si no se pidió cambio).
  - Mensaje: PROC_INS_MEN_TICKET_PORTAL con P_ES_INTERNO = 0 sobre el ticket de la tarea;
    COD_MENSAJE_CLIENTE NULL si no se pidió. COD_RECLAMO = ticket de la tarea (NULL si no tiene).
*/
  RESULTADO = 0;
  MENSAJE_ERROR = '';
  YA_EXISTIA = 0;

  SELECT S.PERFIL, S.COD_USUARIO, S.COD_DESARROLLADOR, S.CAP_GESTIONAR_TAREAS, S.CAP_MENSAJE_CLIENTE,
         S.SOLO_LECTURA
  FROM PRV_MCP_SESION S
  INTO :V_PERFIL, :V_COD_USUARIO, :V_DES_SESION, :V_CAP_TAREAS, :V_CAP_MENSAJE, :V_SOLO_LECTURA;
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

  IF (P_COMENTARIO IS NULL OR TRIM(P_COMENTARIO) = '') THEN
  BEGIN
    COD_ERROR = 'INVALIDO';
    MENSAJE_ERROR = 'Falta el comentario del avance';
    SUSPEND; EXIT;
  END
  IF (P_ESTADO IS NOT NULL AND P_ESTADO NOT IN ('POR INICIAR', 'INICIADA', 'REABIERTO', 'FINALIZA DESARROLLO', 'FINALIZADA', 'ARCHIVADO')) THEN
  BEGIN
    COD_ERROR = 'INVALIDO';
    MENSAJE_ERROR = 'Estado inválido. Valores: POR INICIAR, INICIADA, REABIERTO, FINALIZA DESARROLLO, FINALIZADA, ARCHIVADO';
    SUSPEND; EXIT;
  END

  SELECT A.NRO_TICKET, A.COD_DESARROLLADOR, A.ESTADO_ASIGNACION
  FROM ASIGNACION_JK3 A
  WHERE A.COD_ASIGNACION_JK3 = :P_COD_ASIGNACION
  INTO :V_NRO_TICKET, :V_DES_DUENO, :ESTADO_ASIGNACION;
  IF (ROW_COUNT = 0) THEN
  BEGIN
    COD_ERROR = 'NO_ENCONTRADO';
    ENTIDAD = 'tarea';
    MENSAJE_ERROR = 'La tarea ' || COALESCE(P_COD_ASIGNACION, 0) || ' no existe';
    SUSPEND; EXIT;
  END
  IF (V_PERFIL <> 0 AND FN_MCP_ACCESO_TAREA(:P_COD_ASIGNACION, 0) = 0) THEN
  BEGIN
    COD_ERROR = 'SIN_ACCESO';
    MENSAJE_ERROR = 'No tenés acceso a la tarea ' || P_COD_ASIGNACION;
    SUSPEND; EXIT;
  END

  /* Mismo criterio que PRV_MCP_TAREAS_BASE: ticket vacío o no numérico = sin ticket. */
  IF (TRIM(COALESCE(V_NRO_TICKET, '')) SIMILAR TO '[0-9]{1,9}') THEN
    COD_RECLAMO = CAST(TRIM(V_NRO_TICKET) AS INTEGER);

  IF (P_MENSAJE_CLIENTE IS NOT NULL) THEN
  BEGIN
    IF (COD_RECLAMO IS NULL) THEN
    BEGIN
      COD_ERROR = 'INVALIDO';
      MENSAJE_ERROR = 'La tarea ' || P_COD_ASIGNACION || ' no tiene un ticket vinculado: no se puede enviar un mensaje al cliente';
      SUSPEND; EXIT;
    END
    IF (V_CAP_MENSAJE = 0) THEN
    BEGIN
      COD_ERROR = 'SIN_ACCESO';
      MENSAJE_ERROR = 'El usuario no puede enviar mensajes al cliente';
      SUSPEND; EXIT;
    END
    IF (TRIM(P_MENSAJE_CLIENTE) = '' OR CHAR_LENGTH(P_MENSAJE_CLIENTE) > 3000) THEN
    BEGIN
      COD_ERROR = 'INVALIDO';
      MENSAJE_ERROR = 'El mensaje al cliente debe tener entre 1 y 3000 caracteres';
      SUSPEND; EXIT;
    END
    IF (FN_MCP_ACCESO_TICKET(:COD_RECLAMO) = 0) THEN
    BEGIN
      COD_ERROR = 'SIN_ACCESO';
      MENSAJE_ERROR = 'No tenés acceso al ticket ' || COD_RECLAMO;
      SUSPEND; EXIT;
    END
  END

  /* 1. Comentario, sin duplicar. */
  SELECT FIRST 1 M.COD_MENSAJES_ASIGNACION
  FROM MENSAJES_ASIGNACION M
  WHERE M.COD_ASIGNACION_JK3 = :P_COD_ASIGNACION
    AND M.MENSAJE = :P_COMENTARIO
  ORDER BY M.COD_MENSAJES_ASIGNACION DESC
  INTO :COD_MENSAJES_ASIGNACION;
  IF (COD_MENSAJES_ASIGNACION IS NOT NULL) THEN
    YA_EXISTIA = 1;
  ELSE
  BEGIN
    SELECT N.RESULTADO, N.MENSAJE
    FROM PROC_INSERT_MENSAJES_ASIGNACION(:P_COD_ASIGNACION, :V_DES_SESION, :V_COD_USUARIO, NULL,
                                         :P_COMENTARIO, CURRENT_TIMESTAMP) N
    INTO :V_RES_NEGOCIO, :V_MSJ_NEGOCIO;
    IF (COALESCE(V_RES_NEGOCIO, 0) <> 1) THEN
    BEGIN
      COD_ERROR = 'INVALIDO';
      MENSAJE_ERROR = COALESCE(NULLIF(TRIM(V_MSJ_NEGOCIO), ''), 'No se pudo grabar el comentario');
      SUSPEND; EXIT;
    END
    SELECT MAX(M.COD_MENSAJES_ASIGNACION)
    FROM MENSAJES_ASIGNACION M
    WHERE M.COD_ASIGNACION_JK3 = :P_COD_ASIGNACION
      AND M.COD_USUARIO = :V_COD_USUARIO
    INTO :COD_MENSAJES_ASIGNACION;
  END

  /* 2. Estado. */
  IF (P_ESTADO IS NOT NULL AND P_ESTADO <> ESTADO_ASIGNACION) THEN
  BEGIN
    SELECT N.RESULTADO, N.MENSAJE, N.ESTADO_ASIGNACION_EFECTIVO
    FROM SET_ORDEN_KANBAN_ASIGNACION(:P_COD_ASIGNACION, :P_ESTADO, 0, :V_DES_DUENO) N
    INTO :V_RES_NEGOCIO, :V_MSJ_NEGOCIO, :V_ESTADO_EFECTIVO;
    IF (COALESCE(V_RES_NEGOCIO, 0) <> 1) THEN
    BEGIN
      COD_ERROR = 'INVALIDO';
      MENSAJE_ERROR = COALESCE(NULLIF(TRIM(V_MSJ_NEGOCIO), ''), 'No se pudo cambiar el estado de la tarea');
      SUSPEND; EXIT;
    END
    ESTADO_ASIGNACION = V_ESTADO_EFECTIVO;
  END

  /* 3. Mensaje al cliente. */
  IF (P_MENSAJE_CLIENTE IS NOT NULL) THEN
  BEGIN
    SELECT N.OK, N.ERROR_MSG, N.COD_MENSAJE_CLIENTE
    FROM PROC_INS_MEN_TICKET_PORTAL(:COD_RECLAMO, :V_COD_USUARIO, :P_MENSAJE_CLIENTE,
                                    NULL, NULL, NULL, NULL,  /* destino, prioridad, sistema, tipo */
                                    0,                       /* P_ES_INTERNO: visible al cliente */
                                    NULL, NULL, NULL, NULL, NULL, 0, NULL) N
    INTO :V_OK, :V_MSJ_NEGOCIO, :COD_MENSAJE_CLIENTE;
    IF (COALESCE(V_OK, 0) <> 1) THEN
    BEGIN
      COD_ERROR = 'INVALIDO';
      MENSAJE_ERROR = COALESCE(NULLIF(TRIM(V_MSJ_NEGOCIO), ''), 'No se pudo enviar el mensaje al cliente');
      COD_MENSAJE_CLIENTE = NULL;
      SUSPEND; EXIT;
    END
  END

  RESULTADO = 1;
  MENSAJE_ERROR = '';
  COD_ERROR = NULL;
  SUSPEND;
END^

SET TERM ; ^
