# Spec Delta

## MODIFIED Requirements

### Requirement: Annotations MCP
Toda tool MUST declarar annotations. Las tools de lectura MUST declarar `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true` y `openWorldHint: false`. Las tools de escritura MUST declarar `readOnlyHint: false` y `openWorldHint: false`; MUST declarar `destructiveHint: true` cuando cambian o borran datos existentes o envían algo visible para el cliente, e `idempotentHint: true` solo cuando repetir la llamada no produce un efecto adicional.

#### Scenario: Tools de lectura anotadas
- **WHEN** un cliente consulta `tools/list`
- **THEN** `buscar_tickets`, `obtener_tarea` y `resumir_horas` incluyen `annotations.readOnlyHint` igual a `true`

#### Scenario: Escritura visible para el cliente
- **WHEN** un cliente consulta `tools/list`
- **THEN** `actualizar_ticket` incluye `annotations.readOnlyHint: false` y `annotations.destructiveHint: true`

### Requirement: Errores uniformes con código estable
Todo error de negocio o de validación MUST devolverse como resultado de tool con `isError: true`. El `structuredContent` MUST tener la forma `{ error: { codigo, mensaje, detalle? } }`, donde `codigo` es uno de: `PARAMETRO_INVALIDO`, `NO_ENCONTRADO`, `SIN_ACCESO`, `SOLO_LECTURA`, `AMBIGUO`, `NO_AUTORIZADO`, `BASE_NO_DISPONIBLE`, `ERROR_INTERNO`. El código MUST salir del código estable que devuelve la base, nunca del texto del mensaje. El `content` de texto MUST repetir el código y el mensaje. Los errores MUST NOT exponer trazas, SQL ni credenciales.

- `NO_ENCONTRADO` MUST indicar en `detalle.entidad` qué no se encontró (`ticket`, `tarea`, `persona`, etc.). Reemplaza a `TICKET_NO_ENCONTRADO`.
- `AMBIGUO` MUST traer los candidatos en `detalle.candidatos`.
- `NO_AUTORIZADO` MUST usarse solo cuando no hay una sesión válida; la falta de permiso sobre un dato o una acción MUST responder `SIN_ACCESO` o `SOLO_LECTURA`.

#### Scenario: Ticket inexistente
- **WHEN** se invoca `obtener_contexto_ticket` con un `ticketId` que no existe
- **THEN** la respuesta tiene `isError: true`, `structuredContent.error.codigo` igual a `NO_ENCONTRADO` y `detalle.entidad` igual a `"ticket"`

#### Scenario: Base caída
- **GIVEN** la base Firebird no responde
- **WHEN** se invoca cualquier tool
- **THEN** la respuesta tiene `structuredContent.error.codigo` igual a `BASE_NO_DISPONIBLE` y un mensaje sin detalles de conexión

#### Scenario: Código desde la base
- **GIVEN** que la base rechaza una escritura con su código estable de solo lectura y un mensaje libre
- **WHEN** la tool arma el error
- **THEN** `structuredContent.error.codigo` es `SOLO_LECTURA`, sin importar el texto del mensaje

## ADDED Requirements

### Requirement: Escrituras devuelven el objeto resultante
Toda tool de escritura exitosa MUST devolver en `structuredContent` el objeto tal como quedó grabado (por ejemplo, la tarea con su número y estado final, o el ticket con su estado público y próxima acción), sin que el agente tenga que hacer otra consulta.

#### Scenario: Número de la tarea creada
- **WHEN** se invoca `crear_tarea` con datos válidos
- **THEN** la respuesta trae el `id` de la tarea creada y su `estado`

#### Scenario: Estado resultante del ticket
- **WHEN** se invoca `actualizar_ticket` con una próxima acción
- **THEN** la respuesta trae el estado público, la próxima acción y el asignado que quedaron grabados

### Requirement: Escritura atómica
Una tool de escritura que graba varios cambios en una llamada MUST grabarlos todos o ninguno. Si falla cualquier parte, la respuesta MUST ser un error y la base MUST quedar como antes de la llamada.

#### Scenario: Avance con estado inválido
- **WHEN** se invoca `registrar_avance_tarea` con un comentario válido y un estado inexistente
- **THEN** la respuesta es un error con código `PARAMETRO_INVALIDO` y la tarea no recibe el comentario
