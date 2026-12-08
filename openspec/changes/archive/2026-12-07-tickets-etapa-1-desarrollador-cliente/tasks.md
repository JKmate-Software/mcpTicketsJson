# Tasks

Scripts: `db-scripts/tickets-etapa-1-desarrollador-cliente/` (abreviado `db-scripts/…/`). Diseño: `design.md` D1 a D15.

## 1. Infraestructura TypeScript común

- [x] 1.1 Agregar a `src/db/firebird.ts` un modo de transacción "ensayo" que ejecuta y siempre hace rollback (D3); verificar con un test de `src/db/firebird.test.ts` que cuenta `deshechas: 1` y `confirmadas: 0`
- [x] 1.2 Reemplazar `aplicarContrato` en `src/catalogos/tickets/comunes/sp-tickets.ts` por el contrato `RESULTADO`/`COD_ERROR`/`ENTIDAD` y el mapeo de `EXC_MCP_SIN_ACCESO` por nombre de excepción (D2); verificar con tests de `sp-tickets.test.ts` para los cinco códigos, `INVALIDO` → `PARAMETRO_INVALIDO` y un mensaje que no cambia el código
- [x] 1.3 Crear `src/catalogos/tickets/comunes/escritura.ts`: transacción de escritura, rollback ante `RESULTADO=0` o excepción, ensayo con `previsualizar` y `previsualizacion` en la respuesta (D3); verificar con tests unitarios de los tres caminos (commit, error con rollback, ensayo)
- [x] 1.4 Agregar `MCP_HORAS_DUDOSAS_MAX_HORAS` (por defecto 10) a `src/config.ts`, documentarla en `docs/instalacion.md` y sumar `previsualizacion` al evento de log de las escrituras (spec `contrato-tools`); verificar con `src/config.test.ts` y `src/logger.test.ts`

## 2. Base común (grupo G1)

- [x] 2.1 Escribir `db-scripts/…/pendientes/01-PRV_MCP_SESION.sql`: perfil, usuario, desarrollador y capacidades según D1; verificar que se lo describe en el ok del grupo con su encabezado (`Change | Task | Objetivo | Inverso`) y la columna de usuario activo resuelta o marcada A CONFIRMAR
- [x] 2.2 Escribir `db-scripts/…/pendientes/02-PRV_MCP_TICKETS_BASE.sql` (estado público, `RESULTADO_RECLAMO`, días sin movimiento, última agenda y presupuesto, alcance con `FN_MCP_ACCESO_TICKET`), tomando como referencia `db/procedimientos/01-PRV_LIST_TICKETS_BASE_AG.sql`; verificar que no llama a ningún `_AG`
- [x] 2.3 Escribir `db-scripts/…/pendientes/03-PRV_MCP_TAREAS_BASE.sql` leyendo `ASIGNACION_JK3` (fecha de fin, vencida, días sin movimiento, nombres, cast de `NRO_TICKET`) según D5; verificar que no usa `GET_ASIGNACION` ni escribe tablas temporales
- [x] 2.4 Escribir `db-scripts/…/pendientes/04-PRV_MCP_HORAS_BASE.sql` con `ES_DUDOSA`, `MOTIVO_DUDA` (`SIN_DETENER` antes que `DURACION_EXCESIVA`) y el umbral por parámetro (D11); verificar que el umbral no aparece fijo en el cuerpo
- [x] 2.5 Escribir `db-scripts/…/pendientes/05-PROC_MCP_RESOLVER_NOMBRE.sql` con las fuentes, el alcance y el puntaje de D4, confirmando antes con `firebird-desarrollo` las columnas de nombre de `CLIENTES` y de tipos de tarea y la collation sin acentos; verificar que los nombres de objeto tienen 31 caracteres o menos
- [x] 2.6 Aplicar G1 en `crear`: mostrar los scripts 01 a 05, pedir el ok explícito del usuario, ejecutar una sentencia por `execute-query` con `change: tickets-etapa-1-desarrollador-cliente` y registrar con `scripts/db-scripts/registrar-aplicado.ps1`; verificar que están en `aplicados/` y que `SELECT * FROM PRV_MCP_SESION` con `USER_SESSION.COD_USUARIO` = 15169 devuelve perfil 0
- [x] 2.7 Copiar los SP de G1 a `db/procedimientos/` con la numeración nueva y actualizar `db/README.md`; verificar que la tabla del README lista cada archivo con la tool que lo usa

## 3. Lecturas (grupo G2 y handlers)

- [x] 3.1 Escribir `06-PROC_MCP_GET_TICKET`, `07-PROC_MCP_LIST_HIST_TICKET` (fuerza la visibilidad según el perfil sobre `PROC_GET_HITOS_TICKET_PORTAL`), `08-PROC_MCP_LIST_PRESUP_TICKET` y `09-PROC_MCP_LIST_ADJ_TICKET` en `db-scripts/…/pendientes/`; verificar que cada uno devuelve `COD_ERROR` y `ENTIDAD` para ticket inexistente y `SIN_ACCESO` fuera del alcance
- [x] 3.2 Escribir `10-PROC_MCP_LIST_TICKETS` (filtros de `listado-tickets` sin `proximaAccionDe`, `TOTAL`) y `11-PROC_MCP_RES_TICKETS` (`P_DIMENSION` de D12) en `db-scripts/…/pendientes/`; verificar que `11` rechaza `cola` y `proximaAccionDe` con `INVALIDO`
- [x] 3.3 Escribir `12-PROC_MCP_GET_TAREA`, `13-PROC_MCP_LIST_COMENT_TAREA` (límite y total) y `14-PROC_MCP_LIST_TAREAS` (filtros de `listado-tareas`, `TOTAL`) en `db-scripts/…/pendientes/`; verificar que todos usan `PRV_MCP_TAREAS_BASE`
- [x] 3.4 Escribir `15-PROC_MCP_LIST_AGENDA` (eventos, disponibilidad, tarea y ticket desde el evento principal, según D10) y `16-PROC_MCP_LIST_HORAS` (registros, totales confiables y dudosos) en `db-scripts/…/pendientes/`; verificar que el perfil 2 solo ve eventos visibles de su empresa
- [x] 3.5 Aplicar G2 en `crear` con el ok explícito del usuario, por el flujo de `db-scripts/README.md`; verificar que los 11 scripts están en `aplicados/` y que `SELECT * FROM PROC_MCP_GET_TICKET(74836)` devuelve el ticket
- [x] 3.6 Copiar los SP de G2 a `db/procedimientos/` y actualizar `db/README.md`; verificar que el README queda sin referencias a `PROC_GET_TICKET_AG` como fuente de una tool
- [x] 3.7 Implementar `comunes/resolver.ts` (entero, `"yo"`, nombre, coincidencia exacta, `AMBIGUO`/`NO_ENCONTRADO`) y la tool `resolver_nombre`; verificar con tests unitarios de cada camino y de `tipo` desconocido → `PARAMETRO_INVALIDO`
- [x] 3.8 Reescribir `obtener-contexto-ticket.ts` sobre `06`, `07`, `08`, `09`, `14` y `15`, con la misma forma de respuesta que hoy (incluido `resultado`) y sin `soloVisibleCliente`; verificar con `obtener-contexto-ticket.test.ts` (escenarios de `contexto-ticket`, sin campos renombrados ni quitados) y `test/integracion/contexto-ticket.test.ts` contra `crear`
- [x] 3.9 Renombrar `listar-tickets.ts` a `buscar-tickets.ts` sobre `10`, con `resultado` agregado a cada ticket, cliente por nombre y personas por nombre; verificar con `buscar-tickets.test.ts` (escenarios de `listado-tickets` de la etapa) y `test/integracion/listados.test.ts`
- [x] 3.10 Reescribir `resumir-tickets.ts` sobre `11` (D12); verificar con `resumir-tickets.test.ts` que la suma de `porEstado` es igual a `total` y que `cola` se rechaza
- [x] 3.11 Implementar `obtener-tarea.ts` y renombrar `listar-tareas.ts` a `buscar-tareas.ts` sobre `12`, `13` y `14`; verificar con tests de los escenarios de `listado-tareas`, incluido el de un desarrollador que el usuario no administra, en la integración contra `crear`
- [x] 3.12 Implementar `listar-agenda.ts` sobre `15`; verificar con tests de "mi agenda del día", "cliente ve sus agendas" y disponibilidad
- [x] 3.13 Implementar `listar-horas.ts` sobre `16`, con el umbral de la configuración; verificar con tests de los escenarios de `horas-registradas` (motivos, reloj de hoy, totales sobre todo el filtro)
- [x] 3.14 Actualizar `funciones/tickets-functions.json` con las 8 tools de lectura (descripciones que explican cuándo usar cada una y las restricciones por perfil), regenerar `test/datos/tools-list-tickets.json` y los fixtures de `test/datos/`; verificar que `npm test` pasa, que `tools/list` no tiene `listar_tickets` ni `listar_tareas`, y que el test de contrato valida cada `outputSchema`

## 4. Escrituras (grupo G3 y handlers)

- [x] 4.1 Revisar con `firebird-desarrollo` que los SP de negocio de D14 no tengan efectos externos antes del commit (UDF, tablas externas) y si `COD_ASIGNACION_JK3` y `COD_RECLAMO` salen de un generador; verificar dejando el resultado en Risks del design (riesgos del ensayo confirmados o descartados)
- [x] 4.2 Escribir `db-scripts/…/pendientes/17-SET_ASIGNACION_JK3-cod-nuevo.sql` (columna `COD_ASIGNACION_JK3_NUEVO` al final de la salida) y su respaldo `db-scripts/…/rollback/17-SET_ASIGNACION_JK3-cod-nuevo-rollback.sql` con el DDL actual extraído de `crear`; verificar con un diff que el cuerpo solo cambia en la salida
- [x] 4.3 Escribir `db-scripts/…/pendientes/18-PROC_MCP_INS_TAREA.sql` (identidad forzada desde la sesión, `gestionarTareas`, ticket existente y en alcance); verificar que no recibe ningún código de usuario ni de desarrollador creador
- [x] 4.4 Confirmar con el usuario los rótulos de las columnas del tablero (D6) y escribir `db-scripts/…/pendientes/19-PROC_MCP_UPD_TAREA.sql` (combinación con la fila actual, `UDP_ASIGNACION_JK3` y `SET_ORDEN_KANBAN_ASIGNACION`, según D7); verificar que devuelve el estado efectivo
- [x] 4.5 Confirmar la categoría de comentario de tarea y escribir `db-scripts/…/pendientes/20-PROC_MCP_INS_AVANCE_TAREA.sql` (duplicado, comentario, estado y mensaje, según D8); verificar que valida el ticket y `CAP_MENSAJE_CLIENTE` antes de grabar
- [x] 4.6 Confirmar con el responsable de la página de tickets la categoría, el origen y el resultado inicial del alta (D9), y escribir `db-scripts/…/pendientes/22-PROC_MCP_INS_TICKET.sql`; verificar que el script no tiene valores marcados A CONFIRMAR
- [x] 4.7 Escribir `db-scripts/…/pendientes/21-PROC_MCP_UPD_TICKET.sql` (mensaje visible y nota interna, capacidades según el perfil, estado resultante, según D9); verificar que el perfil 2 con nota interna responde `SIN_ACCESO`
- [x] 4.8 Confirmar cómo da de baja eventos la página de JK3 y escribir `db-scripts/…/pendientes/23-PROC_MCP_GRABAR_EVENTO.sql` (alta, cambio y baja, validación de capacidad, alcance y asistentes, superpuestos, según D10); verificar que valida todo lo que `PROC_MODIFICAR_EVENTO` y `PROC_INS_EVENTO_ASISTENTES` no validan, o que la baja quedó fuera según el riesgo del design
- [x] 4.9 Aplicar G3 en `crear` con el ok explícito del usuario (scripts 17 a 23 y 26, y los respaldos de 17 y 26); verificar que están en `aplicados/`, el respaldo en `rollback/` con fecha, y que `SET_ASIGNACION_JK3` devuelve el código nuevo en un ensayo con rollback
- [x] 4.10 Copiar `18` a `23` a `db/procedimientos/` y actualizar `db/README.md`; verificar que la tabla del README lista las 6 escrituras
- [x] 4.11 Implementar `crear-tarea.ts` y `modificar-tarea.ts` sobre `escritura.ts` y `resolver.ts`; verificar con tests de los escenarios de `escritura-tareas` (`"yo"` por defecto, ambiguo, caracteres especiales, mover en el tablero, estado inválido) y de `previsualizar`
- [x] 4.12 Implementar `registrar-avance-tarea.ts`; verificar con tests de comentario repetido, cierre, cierre previsualizado, tarea sin ticket, falta de capacidad y atomicidad (estado inválido → sin comentario)
- [x] 4.13 Implementar `actualizar-ticket.ts` (solo mensajes) y `crear-ticket.ts`; verificar con tests de los escenarios de `escritura-tickets` de la etapa (mensaje y nota, cliente responde, nota del cliente rechazada, 3000 caracteres, sin cambios, cliente en el alta)
- [x] 4.14 Implementar `guardar-evento.ts`; verificar con tests de alta de tarea con superpuestos, visita visible, evento interno, ticket y tarea a la vez, baja y fin anterior al inicio
- [x] 4.15 Sumar las 6 escrituras a `funciones/tickets-functions.json` (annotations de D14 y descripciones que piden previsualizar antes de todo lo visible para el cliente), regenerar `test/datos/tools-list-tickets.json` y probar contra `crear` en ensayo; verificar que `npm test` pasa y que una invocación con `previsualizar: true` contra `crear` no deja filas nuevas

## 5. Limpieza de los `_AG` (grupo G4)

- [x] 5.1 Escribir `db-scripts/…/pendientes/24-drop-ag-tickets.sql` (un `DROP` condicional de los 11 `_AG` en orden inverso; el respaldo son los archivos de `db/procedimientos/` en git); verificar que se puede ejecutar dos veces sin error
- [x] 5.2 Aplicar G4 en `crear` con el ok explícito del usuario y registrarlo en `aplicados/`; verificar con `SELECT` sobre `RDB$PROCEDURES` que no queda ningún `_AG` de tickets
- [x] 5.3 Borrar `db/procedimientos/01` a `11-*_AG.sql`, los wrappers `_AG` de `sp-tickets.ts` y los tests que los usan, y actualizar `db/README.md`; verificar que `grep -r "_AG" src db` no encuentra referencias de tickets y que `npm test` pasa

## 6. Medición contra la v1

- [ ] 6.1 Copiar a `medicion/agente/casos.json` los casos de la etapa de `docs/casos-de-uso/tickets-prompts.json`: los `dev-*` y `cli-*` salvo `dev-corregir-horas`, `dev-mis-metricas` y `dev-metricas-de-otro` (etapa 3), `cli-que-espera-de-mi` (etapa 2) y `cli-confirmar-resolucion` y `cli-aprobar-presupuesto` (futuro); verificar que el JSON valida con el arnés y que cada caso nombra la tool que lo resuelve
- [ ] 6.2 Correr la medición v1 contra v2 según `medicion/agente/` y dejar el resultado (caracteres, llamadas, criterio cumplido) en la bitácora del workspace; verificar que cada caso de la etapa tiene una fila con los dos valores

## 7. Documentación y avisos

- [x] 7.1 Actualizar `README.md` y `docs/instalacion.md` con las 14 tools, `previsualizar` y los códigos de error. `docs/tickets-functions.json` es el catálogo de la v1 y queda como está (decidido el 2026-12-06); verificar que ningún documento del repo nombra `listar_tickets`, `listar_tareas` o `TICKET_NO_ENCONTRADO` como tool o código de la v2, salvo `openspec/changes/archive/`, los artefactos de este change, los deltas que el archivado aplica a `openspec/specs/` y los nombres de la v1 (`docs/tickets-functions.json`, `medicion/`, que se revisa en la 6.1)
- [x] 7.2 Agregar a `workspace/decisiones-mcp-tickets.md` las decisiones del 2026-12-05 (previsualizar con ensayo, avance en una llamada, marcas de D5, `corregir_horas` en la etapa 3, `resumir_tickets` reescrita, no renombrar ni quitar campos de respuesta: solo agregar) y marcar como resueltos los pendientes que corresponden; verificar que cada fila cita este change
- [x] 7.3 Escribir `docs/migracion-etapa-1.md` para los skills de Jk3OpenSpec que usan la v2 (nombres nuevos, `resultado` agregado en `buscar_tickets`, `NO_ENCONTRADO`, `soloVisibleCliente` eliminado, escrituras nuevas) y avisarle al usuario qué skills tocar; verificar que la nota lista cada tool vieja con su reemplazo

## 8. Verificación integrada

- [x] 8.1 Correr `npm run lint`, `npm test` y los tests de `test/integracion/` contra `crear`, y `openspec validate tickets-etapa-1-desarrollador-cliente --strict`; verificar que todo pasa sin errores. Resultado del 2026-12-06: lint (ignorando `**/dist/` y `workspace/`), `npm test` (77 archivos), el ensayo con `MCP_PROBAR_ENSAYO=1` y `openspec validate --strict` pasan. Excepción conocida, aceptada por el usuario: `test/integracion/funciones.test.ts` falla porque `crear` no tiene `PROC_GET_CAT_MENSAJES_PROSP` (catálogo de prospección, ajeno a este change). `oauth.test.ts` se saltea por falta de credenciales de prueba. `npm test` necesita `TEMP` con la ruta larga: con el nombre corto 8.3 (`ALEJAN~1`), libuv aborta un worker de vitest al vigilar archivos

## Workflow follow-up

- Al archivar, listar en orden los scripts de `db-scripts/tickets-etapa-1-desarrollador-cliente/aplicados/` para que el usuario los aplique en `crear-prod`.
- Pendiente sin tarea (decidido el 2026-12-06 al hacer la 3.8): `incluirContenidoAdjuntos`, `tipoContenido` y `contenidoOmitido` de la spec `contexto-ticket` (design D14 lo pone en la entrada de `obtener_contexto_ticket`). Quedó fuera de la 3.8; sumar una tarea o pasarlo a otro change antes de archivar.
- `agendas` de `obtener_contexto_ticket` sale de `15`, que lista eventos principales con sus asistentes: se arma un elemento por asistente con el id del evento principal (decidido el 2026-12-06).
- Pasarle al responsable de la página de tickets los posibles bugs de JK3: las copias de eventos sin `COD_ASIGNACION_JK3`, `EDITAR_HORARIO_MANUAL`, que deja el registro original, `PROC_MODIFICAR_EVENTO` con `EVENTO VARCHAR(70)` (87 eventos de `crear` tienen títulos más largos) y `CAMBIAR_ESTADO_ASIGNACION`, que ya no fuerza `FINALIZADA` aunque el comentario de `SET_ORDEN_KANBAN_ASIGNACION` diga que sí (tarea 4.1).
- Quedan fuera de la 7.1 (2026-12-06): `TICKET_NO_ENCONTRADO` sigue en el enum de `src/errores.ts` (ya no se lanza, pero quitarlo cambia también el `outputSchema` de prospección y su línea base `test/datos/tools-list-prospeccion.json`), y las specs `catalogo-funciones` (escenario con `listar_tareas`) y `tools-compleja` (ejemplo con `listar_tickets`), que este change no toca con deltas.
- Estados de ticket alineados a `ESTADOS_RECLAMOS` de `crear` (decidido el 2026-12-06 al probar la 4.15): `INICIADO` pasó a `NUEVO`, `PENDIENTE` a `ESPERANDO SU RESPUESTA` y se suma `RESUELTO`. La nota de migración de la 7.3 tiene que listarlo (cambia el filtro `estados` y los valores de `estado` en las respuestas).
