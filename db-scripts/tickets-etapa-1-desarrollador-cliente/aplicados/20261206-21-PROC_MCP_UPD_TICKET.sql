-- Change: tickets-etapa-1-desarrollador-cliente | Task: 4.9 | Base: crear | Por: agente | Aplicado: 2026-12-06
-- Objetivo: mensaje visible y nota interna en un ticket para actualizar_ticket, sobre PROC_INS_MEN_TICKET_PORTAL, con capacidades según el perfil (spec escritura-tickets, design D9 y D14).
-- Inverso: DROP PROCEDURE PROC_MCP_UPD_TICKET;

SET TERM ^ ;

CREATE OR ALTER PROCEDURE PROC_MCP_UPD_TICKET (
  P_COD_RECLAMO     INTEGER,
  P_MENSAJE_CLIENTE BLOB SUB_TYPE 1,
  P_NOTA_INTERNA    BLOB SUB_TYPE 1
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
  USUARIO_ASIG          VARCHAR(50)
)
AS
DECLARE VARIABLE V_PERFIL SMALLINT;
DECLARE VARIABLE V_COD_USUARIO INTEGER;
DECLARE VARIABLE V_CAP_MENSAJE SMALLINT;
DECLARE VARIABLE V_SOLO_LECTURA SMALLINT;
DECLARE VARIABLE V_OK SMALLINT;
DECLARE VARIABLE V_MSJ_NEGOCIO VARCHAR(300);
BEGIN
/*
  Nombre: PROC_MCP_UPD_TICKET
  Descripcion: PÚBLICA (MCP). Deja un mensaje visible para el cliente y/o una nota interna en un
               ticket (actualizar_ticket, etapa 1: solo mensajes). Llama a
               PROC_INS_MEN_TICKET_PORTAL una o dos veces (P_ES_INTERNO 0 y 1) con el usuario de
               la sesión. La etapa 2 le suma parámetros sin cambiarle el nombre (design D9).
  Ultima modificacion: 2026-12-06

  Precondiciones:
  - La tool abre la transacción y hace commit o rollback de todo (design D3). Este SP no hace commit.

  Postcondiciones:
  - Error (1 fila, RESULTADO = 0), validado antes de grabar:
      NO_AUTORIZADO, SOLO_LECTURA,
      INVALIDO       ningún cambio; un texto vacío o de más de 3000 caracteres (ninguno de los dos
                     se graba); error de PROC_INS_MEN_TICKET_PORTAL (OK = 0) con su ERROR_MSG.
      NO_ENCONTRADO  ENTIDAD 'ticket'.
      SIN_ACCESO     ticket fuera del alcance; nota interna sin la capacidad mensajeAlCliente (el
                     perfil 2 nunca la tiene); mensaje visible sin mensajeAlCliente salvo el
                     perfil 2 sobre un ticket de su empresa.
  - Éxito: 1 fila con RESULTADO = 1, los códigos grabados (NULL el que no se pidió) y el estado
    del ticket después de grabar, de PRV_MCP_TICKETS_BASE.
*/
  RESULTADO = 0;
  MENSAJE_ERROR = '';
  COD_RECLAMO = P_COD_RECLAMO;

  SELECT S.PERFIL, S.COD_USUARIO, S.CAP_MENSAJE_CLIENTE, S.SOLO_LECTURA
  FROM PRV_MCP_SESION S
  INTO :V_PERFIL, :V_COD_USUARIO, :V_CAP_MENSAJE, :V_SOLO_LECTURA;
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

  IF (P_MENSAJE_CLIENTE IS NULL AND P_NOTA_INTERNA IS NULL) THEN
  BEGIN
    COD_ERROR = 'INVALIDO';
    MENSAJE_ERROR = 'Indicá un mensaje al cliente o una nota interna';
    SUSPEND; EXIT;
  END
  IF ((P_MENSAJE_CLIENTE IS NOT NULL AND (TRIM(P_MENSAJE_CLIENTE) = '' OR CHAR_LENGTH(P_MENSAJE_CLIENTE) > 3000))
      OR (P_NOTA_INTERNA IS NOT NULL AND (TRIM(P_NOTA_INTERNA) = '' OR CHAR_LENGTH(P_NOTA_INTERNA) > 3000))) THEN
  BEGIN
    COD_ERROR = 'INVALIDO';
    MENSAJE_ERROR = 'El mensaje al cliente y la nota interna deben tener entre 1 y 3000 caracteres (máximo 3000)';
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

  SELECT B.ESTADO, B.COD_RESULTADO_RECLAMO, B.RESULTADO_RECLAMO, B.COD_USUARIO_ASIG, B.USUARIO_ASIG
  FROM PRV_MCP_TICKETS_BASE(:P_COD_RECLAMO, NULL, NULL, NULL, NULL, 0, NULL, NULL, NULL, NULL) B
  INTO :ESTADO, :COD_RESULTADO_RECLAMO, :RESULTADO_RECLAMO, :COD_USUARIO_ASIG, :USUARIO_ASIG;

  RESULTADO = 1;
  MENSAJE_ERROR = '';
  COD_ERROR = NULL;
  SUSPEND;
END^

SET TERM ; ^
