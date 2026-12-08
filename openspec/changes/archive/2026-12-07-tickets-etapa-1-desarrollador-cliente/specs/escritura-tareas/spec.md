# Spec Delta

## ADDED Requirements

### Requirement: Mensaje al cliente desde el avance
El `mensajeAlCliente` de `registrar_avance_tarea` MUST exigir que la tarea esté vinculada a un ticket y que la sesión tenga la capacidad `mensajeAlCliente`. Si falta alguna de las dos, la llamada MUST fallar entera, sin grabar el comentario ni el estado: `PARAMETRO_INVALIDO` si la tarea no tiene ticket y `SIN_ACCESO` si falta la capacidad.

#### Scenario: Tarea sin ticket
- **GIVEN** una tarea interna sin ticket vinculado
- **WHEN** se invoca `registrar_avance_tarea` con `comentario` y `mensajeAlCliente`
- **THEN** la respuesta es un error con código `PARAMETRO_INVALIDO` que explica que la tarea no tiene ticket
- **AND** la tarea no recibe el comentario

#### Scenario: Sin capacidad de mensajes
- **GIVEN** una sesión con `gestionarTareas` y sin `mensajeAlCliente`
- **WHEN** invoca `registrar_avance_tarea` con `comentario` y `mensajeAlCliente`
- **THEN** la respuesta es un error con código `SIN_ACCESO` y no se graba nada

### Requirement: Estados de tarea aceptados en las escrituras
`modificar_tarea` y `registrar_avance_tarea` MUST aceptar en `estado` solo los estados válidos de tarea de `buscar_tareas`. Un estado fuera de esa lista MUST responder `PARAMETRO_INVALIDO` con la lista de estados válidos en el mensaje.

#### Scenario: Estado inexistente
- **WHEN** se invoca `modificar_tarea` con `estado: "TERMINADA"`
- **THEN** la respuesta es un error con código `PARAMETRO_INVALIDO` cuyo mensaje lista los estados válidos
- **AND** la tarea no cambia

### Requirement: Mover una tarea en el tablero
Las columnas del tablero MUST corresponder a los estados de la tarea. `modificar_tarea` con `columnaTablero` (por nombre, resuelto según `resolucion-nombres`) MUST cambiar el estado y MAY recibir `posicion` (entero desde 0) dentro de la columna. La respuesta MUST informar el estado en el que quedó, que puede diferir del pedido cuando JK3 lo fuerza; por ejemplo, una tarea con avance del 100 % queda `FINALIZADA`.

#### Scenario: Pasar a en curso
- **GIVEN** la tarea 6892 en `POR INICIAR`
- **WHEN** se invoca `modificar_tarea` con `columnaTablero: "en curso"`
- **THEN** la tarea queda en `INICIADA` y la respuesta informa `estado: "INICIADA"`

#### Scenario: Estado forzado por el avance
- **GIVEN** una tarea con avance registrado del 100 %
- **WHEN** se invoca `modificar_tarea` con `columnaTablero: "en curso"`
- **THEN** la respuesta informa el estado efectivo `FINALIZADA`

## MODIFIED Requirements

### Requirement: Crear una tarea
La tool `crear_tarea` MUST recibir `nombre` y `descripcion`, y opcionalmente `desarrollador` (id, nombre o `"yo"`; por defecto `"yo"`), `ticketId`, `tipo`, `horasEstimadas` y `fechaCompromiso`, y exigir la capacidad `gestionarTareas`. MUST devolver la tarea creada con su número, sin otra consulta.

#### Scenario: Tarea vinculada a un ticket
- **GIVEN** un desarrollador interno con capacidad `gestionarTareas`
- **WHEN** invoca `crear_tarea` para Gustavo vinculada al ticket 74836
- **THEN** la tarea queda creada, asignada a Gustavo y vinculada al 74836, y la respuesta trae su `id`

#### Scenario: Externo con ticket de otro cliente
- **GIVEN** DEV-PGAONA, con alcance solo sobre FUTURO
- **WHEN** invoca `crear_tarea` vinculada a un ticket de otro cliente
- **THEN** la respuesta es un error con código `SIN_ACCESO` y no se crea ninguna tarea

#### Scenario: Tarea para mí por defecto
- **GIVEN** una sesión cuyo desarrollador asociado es 100936
- **WHEN** invoca `crear_tarea` sin `desarrollador`
- **THEN** la tarea queda asignada al desarrollador 100936

#### Scenario: Ticket inexistente
- **WHEN** se invoca `crear_tarea` con un `ticketId` que no existe
- **THEN** la respuesta es un error con código `NO_ENCONTRADO` con `detalle.entidad: "ticket"` y no se crea ninguna tarea

### Requirement: Registrar el avance de una tarea
La tool `registrar_avance_tarea` MUST recibir `tareaId`, `comentario` y opcionalmente `estado` y `mensajeAlCliente`, y grabar todo en una sola transacción. Si la tarea ya tiene un comentario con el mismo texto MUST NOT duplicarlo e informar que ya existía. MUST devolver el identificador del comentario, el estado final y, si hubo, el del mensaje.

#### Scenario: Comentario de inicio repetido
- **GIVEN** una tarea que ya tiene el comentario de inicio del change "agregar-x"
- **WHEN** se invoca `registrar_avance_tarea` con el mismo comentario
- **THEN** no se agrega otro comentario y la respuesta indica `yaExistia: true` con el identificador del existente

#### Scenario: Cierre del trabajo
- **WHEN** se invoca `registrar_avance_tarea` con comentario de cierre, `estado: "FINALIZADA"` y `mensajeAlCliente`
- **THEN** la tarea queda finalizada con el comentario, el ticket recibe el mensaje visible para el cliente y la respuesta informa los tres resultados

#### Scenario: Cierre previsualizado
- **WHEN** se invoca `registrar_avance_tarea` con comentario de cierre, `estado: "FINALIZADA"`, `mensajeAlCliente` y `previsualizar: true`
- **THEN** la respuesta trae el comentario, el estado y el texto exacto del mensaje con su ticket destinatario
- **AND** ni la tarea ni el ticket cambian
