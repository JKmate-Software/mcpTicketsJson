# horas-registradas Specification

## Purpose
Permite consultar las horas registradas en tareas, resumidas por varias dimensiones o como registros sueltos, con una única definición de hora confiable y de hora dudosa, para que la facturista, el líder y gerencia vean los mismos números.

## Requirements

### Requirement: Definición única de hora dudosa
Todo registro de horas MUST clasificarse como confiable o dudoso con el mismo criterio en todas las tools. Un registro dudoso MUST informar el motivo (por ejemplo, reloj sin detener o duración fuera del umbral). El umbral MUST poder configurarse en el MCP, no quedar fijo.

#### Scenario: Mismo registro, misma clasificación
- **GIVEN** un registro de horas sin detener
- **WHEN** aparece en `listar_horas`, `resumir_horas` y `metricas_tareas`
- **THEN** en las tres cuenta como dudoso y no se suma a las horas confiables

### Requirement: Horas dudosas siempre separadas
Toda respuesta que totaliza horas MUST informar por separado las horas confiables y las dudosas, y MUST NOT sumar las dudosas a ningún total de horas confiables. Las horas de tareas sin artículo facturable o sin cliente MUST informarse aparte de las facturables.

#### Scenario: Pendiente de facturar
- **WHEN** la facturista invoca `resumir_horas` de un cliente para un mes
- **THEN** la respuesta trae `horasConfiables` y `horasDudosas` como campos distintos, y el total facturable no incluye las dudosas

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

### Requirement: Registros de horas
La tool `listar_horas` MUST listar registros con `id`, desarrollador, tarea (`{ id, nombre }`), `ticketId` (nullable), cliente (nullable), inicio, fin (nullable si está abierto), duración en minutos, `esDudoso` y `motivoDuda`, y aceptar filtros de período, desarrollador (`"yo"` incluido; por defecto `"yo"`), cliente, tarea, `soloDudosas` y `soloAbiertos`. MUST informar el total de horas confiables y de horas dudosas de los registros que cumplen los filtros, y paginar según `contrato-tools`.

#### Scenario: Mis relojes abiertos
- **WHEN** un desarrollador invoca `listar_horas` con `desarrollador: "yo"` y `soloDudosas: true`
- **THEN** la respuesta lista sus registros sin detener o dudosos con tarea e inicio, o una lista vacía si no hay

#### Scenario: Dudosas de un cliente
- **WHEN** la facturista invoca `listar_horas` de TEPIC en noviembre con `soloDudosas: true`
- **THEN** la respuesta lista los registros dudosos con desarrollador, tarea, fecha y duración, y el total de horas que representan

#### Scenario: Totales separados
- **GIVEN** 30 registros que cumplen los filtros, 2 de ellos dudosos
- **WHEN** se invoca `listar_horas` con `limite: 10`
- **THEN** la respuesta trae 10 registros, `total: 30` y los totales `horasConfiables` y `horasDudosas` calculados sobre los 30

#### Scenario: Externo pide horas de otro cliente
- **GIVEN** DEV-PGAONA, con alcance solo sobre FUTURO
- **WHEN** invoca `listar_horas` con `cliente: "TEPIC"`
- **THEN** la respuesta es un error con código `NO_ENCONTRADO` y no muestra ningún registro

### Requirement: Motivos de duda
`motivoDuda` MUST ser uno de: `SIN_DETENER` (registro sin fin iniciado antes del día de hoy) o `DURACION_EXCESIVA` (duración mayor que el umbral configurado). Un registro abierto iniciado hoy MUST NOT ser dudoso. Un registro con los dos motivos MUST informar `SIN_DETENER`. Un registro confiable MUST traer `motivoDuda: null`.

#### Scenario: Reloj abierto desde ayer
- **GIVEN** un registro sin fin iniciado ayer a las 9
- **WHEN** aparece en `listar_horas`
- **THEN** tiene `esDudoso: true`, `motivoDuda: "SIN_DETENER"` y `fin: null`

#### Scenario: Reloj abierto de hoy
- **GIVEN** un registro sin fin iniciado hoy a las 9
- **WHEN** aparece en `listar_horas`
- **THEN** tiene `esDudoso: false`, `motivoDuda: null` y `fin: null`

#### Scenario: Registro largo
- **GIVEN** un umbral configurado de 10 horas y un registro cerrado de 12 horas
- **WHEN** aparece en `listar_horas`
- **THEN** tiene `esDudoso: true` y `motivoDuda: "DURACION_EXCESIVA"`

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
