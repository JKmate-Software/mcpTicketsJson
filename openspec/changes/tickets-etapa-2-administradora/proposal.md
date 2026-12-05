# Proposal

## Why

Etapa 2 del design D10 de `mapa-tools-tickets`: la administradora (prioridad 3 del catálogo) necesita ver sus colas de trabajo, saber quién tiene la próxima acción y gestionar tickets (próxima acción, asignar, cerrar) y presupuestos pendientes. Nada de eso existe en la v2.

## What Changes

- Implementar sobre `PROC_MCP_*` (design D1 a D8 de `mapa-tools-tickets`):
  - `resumir_tickets` con las dimensiones `cola` y `proximaAccionDe`;
  - `buscar_tickets` con el filtro por cola y por quién tiene la próxima acción;
  - `actualizar_ticket` con próxima acción, asignar y cerrar con motivo (capacidad `gestionarTicket`);
  - `listar_presupuestos` (pendientes con antigüedad, aprobados sin factura, excedidos).
- Completar por tool su SP, `inputSchema`, `outputSchema` y un ejemplo; copiar los casos `adm-*` a `medicion/agente/casos.json` y medir contra la v1.

## Capabilities

### New Capabilities
- Ninguna: las capacidades las crea `mapa-tools-tickets`.

### Modified Capabilities
Se refinan con MODIFIED sobre las specs que deja `mapa-tools-tickets`:
- `listado-tickets`: colas y quién tiene la próxima acción en `buscar_tickets` y `resumir_tickets`.
- `escritura-tickets`: próxima acción, asignar y cerrar en `actualizar_ticket`.
- `presupuestos-facturacion`: `listar_presupuestos`.

## Impact

- **Base de datos:** SP nuevos en `db-scripts/tickets-etapa-2-administradora/pendientes/`; se delega en `PROC_INS_MEN_TICKET_PORTAL` y en `PROC_CERRAR_TICKET_PORTAL`.
- **Código:** `src/catalogos/tickets/`, `funciones/tickets-functions.json`, tests.
- **Dependencias:**
  - **`flc-estados-accionables-tickets` (Jk3OpenSpec).** Al 2026-12-05 su parte de base está en `crear` (estados nuevos y 7 colas); le quedan tareas de UI. Esta etapa usa esos estados y el criterio de sus colas (Risks de `mapa-tools-tickets`).
  - Quién tiene la próxima acción no lo modela flc: el supuesto (derivarlo del estado) se confirma en el design de esta etapa.
  - La etapa 1 (`tickets-etapa-1-desarrollador-cliente`) aplicada: `PRV_MCP_*`, `resolver_nombre` y `actualizar_ticket` base.
- **Referencias:** `openspec/changes/mapa-tools-tickets/design.md` (D8, D10 y Risks).
