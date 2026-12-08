# Spec Delta

## MODIFIED Requirements

### Requirement: Resumen de horas por dimensión
La tool `resumir_horas` MUST aceptar un período, filtros de cliente, desarrollador, equipo y ticket, y `agruparPor` con uno o más de `cliente`, `desarrollador`, `tipo`, `articulo`, `facturable`, `conTicket` y `mes`. Los totales MUST calcularse en la base. MUST aceptar `limite` para devolver solo los primeros por horas confiables. Sin período MUST usar el mes en curso e informarlo.

#### Scenario: Horas de un cliente por tipo y desarrollador
- **WHEN** se invoca `resumir_horas` para TEPIC en noviembre con `agruparPor: ["articulo", "desarrollador"]`
- **THEN** la respuesta da las horas confiables por artículo y por desarrollador, y las dudosas aparte

#### Scenario: Ranking de clientes
- **WHEN** se invoca `resumir_horas` del trimestre con `agruparPor: ["cliente"]` y `limite: 5`
- **THEN** la respuesta lista los 5 clientes con más horas confiables e informa cuántas horas dudosas quedaron fuera

#### Scenario: Período por defecto
- **GIVEN** el 7 de diciembre de 2026
- **WHEN** se invoca `resumir_horas` sin `desde` ni `hasta`
- **THEN** la respuesta usa del 1 al 31 de diciembre de 2026 y trae ese período en `periodo`

#### Scenario: Horas de un equipo
- **WHEN** un líder invoca `resumir_horas` del mes con `equipo: "FUTURO"` y `agruparPor: ["desarrollador", "conTicket"]`
- **THEN** la respuesta da, para cada integrante del equipo, las horas confiables en tareas con ticket y sin ticket, con las dudosas aparte

## ADDED Requirements

### Requirement: Horas facturables y no facturables
Una hora MUST considerarse facturable cuando su tarea tiene cliente y su tipo tiene artículo facturable. Las demás MUST informarse como no facturables con su motivo: `sinArticulo`, `sinCliente` o `sinTarea`. El tipo es el de la tarea al momento de la consulta, así que reclasificar una tarea cambia la clasificación de todas sus horas.

#### Scenario: Facturables contra no facturables
- **WHEN** gerencia invoca `resumir_horas` del mes con `agruparPor: ["facturable"]`
- **THEN** la respuesta da las horas confiables facturables y las no facturables, cada una con su porcentaje sobre el total de confiables, y las dudosas aparte

#### Scenario: Tarea con tipo por defecto
- **GIVEN** una tarea de TEPIC con el tipo DEFECTO, que no tiene artículo, y 3 horas confiables en noviembre
- **WHEN** se invoca `resumir_horas` de noviembre con `agruparPor: ["facturable"]`
- **THEN** esas 3 horas cuentan como no facturables con motivo `sinArticulo`

#### Scenario: Reclasificar una tarea
- **GIVEN** la misma tarea, después de cambiarle el tipo a Desarrollo
- **WHEN** se vuelve a invocar `resumir_horas` de noviembre
- **THEN** las 3 horas cuentan como facturables

### Requirement: Descansos fuera de los totales
Las horas registradas en tareas de descanso MUST NOT sumarse a ningún total de `resumir_horas`, ni a las confiables ni a las dudosas.

#### Scenario: Descanso del mediodía
- **GIVEN** un desarrollador con 6 horas en tareas de trabajo y 1 hora en una tarea de descanso en el día
- **WHEN** se invoca `resumir_horas` de ese día para ese desarrollador
- **THEN** la respuesta da 6 horas confiables

### Requirement: Alcance del resumen de horas
`resumir_horas` MUST considerar solo los registros que la sesión puede ver con `listar_horas`. Un usuario de cliente MUST recibir `SIN_ACCESO`. Un filtro por un cliente, desarrollador o equipo fuera del alcance MUST responder `NO_ENCONTRADO`.

#### Scenario: Cliente pide horas
- **GIVEN** un usuario de cliente
- **WHEN** invoca `resumir_horas`
- **THEN** la respuesta es un error con código `SIN_ACCESO`

#### Scenario: Externo resume su cliente
- **GIVEN** un desarrollador de cliente con alcance solo sobre FUTURO
- **WHEN** invoca `resumir_horas` con `agruparPor: ["cliente"]`
- **THEN** la respuesta tiene un solo grupo, FUTURO, más las horas propias sin cliente si las hay

### Requirement: Parámetros válidos del resumen de horas
`resumir_horas` MUST responder `PARAMETRO_INVALIDO` si `agruparPor` trae un valor desconocido o repetido, si `desde` es posterior a `hasta`, o si `limite` no es un entero positivo.

#### Scenario: Dimensión inexistente
- **WHEN** se invoca `resumir_horas` con `agruparPor: ["proyecto"]`
- **THEN** la respuesta es un error con código `PARAMETRO_INVALIDO` que lista las dimensiones válidas
