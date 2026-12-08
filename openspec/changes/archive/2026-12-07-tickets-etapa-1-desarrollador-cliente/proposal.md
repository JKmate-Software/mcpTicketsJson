# Proposal

## Why

El change `mapa-tools-tickets` fijó el mapa de unas 20 tools, sus capas de SP y el modelo de permisos, pero no implementa nada. Esta es la etapa 1 de su design D10: cubre a los dos actores de mayor prioridad del catálogo (desarrollador y cliente), que hoy solo tienen 4 tools de lectura y ninguna escritura.

## What Changes

- Implementar las tools de la etapa 1 sobre `PROC_MCP_*` y `PRV_MCP_*` (design D1 a D8 de `mapa-tools-tickets`):
  - lectura: `obtener_contexto_ticket`, `buscar_tickets`, `obtener_tarea`, `buscar_tareas`, `resolver_nombre`, `listar_agenda`, `listar_horas`;
  - escritura: `crear_tarea`, `modificar_tarea`, `registrar_avance_tarea`, `actualizar_ticket` (solo mensajes al cliente y notas internas), `crear_ticket`, `guardar_evento`;
  - `resumir_tickets` se reescribe sobre la capa nueva con sus dimensiones actuales, para poder borrar todos los `_AG`. `cola` y `proximaAccionDe` siguen en la etapa 2.
- Toda escritura acepta `previsualizar`: resuelve y valida sin grabar, para que el agente muestre lo que va a hacer antes de confirmarlo (decidido el 2026-12-05).
- `registrar_avance_tarea` queda como una sola llamada con el mensaje al cliente opcional (decidido el 2026-12-05).
- Los permisos salen de las marcas de `mapa-tools-tickets` D5. No se espera a `analizar-tabla-capacidades` (decidido el 2026-12-05).
- **`corregir_horas` pasa a la etapa 3** (decidido el 2026-12-05). `EDITAR_HORARIO_MANUAL`, de JK3, inserta un registro nuevo y deja el original, así que hay que confirmar con el responsable de JK3 cómo se trata el original. El caso `dev-corregir-horas` se mide en la etapa 3.
- Crear `PRV_MCP_SESION`, `PRV_MCP_TICKETS_BASE`, `PRV_MCP_TAREAS_BASE` y `PRV_MCP_HORAS_BASE`, `PROC_MCP_RESOLVER_NOMBRE` y un `PROC_MCP_*` por tool.
- Agregar a `SET_ASIGNACION_JK3` la columna de salida con el número de la tarea creada (aprobado el 2026-12-05).
- Completar por tool su SP, `inputSchema`, `outputSchema` y un ejemplo de respuesta; copiar los casos de la etapa a `medicion/agente/casos.json` y medir contra la v1.
- Los campos de respuesta que ya existen no se renombran ni se quitan; solo se agregan campos nuevos (decidido el 2026-12-05). `obtener_contexto_ticket` mantiene `resultado` y no cambia su forma.
- **BREAKING:**
  - `listar_tickets` pasa a `buscar_tickets` y `listar_tareas` a `buscar_tareas`, con respuestas nuevas; los skills de Jk3OpenSpec que usan la v2 se avisan;
  - `TICKET_NO_ENCONTRADO` pasa a `NO_ENCONTRADO`;
  - se borran los 11 `_AG` de tickets y sus archivos de `db/procedimientos/`. En `crear` no están instalados (verificado el 2026-12-05), así que el `DROP` es condicional y va por `db-scripts/`.

## Capabilities

### New Capabilities
- Ninguna: las capacidades las crea `mapa-tools-tickets`.

### Modified Capabilities
Se refinan con deltas sobre las specs que dejó `mapa-tools-tickets` en `openspec/specs/`. Los schemas concretos de cada tool van en el design:
- `acceso-sesion`: una sola definición de perfil y alcance, y `gestionarTareas` exige un desarrollador asociado.
- `resolucion-nombres`: límite de candidatos, coincidencia exacta, y personas por id, nombre o `"yo"` en las escrituras.
- `listado-tickets`: `resultado` en cada ticket (campo agregado, con el mismo nombre que en el contexto). Las colas y `proximaAccionDe` van en la etapa 2.
- `listado-tareas`: comentarios de `obtener_tarea` y listado que no depende de quién administra a quién.
- `escritura-tareas`: crear (`"yo"` por defecto), mover en el tablero, estados aceptados y el mensaje al cliente del avance.
- `escritura-tickets`: cliente en `crear_ticket`, largo máximo y actualización sin cambios.
- `agenda-tickets`: parámetros de `guardar_evento` y visitas visibles en un ticket.
- `horas-registradas`: motivos de duda y totales de `listar_horas`.
- `contrato-tools`: `previsualizar` en las escrituras, y escenarios con los nombres nuevos de las tools.

## Impact

- **Base de datos:** SP nuevos en `db-scripts/tickets-etapa-1-desarrollador-cliente/pendientes/`, cambio en `SET_ASIGNACION_JK3` con respaldo en `rollback/`, `DROP` de los 11 `_AG`. Nada se aplica sin ok explícito por grupo.
- **Código:** `src/catalogos/tickets/`, `funciones/tickets-functions.json`, `test/datos/` y la captura de contrato.
- **Dependencias:** `equipos-desarrolladores` aplicado (hecho en `crear` el 2026-12-05); `mapa-tools-tickets` archivado antes que este (hecho el 2026-12-05).
- **Open Questions heredadas de `mapa-tools-tickets`:** resueltas el 2026-12-05 (previsualizar y avance en una llamada; ver What Changes).
- **Referencias:** `openspec/changes/mapa-tools-tickets/design.md` (D1 a D10) y sus specs.
