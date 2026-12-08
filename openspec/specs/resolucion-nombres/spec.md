# resolucion-nombres Specification

## Purpose
Permite que el agente y las escrituras identifiquen personas, clientes y valores de catálogo por su nombre en lenguaje natural, sin conocer códigos, y que una coincidencia múltiple se devuelva como ambigua en lugar de elegirse a ciegas.

## Requirements

### Requirement: Resolver un nombre
La tool `resolver_nombre` MUST recibir `tipo` (`persona`, `desarrollador`, `cliente`, `proximaAccion`, `tipoTarea` o `columnaTablero`) y `texto` (obligatorio). MUST devolver `candidatos`, cada uno con `id`, `nombre` y `puntaje` (0 a 1), ordenados por puntaje descendente. La búsqueda MUST ignorar mayúsculas y acentos.

#### Scenario: Persona con un único candidato
- **GIVEN** un solo desarrollador cuyo nombre coincide con "Gustavo Oviedo"
- **WHEN** se invoca `resolver_nombre` con `tipo: "desarrollador"` y `texto: "gustavo oviedo"`
- **THEN** `candidatos` tiene un elemento con el código y el nombre de ese desarrollador

#### Scenario: Próxima acción por nombre
- **WHEN** se invoca `resolver_nombre` con `tipo: "proximaAccion"` y `texto: "para presupuestar"`
- **THEN** el primer candidato es la próxima acción "para presupuestar" y ningún campo expone un código de resultado de JK3 como nombre

#### Scenario: Tipo desconocido
- **WHEN** se invoca con `tipo: "sucursal"`
- **THEN** la respuesta es un error con código `PARAMETRO_INVALIDO`

### Requirement: Candidatos dentro del alcance de la sesión
Los candidatos MUST limitarse a lo que la sesión puede ver según `acceso-sesion`. Un nombre que existe fuera del alcance MUST tratarse como inexistente.

#### Scenario: Externo busca un cliente ajeno
- **GIVEN** DEV-PGAONA, con alcance solo sobre FUTURO
- **WHEN** invoca `resolver_nombre` con `tipo: "cliente"` y `texto: "TEPIC"`
- **THEN** `candidatos` es vacío

### Requirement: Escrituras que reciben nombres
Toda tool de escritura que recibe una persona, un cliente, una próxima acción, un tipo de tarea o una columna del tablero MUST aceptar el nombre en lugar del código. Las personas MUST aceptar además el id entero y `"yo"`, que se resuelve desde la sesión. Antes de grabar MUST resolverlo: con un candidato sigue; con varios MUST responder `AMBIGUO` con los candidatos en `detalle.candidatos` y sin grabar; con ninguno MUST responder `NO_ENCONTRADO` sin grabar. La respuesta, también con `previsualizar`, MUST informar cada valor resuelto como `{ id, nombre }`.

#### Scenario: Asignar a un nombre ambiguo
- **GIVEN** dos desarrolladores cuyo nombre contiene "Gustavo"
- **WHEN** se invoca `crear_tarea` con el desarrollador "Gustavo"
- **THEN** la respuesta es un error con código `AMBIGUO` cuyo `detalle.candidatos` lista a los dos
- **AND** no se crea ninguna tarea

#### Scenario: Asignar a un nombre único
- **GIVEN** un solo desarrollador que coincide con "Gustavo Oviedo"
- **WHEN** se invoca `crear_tarea` con el desarrollador "Gustavo Oviedo" y el ticket 74836
- **THEN** la tarea queda asignada a ese desarrollador y la respuesta informa su número

#### Scenario: Nombre inexistente
- **WHEN** se invoca `crear_tarea` con el tipo de tarea "no existe"
- **THEN** la respuesta es un error con código `NO_ENCONTRADO` y no se crea ninguna tarea

#### Scenario: Persona por id o "yo"
- **GIVEN** una sesión cuyo desarrollador asociado es 100936
- **WHEN** se invoca `crear_tarea` una vez con `desarrollador: "yo"` y otra con `desarrollador: 100936`
- **THEN** las dos tareas quedan asignadas al desarrollador 100936 y las respuestas lo informan como `{ id: 100936, nombre }`

### Requirement: Cantidad de candidatos
`resolver_nombre` MUST aceptar `limite` (por defecto 10, máximo 50) y devolver como mucho esa cantidad de candidatos, más `total` con la cantidad de coincidencias dentro del alcance. Una coincidencia exacta del nombre completo, sin contar mayúsculas ni acentos, MUST tener puntaje 1.

#### Scenario: Muchas coincidencias
- **GIVEN** 14 personas cuyo nombre contiene "Mar"
- **WHEN** se invoca `resolver_nombre` con `tipo: "persona"` y `texto: "mar"`
- **THEN** `candidatos` tiene 10 elementos y `total` es 14

#### Scenario: Coincidencia exacta
- **GIVEN** un desarrollador llamado "Gustavo Oviedo" y otro llamado "Gustavo Oviedo Ruiz"
- **WHEN** se invoca `resolver_nombre` con `tipo: "desarrollador"` y `texto: "Gustavo Oviedo"`
- **THEN** el primer candidato es "Gustavo Oviedo" con `puntaje: 1` y el segundo tiene un puntaje menor

### Requirement: Coincidencia exacta en las escrituras
Cuando un nombre recibido por una escritura tiene varios candidatos y exactamente uno coincide con el nombre completo (puntaje 1), la escritura MUST usar ese candidato y MUST NOT responder `AMBIGUO`.

#### Scenario: Nombre completo entre parecidos
- **GIVEN** los desarrolladores "Gustavo Oviedo" y "Gustavo Oviedo Ruiz"
- **WHEN** se invoca `crear_tarea` con el desarrollador "gustavo oviedo"
- **THEN** la tarea queda asignada a "Gustavo Oviedo"
