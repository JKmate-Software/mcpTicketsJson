# metricas-equipo Specification

## Purpose
Da indicadores agregados de tareas y de tickets por persona, equipo y período, calculados en la base, para el seguimiento del líder, de gerencia y de cada desarrollador sobre sí mismo.

## Requirements

### Requirement: Métricas de tareas
La tool `metricas_tareas` MUST aceptar un período, una persona o un equipo, y `agruparPor` (`desarrollador`, `tipo`, `mes`). MUST devolver tareas terminadas, tareas en curso, tareas vencidas, horas confiables, desvío entre horas estimadas y reales, porcentaje de cumplimiento de la fecha de compromiso y reaperturas. Cada indicador calculado sobre un subconjunto MUST informar sobre cuántas tareas se calculó y cuántas quedaron afuera. Sin período MUST usar el mes en curso e informarlo.

#### Scenario: Desvío de estimación
- **WHEN** un líder invoca `metricas_tareas` del mes con `agruparPor: ["tipo"]`
- **THEN** la respuesta da el desvío por tipo, la cantidad de tareas consideradas y la cantidad sin estimación que quedaron afuera

#### Scenario: Persona contra el equipo
- **WHEN** un líder invoca `metricas_tareas` para Gustavo
- **THEN** cada indicador de Gustavo viene junto al promedio del equipo

#### Scenario: Mis métricas
- **WHEN** un desarrollador invoca `metricas_tareas` sin indicar persona
- **THEN** la respuesta da sus propias métricas del período, con las horas dudosas aparte

#### Scenario: Evolución mes a mes
- **WHEN** un líder invoca `metricas_tareas` para Gabriela de septiembre a noviembre con `agruparPor: ["mes"]`
- **THEN** la respuesta trae un grupo por mes con el desvío y la cantidad de tareas consideradas en cada uno

### Requirement: Métricas de tickets
La tool `metricas_tickets` MUST aceptar un período, un filtro de cliente y `agruparPor` (`cliente`, `mes`). MUST devolver tickets entrantes, cerrados y abiertos al cierre del período, tiempo promedio de primera respuesta y tiempo promedio de resolución. Si no se indica período MUST usar uno por defecto e informarlo.

#### Scenario: Mes contra el anterior
- **WHEN** gerencia invoca `metricas_tickets` con `agruparPor: ["mes"]` para los dos últimos meses
- **THEN** la respuesta da entrantes, cerrados y abiertos de cada mes sin listar tickets

#### Scenario: Período por defecto
- **WHEN** se invoca `metricas_tickets` sin período
- **THEN** la respuesta incluye el período usado

#### Scenario: Tiempos por cliente
- **WHEN** gerencia invoca `metricas_tickets` del trimestre con `agruparPor: ["cliente"]`
- **THEN** cada cliente trae el tiempo promedio de primera respuesta y de resolución, y sobre cuántos tickets se calculó cada uno

### Requirement: Visibilidad de las métricas
Las métricas de otras personas MUST requerir la capacidad `verMetricasDeOtros`: un administrador las ve de todos y un líder solo de los integrantes de sus equipos. Sin esa capacidad, la tool MUST devolver solo las métricas propias.

#### Scenario: Gerencia ve la sobrecarga
- **WHEN** gerencia invoca `metricas_tareas` con `agruparPor: ["desarrollador"]`
- **THEN** la respuesta da por desarrollador las tareas abiertas, las vencidas y las horas confiables, con las dudosas aparte

#### Scenario: Líder fuera de su equipo
- **WHEN** un líder pide métricas de alguien que no integra ninguno de sus equipos
- **THEN** la respuesta es un error con código `SIN_ACCESO`

### Requirement: Criterio de los indicadores de tareas
Una tarea MUST contar como terminada en el período si su fecha de fin (el último registro de horas cerrado al 100 %) cae en él. El desvío MUST calcularse sobre las terminadas con horas estimadas, con horas confiables. El cumplimiento MUST calcularse sobre las terminadas con fecha de compromiso. En curso y vencidas MUST tomarse al momento de la consulta.

#### Scenario: Tarea sin estimación
- **GIVEN** 10 tareas terminadas en el mes, 3 de ellas sin horas estimadas
- **WHEN** se invoca `metricas_tareas` del mes
- **THEN** el desvío informa 7 tareas consideradas y 3 sin estimación

#### Scenario: Horas dudosas fuera del desvío
- **GIVEN** una tarea terminada estimada en 4 horas, con 5 horas confiables y un registro dudoso de 12 horas
- **WHEN** se invoca `metricas_tareas`
- **THEN** el desvío de esa tarea es +25 % y las 12 horas aparecen como dudosas

#### Scenario: Terminada a tiempo
- **GIVEN** una tarea con fecha de compromiso el 20 de noviembre y fecha de fin el 19 de noviembre
- **WHEN** se invoca `metricas_tareas` de noviembre
- **THEN** cuenta como cumplida en el porcentaje de cumplimiento

### Requirement: Reaperturas de tareas
Una tarea MUST contar como reabierta en el período si tiene un registro de horas iniciado en el período mientras la tarea estaba en estado reabierta (columna "reabierta" del tablero). Cuenta una vez por tarea. Con `incluirReabiertas: true`, la respuesta MUST listar esas tareas con desarrollador y ticket vinculado.

#### Scenario: Retrabajo del mes
- **GIVEN** una tarea pasada a la columna "reabierta" que tiene registros de horas el 10 y el 12 de noviembre en ese estado
- **WHEN** un líder invoca `metricas_tareas` de noviembre con `incluirReabiertas: true`
- **THEN** la tarea cuenta una vez en reaperturas y aparece en la lista con su desarrollador, su ticket y el 10 de noviembre como fecha de la reapertura

#### Scenario: Registro nuevo sin reabrir
- **GIVEN** una tarea cerrada al 100 % el 3 de noviembre que recibe un registro nuevo el 10 de noviembre sin pasar a "reabierta"
- **WHEN** se invoca `metricas_tareas` de noviembre
- **THEN** la tarea no cuenta en reaperturas

### Requirement: Descansos fuera de las métricas
Las tareas de descanso y sus horas MUST NOT contarse en ningún indicador de `metricas_tareas`.

#### Scenario: Descanso terminado
- **GIVEN** una tarea de descanso con un registro cerrado al 100 % en el mes
- **WHEN** se invoca `metricas_tareas` del mes
- **THEN** no cuenta como terminada ni suma horas

### Requirement: Comparación con el equipo
Cuando se piden las métricas de una persona que integra algún equipo, cada indicador MUST venir junto al promedio por integrante de sus equipos en el mismo período. Si la persona no integra ningún equipo, la comparación MUST venir en `null` y la respuesta MUST decirlo.

#### Scenario: Persona sin equipo
- **GIVEN** un administrador y un desarrollador que no integra ningún equipo
- **WHEN** el administrador invoca `metricas_tareas` para ese desarrollador
- **THEN** la respuesta trae sus métricas con la comparación en `null` y aclara que no integra ningún equipo

### Requirement: Alcance por defecto de las métricas de tareas
Sin persona ni equipo, `metricas_tareas` MUST tomar las métricas propias si la sesión ve solo las suyas, las de los integrantes de sus equipos si es líder, y las de todos los desarrolladores si es administrador. `desarrollador: "yo"` MUST dar siempre las propias.

#### Scenario: Líder sin indicar persona
- **GIVEN** un líder de un equipo de 4 integrantes
- **WHEN** invoca `metricas_tareas` con `agruparPor: ["desarrollador"]`
- **THEN** la respuesta trae un grupo por cada integrante del equipo

#### Scenario: Sesión sin desarrollador
- **GIVEN** una sesión sin desarrollador asociado y sin `verMetricasDeOtros`
- **WHEN** invoca `metricas_tareas` sin persona
- **THEN** la respuesta es un error con código `SIN_ACCESO` que explica que no tiene métricas propias

### Requirement: Líder de un equipo externo
Un líder de un equipo con cliente MUST ver las métricas de sus integrantes limitadas a las tareas de ese cliente.

#### Scenario: Integrante prestado
- **GIVEN** un líder del equipo externo de FUTURO y un integrante interno que también trabaja para TEPIC
- **WHEN** el líder invoca `metricas_tareas` para ese integrante
- **THEN** los indicadores cuentan solo las tareas de FUTURO

### Requirement: Criterio de los indicadores de tickets
Entrantes MUST contar los tickets creados en el período. Cerrados MUST contar los que pasaron por primera vez a finalizado, a facturar o a esperando confirmación de cierre en el período, con los cancelados informados aparte. Abiertos MUST contar los creados hasta el fin del período y no cerrados a esa fecha. Los tiempos MUST informarse en horas corridas.

#### Scenario: Primera respuesta
- **GIVEN** un ticket creado el lunes a las 9 cuyo primer mensaje visible de un operador es el lunes a las 12
- **WHEN** se invoca `metricas_tickets`
- **THEN** ese ticket aporta 3 horas al promedio de primera respuesta; los cambios de estado automáticos y las notas internas no cuentan como respuesta

#### Scenario: Ticket sin respuesta
- **GIVEN** un ticket entrante del período sin ningún mensaje visible de un operador
- **WHEN** se invoca `metricas_tickets`
- **THEN** no entra en el promedio de primera respuesta y se informa entre los tickets sin respuesta

### Requirement: Métricas de tickets dentro del alcance
`metricas_tickets` MUST contar solo los tickets que la sesión puede ver según `acceso-sesion`. Un usuario de cliente MUST recibir `SIN_ACCESO`.

#### Scenario: Cliente pide métricas
- **GIVEN** un usuario de cliente
- **WHEN** invoca `metricas_tickets`
- **THEN** la respuesta es un error con código `SIN_ACCESO`
