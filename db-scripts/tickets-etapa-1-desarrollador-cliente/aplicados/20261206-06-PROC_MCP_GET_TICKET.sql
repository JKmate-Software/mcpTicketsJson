-- Change: tickets-etapa-1-desarrollador-cliente | Task: 3.5 | Base: crear | Por: agente | Aplicado: 2026-12-06
-- Objetivo: validación común de un ticket (sesión, existencia, alcance) y detalle de un ticket para obtener_contexto_ticket (design D2, D13).
-- Inverso: DROP PROCEDURE PROC_MCP_GET_TICKET; DROP PROCEDURE PRV_MCP_VALIDA_TICKET; (antes, borrar los PROC_MCP_* que usan la validación: 07, 08, 09, 21)

SET TERM ^ ;

CREATE OR ALTER PROCEDURE PRV_MCP_VALIDA_TICKET (
  P_COD_RECLAMO INTEGER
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
  Nombre: PRV_MCP_VALIDA_TICKET
  Descripcion: PRIVADA. Validación común de los PROC_MCP_* que reciben un ticket: sesión válida,
               ticket obligatorio, existente y dentro del alcance (FN_MCP_ACCESO_TICKET).
  Ultima modificacion: 2026-12-06

  Postcondiciones:
  - Siempre una fila. COD_ERROR NULL = válido (PERFIL trae el perfil de la sesión).
  - Si no, COD_ERROR y MENSAJE_ERROR listos para el contrato de D2: NO_AUTORIZADO (sesión sin
    usuario válido), INVALIDO (sin ticket), NO_ENCONTRADO con ENTIDAD 'ticket', o SIN_ACCESO. El
    mensaje de SIN_ACCESO no revela título, estado ni cliente del ticket.
  - No modifica datos.
*/
  COD_ERROR = NULL; ENTIDAD = NULL; MENSAJE_ERROR = '';

  SELECT S.PERFIL FROM PRV_MCP_SESION S INTO :PERFIL;
  IF (ROW_COUNT = 0) THEN
  BEGIN
    COD_ERROR = 'NO_AUTORIZADO';
    MENSAJE_ERROR = 'La sesión no tiene un usuario válido o el usuario está dado de baja';
  END
  ELSE IF (P_COD_RECLAMO IS NULL) THEN
  BEGIN
    COD_ERROR = 'INVALIDO';
    MENSAJE_ERROR = 'Falta el número de ticket';
  END
  ELSE IF (NOT EXISTS (SELECT 1 FROM RECLAMOS R WHERE R.COD_RECLAMO = :P_COD_RECLAMO)) THEN
  BEGIN
    COD_ERROR = 'NO_ENCONTRADO';
    ENTIDAD = 'ticket';
    MENSAJE_ERROR = 'El ticket ' || P_COD_RECLAMO || ' no existe';
  END
  ELSE IF (FN_MCP_ACCESO_TICKET(:P_COD_RECLAMO) = 0) THEN
  BEGIN
    COD_ERROR = 'SIN_ACCESO';
    MENSAJE_ERROR = 'No tenés acceso al ticket ' || P_COD_RECLAMO || ': es de un cliente fuera de tu alcance';
  END

  SUSPEND;
END^

CREATE OR ALTER PROCEDURE PROC_MCP_GET_TICKET (
  P_COD_RECLAMO INTEGER
)
RETURNS (
  RESULTADO             SMALLINT,
  MENSAJE_ERROR         VARCHAR(255),
  COD_ERROR             VARCHAR(20),
  ENTIDAD               VARCHAR(30),
  COD_RECLAMO           INTEGER,
  TITULO                VARCHAR(200),
  ESTADO                VARCHAR(50),
  COD_RESULTADO_RECLAMO INTEGER,
  RESULTADO_RECLAMO     VARCHAR(100),
  PRIORIDAD             VARCHAR(15),
  TIPO_SISTEMA          VARCHAR(7),
  COD_PROCESO_SISTEMA   INTEGER,
  PROCESO_SISTEMA       VARCHAR(200),
  COD_CLIENTE           INTEGER,
  CLIENTE               VARCHAR(100),
  CONTACTO              VARCHAR(100),
  COD_USUARIO_ASIG      INTEGER,
  USUARIO_ASIG          VARCHAR(50),
  FECHA_CREACION        TIMESTAMP,
  FECHA_ULTIMO_CAMBIO   TIMESTAMP,
  DIAS_SIN_MOVIMIENTO   INTEGER,
  PEDIDO_NORMALIZADO    BLOB SUB_TYPE 1
)
AS
BEGIN
/*
  Nombre: PROC_MCP_GET_TICKET
  Descripcion: PÚBLICA (MCP). Detalle de un ticket para obtener_contexto_ticket. Reemplaza a
               PROC_GET_TICKET_AG.
  Ultima modificacion: 2026-12-06

  Postcondiciones:
  - Error (1 fila, RESULTADO = 0) según PRV_MCP_VALIDA_TICKET: NO_AUTORIZADO, INVALIDO,
    NO_ENCONTRADO (ENTIDAD 'ticket') o SIN_ACCESO.
  - Un ticket sin ningún movimiento (no lo devuelve PRV_MCP_TICKETS_BASE) es NO_ENCONTRADO.
  - Si no, 1 fila con RESULTADO = 1. RESULTADO_RECLAMO es el `resultado` de la tool.
  - No modifica datos.
*/
  RESULTADO = 0;
  SELECT V.COD_ERROR, V.ENTIDAD, V.MENSAJE_ERROR FROM PRV_MCP_VALIDA_TICKET(:P_COD_RECLAMO) V
  INTO :COD_ERROR, :ENTIDAD, :MENSAJE_ERROR;
  IF (COD_ERROR IS NOT NULL) THEN
  BEGIN SUSPEND; EXIT; END

  FOR
    SELECT B.COD_RECLAMO, B.TITULO, B.ESTADO, B.COD_RESULTADO_RECLAMO, B.RESULTADO_RECLAMO, B.PRIORIDAD,
           B.TIPO_SISTEMA, B.COD_PROCESO_SISTEMA, B.PROCESO_SISTEMA, B.COD_CLIENTE, B.CLIENTE, B.CONTACTO,
           B.COD_USUARIO_ASIG, B.USUARIO_ASIG, B.FECHA_CREACION, B.FECHA_ULTIMO_CAMBIO,
           B.DIAS_SIN_MOVIMIENTO, B.PEDIDO_NORMALIZADO
    FROM PRV_MCP_TICKETS_BASE(:P_COD_RECLAMO, NULL, NULL, NULL, NULL, 0, NULL, NULL, NULL, NULL) B
    INTO :COD_RECLAMO, :TITULO, :ESTADO, :COD_RESULTADO_RECLAMO, :RESULTADO_RECLAMO, :PRIORIDAD,
         :TIPO_SISTEMA, :COD_PROCESO_SISTEMA, :PROCESO_SISTEMA, :COD_CLIENTE, :CLIENTE, :CONTACTO,
         :COD_USUARIO_ASIG, :USUARIO_ASIG, :FECHA_CREACION, :FECHA_ULTIMO_CAMBIO,
         :DIAS_SIN_MOVIMIENTO, :PEDIDO_NORMALIZADO
  DO
  BEGIN
    RESULTADO = 1; MENSAJE_ERROR = ''; COD_ERROR = NULL;
    SUSPEND;
    EXIT;
  END

  COD_ERROR = 'NO_ENCONTRADO';
  ENTIDAD = 'ticket';
  MENSAJE_ERROR = 'El ticket ' || P_COD_RECLAMO || ' no tiene movimientos';
  SUSPEND;
END^

SET TERM ; ^
