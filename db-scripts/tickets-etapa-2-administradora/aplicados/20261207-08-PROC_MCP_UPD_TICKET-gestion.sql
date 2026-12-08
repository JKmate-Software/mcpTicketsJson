-- Change: tickets-etapa-2-administradora | Task: 4.1 | Base: crear | Por: agente | Aplicado: 2026-12-07
-- Objetivo: sumar a PROC_MCP_UPD_TICKET la próxima acción, la asignación y el cierre (normal o cancelación), y las salidas COLA y PROXIMA_ACCION_DE (design D3, spec escritura-tickets).
-- Inverso: ver rollback/20261207-08-PROC_MCP_UPD_TICKET-gestion-rollback.sql

SET TERM ^ ;

CREATE OR ALTER PROCEDURE PROC_MCP_UPD_TICKET (
  P_COD_RECLAMO          INTEGER,
  P_MENSAJE_CLIENTE      BLOB SUB_TYPE 1,
  P_NOTA_INTERNA         BLOB SUB_TYPE 1,
  P_COD_RESULTADO_NUEVO  INTEGER         = NULL,
  P_COD_USUARIO_ASIGNAR  INTEGER         = NULL,
  P_MOTIVO_CIERRE        BLOB SUB_TYPE 1 = NULL,
  P_CANCELAR             SMALLINT        = NULL,
  P_UMBRAL_PRESUP_DIAS   INTEGER         = NULL
)
RETURNS (
  RESULTADO             SMALLINT,
  MENSAJE_ERROR         VARCHAR(255),
  COD_ERROR             VARCHAR(20),
  ENTIDAD               VARCHAR(30),
  COD_MENSAJE_CLIENTE   INTEGER,
  COD_NOTA_INTERNA      INTEGER,
  COD_RECLAMO           INTEGER,
  ESTADO                TYPE OF COLUMN ESTADOS_RECLAMOS.ESTADO,
  COD_RESULTADO_RECLAMO INTEGER,
  RESULTADO_RECLAMO     TYPE OF COLUMN RESULTADOS_RECLAMOS.DESCRIPCION,
  COD_USUARIO_ASIG      INTEGER,
  USUARIO_ASIG          VARCHAR(50),
  COLA                  VARCHAR(25),
  PROXIMA_ACCION_DE     VARCHAR(7)
)
AS
DECLARE VARIABLE V_PERFIL SMALLINT;
DECLARE VARIABLE V_COD_USUARIO INTEGER;
DECLARE VARIABLE V_CAP_MENSAJE SMALLINT;
DECLARE VARIABLE V_CAP_GESTIONAR SMALLINT;
DECLARE VARIABLE V_SOLO_LECTURA SMALLINT;
DECLARE VARIABLE V_OK SMALLINT;
DECLARE VARIABLE V_MSJ_NEGOCIO VARCHAR(300);
DECLARE VARIABLE V_GESTION SMALLINT;
DECLARE VARIABLE V_CERRAR SMALLINT;
DECLARE VARIABLE V_FINALIZADO SMALLINT;
DECLARE VARIABLE V_COD_RESULTADO_ACTUAL INTEGER;
DECLARE VARIABLE V_COD_ESTADO INTEGER;
DECLARE VARIABLE V_DIAS INTEGER;
DECLARE VARIABLE V_FACTURAR INTEGER;
DECLARE VARIABLE V_CANCELADO INTEGER;
DECLARE VARIABLE V_DE_CREAR SMALLINT;
DECLARE VARIABLE V_FECHA_BAJA DATE;
DECLARE VARIABLE V_ACTIVO SMALLINT;
DECLARE VARIABLE V_FINALIZA SMALLINT;
DECLARE VARIABLE V_DESCRIPCION VARCHAR(100);
DECLARE VARIABLE V_DESCARTE INTEGER;
BEGIN
/*
  Nombre: PROC_MCP_UPD_TICKET
  Descripcion: PÚBLICA (MCP). actualizar_ticket: mensaje visible para el cliente, nota interna,
               próxima acción (resultado), asignación y cierre (normal o cancelación) de un
               ticket, todo en la transacción de la tool. Desde la etapa 2 (design D3 de
               tickets-etapa-2-administradora) gestiona el ticket con los SP de negocio de JK3:
               PROC_INS_MEN_TICKET_PORTAL (próxima acción, asignación, mensajes y cancelación) y
               PROC_CERRAR_TICKET_PORTAL (cierre normal; decide PARA FACTURAR o FINALIZADO OK).
  Ultima modificacion: 2026-12-07

  Precondiciones:
  - La tool abre la transacción y hace commit o rollback de todo. Este SP no hace commit.
  - El MCP ya resolvió los nombres: P_COD_RESULTADO_NUEVO (proximaAccion) y
    P_COD_USUARIO_ASIGNAR (persona). P_UMBRAL_PRESUP_DIAS lo pasa el MCP desde
    MCP_PRESUP_SIN_RESPUESTA_DIAS, solo para calcular COLA.
  - Los parámetros de la etapa 2 tienen DEFAULT NULL: los llamados de la etapa 1 siguen igual.
  - Macros TICKFACT y TICKCANCEL en CONFIGURACION_GENERAL (db/README.md).

  Postcondiciones:
  - Error (1 fila, RESULTADO = 0), todo validado antes de grabar:
      NO_AUTORIZADO, SOLO_LECTURA,
      INVALIDO       ningún cambio; un texto vacío o de más de 3000 caracteres (mensaje, nota o
                     motivo); P_CANCELAR sin motivo; próxima acción y cierre juntos; próxima
                     acción inactiva, de un estado finalizado ("usá cerrar") o PARA FACTURAR;
                     asignar a alguien que no es operador; cerrar un ticket ya finalizado o en
                     PARA FACTURAR; falta TICKCANCEL; error de un SP de negocio (OK = 0) con su
                     ERROR_MSG.
      NO_ENCONTRADO  ENTIDAD 'ticket', 'proximaAccion' o 'persona'.
      SIN_ACCESO     ticket fuera del alcance; nota interna o mensaje sin mensajeAlCliente (como
                     en la etapa 1); próxima acción, asignación o cierre sin gestionarTicket.
  - Orden de grabación:
      1. Próxima acción y/o asignación: una llamada a PROC_INS_MEN_TICKET_PORTAL sin mensaje. Si
         solo se asigna, va como resultado nuevo el actual: no se graba hito de estado, solo el
         de ASIGNACION.
      2. Mensaje al cliente y nota interna, como en la etapa 1 (quedan con el resultado y el
         asignado nuevos).
      3. Cierre: sin P_CANCELAR, PROC_CERRAR_TICKET_PORTAL (marca los eventos realizados). Con
         P_CANCELAR = 1, PROC_INS_MEN_TICKET_PORTAL con el resultado TICKCANCEL y el motivo como
         mensaje visible, y después UPDATE EVENTOS SET REALIZADO = 1 del ticket (lo mismo que
         hace PRV_CERRAR_RECLAMO; es la única escritura directa del SP).
  - Éxito: 1 fila con RESULTADO = 1, los códigos de mensaje y nota (NULL el que no se pidió) y el
    ticket después de grabar, de PRV_MCP_TICKETS_BASE, con COLA (FN_MCP_COLA_TICKET) y
    PROXIMA_ACCION_DE (FN_MCP_PROX_ACCION_DE).
*/
  RESULTADO = 0;
  MENSAJE_ERROR = '';
  COD_RECLAMO = P_COD_RECLAMO;
  V_GESTION = IIF(P_COD_RESULTADO_NUEVO IS NOT NULL OR P_COD_USUARIO_ASIGNAR IS NOT NULL OR P_MOTIVO_CIERRE IS NOT NULL, 1, 0);
  V_CERRAR = IIF(P_MOTIVO_CIERRE IS NOT NULL, 1, 0);

  SELECT S.PERFIL, S.COD_USUARIO, S.CAP_MENSAJE_CLIENTE, S.CAP_GESTIONAR_TICKET, S.SOLO_LECTURA
  FROM PRV_MCP_SESION S
  INTO :V_PERFIL, :V_COD_USUARIO, :V_CAP_MENSAJE, :V_CAP_GESTIONAR, :V_SOLO_LECTURA;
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

  IF (P_MENSAJE_CLIENTE IS NULL AND P_NOTA_INTERNA IS NULL AND V_GESTION = 0) THEN
  BEGIN
    COD_ERROR = 'INVALIDO';
    MENSAJE_ERROR = 'Indicá un mensaje al cliente, una nota interna, una próxima acción, una asignación o un cierre';
    SUSPEND; EXIT;
  END
  IF ((P_MENSAJE_CLIENTE IS NOT NULL AND (TRIM(P_MENSAJE_CLIENTE) = '' OR CHAR_LENGTH(P_MENSAJE_CLIENTE) > 3000))
      OR (P_NOTA_INTERNA IS NOT NULL AND (TRIM(P_NOTA_INTERNA) = '' OR CHAR_LENGTH(P_NOTA_INTERNA) > 3000))) THEN
  BEGIN
    COD_ERROR = 'INVALIDO';
    MENSAJE_ERROR = 'El mensaje al cliente y la nota interna deben tener entre 1 y 3000 caracteres (máximo 3000)';
    SUSPEND; EXIT;
  END
  IF (P_MOTIVO_CIERRE IS NOT NULL AND (TRIM(P_MOTIVO_CIERRE) = '' OR CHAR_LENGTH(P_MOTIVO_CIERRE) > 3000)) THEN
  BEGIN
    COD_ERROR = 'INVALIDO';
    MENSAJE_ERROR = 'El motivo de cierre debe tener entre 1 y 3000 caracteres';
    SUSPEND; EXIT;
  END
  IF (COALESCE(P_CANCELAR, 0) = 1 AND V_CERRAR = 0) THEN
  BEGIN
    COD_ERROR = 'INVALIDO';
    MENSAJE_ERROR = 'Para cancelar el ticket indicá el motivo de cierre';
    SUSPEND; EXIT;
  END
  IF (P_COD_RESULTADO_NUEVO IS NOT NULL AND V_CERRAR = 1) THEN
  BEGIN
    COD_ERROR = 'INVALIDO';
    MENSAJE_ERROR = 'No se puede cambiar la próxima acción y cerrar en la misma llamada';
    SUSPEND; EXIT;
  END

  IF (NOT EXISTS (SELECT 1 FROM RECLAMOS R WHERE R.COD_RECLAMO = :P_COD_RECLAMO)) THEN
  BEGIN
    COD_ERROR = 'NO_ENCONTRADO';
    ENTIDAD = 'ticket';
    MENSAJE_ERROR = 'El ticket ' || COALESCE(P_COD_RECLAMO, 0) || ' no existe';
    SUSPEND; EXIT;
  END
  IF (FN_MCP_ACCESO_TICKET(:P_COD_RECLAMO) = 0) THEN
  BEGIN
    COD_ERROR = 'SIN_ACCESO';
    MENSAJE_ERROR = 'No tenés acceso al ticket ' || P_COD_RECLAMO;
    SUSPEND; EXIT;
  END
  IF (P_NOTA_INTERNA IS NOT NULL AND V_CAP_MENSAJE = 0) THEN
  BEGIN
    COD_ERROR = 'SIN_ACCESO';
    MENSAJE_ERROR = 'El usuario no puede dejar notas internas';
    SUSPEND; EXIT;
  END
  IF (P_MENSAJE_CLIENTE IS NOT NULL AND V_CAP_MENSAJE = 0 AND V_PERFIL <> 2) THEN
  BEGIN
    COD_ERROR = 'SIN_ACCESO';
    MENSAJE_ERROR = 'El usuario no puede enviar mensajes al cliente';
    SUSPEND; EXIT;
  END
  IF (V_GESTION = 1 AND COALESCE(V_CAP_GESTIONAR, 0) = 0) THEN
  BEGIN
    COD_ERROR = 'SIN_ACCESO';
    MENSAJE_ERROR = 'El usuario no puede cambiar la próxima acción, asignar ni cerrar tickets; puede dejar un mensaje';
    SUSPEND; EXIT;
  END

  IF (V_GESTION = 1) THEN
  BEGIN
    SELECT B.FINALIZADO, B.COD_RESULTADO_RECLAMO
    FROM PRV_MCP_TICKETS_BASE(:P_COD_RECLAMO, NULL, NULL, NULL, NULL, 0, NULL, NULL, NULL, NULL) B
    INTO :V_FINALIZADO, :V_COD_RESULTADO_ACTUAL;

    SELECT MAX(IIF(C.MACRO = 'TICKFACT',   C.VALOR_ENTERO, NULL)),
           MAX(IIF(C.MACRO = 'TICKCANCEL', C.VALOR_ENTERO, NULL))
    FROM CONFIGURACION_GENERAL C
    WHERE C.MACRO IN ('TICKFACT', 'TICKCANCEL')
    INTO :V_FACTURAR, :V_CANCELADO;

    IF (P_COD_USUARIO_ASIGNAR IS NOT NULL) THEN
    BEGIN
      V_DE_CREAR = NULL;
      SELECT U.DE_CREAR, U.FECHA_BAJA FROM USUARIOS U WHERE U.COD_USUARIO = :P_COD_USUARIO_ASIGNAR
      INTO :V_DE_CREAR, :V_FECHA_BAJA;
      IF (ROW_COUNT = 0) THEN
      BEGIN
        COD_ERROR = 'NO_ENCONTRADO';
        ENTIDAD = 'persona';
        MENSAJE_ERROR = 'El usuario ' || P_COD_USUARIO_ASIGNAR || ' no existe';
        SUSPEND; EXIT;
      END
      IF (COALESCE(V_DE_CREAR, 0) <> 1 OR V_FECHA_BAJA IS NOT NULL) THEN
      BEGIN
        COD_ERROR = 'INVALIDO';
        MENSAJE_ERROR = 'Solo se puede asignar el ticket a un operador activo';
        SUSPEND; EXIT;
      END
    END

    IF (P_COD_RESULTADO_NUEVO IS NOT NULL) THEN
    BEGIN
      SELECT RR.ACTIVO, ER.FINALIZADO, RR.DESCRIPCION
      FROM RESULTADOS_RECLAMOS RR
      JOIN ESTADOS_RECLAMOS ER ON ER.COD_ESTADO_RECLAMO = RR.COD_ESTADO_RECLAMO
      WHERE RR.COD_RESULTADO_RECLAMO = :P_COD_RESULTADO_NUEVO
      INTO :V_ACTIVO, :V_FINALIZA, :V_DESCRIPCION;
      IF (ROW_COUNT = 0) THEN
      BEGIN
        COD_ERROR = 'NO_ENCONTRADO';
        ENTIDAD = 'proximaAccion';
        MENSAJE_ERROR = 'La próxima acción ' || P_COD_RESULTADO_NUEVO || ' no existe';
        SUSPEND; EXIT;
      END
      IF (COALESCE(V_ACTIVO, 0) <> 1) THEN
      BEGIN
        COD_ERROR = 'INVALIDO';
        MENSAJE_ERROR = 'La próxima acción ' || TRIM(V_DESCRIPCION) || ' no está activa';
        SUSPEND; EXIT;
      END
      IF (COALESCE(V_FINALIZA, 0) = 1) THEN
      BEGIN
        COD_ERROR = 'INVALIDO';
        MENSAJE_ERROR = TRIM(V_DESCRIPCION) || ' cierra el ticket: para cerrarlo usá cerrar';
        SUSPEND; EXIT;
      END
      IF (P_COD_RESULTADO_NUEVO = V_FACTURAR) THEN
      BEGIN
        COD_ERROR = 'INVALIDO';
        MENSAJE_ERROR = TRIM(V_DESCRIPCION) || ' solo se alcanza al cerrar el ticket (cerrar decide si corresponde facturar)';
        SUSPEND; EXIT;
      END
    END

    IF (V_CERRAR = 1) THEN
    BEGIN
      IF (COALESCE(V_FINALIZADO, 0) = 1) THEN
      BEGIN
        COD_ERROR = 'INVALIDO';
        MENSAJE_ERROR = 'El ticket ' || P_COD_RECLAMO || ' ya está cerrado';
        SUSPEND; EXIT;
      END
      IF (V_COD_RESULTADO_ACTUAL = V_FACTURAR) THEN
      BEGIN
        COD_ERROR = 'INVALIDO';
        MENSAJE_ERROR = 'El ticket ' || P_COD_RECLAMO || ' ya está cerrado y pendiente de facturar';
        SUSPEND; EXIT;
      END
      IF (COALESCE(P_CANCELAR, 0) = 1 AND V_CANCELADO IS NULL) THEN
      BEGIN
        COD_ERROR = 'INVALIDO';
        MENSAJE_ERROR = 'No está configurada la macro TICKCANCEL (resultado CANCELADO)';
        SUSPEND; EXIT;
      END
    END
  END

  /* 1. Próxima acción y/o asignación */
  IF (P_COD_RESULTADO_NUEVO IS NOT NULL OR P_COD_USUARIO_ASIGNAR IS NOT NULL) THEN
  BEGIN
    SELECT N.OK, N.ERROR_MSG
    FROM PROC_INS_MEN_TICKET_PORTAL(:P_COD_RECLAMO, :V_COD_USUARIO, NULL,
                                    :P_COD_USUARIO_ASIGNAR, NULL, NULL, NULL,
                                    0,
                                    COALESCE(:P_COD_RESULTADO_NUEVO, :V_COD_RESULTADO_ACTUAL),
                                    NULL, NULL, NULL, NULL, 0, NULL) N
    INTO :V_OK, :V_MSJ_NEGOCIO;
    IF (COALESCE(V_OK, 0) <> 1) THEN
    BEGIN
      COD_ERROR = 'INVALIDO';
      MENSAJE_ERROR = COALESCE(NULLIF(TRIM(V_MSJ_NEGOCIO), ''), 'No se pudo cambiar la próxima acción o la asignación');
      SUSPEND; EXIT;
    END
  END

  /* 2. Mensaje al cliente y nota interna (como en la etapa 1) */
  IF (P_MENSAJE_CLIENTE IS NOT NULL) THEN
  BEGIN
    SELECT N.OK, N.ERROR_MSG, N.COD_MENSAJE_CLIENTE
    FROM PROC_INS_MEN_TICKET_PORTAL(:P_COD_RECLAMO, :V_COD_USUARIO, :P_MENSAJE_CLIENTE,
                                    NULL, NULL, NULL, NULL,
                                    0,                       /* P_ES_INTERNO: visible */
                                    NULL, NULL, NULL, NULL, NULL, 0, NULL) N
    INTO :V_OK, :V_MSJ_NEGOCIO, :COD_MENSAJE_CLIENTE;
    IF (COALESCE(V_OK, 0) <> 1) THEN
    BEGIN
      COD_ERROR = 'INVALIDO';
      MENSAJE_ERROR = COALESCE(NULLIF(TRIM(V_MSJ_NEGOCIO), ''), 'No se pudo grabar el mensaje al cliente');
      COD_MENSAJE_CLIENTE = NULL;
      SUSPEND; EXIT;
    END
  END

  IF (P_NOTA_INTERNA IS NOT NULL) THEN
  BEGIN
    SELECT N.OK, N.ERROR_MSG, N.COD_MENSAJE_CLIENTE
    FROM PROC_INS_MEN_TICKET_PORTAL(:P_COD_RECLAMO, :V_COD_USUARIO, :P_NOTA_INTERNA,
                                    NULL, NULL, NULL, NULL,
                                    1,                       /* P_ES_INTERNO: nota interna (CATMENPRIV) */
                                    NULL, NULL, NULL, NULL, NULL, 0, NULL) N
    INTO :V_OK, :V_MSJ_NEGOCIO, :COD_NOTA_INTERNA;
    IF (COALESCE(V_OK, 0) <> 1) THEN
    BEGIN
      COD_ERROR = 'INVALIDO';
      MENSAJE_ERROR = COALESCE(NULLIF(TRIM(V_MSJ_NEGOCIO), ''), 'No se pudo grabar la nota interna');
      COD_MENSAJE_CLIENTE = NULL;
      COD_NOTA_INTERNA = NULL;
      SUSPEND; EXIT;
    END
  END

  /* 3. Cierre */
  IF (V_CERRAR = 1 AND COALESCE(P_CANCELAR, 0) = 0) THEN
  BEGIN
    SELECT C.OK, C.ERROR_MSG, C.COD_MENSAJE_CLIENTE
    FROM PROC_CERRAR_TICKET_PORTAL(:P_COD_RECLAMO, :V_COD_USUARIO, :P_MOTIVO_CIERRE) C
    INTO :V_OK, :V_MSJ_NEGOCIO, :V_DESCARTE;
    IF (COALESCE(V_OK, 0) <> 1) THEN
    BEGIN
      COD_ERROR = 'INVALIDO';
      MENSAJE_ERROR = COALESCE(NULLIF(TRIM(V_MSJ_NEGOCIO), ''), 'No se pudo cerrar el ticket');
      COD_MENSAJE_CLIENTE = NULL;
      COD_NOTA_INTERNA = NULL;
      SUSPEND; EXIT;
    END
  END
  IF (V_CERRAR = 1 AND COALESCE(P_CANCELAR, 0) = 1) THEN
  BEGIN
    SELECT N.OK, N.ERROR_MSG
    FROM PROC_INS_MEN_TICKET_PORTAL(:P_COD_RECLAMO, :V_COD_USUARIO, :P_MOTIVO_CIERRE,
                                    NULL, NULL, NULL, NULL,
                                    0,                       /* P_ES_INTERNO: el motivo es visible, como en un cierre normal */
                                    :V_CANCELADO,
                                    NULL, NULL, NULL, NULL, 0, NULL) N
    INTO :V_OK, :V_MSJ_NEGOCIO;
    IF (COALESCE(V_OK, 0) <> 1) THEN
    BEGIN
      COD_ERROR = 'INVALIDO';
      MENSAJE_ERROR = COALESCE(NULLIF(TRIM(V_MSJ_NEGOCIO), ''), 'No se pudo cancelar el ticket');
      COD_MENSAJE_CLIENTE = NULL;
      COD_NOTA_INTERNA = NULL;
      SUSPEND; EXIT;
    END
    UPDATE EVENTOS SET REALIZADO = 1 WHERE COD_RECLAMO = :P_COD_RECLAMO;
  END

  SELECT B.ESTADO, B.COD_RESULTADO_RECLAMO, B.RESULTADO_RECLAMO, B.COD_USUARIO_ASIG, B.USUARIO_ASIG,
         B.FINALIZADO, B.COD_ESTADO_RECLAMO, B.DIAS_SIN_MOVIMIENTO
  FROM PRV_MCP_TICKETS_BASE(:P_COD_RECLAMO, NULL, NULL, NULL, NULL, 0, NULL, NULL, NULL, NULL) B
  INTO :ESTADO, :COD_RESULTADO_RECLAMO, :RESULTADO_RECLAMO, :COD_USUARIO_ASIG, :USUARIO_ASIG,
       :V_FINALIZADO, :V_COD_ESTADO, :V_DIAS;

  COLA = FN_MCP_COLA_TICKET(:COD_RESULTADO_RECLAMO, :V_COD_ESTADO, :V_DIAS, :P_UMBRAL_PRESUP_DIAS);
  PROXIMA_ACCION_DE = FN_MCP_PROX_ACCION_DE(:COD_RESULTADO_RECLAMO, :V_COD_ESTADO, :V_FINALIZADO);

  RESULTADO = 1;
  MENSAJE_ERROR = '';
  COD_ERROR = NULL;
  SUSPEND;
END^

SET TERM ; ^
