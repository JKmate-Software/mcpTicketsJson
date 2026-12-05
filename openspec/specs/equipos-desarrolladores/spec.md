# equipos-desarrolladores Specification

## Purpose

Modela los equipos de desarrollo (internos y de clientes) con su líder e integrantes, y define cómo esos equipos determinan qué clientes, compañeros y tareas ve un desarrollador externo que llega por el MCP.

## Requirements

### Requirement: Equipos con líder, cliente opcional e integrantes
La base MUST registrar equipos de desarrollo con descripción, líder opcional, cliente opcional, observación y fecha de baja. Un equipo MUST tener como máximo un líder. Un desarrollador MUST poder integrar varios equipos a la vez, y un equipo MUST poder tener varios integrantes.

#### Scenario: Desarrollador en dos equipos
- **GIVEN** el desarrollador D integra el equipo interno "IA" y el equipo externo "FUTURO S.A."
- **WHEN** se consultan los equipos de los que participa
- **THEN** aparecen los dos equipos

#### Scenario: Un solo líder por equipo
- **GIVEN** el equipo "JK3" tiene un líder
- **WHEN** se consulta quién lidera "JK3"
- **THEN** la respuesta es un único desarrollador

#### Scenario: Integrante duplicado
- **GIVEN** el desarrollador 11164111 ya integra el equipo "FUTURO S.A."
- **WHEN** se intenta agregarlo otra vez al mismo equipo
- **THEN** la base rechaza la operación

### Requirement: Participación en un equipo
Un desarrollador MUST considerarse participante de un equipo si figura entre sus integrantes o si es su líder, aunque no figure como integrante.

#### Scenario: Líder que no figura como integrante
- **GIVEN** el desarrollador L es líder del equipo "FUTURO S.A." y no figura entre sus integrantes
- **WHEN** se evalúa si participa de ese equipo
- **THEN** participa

#### Scenario: Ajeno al equipo
- **GIVEN** el desarrollador Z no es líder ni integrante del equipo "FUTURO S.A."
- **WHEN** se evalúa si participa de ese equipo
- **THEN** no participa

### Requirement: Equipos internos y externos
Un equipo sin cliente MUST considerarse interno y un equipo con cliente MUST considerarse externo. Un equipo con fecha de baja MUST NOT dar acceso a nada. Para el acceso de un usuario de perfil 1 MUST contar solo la participación en equipos externos activos.

#### Scenario: Equipo interno no da acceso
- **GIVEN** un usuario de perfil 1 cuyo desarrollador solo participa del equipo interno "IA"
- **WHEN** consulta por el MCP los clientes a los que tiene acceso
- **THEN** no tiene acceso a ningún cliente

#### Scenario: Equipo dado de baja
- **GIVEN** un usuario de perfil 1 que participa solo del equipo externo "FUTURO S.A.", con fecha de baja
- **WHEN** consulta por el MCP el cliente 501777
- **THEN** el acceso es denegado

### Requirement: Acceso de perfil 1 a un cliente
Para un usuario de perfil 1 que llega por el MCP, el acceso a un cliente MUST concederse solo si su desarrollador participa de un equipo externo activo de ese cliente. Un usuario de perfil 1 sin desarrollador vinculado MUST NOT tener acceso a ningún cliente.

#### Scenario: Integrante del equipo del cliente
- **GIVEN** el usuario 11116111 (perfil 1) integra el equipo externo activo del cliente 501777 FUTURO S.A.
- **WHEN** consulta por el MCP un ticket del cliente 501777
- **THEN** el acceso es concedido

#### Scenario: Cliente de otro equipo
- **GIVEN** el usuario 11116111 (perfil 1) no participa de ningún equipo del cliente 502194
- **WHEN** consulta por el MCP un ticket del cliente 502194
- **THEN** el acceso es denegado

#### Scenario: Perfil 1 sin desarrollador
- **GIVEN** un usuario de perfil 1 sin desarrollador vinculado
- **WHEN** consulta por el MCP cualquier cliente
- **THEN** el acceso es denegado

### Requirement: Acceso de perfil 1 a otro desarrollador
Para un usuario de perfil 1 que llega por el MCP, el acceso a los datos de un desarrollador MUST concederse si es su propio desarrollador o si ambos participan de un mismo equipo externo activo.

#### Scenario: Compañero de equipo externo
- **GIVEN** los desarrolladores 11116111 y 11164111 integran el equipo externo activo "FUTURO S.A."
- **WHEN** el usuario 11116111 (perfil 1) consulta por el MCP datos del desarrollador 11164111
- **THEN** el acceso es concedido

#### Scenario: Compañero solo de equipo interno
- **GIVEN** el usuario X (perfil 1) y el desarrollador Y comparten solo un equipo interno
- **WHEN** X consulta por el MCP datos de Y
- **THEN** el acceso es denegado

### Requirement: Acceso de perfil 1 a una tarea
Para un usuario de perfil 1 que llega por el MCP, el acceso a una tarea MUST concederse si es propia, o si él y el desarrollador de la tarea participan de un mismo equipo externo activo del cliente de la tarea. Una tarea sin cliente MUST ser visible solo para su desarrollador. El modo "solo propias" MUST seguir concediendo acceso únicamente a la tarea propia.

#### Scenario: Tarea propia
- **GIVEN** la tarea T está asignada al desarrollador del usuario de perfil 1
- **WHEN** la consulta por el MCP
- **THEN** el acceso es concedido

#### Scenario: Tarea de un compañero del mismo cliente
- **GIVEN** 11116111 y 11164111 integran el equipo externo activo de FUTURO S.A.
- **AND** la tarea T es de 11164111 y su cliente es 501777
- **WHEN** 11116111 (perfil 1) consulta T por el MCP
- **THEN** el acceso es concedido

#### Scenario: Tarea sin cliente de un compañero
- **GIVEN** la tarea T es de un compañero de equipo externo y no tiene cliente
- **WHEN** el usuario de perfil 1 consulta T por el MCP
- **THEN** el acceso es denegado

#### Scenario: Solo propias
- **GIVEN** la tarea T es de un compañero del mismo equipo externo y del mismo cliente
- **WHEN** se evalúa el acceso a T en modo "solo propias"
- **THEN** el acceso es denegado

### Requirement: Interno prestado a un equipo externo
Cuando un desarrollador interno participa de un equipo externo, los demás participantes de perfil 1 MUST ver sus tareas del cliente de ese equipo y MUST NOT ver sus tareas de otros clientes, tanto al consultar una tarea como en los listados de tareas u horas de ese desarrollador.

#### Scenario: Tarea del cliente del equipo
- **GIVEN** el interno Gustavo integra el equipo externo "FUTURO Cupones" del cliente 501777
- **AND** la tarea T1 de Gustavo es del cliente 501777
- **WHEN** un integrante de perfil 1 de ese equipo consulta T1 por el MCP
- **THEN** el acceso es concedido

#### Scenario: Tarea de otro cliente
- **GIVEN** el interno Gustavo integra el equipo externo "FUTURO Cupones" del cliente 501777
- **AND** la tarea T2 de Gustavo es del cliente 502194
- **WHEN** un integrante de perfil 1 de ese equipo consulta T2 por el MCP
- **THEN** el acceso es denegado

#### Scenario: Listado de tareas del prestado
- **GIVEN** el interno Gustavo integra el equipo externo "FUTURO Cupones" del cliente 501777 y tiene tareas de 501777 y de 502194
- **WHEN** un integrante de perfil 1 de ese equipo lista por el MCP las tareas de Gustavo
- **THEN** el listado incluye solo las tareas del cliente 501777

### Requirement: Sin cambios para perfil 0, perfil 2 y fuera del MCP
Las reglas de acceso de los equipos MUST aplicarse solo a usuarios de perfil 1 que llegan por el MCP. Para perfil 0, perfil 2 y para quien no llega por el MCP (JK3, portal), el resultado del control de acceso MUST ser el mismo que antes del cambio.

#### Scenario: Interno por el MCP
- **GIVEN** un usuario de perfil 0 que no participa de ningún equipo
- **WHEN** consulta por el MCP cualquier cliente, desarrollador o tarea
- **THEN** el acceso es concedido, igual que antes

#### Scenario: Usuario de cliente
- **GIVEN** el usuario 15232 (perfil 2) vinculado al cliente 502194 en los usuarios del cliente
- **WHEN** consulta por el MCP un ticket del cliente 502194
- **THEN** el acceso es concedido, igual que antes

#### Scenario: Fuera del MCP
- **GIVEN** un usuario que opera desde JK3 o el portal, sin sesión MCP
- **WHEN** un SP de negocio evalúa su acceso
- **THEN** el resultado es el mismo que antes del cambio

### Requirement: Migración de los externos actuales
Los desarrolladores externos que hoy tienen acceso por cliente MUST conservar el acceso a ese cliente y a sus compañeros a través de un equipo externo. La tabla provisoria de acceso por cliente MUST eliminarse una vez verificada la migración.

#### Scenario: Externos de FUTURO después de migrar
- **GIVEN** los usuarios 11116111 y 11164111 tenían acceso al cliente 501777 por la tabla provisoria
- **WHEN** se completa la migración
- **THEN** ambos integran el equipo externo activo "FUTURO S.A." del cliente 501777
- **AND** ven por el MCP los mismos clientes y compañeros que antes

#### Scenario: Tabla provisoria eliminada
- **GIVEN** la migración está verificada
- **WHEN** se consulta el esquema de la base
- **THEN** la tabla `MCP_USUARIOS_CLIENTES` no existe
