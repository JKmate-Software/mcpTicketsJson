# Procedimientos de la base

Los SP que usa el servidor: la capa `PROC_MCP_*` / `PRV_MCP_*`. Lee la identidad de la sesión (`USER_SESSION`) con `PRV_MCP_SESION` y filtra por el alcance de las `FN_MCP_ACCESO_*`. Su historial está en `db-scripts/tickets-etapa-1-desarrollador-cliente/`, `db-scripts/tickets-etapa-2-administradora/` y `db-scripts/tickets-etapa-3-facturacion-metricas/`.

## Requisitos de la base

Las colas de trabajo, la próxima acción y la cancelación (etapa 2) leen códigos de `CONFIGURACION_GENERAL` por macro, nunca fijos. Antes de instalar, la base tiene que tener estas macros con `VALOR_ENTERO` no nulo:

| Macro | Apunta a | La da de alta |
|---|---|---|
| `COLREVISAR`, `COLAGENDAR`, `COLENVPRES`, `EST10DIAS`, `ESTCANCEL` | resultados PARA REVISAR, PARA AGENDAR, PARA ENVIAR PRESUPUESTO, PRESUPUESTO PENDIENTE APROBACIÓN; estado CANCELADO | flc (Jk3OpenSpec), `alta-macros-colas-trabajo.sql` |
| `TICKFACT` | resultado PARA FACTURAR | JK3 (ya existe) |
| `TPORDNTRAB` | tipo de comprobante de las órdenes de trabajo, en `VALOR_NUMERICO` (no cuentan como factura en `listar_presupuestos`; sin ella no se excluye ninguno) | JK3 (ya existe) |
| `TICKCONFCI` | resultado ESPERANDO CONFIRMACIÓN DE CIERRE | `db-scripts/tickets-etapa-2-administradora/aplicados/20261206-01-macros-mcp-tickets.sql` |
| `ESTESPCLI` | estado ESPERANDO SU RESPUESTA | ídem |
| `TICKCANCEL` | resultado CANCELADO | ídem |

```sql
SELECT MACRO, VALOR_ENTERO FROM CONFIGURACION_GENERAL
WHERE MACRO IN ('COLREVISAR','COLAGENDAR','COLENVPRES','EST10DIAS','ESTCANCEL','TICKFACT','TICKCONFCI','ESTESPCLI','TICKCANCEL');
```

Si una macro falta o queda en NULL (el texto del catálogo no existe en esa base), su cola queda vacía sin error.

La capa anterior (`_AG`, archivos 01 a 11) se borró de la base y de esta carpeta con el grupo G4 del change (script 24, tarea 5.3). Si hiciera falta, sus archivos están en git, en el historial anterior a ese commit.

Se ejecutan en el orden del número del archivo. Primero van las funciones y los privados (`FN_*`, `PRV_*`), que son los únicos que conocen el esquema real, y después los públicos (`PROC_*`), que los usan.

### Funciones

| Orden | Función | Lo usa |
|---|---|---|
| 17 | `FN_MCP_MOTIVO_DUDA` | la única regla de hora dudosa (`SIN_DETENER`, `DURACION_EXCESIVA` o NULL); la usan 23 y 45. Va antes del 23 porque él la llama |
| 18 | `FN_MCP_COLA_TICKET` | la cola de trabajo (`cola`) de `buscar_tickets`, `resumir_tickets` y `actualizar_ticket`; lee las macros `COLREVISAR`, `COLAGENDAR`, `COLENVPRES`, `EST10DIAS`, `TICKCONFCI`, `TICKFACT` y `ESTCANCEL` |
| 19 | `FN_MCP_PROX_ACCION_DE` | quién tiene la próxima acción (`proximaAccionDe`) en las mismas tools; lee las macros `ESTESPCLI` y `TICKCONFCI` |

### Lecturas

| Orden | Procedimiento | Lo usa |
|---|---|---|
| 20 | `PRV_MCP_SESION` | todos los `PROC_MCP_*` (perfil, usuario, desarrollador y capacidades) |
| 21 | `PRV_MCP_TICKETS_BASE` | los `PROC_MCP_*` de tickets (`obtener_contexto_ticket`, `buscar_tickets`, `resumir_tickets` y las escrituras de tickets); desde la etapa 2 devuelve también `COD_ESTADO_RECLAMO`, la entrada de las funciones 18 y 19 |
| 22 | `PRV_MCP_TAREAS_BASE` | los `PROC_MCP_*` de tareas (`obtener_tarea`, `buscar_tareas`, `obtener_contexto_ticket` y las escrituras de tareas) |
| 23 | `PRV_MCP_HORAS_BASE` | `PROC_MCP_LIST_HORAS` (`listar_horas`) y `PROC_MCP_LIST_PRESUPUESTOS`; desde la etapa 3 devuelve también el tipo actual de la tarea, su artículo facturable (`COD_ARTICULO`) y si es un descanso (`ES_DESCANSO`), para resumir horas y métricas; el motivo de duda sale de la función 17 |
| 24 | `PROC_MCP_RESOLVER_NOMBRE` | `resolver_nombre`, el helper de nombres de las escrituras y la validación de asistentes de `guardar_evento` (41); desde la etapa 3 resuelve también equipos (`P_TIPO = 'equipo'`, alcance por perfil) |
| 25 | `PROC_MCP_GET_TICKET` (+ `PRV_MCP_VALIDA_TICKET`) | `obtener_contexto_ticket`; la validación la usan 25 a 28 |
| 26 | `PROC_MCP_LIST_HIST_TICKET` | `obtener_contexto_ticket` (visibilidad según el perfil) |
| 27 | `PROC_MCP_LIST_PRESUP_TICKET` | `obtener_contexto_ticket` |
| 28 | `PROC_MCP_LIST_ADJ_TICKET` | `obtener_contexto_ticket` |
| 29 | `PROC_MCP_LIST_TICKETS` | `buscar_tickets`; desde la etapa 2, filtros `colas` y `proximaAccionDe` y las salidas `COLA` y `PROXIMA_ACCION_DE` (usa 18 y 19) |
| 30 | `PROC_MCP_RES_TICKETS` | `resumir_tickets`; desde la etapa 2, dimensiones `COLA` y `PROXIMA_ACCION_DE` con antigüedad promedio y los 3 tickets más antiguos de cada cola (filas `ANTIGUO`) |
| 31 | `PROC_MCP_GET_TAREA` (+ `PRV_MCP_VALIDA_TAREA`) | `obtener_tarea`; la validación la usan 31 y 32 |
| 32 | `PROC_MCP_LIST_COMENT_TAREA` | `obtener_tarea` |
| 33 | `PROC_MCP_LIST_TAREAS` | `buscar_tareas`, `obtener_contexto_ticket` |
| 34 | `PROC_MCP_LIST_AGENDA` | `listar_agenda`, `obtener_contexto_ticket`, la disponibilidad de `guardar_evento`; desde el script 25 del change, el perfil 2 ignora el filtro de persona |
| 35 | `PROC_MCP_LIST_HORAS` | `listar_horas` |
| 42 | `PROC_MCP_LIST_PRESUPUESTOS` | `listar_presupuestos` (pendientes, aprobados sin factura, excedidos); usa 20, 21 y 23 y la macro `TPORDNTRAB`. Va después de las escrituras solo por numeración: no depende de ellas |
| 43 | `PRV_MCP_ALCANCE_METRICAS` | qué desarrolladores puede medir la sesión (`verMetricasDeOtros`) y con qué límite de cliente; la usan las métricas de tareas y el filtro `equipo` de `resumir_horas`. Usa 20. Numerado después de las escrituras, pero no depende de ellas |
| 44 | `PROC_MCP_RES_HORAS` | `resumir_horas` (confiables y dudosas por cliente, desarrollador, tipo, artículo, facturable, con ticket y mes; filtro `equipo`); usa 20 y 23 |
| 45 | `PROC_MCP_MET_TAREAS` | `metricas_tareas` (terminadas, en curso, vencidas, horas, desvío, cumplimiento, reaperturas y comparación con el equipo); lee las tablas con el alcance de 43, y usa 20 y 17 |
| 46 | `PROC_MCP_MET_TICKETS` | `metricas_tickets` (entrantes, cerrados, cancelados, abiertos, primera respuesta y resolución); usa 20 y las macros `TICKFACT`, `TICKCONFCI` y `ESTCANCEL` |
| 47 | `PROC_MCP_INS_FACTURA_TICKET` | `vincular_factura` (busca la factura por número completo o sin letra, rechaza órdenes de trabajo `TPORDNTRAB` y anuladas, `AMBIGUO` con candidatos, aviso de otro cliente); delega la grabación en `PROC_ASOCIAR_FACTURA_TICKET` de JK3 (`RECLAMOS_COMPROBANTES`, hito de estado y `ASOC_FACTURA`, macro `TICKFACTDO`); usa 18, 19, 20 y 21 |

### Escrituras

Graban con el usuario de la sesión y no hacen commit: la tool abre la transacción y hace commit, o rollback si es `previsualizar` o hay un error.

| Orden | Procedimiento | Lo usa | SP de negocio de JK3 |
|---|---|---|---|
| 36 | `PROC_MCP_INS_TAREA` | `crear_tarea` | `SET_ASIGNACION_JK3` |
| 37 | `PROC_MCP_UPD_TAREA` | `modificar_tarea` | `UDP_ASIGNACION_JK3`, `SET_ORDEN_KANBAN_ASIGNACION` |
| 38 | `PROC_MCP_INS_AVANCE_TAREA` | `registrar_avance_tarea` | `PROC_INSERT_MENSAJES_ASIGNACION`, `SET_ORDEN_KANBAN_ASIGNACION`, `PROC_INS_MEN_TICKET_PORTAL` |
| 39 | `PROC_MCP_UPD_TICKET` | `actualizar_ticket`: mensaje al cliente, nota interna, próxima acción, asignación (solo operadores activos) y cierre (normal o cancelación); devuelve `COLA` y `PROXIMA_ACCION_DE` con 18 y 19 y lee las macros `TICKFACT` y `TICKCANCEL` | `PROC_INS_MEN_TICKET_PORTAL`, `PROC_CERRAR_TICKET_PORTAL` |
| 40 | `PROC_MCP_INS_TICKET` | `crear_ticket` | `PROC_INSERT_MENSAJE_RECLAMO_JK3` |
| 41 | `PROC_MCP_GRABAR_EVENTO` | `guardar_evento` | `PROC_GRABAR_EVENTO`, `PROC_MODIFICAR_EVENTO`, `PROC_INS_EVENTO_ASISTENTES` |

El 36 necesita que `SET_ASIGNACION_JK3` devuelva `COD_ASIGNACION_JK3_NUEVO` como última columna. Ese cambio no está en esta carpeta porque es un SP de JK3: lo aplica el script 17 del change (respaldo en `rollback/20261206-17-…`).

Los SP de la capa MCP usan `PROC_GET_HITOS_TICKET_PORTAL` (historial) y `PROC_GET_ARCHIVO_ADJ_SAC_X_RECL` (adjuntos), que ya existen en la base de la v1.

## Cómo aplicarlos

Los archivos están en UTF-8 y la base usa `ISO8859_1`; conectate con charset UTF8 para que Firebird convierta los acentos de los comentarios.

```bash
for f in db/procedimientos/*.sql; do isql -user SYSDBA -ch UTF8 -i "$f" "127.0.0.1/3050:E:\Bases\CREAR_JK3_20261204.FDB" || break; done
```

## Permisos

Si el MCP no se conecta como `SYSDBA`, hay que dar:

- `EXECUTE` de los públicos al usuario de conexión del MCP.
- `EXECUTE` de cada privado a los públicos que lo usan.
- `EXECUTE` sobre `PROC_GET_HITOS_TICKET_PORTAL` y `PROC_GET_ARCHIVO_ADJ_SAC_X_RECL` a los SP que los envuelven.

## Estado

Capa MCP: 20 a 24 aplicados en `crear` (`CREAR_JK3_20261204.FDB`) el 2026-12-05 y 25 a 35 el 2026-12-06, y el 34 se actualizó ese mismo día con el script 25 del change. Las escrituras (36 a 41) se aplicaron el 2026-12-06, junto con el script 26 del change, que actualiza el 24 para aceptar la columna "archivada" (ver `db-scripts/tickets-etapa-1-desarrollador-cliente/aplicados/`).

Etapa 2 (`db-scripts/tickets-etapa-2-administradora/`): el 2026-12-06 se aplicaron en `crear` las 3 macros nuevas (script 01), las funciones 18 y 19 (scripts 02 y 03) y la versión del 21 con `COD_ESTADO_RECLAMO` (script 04, respaldo en `rollback/20261206-04-…`). El 2026-12-07 se aplicaron las versiones del 29 y el 30 con colas (scripts 05 y 06, respaldos en `rollback/20261207-…`) y el 42 nuevo (script 07). Ese mismo día se aplicó la versión del 39 con próxima acción, asignación y cierre (script 08, respaldo en `rollback/20261207-08-…`).

Etapa 3 (`db-scripts/tickets-etapa-3-facturacion-metricas/`): el 2026-12-07 se aplicaron en `crear` las versiones del 23 con tipo, artículo y descanso (script 01) y del 24 con el tipo `equipo` (script 03), con respaldos en `rollback/20261207-…`, y el 43 nuevo (script 02). Ese mismo día se aplicó el grupo G2: el 44 (script 04), la función 17 (script 05), la versión del 23 que usa esa función (script 06, sin cambio de resultados, respaldo en `rollback/20261207-06-…`), el 45 (script 07) y el 46 (script 08). También se aplicó el grupo G3: el 47 (script 09).

`_AG`: borrados de `crear` el 2026-12-06 con el script 24 del change (no estaban instalados ahí) y de esta carpeta con la tarea 5.3.
