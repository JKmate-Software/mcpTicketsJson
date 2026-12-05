# Spec Delta

## Purpose

Permite que un agente cree y modifique tareas de desarrollo, registre su avance sin duplicar comentarios y corrija las horas propias, con la misma lógica de negocio que JK3 y devolviendo siempre el resultado grabado.

## ADDED Requirements

### Requirement: Crear una tarea
La tool `crear_tarea` MUST recibir `nombre`, `descripcion`, `desarrollador` (por nombre) y opcionalmente `ticketId`, `tipo`, `horasEstimadas` y `fechaCompromiso`, y exigir la capacidad `gestionarTareas`. MUST devolver la tarea creada con su número, sin otra consulta.

#### Scenario: Tarea vinculada a un ticket
- **GIVEN** un desarrollador interno con capacidad `gestionarTareas`
- **WHEN** invoca `crear_tarea` para Gustavo vinculada al ticket 74836
- **THEN** la tarea queda creada, asignada a Gustavo y vinculada al 74836, y la respuesta trae su `id`

#### Scenario: Externo con ticket de otro cliente
- **GIVEN** DEV-PGAONA, con alcance solo sobre FUTURO
- **WHEN** invoca `crear_tarea` vinculada a un ticket de otro cliente
- **THEN** la respuesta es un error con código `SIN_ACCESO` y no se crea ninguna tarea

### Requirement: Textos sin pérdida de caracteres
Los textos que graban las escrituras MUST conservar exactamente los caracteres recibidos. Si un carácter no puede guardarse, la escritura MUST fallar con `PARAMETRO_INVALIDO` indicando cuáles; MUST NOT reemplazarlo en silencio.

#### Scenario: Flecha y comillas tipográficas
- **WHEN** se invoca `crear_tarea` con la descripción `Mover “Total” → pie`
- **THEN** al obtener la tarea, la descripción es exactamente `Mover “Total” → pie`, o la creación falló con `PARAMETRO_INVALIDO` nombrando los caracteres

### Requirement: Modificación parcial de una tarea
La tool `modificar_tarea` MUST recibir `tareaId` y solo los campos a cambiar (`nombre`, `descripcion`, `desarrollador`, `tipo`, `horasEstimadas`, `fechaCompromiso`, `estado`, `columnaTablero`). Los campos no enviados MUST quedar como estaban. MUST devolver la tarea resultante, incluida la columna real del tablero.

#### Scenario: Solo la fecha de compromiso
- **GIVEN** una tarea con descripción, horas estimadas y desarrollador cargados
- **WHEN** se invoca `modificar_tarea` solo con `fechaCompromiso`
- **THEN** cambia la fecha de compromiso, el resto de los campos queda igual y la respuesta trae el valor nuevo

#### Scenario: Mover en el tablero
- **WHEN** se invoca `modificar_tarea` con `columnaTablero: "en curso"`
- **THEN** la respuesta informa la columna en la que quedó la tarea

### Requirement: Registrar el avance de una tarea
La tool `registrar_avance_tarea` MUST recibir `tareaId`, `comentario` y opcionalmente `estado` y `mensajeAlCliente`, y grabar todo en una sola transacción. Si la tarea ya tiene un comentario con el mismo texto MUST NOT duplicarlo e informar que ya existía. MUST devolver el identificador del comentario, el estado final y, si hubo, el del mensaje.

#### Scenario: Comentario de inicio repetido
- **GIVEN** una tarea que ya tiene el comentario de inicio del change "agregar-x"
- **WHEN** se invoca `registrar_avance_tarea` con el mismo comentario
- **THEN** no se agrega otro comentario y la respuesta indica `yaExistia: true` con el identificador del existente

#### Scenario: Cierre del trabajo
- **WHEN** se invoca `registrar_avance_tarea` con comentario de cierre, `estado: "terminada"` y `mensajeAlCliente`
- **THEN** la tarea queda terminada con el comentario, el ticket recibe el mensaje y la respuesta informa los tres resultados

### Requirement: Corregir horas propias
La tool `corregir_horas` MUST recibir el registro de horas y su nuevo inicio y fin, y MUST permitir corregir solo registros del desarrollador de la sesión. MUST devolver el registro resultante.

#### Scenario: Corrección propia
- **WHEN** un desarrollador corrige un registro suyo para que quede de 9 a 13
- **THEN** el registro queda de 9 a 13 y la respuesta lo confirma

#### Scenario: Registro de otro
- **WHEN** un desarrollador intenta corregir un registro de otro desarrollador
- **THEN** la respuesta es un error con código `SIN_ACCESO` y el registro no cambia
