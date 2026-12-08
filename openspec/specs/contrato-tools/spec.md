# contrato-tools Specification

## Purpose

Define el contrato transversal que cumple toda tool del MCP de tickets v2: la forma de la respuesta, los tipos y formatos de los datos, la identidad por sesión, la paginación y los errores uniformes. Así un agente puede interpretar cualquier tool sin casos especiales.

## Requirements

### Requirement: Respuesta estructurada con resumen y datos en texto
Toda tool MUST declarar un `outputSchema` (JSON Schema) y toda respuesta exitosa MUST incluir `structuredContent` que valide contra ese schema. El `content` MUST tener dos bloques de tipo texto: primero un resumen legible en español y después el mismo `structuredContent` serializado como JSON. Hay clientes, como Claude Desktop, que solo le pasan `content` al modelo; sin el JSON, el agente recibiría únicamente el resumen.

#### Scenario: Respuesta exitosa valida contra el outputSchema
- **GIVEN** un cliente MCP autenticado
- **WHEN** invoca cualquier tool con parámetros válidos
- **THEN** la respuesta contiene `structuredContent` que valida contra el `outputSchema` declarado en `tools/list`
- **AND** contiene al menos un bloque `content` de tipo `text` con un resumen no vacío

#### Scenario: Cliente sin soporte de contenido estructurado
- **GIVEN** un cliente MCP que solo lee `content`
- **WHEN** invoca `obtener_contexto_ticket` para un ticket existente
- **THEN** el primer bloque de texto incluye como mínimo el número, el título, el estado y el asignado del ticket
- **AND** el segundo bloque de texto es el `structuredContent` serializado, con el historial, las tareas, las agendas, los presupuestos y los adjuntos

### Requirement: Campos camelCase, estables y sin duplicados
Los nombres de campo de `structuredContent` MUST estar en camelCase y en español, y MUST NOT depender de los nombres de columna de los SP. Una misma respuesta MUST NOT incluir dos campos con el mismo dato ni datos de presentación (colores, íconos, estilos). Excepción: en las tools `procedure` y `webservice` del archivo de funciones, los nombres se derivan automáticamente de las columnas convertidas a camelCase (`COD_BARRIO` → `codBarrio`), salvo que `salida` les dé otro nombre. Elegir qué columnas exponer es responsabilidad de quien escribe el archivo, con `salida`.

#### Scenario: Sin columnas crudas ni datos de UI
- **GIVEN** el ticket #74836
- **WHEN** se invoca `obtener_contexto_ticket` con `ticketId` 74836
- **THEN** ningún nombre de campo de la respuesta está en mayúsculas con guiones bajos (por ejemplo `COD_RECLAMO`)
- **AND** la respuesta no contiene ningún campo de color de perfil ni equivalente
- **AND** cada mensaje del historial tiene una sola fecha

#### Scenario: Columnas de un procedure en camelCase
- **GIVEN** una tool `procedure` sobre `PROC_GET_BARRIOS` sin `salida`
- **WHEN** se invoca
- **THEN** ninguna propiedad de las filas está en mayúsculas con guiones bajos

### Requirement: Tipos consistentes entre tools
Un mismo dato MUST tener el mismo nombre y el mismo tipo en todas las tools. Los identificadores MUST ser enteros (el número de ticket incluido). Los booleanos MUST ser `true`/`false`, nunca 0/1. Las personas MUST representarse como un objeto `{ id, nombre }` y cada tipo de persona MUST usar siempre la misma fuente para el nombre.

#### Scenario: Número de ticket entero en todas las tools
- **GIVEN** una tarea asociada al ticket #74836
- **WHEN** se obtiene la tarea con `buscar_tareas` y el ticket con `buscar_tickets`
- **THEN** en ambas respuestas el ticket se identifica con un campo de tipo entero con valor `74836`

#### Scenario: Booleanos reales
- **WHEN** cualquier tool devuelve un indicador (por ejemplo, si un mensaje es visible para el cliente)
- **THEN** el valor es el booleano JSON `true` o `false`

#### Scenario: Mismo usuario, mismo nombre
- **GIVEN** un usuario que aparece como asignado del ticket y como dueño de una agenda del mismo ticket
- **WHEN** se invoca `obtener_contexto_ticket`
- **THEN** los dos objetos persona tienen el mismo `id` y el mismo `nombre`

### Requirement: Fechas ISO 8601 con offset
Toda fecha-hora MUST serializarse en ISO 8601 con offset explícito (por ejemplo `2026-09-28T15:44:11.925-03:00`). Las fechas sin hora MUST serializarse como `AAAA-MM-DD`.

#### Scenario: Fecha de creación con offset
- **WHEN** se obtiene el ticket #74836
- **THEN** `creadoEn` coincide con el patrón `^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?[+-]\d{2}:\d{2}$`

### Requirement: JSON sin escapado Unicode
Los textos de la respuesta (en `structuredContent` y en `content`) MUST emitir los caracteres no ASCII literalmente en UTF-8, sin secuencias `\uXXXX`.

#### Scenario: Acentos literales
- **GIVEN** un ticket cuyo historial contiene la palabra "configuración"
- **WHEN** se serializa la respuesta en el wire
- **THEN** el texto contiene "configuración" literal y no contiene `ó` ni `ó`

### Requirement: Identidad desde la configuración del proceso
La identidad de quien llama depende del transporte. En stdio (un proceso por usuario, sin autenticación) MUST salir de `MCP_COD_USUARIO`. En HTTP MUST salir de las claims del token de cada request: `COD_USUARIO` y `COD_DESARROLLADOR`. En ningún modo MUST aceptarse como parámetro de tool. Los filtros que nombran a otra persona (desarrollador, responsable, asignado) MUST aceptar un id explícito o `"yo"`, que se resuelve desde la sesión.

#### Scenario: Sin parámetro de identidad
- **WHEN** un cliente consulta `tools/list`
- **THEN** ningún `inputSchema` declara un parámetro que represente al usuario que llama

#### Scenario: "yo" resuelto por sesión
- **GIVEN** una sesión cuyo desarrollador asociado es 100936
- **WHEN** se invoca `buscar_tareas` con `desarrollador: "yo"`
- **THEN** el resultado es el mismo que con `desarrollador: 100936`

#### Scenario: Proceso sin usuario configurado
- **GIVEN** el transporte stdio
- **WHEN** se lanza el servidor sin `MCP_COD_USUARIO`
- **THEN** el proceso termina con un error que lo explica en stderr, sin escribir nada en stdout ni atender tools

#### Scenario: Identidad por token en HTTP
- **GIVEN** el transporte HTTP y dos usuarios con tokens propios (`COD_USUARIO` 15169 y 20001)
- **WHEN** cada uno invoca `buscar_tickets` con `asignadoA: "yo"`
- **THEN** cada uno recibe los tickets de su propio usuario, aunque los atienda el mismo proceso

#### Scenario: Desarrollador desde el token
- **GIVEN** el transporte HTTP y un token con `COD_DESARROLLADOR` vacío
- **WHEN** se invoca `buscar_tareas` con `desarrollador: "yo"`
- **THEN** la respuesta es el mismo error que hoy da una sesión sin desarrollador asociado

### Requirement: Annotations MCP
Toda tool MUST declarar annotations. Las tools de lectura MUST declarar `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true` y `openWorldHint: false`. Las tools de escritura MUST declarar `readOnlyHint: false` y `openWorldHint: false`; MUST declarar `destructiveHint: true` cuando cambian o borran datos existentes o envían algo visible para el cliente, e `idempotentHint: true` solo cuando repetir la llamada no produce un efecto adicional.

#### Scenario: Tools de lectura anotadas
- **WHEN** un cliente consulta `tools/list`
- **THEN** `buscar_tickets`, `obtener_tarea` y `resumir_horas` incluyen `annotations.readOnlyHint` igual a `true`

#### Scenario: Escritura visible para el cliente
- **WHEN** un cliente consulta `tools/list`
- **THEN** `actualizar_ticket` incluye `annotations.readOnlyHint: false` y `annotations.destructiveHint: true`

### Requirement: Paginación con total
Toda tool de listado de tipo `compleja` MUST aceptar `limite` (por defecto 20, máximo 100) y `desplazamiento` (por defecto 0). MUST devolver `total` (cantidad de elementos que cumplen los filtros, sin contar la paginación), `limite`, `desplazamiento` y `hayMas`. Las tools `procedure` y `webservice` no paginan: cuando declaran `maxFilas`, MUST informar `hayMas`.

#### Scenario: Segunda página
- **GIVEN** 45 tickets que cumplen los filtros
- **WHEN** se invoca `buscar_tickets` con `limite: 20` y `desplazamiento: 20`
- **THEN** la respuesta trae 20 elementos, `total: 45` y `hayMas: true`

#### Scenario: Límite fuera de rango
- **WHEN** se invoca un listado con `limite: 500`
- **THEN** la tool responde con un error de código `PARAMETRO_INVALIDO`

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

### Requirement: Logging estructurado de cada invocación
Cada invocación de tool MUST registrar un evento estructurado con: nombre de la tool, usuario de la sesión, duración en ms, cantidad de llamadas a la base, tamaño en caracteres de la respuesta y código de error si lo hubo. El evento MUST NOT incluir el token ni los textos de los tickets. En las tools de escritura MUST registrar además si fue una previsualización.

#### Scenario: Evento de log por llamada
- **WHEN** se invoca `buscar_tickets`
- **THEN** se emite un evento con los campos `tool`, `codUsuario`, `duracionMs`, `llamadasBase` y `caracteresRespuesta`

#### Scenario: Evento de una previsualización
- **WHEN** se invoca `crear_tarea` con `previsualizar: true`
- **THEN** el evento incluye `previsualizacion: true` y no incluye la descripción de la tarea

### Requirement: Sanitización de textos recibidos
Antes de ejecutar cualquier tool, de cualquier tipo, el servidor MUST quitar de cada texto de la entrada el HTML y el JavaScript ejecutable (etiquetas `script`, atributos `on*`, URLs `javascript:`). MUST recorrer también los objetos y arrays anidados y los textos que contienen un JSON. Un texto sin marcado MUST llegar sin cambios.

#### Scenario: Script en un texto
- **WHEN** se invoca una tool con `mensaje: "Hola <script>alert(1)</script>"`
- **THEN** la base recibe `Hola ` sin la etiqueta ni su contenido

#### Scenario: JSON anidado
- **GIVEN** un parámetro `json` que recibe `{ "titular": { "nombre": "<img src=x onerror=alert(1)>Ana" } }`
- **WHEN** se invoca la tool
- **THEN** la base recibe un JSON cuyo `titular.nombre` no contiene `onerror`

#### Scenario: Texto común intacto
- **WHEN** se invoca una búsqueda con `cliente: "Pérez & Hijos"` y otra con `texto: "monto < 500"`
- **THEN** el handler recibe exactamente `Pérez & Hijos` y `monto < 500`

### Requirement: Excepciones a la sanitización
Un parámetro MAY excluirse de la sanitización con `sanitizar: false` en el archivo de funciones. Los textos de los métodos webservice de categoría 100 o 200 MUST NOT sanitizarse, igual que en JKMate3.

#### Scenario: Parámetro excluido
- **GIVEN** un parámetro con `sanitizar: false`
- **WHEN** se invoca la tool con `<b>hola</b>` en ese parámetro
- **THEN** la base recibe `<b>hola</b>`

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

### Requirement: Previsualización de escrituras
Toda tool de escritura MUST aceptar `previsualizar` (booleano, por defecto `false`). Con `true` MUST resolver los nombres y validar parámetros, capacidades y alcance igual que la escritura real, y MUST NOT grabar nada. La respuesta MUST traer `previsualizacion: true` y lo que se grabaría, con las personas y los valores de catálogo ya resueltos como `{ id, nombre }` y los textos exactos que se enviarían.

#### Scenario: Mensaje al cliente previsualizado
- **GIVEN** un desarrollador con capacidad `mensajeAlCliente` y el ticket 75480
- **WHEN** invoca `actualizar_ticket` con `mensajeAlCliente: "Empezamos a trabajar en su pedido"` y `previsualizar: true`
- **THEN** la respuesta trae `previsualizacion: true`, el texto exacto del mensaje y el ticket destinatario
- **AND** el historial del ticket no tiene ningún mensaje nuevo

#### Scenario: Escritura real
- **WHEN** se invoca la misma escritura sin `previsualizar`
- **THEN** la respuesta trae `previsualizacion: false` y el objeto tal como quedó grabado

#### Scenario: Errores iguales a la escritura real
- **GIVEN** dos desarrolladores cuyo nombre contiene "Gustavo"
- **WHEN** se invoca `crear_tarea` con el desarrollador "Gustavo" y `previsualizar: true`
- **THEN** la respuesta es un error con código `AMBIGUO` y los dos candidatos, igual que sin `previsualizar`

#### Scenario: Previsualización sin capacidad
- **GIVEN** un usuario de cliente
- **WHEN** invoca `actualizar_ticket` con `notaInterna` y `previsualizar: true`
- **THEN** la respuesta es un error con código `SIN_ACCESO`
