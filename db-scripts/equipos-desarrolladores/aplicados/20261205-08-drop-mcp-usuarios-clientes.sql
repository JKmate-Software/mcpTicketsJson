-- Change: equipos-desarrolladores | Task: 4.3 | Base: crear | Por: agente | Aplicado: 2026-12-05
-- Objetivo: eliminar la tabla provisoria MCP_USUARIOS_CLIENTES, reemplazada por los equipos (design D6.5).
--   Verificado antes (tarea 4.2): RDB$DEPENDENCIES no tiene dependientes; sin triggers ni permisos propios.
-- Inverso: ver rollback/08-drop-mcp-usuarios-clientes-rollback.sql (DDL + sus 4 filas).

DROP TABLE MCP_USUARIOS_CLIENTES;
