# listado-tickets Specification

## Purpose

Permite que un agente encuentre tickets con filtros combinables, búsqueda por texto y paginación con total, y que obtenga conteos agregados sin traer los tickets uno por uno.

## Requirements

### Requirement: Listado liviano de tickets
La tool `buscar_tickets` (antes `listar_tickets`) MUST devolver `tickets`, donde cada elemento contiene solo: `id`, `titulo`, `estado` (estado público), `resultado` (subestado actual, nullable: el mismo dato y el mismo nombre que `ticket.resultado` de `obtener_contexto_ticket`), `prioridad`, `sistema` (nullable), `cliente` (`{ id, nombre }`), `asignadoA` (persona, nullable), `creadoEn`, `actualizadoEn`, `diasSinMovimiento` (entero), `proximaAgenda` (`{ inicio, usuario }` de la agenda con fecha más reciente del ticket, como la v1; nullable) y `presupuesto` (estado del presupuesto más reciente: `PENDIENTE`, `APROBADO` o `RECHAZADO`; nullable). MUST NOT incluir textos largos (mensajes, pedido normalizado, descripción).

El parámetro `orden` MUST aceptar `actualizacion` (por defecto), `creacion` o `agenda`. Los dos primeros ordenan por la fecha correspondiente en forma descendente; `agenda` ordena por la fecha de `proximaAgenda` en forma ascendente (la más antigua primero, incluidas las vencidas), con los tickets sin agenda al final.

#### Scenario: Elemento liviano
- **WHEN** se invoca `buscar_tickets` sin filtros
- **THEN** ningún elemento de `tickets` contiene `pedidoNormalizado` ni textos de mensajes
- **AND** los elementos están ordenados por `actualizadoEn` descendente

#### Scenario: Agenda y presupuesto sin otra llamada
- **GIVEN** el ticket #74836, con una agenda del usuario 15169 el 2026-10-06 a las 09:00 y sin presupuestos
- **WHEN** aparece en el resultado de `buscar_tickets`
- **THEN** su `proximaAgenda` es `{ "inicio": "2026-10-06T09:00:00-03:00", "usuario": { "id": 15169, "nombre": "Andres Pelaez" } }` y su `presupuesto` es `null`

#### Scenario: Nombre anterior
- **WHEN** un cliente consulta `tools/list`
- **THEN** existe `buscar_tickets` y no existe `listar_tickets`

#### Scenario: Resultado igual al contexto
- **GIVEN** un ticket que aparece en `buscar_tickets`
- **WHEN** se obtiene su contexto con `obtener_contexto_ticket`
- **THEN** su `resultado` en el listado es igual a `ticket.resultado` del contexto

### Requirement: Filtros combinables
`buscar_tickets` MUST aceptar estos filtros opcionales, que se combinan con AND entre sí:

- `estados`: arreglo de estados válidos de ticket, OR entre valores.
- `soloAbiertos`: booleano, por defecto `true`. Abierto = estado con `ESTADOS_RECLAMOS.FINALIZADO = 0`. Se ignora si se indica `estados`.
- `prioridades`: arreglo de prioridades válidas, OR entre valores.
- `sistema`: `JK3`, `JK2`, `DESKTOP` o `CRM`.
- `asignadoA`: entero, nombre o `"yo"`.
- `agendadoA`: entero, nombre o `"yo"`; usuario con alguna agenda en el ticket (mismo criterio que la v1).
- `clienteId`: entero.
- `cliente`: nombre del cliente, resuelto según `resolucion-nombres`.
- `proximaAccionDe`: `equipo` o `cliente`.
- `diasSinMovimiento`: entero; tickets sin movimientos hace al menos esa cantidad de días.
- `creadoDesde` / `creadoHasta`: fecha `AAAA-MM-DD`, ambos inclusive.
- `texto`: string.

Los valores de estado y prioridad fuera del catálogo MUST rechazarse con `PARAMETRO_INVALIDO`. Un nombre de cliente o de persona con varios candidatos MUST responder `AMBIGUO`.

#### Scenario: Solo abiertos por defecto
- **WHEN** se invoca `buscar_tickets` sin `estados` ni `soloAbiertos`
- **THEN** ningún elemento tiene `estado` igual a `"FINALIZADO"` o `"CANCELADO"`

#### Scenario: Incluir cerrados
- **WHEN** se invoca con `soloAbiertos: false`
- **THEN** el resultado puede incluir tickets en estado `"FINALIZADO"` o `"CANCELADO"`

#### Scenario: Estados explícitos ignoran soloAbiertos
- **WHEN** se invoca con `estados: ["FINALIZADO"]` y sin `soloAbiertos`
- **THEN** todos los elementos tienen `estado: "FINALIZADO"`

#### Scenario: Agendados a mí
- **GIVEN** una sesión del usuario 15169
- **WHEN** se invoca con `agendadoA: "yo"`
- **THEN** todos los elementos tienen `proximaAgenda.usuario.id` igual a 15169

#### Scenario: Varios estados a la vez
- **WHEN** se invoca `buscar_tickets` con `estados: ["NUEVO", "AGENDADO"]`
- **THEN** todos los elementos tienen `estado` igual a `"NUEVO"` o `"AGENDADO"`
- **AND** `total` cuenta los tickets de ambos estados

#### Scenario: Mis tickets en un rango de fechas
- **GIVEN** una sesión del usuario 15169
- **WHEN** se invoca `buscar_tickets` con `asignadoA: "yo"`, `creadoDesde: "2026-09-01"` y `creadoHasta: "2026-09-30"`
- **THEN** todos los elementos tienen `asignadoA.id` igual a 15169 y `creadoEn` dentro de septiembre de 2026
- **AND** el resultado incluye el ticket #74836

#### Scenario: Rango de fechas invertido
- **WHEN** se invoca con `creadoDesde` posterior a `creadoHasta`
- **THEN** la respuesta es un error con código `PARAMETRO_INVALIDO`

#### Scenario: Estado inexistente
- **WHEN** se invoca con `estados: ["NO_EXISTE"]`
- **THEN** la respuesta es un error con código `PARAMETRO_INVALIDO`

#### Scenario: Estado válido sin tickets
- **GIVEN** que ningún ticket está en estado `"A PRESUPUESTAR"`
- **WHEN** se invoca con `estados: ["A PRESUPUESTAR"]`
- **THEN** la respuesta no es un error, `tickets` es vacío y `total` es 0

#### Scenario: Catálogo de estados al día
- **GIVEN** la tabla `ESTADOS_RECLAMOS` de la base
- **WHEN** corre el test de integración del catálogo
- **THEN** los valores aceptados en `estados` son exactamente los de esa tabla

#### Scenario: Cliente por nombre
- **WHEN** se invoca `buscar_tickets` con `cliente: "TEPIC"`
- **THEN** todos los elementos tienen como cliente a TEPIC

#### Scenario: Frenados por nosotros
- **WHEN** la administradora invoca `buscar_tickets` con `proximaAccionDe: "equipo"` y `diasSinMovimiento: 7`
- **THEN** todos los elementos tienen `diasSinMovimiento` mayor o igual a 7 y ninguno espera una respuesta del cliente

### Requirement: Búsqueda por texto libre
El filtro `texto` de `buscar_tickets` MUST buscar, sin distinguir mayúsculas ni acentos, en el título del ticket y en el pedido normalizado. Con `buscarEnMensajes: true` MUST buscar también en el texto de los mensajes del historial que la sesión puede ver. Un `texto` de menos de 3 caracteres MUST rechazarse con `PARAMETRO_INVALIDO`.

#### Scenario: Búsqueda en título
- **WHEN** se invoca `buscar_tickets` con `texto: "asiento"`
- **THEN** el resultado incluye el ticket #74836 (título "error al cargar asiento")

#### Scenario: Búsqueda en mensajes
- **GIVEN** un ticket cuyo título no contiene "imagen", pero sí uno de sus mensajes
- **WHEN** se invoca con `texto: "imagen"` y `buscarEnMensajes: true`
- **THEN** ese ticket aparece en el resultado
- **AND** sin `buscarEnMensajes` no aparece

#### Scenario: Texto demasiado corto
- **WHEN** se invoca con `texto: "as"`
- **THEN** la respuesta es un error con código `PARAMETRO_INVALIDO`

#### Scenario: Cliente no encuentra por una nota interna
- **GIVEN** un ticket de su empresa cuya única mención de "imagen" está en una nota interna
- **WHEN** un usuario de cliente invoca `buscar_tickets` con `texto: "imagen"` y `buscarEnMensajes: true`
- **THEN** ese ticket no aparece en el resultado

### Requirement: Resumen agregado de tickets
La tool `resumir_tickets` MUST aceptar los mismos filtros que `buscar_tickets` (sin `orden` ni paginación, y con el mismo `soloAbiertos: true` por defecto) y `agruparPor`: un arreglo con uno o más de `estado`, `prioridad`, `sistema`, `cliente`, `asignado`, `cola` y `proximaAccionDe` (por defecto `estado`, `prioridad` y `cliente`). MUST devolver `total` y, por cada dimensión pedida, un arreglo de `{ clave, cantidad }` ordenado por `cantidad` descendente; para `cola` y `proximaAccionDe` cada elemento MUST traer además `antiguedadPromedioDias`. Los conteos MUST calcularse en la base, no trayendo los tickets al servidor MCP.

#### Scenario: Conteo por estado
- **GIVEN** 3 tickets en estado INICIADO y 2 en AGENDADO que cumplen los filtros
- **WHEN** se invoca `resumir_tickets` con `agruparPor: ["estado"]`
- **THEN** `porEstado` es `[{ "clave": "NUEVO", "cantidad": 3 }, { "clave": "AGENDADO", "cantidad": 2 }]` y `total` es 5

#### Scenario: Suma de conteos igual al total
- **WHEN** se invoca `resumir_tickets` con cualquier combinación de filtros
- **THEN** la suma de `cantidad` de `porEstado` es igual a `total`

#### Scenario: Top de clientes
- **GIVEN** más de 20 clientes con tickets que cumplen los filtros
- **WHEN** se agrupa por `cliente`
- **THEN** `porCliente` tiene 21 elementos: los 20 con más tickets (con `clave` `{ id, nombre }`) más uno con `clave: null` que acumula el resto
- **AND** `porAsignado` sigue la misma regla, y su `clave: null` acumula además los tickets sin asignar

#### Scenario: Tickets sin sistema
- **GIVEN** tickets con sistema NULL que cumplen los filtros
- **WHEN** se agrupa por `sistema`
- **THEN** `porSistema` incluye un elemento con `clave: null` que los cuenta

#### Scenario: Quién tiene la próxima acción
- **WHEN** gerencia invoca `resumir_tickets` con `agruparPor: ["proximaAccionDe"]`
- **THEN** `porProximaAccionDe` tiene un elemento para `equipo` y otro para `cliente`, cada uno con `cantidad` y `antiguedadPromedioDias`

### Requirement: Tickets dentro del alcance de la sesión
`buscar_tickets` y `resumir_tickets` MUST considerar solo los tickets que la sesión puede ver según `acceso-sesion`: todos para un usuario interno, los de sus clientes para un desarrollador de cliente y los de su empresa para un usuario de cliente.

#### Scenario: Externo ve solo su cliente
- **GIVEN** DEV-PGAONA, con alcance solo sobre FUTURO
- **WHEN** invoca `buscar_tickets` sin filtros
- **THEN** todos los elementos tienen como cliente a FUTURO

#### Scenario: Cliente ve solo su empresa
- **GIVEN** un usuario de cliente de TEPIC
- **WHEN** invoca `resumir_tickets` agrupando por `cliente`
- **THEN** `porCliente` tiene un único elemento, TEPIC

### Requirement: Colas de trabajo
Un ticket MUST pertenecer a lo sumo a una cola, según su resultado actual: `paraRevisar` (PARA REVISAR), `paraAgendar` (PARA AGENDAR), `paraEnviarPresupuesto` (PARA ENVIAR PRESUPUESTO), `presupuestoSinRespuesta` (PRESUPUESTO PENDIENTE APROBACIÓN, ver umbral), `esperandoConfirmacion` (ESPERANDO CONFIRMACIÓN DE CIERRE), `paraFacturar` (PARA FACTURAR) y `cancelados` (estado CANCELADO). Son las 7 colas del dashboard interno de JK3, con `esperandoConfirmacion` por resultado y no por estado.

#### Scenario: Ticket recién creado
- **GIVEN** un ticket cuyo resultado actual es PARA REVISAR
- **WHEN** aparece en `buscar_tickets`
- **THEN** su `cola` es `"paraRevisar"`

#### Scenario: Resultado fuera de las colas
- **GIVEN** un ticket cuyo resultado actual es EN GESTIÓN
- **WHEN** aparece en `buscar_tickets`
- **THEN** su `cola` es `null`

#### Scenario: Facturado no está para facturar
- **GIVEN** un ticket cuyo resultado actual es FACTURADO
- **WHEN** se invoca `buscar_tickets` con `colas: ["paraFacturar"]`
- **THEN** ese ticket no aparece en el resultado

### Requirement: Umbral de presupuesto sin respuesta
Un ticket en PRESUPUESTO PENDIENTE APROBACIÓN MUST estar en la cola `presupuestoSinRespuesta` solo si su antigüedad supera el umbral, 10 días por defecto y configurable en el MCP. Con una antigüedad menor o igual, no está en ninguna cola.

#### Scenario: Presupuesto reciente sin cola
- **GIVEN** un ticket en PRESUPUESTO PENDIENTE APROBACIÓN cuyo último hito tiene 4 días
- **WHEN** aparece en `buscar_tickets`
- **THEN** su `cola` es `null`
- **AND** con 11 días de antigüedad su `cola` es `"presupuestoSinRespuesta"`

### Requirement: Antigüedad en el resultado actual
La antigüedad de un ticket en su cola o en su próxima acción MUST ser su `diasSinMovimiento`: días enteros desde la fecha del último hito de su historial, el mismo criterio que usan las colas de JK3. `antiguedadDias` y `antiguedadPromedioDias` MUST calcularse con ese mismo dato.

#### Scenario: Antigüedad igual a días sin movimiento
- **GIVEN** un ticket cuyo último hito es de hace 12 días
- **WHEN** aparece en `masAntiguos` de su cola y en `buscar_tickets`
- **THEN** su `antiguedadDias` es 12 y su `diasSinMovimiento` también es 12

### Requirement: Quién tiene la próxima acción
`proximaAccionDe` de un ticket abierto MUST ser `cliente` si su resultado actual es ESPERANDO INFORMACIÓN DEL CLIENTE, PRESUPUESTO PENDIENTE APROBACIÓN o ESPERANDO CONFIRMACIÓN DE CIERRE, y `equipo` con cualquier otro resultado, incluidos los resultados inactivos. En un ticket cerrado (estado con `FINALIZADO = 1`) MUST ser `null`.

#### Scenario: Esperando al cliente
- **GIVEN** un ticket en ESPERANDO CONFIRMACIÓN DE CIERRE
- **WHEN** aparece en `buscar_tickets`
- **THEN** su `proximaAccionDe` es `"cliente"`

#### Scenario: A facturar es del equipo
- **GIVEN** un ticket en PARA FACTURAR
- **WHEN** aparece en `buscar_tickets`
- **THEN** su `proximaAccionDe` es `"equipo"`

#### Scenario: Ticket cerrado
- **GIVEN** un ticket en FINALIZADO OK
- **WHEN** aparece en `buscar_tickets` con `soloAbiertos: false`
- **THEN** su `proximaAccionDe` es `null`

### Requirement: Cola y próxima acción en cada ticket
Cada elemento de `tickets` en `buscar_tickets` MUST traer, además de los campos del listado liviano, `cola` (una de las colas de trabajo, nullable) y `proximaAccionDe` (`equipo`, `cliente` o `null`).

#### Scenario: Tickets de un cliente con su próxima acción
- **WHEN** la administradora invoca `buscar_tickets` con `cliente: "TEPIC"`
- **THEN** cada elemento trae `estado`, `resultado`, `cola`, `proximaAccionDe`, `asignadoA` y `actualizadoEn`

### Requirement: Filtro por cola
`buscar_tickets` y `resumir_tickets` MUST aceptar `colas`: un arreglo de colas de trabajo, con OR entre valores y AND con los demás filtros. Con `colas` se ignora `soloAbiertos`, como con `estados`. Un valor fuera de las 7 colas MUST rechazarse con `PARAMETRO_INVALIDO`.

#### Scenario: Cancelados sin indicar soloAbiertos
- **WHEN** se invoca `buscar_tickets` con `colas: ["cancelados"]`
- **THEN** todos los elementos tienen `estado: "CANCELADO"`

#### Scenario: Dos colas a la vez
- **WHEN** se invoca `buscar_tickets` con `colas: ["paraRevisar", "paraAgendar"]`
- **THEN** todos los elementos tienen `cola` igual a `"paraRevisar"` o `"paraAgendar"`

#### Scenario: Cola inexistente
- **WHEN** se invoca `buscar_tickets` con `colas: ["urgentes"]`
- **THEN** la respuesta es un error con código `PARAMETRO_INVALIDO`

### Requirement: Lo más antiguo de cada cola
Al agrupar por `cola`, `resumir_tickets` MUST devolver un elemento por cada una de las 7 colas, también con `cantidad` 0, más uno con `clave: null` para los tickets sin cola. Cada elemento de una cola MUST traer `masAntiguos`: hasta 3 tickets `{ id, titulo, cliente, asignadoA, antiguedadDias }` ordenados por antigüedad descendente. El elemento con `clave: null` no trae `masAntiguos`.

#### Scenario: Arranque del día
- **WHEN** la administradora invoca `resumir_tickets` con `agruparPor: ["cola"]`
- **THEN** `porCola` tiene 8 elementos, uno por cola más el de `clave: null`
- **AND** cada cola con tickets trae en `masAntiguos` sus tickets más antiguos con número, cliente y antigüedad, sin necesidad de invocar `buscar_tickets`

#### Scenario: Cola vacía
- **GIVEN** que ningún ticket está en PARA AGENDAR
- **WHEN** se agrupa por `cola`
- **THEN** el elemento `paraAgendar` tiene `cantidad` 0, `antiguedadPromedioDias` `null` y `masAntiguos` vacío

#### Scenario: Suma de las colas igual al total
- **WHEN** se agrupa por `cola` con cualquier combinación de filtros
- **THEN** la suma de `cantidad` de `porCola` es igual a `total`
