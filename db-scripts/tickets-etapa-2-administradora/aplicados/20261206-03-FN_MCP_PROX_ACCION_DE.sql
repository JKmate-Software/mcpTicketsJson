-- Change: tickets-etapa-2-administradora | Task: 2.2 | Base: crear | Por: agente | Aplicado: 2026-12-06
-- Objetivo: función privada con la única definición de quién tiene la próxima acción de un ticket, para buscar_tickets, resumir_tickets y actualizar_ticket (design D1).
-- Inverso: DROP FUNCTION FN_MCP_PROX_ACCION_DE; (antes, revertir 05, 06 y 08, que la usan)

SET TERM ^ ;

CREATE OR ALTER FUNCTION FN_MCP_PROX_ACCION_DE (
  P_COD_RESULTADO INTEGER,
  P_COD_ESTADO    INTEGER,
  P_FINALIZADO    SMALLINT
)
RETURNS VARCHAR(7)
AS
DECLARE VARIABLE V_EST_ESP_CLI INTEGER;
DECLARE VARIABLE V_CONF_CIE    INTEGER;
/*
  Nombre: FN_MCP_PROX_ACCION_DE
  Descripcion: PRIVADA. Quién tiene la próxima acción de un ticket, por su resultado actual
               (confirmado por el usuario el 2026-12-06):
               - NULL si el ticket está cerrado (P_FINALIZADO <> 0).
               - 'cliente' si el estado es la macro ESTESPCLI (ESPERANDO SU RESPUESTA: hoy los
                 resultados PRESUPUESTO PENDIENTE APROBACIÓN y ESPERANDO INFORMACIÓN DEL
                 CLIENTE) o el resultado es la macro TICKCONFCI (ESPERANDO CONFIRMACIÓN DE CIERRE).
               - 'equipo' en cualquier otro caso, incluidos los resultados inactivos y PARA
                 FACTURAR (no se usa ESTPENDCLI, que contiene a PARA FACTURAR).
               Los códigos salen siempre de CONFIGURACION_GENERAL; nunca hay códigos fijos acá.
  Precondiciones: P_FINALIZADO = FINALIZADO de PRV_MCP_TICKETS_BASE (0 o 1).
  Postcondiciones: no modifica datos. Sin resultado ni estado devuelve NULL.
  Ultima modificacion: 2026-12-06
*/
BEGIN
  IF (COALESCE(P_FINALIZADO, 0) <> 0) THEN
    RETURN NULL;
  IF (P_COD_RESULTADO IS NULL AND P_COD_ESTADO IS NULL) THEN
    RETURN NULL;

  SELECT MAX(IIF(C.MACRO = 'ESTESPCLI',  C.VALOR_ENTERO, NULL)),
         MAX(IIF(C.MACRO = 'TICKCONFCI', C.VALOR_ENTERO, NULL))
  FROM CONFIGURACION_GENERAL C
  WHERE C.MACRO IN ('ESTESPCLI', 'TICKCONFCI')
  INTO :V_EST_ESP_CLI, :V_CONF_CIE;

  IF (P_COD_ESTADO = V_EST_ESP_CLI OR P_COD_RESULTADO = V_CONF_CIE) THEN
    RETURN 'cliente';

  RETURN 'equipo';
END^

SET TERM ; ^
