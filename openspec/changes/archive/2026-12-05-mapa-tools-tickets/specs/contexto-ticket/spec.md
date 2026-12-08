# Spec Delta

## MODIFIED Requirements

### Requirement: Historial compacto
Cada elemento de `historial` MUST contener: `id`, `fecha`, `tipo` (`MENSAJE`, `ASIGNACION`, `CAMBIO_ESTADO`, `CAMBIO_PRIORIDAD` o `CAMBIO_TIPO_SISTEMA`), `autor` (persona), `texto`, `esDelCliente`, `visibleCliente` y `adjuntos` (cantidad). Solo cuando aplican, MAY incluir `destinatario` (persona), `respondeA` (id de mensaje), `evento` y `resultado`; cuando no aplican MUST omitirse.

- `texto` MUST salir del mensaje (su versión editada, si existe), convertido de HTML a texto plano.
- `evento` MUST ser el texto del hito de sistema y MUST aparecer solo cuando `tipo` no es `MENSAJE`.
- `resultado` (subestado del ticket) MUST aparecer en el primer movimiento y en cada movimiento donde cambia respecto del anterior, y en ningún otro.
- MUST NOT incluirse un indicador separado de hito de sistema: `tipo` ya lo expresa.
- Los mensajes eliminados MUST excluirse.
- Qué movimientos se incluyen MUST depender del perfil de la sesión (ver "Visibilidad según el perfil de la sesión"), no de un parámetro. La tool MUST NOT aceptar `soloVisibleCliente`.

#### Scenario: Mensaje de cliente compacto
- **GIVEN** el primer mensaje del ticket #74836, escrito por el cliente
- **WHEN** se obtiene el contexto
- **THEN** el primer elemento del historial tiene `tipo: "MENSAJE"`, `esDelCliente: true`, `resultado: "INICIADO"` y un único campo de fecha
- **AND** no tiene `evento` ni campos de categoría, origen o color

#### Scenario: Hito de sistema con evento y texto
- **GIVEN** el hito de asignación del ticket #74836, cuyo mensaje es "Prioridad cambiada a CRITICA" y cuyo texto de hito es "Ticket asignado a ANDRES JKMT"
- **WHEN** se obtiene el contexto
- **THEN** ese elemento tiene `tipo: "ASIGNACION"`, `evento: "Ticket asignado a ANDRES JKMT"` y `texto: "Prioridad cambiada a CRITICA"`

#### Scenario: Resultado solo cuando cambia
- **GIVEN** el ticket #74836, cuyos 4 primeros movimientos tienen resultado INICIADO y el quinto AGENDADO
- **WHEN** se obtiene el contexto
- **THEN** solo el primer y el quinto elemento del historial tienen `resultado`, con valores `"INICIADO"` y `"AGENDADO"`

#### Scenario: Mensaje con HTML
- **GIVEN** un mensaje guardado como `<p>Necesitamos una alerta</p>`
- **WHEN** se obtiene el contexto
- **THEN** su `texto` es `"Necesitamos una alerta"`, sin etiquetas

#### Scenario: Solo lo visible para el cliente
- **GIVEN** una sesión de usuario de cliente y un ticket de su empresa
- **WHEN** se invoca `obtener_contexto_ticket`
- **THEN** todos los elementos de `historial` tienen `visibleCliente: true`

#### Scenario: Parámetro de visibilidad rechazado
- **WHEN** se invoca `obtener_contexto_ticket` con `soloVisibleCliente: true`
- **THEN** la respuesta es un error con código `PARAMETRO_INVALIDO`

### Requirement: Tareas, agendas, presupuestos y adjuntos del ticket
- `tareas` MUST usar la misma forma de elemento que `buscar_tareas`, incluir además la `descripcion` y traer todas las tareas del ticket, también las terminadas y archivadas.
- `agendas` MUST contener solo `id`, `inicio`, `fin`, `todoElDia`, `realizada` y `usuario` (persona). MUST NOT incluir la descripción ni el título del evento, porque repiten datos del ticket.
- `presupuestos` MUST contener `comprobante` (número de comprobante, string), `fecha` (fecha sin hora), `estado` (`PENDIENTE`, `APROBADO` o `RECHAZADO`), `importe` (número, no texto formateado) y `aprobadoEn` (nullable). Los comprobantes anulados MUST excluirse.
- `adjuntos` MUST contener `id`, `nombre`, `url`, `mensajeId`, `fecha` y `tipoContenido`. Si el nombre registrado está vacío, `nombre` MUST ser el nombre de archivo de la ruta. Por defecto MUST NOT incluir el contenido del archivo.
- Con `incluirContenidoAdjuntos: true`, la respuesta MUST agregar el contenido de los adjuntos de imagen y de texto que el agente pueda leer sin descargarlos a mano, hasta un tamaño máximo configurable; los que no entren MUST quedar solo con metadatos y marcados con `contenidoOmitido: true`.

#### Scenario: Adjuntos solo como lista
- **GIVEN** el ticket #74836, con un mensaje que tiene 2 adjuntos sin nombre registrado
- **WHEN** se obtiene el contexto sin `incluirContenidoAdjuntos`
- **THEN** `adjuntos` tiene 2 elementos con `mensajeId: 17303`, cada uno con `url` y con `nombre` igual al nombre de archivo de su ruta
- **AND** ningún elemento contiene el contenido binario ni base64 del archivo

#### Scenario: Capturas visibles para el agente
- **GIVEN** un ticket con una captura de pantalla adjunta
- **WHEN** se invoca `obtener_contexto_ticket` con `incluirContenidoAdjuntos: true`
- **THEN** la respuesta incluye la imagen de la captura en un formato que el cliente MCP le pasa al modelo

#### Scenario: Adjunto demasiado grande
- **GIVEN** un adjunto que supera el tamaño máximo configurado
- **WHEN** se invoca con `incluirContenidoAdjuntos: true`
- **THEN** ese adjunto aparece con sus metadatos y `contenidoOmitido: true`

#### Scenario: Tareas terminadas incluidas
- **GIVEN** el ticket 75480, con una tarea terminada y una en curso
- **WHEN** un usuario interno obtiene su contexto
- **THEN** `tareas` tiene las dos

#### Scenario: Agenda sin datos repetidos
- **WHEN** se obtiene el contexto del ticket #74836
- **THEN** el elemento de `agendas` tiene `id: 156` y no tiene descripción ni título

#### Scenario: Importe numérico
- **GIVEN** el ticket #74619, con un presupuesto aprobado de $ 121,00
- **WHEN** se obtiene el contexto
- **THEN** el elemento de `presupuestos` tiene `estado: "APROBADO"` e `importe: 121`

## REMOVED Requirements

### Requirement: Visibilidad según el usuario de la sesión
**Reason**: La v2 deja de copiar la regla de la v1 (cualquier usuario ve cualquier ticket). Con perfiles externos, la visibilidad la decide la base según el perfil y el alcance de la sesión.
**Migration**: Reemplazado por el requirement "Visibilidad según el perfil de la sesión" de esta misma capacidad y por `acceso-sesion`.

## ADDED Requirements

### Requirement: Visibilidad según el perfil de la sesión
Un usuario interno MUST ver el contexto completo de cualquier ticket. Un desarrollador de cliente MUST verlo completo solo para tickets de su alcance. Un usuario de cliente MUST recibir solo los movimientos con `visibleCliente: true`, `tareas` vacío y solo agendas visibles para el cliente, y solo de tickets de su empresa. Fuera del alcance MUST responder `SIN_ACCESO` sin revelar título, estado ni cliente.

#### Scenario: Interno con notas internas
- **GIVEN** un usuario interno y el ticket 75218, que tiene notas internas
- **WHEN** invoca `obtener_contexto_ticket`
- **THEN** `historial` incluye las notas internas

#### Scenario: Cliente sin notas internas ni tareas
- **GIVEN** un usuario de cliente y un ticket de su empresa con notas internas y tareas
- **WHEN** invoca `obtener_contexto_ticket`
- **THEN** todos los elementos de `historial` tienen `visibleCliente: true` y `tareas` es un arreglo vacío

#### Scenario: Cliente pide un ticket ajeno
- **GIVEN** un usuario de cliente y un ticket de otra empresa
- **WHEN** invoca `obtener_contexto_ticket` con ese número
- **THEN** la respuesta es un error con código `SIN_ACCESO` cuyo mensaje y detalle no contienen el título, el estado ni el cliente del ticket

#### Scenario: Ticket inexistente
- **WHEN** se invoca `obtener_contexto_ticket` con un número que no existe
- **THEN** la respuesta es un error con código `NO_ENCONTRADO`, no un objeto con campos en nulo
