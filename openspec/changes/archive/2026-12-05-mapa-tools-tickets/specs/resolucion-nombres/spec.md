# Spec Delta

## Purpose

Permite que el agente y las escrituras identifiquen personas, clientes y valores de catálogo por su nombre en lenguaje natural, sin conocer códigos, y que una coincidencia múltiple se devuelva como ambigua en lugar de elegirse a ciegas.

## ADDED Requirements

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
Toda tool de escritura que recibe una persona, un cliente, una próxima acción, un tipo de tarea o una columna del tablero MUST aceptar el nombre en lugar del código. Antes de grabar MUST resolverlo: con un candidato sigue; con varios MUST responder `AMBIGUO` con los candidatos en `detalle.candidatos` y sin grabar; con ninguno MUST responder `NO_ENCONTRADO` sin grabar.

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
- **WHEN** se invoca `actualizar_ticket` con la próxima acción "no existe"
- **THEN** la respuesta es un error con código `NO_ENCONTRADO` y el ticket no cambia
