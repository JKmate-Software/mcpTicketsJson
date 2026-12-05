# Design

## Context

El motivo está en `proposal.md` y los casos, en `docs/casos-de-uso/tickets-prompts.json` y la spec `casos-de-uso-agente`.

Las decisiones de este design se tomaron en la sesión de explore del 02/12 y el 03/12, y se completaron el 04/12. Cada una lleva su fecha. Las decisiones que valen para el MCP en general se resumen en `workspace/decisiones-mcp-tickets.md`, un documento vivo; este design es la fuente de las que tocan al mapa de tools.

Estado verificado en `crear` (firebird-desarrollo) entre el 2026-12-02 y el 2026-12-04:

- **SP del experimento.** Están los 11 `_AG` de tickets y no hay ningún `PROC_MCP_*`.
- **Acceso.** El script provisorio de acceso está aplicado. Los SP de negocio de JK3 ya controlan el acceso con `FN_MCP_*` y `PROC_VALIDA_ACCESO_MCP`, así que al delegar en ellos el control viene incluido. El modelo de equipos lo cambia `equipos-desarrolladores`.
- **Estados.** Al 2026-12-04 `RESULTADOS_RECLAMOS` tenía los 12 valores viejos. **Actualizado el 2026-12-05:** la parte de base de `flc-estados-accionables-tickets` ya está en `crear` (20 valores, columna `ACTIVO`, entre ellos PARA REVISAR, PARA FACTURAR, FACTURADO, ESPERANDO CONFIRMACIÓN DE CIERRE y ESPERANDO INFORMACIÓN DEL CLIENTE; ver Risks). Sigue sin haber un dato explícito de quién tiene la próxima acción.
- **Número de tarea.** `SET_ASIGNACION_JK3` calcula `V_COD_NUEVO` pero devuelve solo `RESULTADO` y `MENSAJE`.
- **Fecha de fin de una tarea.** `GET_ASIGNACION` la calcula como `FECHA_HORA_FIN_TAREA`: el último fin de registro de horas cerrado al 100 %. Pide un rango de fechas.
- **Marcas de permiso.** Los 25 internos tienen `COD_AREA_USUARIO` en nulo, así que el área no sirve para distinguir roles. Las marcas `ES_ADMIN`, `PUEDE_PRESUPUESTAR`, `PERMITE_FACTURAR`, `DE_CREAR` y `PROPIO` están en `USUARIOS`, y `ES_ANALISTA` en `DESARROLLADORES`. Se combinan entre sí (ver D5).

## Goals / Non-Goals

**Goals:**
- Que cada caso del catálogo tenga una tool que lo resuelva y cada tool, al menos un caso.
- Fijar las capas, las convenciones de SP, el modelo de permisos y el orden de implementación.

**Non-Goals:**
- Los schemas detallados de cada tool. La regla del proyecto pide documentar por tool su SP, `inputSchema`, `outputSchema` y un ejemplo de respuesta; eso se completa al diseñar cada etapa (D10), sobre este mapa.
- El catálogo de estados de ticket, que depende de Jk3OpenSpec.
- El umbral de horas dudosas, que valida la facturista.

## Decisions

### D1. Tres capas, y la base es la que sabe de negocio (02/12)

```
  Agente
    |
    v
+----------------------------------------------------------+
|  TOOLS (TypeScript, tipo "compleja")       ~20 tools     |
|  - resuelven nombres -> códigos (o responden AMBIGUO)    |
|  - orquestan lectura + escritura, mapean errores         |
+---------------------------+------------------------------+
                            | USER_SESSION (COD_USUARIO, ...)
                            v
+----------------------------------------------------------+
|  PROC_MCP_*  (públicos)    uno por tool o familia        |
|  - RESULTADO / MENSAJE_ERROR + COD_ERROR                 |
|  - paginan con TOTAL, agregan con P_DIMENSION            |
|  - delegan en los SP de negocio de JK3 (D3)              |
+---------------------------+------------------------------+
                            v
+----------------------------------------------------------+
|  PRV_MCP_*  (privados)   UNA definición por concepto     |
|  SESION       -> perfil + capacidades + equipos (D5)     |
|  TICKETS_BASE -> estado público, próxima acción, quién   |
|                  la tiene, días sin movimiento, 1.a resp.|
|  TAREAS_BASE  -> fecha de fin, vencida, estancada,       |
|                  sin estimar                             |
|  HORAS_BASE   -> cada registro con ES_DUDOSA + motivo,   |
|                  cliente, facturable, con o sin ticket   |
+----------------------------------------------------------+
```

- **Una sola definición por concepto.** 15 casos hablan de horas confiables y dudosas, y 8 de la fecha de fin de una tarea. Si cada SP los calcula a su manera, gerencia, la facturista y el líder ven números distintos.
- **La visibilidad la decide la base, no la tool.** Todo `PROC_MCP_*` filtra con `PRV_MCP_SESION`. Así un usuario de cliente no ve un ticket ajeno ni una nota interna aunque la tool tenga un bug.

### D2. Se parte de cero, sin pasamanos (02/12)

- **Se eliminan los 11 `_AG` de tickets** (`db/procedimientos/01` a `11`), y ningún `PROC_MCP_*` ni `PRV_MCP_*` depende de ellos. Los `_AG` de fondos, comprobantes de proveedor y prospección no se tocan.
- **Todas las tools son `compleja`**, en TypeScript. No hay tools `procedure` ni `webservice`, y el catálogo de tickets no usa `listar_catalogo`. Los catálogos (personas, clientes, próximas acciones, tipos de tarea, columnas del tablero) se resuelven con D6.
- **Prefijos.** Los públicos llevan `PROC_MCP_` y los privados `PRV_MCP_`. Firebird 3 limita los nombres a 31 caracteres, así que quedan 22 después de `PROC_MCP_`: de ahí las abreviaturas `GET_`, `LIST_`, `RES_`, `MET_`, `INS_` y `UPD_`.

### D3. Delegar en los SP de negocio de JK3 (02/12)

Las lecturas y escrituras delegan en los SP de negocio siempre que se pueda: `SET_ASIGNACION_JK3`, `UDP_ASIGNACION_JK3`, `SET_ORDEN_KANBAN_ASIGNACION`, `PROC_INS_MEN_TICKET_PORTAL`, `PROC_INSERT_MENSAJES_ASIGNACION`, `PROC_GRABAR_EVENTO`, `GET_ASIGNACION`, `PROC_GET_HITOS_TICKET_PORTAL`, entre otros.

El `PROC_MCP_*` envuelve al SP de negocio y le suma lo que le falta a un agente:
- valida las capacidades de la sesión;
- evita duplicados;
- devuelve el objeto que quedó grabado, con un `COD_ERROR` estable.

Las tablas se leen directo solo cuando ningún SP de negocio resuelve el dato, por ejemplo en las agregaciones de horas y en las métricas.

- **`SET_ASIGNACION_JK3`** es el único SP de negocio que se modifica: se le agrega una columna de salida con el número de la tarea creada. Es compatible hacia atrás: **aprobado por el responsable de la página de tickets** (confirmado el 2026-12-05).

*Alternativa descartada:* reimplementar las escrituras con INSERT directos. Los SP de negocio hacen más que insertar (ordenan el kanban, registran hitos, avisan), y el MCP y JK3 divergirían en silencio.

### D4. Convenciones de los `PROC_MCP_*` (02/12)

- **Identidad.** Ningún SP recibe `P_COD_USUARIO`: todo sale de `RDB$GET_CONTEXT('USER_SESSION', ...)`.
- **Errores.** `RESULTADO` y `MENSAJE_ERROR` según `firebird/convenciones.md`, más una columna `COD_ERROR` con estos valores: `NO_ENCONTRADO`, `SIN_ACCESO`, `SOLO_LECTURA`, `INVALIDO`, `AMBIGUO`. La tool los traduce al error uniforme de `contrato-tools` sin interpretar el texto del mensaje.
- **Listados.** `P_LIMITE`, `P_DESPLAZAMIENTO` y la columna `TOTAL`.
- **Agregaciones.** `P_DIMENSION` con un conjunto cerrado de valores.
- **Umbrales**, como cuándo una hora es dudosa o cuántos días frenan un ticket: entran como parámetro del SP, y el valor por defecto está en la configuración del MCP. No quedan fijos en el código del SP.
- **Escrituras.** Devuelven el objeto resultante, por ejemplo el número de la tarea y su estado final.

### D5. Identidad y permisos: marcas que suman (02/12 y 03/12)

`PRV_MCP_SESION` lee `USER_SESSION.COD_USUARIO`, junta `USUARIOS` con `DESARROLLADORES` y los equipos, y devuelve el perfil y las capacidades.

- **El perfil** sale de `FN_MCP_PERFIL`: 0 interno, 1 desarrollador de cliente, 2 usuario de cliente.
- **El alcance por cliente** de los perfiles 1 y 2 sale de las funciones `FN_MCP_ACCESO_*`. Para el perfil 1 se resuelve con los equipos externos (`equipos-desarrolladores`) y para el perfil 2 con `CLIENTES_USUARIOS`.

```
 Capacidad            Se obtiene con                         Habilita
 -------------------  -------------------------------------  ---------------------------------------
 verTickets           perfil + alcance por cliente           ver y crear tickets en su alcance,
                                                             responder como cliente
 gestionarTareas      DE_CREAR + COD_DESARROLLADOR           crear, editar, mover y comentar tareas,
                                                             corregir horas propias, agendar tareas
 mensajeAlCliente     DE_CREAR o PUEDE_PRESUPUESTAR          mensajes visibles y notas internas
 gestionarTicket      PUEDE_PRESUPUESTAR                     próxima acción, asignar, cerrar,
                                                             agendar visitas, presupuestos
 facturar             PERMITE_FACTURAR                       vincular factura
 verMetricasDeOtros   ES_ADMIN -> de todos                   métricas por persona y equipo,
                      líder de equipo -> de los equipos      carga de otros
                      que lidera
 (ninguna escritura)  -                                      solo lectura (gerencia pura)
```

- **Cada marca suma permisos.** Gerencia es de solo lectura porque no tiene ninguna marca de escritura, no por una regla especial. Si "ES_ADMIN = solo lectura" fuera la regla, perderían las escrituras cinco desarrolladores que también son ES_ADMIN.
- **El líder es quien figura como `COD_DESARROLLADOR_LIDER`** en `EQUIPOS_DESARROLLADORES` (03/12). `ES_ANALISTA` queda para lo que ya hace en JK3 y no se usa en el MCP. Un líder de un equipo externo ve las métricas de sus integrantes limitadas al cliente del equipo.
- **"El equipo"** de los casos `lid-*` y `dev-mis-metricas` es el equipo, o los equipos, de esa persona.
- **Se descartó la tabla `MCP_USUARIOS_CAPACIDADES`.** Las marcas ya existen y JK3 las usa.

### D6. Nombres en vez de códigos (02/12)

Las escrituras reciben nombres ("Gustavo", "para presupuestar", "en curso", "TEPIC"). `PROC_MCP_RESOLVER_NOMBRE(P_TIPO, P_TEXTO)` resuelve personas, clientes, próximas acciones, tipos de tarea y columnas del tablero, y devuelve candidatos con puntaje y dentro del alcance de la sesión.

El handler TS lo llama antes de escribir:
- **un candidato:** sigue con la escritura;
- **varios candidatos:** responde `AMBIGUO` con la lista;
- **ninguno:** responde `NO_ENCONTRADO`.

Así los SP de escritura reciben solo códigos y JK3 también los puede usar. También se publica como tool, `resolver_nombre`, para que el agente pueda desambiguar antes de pedir una confirmación.

### D7. Vocabulario de negocio

Los parámetros y los valores de respuesta usan los términos del catálogo (design D3 del change archivado): estado público, próxima acción, cola, quién tiene la próxima acción, horas confiables y dudosas. Nunca exponen códigos de resultado, de usuario ni de tipo.

### D8. Mapa de tools

Todas las tools son `compleja`. "Existe" quiere decir que hoy hay una tool v2 que se reescribe sobre `PROC_MCP_*`.

**Lectura**

| Tool | SP público | Casos |
|---|---|---|
| `obtener_contexto_ticket` (existe) | `PROC_MCP_GET_TICKET` + listas | dev-traer-ticket, dev-ticket-inexistente, cli-resumen-sin-notas-internas, cli-ticket-ajeno |
| `buscar_tickets` (hoy `listar_tickets`) | `PROC_MCP_LIST_TICKETS` (+ cliente por nombre, `proximaAccionDe`, `diasSinMovimiento`) | dev-buscar-ticket-sin-numero, dev-externo-tickets-de-su-cliente, cli-estado-pedido-sin-numero, cli-que-espera-de-mi, cli-mis-tickets-abiertos, adm-frenados-por-nosotros, adm-tickets-de-un-cliente |
| `resumir_tickets` (existe) | `PROC_MCP_RES_TICKETS` (dimensiones `cola` y `proximaAccionDe`) | adm-arranque-del-dia, ger-quien-tiene-la-pelota |
| `metricas_tickets` | `PROC_MCP_MET_TICKETS` (entrantes, cerrados y abiertos por período; tiempos de primera respuesta y de resolución) | ger-como-venimos, ger-tiempos-por-cliente |
| `obtener_tarea` | `PROC_MCP_GET_TAREA` | dev-tarea-por-numero |
| `buscar_tareas` (hoy `listar_tareas`) | `PROC_MCP_LIST_TAREAS` (+ vencidas, estancadas, sin estimar, en curso) | dev-tareas-de-ticket, dev-mis-tareas-pendientes, dev-externo-tareas-de-companero, lid-trabajo-en-paralelo, lid-tareas-estancadas, lid-tareas-sin-estimar |
| `metricas_tareas` | `PROC_MCP_MET_TAREAS` (tareas terminadas, desvío de estimación, cumplimiento, reaperturas; por persona, equipo o mes) | lid-throughput-semana, lid-estimado-vs-real, lid-cumplimiento-compromisos, lid-reaperturas, lid-como-viene-una-persona, lid-evolucion-individual, dev-mis-metricas, dev-metricas-de-otro, ger-sobrecarga |
| `resumir_horas` | `PROC_MCP_RES_HORAS` (dimensiones: cliente, desarrollador, tipo, artículo, facturable, con ticket, mes; separa siempre las dudosas) | fac-pendiente-de-facturar, fac-horas-cliente-periodo, fac-horas-no-facturables, ger-ranking-clientes-horas, ger-horas-facturables-contra-no, lid-tickets-contra-interno, lid-horas-sin-tipo-facturable |
| `listar_horas` | `PROC_MCP_LIST_HORAS` (registros, `soloDudosas`) | dev-reloj-abierto, fac-horas-dudosas-antes-de-facturar, lid-relojes-abiertos-equipo |
| `listar_presupuestos` | `PROC_MCP_LIST_PRESUP` (pendientes con antigüedad, aprobados sin factura, excedidos, con horas reales) | adm-recordatorio-presupuestos, fac-pendiente-de-facturar, fac-presupuestado-contra-real, fac-presupuestos-excedidos, cli-aprobar-presupuesto (futuro) |
| `listar_agenda` | `PROC_MCP_LIST_AGENDA` (+ disponibilidad) | dev-mi-agenda-del-dia, adm-agenda-del-equipo, cli-agendas-de-hoy, adm-agendar-con-disponibilidad |
| `resolver_nombre` | `PROC_MCP_RESOLVER_NOMBRE` | dev-persona-por-nombre, adm-proxima-accion-por-nombre (lo usan también todas las escrituras) |

**Escritura**

| Tool | SP público (delega en) | Casos |
|---|---|---|
| `crear_tarea` | `PROC_MCP_INS_TAREA` (`SET_ASIGNACION_JK3`) | dev-crear-tarea-con-numero, dev-persona-por-nombre, dev-caracteres-especiales, dev-externo-crear-tarea-a-otro, adm-derivar-a-desarrollo |
| `modificar_tarea` (parcial) | `PROC_MCP_UPD_TAREA` (`UDP_ASIGNACION_JK3`, `SET_ORDEN_KANBAN_ASIGNACION`) | dev-edicion-parcial, dev-mover-tablero |
| `registrar_avance_tarea` | `PROC_MCP_INS_AVANCE_TAREA` (`PROC_INSERT_MENSAJES_ASIGNACION`): comentario sin duplicar + estado + mensaje al cliente opcional, en una transacción | dev-comentar-inicio-sin-duplicar, dev-cierre-del-trabajo |
| `actualizar_ticket` | `PROC_MCP_UPD_TICKET` (`PROC_INS_MEN_TICKET_PORTAL`): mensaje al cliente, nota interna, próxima acción, asignar, cerrar con motivo | dev-mensaje-al-cliente, adm-derivar-y-asignar, adm-proxima-accion-por-nombre, adm-responder-al-cliente, adm-mensaje-firmado, adm-cerrar-canal-externo, adm-recordatorio-presupuestos, cli-responder-ticket, cli-intento-cambiar-estado, ger-pedido-de-escritura, cli-confirmar-resolucion (futuro) |
| `crear_ticket` | `PROC_MCP_INS_TICKET` | cli-crear-ticket-con-repregunta |
| `corregir_horas` | `PROC_MCP_UPD_HORAS` | dev-corregir-horas |
| `guardar_evento` | `PROC_MCP_INS_EVENTO` (`PROC_GRABAR_EVENTO`, `PROC_INS_EVENTO_ASISTENTES`): alta, cambio y baja de eventos de un ticket o una tarea | dev-agendar-tarea, adm-agendar-con-disponibilidad, adm-reprogramar-visita |
| `vincular_factura` | `PROC_MCP_INS_FACTURA_TICKET` (`RECLAMOS_COMPROBANTES`) | fac-vincular-factura |

- Son 12 tools de lectura y 8 de escritura, contra las 23 de la v1. La reducción viene sobre todo de D6, que elimina los listados de catálogos de la v1 (`listar_desarrolladores`, `buscar_cliente`, `listar_tipos_asignacion`, `listar_resultados_reclamo`, etc.).
- **Aprobar o rechazar un presupuesto** (`cli-aprobar-presupuesto`, escritura) es `futuro`: hoy el perfil 2 no tiene presupuestos. Cuando se habilite, se agrega `responder_presupuesto`.
- **Los nombres exactos** de los SP se ajustan al límite de 31 caracteres al diseñar cada etapa.

### D9. Rechazos por perfil

`cli-intento-cambiar-estado`, `dev-metricas-de-otro` y `ger-pedido-de-escritura` se resuelven en la base: el `PROC_MCP_*` responde `SOLO_LECTURA` o `SIN_ACCESO` según las capacidades de D5. La descripción de cada tool explica la restricción para que el agente ofrezca una alternativa, por ejemplo dejar un mensaje pidiendo urgencia. No se ocultan tools por perfil (ver Open Questions).

### D10. Etapas de implementación

```
Etapa 1  desarrollador + cliente   obtener_contexto_ticket, buscar_tickets, obtener_tarea,
         (prioridad 1 y 2)         buscar_tareas, resolver_nombre, crear_tarea, modificar_tarea,
                                   registrar_avance_tarea, actualizar_ticket (mensajes),
                                   crear_ticket, listar_agenda, guardar_evento, listar_horas,
                                   corregir_horas
Etapa 2  administradora            resumir_tickets, buscar_tickets (colas), actualizar_ticket
                                   (próxima acción, asignar, cerrar), listar_presupuestos
                                   -> depende de flc-estados-accionables-tickets
Etapa 3  facturista, gerencia,     resumir_horas, metricas_tareas, metricas_tickets,
         líder                     vincular_factura
                                   -> depende del umbral de horas dudosas y de los equipos
                                      cargados (equipos-desarrolladores)
```

Cada etapa completa los schemas, los SP y los ejemplos de respuesta de sus tools, copia sus casos a `medicion/agente/casos.json` y se mide contra la v1.

## Risks / Trade-offs

- **[`flc-estados-accionables-tickets` no se aplica]** → 6 casos no tienen datos: colas, quién tiene la próxima acción, "a facturar" y "pendiente de confirmación del cliente". Mitigación: van en la etapa 2. Si se demora, hay una regla provisoria, **A CONFIRMAR**: quién tiene la próxima acción según el autor del último mensaje visible. Si se descarta, esos casos pasan a `futuro`.
  - **Estado al 2026-12-05:** en `crear` (firebird-desarrollo) `RESULTADOS_RECLAMOS` ya tiene los estados nuevos (20 filas, 13 con `ACTIVO = 1`). En Jk3OpenSpec el change sigue abierto con 15 tareas hechas y 7 pendientes, todas de UI y tests (contadores del dashboard, navegación filtrada, Playwright, verificación manual); las 7 colas están definidas en su spec `dashboard_tickets_interno/colas-de-trabajo-tickets`. **Decisión: la etapa 2 usa los estados nuevos y el criterio de esas 7 colas**, no la regla provisoria por autor del último mensaje.
  - Quién tiene la próxima acción tampoco lo modela flc. Supuesto **no confirmado** para la etapa 2: derivarlo del estado (los ESPERANDO … del cliente → el cliente; el resto → nosotros). Se confirma al diseñar la etapa 2.
- **[Delegar en `GET_ASIGNACION` para métricas]** → pide un rango de fechas y puede ser lento dentro de una agregación de varios meses. Mitigación: medirlo antes de decidir si `PRV_MCP_TAREAS_BASE` lo llama o replica el único cálculo que se necesita, la fecha de fin.
- **[`GET_ASIGNACION` filtra por `ADMIN_DESARROLLADORES`]** → un líder podría tener en su equipo a alguien que no está en esa lista, y el MCP y JK3 mostrarían cosas distintas. Mitigación: verificar si admite `DESARROLLADOR_LOG` nulo para internos. Si no, las métricas leen `ASIGNACION_JK3` directamente.
- **[Cambiar `SET_ASIGNACION_JK3`]** → alguien que lo llama podría romperse con una columna de salida más. Mitigación: preguntado al responsable de la página de tickets (artifact del 03/12), que lo aprobó el 2026-12-05. Igual se agrega como última columna de salida, para no correr las demás.
- **[Usuarios compartidos]** → "Agente de Tickets" es un usuario con DE_CREAR. Si el MCP corre como él en un flujo automático, firma como él, y eso contradice `adm-mensaje-firmado`. Mitigación: en modo http cada persona entra con su propio token.
- **[Reescribir las 4 tools existentes]** → los skills de Jk3OpenSpec que ya usan la v2 dejan de funcionar con los nombres viejos. Mitigación: la etapa 1 avisa el cambio de nombres y las nuevas formas.

## Migration Plan

- `equipos-desarrolladores` se aplica antes de la etapa 1.
- Cada etapa propone sus SP en `db-scripts/<change-de-la-etapa>/pendientes/` y su design los referencia (flujo de `db-scripts/README.md`). Se aplican primero en `crear`, con el ok explícito del usuario por grupo, y quedan registrados en `aplicados/`. Los SP que llama el servidor también se copian a `db/procedimientos/`, que es el set de instalación. Después los aplica el usuario en `crear-prod`.
- Los 11 `_AG` de tickets se borran cuando la etapa 1 reemplaza a las 4 tools actuales, no antes. El `DROP` va por `db-scripts/` con su respaldo en `rollback/`, y sus archivos salen de `db/procedimientos/`.

## Open Questions

- **Confirmar escrituras antes de ejecutarlas.** ¿Las escrituras con nombres resueltos aceptan un modo `previsualizar` (resolver y validar sin escribir), o la confirmación queda en manos del agente y del cliente MCP? Se decide al diseñar la etapa 1.
- **Herramientas por perfil.** ¿Se filtra `tools/list` según el perfil (el cliente final necesita unas 6 tools), o hay un archivo de funciones por público? Hoy D9 publica todas y rechaza en la base.
- **Avance de una tarea en una o dos llamadas.** `registrar_avance_tarea` junta comentario, estado y mensaje al cliente en una transacción, pero el mensaje requiere confirmación y el comentario no. Se valida en la etapa 1 si conviene separarlo en `modificar_tarea` + `actualizar_ticket`.
- **Umbral de horas dudosas** y **criterio de reapertura**. ¿Un registro de horas posterior a uno cerrado al 100 %? Los valida la facturista y el líder antes de la etapa 3.
- ~~**Destino de `funciones/tickets-ws-functions.json`** (las 23 tools de la v1 migradas tal cual). ¿Puente hasta la etapa 1, o se descarta?~~ **Resuelta el 2026-12-05:** se descarta y se borra ya; nada la referenciaba. La comparación contra la v1 se hace contra `tickets-jkmate-mcp` directamente. Queda en el historial de git (commit `09de945`).
- ~~**Cada etapa: ¿un change propio o tareas de este?**~~ **Resuelta el 2026-12-05:** cada etapa de D10 es un change propio. Este change fija el mapa y se archiva con sus specs y sin implementación.
