# escritura-tickets Specification

## Purpose
Permite que un agente cree tickets y actúe sobre ellos en nombre de quien llama: mensajes al cliente, notas internas, próxima acción, asignación, cierre y vínculo con la factura, con las mismas reglas de negocio que la página de tickets de JK3.

## Requirements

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
`actualizar_ticket` MUST aceptar `proximaAccion` (por nombre), `asignarA` (persona por nombre) y `cerrar` (`{ motivo, cancelado? }`), y MUST exigir la capacidad `gestionarTicket` para cualquiera de ellos. Todos los cambios de una llamada MUST grabarse en una sola transacción. La respuesta MUST devolver el estado público, la próxima acción, `cola`, `proximaAccionDe` y el asignado resultantes.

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

#### Scenario: Sin capacidad de gestionar
- **GIVEN** un desarrollador sin la capacidad `gestionarTicket`
- **WHEN** invoca `actualizar_ticket` con `proximaAccion: "para agendar"`
- **THEN** la respuesta es un error con código `SIN_ACCESO` y el ticket no cambia

#### Scenario: Asignar a alguien que no es operador
- **GIVEN** un usuario de cliente de TEPIC llamado Lorena
- **WHEN** una administradora invoca `actualizar_ticket` con `asignarA: "Lorena"`
- **THEN** la respuesta es un error con código `PARAMETRO_INVALIDO` que indica que solo se puede asignar a un operador

#### Scenario: Gerencia de solo lectura
- **GIVEN** un usuario de gerencia sin ninguna marca de escritura
- **WHEN** invoca `actualizar_ticket` con `asignarA: "Gustavo"`
- **THEN** la respuesta es un error con código `SOLO_LECTURA`

### Requirement: Vincular una factura
La tool `vincular_factura` MUST recibir `ticketId` y el comprobante de la factura, exigir la capacidad `facturar` y dejar el ticket facturado. Si la factura no existe MUST responder `NO_ENCONTRADO`. Si es de otro cliente que el ticket MUST vincularla igual y devolver un aviso con los dos clientes, también al previsualizar.

#### Scenario: Factura vinculada
- **GIVEN** la facturista y el ticket 75420 a facturar
- **WHEN** invoca `vincular_factura` con una factura del mismo cliente
- **THEN** el ticket queda facturado y deja de figurar en la cola a facturar

#### Scenario: Factura de otro cliente
- **GIVEN** un ticket de ORGANIZACION MARTINEZ S.A. y una factura a OASIS NORTE SA
- **WHEN** se invoca `vincular_factura` con `previsualizar: true`
- **THEN** la respuesta trae un aviso `FACTURA_DE_OTRO_CLIENTE` con el cliente de la factura y el del ticket, y no se graba nada

#### Scenario: Factura de otro cliente confirmada
- **GIVEN** el mismo ticket y la misma factura
- **WHEN** se invoca `vincular_factura` sin `previsualizar`
- **THEN** la factura queda vinculada, el ticket queda facturado y la respuesta trae el mismo aviso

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

### Requirement: Próximas acciones válidas
`proximaAccion` MUST resolverse contra los resultados activos de ticket. MUST rechazar con `PARAMETRO_INVALIDO` un resultado de un estado cerrado (para cerrar se usa `cerrar`) y los resultados PARA FACTURAR y FACTURADO, que solo se alcanzan al cerrar y al vincular la factura. Un nombre con varios candidatos MUST responder `AMBIGUO` y uno sin candidatos, `NO_ENCONTRADO`.

#### Scenario: Próxima acción por nombre
- **WHEN** se invoca `actualizar_ticket` con `ticketId: 75496` y `proximaAccion: "para presupuestar"`
- **THEN** el resultado del ticket queda en PARA PRESUPUESTAR sin que el agente indique ningún código

#### Scenario: Cerrar con próxima acción
- **WHEN** se invoca con `proximaAccion: "finalizado ok"`
- **THEN** la respuesta es un error con código `PARAMETRO_INVALIDO` que indica usar `cerrar`

#### Scenario: Facturado a mano
- **WHEN** se invoca con `proximaAccion: "facturado"`
- **THEN** la respuesta es un error con código `PARAMETRO_INVALIDO` y el ticket no cambia

#### Scenario: Pasar a esperar al cliente
- **WHEN** una administradora invoca con `proximaAccion: "esperando confirmación de cierre"`
- **THEN** la respuesta trae `proximaAccionDe: "cliente"` y `cola: "esperandoConfirmacion"`

### Requirement: Cierre y cancelación
`cerrar` MUST exigir `motivo` no vacío. Sin `cancelado`, el ticket MUST quedar en PARA FACTURAR si tiene un presupuesto aprobado sin factura vinculada, y si no, en el resultado de cierre normal. Con `cancelado: true` MUST quedar CANCELADO, sin decidir facturación. En los dos casos los eventos del ticket MUST quedar realizados. `cerrar` MUST NOT combinarse con `proximaAccion`, y un ticket ya cerrado o en PARA FACTURAR MUST responder `PARAMETRO_INVALIDO`.

#### Scenario: Cierre con presupuesto aprobado sin factura
- **GIVEN** el ticket 75301 con un presupuesto aprobado y sin factura vinculada
- **WHEN** se invoca `actualizar_ticket` con `cerrar: { motivo: "lo confirmaron por WhatsApp" }`
- **THEN** la respuesta trae `resultado: "PARA FACTURAR"` y `cola: "paraFacturar"`

#### Scenario: Cliente desistió
- **GIVEN** un ticket con una visita agendada para el jueves
- **WHEN** se invoca con `cerrar: { motivo: "el cliente desistió", cancelado: true }`
- **THEN** el ticket queda en estado CANCELADO con ese motivo, `proximaAccionDe` es `null` y la visita queda realizada

#### Scenario: Cierre sin motivo
- **WHEN** se invoca con `cerrar: { motivo: "" }`
- **THEN** la respuesta es un error con código `PARAMETRO_INVALIDO` y el ticket no cambia

#### Scenario: Cerrar y cambiar la próxima acción a la vez
- **WHEN** se invoca con `cerrar` y `proximaAccion` en la misma llamada
- **THEN** la respuesta es un error con código `PARAMETRO_INVALIDO`

#### Scenario: Ticket ya cerrado
- **GIVEN** un ticket en FINALIZADO OK
- **WHEN** se invoca con `cerrar: { motivo: "duplicado" }`
- **THEN** la respuesta es un error con código `PARAMETRO_INVALIDO` y no se graba ningún hito

#### Scenario: Ticket ya cerrado para facturar
- **GIVEN** un ticket en PARA FACTURAR
- **WHEN** se invoca con `cerrar: { motivo: "resuelto" }`
- **THEN** la respuesta es un error con código `PARAMETRO_INVALIDO` que indica que el ticket ya está cerrado y pendiente de facturar

#### Scenario: Previsualizar un cierre
- **WHEN** se invoca con `cerrar: { motivo: "resuelto" }` y `previsualizar: true`
- **THEN** la respuesta trae el resultado con el que quedaría el ticket y `previsualizacion: true`, y el ticket sigue abierto

### Requirement: Identificar la factura
`vincular_factura` MUST aceptar el número de comprobante completo (por ejemplo `A-0002-00010208`) o sin la letra (`0002-00010208`). Solo MUST considerar comprobantes de tipo Factura no anulados; las órdenes de trabajo del registro de horas MUST NOT aceptarse. Si el número coincide con varias facturas MUST responder `AMBIGUO` con los candidatos.

#### Scenario: Número sin letra
- **GIVEN** una sola factura no anulada cuyo número termina en `0002-00010208`
- **WHEN** se invoca `vincular_factura` con `factura: "0002-00010208"`
- **THEN** se vincula esa factura

#### Scenario: Varias facturas con el mismo número
- **GIVEN** las facturas `A-0003-00012345` y `B-0003-00012345`
- **WHEN** se invoca `vincular_factura` con `factura: "0003-00012345"`
- **THEN** la respuesta es un error con código `AMBIGUO` cuyos candidatos traen comprobante, cliente, fecha e importe

#### Scenario: Orden de trabajo
- **WHEN** se invoca `vincular_factura` con el número de una orden de trabajo de horas
- **THEN** la respuesta es un error con código `NO_ENCONTRADO` que explica que no es una factura

### Requirement: Ticket que admite factura
`vincular_factura` MUST responder `PARAMETRO_INVALIDO` si el ticket ya está finalizado o si la factura ya está vinculada a ese ticket, y `NO_ENCONTRADO` si el ticket no existe o está fuera del alcance de la sesión.

#### Scenario: Ticket ya finalizado
- **GIVEN** un ticket finalizado
- **WHEN** se invoca `vincular_factura`
- **THEN** la respuesta es un error con código `PARAMETRO_INVALIDO` y no se vincula nada

#### Scenario: Factura repetida
- **GIVEN** un ticket que ya tiene vinculada la factura `A-0002-00010208`
- **WHEN** se invoca `vincular_factura` con esa factura
- **THEN** la respuesta es un error con código `PARAMETRO_INVALIDO`

### Requirement: Respuesta de la factura vinculada
La respuesta de `vincular_factura` MUST traer el ticket con su estado público, su resultado y su cola resultantes, y la factura con comprobante, cliente, fecha e importe, para que el agente lo confirme sin otra llamada.

#### Scenario: Confirmación de la facturista
- **WHEN** la facturista vincula una factura al ticket 75420
- **THEN** la respuesta trae el ticket con resultado FACTURADO y `cola: null`, y la factura con su cliente e importe

### Requirement: Vincular sin capacidad de facturar
Sin la capacidad `facturar`, `vincular_factura` MUST responder `SOLO_LECTURA` si la sesión no tiene ninguna capacidad de escritura y `SIN_ACCESO` en otro caso, sin grabar nada.

#### Scenario: Gerencia intenta facturar
- **GIVEN** un usuario de gerencia sin marcas de escritura
- **WHEN** invoca `vincular_factura`
- **THEN** la respuesta es un error con código `SOLO_LECTURA`

#### Scenario: Administradora sin permiso de facturar
- **GIVEN** una administradora con `gestionarTicket` y sin `facturar`
- **WHEN** invoca `vincular_factura`
- **THEN** la respuesta es un error con código `SIN_ACCESO`
