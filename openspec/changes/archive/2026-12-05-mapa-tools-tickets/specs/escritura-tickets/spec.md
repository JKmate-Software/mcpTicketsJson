# Spec Delta

## Purpose

Permite que un agente cree tickets y actúe sobre ellos en nombre de quien llama: mensajes al cliente, notas internas, próxima acción, asignación, cierre y vínculo con la factura, con las mismas reglas de negocio que la página de tickets de JK3.

## ADDED Requirements

### Requirement: Crear un ticket
La tool `crear_ticket` MUST recibir `titulo` y `pedido` (texto del primer mensaje) y crear el ticket para el cliente de la sesión, como nuevo y sin asignar. Un usuario de cliente MUST NOT poder indicar otro cliente. MUST devolver el ticket creado con su número, estado público y próxima acción.

#### Scenario: Cliente crea un ticket
- **GIVEN** un usuario de cliente de la empresa TEPIC
- **WHEN** invoca `crear_ticket` con título y pedido
- **THEN** el ticket queda creado para TEPIC como nuevo y la respuesta informa su número

#### Scenario: Pedido vacío
- **WHEN** se invoca `crear_ticket` con `pedido` vacío
- **THEN** la respuesta es un error con código `PARAMETRO_INVALIDO` y no se crea ningún ticket

### Requirement: Mensaje al cliente y nota interna
La tool `actualizar_ticket` MUST aceptar `mensajeAlCliente` (visible para el cliente) y `notaInterna` (no visible), por separado o juntos en la misma llamada. Cada mensaje MUST quedar firmado por el usuario de la sesión. La respuesta MUST devolver el identificador de cada mensaje creado y distinguir cuál es cuál.

#### Scenario: Mensaje y nota en una llamada
- **GIVEN** una administradora con capacidad `mensajeAlCliente`
- **WHEN** invoca `actualizar_ticket` con `mensajeAlCliente` y `notaInterna`
- **THEN** el ticket recibe un mensaje visible y una nota no visible, y la respuesta trae `mensajeAlClienteId` y `notaInternaId`

#### Scenario: Autoría sin indicar usuario
- **GIVEN** una administradora que deja una nota interna sin indicar ningún usuario
- **WHEN** se obtiene el contexto del ticket
- **THEN** el autor de la nota es la administradora

#### Scenario: Cliente responde su ticket
- **GIVEN** un usuario de cliente y un ticket de su empresa
- **WHEN** invoca `actualizar_ticket` con `mensajeAlCliente`
- **THEN** el ticket recibe el mensaje firmado por el usuario y no cambian el estado, la prioridad ni la asignación

#### Scenario: Cliente intenta dejar una nota interna
- **GIVEN** un usuario de cliente
- **WHEN** invoca `actualizar_ticket` con `notaInterna`
- **THEN** la respuesta es un error con código `SIN_ACCESO` y no se graba ningún mensaje

### Requirement: Próxima acción, asignación y cierre
`actualizar_ticket` MUST aceptar `proximaAccion` (por nombre), `asignarA` (persona por nombre) y `cerrar` (`{ motivo }`), y MUST exigir la capacidad `gestionarTicket` para cualquiera de ellos. Todos los cambios de una llamada MUST grabarse en una sola transacción. La respuesta MUST devolver el estado público, la próxima acción y el asignado resultantes.

#### Scenario: Derivar y asignar
- **GIVEN** una administradora con capacidad `gestionarTicket`
- **WHEN** invoca `actualizar_ticket` con `proximaAccion: "para presupuestar"` y `asignarA: "Gustavo"`
- **THEN** el ticket queda para presupuestar y asignado a Gustavo, y la respuesta trae el estado público y la próxima acción resultantes

#### Scenario: Cierre con motivo
- **WHEN** una administradora invoca `actualizar_ticket` con `cerrar: { motivo: "resuelto por teléfono" }`
- **THEN** el ticket queda cerrado con ese motivo y la respuesta informa si quedó finalizado o a facturar

#### Scenario: Falla parcial
- **GIVEN** una llamada con `notaInterna` y `asignarA` a una persona inexistente
- **WHEN** se invoca `actualizar_ticket`
- **THEN** la respuesta es un error con código `NO_ENCONTRADO` y tampoco se graba la nota

### Requirement: Vincular una factura
La tool `vincular_factura` MUST recibir `ticketId` y el comprobante de la factura, exigir la capacidad `facturar` y dejar el ticket facturado. Si la factura no existe MUST responder `NO_ENCONTRADO`; si es de otro cliente que el ticket, `PARAMETRO_INVALIDO` con el motivo.

#### Scenario: Factura vinculada
- **GIVEN** la facturista y el ticket 75420 a facturar
- **WHEN** invoca `vincular_factura` con una factura del mismo cliente
- **THEN** el ticket queda facturado y deja de figurar en la cola a facturar

#### Scenario: Factura de otro cliente
- **WHEN** se invoca `vincular_factura` con una factura de otro cliente
- **THEN** la respuesta es un error con código `PARAMETRO_INVALIDO` que explica que la factura es de otro cliente
