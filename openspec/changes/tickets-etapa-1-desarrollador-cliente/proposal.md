# Proposal

## Why

El change `mapa-tools-tickets` fijó el mapa de unas 20 tools, sus capas de SP y el modelo de permisos, pero no implementa nada. Esta es la etapa 1 de su design D10: cubre a los dos actores de mayor prioridad del catálogo (desarrollador y cliente), que hoy solo tienen 4 tools de lectura y ninguna escritura.

## What Changes

- Implementar las tools de la etapa 1 sobre `PROC_MCP_*` y `PRV_MCP_*` (design D1 a D8 de `mapa-tools-tickets`):
  - lectura: `obtener_contexto_ticket`, `buscar_tickets`, `obtener_tarea`, `buscar_tareas`, `resolver_nombre`, `listar_agenda`, `listar_horas`;
  - escritura: `crear_tarea`, `modificar_tarea`, `registrar_avance_tarea`, `actualizar_ticket` (solo mensajes al cliente y notas internas), `crear_ticket`, `guardar_evento`, `corregir_horas`.
- Crear `PRV_MCP_SESION`, `PRV_MCP_TICKETS_BASE`, `PRV_MCP_TAREAS_BASE` y `PRV_MCP_HORAS_BASE`, y `PROC_MCP_RESOLVER_NOMBRE`.
- Agregar a `SET_ASIGNACION_JK3` la columna de salida con el número de la tarea creada (aprobado el 2026-12-05).
- Completar por tool su SP, `inputSchema`, `outputSchema` y un ejemplo de respuesta; copiar los casos de la etapa a `medicion/agente/casos.json` y medir contra la v1.
- **BREAKING:**
  - `listar_tickets` pasa a `buscar_tickets` y `listar_tareas` a `buscar_tareas`, con respuestas nuevas; los skills de Jk3OpenSpec que usan la v2 se avisan;
  - `TICKET_NO_ENCONTRADO` pasa a `NO_ENCONTRADO`;
  - se borran los 11 `_AG` de tickets (`DROP` por `db-scripts/` con su respaldo) y sus archivos de `db/procedimientos/`.

## Capabilities

### New Capabilities
- Ninguna: las capacidades las crea `mapa-tools-tickets`.

### Modified Capabilities
Se refinan con MODIFIED, sobre las specs que deja `mapa-tools-tickets` en `openspec/specs/`, con los schemas concretos de cada tool:
- `acceso-sesion`: perfil y capacidades de la sesión.
- `resolucion-nombres`: `resolver_nombre` y la resolución dentro de las escrituras.
- `contexto-ticket`: visibilidad por perfil y adjuntos.
- `listado-tickets`: `buscar_tickets` (sin colas, que van en la etapa 2).
- `listado-tareas`: `buscar_tareas` y `obtener_tarea`.
- `escritura-tareas`: crear, modificar, registrar avance y corregir horas.
- `escritura-tickets`: `crear_ticket` y los mensajes de `actualizar_ticket`.
- `agenda-tickets`: `listar_agenda` y `guardar_evento`.
- `horas-registradas`: `listar_horas`.
- `contrato-tools`: errores con código estable y escrituras que devuelven el objeto.

## Impact

- **Base de datos:** SP nuevos en `db-scripts/tickets-etapa-1-desarrollador-cliente/pendientes/`, cambio en `SET_ASIGNACION_JK3` con respaldo en `rollback/`, `DROP` de los 11 `_AG`. Nada se aplica sin ok explícito por grupo.
- **Código:** `src/catalogos/tickets/`, `funciones/tickets-functions.json`, `test/datos/` y la captura de contrato.
- **Dependencias:** `equipos-desarrolladores` aplicado (hecho en `crear` el 2026-12-05); `mapa-tools-tickets` archivado antes que este.
- **Open Questions heredadas** (se resuelven en el design de esta etapa):
  - ¿las escrituras con nombres resueltos aceptan un modo `previsualizar`, o la confirmación queda en manos del agente y del cliente MCP?
  - ¿el avance de una tarea va en una llamada (`registrar_avance_tarea`) o en dos (`modificar_tarea` + `actualizar_ticket`)?
- **Referencias:** `openspec/changes/mapa-tools-tickets/design.md` (D1 a D10) y sus specs.
