# Tasks

## 1. Catálogo de prompts por actor

- [x] 1.1 Crear `docs/casos-de-uso/tickets-prompts.json` con la forma de design D2 y los casos del **desarrollador** (canal skill y prompt; perfiles interno y desarrollador-cliente): traer ticket, buscar ticket sin número, tarea por número, tareas de un ticket, crear tarea con número devuelto, edición parcial, comentar inicio sin duplicar, cierre (comentario + terminada + mensaje al cliente), mover en el tablero, caracteres especiales, reloj abierto, corregir horas y los límites del desarrollador externo. Verificar que el archivo es JSON válido y que cada caso trae `id`, `tipo`, `pedido`, `criterio`, `actor`, `canal`, `perfil`, `requirement`, `datos` y `vigencia`.
- [x] 1.2 Agregar los casos del **cliente final** (perfil usuario-cliente): estado de un pedido sin número, tickets que esperan su respuesta, resumen de un ticket sin notas internas, crear ticket con repregunta, responder en un ticket, ticket de otro cliente, y como `futuro` confirmar resolución y aprobar o rechazar un presupuesto. Verificar que todos tengan `noDebeExponer` con notas internas, tareas, horas y datos de otros clientes.
- [x] 1.3 Agregar los casos de la **administradora**: colas del día, frenados por el equipo contra esperando al cliente, presupuestos sin respuesta con borrador de recordatorio, cambiar próxima acción y asignar, responder al cliente o nota interna, cerrar por canal externo, agendar con disponibilidad y derivar a desarrollo creando una tarea. Verificar que los casos de escritura indiquen efecto y confirmación (design D4).
- [x] 1.4 Agregar los casos de la **facturista**: pendiente de facturar (presupuestos aprobados sin factura + horas por cliente y artículo), presupuestado contra real, horas no facturables (tipo sin artículo), horas dudosas antes de facturar, presupuestos con horas excedidas y vincular factura. Verificar que todo caso con horas pida separar las dudosas en su `criterio`.
- [x] 1.5 Agregar los casos de **gerencia**: entrantes contra cerrados, tiempos de primera respuesta y de resolución por cliente, sobrecarga por desarrollador, ranking de clientes por horas, quién tiene la próxima acción y el pedido de escritura derivado. Verificar que ninguno sea `tipo: escritura` salvo el caso de rechazo.

- [x] 1.6 Agregar los casos de **agenda**, sumados después del primer apply (2026-12-01): agendar una tarea con asistentes y la agenda del día del desarrollador; agenda del equipo y reprogramar una visita de la administradora; y del cliente solo la consulta de los eventos visibles para el cliente. Incluye los requirements nuevos "Desarrollador - agendar tareas" y "Cliente final - consultar su agenda", el ajuste de "Visibilidad según el perfil" y "Administradora - agendar", y el proposal. Verificar con las mismas comprobaciones de 1.x y 2.x.

- [x] 1.7 Agregar al **líder de equipo** (actor 6, sumado el 2026-12-01; interno y también desarrollador): eficiencia del equipo (tareas terminadas, estimado contra real, cumplimiento de compromisos, trabajo en paralelo, reaperturas, tickets contra trabajo interno), eficiencia individual (comparada con el equipo y su evolución) y calidad de los datos (relojes abiertos, tareas estancadas, sin estimar, tipo sin artículo facturable). Incluye tres requirements nuevos y el ajuste de proposal y design. Verificar con las comprobaciones de 1.x y 2.x, y que todo caso que calcule con horas separe las dudosas.

- [x] 1.8 Aplicar las decisiones del 2026-12-01. Visibilidad de métricas: cada desarrollador ve las suyas, el líder y gerencia ven las de todos. Se agrega el requirement "Métricas de eficiencia según el rol" con los casos `dev-mis-metricas` y `dev-metricas-de-otro`. Fecha de fin de una tarea: es dato de la tarea, calculado por `GET_ASIGNACION` (`FECHA_HORA_FIN_TAREA` = último registro de horas cerrado al 100 %). Queda documentado en el design y en los `datos` de los casos. Verificar con las comprobaciones de 2.x.

## 2. Consistencia entre spec y catálogo

- [x] 2.1 Comprobar el rastreo de design D1: todo `requirement` del catálogo existe en `specs/casos-de-uso-agente/spec.md`, todo requirement tiene al menos un caso y todo escenario de la spec tiene su caso. Verificar con un script de una sola vez (no se versiona) o una revisión manual registrada en este archivo como lista de requirements contra ids.
  - Resultado (2026-12-01, script de una sola vez): 22 requirements, 37 escenarios, 54 casos, 0 errores. Cada requirement tiene al menos un caso y cada escenario tiene un caso con su campo `escenario`.
  - Repetido después de 1.6: 24 requirements, 41 escenarios, 59 casos, 0 errores.
  - Repetido después de 1.7: 27 requirements, 47 escenarios, 71 casos, 0 errores.
  - Repetido después de 1.8: 28 requirements, 49 escenarios, 73 casos, 0 errores.
- [x] 2.2 Comprobar el vocabulario de design D3: ningún `pedido` ni `criterio` contiene códigos de resultado, de usuario, de desarrollador ni de tipo. Verificar buscando números de 3 o más dígitos que no sean de ticket, tarea, factura ni cliente nombrado.
- [x] 2.3 Ejecutar `openspec validate catalogo-casos-uso-tickets --strict` y verificar que pase sin errores ni advertencias.

## 3. Validación con los actores

- [x] 3.1 Revisar los casos del desarrollador contra los skills de Jk3OpenSpec (`_shared/tickets-y-tareas.md`, `crear-tarea-dev`, `jkmate-propose`, `jkmate-archive`, `jkmate-update`): cada fricción del proposal tiene al menos un caso que la cubre. Verificar dejando la correspondencia fricción → id de caso en el `description` del catálogo o en esta tarea.
  - Traer un ticket exige dos llamadas y armar el resumen a mano → `dev-traer-ticket`
  - No hay detalle de tarea por código (lista por desarrollador con rango de fechas) → `dev-tarea-por-numero`
  - `crear_tarea` no devuelve el código creado → `dev-crear-tarea-con-numero`
  - No hay tareas de un ticket → `dev-tareas-de-ticket`
  - `editar_tarea` pisa los campos no enviados → `dev-edicion-parcial`
  - No se puede marcar una tarea como terminada → `dev-cierre-del-trabajo`
  - Códigos de resultado hardcodeados → `adm-proxima-accion-por-nombre`, `dev-cierre-del-trabajo` (el ticket queda esperando la confirmación del cliente sin indicar un código)
  - Los adjuntos no llegan por el MCP → `dev-traer-ticket`
  - Ticket inexistente con campos en nulo → `dev-ticket-inexistente`
  - Charset ISO-8859-1 rompe caracteres → `dev-caracteres-especiales`
  - "Quién soy yo" a mano → `dev-mis-tareas-pendientes`
  - No se sabe si ya se comentó → `dev-comentar-inicio-sin-duplicar`
  - Carga de horas solo desde el portal → `dev-reloj-abierto`, `dev-corregir-horas`
  - Agendar una **tarea** (hoy lo hace un skill personal escribiendo directo en Firebird) → `dev-agendar-tarea`, `dev-mi-agenda-del-dia` (agregado en 1.6)
- [x] 3.2 Validar con la administradora, la facturista y gerencia sus casos (agregar, corregir o pasar a `futuro`) y registrar los cambios en el catálogo. Verificar que cada actor tenga al menos un caso marcado como validado (campo `validado: true`).
  - 2026-12-01: el usuario dio por buenos todos los casos de administradora (13), facturista (7) y gerencia (7), sin cambios. Los 27 quedaron con `validado: true`. Los casos del líder de equipo, sumados ese mismo día, quedan sin validar.

## Workflow follow-up

- Resolver en el change de tools las preguntas abiertas del proposal: umbral de horas dudosas, indicadores de gerencia, destino de `funciones/tickets-ws-functions.json` y catálogo de estados.
- Copiar los casos que correspondan a `medicion/agente/casos.json` cuando existan las tools nuevas.
- Archivar el change cuando se complete la revisión; la spec `casos-de-uso-agente` pasa a `openspec/specs/`.
