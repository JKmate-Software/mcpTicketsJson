# Spec Delta

## Purpose

Permite consultar las horas registradas en tareas, resumidas por varias dimensiones o como registros sueltos, con una única definición de hora confiable y de hora dudosa, para que la facturista, el líder y gerencia vean los mismos números.

## ADDED Requirements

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
La tool `resumir_horas` MUST aceptar un período, filtros de cliente, desarrollador y ticket, y `agruparPor` con uno o más de `cliente`, `desarrollador`, `tipo`, `articulo`, `facturable`, `conTicket` y `mes`. Los totales MUST calcularse en la base. MUST aceptar `limite` para devolver solo los primeros por horas confiables.

#### Scenario: Horas de un cliente por tipo y desarrollador
- **WHEN** se invoca `resumir_horas` para TEPIC en noviembre con `agruparPor: ["articulo", "desarrollador"]`
- **THEN** la respuesta da las horas confiables por artículo y por desarrollador, y las dudosas aparte

#### Scenario: Ranking de clientes
- **WHEN** se invoca `resumir_horas` del trimestre con `agruparPor: ["cliente"]` y `limite: 5`
- **THEN** la respuesta lista los 5 clientes con más horas confiables e informa cuántas horas dudosas quedaron fuera

### Requirement: Registros de horas
La tool `listar_horas` MUST listar registros con desarrollador, tarea, ticket, inicio, fin (nullable si está abierto), duración, `esDudoso` y `motivoDuda`, y aceptar filtros de período, desarrollador (`"yo"` incluido), cliente, `soloDudosas` y `soloAbiertos`. MUST paginar según `contrato-tools`.

#### Scenario: Mis relojes abiertos
- **WHEN** un desarrollador invoca `listar_horas` con `desarrollador: "yo"` y `soloDudosas: true`
- **THEN** la respuesta lista sus registros sin detener o dudosos con tarea e inicio, o una lista vacía si no hay

#### Scenario: Dudosas de un cliente
- **WHEN** la facturista invoca `listar_horas` de TEPIC en noviembre con `soloDudosas: true`
- **THEN** la respuesta lista los registros dudosos con desarrollador, tarea, fecha y duración, y el total de horas que representan
