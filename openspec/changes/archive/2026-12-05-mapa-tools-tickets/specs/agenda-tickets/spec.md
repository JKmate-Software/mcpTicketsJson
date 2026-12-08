# Spec Delta

## Purpose

Permite consultar la agenda propia, la del equipo y la que ve el cliente, saber quién está libre en un horario, y dar de alta, cambiar o dar de baja eventos vinculados a tickets y a tareas.

## ADDED Requirements

### Requirement: Consultar la agenda
La tool `listar_agenda` MUST aceptar un rango de fechas y filtros de persona (`"yo"` incluido), cliente y ticket. Cada evento MUST traer id, inicio, fin, `todoElDia`, asistentes, ticket o tarea vinculada, cliente y `visibleCliente`. Un usuario de cliente MUST ver solo los eventos visibles para el cliente de los tickets de su empresa.

#### Scenario: Mi agenda del día
- **WHEN** un desarrollador invoca `listar_agenda` para hoy con `persona: "yo"`
- **THEN** la respuesta lista sus eventos de hoy con horario y el ticket o la tarea de cada uno

#### Scenario: Cliente ve sus agendas
- **GIVEN** un usuario de cliente
- **WHEN** invoca `listar_agenda` para hoy
- **THEN** la respuesta lista solo eventos con `visibleCliente: true` de tickets de su empresa

### Requirement: Disponibilidad
Con `disponibilidad: { desde, hasta }` y una lista de personas, `listar_agenda` MUST informar para cada persona si está libre en ese horario y, si no, qué eventos se superponen.

#### Scenario: Quién está libre
- **WHEN** la administradora consulta la disponibilidad de tres técnicos el martes de 10 a 12
- **THEN** la respuesta indica cuáles están libres y los eventos que ocupan a los demás

### Requirement: Guardar un evento
La tool `guardar_evento` MUST dar de alta, cambiar o dar de baja un evento vinculado a un ticket o a una tarea, con asistentes por nombre. Agendar en un ticket MUST requerir `gestionarTicket` y agendar una tarea, `gestionarTareas`. MUST devolver el evento resultante, si lo ve el cliente y los asistentes que ya tenían algo en ese horario.

#### Scenario: Agendar una tarea
- **WHEN** un desarrollador invoca `guardar_evento` para la tarea 6459 el jueves de 9 a 11 con él y Gustavo como asistentes
- **THEN** queda un evento interno vinculado a la tarea, y la respuesta informa el evento y si alguno de los dos ya tenía algo agendado

#### Scenario: Reprogramar una visita
- **WHEN** la administradora cambia una visita al viernes a las 10
- **THEN** el evento queda el viernes a las 10 con los mismos asistentes y la respuesta indica `visibleCliente: true`

#### Scenario: Cliente intenta agendar
- **GIVEN** un usuario de cliente
- **WHEN** invoca `guardar_evento`
- **THEN** la respuesta es un error con código `SIN_ACCESO` que sugiere dejar un mensaje en el ticket
