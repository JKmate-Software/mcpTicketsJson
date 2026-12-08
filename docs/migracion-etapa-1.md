# Migración a la etapa 1 del MCP de tickets v2

Para quienes mantienen skills o agentes que usan el MCP de tickets: los skills de `Jk3OpenSpec` (`jkmate-*`, `crear-tarea-dev` y `_shared/tickets-y-tareas.md`) y cualquier otro que llame a `mcp-tickets-json`.

La etapa 1 (change `tickets-etapa-1-desarrollador-cliente`) lleva la v2 de 4 a 14 tools, cambia el nombre de dos y agrega escrituras. El detalle de cada tool está en el [README](../README.md#tools).

## Qué hay que tocar hoy

Al 2026-12-06, ningún skill de `Jk3OpenSpec` usa la v2: todos llaman a la **v1** (`tickets-jkmate-mcp`, conector de claude.ai), que no cambia. Este documento sirve para dos casos:

- un skill que ya usaba la v2 con los nombres viejos: ver [Cambios en la v2](#cambios-en-la-v2);
- un skill que pasa de la v1 a la v2: ver [De la v1 a la v2](#de-la-v1-a-la-v2).

## Cambios en la v2

### Tools que cambian

| Tool anterior | Reemplazo | Qué cambia |
|---|---|---|
| `listar_tickets` | `buscar_tickets` | Nombre nuevo. Cada ticket suma `resultado` (la próxima acción, el mismo campo que en `obtener_contexto_ticket`) y `diasSinMovimiento`. Filtros nuevos: `cliente` (por nombre) y `diasSinMovimiento`. `asignadoA` y `agendadoA` aceptan también un nombre. |
| `listar_tareas` | `buscar_tareas` | Nombre nuevo. Filtros nuevos: `equipo`, `enCurso`, `vencidas`, `estancadas` y `sinEstimar`. `desarrollador` y `responsable` aceptan también un nombre. Ya no depende de a quién administra el usuario en JK3: lista todas las tareas de su alcance. |
| `obtener_contexto_ticket` | `obtener_contexto_ticket` | Se elimina `soloVisibleCliente`: la visibilidad del historial sale del perfil de la sesión (un usuario de cliente nunca ve notas internas). La forma de la respuesta no cambia. |
| `resumir_tickets` | `resumir_tickets` | Mismo nombre y misma salida. Suma los filtros `cliente` y `diasSinMovimiento`, como `buscar_tickets`. |

Ningún campo de respuesta se renombró ni se quitó: solo se agregaron campos.

### Estados de ticket

Los valores de `estado` se alinearon con los de la base (`ESTADOS_RECLAMOS`). Cambia tanto el filtro `estados` como lo que viene en las respuestas:

| Antes | Ahora |
|---|---|
| `INICIADO` | `NUEVO` |
| `PENDIENTE` | `ESPERANDO SU RESPUESTA` |
| — | `RESUELTO` (nuevo) |

El resto (`INICIADO Y EN TRÁMITE`, `EN TRÁMITE`, `AGENDADO`, `A PRESUPUESTAR`, `PRESUPUESTO APROBADO`, `FINALIZADO`, `CANCELADO`) sigue igual.

### Códigos de error

| Antes | Ahora |
|---|---|
| `TICKET_NO_ENCONTRADO` | `NO_ENCONTRADO`, con `detalle.entidad` (`ticket`, `tarea`, `persona`, …). Vale para cualquier cosa que no existe, no solo tickets. |
| `NO_AUTORIZADO` para un dato fuera del alcance | `SIN_ACCESO`. `NO_AUTORIZADO` queda solo para cuando no hay una sesión válida. |
| — | `AMBIGUO` (nuevo): un nombre coincide con varios; los candidatos vienen en `detalle.candidatos`. |
| — | `SOLO_LECTURA` (nuevo): el perfil puede ver el dato pero no modificarlo. |

Un skill que comparaba contra `TICKET_NO_ENCONTRADO` tiene que pasar a `NO_ENCONTRADO`. Ante `AMBIGUO`, lo esperado es mostrarle los candidatos al usuario y repetir la llamada con el código elegido.

### Tools nuevas

- **Lectura:** `obtener_tarea`, `resolver_nombre`, `listar_agenda` y `listar_horas`.
- **Escritura:** `crear_tarea`, `modificar_tarea`, `registrar_avance_tarea`, `actualizar_ticket` (solo mensajes al cliente y notas internas), `crear_ticket` y `guardar_evento`.

Todas las escrituras aceptan `previsualizar: true`: hacen la escritura real y la deshacen, así que devuelven los mismos errores y el mismo resultado que la escritura real, sin grabar nada. La respuesta trae `previsualizacion: true` o `false`. Un skill que escribe algo que ve el cliente (un mensaje, una visita agendada, un ticket nuevo) tiene que previsualizar primero, mostrarle el resultado al usuario y grabar solo con su confirmación.

## De la v1 a la v2

| Tool de la v1 | Reemplazo en la v2 | Notas |
|---|---|---|
| `listar_tickets` | `buscar_tickets` | "Mis tickets": `asignadoA: "yo"`. Pagina con `limite`/`desplazamiento` y devuelve `total`. |
| `detalle_ticket`, `historial_ticket`, `agendas_ticket`, `presupuestos_ticket` | `obtener_contexto_ticket` | Una sola llamada en lugar de cuatro. Sin `P_SOLO_VISIBLE_CLIENTE`: lo decide el perfil. |
| `buscar_cliente` | `resolver_nombre` (`tipo: "cliente"`) | Las tools que reciben `cliente` ya aceptan el nombre. |
| `crear_ticket` | `crear_ticket` | Solo da de alta. La categoría, el origen y el resultado inicial los pone la tool: no hacen falta `listar_resultados_reclamo`, `listar_categorias_mensaje_reclamo` ni `listar_origenes_mensaje`. |
| `agregar_mensaje_ticket` | `actualizar_ticket` | `mensajeAlCliente` y/o `notaInterna`. Reasignar, cambiar el estado o la próxima acción llega en la etapa 2. |
| `listar_desarrolladores` | `resolver_nombre` (`tipo: "desarrollador"`) | Las tools que reciben `desarrollador` ya aceptan el nombre. |
| `listar_tipos_asignacion` | `resolver_nombre` (`tipo: "tipoTarea"`) | `crear_tarea` y `modificar_tarea` aceptan el nombre del tipo. |
| `crear_tarea` | `crear_tarea` | Sin `desarrollador`, la tarea es para quien llama (no se pasa `COD_DESARROLLADOR`). Devuelve el número de la tarea creada. |
| `editar_tarea` | `modificar_tarea` | Cambio parcial: solo los campos indicados. |
| `mover_tarea_tablero` | `modificar_tarea` | `columnaTablero` ("por iniciar", "en curso", "reabierta", "en revisión", "terminada", "archivada") o `estado`, y `posicion`. |
| `listar_tareas_desarrollador`, `listar_tareas_responsable` | `buscar_tareas` | `desarrollador` o `responsable`. Sin rango de fechas obligatorio. Para una tarea puntual, `obtener_tarea`. |
| `agregar_comentario_tarea` | `registrar_avance_tarea` | En la misma llamada puede cambiar el estado y dejar un mensaje al cliente. No duplica un comentario repetido. |
| `listar_comentarios_tarea` | `obtener_tarea` | Trae la tarea con la descripción y los comentarios. |
| `agenda_usuario` | `listar_agenda` | Por defecto, la agenda de quien llama; `persona` para la de otro. |
| `agendas_disponibles` | `listar_agenda` con `disponibilidad` | Varias personas a la vez. |
| `agendar_ticket` | `guardar_evento` | También agenda tareas, cambia y da de baja eventos, e informa los asistentes con superposición. |

**Identidad.** En la v2 ninguna tool recibe quién llama: sale de la sesión (en stdio, `MCP_COD_USUARIO`; en http, el token). `"yo"` se resuelve con esa sesión, y el creador de cualquier escritura es siempre la sesión. Para filtrar o asignar a otra persona se pasa su código o su nombre de forma explícita. La regla de `_shared/tickets-y-tareas.md` de pasar `JKMATE_COD_DESARROLLADOR` explícito sigue sirviendo para asignar o filtrar, pero ya no hace falta para "mis tareas".

## Lo que todavía no está

- Etapa 2: colas, `proximaAccionDe`, y cambiar estado, próxima acción o asignación de un ticket.
- Etapa 3: `corregir_horas`, métricas y facturación.
