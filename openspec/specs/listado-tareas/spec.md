# listado-tareas Specification

## Purpose

Permite que un agente liste tareas (asignaciones de desarrollo) filtrando por desarrollador, responsable, ticket y estado con una sola tool. Reemplaza a las dos tools de tareas de la v1, que no filtran por ticket.

## Requirements

### Requirement: Listado liviano de tareas
La tool `buscar_tareas` (antes `listar_tareas`) MUST devolver `tareas`, donde cada elemento contiene: `id`, `nombre`, `estado`, `prioridad` (entero, nullable), `tipo` (`{ id, nombre }`, nullable), `ticketId` (entero, nullable), `desarrollador` (persona, nullable), `responsable` (persona, nullable), `horasEstimadas` (entero, nullable), `fechaCompromiso` (fecha, nullable), `fechaFin` (fecha-hora, nullable), `vencida` (booleano), `diasSinMovimiento` (entero) y `creadaEn`. Por defecto MUST NOT incluir la descripción.

En `desarrollador` y `responsable`, el `id` MUST ser el código de desarrollador. El `nombre` MUST ser el `USUARIOS.NOMBRE` del usuario vinculado a ese desarrollador; si tiene más de uno, el que no tiene alias `DEV-*`; si no tiene usuario, el nombre de `DESARROLLADORES`. El listado MUST NOT restringirse a los desarrolladores que administra el usuario de la sesión, pero MUST limitarse al alcance de la sesión según `acceso-sesion`.

#### Scenario: Nombre de persona del desarrollador
- **GIVEN** la tarea #6248, asignada al desarrollador 100936, vinculado al usuario "Andres Pelaez"
- **WHEN** aparece en el resultado de `buscar_tareas`
- **THEN** su `desarrollador` es `{ "id": 100936, "nombre": "Andres Pelaez" }`

#### Scenario: Sin descripción por defecto
- **WHEN** se invoca `buscar_tareas` sin `incluirDescripcion`
- **THEN** ningún elemento tiene el campo `descripcion`

#### Scenario: Descripción a pedido
- **WHEN** se invoca con `incluirDescripcion: true`
- **THEN** cada elemento tiene `descripcion` (string o null)

#### Scenario: Nombre anterior
- **WHEN** un cliente consulta `tools/list`
- **THEN** existe `buscar_tareas` y no existe `listar_tareas`

### Requirement: Filtros de tareas
`buscar_tareas` MUST aceptar estos filtros opcionales, que se combinan con AND:

- `desarrollador`: entero, nombre o `"yo"`.
- `responsable`: entero, nombre o `"yo"`.
- `equipo`: nombre del equipo; tareas de sus integrantes.
- `ticketId`: entero.
- `estados`: arreglo de estados válidos de tarea, OR entre valores. Los estados válidos son `POR INICIAR`, `INICIADA`, `REABIERTO`, `FINALIZA DESARROLLO`, `FINALIZADA` y `ARCHIVADO`.
- `soloPendientes`: booleano, por defecto `true`; excluye `FINALIZADA` y `ARCHIVADO`. Se ignora si se indica `estados` o `ticketId`.
- `enCurso`: booleano; solo tareas iniciadas o reabiertas.
- `vencidas`: booleano; tareas abiertas con fecha de compromiso pasada.
- `estancadas`: entero; tareas en curso sin horas ni comentarios hace al menos esa cantidad de días.
- `sinEstimar`: booleano; tareas abiertas sin horas estimadas o sin fecha de compromiso.
- `prioridad`: entero.
- `creadaDesde` / `creadaHasta`: fechas.
- `incluirDescansos`: booleano, por defecto `false`.

Si no se indica `desarrollador`, `responsable`, `equipo` ni `ticketId`, MUST aplicar `desarrollador: "yo"`.

#### Scenario: Tareas de un ticket
- **GIVEN** el ticket #74703 tiene 4 tareas de dos desarrolladores distintos (100936 y 1117419)
- **WHEN** se invoca `buscar_tareas` con `ticketId: 74703`
- **THEN** el resultado incluye las tareas de ambos desarrolladores, también las terminadas, y todas tienen `ticketId: 74703`
- **AND** `total` es 4

#### Scenario: Solo pendientes por defecto
- **WHEN** se invoca `buscar_tareas` sin `estados`, `ticketId` ni `soloPendientes`
- **THEN** ningún elemento tiene `estado` igual a `"FINALIZADA"` o `"ARCHIVADO"`
- **AND** el resultado puede incluir tareas en `"FINALIZA DESARROLLO"`

#### Scenario: Estado de tarea inexistente
- **WHEN** se invoca con `estados: ["EN_CURSO"]`
- **THEN** la respuesta es un error con código `PARAMETRO_INVALIDO`

#### Scenario: Por responsable distinto del asignado
- **GIVEN** una tarea asignada al desarrollador A con responsable B
- **WHEN** se invoca con `responsable: B`
- **THEN** la tarea aparece con `desarrollador.id` igual a A y `responsable.id` igual a B

#### Scenario: Sin filtros de persona ni ticket
- **GIVEN** una sesión cuyo desarrollador es 100936
- **WHEN** se invoca `buscar_tareas` sin parámetros
- **THEN** todos los elementos tienen `desarrollador.id` igual a 100936

#### Scenario: Descansos excluidos
- **WHEN** se invoca sin `incluirDescansos`
- **THEN** ninguna tarea marcada como descanso aparece en el resultado

#### Scenario: Usuario sin desarrollador asociado
- **GIVEN** una sesión sin desarrollador asociado
- **WHEN** se invoca con `desarrollador: "yo"`
- **THEN** la respuesta es un error con código `PARAMETRO_INVALIDO` que explica que la sesión no tiene desarrollador

#### Scenario: Tareas estancadas del equipo
- **WHEN** un líder invoca `buscar_tareas` con `equipo` y `estancadas: 7`
- **THEN** todos los elementos están en curso y tienen `diasSinMovimiento` mayor o igual a 7

#### Scenario: Vencidas
- **WHEN** se invoca con `vencidas: true`
- **THEN** todos los elementos tienen `vencida: true` y una `fechaCompromiso` anterior a hoy

### Requirement: Paginación de tareas
`buscar_tareas` MUST paginar según el contrato común (`limite`, `desplazamiento`, `total`, `hayMas`). Por defecto MUST ordenar por `prioridad` y después por `creadaEn` descendente.

#### Scenario: Total informado
- **GIVEN** 30 tareas que cumplen los filtros
- **WHEN** se invoca con `limite: 10`
- **THEN** la respuesta trae 10 tareas, `total: 30` y `hayMas: true`

### Requirement: Obtener una tarea por número
La tool `obtener_tarea` MUST recibir `tareaId` y devolver la tarea con la forma de `buscar_tareas` más `descripcion` completa y `comentarios` (id, fecha, autor, texto). MUST NOT exigir el desarrollador ni un rango de fechas, y MUST devolverla aunque no sea de quien pregunta, si está dentro del alcance de la sesión. Si no existe MUST responder `NO_ENCONTRADO`.

#### Scenario: Tarea de otro desarrollador
- **GIVEN** un usuario interno y la tarea 6459, asignada a otro desarrollador
- **WHEN** invoca `obtener_tarea` con `tareaId: 6459`
- **THEN** la respuesta trae nombre, descripción completa, estado, desarrollador, ticket vinculado y comentarios

#### Scenario: Tarea inexistente
- **WHEN** se invoca `obtener_tarea` con un número que no existe
- **THEN** la respuesta es un error con código `NO_ENCONTRADO`

### Requirement: Comentarios de una tarea
Los `comentarios` de `obtener_tarea` MUST venir en orden cronológico ascendente, con el texto convertido de HTML a texto plano. La tool MUST aceptar `limiteComentarios` (por defecto 50, máximo 200); si la tarea tiene más, MUST devolver los más recientes e informar `totalComentarios`.

#### Scenario: Tarea con muchos comentarios
- **GIVEN** una tarea con 80 comentarios
- **WHEN** se invoca `obtener_tarea` sin `limiteComentarios`
- **THEN** `comentarios` tiene los 50 más recientes en orden ascendente y `totalComentarios` es 80

#### Scenario: Tarea sin comentarios
- **GIVEN** una tarea sin comentarios
- **WHEN** se invoca `obtener_tarea`
- **THEN** `comentarios` es un arreglo vacío y `totalComentarios` es 0

### Requirement: Listado sin depender de quién administra a quién
`buscar_tareas` y `obtener_tarea` MUST devolver las mismas tareas para un usuario interno, figure o no el desarrollador consultado entre los que ese usuario administra en JK3. Leer tareas MUST NOT dejar datos escritos en la base.

#### Scenario: Desarrollador que no administro
- **GIVEN** un usuario interno y un desarrollador interno que no figura entre los que ese usuario administra en JK3
- **WHEN** invoca `buscar_tareas` con ese desarrollador
- **THEN** la respuesta lista las tareas abiertas de ese desarrollador
