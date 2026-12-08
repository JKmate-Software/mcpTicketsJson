-- Change: tickets-etapa-2-administradora | Task: 2.2 | Base: crear | Por: agente | Aplicado: 2026-12-06
-- Objetivo: función privada con la única definición de cola de trabajo de un ticket, para buscar_tickets, resumir_tickets y actualizar_ticket (design D1).
-- Inverso: DROP FUNCTION FN_MCP_COLA_TICKET; (antes, revertir 05, 06 y 08, que la usan)

SET TERM ^ ;

CREATE OR ALTER FUNCTION FN_MCP_COLA_TICKET (
  P_COD_RESULTADO INTEGER,
  P_COD_ESTADO    INTEGER,
  P_DIAS          INTEGER,
  P_UMBRAL        INTEGER
)
RETURNS VARCHAR(25)
AS
DECLARE VARIABLE V_REVISAR   INTEGER;
DECLARE VARIABLE V_AGENDAR   INTEGER;
DECLARE VARIABLE V_ENV_PRES  INTEGER;
DECLARE VARIABLE V_PRES_PEND INTEGER;
DECLARE VARIABLE V_CONF_CIE  INTEGER;
DECLARE VARIABLE V_FACTURAR  INTEGER;
DECLARE VARIABLE V_CANCEL    INTEGER;
/*
  Nombre: FN_MCP_COLA_TICKET
  Descripcion: PRIVADA. Cola de trabajo de un ticket según su resultado y estado actuales (las 7
               colas del dashboard interno de JK3, con esperandoConfirmacion por resultado):
               - paraRevisar, paraAgendar, paraEnviarPresupuesto, paraFacturar: resultado igual a
                 la macro COLREVISAR, COLAGENDAR, COLENVPRES o TICKFACT.
               - presupuestoSinRespuesta: resultado EST10DIAS y P_DIAS > P_UMBRAL.
               - esperandoConfirmacion: resultado TICKCONFCI.
               - cancelados: estado ESTCANCEL.
               - NULL en cualquier otro caso.
               Los códigos salen siempre de CONFIGURACION_GENERAL (una lectura por el índice único
               de MACRO); nunca hay códigos de resultado o estado fijos acá.
  Precondiciones:
  - P_DIAS = DIAS_SIN_MOVIMIENTO de PRV_MCP_TICKETS_BASE (días desde el último hito).
  - P_UMBRAL > 0: lo pasa el MCP desde MCP_PRESUP_SIN_RESPUESTA_DIAS. Con P_UMBRAL o P_DIAS
    NULL, un presupuesto pendiente no está en ninguna cola.
  Postcondiciones: no modifica datos. Un ticket está a lo sumo en una cola. Una macro que no
                   existe o está en NULL deja su cola vacía.
  Ultima modificacion: 2026-12-06
*/
BEGIN
  IF (P_COD_RESULTADO IS NULL AND P_COD_ESTADO IS NULL) THEN
    RETURN NULL;

  SELECT MAX(IIF(C.MACRO = 'COLREVISAR', C.VALOR_ENTERO, NULL)),
         MAX(IIF(C.MACRO = 'COLAGENDAR', C.VALOR_ENTERO, NULL)),
         MAX(IIF(C.MACRO = 'COLENVPRES', C.VALOR_ENTERO, NULL)),
         MAX(IIF(C.MACRO = 'EST10DIAS',  C.VALOR_ENTERO, NULL)),
         MAX(IIF(C.MACRO = 'TICKCONFCI', C.VALOR_ENTERO, NULL)),
         MAX(IIF(C.MACRO = 'TICKFACT',   C.VALOR_ENTERO, NULL)),
         MAX(IIF(C.MACRO = 'ESTCANCEL',  C.VALOR_ENTERO, NULL))
  FROM CONFIGURACION_GENERAL C
  WHERE C.MACRO IN ('COLREVISAR', 'COLAGENDAR', 'COLENVPRES', 'EST10DIAS', 'TICKCONFCI', 'TICKFACT', 'ESTCANCEL')
  INTO :V_REVISAR, :V_AGENDAR, :V_ENV_PRES, :V_PRES_PEND, :V_CONF_CIE, :V_FACTURAR, :V_CANCEL;

  IF (P_COD_RESULTADO = V_REVISAR) THEN RETURN 'paraRevisar';
  IF (P_COD_RESULTADO = V_AGENDAR) THEN RETURN 'paraAgendar';
  IF (P_COD_RESULTADO = V_ENV_PRES) THEN RETURN 'paraEnviarPresupuesto';
  IF (P_COD_RESULTADO = V_PRES_PEND) THEN
  BEGIN
    IF (P_DIAS > P_UMBRAL) THEN RETURN 'presupuestoSinRespuesta';
    RETURN NULL;
  END
  IF (P_COD_RESULTADO = V_CONF_CIE) THEN RETURN 'esperandoConfirmacion';
  IF (P_COD_RESULTADO = V_FACTURAR) THEN RETURN 'paraFacturar';
  IF (P_COD_ESTADO = V_CANCEL) THEN RETURN 'cancelados';

  RETURN NULL;
END^

SET TERM ; ^
