# Spec Delta

## ADDED Requirements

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

## MODIFIED Requirements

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

### Requirement: Paginación con total
Toda tool de listado de tipo `compleja` MUST aceptar `limite` (por defecto 20, máximo 100) y `desplazamiento` (por defecto 0). MUST devolver `total` (cantidad de elementos que cumplen los filtros, sin contar la paginación), `limite`, `desplazamiento` y `hayMas`. Las tools `procedure` y `webservice` no paginan: cuando declaran `maxFilas`, MUST informar `hayMas`.

#### Scenario: Segunda página
- **GIVEN** 45 tickets que cumplen los filtros
- **WHEN** se invoca `buscar_tickets` con `limite: 20` y `desplazamiento: 20`
- **THEN** la respuesta trae 20 elementos, `total: 45` y `hayMas: true`

#### Scenario: Límite fuera de rango
- **WHEN** se invoca un listado con `limite: 500`
- **THEN** la tool responde con un error de código `PARAMETRO_INVALIDO`

### Requirement: Logging estructurado de cada invocación
Cada invocación de tool MUST registrar un evento estructurado con: nombre de la tool, usuario de la sesión, duración en ms, cantidad de llamadas a la base, tamaño en caracteres de la respuesta y código de error si lo hubo. El evento MUST NOT incluir el token ni los textos de los tickets. En las tools de escritura MUST registrar además si fue una previsualización.

#### Scenario: Evento de log por llamada
- **WHEN** se invoca `buscar_tickets`
- **THEN** se emite un evento con los campos `tool`, `codUsuario`, `duracionMs`, `llamadasBase` y `caracteresRespuesta`

#### Scenario: Evento de una previsualización
- **WHEN** se invoca `crear_tarea` con `previsualizar: true`
- **THEN** el evento incluye `previsualizacion: true` y no incluye la descripción de la tarea
