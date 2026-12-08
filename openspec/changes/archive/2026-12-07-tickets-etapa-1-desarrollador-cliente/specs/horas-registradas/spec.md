# Spec Delta

## ADDED Requirements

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

## MODIFIED Requirements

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
