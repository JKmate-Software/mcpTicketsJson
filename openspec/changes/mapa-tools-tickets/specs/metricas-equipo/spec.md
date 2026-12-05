# Spec Delta

## Purpose

Da indicadores agregados de tareas y de tickets por persona, equipo y período, calculados en la base, para el seguimiento del líder, de gerencia y de cada desarrollador sobre sí mismo.

## ADDED Requirements

### Requirement: Métricas de tareas
La tool `metricas_tareas` MUST aceptar un período, una persona o un equipo, y `agruparPor` (`desarrollador`, `tipo`, `mes`). MUST devolver tareas terminadas, tareas en curso, tareas vencidas, horas confiables, desvío entre horas estimadas y reales, porcentaje de cumplimiento de la fecha de compromiso y reaperturas. Cada indicador calculado sobre un subconjunto MUST informar sobre cuántas tareas se calculó y cuántas quedaron afuera.

#### Scenario: Desvío de estimación
- **WHEN** un líder invoca `metricas_tareas` del mes con `agruparPor: ["tipo"]`
- **THEN** la respuesta da el desvío por tipo, la cantidad de tareas consideradas y la cantidad sin estimación que quedaron afuera

#### Scenario: Persona contra el equipo
- **WHEN** un líder invoca `metricas_tareas` para Gustavo
- **THEN** cada indicador de Gustavo viene junto al promedio del equipo

#### Scenario: Mis métricas
- **WHEN** un desarrollador invoca `metricas_tareas` sin indicar persona
- **THEN** la respuesta da sus propias métricas del período, con las horas dudosas aparte

### Requirement: Métricas de tickets
La tool `metricas_tickets` MUST aceptar un período y `agruparPor` (`cliente`, `mes`). MUST devolver tickets entrantes, cerrados y abiertos al cierre del período, tiempo promedio de primera respuesta y tiempo promedio de resolución. Si no se indica período MUST usar uno por defecto e informarlo.

#### Scenario: Mes contra el anterior
- **WHEN** gerencia invoca `metricas_tickets` con `agruparPor: ["mes"]` para los dos últimos meses
- **THEN** la respuesta da entrantes, cerrados y abiertos de cada mes sin listar tickets

#### Scenario: Período por defecto
- **WHEN** se invoca `metricas_tickets` sin período
- **THEN** la respuesta incluye el período usado

### Requirement: Visibilidad de las métricas
Las métricas de otras personas MUST requerir la capacidad `verMetricasDeOtros`: un administrador las ve de todos y un líder solo de los integrantes de sus equipos. Sin esa capacidad, la tool MUST devolver solo las métricas propias.

#### Scenario: Gerencia ve la sobrecarga
- **WHEN** gerencia invoca `metricas_tareas` con `agruparPor: ["desarrollador"]`
- **THEN** la respuesta da por desarrollador las tareas abiertas, las vencidas y las horas confiables, con las dudosas aparte

#### Scenario: Líder fuera de su equipo
- **WHEN** un líder pide métricas de alguien que no integra ninguno de sus equipos
- **THEN** la respuesta es un error con código `SIN_ACCESO`
