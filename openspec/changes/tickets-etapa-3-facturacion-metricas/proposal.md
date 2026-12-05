# Proposal

## Why

Etapa 3 del design D10 de `mapa-tools-tickets`: la facturista, gerencia y el líder de equipo (prioridades 4 a 6 del catálogo) necesitan horas agregadas con las dudosas separadas, métricas de tareas y de tickets por persona, equipo y período, y vincular facturas a tickets. Hoy la v2 no tiene ninguna agregación de horas ni métricas.

## What Changes

- Implementar sobre `PROC_MCP_*` (design D1 a D8 de `mapa-tools-tickets`):
  - `resumir_horas` (dimensiones cliente, desarrollador, tipo, artículo, facturable, con ticket, mes; siempre separa las dudosas);
  - `metricas_tareas` (terminadas, desvío de estimación, cumplimiento, reaperturas);
  - `metricas_tickets` (entrantes, cerrados y abiertos; primera respuesta y resolución);
  - `vincular_factura` (capacidad `facturar`).
- Visibilidad de métricas según `verMetricasDeOtros`: `ES_ADMIN` ve a todos y el líder a sus equipos.
- Completar por tool su SP, `inputSchema`, `outputSchema` y un ejemplo; copiar los casos `fac-*`, `ger-*` y `lid-*` a `medicion/agente/casos.json` y medir contra la v1.

## Capabilities

### New Capabilities
- Ninguna: las capacidades las crea `mapa-tools-tickets`.

### Modified Capabilities
Se refinan con MODIFIED sobre las specs que deja `mapa-tools-tickets`:
- `horas-registradas`: `resumir_horas`.
- `metricas-equipo`: `metricas_tareas` y `metricas_tickets`.
- `escritura-tickets`: `vincular_factura`.

## Impact

- **Base de datos:** SP nuevos en `db-scripts/tickets-etapa-3-facturacion-metricas/pendientes/`; las agregaciones leen tablas directo cuando ningún SP de negocio resuelve el dato (D3).
- **Código:** `src/catalogos/tickets/`, `funciones/tickets-functions.json`, tests.
- **Dependencias:**
  - **Umbral de horas dudosas**, validado por la facturista, y **criterio de reapertura** de una tarea, validado con el líder.
  - **Equipos cargados** en `EQUIPOS_DESARROLLADORES` / `EQUIPOS_DES_INTEGRANTES` (`equipos-desarrolladores`), con sus líderes.
  - Medir si `GET_ASIGNACION` sirve dentro de una agregación de varios meses o si `PRV_MCP_TAREAS_BASE` replica la fecha de fin (Risks de `mapa-tools-tickets`).
  - Las etapas 1 y 2 aplicadas.
- **Referencias:** `openspec/changes/mapa-tools-tickets/design.md` (D5, D8, D10 y Risks).
