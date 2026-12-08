# Design

## Context

El motivo y el alcance están en `proposal.md`. El mapa, las capas y los permisos vienen de `openspec/changes/archive/2026-12-05-mapa-tools-tickets/design.md` (D1 a D10), que este design no repite: lo concreta para las 14 tools de la etapa 1.

Estado verificado en `crear` (firebird-desarrollo, `CREAR_JK3_20261204.FDB`) el 2026-12-05, solo con lecturas:

- **No hay `_AG` de tickets ni ningún `PROC_MCP_*` o `PRV_MCP_*`.** Los 11 `_AG` existen solo en `db/procedimientos/`. Las 4 tools v2 actuales no funcionan contra esta base.
- **Barrera provisoria MCP en los SP de negocio.** `PROC_VALIDA_ACCESO_MCP(tipo, …)` y las `FN_MCP_ACCESO_*` lanzan `EXC_MCP_SIN_ACCESO`. El perfil sale de `FN_MCP_PERFIL()`: 0 interno (`PROPIO=1`), 1 desarrollador de cliente (`PROPIO=0` y `DE_CREAR=1`) y 2 el resto. Existe `FN_MCP_DESARROLLADOR_SESION()`. En cambio, los usuarios y desarrolladores que actúan llegan **por parámetro** a los SP de negocio, sin cruzarse con la sesión.
- **SP de negocio que se usan:**

| SP | Qué hace (lo que importa para la etapa) |
|---|---|
| `SET_ASIGNACION_JK3` | Calcula `V_COD_NUEVO` y no lo devuelve. Inserta `POR INICIAR` y ordena el kanban. |
| `UDP_ASIGNACION_JK3` | Pisa los 13 campos y no toca estado ni kanban. Valida `'TAREA'`: solo tareas propias para los externos. |
| `SET_ORDEN_KANBAN_ASIGNACION(tarea, estado, posicion, desarrollador)` | Cambia el estado con `CAMBIAR_ESTADO_ASIGNACION`, que puede forzar `FINALIZADA`. Devuelve `ESTADO_ASIGNACION_EFECTIVO`. El desarrollador tiene que ser el dueño de la tarea. |
| `PROC_INSERT_MENSAJES_ASIGNACION` | Hace un INSERT directo en `MENSAJES_ASIGNACION`. No devuelve el código. Valida `'TAREA_COMPANERO'`. |
| `PROC_INS_MEN_TICKET_PORTAL` | Mensaje de ticket. Con `P_ES_INTERNO=1` usa la categoría `CATMENPRIV` (nota interna) y si no, `CATMENTICK`. Devuelve `OK`, `ERROR_MSG` y `COD_MENSAJE_CLIENTE`. Tope de 3000 caracteres. Con perfil 2 fuerza solo mensaje. |
| `PROC_INSERT_MENSAJE_RECLAMO_JK3` | Alta de ticket cuando la categoría `GENERA_RECLAMOS`. Devuelve `COD_RECLAMO_RES`. Con perfil 2 fuerza `COD_RESULTADO_RECLAMO = 12`, marcado "A CONFIRMAR" en el propio código. |
| `PROC_GRABAR_EVENTO` | Solo da de alta. Con ticket y `P_INTERNO=0`, pasa el ticket a `TICKAGEND` y registra hitos. Bloquea al perfil 2. |
| `PROC_MODIFICAR_EVENTO` | Pisa el evento, borra los asistentes y las copias, y no tiene validación MCP. |
| `PROC_INS_EVENTO_ASISTENTES(principal, "codAgenda,codUsuario;…")` | No tiene validación MCP. Las copias no llevan `COD_ASIGNACION_JK3`. |
| `PROC_GET_HITOS_TICKET_PORTAL` | Historial. Es la fuente actual de `obtener_contexto_ticket`. |
| `GET_ASIGNACION` | Escribe en tablas temporales de filtro y exige `ADMIN_DESARROLLADORES`. **No se usa** (ver D5). |

- **Tablas.** `ASIGNACION_JK3` guarda el ticket como `NRO_TICKET VARCHAR(20)` y **no tiene columna de tablero: la columna es `ESTADO_ASIGNACION`**. Las horas están en `HORARIOS_DESARROLLADORES` (`HORARIO_FIN` nulo = en curso). La visibilidad de un mensaje sale de `CAT_MENSAJE.ES_PRIVADO`. Los eventos están en `EVENTOS` (con `COD_EVENTO_PRINCIPAL` para las copias) y `EVENTOS_USUARIOS`.

## Goals / Non-Goals

**Goals:**
- Que las 14 tools de la etapa queden sobre `PROC_MCP_*` / `PRV_MCP_*`, con los schemas y ejemplos de este documento.
- Dejar un mecanismo común para todas las escrituras (transacción, previsualizar, nombres y errores) que las etapas 2 y 3 reusan.

**Non-Goals:**
- `cola` y `proximaAccionDe` en `buscar_tickets` y `resumir_tickets`, y próxima acción, asignación y cierre en `actualizar_ticket`: van en la etapa 2.
- `corregir_horas`, el umbral definitivo de horas dudosas, métricas y facturación: van en la etapa 3.
- Filtrar `tools/list` por perfil: sigue la decisión D9 de `mapa-tools-tickets`.

## Decisions

### D1. La capa `PROC_MCP_*` fuerza la identidad desde la sesión

Cada `PROC_MCP_*` lee la sesión de `PRV_MCP_SESION` y les pasa a los SP de negocio el usuario y el desarrollador de la sesión. Nunca toma los que vengan de la tool. Así se cierra el hueco de los SP de negocio, que hoy confían en el parámetro.

`PRV_MCP_SESION` devuelve una fila con estas columnas:
- `PERFIL`, de `FN_MCP_PERFIL`;
- `COD_USUARIO`;
- `COD_DESARROLLADOR`, de `FN_MCP_DESARROLLADOR_SESION`;
- `CAP_VER_TICKETS`, `CAP_GESTIONAR_TAREAS`, `CAP_MENSAJE_CLIENTE`, `CAP_GESTIONAR_TICKET`, `CAP_FACTURAR` y `ALCANCE_METRICAS` (0 propias, 1 equipos que lidera, 2 todos).

Las capacidades siguen la tabla de D5 de `mapa-tools-tickets`. `gestionarTareas` exige `DE_CREAR` **y** un desarrollador (spec `acceso-sesion`).

Los usuarios dados de baja: **A CONFIRMAR** si `USUARIOS` tiene una columna de activo. Si la tiene, `PRV_MCP_SESION` no devuelve fila y la tool responde `NO_AUTORIZADO`.

El alcance por cliente no se reimplementa: se usan `FN_MCP_ACCESO_CLIENTE`, `_TICKET`, `_NRO_TICKET`, `_TAREA` y `_DESARROLLADOR`.

*Alternativa descartada:* que la tool TS pase `COD_USUARIO`. Eso contradice D4 de `mapa-tools-tickets` y el principio 9 del proyecto.

### D2. Errores con código estable

Cada `PROC_MCP_*` devuelve `RESULTADO`, `MENSAJE_ERROR` y `COD_ERROR` (`NO_ENCONTRADO`, `SIN_ACCESO`, `SOLO_LECTURA`, `INVALIDO`, `AMBIGUO`), más `ENTIDAD` cuando el código es `NO_ENCONTRADO`.

La tool los traduce así:
- `INVALIDO` pasa a `PARAMETRO_INVALIDO`; el resto queda igual.
- La excepción `EXC_MCP_SIN_ACCESO` que lanza un SP de negocio pasa a `SIN_ACCESO`. Se reconoce por el **nombre** de la excepción, no por el texto.
- `OK=0` / `ERROR_MSG` de `PROC_INS_MEN_TICKET_PORTAL` lo convierte el propio `PROC_MCP_*` a `INVALIDO` con el mensaje.

`aplicarContrato` (`src/catalogos/tickets/comunes/sp-tickets.ts`) se reemplaza. Hoy busca el prefijo `NO_AUTORIZADO:` en el texto, y eso deja de existir.

### D3. Escrituras: una transacción, `previsualizar` como ensayo con rollback

```
 tool de escritura
   1. resolver nombres (D4)          -> AMBIGUO / NO_ENCONTRADO sin abrir escritura
   2. abrir transacción de escritura
   3. SELECT * FROM PROC_MCP_xxx(...)  (un solo SP orquesta todos los pasos)
   4. RESULTADO=0 o excepción        -> rollback + error uniforme
      previsualizar=true             -> rollback + { previsualizacion: true, ... }
      si no                          -> commit   + { previsualizacion: false, ... }
```

- **Atomicidad.** Los SP de negocio responden `RESULTADO=0` sin lanzar una excepción. Si el `PROC_MCP_*` sale con error después de haber grabado un paso, ese paso no se deshace solo. Por eso el rollback lo hace el servidor sobre toda la transacción (spec `contrato-tools`, "Escritura atómica").
- **Previsualizar = ensayo.** Se ejecuta la escritura real y se descarta. Así los errores son exactamente los de la escritura real, incluidos los que solo validan los SP de negocio (el tope de 3000 caracteres, "solo un operador cambia el estado"), y la respuesta trae el estado efectivo, por ejemplo una tarea forzada a `FINALIZADA`. `src/db/firebird.ts` suma un modo de transacción "ensayo" que siempre hace rollback.
- *Alternativa descartada:* un `P_PREVISUALIZAR` en cada `PROC_MCP_*` que valide y salga antes de llamar al SP de negocio. Habría que duplicar las validaciones de JK3, y se desfasarían.
- **Costo aceptado:** el ensayo de `crear_tarea` y `crear_ticket` consume un valor del generador y deja un hueco en la numeración (ver Risks).
- `POST_EVENT` y los avisos que se disparan al commit no salen en un ensayo. Ningún SP de negocio de la etapa hace algo externo antes del commit (verificado en la tarea 4.1, ver Risks).

### D4. Nombres resueltos en TS con `PROC_MCP_RESOLVER_NOMBRE`

`PROC_MCP_RESOLVER_NOMBRE(P_TIPO, P_TEXTO, P_LIMITE)` devuelve `ID`, `NOMBRE`, `PUNTAJE` y `TOTAL`, filtrados por alcance.

Puntaje:
- 1 si el nombre normalizado coincide completo (mayúsculas y acentos con `UPPER` y `COLLATE` sin acentos, **A CONFIRMAR** la collation disponible en ISO8859_1);
- 0,8 si empieza con el texto;
- 0,5 si lo contiene.

Fuente por tipo:

| Tipo | Fuente | Alcance |
|---|---|---|
| `persona` | `USUARIOS` (id = `COD_USUARIO`) | perfil 1: integrantes de sus equipos y usuarios de sus clientes; perfil 2: usuarios de su empresa |
| `desarrollador` | `DESARROLLADORES` + nombre según `listado-tareas` (id = `COD_DESARROLLADOR`) | `FN_MCP_ACCESO_DESARROLLADOR` |
| `cliente` | `CLIENTES` (**A CONFIRMAR** la columna de nombre) | `FN_MCP_ACCESO_CLIENTE` |
| `proximaAccion` | `RESULTADOS_RECLAMOS` con `ACTIVO = 1` | sin restricción |
| `tipoTarea` | `TIPOS_ASIGNACION_JK3` (**A CONFIRMAR** el nombre) | sin restricción |
| `columnaTablero` | estados de tarea con alias (ver D6) | sin restricción |

El helper TS `resolver(tipo, valor)` acepta un entero (se valida que exista y esté en el alcance), `"yo"` o un texto:
- con un candidato, o exactamente uno con puntaje 1, sigue;
- con varios, responde `AMBIGUO` con `detalle.candidatos`;
- con ninguno, responde `NO_ENCONTRADO`.

Corre **antes** de abrir la transacción de escritura.

### D5. Tareas leídas de `ASIGNACION_JK3`, no con `GET_ASIGNACION`

`GET_ASIGNACION` escribe en `TABLA_TEMPORAL_FILTRO`, filtra por `ADMIN_DESARROLLADORES` y pide un rango de fechas. Las dos primeras contradicen la spec `listado-tareas` ("Listado sin depender de quién administra a quién").

`PRV_MCP_TAREAS_BASE(P_COD_ASIGNACION, P_COD_RECLAMO)` lee `ASIGNACION_JK3` y replica el único cálculo que hace falta:
- `FECHA_FIN` = `MAX(HORARIO_FIN)` de `HORARIOS_DESARROLLADORES` con `PORCENTAJE_FIN = 100`, igual que `GET_ASIGNACION`;
- `VENCIDA`: abierta y con `FECHA_COMPROMISO` anterior a hoy;
- `DIAS_SIN_MOVIMIENTO`: días desde el último comentario, el último registro de horas o la creación;
- el nombre del desarrollador y del responsable según `listado-tareas`.

El alcance se controla con `FN_MCP_ACCESO_TAREA(…, 0)`.

`NRO_TICKET` es texto: se castea a entero y los valores no numéricos dan `ticketId: null` (**A CONFIRMAR** que no existan).

### D6. Tablero = estado

Como no hay columna propia, `columnaTablero` se resuelve contra una tabla fija de alias de estado: "por iniciar" → `POR INICIAR`, "en curso" → `INICIADA`, "reabierta" → `REABIERTO`, "en revisión" → `FINALIZA DESARROLLO`, "terminada" → `FINALIZADA` y "archivada" → `ARCHIVADO`. También se acepta el nombre literal de cada estado. Confirmado el 2026-12-06 (tarea 4.4); "archivada" se suma a `PROC_MCP_RESOLVER_NOMBRE` con el script `26`.

`modificar_tarea` llama a `SET_ORDEN_KANBAN_ASIGNACION` con el desarrollador dueño de la tarea y `posicion` (por defecto 0, arriba de la columna). Devuelve `ESTADO_ASIGNACION_EFECTIVO` como `estado`. Por eso la spec no agrega un campo `columnaTablero` a las tareas.

### D7. Modificación parcial sobre un SP que pisa todo

`PROC_MCP_UPD_TAREA` lee la fila actual y combina: `NULL` en un parámetro significa "no cambia". Llama a `UDP_ASIGNACION_JK3` solo si cambia algún campo de datos, y después a `SET_ORDEN_KANBAN_ASIGNACION` si cambia el estado o la columna. Si cambian el desarrollador y el estado, el kanban se ordena con el desarrollador nuevo.

En la etapa 1 no se pueden vaciar campos, por ejemplo quitar la fecha de compromiso: no hay un caso que lo pida.

### D8. Avance en una llamada

`PROC_MCP_INS_AVANCE_TAREA` orquesta estos pasos:
1. **Duplicado:** si ya existe en `MENSAJES_ASIGNACION` un comentario de esa tarea con el mismo texto (comparación de blob de texto), devuelve `YA_EXISTIA=1` y su código, y no inserta.
2. Si no existía, `PROC_INSERT_MENSAJES_ASIGNACION` con el usuario y el desarrollador de la sesión. La categoría de comentario es `NULL`, como la mayoría de los comentarios de JK3 (699 de 780 en los últimos 180 días de `crear`; decidido el 2026-12-06). El código se recupera después con el último `COD_MENSAJES_ASIGNACION` de la tarea y el usuario en la misma transacción.
3. El estado, con `SET_ORDEN_KANBAN_ASIGNACION`.
4. El mensaje al cliente, con `PROC_INS_MEN_TICKET_PORTAL(P_ES_INTERNO=0)` sobre el ticket de la tarea. Antes valida que la tarea tenga ticket y `CAP_MENSAJE_CLIENTE` (spec `escritura-tareas`).

El paso de "esperando confirmación del cliente" que pide `dev-cierre-del-trabajo` es un cambio de próxima acción: queda para la etapa 2 (ver Open Questions).

### D9. Mensajes de ticket y alta de ticket

**Mensajes.** `PROC_MCP_UPD_TICKET(P_COD_RECLAMO, P_MENSAJE_CLIENTE, P_NOTA_INTERNA)` llama a `PROC_INS_MEN_TICKET_PORTAL` una o dos veces (`P_ES_INTERNO` 0 y 1).
- La nota interna exige `CAP_MENSAJE_CLIENTE`, que el perfil 2 nunca tiene.
- El mensaje visible lo puede dejar `CAP_MENSAJE_CLIENTE` o un perfil 2 sobre un ticket de su empresa.
- Devuelve los ids y el estado del ticket leído de `PRV_MCP_TICKETS_BASE`.
- La etapa 2 le suma parámetros sin cambiarle el nombre.

**Alta.** `PROC_MCP_INS_TICKET(P_COD_CLIENTE, P_TITULO, P_PEDIDO, P_TIPO_SISTEMA)` delega en `PROC_INSERT_MENSAJE_RECLAMO_JK3` con los valores de la página de tickets (los últimos tickets de `crear`; confirmado el 2026-12-06):
- la categoría de la macro `CATMENTICK` (1003 "Formulario Ticket");
- el origen 1 "Tickets";
- el resultado inicial 12 "PARA REVISAR" para todos los perfiles;
- prioridad `SIN ASIGNAR` y, como contacto, el nombre del usuario de la sesión.

Para el perfil 2 sin `cliente`, el cliente sale de `CLIENTES_USUARIOS`. Si el usuario tiene varias empresas, el SP devuelve una fila `AMBIGUO` por empresa (`COD_CLIENTE`, `CLIENTE`) y la tool responde `AMBIGUO` con ellas en `detalle.candidatos`.

### D10. Agenda

**Alta.** `PROC_MCP_GRABAR_EVENTO` da de alta con `PROC_GRABAR_EVENTO`:
- `P_INTERNO = 0` para un ticket salvo `interno: true`;
- `P_INTERNO = 1` y `COD_ASIGNACION_JK3` para una tarea.

Después llama a `PROC_INS_EVENTO_ASISTENTES`, con `COD_AGENDA_EVENTO` de cada usuario.

**Cambio.** Combina con la fila actual, llama a `PROC_MODIFICAR_EVENTO` (que borra los asistentes) y vuelve a cargarlos.

**Baja.** No hay un SP de JK3 para dar de baja. El `PROC_MCP_*` borra `EVENTOS_USUARIOS`, las copias y el principal con el mismo patrón que `PROC_MODIFICAR_EVENTO`. Solo para eventos **sin hitos**: `MENSAJES_CLIENTES.COD_EVENTO` tiene una FK sin cascada hacia `EVENTOS`, así que un evento de ticket visible, que ya dejó "Ticket agendado…", no se puede borrar así. Para esos, `guardar_evento` responde `PARAMETRO_INVALIDO` y sugiere darlo de baja desde JK3 (decidido el 2026-12-06, tarea 4.8). En la práctica se pueden dar de baja los eventos de tarea y los internos de ticket.

**Dueño y asistentes.** El primer asistente es el dueño: su agenda (`USUARIOS.COD_AGENDA_EVENTO`) es la del evento principal y, en un ticket, es "el usuario" del hito "Ticket agendado". El resto se carga con `PROC_INS_EVENTO_ASISTENTES`. El creador (`COD_USUARIO_CREADOR`) es siempre la sesión.

**Límites de `PROC_MODIFICAR_EVENTO`.** Recibe `EVENTO VARCHAR(70)` y `DESCRIPCION VARCHAR(3000)`, más cortos que la tabla y que `PROC_GRABAR_EVENTO` (200 y BLOB): un cambio con un título más largo responde `PARAMETRO_INVALIDO`. Por eso el título por defecto del alta ("Ticket N: título" o "Tarea N: nombre") se corta a 70. En `crear` hay 87 eventos de tickets o tareas con títulos de más de 70 que hoy no se pueden modificar desde JK3 con ese SP: se avisa como posible bug.

**Validación.** Como `PROC_MODIFICAR_EVENTO` y `PROC_INS_EVENTO_ASISTENTES` no validan nada, el `PROC_MCP_*` valida:
- la capacidad (`gestionarTicket` para ticket, `gestionarTareas` para tarea);
- el alcance del ticket o de la tarea;
- que cada asistente esté en el alcance.

**Copias de los asistentes.** Las copias no llevan `COD_ASIGNACION_JK3`, así que `PROC_MCP_LIST_AGENDA` toma la tarea y el ticket del evento principal (`COALESCE` por `COD_EVENTO_PRINCIPAL`). No se corrigen datos de JK3: se le avisa al responsable como posible bug.

**Ocupados.** Los asistentes con superposición salen de `EVENTOS` + `EVENTOS_USUARIOS` en el rango. Es la misma consulta que la disponibilidad de `listar_agenda`.

### D11. Horas dudosas en una sola definición

`PRV_MCP_HORAS_BASE(P_DESDE, P_HASTA, P_UMBRAL_MIN)` devuelve cada registro de `HORARIOS_DESARROLLADORES` con `ES_DUDOSA`, `MOTIVO_DUDA` (spec `horas-registradas`), el cliente (de la tarea o su ticket) y `DURACION_MIN`.

El umbral entra por parámetro (D4 de `mapa-tools-tickets`). Su valor por defecto es `MCP_HORAS_DUDOSAS_MAX_HORAS=10` en la configuración, **A CONFIRMAR** por la facturista en la etapa 3.

Los registros editados a mano (`ES_EDITADO_MANUAL`) se listan como vienen. Su tratamiento se decide con `corregir_horas` en la etapa 3.

### D12. `resumir_tickets` se reescribe ya

Se reescribe sobre `PROC_MCP_RES_TICKETS` (`PRV_MCP_TICKETS_BASE` + `P_DIMENSION`) con las dimensiones actuales, para poder borrar los 11 `_AG`. La salida es la de hoy (spec `listado-tickets`). `cola` y `proximaAccionDe` se rechazan con `PARAMETRO_INVALIDO` hasta la etapa 2.

### D13. Scripts de base

Todos van en `db-scripts/tickets-etapa-1-desarrollador-cliente/pendientes/` y se confirman en 4 grupos, más un ajuste posterior del `15`.

| Grupo | Scripts |
|---|---|
| G1 base | `01-PRV_MCP_SESION`, `02-PRV_MCP_TICKETS_BASE`, `03-PRV_MCP_TAREAS_BASE`, `04-PRV_MCP_HORAS_BASE`, `05-PROC_MCP_RESOLVER_NOMBRE` |
| G2 lecturas | `06-PROC_MCP_GET_TICKET`, `07-PROC_MCP_LIST_HIST_TICKET`, `08-PROC_MCP_LIST_PRESUP_TICKET`, `09-PROC_MCP_LIST_ADJ_TICKET`, `10-PROC_MCP_LIST_TICKETS`, `11-PROC_MCP_RES_TICKETS`, `12-PROC_MCP_GET_TAREA`, `13-PROC_MCP_LIST_COMENT_TAREA`, `14-PROC_MCP_LIST_TAREAS`, `15-PROC_MCP_LIST_AGENDA`, `16-PROC_MCP_LIST_HORAS` |
| G3 escrituras | `17-SET_ASIGNACION_JK3-cod-nuevo` (respaldo `rollback/17-SET_ASIGNACION_JK3-cod-nuevo-rollback.sql`), `18-PROC_MCP_INS_TAREA`, `19-PROC_MCP_UPD_TAREA`, `20-PROC_MCP_INS_AVANCE_TAREA`, `21-PROC_MCP_UPD_TICKET`, `22-PROC_MCP_INS_TICKET`, `23-PROC_MCP_GRABAR_EVENTO`, `26-PROC_MCP_RESOLVER_NOMBRE-archivada` (respaldo `rollback/26-PROC_MCP_RESOLVER_NOMBRE-archivada-rollback.sql`; surgió en la tarea 4.4) |
| G4 limpieza | `24-drop-ag-tickets`: un `DROP` condicional (`EXECUTE BLOCK` sobre `RDB$PROCEDURES`) de los 11 `_AG`, en orden inverso. Respaldo: los archivos de `db/procedimientos/` en git |
| Ajuste de G2 | `25-PROC_MCP_LIST_AGENDA-perfil-cliente` (respaldo `rollback/…-25-PROC_MCP_LIST_AGENDA-perfil-cliente-rollback.sql`): en modo `EVENTOS`, el perfil 2 ignora `P_COD_USUARIO`. Surgió en la tarea 3.12: `listar_agenda` pasa "yo" por defecto y, sin este ajuste, un usuario de cliente no veía las agendas de su empresa (aprobado el 2026-12-06) |

- **`SET_ASIGNACION_JK3`** suma `COD_ASIGNACION_JK3_NUEVO` como **última** columna de salida (aprobado el 2026-12-05).
- **Lecturas de `obtener_contexto_ticket`.** `PROC_MCP_LIST_HIST_TICKET` envuelve `PROC_GET_HITOS_TICKET_PORTAL` y fuerza `P_SOLO_VISIBLE_CLIENTE` según el perfil. Los adjuntos envuelven `PROC_GET_ARCHIVO_ADJ_SAC_X_RECL`, como el `_AG`. Las tareas y las agendas del contexto reusan `14` y `15` con filtro de ticket.
- **Permisos.** Hoy el MCP se conecta como SYSDBA. Si cambia, los `GRANT` siguen `db/README.md`.

### D14. Tools: SP, entrada, salida y ejemplo

Convenciones de esta sección:
- Los campos de respuesta que ya existen no se renombran ni se quitan; solo se agregan. El subestado del ticket (`RESULTADO_RECLAMO`) se llama siempre `resultado`, también en `buscar_tickets` y en las escrituras.
- `persona` es `{ id, nombre }`.
- `fechaHora` es ISO 8601 con offset y `fecha` es `AAAA-MM-DD`.
- `pag` = `limite`, `desplazamiento` en la entrada y `total`, `limite`, `desplazamiento`, `hayMas` en la salida.
- Toda escritura suma `previsualizar?: boolean` y responde `previsualizacion: boolean`.
- Las formas que ya fija una spec se citan en lugar de repetirse.

**Lectura**

| Tool | SP | Entrada | Salida |
|---|---|---|---|
| `obtener_contexto_ticket` | `06`, `07`, `08`, `09`, `14`, `15` | `ticketId: int`, `limiteHistorial?: 1..200 = 50`, `incluirContenidoAdjuntos?: bool` | spec `contexto-ticket`, sin cambios de forma |
| `buscar_tickets` | `10-PROC_MCP_LIST_TICKETS` | spec `listado-tickets` (filtros) sin `proximaAccionDe`; `asignadoA`/`agendadoA: int \| nombre \| "yo"`; `cliente?: nombre`, `clienteId?: int`; `orden`; `pag` | `{ tickets: [...], pag }` |
| `resumir_tickets` | `11-PROC_MCP_RES_TICKETS` | filtros de `buscar_tickets`; `agruparPor?: ("estado"\|"prioridad"\|"sistema"\|"cliente"\|"asignado")[]` | `{ total, porEstado?, porPrioridad?, ... }` como hoy |
| `obtener_tarea` | `12-PROC_MCP_GET_TAREA`, `13-PROC_MCP_LIST_COMENT_TAREA` | `tareaId: int`, `limiteComentarios?: 1..200 = 50` | tarea + `descripcion`, `comentarios[{ id, fecha, autor: persona, texto }]`, `totalComentarios` |
| `buscar_tareas` | `14-PROC_MCP_LIST_TAREAS` | spec `listado-tareas` (filtros); `incluirDescripcion?`; `pag` | `{ tareas: [...], pag }` |
| `resolver_nombre` | `05-PROC_MCP_RESOLVER_NOMBRE` | `tipo: enum`, `texto: string(min 2)`, `limite?: 1..50 = 10` | `{ candidatos: [{ id, nombre, puntaje }], total }` |
| `listar_agenda` | `15-PROC_MCP_LIST_AGENDA` | `desde: fecha`, `hasta?: fecha = desde`, `persona?: int \| nombre \| "yo"`, `cliente?`, `ticketId?`, `tareaId?`, `disponibilidad?: { desde: fechaHora, hasta: fechaHora, personas: (int \| nombre)[] }`, `pag` | `{ eventos: [{ id, inicio, fin, todoElDia, titulo, asistentes: persona[], ticketId, tareaId, cliente, visibleCliente }], disponibilidad?: [{ persona, libre, ocupadoPor: [{ eventoId, inicio, fin }] }], pag }` |
| `listar_horas` | `16-PROC_MCP_LIST_HORAS` | `desde?`, `hasta?: fecha`, `desarrollador?: int \| nombre \| "yo" = "yo"`, `cliente?`, `tareaId?`, `soloDudosas?`, `soloAbiertos?`, `pag` | `{ registros: [{ id, desarrollador, tarea: { id, nombre }, ticketId, cliente, inicio, fin, duracionMin, esDudoso, motivoDuda }], horasConfiables, horasDudosas, pag }` |

`listar_agenda` sin `persona` usa `"yo"`. Para el perfil 2 se ignora `persona` y se listan los eventos visibles de su empresa.

**Escritura**

| Tool | SP | Entrada | Salida |
|---|---|---|---|
| `crear_tarea` | `18-PROC_MCP_INS_TAREA` (→ `SET_ASIGNACION_JK3`) | `nombre: string(1..200)`, `descripcion: string`, `desarrollador?: int \| nombre \| "yo"`, `ticketId?: int`, `tipo?: nombre`, `horasEstimadas?: int ≥ 0`, `fechaCompromiso?: fecha`, `prioridad?: int` | `{ previsualizacion, tarea }` con la forma de `buscar_tareas` |
| `modificar_tarea` | `19-PROC_MCP_UPD_TAREA` (→ `UDP_ASIGNACION_JK3`, `SET_ORDEN_KANBAN_ASIGNACION`) | `tareaId`, y al menos uno de `nombre`, `descripcion`, `desarrollador`, `tipo`, `horasEstimadas`, `fechaCompromiso`, `prioridad`, `estado: enum`, `columnaTablero: nombre`, `posicion?: int ≥ 0` | `{ previsualizacion, tarea, cambios: string[] }` |
| `registrar_avance_tarea` | `20-PROC_MCP_INS_AVANCE_TAREA` | `tareaId`, `comentario: string(1..)`, `estado?: enum`, `mensajeAlCliente?: string(1..3000)` | `{ previsualizacion, comentario: { id, yaExistia }, estado, mensajeAlCliente: { id, ticketId, texto } \| null }` |
| `actualizar_ticket` | `21-PROC_MCP_UPD_TICKET` (→ `PROC_INS_MEN_TICKET_PORTAL`) | `ticketId`, `mensajeAlCliente?: string(1..3000)`, `notaInterna?: string(1..3000)` (al menos uno) | `{ previsualizacion, ticket: { id, estado, resultado, asignadoA }, mensajeAlClienteId, notaInternaId, mensajeAlCliente, notaInterna }` (los dos últimos, el texto exacto o `null`: la previsualización tiene que mostrarlo, spec `contrato-tools`; agregado en la tarea 4.13) |
| `crear_ticket` | `22-PROC_MCP_INS_TICKET` (→ `PROC_INSERT_MENSAJE_RECLAMO_JK3`) | `titulo: string(1..100)`, `pedido: string(1..3000)`, `cliente?: int \| nombre`, `sistema?: "JK3"\|"JK2"\|"DESKTOP"\|"CRM"` | `{ previsualizacion, ticket: { id, titulo, estado, resultado, cliente } }` |
| `guardar_evento` | `23-PROC_MCP_GRABAR_EVENTO` (→ `PROC_GRABAR_EVENTO`, `PROC_MODIFICAR_EVENTO`, `PROC_INS_EVENTO_ASISTENTES`) | `eventoId?`, `ticketId?` o `tareaId?`, `inicio?`, `fin?: fechaHora`, `todoElDia?`, `titulo?: string(..200)`, `asistentes?: (int \| nombre \| "yo")[]`, `interno?: bool`, `baja?: bool` | `{ previsualizacion, evento: { id, inicio, fin, todoElDia, titulo, asistentes, ticketId, tareaId, visibleCliente } \| null, estadoTicket: string \| null, superpuestos: [{ persona, eventoId, inicio, fin }] }` (`titulo`, como en `listar_agenda`, agregado en la tarea 4.14) |

Cuando `previsualizacion` es `true` en `crear_tarea` y `crear_ticket`, el `id` es `null`: el número del ensayo se descarta.

Annotations según `contrato-tools`:
- lecturas: `readOnlyHint`;
- `crear_tarea` y `crear_ticket`: `destructiveHint: false` (crean, no cambian lo existente);
- `modificar_tarea`, `registrar_avance_tarea`, `actualizar_ticket` y `guardar_evento`: `destructiveHint: true`;
- ninguna escritura es idempotente.

**Ejemplos** (recortados)

```json
// buscar_tickets { "texto": "cupones" }  (usuario de cliente)
{ "tickets": [{ "id": 75496, "titulo": "Reimpresión de cupones", "estado": "ESPERANDO SU RESPUESTA",
    "resultado": "ESPERANDO INFORMACIÓN DEL CLIENTE", "prioridad": "MEDIA", "sistema": "JK3",
    "cliente": { "id": 501777, "nombre": "FUTURO" }, "asignadoA": { "id": 15169, "nombre": "Andres Pelaez" },
    "creadoEn": "2026-11-20T10:02:11-03:00", "actualizadoEn": "2026-12-03T16:40:00-03:00",
    "diasSinMovimiento": 2, "proximaAgenda": null, "presupuesto": null }],
  "total": 1, "limite": 20, "desplazamiento": 0, "hayMas": false }

// obtener_tarea { "tareaId": 6459 }
{ "id": 6459, "nombre": "Revisar error de asiento", "estado": "INICIADA", "prioridad": 2,
  "tipo": { "id": 3, "nombre": "DESARROLLO" }, "ticketId": 74836,
  "desarrollador": { "id": 100936, "nombre": "Andres Pelaez" }, "responsable": null,
  "horasEstimadas": 4, "fechaCompromiso": "2026-12-10", "fechaFin": null, "vencida": false,
  "diasSinMovimiento": 1, "creadaEn": "2026-12-01T09:00:00-03:00",
  "descripcion": "…", "comentarios": [{ "id": 88121, "fecha": "2026-12-04T11:00:00-03:00",
    "autor": { "id": 15169, "nombre": "Andres Pelaez" }, "texto": "Inicio del change agregar-x" }],
  "totalComentarios": 1 }

// resolver_nombre { "tipo": "desarrollador", "texto": "gustavo" }
{ "candidatos": [{ "id": 1117419, "nombre": "Gustavo Oviedo", "puntaje": 0.8 },
                 { "id": 1117502, "nombre": "Gustavo Ríos", "puntaje": 0.8 }], "total": 2 }

// listar_horas { "soloDudosas": true }
{ "registros": [{ "id": 19980, "desarrollador": { "id": 100936, "nombre": "Andres Pelaez" },
    "tarea": { "id": 6459, "nombre": "Revisar error de asiento" }, "ticketId": 74836,
    "cliente": { "id": 502312, "nombre": "Suscripciones del Cielo SA" },
    "inicio": "2026-12-04T09:00:00-03:00", "fin": null, "duracionMin": null,
    "esDudoso": true, "motivoDuda": "SIN_DETENER" }],
  "horasConfiables": 0, "horasDudosas": 0, "total": 1, "limite": 20, "desplazamiento": 0, "hayMas": false }

// crear_tarea { "nombre": "Revisar error", "descripcion": "…", "desarrollador": "Gustavo Oviedo", "ticketId": 74836 }
{ "previsualizacion": false, "tarea": { "id": 6990, "nombre": "Revisar error", "estado": "POR INICIAR",
    "ticketId": 74836, "desarrollador": { "id": 1117419, "nombre": "Gustavo Oviedo" }, "…": "…" } }

// registrar_avance_tarea { "tareaId": 6979, "comentario": "Cierre: …", "estado": "FINALIZADA",
//                          "mensajeAlCliente": "Ya está resuelto", "previsualizar": true }
{ "previsualizacion": true, "comentario": { "id": null, "yaExistia": false }, "estado": "FINALIZADA",
  "mensajeAlCliente": { "id": null, "ticketId": 75480, "texto": "Ya está resuelto" } }

// actualizar_ticket { "ticketId": 75496, "mensajeAlCliente": "Ya probé y sigue fallando" }  (usuario de cliente)
{ "previsualizacion": false, "ticket": { "id": 75496, "estado": "ESPERANDO SU RESPUESTA", "resultado": "INICIADO",
    "asignadoA": { "id": 15169, "nombre": "Andres Pelaez" } }, "mensajeAlClienteId": 17411, "notaInternaId": null }

// crear_ticket { "titulo": "Error al facturar la propuesta 7718", "pedido": "…" }  (usuario de cliente)
{ "previsualizacion": false, "ticket": { "id": 75530, "titulo": "Error al facturar la propuesta 7718",
    "estado": "NUEVO", "resultado": "PARA REVISAR", "cliente": { "id": 502312, "nombre": "Suscripciones del Cielo SA" } } }

// guardar_evento { "tareaId": 6459, "inicio": "2026-12-10T09:00:00-03:00", "fin": "2026-12-10T11:00:00-03:00",
//                  "asistentes": ["yo", "Gustavo Oviedo"] }
{ "previsualizacion": false, "evento": { "id": 4410, "inicio": "2026-12-10T09:00:00-03:00",
    "fin": "2026-12-10T11:00:00-03:00", "todoElDia": false, "asistentes": [{ "id": 15169, "nombre": "Andres Pelaez" },
    { "id": 20044, "nombre": "Gustavo Oviedo" }], "ticketId": null, "tareaId": 6459, "visibleCliente": false },
  "estadoTicket": null, "superpuestos": [{ "persona": { "id": 20044, "nombre": "Gustavo Oviedo" },
    "eventoId": 4398, "inicio": "2026-12-10T10:00:00-03:00", "fin": "2026-12-10T12:00:00-03:00" }] }
```

Los ids y los nombres de los ejemplos son ilustrativos. Los fixtures de los tests (`test/datos/`) se arman con datos reales de `crear`.

### D15. Código TypeScript

Va en `src/catalogos/tickets/`:
- **Handlers que se renombran:** `listar-tickets.ts` pasa a `buscar-tickets.ts` y `listar-tareas.ts` a `buscar-tareas.ts`.
- **Handlers que se reescriben:** `obtener-contexto-ticket.ts` y `resumir-tickets.ts`.
- **Handlers nuevos:** `obtener-tarea`, `resolver-nombre`, `listar-agenda`, `listar-horas`, `crear-tarea`, `modificar-tarea`, `registrar-avance-tarea`, `actualizar-ticket`, `crear-ticket` y `guardar-evento`.
- **En `comunes/`:**
  - `sp-tickets.ts`: wrappers de los `PROC_MCP_*` y el contrato de D2;
  - `resolver.ts`: D4;
  - `escritura.ts`: la transacción y el ensayo de D3, y el `previsualizacion` de la respuesta.

Los write handlers de `src/catalogos/prospeccion/` sirven de patrón (`ANOTACIONES_ESCRITURA`, transacción).

`funciones/tickets-functions.json` declara las 14 tools: saca `soloVisibleCliente` y los nombres viejos. `completarSesion` sigue resolviendo el desarrollador en stdio.

## Risks / Trade-offs

- **[El ensayo consume números]** → **Confirmado** (tarea 4.1, `crear`, 2026-12-06): `COD_ASIGNACION_JK3` sale de `GEN_ASIGNACION_JK3` (trigger `CRE_ASIGNACION_JK3`) y `COD_RECLAMO` de `GEN_RECLAMOS` (dentro de `PROC_INSERT_MENSAJE_RECLAMO_JK3`). Un ensayo también consume `GEN_MENSAJES_CLIENTES`, `GEN_MENSAJES_ASIGNACION`, `GEN_EVENTOS`, `GEN_EVENTOS_NOTIFICACIONES`, `GEN_AGENTE_COLA` y `GEN_NOTIF_MENSAJE_TICKET`; los generadores no son transaccionales, así que quedan huecos. `CONTROLAR_GENERADOR` corta con `EXC_GENERADOR_FUERA_RANGO` al pasar el rango de la sucursal: el consumo de un ensayo es despreciable frente a ese rango. Mitigación: la descripción de la tool pide previsualizar una sola vez. Si el hueco molesta a la administradora, `crear_tarea` y `crear_ticket` pasan a validar con un `P_PREVISUALIZAR` propio sin llamar al SP de negocio.
- **[Algo externo antes del commit]** → **Descartado** (tarea 4.1, `crear`, 2026-12-06). Se revisaron los SP de D14, los que llaman (`CAMBIAR_ESTADO_ASIGNACION`, `GET_ACTUAL_HORARIOS_DES`, `PROC_INS_NOTIF_MSJ_TICKET`, `PROC_CREAR_NOTIF_EVENTOS`, `PROC_GET_CONFIG_GENERAL_X_MACRO`, `SPLIT_STRING_DELIMITADOR`, `PROC_VALIDA_ACCESO_MCP`, `CONTROLAR_GENERADOR`) y los triggers de las tablas que escriben:
  - no hay tablas externas en la base, ni `POST_EVENT`, transacciones autónomas o conexiones externas en ese código;
  - las UDF declaradas (`ib_udf`, `fbudf`, `JkMt_Udf`, `audfl`) son funciones puras y ninguna está en la cadena de dependencias;
  - los avisos son filas en tablas que otro proceso lee después del commit, y el rollback del ensayo las descarta: `NOTIF_MENSAJE_TICKET` (`PROC_INS_NOTIF_MSJ_TICKET`, solo al reasignar, que la etapa 1 no hace), `EVENTOS_NOTIFICACIONES` y `PARAMS_EVENTOS_NOTIF` (trigger `TR_EVENTOS_NOTIF_RECLAMO_AIU`, eventos de ticket con `INTERNO = 0`, también en cada copia de asistente) y `AGENTE_TICKETS_COLA` (trigger `TR_RECLAMOS_A_COLA`, alta de ticket).
- **[`CAMBIAR_ESTADO_ASIGNACION` ya no fuerza `FINALIZADA`]** → encontrado en la tarea 4.1: calcula el avance (`V_AVANCE`) y no lo usa; graba el estado pedido. El comentario de `SET_ORDEN_KANBAN_ASIGNACION` que dice que puede forzarlo está desactualizado. `modificar_tarea` y `registrar_avance_tarea` igual devuelven `ESTADO_ASIGNACION_EFECTIVO`, así que si JK3 vuelve a forzarlo la tool lo informa sin cambios. El escenario "Estado forzado por el avance" de `escritura-tareas` hoy no se puede reproducir en `crear`.
- **[`SET_ORDEN_KANBAN_ASIGNACION` exige al dueño]** → un interno que mueve la tarea de otro pasa el desarrollador dueño. Para externos, `'TAREA'` sigue limitando a las propias, igual que en JK3.
- **[Baja de eventos sin SP de JK3]** → el MCP podría borrar distinto que la página. Mitigación (tarea 4.8): la baja se limita a eventos sin hitos en el ticket (D10), que solo tienen asistentes y copias; los que dejaron hitos se dan de baja desde JK3.
- **[Copias de eventos sin tarea]** → se resuelve al leer (D10). Se avisa como posible bug de JK3.
- **[Valores del alta de ticket]** (categoría, origen, resultado inicial) → resueltos en la tarea 4.6 con los valores de la página (D9).
- **[Ruptura de los skills de Jk3OpenSpec]** → los nombres y los campos nuevos (`buscar_*`, `NO_ENCONTRADO`). Mitigación: la nota de migración de la tarea 7.3.
- **[Umbral de horas provisorio]** → `listar_horas` puede marcar dudosas distintas de las que la facturista espera. El valor es configurable y se ajusta en la etapa 3 sin cambiar el SP.

## Migration Plan

1. G1 y G2 se aplican en `crear` (con el ok de cada grupo) y se copian a `db/procedimientos/`, con el `README.md` de esa carpeta actualizado.
2. Las lecturas se reescriben y se publican. En ese momento las 4 tools viejas dejan de existir.
3. G3, con su respaldo de `SET_ASIGNACION_JK3`, y después las escrituras.
4. G4 borra los `_AG` de la base, si están, y sus archivos del repo.
5. Al archivar se listan los `aplicados/` en orden para `crear-prod`.

**Rollback:** los `PROC_MCP_*` son nuevos y se pueden borrar sin efecto en JK3. `SET_ASIGNACION_JK3` vuelve con `rollback/17-…`. Los `_AG` se reinstalan desde git.

## Open Questions

- **"Esperando confirmación del cliente" en `dev-cierre-del-trabajo`.** Es un cambio de próxima acción. En la etapa 1 el caso se considera cumplido con el comentario, el estado y el mensaje. La etapa 2 decide si `registrar_avance_tarea` suma `proximaAccion`.
