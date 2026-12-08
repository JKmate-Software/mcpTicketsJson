# Spec Delta

## MODIFIED Requirements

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

## ADDED Requirements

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
