# acceso-sesion Specification

## Purpose
Define quién llama a las tools de tickets, con qué perfil y qué puede hacer: la identidad sale de la sesión, el perfil y las capacidades salen de las marcas de usuario y de desarrollador, y la base rechaza lo que la sesión no puede ver o hacer.

## Requirements

### Requirement: Identidad tomada de la sesión de base
Toda consulta y escritura de las tools de tickets MUST resolver al usuario que llama desde la sesión de la conexión a la base, cargada por el servidor a partir de la identidad de `contrato-tools`. Ninguna operación de base que alimenta una tool MUST recibir el usuario que llama como parámetro.

#### Scenario: Misma tool, dos usuarios
- **GIVEN** el transporte HTTP y dos usuarios con tokens propios, uno interno y uno usuario de cliente
- **WHEN** los dos invocan `buscar_tickets` sin filtros
- **THEN** cada uno recibe solo los tickets que su propia sesión puede ver

#### Scenario: Sesión sin usuario
- **GIVEN** una conexión a la base sin usuario cargado en la sesión
- **WHEN** se ejecuta cualquier operación de una tool de tickets
- **THEN** la respuesta es un error con código `NO_AUTORIZADO` y no devuelve datos

### Requirement: Perfil de la sesión
La sesión MUST tener uno de tres perfiles: interno, desarrollador de cliente o usuario de cliente. El perfil MUST salir de los datos del usuario en JK3, no de un parámetro ni de la configuración del MCP.

#### Scenario: Usuario de cliente
- **GIVEN** un usuario vinculado a un cliente y sin desarrollador asociado
- **WHEN** invoca cualquier tool
- **THEN** la tool lo trata como usuario de cliente

#### Scenario: Desarrollador externo
- **GIVEN** DEV-PGAONA, desarrollador de un equipo externo del cliente FUTURO
- **WHEN** invoca cualquier tool
- **THEN** la tool lo trata como desarrollador de cliente

### Requirement: Alcance por cliente de los perfiles externos
Un desarrollador de cliente MUST ver solo los tickets, tareas y personas de los clientes de sus equipos externos. Un usuario de cliente MUST ver solo los tickets de su empresa. El perfil interno MUST NOT tener restricción de cliente.

#### Scenario: Externo pide tareas de un compañero
- **GIVEN** DEV-PGAONA y Gabriela Ojeda en el mismo equipo externo de FUTURO
- **WHEN** DEV-PGAONA invoca `buscar_tareas` con el desarrollador "Gabriela Ojeda"
- **THEN** la respuesta lista las tareas abiertas de Gabriela Ojeda

#### Scenario: Externo pide tareas de otra empresa
- **GIVEN** DEV-PGAONA y un desarrollador de otra empresa
- **WHEN** DEV-PGAONA invoca `buscar_tareas` filtrando por ese desarrollador
- **THEN** la respuesta es un error con código `SIN_ACCESO` y no muestra ninguna tarea

### Requirement: Capacidades que se suman
Cada marca del usuario o del desarrollador MUST habilitar un conjunto de capacidades, y las capacidades de una sesión MUST ser la unión de las de sus marcas. Las capacidades son: `verTickets`, `gestionarTareas`, `mensajeAlCliente`, `gestionarTicket`, `facturar` y `verMetricasDeOtros`. Ninguna marca MUST quitar capacidades que otra otorga.

#### Scenario: Desarrollador que también es administrador
- **GIVEN** un usuario con las marcas de crear tareas y de administrador
- **WHEN** invoca `crear_tarea` y `metricas_tareas` por equipo
- **THEN** las dos invocaciones se ejecutan sin error de permisos

#### Scenario: Gerencia sin marcas de escritura
- **GIVEN** un usuario interno con marca de administrador y ninguna marca de escritura
- **WHEN** invoca cualquier tool de escritura
- **THEN** la respuesta es un error con código `SOLO_LECTURA`

### Requirement: Rechazo de escrituras sin capacidad
Toda escritura MUST validar en la base la capacidad que exige antes de grabar. Si la sesión no la tiene MUST responder `SOLO_LECTURA` cuando la sesión no tiene ninguna capacidad de escritura, y `SIN_ACCESO` cuando tiene otras. El mensaje MUST decir quién puede hacer esa acción.

#### Scenario: Cliente intenta cambiar la prioridad
- **GIVEN** un usuario de cliente
- **WHEN** invoca `actualizar_ticket` para cambiar la prioridad de un ticket de su empresa
- **THEN** la respuesta es un error con código `SIN_ACCESO` que explica que eso lo gestiona el equipo
- **AND** la prioridad y la asignación del ticket no cambian

#### Scenario: Gerencia pide cerrar tickets
- **GIVEN** un usuario de gerencia sin marcas de escritura
- **WHEN** invoca `actualizar_ticket` para cerrar un ticket
- **THEN** la respuesta es un error con código `SOLO_LECTURA` que explica que es una acción de la administradora
- **AND** el ticket no se cierra

### Requirement: Líder de equipo
Una persona MUST considerarse líder de un equipo solo si figura como líder de ese equipo en el modelo de `equipos-desarrolladores`. Un líder MUST ver las métricas de los integrantes de los equipos que lidera; si el equipo es externo, limitadas al cliente del equipo.

#### Scenario: Líder ve a su equipo
- **GIVEN** un líder cuyo equipo incluye a Gustavo
- **WHEN** invoca `metricas_tareas` para Gustavo
- **THEN** la respuesta trae las métricas de Gustavo

#### Scenario: Desarrollador pide métricas de otro
- **GIVEN** un desarrollador que no lidera ningún equipo y no es administrador
- **WHEN** invoca `metricas_tareas` para Gustavo
- **THEN** la respuesta es un error con código `SIN_ACCESO` que explica que solo el líder de equipo y gerencia las ven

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
