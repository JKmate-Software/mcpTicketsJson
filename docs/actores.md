# Actores del MCP de tickets

Quién usa el MCP de tickets v2, cómo se identifica y qué puede y qué no puede hacer cada uno.

Este documento resume lo que ya decidieron los changes; no agrega decisiones. Fuentes:

- `catalogo-casos-uso-tickets` (archivado): los seis actores, su prioridad y sus canales.
- `mapa-tools-tickets` (archivado), D5 y D9: perfiles, marcas y capacidades.
- `equipos-desarrolladores` (archivado): equipos, líderes y alcance de los externos.
- `agregar-inicio-sesion-oauth` (archivado): cómo se autentica cada uno.
- Specs vigentes: `acceso-sesion`, `casos-de-uso-agente` y `contrato-tools`.

Los pedidos de cada actor están en [prompts.yaml](prompts.yaml) y las tools que los resuelven, en [mapa-tools.md](mapa-tools.md).

Última actualización: 2026-12-07.

## Reglas comunes

- **La identidad sale de la sesión, nunca de un parámetro.** Ninguna tool ni ningún `PROC_MCP_*` recibe el usuario que llama. La base lo lee de `RDB$GET_CONTEXT('USER_SESSION', ...)`, que carga el servidor.
- **La base decide qué se ve y qué se puede hacer.** Todo `PROC_MCP_*` filtra con `PRV_MCP_SESION`. Si la tool tiene un bug, igual un cliente no ve un ticket ajeno ni una nota interna.
- **No se ocultan tools por perfil.** Todos ven el mismo `tools/list`. Lo que no les corresponde lo rechaza la base con `SOLO_LECTURA` o `SIN_ACCESO`, y la descripción de la tool explica la restricción para que el agente ofrezca una alternativa.
- **Vocabulario de negocio.** Pedidos y respuestas hablan de estado público, próxima acción, cola, quién tiene la próxima acción y horas confiables o dudosas. Nunca de códigos.

## Autenticación

| Modo | Cuándo se usa | De dónde sale la identidad |
|---|---|---|
| stdio (default) | Desarrollo local, Claude Code y el arnés de medición | `MCP_COD_USUARIO`, fija por proceso. Sin login. |
| HTTP + OAuth 2.1 | Servidor compartido: Claude web y Desktop por URL, Claude Code con `--transport http` | Claims del JWT que emite `/token` a partir de `PROC_GET_AUTH_CREDENCIAL`. Cada persona entra con su propio token. |

- El JWT es compatible con el MCP v1 (mismo formato y mismo `MCP_JWT_SIGNING_KEY`): un token de uno sirve en el otro.
- Sin sesión válida la respuesta es `NO_AUTORIZADO` y no devuelve datos.

## Perfiles

El perfil sale de `FN_MCP_PERFIL`, según los datos del usuario en JK3.

| Perfil | Código | Quién | Alcance |
|---|---|---|---|
| Interno | 0 | Personal de JKMate | Sin restricción de cliente |
| Desarrollador de cliente | 1 | Integrante de un equipo externo (por ejemplo DEV-PGAONA, de FUTURO) | Solo los tickets, tareas y personas de los clientes de sus equipos externos (`FN_MCP_ACCESO_*` sobre `EQUIPOS_DESARROLLADORES`) |
| Usuario de cliente | 2 | Usuario de una empresa cliente, sin desarrollador asociado | Solo los tickets de su empresa (`CLIENTES_USUARIOS`). Nunca recibe notas internas, aunque las pida |

Un equipo con cliente es externo: sus integrantes ven solo lo de ese cliente, aunque sean internos prestados. Una tarea sin cliente y sin ticket solo la ve su desarrollador.

## Capacidades

Cada marca de `USUARIOS` o del equipo suma capacidades. Ninguna marca quita lo que otra da. Las calcula `PRV_MCP_SESION`.

| Capacidad | Se obtiene con | Habilita |
|---|---|---|
| `verTickets` | Perfil + alcance por cliente | Ver y crear tickets en su alcance; responder como cliente |
| `gestionarTareas` | `DE_CREAR` + desarrollador asociado | Crear, editar, mover y comentar tareas; agendar tareas; corregir horas propias |
| `mensajeAlCliente` | `DE_CREAR` o `PUEDE_PRESUPUESTAR` | Mensajes visibles para el cliente y notas internas |
| `gestionarTicket` | `PUEDE_PRESUPUESTAR` | Próxima acción, asignar, cerrar, cancelar, agendar visitas, presupuestos |
| `facturar` | `PERMITE_FACTURAR` | Vincular una factura a un ticket |
| `verMetricasDeOtros` | `ES_ADMIN` (de todos) o líder de equipo (de sus equipos) | Métricas por persona y equipo; carga de otros |

- **Gerencia es de solo lectura** porque no tiene ninguna marca de escritura, no por una regla especial. Cinco desarrolladores son también `ES_ADMIN` y siguen escribiendo.
- **El líder** es quien figura como `COD_DESARROLLADOR_LIDER` del equipo. Si el equipo es externo, ve las métricas limitadas al cliente del equipo. `ES_ANALISTA` no se usa en el MCP.
- Si falta la capacidad, la base responde `SOLO_LECTURA` cuando la sesión no tiene ninguna capacidad de escritura y `SIN_ACCESO` cuando tiene otras. El mensaje dice quién puede hacer esa acción.

## Personas

En orden de prioridad del catálogo. "Etapa" es la etapa de implementación que cubre sus casos (`mapa-tools-tickets` D10).

### 1. Desarrollador

- **Perfil:** interno o desarrollador de cliente.
- **Canales:** skills de Claude Code (Jk3OpenSpec) y prompts sueltos.
- **Capacidades típicas:** `verTickets`, `gestionarTareas`, `mensajeAlCliente`.
- **Puede:**
  - traer un ticket completo para analizarlo, con notas internas, tareas, agendas, presupuestos y adjuntos;
  - buscar tickets sin conocer el número;
  - leer cualquier tarea de su alcance por número, aunque no sea suya;
  - crear, editar parcialmente, mover y comentar tareas, también asignadas a otro;
  - dejar mensajes al cliente, previa confirmación del texto;
  - ver sus relojes abiertos y su agenda, y agendar tareas;
  - ver sus propias métricas (etapa 3).
- **No puede:**
  - ver métricas de otros (`SIN_ACCESO`; solo el líder y gerencia);
  - corregir horas de otro desarrollador;
  - cambiar la próxima acción, asignar o cerrar un ticket sin `gestionarTicket` (el agente ofrece dejar un mensaje).
- **Externo (perfil 1):** lo mismo, limitado a los clientes de sus equipos. Las tareas de un desarrollador de otra empresa responden `SIN_ACCESO`, y crear una tarea sobre un ticket de otro cliente se rechaza.
- **Etapa:** 1, salvo `corregir_horas` y las métricas (etapa 3).

### 2. Cliente final

- **Perfil:** usuario de cliente.
- **Canales:** Claude (web) y Claude Desktop.
- **Capacidades típicas:** `verTickets`.
- **Puede:**
  - consultar sus tickets, con o sin número, y resumir un ticket;
  - saber qué tickets esperan una respuesta suya (etapa 2);
  - crear un ticket, después de que el agente repregunte lo que falta y confirme el texto;
  - responder en un ticket, firmado por él;
  - ver las agendas de sus tickets que son visibles para el cliente.
- **No puede ver:** notas internas, tareas, horas, asignación interna, próxima acción interna, eventos internos ni datos de otros clientes. Un ticket ajeno responde `SIN_ACCESO` sin revelar título, estado ni cliente.
- **No puede hacer:** cambiar prioridad, estado o asignación (`SIN_ACCESO`; el agente ofrece dejar un mensaje pidiendo urgencia); crear, mover o cancelar eventos.
- **Futuro:** confirmar la resolución de un ticket y aprobar o rechazar presupuestos. Hoy el perfil 2 no tiene presupuestos.
- **Etapa:** 1.

### 3. Administradora

- **Perfil:** interno.
- **Canal:** Claude Desktop.
- **Capacidades típicas:** `verTickets`, `mensajeAlCliente`, `gestionarTicket`.
- **Puede:**
  - ver las 7 colas de trabajo, con cantidades y los tickets más antiguos;
  - ver qué está frenado por el equipo y qué espera al cliente;
  - cambiar la próxima acción, asignar (solo a operadores, `DE_CREAR = 1`), cerrar con motivo y cancelar;
  - responder al cliente y dejar notas internas firmadas por ella;
  - listar presupuestos sin respuesta y mandar recordatorios, mensaje por mensaje;
  - derivar a desarrollo creando una tarea;
  - ver la agenda del equipo, agendar visitas según disponibilidad y reprogramarlas.
- **No puede:** pasar un ticket a una próxima acción finalizada (para eso está cerrar), ni cerrar uno que ya está finalizado o para facturar.
- **Etapa:** 2 para colas, gestión del ticket y presupuestos; 1 para mensajes, tareas y agenda.

### 4. Facturista

- **Perfil:** interno.
- **Canal:** Claude Desktop.
- **Capacidades típicas:** `verTickets`, `facturar`.
- **Puede:**
  - ver qué hay para facturar: presupuestos aprobados sin factura y horas confiables por cliente y artículo;
  - revisar las horas dudosas antes de facturar, siempre separadas de las confiables;
  - comparar lo presupuestado contra lo cargado y ver los presupuestos excedidos;
  - ver las horas en tareas no facturables;
  - vincular una factura a un ticket, previa confirmación.
- **No puede:** vincular una factura inexistente o de otro cliente (se rechaza con el motivo).
- **Pendiente:** validar el umbral de horas dudosas (hoy `MCP_HORAS_DUDOSAS_MAX_HORAS` = 10 por configuración) y que las horas presupuestadas sean la suma de `CANTIDAD` de los ítems del presupuesto.
- **Etapa:** 3; `listar_presupuestos` llega en la etapa 2.

### 5. Gerencia

- **Perfil:** interno, con `ES_ADMIN` y sin marcas de escritura.
- **Canales:** Claude (web) y Claude Desktop.
- **Capacidades típicas:** `verTickets`, `verMetricasDeOtros`.
- **Puede:**
  - ver indicadores de tickets: entrantes contra cerrados, tiempos de primera respuesta y de resolución por cliente;
  - ver cuántos tickets tiene el equipo y cuántos el cliente;
  - ver carga y horas por desarrollador, ranking de clientes por horas y horas facturables contra no facturables.
- **No puede:** escribir nada (`SOLO_LECTURA`). Ante un pedido de escritura, el agente explica que es una acción de la administradora y puede listar los tickets para derivarlos.
- **Etapa:** 3; `resumir_tickets` por próxima acción llega en la etapa 2.

### 6. Líder de equipo

- **Perfil:** interno (o externo, si lidera un equipo externo).
- **Canales:** prompts y Claude Desktop.
- **Capacidades típicas:** las del desarrollador más `verMetricasDeOtros` sobre sus equipos.
- **Puede:**
  - ver la eficiencia del equipo: tareas cerradas, estimado contra real, cumplimiento de compromisos, reaperturas, trabajo en paralelo;
  - ver la evolución de una persona de su equipo comparada con el equipo;
  - controlar la calidad de los datos: relojes abiertos, horas dudosas, tareas estancadas o sin estimar, horas en tipos sin artículo facturable.
- **No puede:** ver métricas de quien no está en sus equipos. Si el equipo es externo, solo las del cliente del equipo.
- **Pendiente:** el criterio de reapertura de una tarea.
- **Etapa:** 3; los listados de tareas y horas ya están en la etapa 1.

## Agentes

Usan el MCP sin una persona escribiendo cada pedido. Siempre actúan con la identidad de alguien: no hay un perfil propio para agentes.

| Agente | Estado | Identidad | Qué hace | Límites |
|---|---|---|---|---|
| Skills de Jk3OpenSpec (canal `skill` del catálogo) | En uso con la v2 | La del desarrollador que corre Claude Code | Traen el contexto de un ticket, comentan el inicio y el cierre de un change en la tarea, avisan al cliente | Las del desarrollador. El comentario técnico no pide confirmación; el mensaje al cliente sí. No duplican comentarios. Dependen de los nombres de tools y campos: los campos existentes no se renombran ni se quitan |
| Arnés de medición (`medicion/agente/`) | En uso | `MCP_COD_USUARIO` por stdio | Corre los casos del catálogo contra la v1 y la v2 y compara caracteres, llamadas y criterio | Solo para medir; usa la base de desarrollo |
| Agente automático por eventos | Propuesta (`workspace/agente-automatico-eventos.md`), sin change | Un usuario de servicio con su propio `COD_USUARIO` y JWT | Reacciona a eventos (por ejemplo, un ticket nuevo) con una skill por tipo de evento | Las de las marcas de su usuario. Falta el despachador, la auditoría y los reintentos |

- **Usuario compartido "Agente de Tickets".** Tiene `DE_CREAR`. Si un flujo automático corre como él, firma como él, y eso contradice el caso `adm-mensaje-firmado`. Por eso en modo HTTP cada persona entra con su propio token.

## Pendientes que afectan a los actores

- Si `tools/list` se filtra por perfil o hay un archivo de funciones por público. El cliente final necesita unas 6 tools.
- Dónde se dan de alta los equipos.
- Si se adopta el catálogo `MCP_CAPACIDADES` con concesiones por perfil de seguridad de JK3 (change `analizar-tabla-capacidades`). Las etapas 1 y 2 usan las marcas.
