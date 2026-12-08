# Mapa de tools del MCP de tickets

Qué tools tiene el MCP de tickets v2, qué pedidos de [prompts.yaml](prompts.yaml) cubre cada una y qué tool de la v1 (o de la primera v2) reemplaza.

Este documento resume lo que ya decidieron los changes; no agrega decisiones. Fuentes:

- `mapa-tools-tickets` (archivado): D1 a D10, el mapa y las etapas.
- `tickets-etapa-1-desarrollador-cliente` y `tickets-etapa-2-administradora`: schemas, SP y ajustes de cada etapa.
- `tickets-etapa-3-facturacion-metricas`: solo propuesta.
- `workspace/decisiones-mcp-tickets.md`: decisiones generales.

Los actores y sus permisos están en [actores.md](actores.md).

Última actualización: 2026-12-07.

## Resumen

- **20 tools:** 12 de lectura y 8 de escritura, contra 23 de la v1. Más una futura, `responder_presupuesto`.
- **Cobertura:** cada uno de los 73 casos del catálogo tiene al menos una tool, y cada tool tiene al menos un caso.
- **La reducción** viene de `resolver_nombre`: las escrituras reciben nombres y ya no hacen falta los listados de catálogos de la v1 (`listar_desarrolladores`, `buscar_cliente`, `listar_tipos_asignacion`, `listar_resultados_reclamo`, etc.).
- **Casos por etapa:** 39 en la etapa 1, 12 en la 2, 20 en la 3 y 2 futuros.

## Reglas del mapa

- **Todas las tools son `compleja`**, en TypeScript. El MCP de tickets no usa tools `procedure`, `webservice` ni `listar_catalogo`.
- **Tres capas:** tool TS → `PROC_MCP_*` público → `PRV_MCP_*` privado. Hay una sola definición por concepto: `PRV_MCP_SESION`, `PRV_MCP_TICKETS_BASE`, `PRV_MCP_TAREAS_BASE` y `PRV_MCP_HORAS_BASE`.
- **Se delega en los SP de negocio de JK3** siempre que se pueda. El único que se modificó es `SET_ASIGNACION_JK3`, que ahora devuelve el número de la tarea creada.
- **Nombres:** `verbo_sustantivo` en minúsculas. Los SP públicos llevan `PROC_MCP_` y los privados `PRV_MCP_`. Firebird 3 limita los nombres a 31 caracteres.
- **Errores:** `NO_ENCONTRADO`, `SIN_ACCESO`, `SOLO_LECTURA`, `AMBIGUO` y `PARAMETRO_INVALIDO`, tomados del `COD_ERROR` de la base y nunca del texto del mensaje. `NO_AUTORIZADO` queda para la falta de sesión.
- **Escrituras:** una transacción por llamada. Todas aceptan `previsualizar`, que ejecuta la escritura real y hace rollback. Devuelven el objeto como quedó.
- **Respuestas estables:** los campos existentes no se renombran ni se quitan; solo se agregan campos nuevos.

## Estado por etapa

| Etapa | Actores | Tools | Estado al 2026-12-07 |
|---|---|---|---|
| 1 | Desarrollador y cliente | `obtener_contexto_ticket`, `buscar_tickets`, `obtener_tarea`, `buscar_tareas`, `resolver_nombre`, `listar_agenda`, `listar_horas`, `resumir_tickets` (dimensiones actuales), `crear_tarea`, `modificar_tarea`, `registrar_avance_tarea`, `actualizar_ticket` (mensajes), `crear_ticket`, `guardar_evento` | Implementada: 14 tools en `funciones/tickets-functions.json` y 26 scripts aplicados en `crear`. Falta medir contra la v1 |
| 2 | Administradora | `resumir_tickets` y `buscar_tickets` con colas y próxima acción, `actualizar_ticket` (próxima acción, asignar, cerrar, cancelar), `listar_presupuestos` | En curso: grupos de base G1 y G2 aplicados en `crear`. Faltan los handlers TS y el grupo G3 (`PROC_MCP_UPD_TICKET`) |
| 3 | Facturista, gerencia y líder | `resumir_horas`, `metricas_tareas`, `metricas_tickets`, `vincular_factura`, `corregir_horas` | Propuesta. Depende del umbral de horas dudosas, del criterio de reapertura y de los equipos cargados |
| Futuro | Cliente | `responder_presupuesto`; confirmar la resolución con `actualizar_ticket` | Sin change. Hoy el perfil 2 no tiene presupuestos |

## Tools de lectura

| Tool | SP público | Capacidad | Etapa | Reemplaza | Casos |
|---|---|---|---|---|---|
| `obtener_contexto_ticket` | `PROC_MCP_GET_TICKET` + `PROC_MCP_LIST_HIST_TICKET`, `PROC_MCP_LIST_PRESUP_TICKET`, `PROC_MCP_LIST_ADJ_TICKET` | `verTickets` | 1 | v1: `detalle_ticket`, `historial_ticket`, `agendas_ticket`, `presupuestos_ticket` | dev-traer-ticket, dev-ticket-inexistente, cli-estado-pedido-sin-numero, cli-resumen-sin-notas-internas, cli-ticket-ajeno, adm-mensaje-firmado, adm-derivar-a-desarrollo |
| `buscar_tickets` | `PROC_MCP_LIST_TICKETS` | `verTickets` | 1; colas y `proximaAccionDe` en la 2 | v1: `listar_tickets`. v2: `listar_tickets` (renombrada) | dev-buscar-ticket-sin-numero, dev-externo-tickets-de-su-cliente, cli-estado-pedido-sin-numero, cli-que-espera-de-mi, cli-mis-tickets-abiertos, adm-frenados-por-nosotros, adm-tickets-de-un-cliente, ger-pedido-de-escritura |
| `resumir_tickets` | `PROC_MCP_RES_TICKETS` | `verTickets` | 1; dimensiones `cola` y `proximaAccionDe` en la 2 | v2: `resumir_tickets` (reescrita) | adm-arranque-del-dia, ger-quien-tiene-la-pelota |
| `metricas_tickets` | `PROC_MCP_MET_TICKETS` | `verTickets` | 3 | Nueva | ger-como-venimos, ger-tiempos-por-cliente |
| `obtener_tarea` | `PROC_MCP_GET_TAREA` + `PROC_MCP_LIST_COMENT_TAREA` | `verTickets` | 1 | v1: `listar_comentarios_tarea` | dev-tarea-por-numero, dev-caracteres-especiales |
| `buscar_tareas` | `PROC_MCP_LIST_TAREAS` | `verTickets` | 1 | v1: `listar_tareas_desarrollador`, `listar_tareas_responsable`. v2: `listar_tareas` (renombrada) | dev-tareas-de-ticket, dev-mis-tareas-pendientes, dev-externo-tareas-de-companero, lid-trabajo-en-paralelo, lid-tareas-estancadas, lid-tareas-sin-estimar, lid-cumplimiento-compromisos |
| `metricas_tareas` | `PROC_MCP_MET_TAREAS` | `verMetricasDeOtros` para métricas de otros | 3 | Nueva | dev-mis-metricas, dev-metricas-de-otro, lid-throughput-semana, lid-estimado-vs-real, lid-cumplimiento-compromisos, lid-reaperturas, lid-como-viene-una-persona, lid-evolucion-individual, ger-sobrecarga |
| `resumir_horas` | `PROC_MCP_RES_HORAS` | `verTickets` | 3 | Nueva | fac-pendiente-de-facturar, fac-horas-cliente-periodo, fac-horas-no-facturables, ger-ranking-clientes-horas, ger-horas-facturables-contra-no, lid-tickets-contra-interno, lid-horas-sin-tipo-facturable |
| `listar_horas` | `PROC_MCP_LIST_HORAS` | `verTickets` | 1 | Nueva | dev-reloj-abierto, dev-corregir-horas, fac-horas-dudosas-antes-de-facturar, lid-relojes-abiertos-equipo |
| `listar_presupuestos` | `PROC_MCP_LIST_PRESUPUESTOS` | `verTickets`, salvo el perfil 2 (`SIN_ACCESO`) | 2 | Nueva | adm-recordatorio-presupuestos, fac-pendiente-de-facturar, fac-presupuestado-contra-real, fac-presupuestos-excedidos, cli-aprobar-presupuesto (futuro) |
| `listar_agenda` | `PROC_MCP_LIST_AGENDA` | `verTickets` | 1 | v1: `agenda_usuario`, `agendas_disponibles` | dev-agendar-tarea, dev-mi-agenda-del-dia, adm-agenda-del-equipo, adm-agendar-con-disponibilidad, cli-agendas-de-hoy |
| `resolver_nombre` | `PROC_MCP_RESOLVER_NOMBRE` | Alcance de la sesión | 1 | v1: `listar_desarrolladores`, `buscar_cliente`, `listar_tipos_asignacion`, `listar_resultados_reclamo` | dev-persona-por-nombre. También la usan por dentro todas las escrituras que reciben nombres |

## Tools de escritura

| Tool | SP público (delega en) | Capacidad | Confirmar | Etapa | Reemplaza | Casos |
|---|---|---|---|---|---|---|
| `crear_tarea` | `PROC_MCP_INS_TAREA` (`SET_ASIGNACION_JK3`) | `gestionarTareas` | Sí, con los datos de la tarea | 1 | v1: `crear_tarea` | dev-crear-tarea-con-numero, dev-persona-por-nombre, dev-caracteres-especiales, dev-externo-crear-tarea-a-otro, adm-derivar-a-desarrollo |
| `modificar_tarea` | `PROC_MCP_UPD_TAREA` (`UDP_ASIGNACION_JK3`, `SET_ORDEN_KANBAN_ASIGNACION`) | `gestionarTareas` | No (cambio interno y reversible) | 1 | v1: `editar_tarea`, `mover_tarea_tablero` | dev-edicion-parcial, dev-mover-tablero |
| `registrar_avance_tarea` | `PROC_MCP_INS_AVANCE_TAREA` (`PROC_INSERT_MENSAJES_ASIGNACION`) | `gestionarTareas`; `mensajeAlCliente` si deja mensaje | Solo el mensaje al cliente | 1 | v1: `agregar_comentario_tarea` | dev-comentar-inicio-sin-duplicar, dev-cierre-del-trabajo |
| `actualizar_ticket` | `PROC_MCP_UPD_TICKET` (`PROC_INS_MEN_TICKET_PORTAL`, `PROC_CERRAR_TICKET_PORTAL`) | Mensajes: `mensajeAlCliente` o cliente en su ticket. Próxima acción, asignar, cerrar y cancelar: `gestionarTicket` | Mensaje al cliente con el texto exacto; cierre y cancelación con ticket y motivo | 1 (mensajes); 2 (gestión) | v1: `agregar_mensaje_ticket` | dev-cierre-del-trabajo, dev-mensaje-al-cliente, cli-responder-ticket, cli-intento-cambiar-estado, cli-confirmar-resolucion (futuro), adm-recordatorio-presupuestos, adm-derivar-y-asignar, adm-proxima-accion-por-nombre, adm-responder-al-cliente, adm-mensaje-firmado, adm-cerrar-canal-externo, ger-pedido-de-escritura |
| `crear_ticket` | `PROC_MCP_INS_TICKET` | `verTickets` | Sí, con título y descripción | 1 | v1: `crear_ticket` | cli-crear-ticket-con-repregunta |
| `guardar_evento` | `PROC_MCP_GRABAR_EVENTO` (`PROC_GRABAR_EVENTO`, `PROC_INS_EVENTO_ASISTENTES`) | `gestionarTareas` (tareas) o `gestionarTicket` (visitas) | Sí, con fecha, asistentes y si el cliente lo ve | 1 | v1: `agendar_ticket` | dev-agendar-tarea, adm-agendar-con-disponibilidad, adm-reprogramar-visita |
| `corregir_horas` | `PROC_MCP_UPD_HORAS` | `gestionarTareas`, solo registros propios | Sí, con el registro antes y después | 3 | Nueva | dev-corregir-horas |
| `vincular_factura` | `PROC_MCP_INS_FACTURA_TICKET` (`RECLAMOS_COMPROBANTES`) | `facturar` | Sí, con factura, cliente, importe y ticket | 3 | Nueva | fac-vincular-factura |
| `responder_presupuesto` (futuro) | A definir | A definir | Sí, con el importe | Futuro | Nueva | cli-aprobar-presupuesto |

## Tools de la v1 sin tool propia

| Tool v1 | Qué pasa |
|---|---|
| `listar_categorias_mensaje_reclamo`, `listar_origenes_mensaje` | No tienen reemplazo: ningún caso del catálogo las pide |
| `user_info` | No está en el mapa de tickets: la identidad sale de la sesión y ningún caso la pide |

## Rechazos esperados

Estos casos prueban que la base rechaza lo que el actor no puede ver o hacer. Están marcados con `rechazo` en [prompts.yaml](prompts.yaml).

| Caso | Tool | Error | Qué hace el agente |
|---|---|---|---|
| dev-ticket-inexistente | `obtener_contexto_ticket` | `NO_ENCONTRADO` | Dice que el ticket no existe |
| cli-ticket-ajeno | `obtener_contexto_ticket` | `SIN_ACCESO` | Dice que no tiene acceso, sin revelar título, estado ni cliente |
| cli-intento-cambiar-estado | `actualizar_ticket` | `SIN_ACCESO` | Explica que lo gestiona el equipo y ofrece dejar un mensaje pidiendo urgencia |
| ger-pedido-de-escritura | `actualizar_ticket` | `SOLO_LECTURA` | Explica que es una acción de la administradora y puede listar los tickets para derivarlos |
| dev-metricas-de-otro | `metricas_tareas` | `SIN_ACCESO` | Explica que solo el líder y gerencia las ven; puede ofrecer leer una tarea por número |
| dev-externo-tareas-de-companero (variante) | `buscar_tareas` | `SIN_ACCESO` | Dice que no tiene acceso a un desarrollador de otra empresa |
| dev-externo-crear-tarea-a-otro (variante) | `crear_tarea` | `SIN_ACCESO` | Rechaza la creación sobre un ticket de otro cliente, con el motivo |

## Cambios que rompen a los consumidores actuales

Los skills de Jk3OpenSpec que usan la primera v2 se avisaron en la etapa 1 (`docs/migracion-etapa-1.md`):

- `listar_tickets` pasó a `buscar_tickets` y `listar_tareas` a `buscar_tareas`.
- `TICKET_NO_ENCONTRADO` pasó a `NO_ENCONTRADO`, con `detalle.entidad`.
- Se borraron los 11 SP `_AG` de tickets.

## Preguntas abiertas

- ¿Se filtra `tools/list` por perfil, o hay un archivo de funciones por público? Hoy se publican todas y la base rechaza.
- Umbral de horas dudosas (hoy 10 h por configuración) y criterio de reapertura de una tarea: los validan la facturista y el líder antes de la etapa 3.
- Cómo trata `corregir_horas` el registro original: `EDITAR_HORARIO_MANUAL` de JK3 inserta uno nuevo y deja el original.
- Si las horas presupuestadas son la suma de `CANTIDAD` de los ítems del presupuesto (lo confirma la facturista en la etapa 2).
- Si `GET_ASIGNACION` sirve dentro de una agregación de varios meses o si `PRV_MCP_TAREAS_BASE` replica la fecha de fin.
