# Spec Delta

## ADDED Requirements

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
