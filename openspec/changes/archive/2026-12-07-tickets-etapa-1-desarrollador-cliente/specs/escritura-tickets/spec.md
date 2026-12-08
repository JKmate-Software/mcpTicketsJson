# Spec Delta

## ADDED Requirements

### Requirement: Largo máximo de los mensajes
`actualizar_ticket` MUST rechazar con `PARAMETRO_INVALIDO` un `mensajeAlCliente` o una `notaInterna` de más de 3000 caracteres, sin grabar ninguno de los dos, e indicar el máximo en el mensaje. `crear_ticket` MUST aplicar el mismo máximo al `pedido`.

#### Scenario: Mensaje demasiado largo
- **WHEN** se invoca `actualizar_ticket` con un `mensajeAlCliente` de 3500 caracteres y una `notaInterna` corta
- **THEN** la respuesta es un error con código `PARAMETRO_INVALIDO` que indica el máximo de 3000 caracteres
- **AND** el ticket no recibe ningún mensaje

### Requirement: Actualización sin cambios
`actualizar_ticket` MUST exigir al menos un cambio. Una llamada sin ninguno MUST responder `PARAMETRO_INVALIDO` y no grabar nada.

#### Scenario: Solo el número de ticket
- **WHEN** se invoca `actualizar_ticket` solo con `ticketId`
- **THEN** la respuesta es un error con código `PARAMETRO_INVALIDO`

## MODIFIED Requirements

### Requirement: Crear un ticket
La tool `crear_ticket` MUST recibir `titulo` y `pedido` (texto del primer mensaje), y opcionalmente `cliente` (id o nombre) y `sistema`. Crea el ticket como nuevo y sin asignar. Un usuario de cliente MUST NOT poder indicar un cliente fuera de su empresa; si no lo indica, el ticket MUST quedar para su empresa. Un usuario interno o un desarrollador de cliente MUST indicar `cliente`, dentro de su alcance. MUST devolver el ticket creado con su número, estado público y próxima acción.

#### Scenario: Cliente crea un ticket
- **GIVEN** un usuario de cliente de la empresa TEPIC
- **WHEN** invoca `crear_ticket` con título y pedido
- **THEN** el ticket queda creado para TEPIC como nuevo y la respuesta informa su número

#### Scenario: Pedido vacío
- **WHEN** se invoca `crear_ticket` con `pedido` vacío
- **THEN** la respuesta es un error con código `PARAMETRO_INVALIDO` y no se crea ningún ticket

#### Scenario: Cliente indica otra empresa
- **GIVEN** un usuario de cliente de la empresa TEPIC
- **WHEN** invoca `crear_ticket` con `cliente: "FUTURO"`
- **THEN** la respuesta es un error con código `NO_ENCONTRADO` y no se crea ningún ticket

#### Scenario: Interno sin cliente
- **GIVEN** un usuario interno
- **WHEN** invoca `crear_ticket` sin `cliente`
- **THEN** la respuesta es un error con código `PARAMETRO_INVALIDO` que pide indicar el cliente

#### Scenario: Interno con cliente por nombre
- **GIVEN** un usuario interno y un único cliente que coincide con "TEPIC"
- **WHEN** invoca `crear_ticket` con `cliente: "TEPIC"`, título y pedido
- **THEN** el ticket queda creado para TEPIC y la respuesta informa el cliente como `{ id, nombre }`
