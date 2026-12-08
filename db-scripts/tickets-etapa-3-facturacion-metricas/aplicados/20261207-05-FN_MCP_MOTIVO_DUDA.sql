-- Change: tickets-etapa-3-facturacion-metricas | Task: 3.0 | Base: crear | Por: agente | Aplicado: 2026-12-07
-- Objetivo: la regla de hora dudosa en una sola función, para PRV_MCP_HORAS_BASE y las métricas de tareas (design D13).
-- Inverso: DROP FUNCTION FN_MCP_MOTIVO_DUDA; (antes, volver PRV_MCP_HORAS_BASE con rollback/…-06-… y borrar PROC_MCP_MET_TAREAS)

SET TERM ^ ;

CREATE OR ALTER FUNCTION FN_MCP_MOTIVO_DUDA (
  P_INICIO     TIMESTAMP,
  P_FIN        TIMESTAMP,
  P_UMBRAL_MIN INTEGER
)
RETURNS VARCHAR(20)
AS
BEGIN
/*
  Nombre: FN_MCP_MOTIVO_DUDA
  Descripcion: PRIVADA. Motivo por el que un registro de horas es dudoso, o NULL si es confiable.
               Es la única definición de "hora dudosa" del MCP de tickets (spec horas-registradas):
               la usan PRV_MCP_HORAS_BASE y PROC_MCP_MET_TAREAS (design D13 de
               tickets-etapa-3-facturacion-metricas).
  Ultima modificacion: 2026-12-07

  Precondiciones:
  - P_UMBRAL_MIN > 0: lo pasa el MCP desde MCP_HORAS_DUDOSAS_MAX_HORAS (nunca fijo acá).

  Postcondiciones:
  - 'SIN_DETENER'       sin fin e iniciado antes de hoy (un registro abierto de hoy no es dudoso);
  - 'DURACION_EXCESIVA' cerrado y con más de P_UMBRAL_MIN minutos entre inicio y fin;
  - NULL en otro caso. Con los dos motivos gana SIN_DETENER.
  - No modifica datos.
*/
  IF (P_FIN IS NULL AND CAST(P_INICIO AS DATE) < CURRENT_DATE) THEN
    RETURN 'SIN_DETENER';
  IF (P_FIN IS NOT NULL AND DATEDIFF(MINUTE FROM P_INICIO TO P_FIN) > P_UMBRAL_MIN) THEN
    RETURN 'DURACION_EXCESIVA';
  RETURN NULL;
END^

SET TERM ; ^
