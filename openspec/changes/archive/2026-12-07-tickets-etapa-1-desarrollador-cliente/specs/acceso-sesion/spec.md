# Spec Delta

## ADDED Requirements

### Requirement: Gestionar tareas exige un desarrollador asociado
La capacidad `gestionarTareas` MUST otorgarse solo si el usuario de la sesión tiene la marca de crear tareas y un desarrollador asociado. Una escritura de tareas de una sesión sin desarrollador MUST responder `SIN_ACCESO` con un mensaje que diga que el usuario no tiene un desarrollador asociado.

#### Scenario: Usuario con marca y sin desarrollador
- **GIVEN** un usuario interno con la marca de crear tareas y sin desarrollador asociado
- **WHEN** invoca `crear_tarea`
- **THEN** la respuesta es un error con código `SIN_ACCESO` cuyo mensaje explica que no tiene un desarrollador asociado
- **AND** no se crea ninguna tarea

#### Scenario: Usuario con marca y desarrollador
- **GIVEN** un usuario interno con la marca de crear tareas y el desarrollador 100936
- **WHEN** invoca `crear_tarea` con datos válidos
- **THEN** la tarea se crea sin error de permisos

### Requirement: Una sola definición de perfil y alcance
Todas las tools de tickets MUST obtener el perfil, las capacidades y el alcance por cliente de una única definición en la base. Para una misma sesión y un mismo dato, la lectura y la escritura MUST coincidir: si una tool no deja ver un ticket o una tarea, ninguna otra tool MUST dejar leerlo ni escribir sobre él.

#### Scenario: Ticket fuera del alcance en lectura y escritura
- **GIVEN** DEV-PGAONA, con alcance solo sobre FUTURO, y un ticket de TEPIC
- **WHEN** invoca `obtener_contexto_ticket`, `actualizar_ticket` con `mensajeAlCliente` y `crear_tarea` vinculada a ese ticket
- **THEN** las tres respuestas son errores con código `SIN_ACCESO`
- **AND** ninguna revela el título, el estado ni el cliente del ticket

#### Scenario: Ticket dentro del alcance
- **GIVEN** DEV-PGAONA y un ticket de FUTURO
- **WHEN** invoca `buscar_tickets` y `obtener_contexto_ticket` para ese ticket
- **THEN** el ticket aparece en el listado y su contexto se devuelve sin error
