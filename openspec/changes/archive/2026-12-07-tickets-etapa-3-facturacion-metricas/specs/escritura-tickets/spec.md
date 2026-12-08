# Spec Delta

## MODIFIED Requirements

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

## ADDED Requirements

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
