-- Change: tickets-etapa-1-desarrollador-cliente | Task: 5.2 | Base: crear | Por: agente | Aplicado: 2026-12-06
-- Objetivo: borrar los 11 SP _AG de tickets, reemplazados por PROC_MCP_* / PRV_MCP_* (design D13, grupo G4). DROP condicional: se puede ejecutar dos veces sin error y no falla en una base donde no están (en crear no estaban instalados al 2026-12-05).
-- Inverso: reinstalar db/procedimientos/01 a 11-*_AG.sql desde git (commit anterior a la tarea 5.3).

SET TERM ^ ;

EXECUTE BLOCK
AS
DECLARE VARIABLE V_NOMBRE VARCHAR(31);
DECLARE VARIABLE V_LISTA VARCHAR(1000);
DECLARE VARIABLE V_POS INTEGER;
BEGIN
  /* Orden inverso al de instalación: primero los PROC_*, después los PRV_* de los que dependen. */
  V_LISTA = 'PROC_LIST_ADJUNTOS_TICKET_AG,PROC_LIST_PRESUP_TICKET_AG,PROC_LIST_AGENDAS_TICKET_AG,'
         || 'PROC_LIST_RESUMEN_TICKETS_AG,PROC_LIST_TAREAS_AG,PROC_LIST_TICKETS_AG,'
         || 'PROC_LIST_HIST_TICKET_AG,PROC_GET_TICKET_AG,PRV_LIST_TAREAS_BASE_AG,'
         || 'PRV_LIST_HIST_BASE_AG,PRV_LIST_TICKETS_BASE_AG,';
  WHILE (V_LISTA <> '') DO
  BEGIN
    V_POS = POSITION(',' IN V_LISTA);
    V_NOMBRE = SUBSTRING(V_LISTA FROM 1 FOR V_POS - 1);
    V_LISTA = SUBSTRING(V_LISTA FROM V_POS + 1);
    IF (EXISTS (SELECT 1 FROM RDB$PROCEDURES P WHERE P.RDB$PROCEDURE_NAME = :V_NOMBRE)) THEN
      EXECUTE STATEMENT 'DROP PROCEDURE ' || V_NOMBRE;
  END
END^

SET TERM ; ^
