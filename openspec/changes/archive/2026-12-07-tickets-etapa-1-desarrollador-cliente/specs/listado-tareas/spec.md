# Spec Delta

## ADDED Requirements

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
