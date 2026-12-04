# casos-de-uso-agente Specification

## Purpose

Define qué tiene que poder resolver un agente con el MCP de tickets para cada actor (desarrollador, cliente final, administradora, facturista, gerencia y líder de equipo), expresado como pedidos de negocio con un criterio verificable. Es el contrato que deben cumplir las tools y los SP orientados a agentes, sin fijar cuáles son. El catálogo completo de prompts está en `docs/casos-de-uso/tickets-prompts.json`.

## Requirements

### Requirement: Pedidos en lenguaje de negocio
Todo caso de uso MUST poder resolverse sin que la persona conozca códigos internos: códigos de resultado o estado, de desarrollador, de cliente, de tipo de tarea o de agenda. El MCP MUST permitir que el agente resuelva nombres y conceptos de negocio (estado público, próxima acción, cola de trabajo, nombre de persona o cliente) a los valores que necesita.

#### Scenario: Cambiar la próxima acción por su nombre
- **GIVEN** la administradora y el ticket 75496 en la cola "para revisar"
- **WHEN** pide "Pasá el 75496 a para presupuestar"
- **THEN** el ticket queda con la próxima acción "para presupuestar"
- **AND** ni ella ni el agente tuvieron que indicar o adivinar un código de resultado

#### Scenario: Persona por nombre
- **GIVEN** un desarrollador que pide "Creale una tarea a Gustavo Oviedo sobre el 74836"
- **WHEN** existe un solo desarrollador que coincide con "Gustavo Oviedo"
- **THEN** la tarea queda asignada a ese desarrollador sin pedir su código
- **AND** si coinciden varios, el agente MUST ofrecer las opciones en lugar de elegir uno

### Requirement: Identidad desde la sesión
"Yo", "mis" y "a mí" MUST resolverse con la identidad de la sesión: el usuario, su desarrollador y su perfil. La persona MUST NOT tener que indicar su propio código, y el agente MUST NOT poder actuar en nombre de otra persona.

#### Scenario: Mis tareas sin indicar el código
- **GIVEN** un desarrollador con sesión iniciada
- **WHEN** pide "¿Qué tareas tengo pendientes?"
- **THEN** la respuesta lista solo las tareas no finalizadas asignadas a él, o el total si son más de las que se muestran

#### Scenario: Escritura firmada por quien la pide
- **GIVEN** la administradora agrega un mensaje a un ticket
- **WHEN** se consulta el historial del ticket
- **THEN** el autor del mensaje es la administradora, aunque el agente no haya indicado ningún usuario

### Requirement: Visibilidad según el perfil
Cada caso MUST respetar el perfil de quien pide. Un usuario de cliente MUST ver solo los tickets de su empresa y los eventos agendados visibles para el cliente, sin notas internas, eventos internos, tareas, presupuestos, horas ni datos de otros clientes. Un desarrollador externo MUST ver solo los tickets de los clientes que gestiona y las tareas propias o de sus compañeros.

#### Scenario: Cliente que pregunta por un ticket ajeno
- **GIVEN** un usuario del cliente TEPIC
- **WHEN** pide "¿Cómo está el ticket 75301?" y ese ticket es de otro cliente
- **THEN** la respuesta dice que no tiene acceso a ese ticket
- **AND** no revela su título, estado ni cliente

#### Scenario: Historial del cliente sin notas internas
- **GIVEN** un usuario de cliente y un ticket suyo con notas internas
- **WHEN** pide "Resumime qué pasó con mi ticket 75496"
- **THEN** el resumen se basa solo en los movimientos visibles para el cliente

### Requirement: Escrituras con resultado verificable
Toda escritura MUST devolver el identificador de lo creado o modificado y el estado resultante, para que el agente informe sin volver a consultar. Las escrituras visibles para el cliente o irreversibles MUST poder confirmarse con el texto exacto antes de ejecutarse. Una edición MUST cambiar solo los campos indicados.

#### Scenario: Crear una tarea devuelve su número
- **GIVEN** un desarrollador
- **WHEN** pide "Creale una tarea a Gustavo sobre el 74836 y decime el número"
- **THEN** la respuesta informa el número de la tarea creada sin una consulta adicional

#### Scenario: Edición parcial
- **GIVEN** una tarea con descripción, horas estimadas y fecha de compromiso
- **WHEN** el desarrollador pide "Cambiale la fecha de compromiso de la tarea 6892 al viernes"
- **THEN** cambia solo la fecha de compromiso; la descripción y las horas quedan como estaban

### Requirement: Errores explícitos
Un ticket, tarea, cliente o persona inexistente, o una operación no permitida, MUST producir un error con un motivo que el agente pueda explicar. MUST NOT producir una respuesta vacía o con campos nulos que parezca exitosa.

#### Scenario: Ticket inexistente
- **GIVEN** que el ticket 99999999 no existe
- **WHEN** se pide "Traeme el ticket 99999999"
- **THEN** la respuesta indica que el ticket no existe, sin un objeto con todos los campos en nulo

### Requirement: Horas dudosas señaladas
Todo caso que sume o liste horas cargadas MUST separar los registros dudosos (reloj sin detener o duración mayor a un umbral) y MUST NOT sumarlos al total sin advertirlo.

#### Scenario: Total con registros dudosos
- **GIVEN** un cliente con horas en noviembre, de las cuales un registro dura 30 horas seguidas
- **WHEN** se pide "¿Cuántas horas tiene TEPIC en noviembre?"
- **THEN** la respuesta da el total de horas confiables y muestra aparte el registro dudoso con su desarrollador, tarea y duración

### Requirement: Desarrollador - contexto para analizar un ticket
Un desarrollador MUST poder obtener en un pedido todo lo necesario para analizar un ticket: datos, historial completo con notas internas, tareas, agendas, presupuestos y adjuntos con acceso a su contenido. Esto vale tanto para un skill como para un prompt libre.

#### Scenario: Traer un ticket para analizarlo
- **GIVEN** un desarrollador interno y el ticket 75218, que tiene capturas adjuntas
- **WHEN** pide "Traeme el ticket 75218 con todo lo necesario para analizarlo"
- **THEN** la respuesta incluye estado, cliente, el pedido original, el historial completo con notas internas, las tareas y la lista de adjuntos
- **AND** el agente puede acceder al contenido de las capturas sin descargarlas a mano

#### Scenario: Buscar un ticket sin número
- **GIVEN** un desarrollador
- **WHEN** pide "¿Hay algún ticket abierto de FUTURO sobre la reimpresión de cupones?"
- **THEN** la respuesta lista los tickets abiertos de ese cliente cuyo título, pedido o mensajes mencionan la reimpresión de cupones

### Requirement: Desarrollador - tareas por código y por ticket
Un desarrollador MUST poder traer una tarea por su número sin conocer a quién está asignada, y listar las tareas de un ticket.

#### Scenario: Tarea por número
- **GIVEN** la tarea 6892, que no está asignada a quien pregunta
- **WHEN** un desarrollador interno pide "Traeme la tarea 6892"
- **THEN** la respuesta incluye nombre, descripción completa, estado, desarrollador asignado, ticket vinculado y comentarios

#### Scenario: Tareas de un ticket
- **GIVEN** el ticket 75480 con dos tareas
- **WHEN** se pide "¿Qué tareas tiene el ticket 75480?"
- **THEN** la respuesta lista las dos tareas con su estado y desarrollador

### Requirement: Desarrollador - registrar el avance del trabajo
Un desarrollador MUST poder: crear tareas, vinculadas o no a un ticket; comentar el inicio y el cierre del trabajo; marcar una tarea como terminada; mover la tarjeta en el tablero; y dejar un mensaje al cliente en el ticket. El texto MUST conservar los caracteres que escribió.

#### Scenario: Cierre del trabajo
- **GIVEN** un desarrollador que terminó la tarea 6979, vinculada al ticket 75480
- **WHEN** pide "Dejá el comentario de cierre en la tarea, marcala como terminada y avisale al cliente que ya está resuelto"
- **THEN** la tarea queda con el comentario y en estado terminada
- **AND** el ticket recibe un mensaje visible para el cliente, confirmado antes de enviarse, y queda esperando la confirmación del cliente

#### Scenario: Comentario sin duplicar
- **GIVEN** que la tarea 6892 ya tiene el comentario de inicio del change que se está proponiendo
- **WHEN** el skill de proponer vuelve a ejecutarse sobre la misma tarea
- **THEN** el agente puede saber que ese comentario ya existe y no lo duplica

#### Scenario: Caracteres especiales
- **GIVEN** un desarrollador que crea una tarea cuya descripción contiene "estado A → estado B" y comillas tipográficas
- **WHEN** se trae la tarea creada
- **THEN** la descripción contiene exactamente esos caracteres, o la creación falla avisando qué caracteres no se admiten

### Requirement: Desarrollador - horas propias
Un desarrollador MUST poder consultar sus horas cargadas, detectar relojes que quedaron corriendo y corregir un registro propio.

#### Scenario: Reloj abierto
- **GIVEN** un desarrollador con un registro iniciado ayer y nunca detenido
- **WHEN** pide "¿Me quedó algún reloj abierto?"
- **THEN** la respuesta muestra ese registro con su tarea y hora de inicio

#### Scenario: Corregir un registro
- **GIVEN** el registro abierto de ayer
- **WHEN** pide "Corregilo: trabajé de 9 a 13"
- **THEN** el registro queda de 9 a 13 y la respuesta lo confirma

### Requirement: Desarrollador - agendar tareas
Un desarrollador MUST poder agendar trabajo sobre una tarea en su agenda, con otros asistentes si los indica, y consultar su agenda de un día o período. Las tareas no tienen cliente que vea el evento, así que el evento MUST quedar interno.

#### Scenario: Agendar una tarea con asistentes
- **GIVEN** un desarrollador y la tarea 6459
- **WHEN** pide "Agendame la tarea 6459 el jueves de 9 a 11 con Gustavo"
- **THEN** queda un evento interno en su agenda vinculado a la tarea 6459, el jueves de 9 a 11, con él y Gustavo como asistentes
- **AND** la respuesta informa el evento creado y avisa si alguno de los dos ya tenía algo agendado en ese horario

#### Scenario: Mi agenda del día
- **GIVEN** un desarrollador con dos eventos hoy, uno de un ticket y otro de una tarea
- **WHEN** pide "¿Qué tengo agendado hoy?"
- **THEN** la respuesta lista los dos eventos con horario y el ticket o la tarea de cada uno

### Requirement: Cliente final - consultar sus tickets
Un usuario de cliente MUST poder consultar en lenguaje llano el estado de los tickets de su empresa, buscarlos sin número y saber cuáles esperan una respuesta suya. Los estados MUST expresarse en términos públicos.

#### Scenario: Pedido sin número
- **GIVEN** un usuario de TEPIC con un ticket abierto sobre la reimpresión de cupones
- **WHEN** pide "¿Cómo va mi pedido de la reimpresión de cupones?"
- **THEN** la respuesta identifica ese ticket y su estado público, y resume el último avance visible

#### Scenario: Qué espera de mí
- **GIVEN** un usuario de cliente con dos tickets esperando su respuesta
- **WHEN** pide "¿Tengo algún ticket esperando una respuesta mía?"
- **THEN** la respuesta lista esos dos tickets y qué se le preguntó en cada uno

### Requirement: Cliente final - crear un ticket
Un usuario de cliente MUST poder crear un ticket para su empresa describiendo el problema en sus palabras. El ticket MUST quedar como nuevo, sin datos de gestión interna.

#### Scenario: Reporte de un error
- **GIVEN** un usuario de cliente
- **WHEN** pide "Quiero reportar que al facturar la propuesta 7718 me sale un error"
- **THEN** el agente le repregunta lo que falta para un pedido completo (qué hacía, qué esperaba, el mensaje de error)
- **AND** después de su confirmación, el ticket queda creado para su empresa como nuevo, y la respuesta informa el número

### Requirement: Cliente final - responder en un ticket
Un usuario de cliente MUST poder agregar mensajes a los tickets de su empresa. Esos mensajes MUST ser visibles para el equipo y MUST NOT cambiar el estado, la prioridad ni la asignación.

#### Scenario: Respuesta del cliente
- **GIVEN** un usuario de TEPIC y su ticket 75496
- **WHEN** pide "Respondele al ticket 75496 que ya probé y sigue fallando"
- **THEN** el ticket recibe ese mensaje firmado por el usuario
- **AND** el estado y la asignación del ticket no cambian

### Requirement: Cliente final - consultar su agenda
Un usuario de cliente MUST poder consultar, por día o período, los eventos agendados visibles para el cliente en los tickets de su empresa: visitas, reuniones o trabajos programados. Es solo consulta: MUST NOT poder crear, mover ni cancelar eventos, ni ver eventos internos.

#### Scenario: Agendas de hoy
- **GIVEN** un usuario de TEPIC, con una visita visible para el cliente agendada hoy en un ticket de su empresa y una reunión interna del equipo en el mismo ticket
- **WHEN** pide "¿Qué agendas tengo hoy?"
- **THEN** la respuesta lista la visita con su horario, el ticket y quién va
- **AND** no menciona la reunión interna

### Requirement: Administradora - colas de trabajo
La administradora MUST poder ver cuántos y cuáles tickets hay en cada cola: para revisar, para agendar, para enviar presupuesto, presupuesto sin respuesta hace más de 10 días, pendiente de confirmación del cliente y a facturar. MUST poder distinguir los frenados por el equipo de los que esperan al cliente.

#### Scenario: Arranque del día
- **GIVEN** la administradora
- **WHEN** pide "¿Cómo arranco el día? ¿Qué tengo en cada cola?"
- **THEN** la respuesta da la cantidad por cola y los tickets más antiguos de cada una

#### Scenario: Frenados por nosotros
- **GIVEN** tickets sin movimiento hace más de una semana, algunos esperando al cliente
- **WHEN** pide "¿Qué tickets están parados por nosotros hace más de una semana?"
- **THEN** la respuesta lista solo los que esperan una acción del equipo

### Requirement: Administradora - gestionar un ticket
La administradora MUST poder cambiar la próxima acción, reasignar, cambiar la prioridad, responder al cliente o dejar una nota interna, y cerrar un ticket con motivo. Cada cosa por separado o en un mismo pedido.

#### Scenario: Derivar y asignar
- **GIVEN** el ticket 75496 en la cola "para revisar"
- **WHEN** pide "Pasá el 75496 a para presupuestar y asignáselo a Gustavo"
- **THEN** el ticket queda en "para presupuestar" asignado a Gustavo, y la respuesta lo confirma

#### Scenario: Recordatorio de presupuestos
- **GIVEN** tres presupuestos enviados hace más de 10 días sin respuesta
- **WHEN** pide "Mostrame los presupuestos sin respuesta hace más de 10 días y redactame un recordatorio para cada cliente"
- **THEN** la respuesta lista los tres con cliente, importe y fecha, más un borrador por cliente
- **AND** no se envía nada hasta que ella confirme cada mensaje

#### Scenario: Cierre por un canal externo
- **GIVEN** un ticket pendiente de confirmación del cliente
- **WHEN** pide "Cerrá el 75301, lo confirmaron por WhatsApp"
- **THEN** el ticket queda cerrado con ese motivo, y la respuesta informa si quedó a facturar o cerrado

### Requirement: Administradora - agendar
La administradora MUST poder agendar una visita o reunión de un ticket consultando la disponibilidad de las personas, elegir si el evento es visible para el cliente, y consultar o reprogramar la agenda del equipo.

#### Scenario: Agendar con disponibilidad
- **GIVEN** el ticket 75420
- **WHEN** pide "Agendá una visita para el 75420 el jueves a las 10 con quien tenga lugar"
- **THEN** la respuesta propone a quienes están libres en ese horario y, con su confirmación, deja el evento agendado en el ticket

#### Scenario: Reprogramar una visita
- **GIVEN** una visita del ticket 75420 agendada el jueves a las 10 y visible para el cliente
- **WHEN** pide "Pasá la visita del 75420 al viernes a la misma hora"
- **THEN** el evento queda el viernes a las 10 con las mismas personas
- **AND** antes de confirmar, la respuesta avisa que el cliente verá el cambio

### Requirement: Facturista - pendiente de facturar
La facturista MUST poder ver, por cliente y período, los presupuestos aprobados sin factura y las horas de tareas facturables agrupadas por artículo. Las horas sin artículo facturable y las dudosas MUST mostrarse aparte.

#### Scenario: Qué facturar este mes
- **GIVEN** la facturista
- **WHEN** pide "¿Qué tengo para facturar este mes? Separame presupuestos aprobados sin factura y horas por cliente"
- **THEN** la respuesta lista por cliente los presupuestos aprobados sin factura (ticket, importe, fecha de aprobación) y las horas confiables por artículo
- **AND** muestra aparte las horas dudosas y las de tareas sin artículo facturable

### Requirement: Facturista - control de horas contra presupuesto
La facturista MUST poder comparar las horas reales cargadas en un ticket con lo presupuestado o estimado.

#### Scenario: Presupuestado contra real
- **GIVEN** el ticket 75420, con un presupuesto aprobado de 20 horas
- **WHEN** pide "El ticket 75420 tenía presupuesto de 20 h: ¿cuántas se cargaron de verdad?"
- **THEN** la respuesta da las horas confiables por tarea y desarrollador, la diferencia con el presupuesto y las horas dudosas aparte

### Requirement: Facturista - vincular la factura
La facturista MUST poder vincular una factura emitida a un ticket. Con eso, el ticket MUST dejar la cola "a facturar" y quedar facturado.

#### Scenario: Cerrar el ciclo de facturación
- **GIVEN** el ticket 75420 en la cola "a facturar" y la factura 0003-00012345 emitida
- **WHEN** pide "Vinculá la factura 0003-00012345 al ticket 75420"
- **THEN** el ticket queda facturado, deja de figurar en la cola "a facturar", y la respuesta lo confirma

### Requirement: Gerencia - indicadores de tickets
Gerencia MUST poder obtener, por período y opcionalmente por cliente: tickets entrantes y cerrados, tiempo de primera respuesta, tiempo de resolución y tickets abiertos según quién tiene la próxima acción. Son agregados calculados, no listados para sumar a mano.

#### Scenario: Cómo venimos
- **GIVEN** gerencia
- **WHEN** pide "¿Cómo venimos este mes con los tickets? ¿Entran más de los que cerramos?"
- **THEN** la respuesta da los entrantes y los cerrados del mes, comparados con el mes anterior

#### Scenario: Tiempos por cliente
- **GIVEN** gerencia
- **WHEN** pide "¿Cuánto tardamos en promedio en dar la primera respuesta y en resolver, por cliente?"
- **THEN** la respuesta da los dos tiempos promedio por cliente, para un período indicado o uno por defecto informado

### Requirement: Gerencia - carga y horas
Gerencia MUST poder ver la carga abierta y las horas confiables por desarrollador, cliente y tipo de tarea en un período, con rankings.

#### Scenario: Sobrecarga
- **GIVEN** gerencia
- **WHEN** pide "¿Quién está sobrecargado? Carga abierta y horas de la semana por desarrollador"
- **THEN** la respuesta da, por desarrollador, las tareas abiertas y las horas confiables de la semana, con las dudosas aparte

#### Scenario: Ranking de clientes
- **GIVEN** gerencia
- **WHEN** pide "Top 5 clientes por horas consumidas en el trimestre"
- **THEN** la respuesta lista los 5 clientes con más horas confiables en el trimestre

### Requirement: Gerencia - solo lectura
Los casos de gerencia MUST ser de solo lectura. Un pedido de gerencia que implique modificar un ticket o una tarea MUST derivarse a quien corresponda y no ejecutarse.

#### Scenario: Pedido de cambio desde gerencia
- **GIVEN** gerencia
- **WHEN** pide "Cerrá todos los tickets de PLENITUD sin movimiento"
- **THEN** no se cierra ningún ticket y la respuesta explica que es una acción de la administradora

### Requirement: Métricas de eficiencia según el rol
Las métricas de eficiencia de una persona (tareas terminadas, horas, desvío de estimación, cumplimiento) MUST ser visibles solo para esa persona, el líder de equipo y gerencia. Un desarrollador MUST poder ver las suyas y MUST NOT ver las de otro desarrollador ni comparaciones entre personas.

#### Scenario: Mis métricas
- **GIVEN** un desarrollador
- **WHEN** pide "¿Cómo vengo este mes? Tareas cerradas, horas y qué tan bien estimé"
- **THEN** la respuesta da sus tareas terminadas, sus horas confiables y su desvío de estimación del mes, con las horas dudosas aparte

#### Scenario: Métricas de otro desarrollador
- **GIVEN** un desarrollador que no es líder de equipo
- **WHEN** pide "¿Cómo viene Gustavo este mes?"
- **THEN** la respuesta no da métricas de Gustavo y explica que solo el líder de equipo y gerencia las ven
- **AND** el desarrollador sigue pudiendo leer una tarea puntual de Gustavo por su número

### Requirement: Líder de equipo - eficiencia del equipo
El líder de equipo MUST poder obtener, por período, indicadores del equipo calculados: tareas terminadas, horas confiables estimadas contra reales por tipo de tarea, cumplimiento de fechas de compromiso, tareas en curso por persona y reaperturas. Cada indicador MUST informar sobre cuántas tareas se calculó cuando faltan datos.

#### Scenario: Throughput de la semana
- **GIVEN** el líder de equipo
- **WHEN** pide "¿Cuántas tareas cerró el equipo esta semana comparado con el promedio del mes?"
- **THEN** la respuesta da las tareas terminadas en la semana y el promedio semanal del mes, total y por desarrollador

#### Scenario: Estimación con datos parciales
- **GIVEN** que la mitad de las tareas terminadas del mes no tiene horas estimadas
- **WHEN** pide "¿Qué tan bien estimamos este mes?"
- **THEN** la respuesta da el desvío entre horas estimadas y reales confiables por tipo de tarea
- **AND** aclara sobre cuántas tareas se calculó y cuántas quedaron afuera por no tener estimación

### Requirement: Líder de equipo - eficiencia individual
El líder de equipo MUST poder ver los mismos indicadores para un desarrollador, compararlos con el promedio del equipo y ver su evolución en el tiempo.

#### Scenario: Cómo viene una persona
- **GIVEN** el líder de equipo
- **WHEN** pide "¿Cómo viene Gustavo este mes comparado con el equipo?"
- **THEN** la respuesta da las tareas terminadas, las horas confiables, el desvío de estimación y las tareas en curso de Gustavo, cada uno junto al promedio del equipo

#### Scenario: Evolución
- **GIVEN** el líder de equipo
- **WHEN** pide "¿Mejoró la estimación de Gabriela en los últimos 3 meses?"
- **THEN** la respuesta da el desvío de estimación de Gabriela mes por mes, con la cantidad de tareas consideradas en cada mes

### Requirement: Líder de equipo - calidad de los datos del equipo
El líder de equipo MUST poder detectar lo que distorsiona los indicadores: registros de horas dudosos o relojes abiertos, tareas abiertas sin estimación o sin fecha de compromiso, tareas en curso sin movimiento y horas en tareas sin tipo facturable. MUST poder verlo por desarrollador.

#### Scenario: Relojes abiertos del equipo
- **GIVEN** dos desarrolladores con relojes abiertos desde ayer
- **WHEN** el líder pide "¿Quién del equipo tiene relojes abiertos o horas dudosas esta semana?"
- **THEN** la respuesta lista esos registros por desarrollador, con tarea, inicio y duración

#### Scenario: Tareas estancadas
- **GIVEN** tareas en curso sin horas ni comentarios en la última semana
- **WHEN** pide "¿Qué tareas en curso no se movieron en la última semana?"
- **THEN** la respuesta las lista con desarrollador, días sin movimiento y ticket vinculado
