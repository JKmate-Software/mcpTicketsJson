# Tasks

Scripts: `db-scripts/tickets-etapa-2-administradora/` (abreviado `db-scripts/…/`). Diseño: `design.md` D1 a D7. Los SP de la etapa 1 que se modifican se respaldan con la versión de `db-scripts/tickets-etapa-1-desarrollador-cliente/aplicados/`.

## 1. Configuración

- [x] 1.1 Agregar `MCP_PRESUP_SIN_RESPUESTA_DIAS` (entero > 0, por defecto 10) a `src/config.ts` y documentarla en `docs/instalacion.md` (D2); verificar con `src/config.test.ts` el valor por defecto y el rechazo de un valor no positivo

## 2. Base común (grupo G1)

- [x] 2.1 Escribir `db-scripts/…/pendientes/01-macros-mcp-tickets.sql`: INSERT en `CONFIGURACION_GENERAL` de `TICKCONFCI` (resultado ESPERANDO CONFIRMACIÓN DE CIERRE), `ESTESPCLI` (estado ESPERANDO SU RESPUESTA) y `TICKCANCEL` (resultado CANCELADO), resueltos por texto con el formato de `alta-macros-colas-trabajo.sql` de flc, y el DELETE inverso en el encabezado (D1); verificar contra `crear` con un SELECT que los tres textos existen y resuelven a 20, 101 y 100
- [x] 2.2 Escribir `db-scripts/…/pendientes/02-FN_MCP_COLA_TICKET.sql` (resultado, estado, días, umbral → una de las 7 claves o NULL, con las macros de D1) y `03-FN_MCP_PROX_ACCION_DE.sql` (resultado, estado, finalizado → `equipo`, `cliente` o NULL); verificar que ninguno tiene códigos de resultado o estado fijos en el cuerpo y que los nombres tienen 31 caracteres o menos
- [x] 2.3 Extraer de `crear` el DDL actual de `PRV_MCP_TICKETS_BASE` a `db-scripts/…/rollback/04-PRV_MCP_TICKETS_BASE-cod-estado-rollback.sql` y escribir `db-scripts/…/pendientes/04-PRV_MCP_TICKETS_BASE-cod-estado.sql` con `COD_ESTADO_RECLAMO` como última columna de salida (D1, D5); verificar con un diff que solo cambian la salida, el SELECT del último movimiento y la fecha del encabezado
- [x] 2.4 Aplicar G1 en `crear`: mostrar los scripts 01 a 04, pedir el ok explícito del usuario, ejecutar una sentencia por `execute-query` con `change: tickets-etapa-2-administradora` y registrar con `scripts/db-scripts/registrar-aplicado.ps1`; verificar que están en `aplicados/`, que las 3 macros tienen `VALOR_ENTERO` no nulo, que `RDB$VALID_BLR` sigue en 1 para todos los `PROC_MCP_*` que usan `PRV_MCP_TICKETS_BASE`, y que `FN_MCP_COLA_TICKET(12, 4, 0, 10)` devuelve `paraRevisar`
- [x] 2.5 Copiar `02`, `03` y `04` a `db/procedimientos/` y actualizar `db/README.md` (las macros nuevas van como requisito de instalación); verificar que el README lista las dos funciones y las 3 macros

## 3. Lecturas: colas y próxima acción (grupo G2 y handlers)

- [x] 3.1 Escribir `db-scripts/…/pendientes/05-PROC_MCP_LIST_TICKETS-colas.sql` (entradas `P_COLAS`, `P_PROXIMA_ACCION_DE` y `P_UMBRAL_PRESUP_DIAS` al final; salidas `COLA` y `PROXIMA_ACCION_DE`; con `P_COLAS` ignora `P_SOLO_ABIERTOS`; según D2) y su respaldo `rollback/05-…-rollback.sql`; verificar que `INVALIDO` rechaza una cola desconocida y un `P_PROXIMA_ACCION_DE` fuera de `equipo`/`cliente`
- [x] 3.2 Escribir `db-scripts/…/pendientes/06-PROC_MCP_RES_TICKETS-colas.sql` (dimensiones `COLA` y `PROXIMA_ACCION_DE`, filtros nuevos, filas `GRUPO` con `ANTIGUEDAD_PROMEDIO` y filas `ANTIGUO`, hasta 3 por cola, en una sola pasada, según D2) y su respaldo `rollback/06-…-rollback.sql`; verificar que la suma de `CANTIDAD` de las filas `GRUPO` es igual a `TOTAL`
- [x] 3.3 Escribir `db-scripts/…/pendientes/07-PROC_MCP_LIST_PRESUPUESTOS.sql` (situaciones, antigüedad, contacto, órdenes de trabajo `TPORDNTRAB` excluidas como factura, horas con `PRV_MCP_HORAS_BASE`, exceso, orden y alcance, según D4), con las horas presupuestadas marcadas A CONFIRMAR en el encabezado; verificar que el perfil 2 responde `SIN_ACCESO` y que `situacion` desconocida responde `INVALIDO`
- [x] 3.4 Aplicar G2 en `crear` con el ok explícito del usuario (scripts 05 a 07 y los respaldos de 05 y 06), por el flujo de `db-scripts/README.md`; verificar que están en `aplicados/`, que `PROC_MCP_RES_TICKETS` con `P_DIMENSION = 'COLA'` da los mismos conteos que `PROC_GET_COLAS_TRABAJO_TICKETS` salvo `esperandoConfirmacion` (Risks), y medir el tiempo de `PROC_MCP_LIST_PRESUPUESTOS` con `excedidos`, dejando el resultado en Risks del design
- [x] 3.5 Copiar `05`, `06` y `07` a `db/procedimientos/` y actualizar `db/README.md`; verificar que la tabla del README asocia `07` con `listar_presupuestos`
- [x] 3.6 Agregar a `comunes/esquemas-tickets.ts` los enums `cola` y `proximaAccionDe`, y a `comunes/filtros-tickets.ts` los filtros `colas` y `proximaAccionDe` (D7); verificar con tests unitarios que una cola desconocida responde `PARAMETRO_INVALIDO`
- [x] 3.7 Ampliar `buscar-tickets.ts` sobre `05`: filtros nuevos, `cola` y `proximaAccionDe` en cada ticket y el umbral de la configuración; verificar con `buscar-tickets.test.ts` los escenarios de `listado-tickets` de esta etapa (colas, presupuesto reciente sin cola, cancelados sin `soloAbiertos`, cola inexistente, esperando al cliente, a facturar es del equipo, ticket cerrado, frenados por nosotros) y que no se quitó ni renombró ningún campo
- [x] 3.8 Ampliar `resumir-tickets.ts` sobre `06`: saca el rechazo de `cola` y `proximaAccionDe`, completa las 7 colas con `cantidad` 0 y arma `masAntiguos`; verificar con `resumir-tickets.test.ts` los escenarios "Arranque del día", "Cola vacía", "Suma de las colas igual al total" y "Quién tiene la próxima acción"
- [x] 3.9 Implementar `listar-presupuestos.ts` sobre `07` (D6); verificar con `listar-presupuestos.test.ts` los escenarios de `presupuestos-facturacion` (pendientes hace más de 10 días, aprobados sin factura, contacto, ticket ya facturado, rechazado, orden, situación inexistente, excedidos, cliente sin acceso, externo con alcance)
- [x] 3.10 Agregar a `test/integracion/listados.test.ts` casos contra `crear` para `colas`, `proximaAccionDe` y `listar_presupuestos`; verificar que pasan con `npm run test:integracion` o el comando equivalente del repo
- [x] 3.11 Actualizar `funciones/tickets-functions.json` (filtros nuevos y `listar_presupuestos` con `readOnlyHint` y una descripción que aclara que no envía nada al cliente) y regenerar `test/datos/tools-list-tickets.json`; verificar que `npm test` pasa y que el test de contrato valida los `outputSchema` nuevos

## 4. Gestión del ticket (grupo G3 y handler)

- [x] 4.1 Extraer de `crear` el DDL actual de `PROC_MCP_UPD_TICKET` a `db-scripts/…/rollback/08-PROC_MCP_UPD_TICKET-gestion-rollback.sql` y escribir `db-scripts/…/pendientes/08-PROC_MCP_UPD_TICKET-gestion.sql`: próxima acción, asignación (solo operadores), cierre con `PROC_CERRAR_TICKET_PORTAL`, cancelación con `TICKCANCEL` y eventos realizados, validaciones y orden de grabación de D3, salidas `COLA` y `PROXIMA_ACCION_DE`; verificar que los mensajes de la etapa 1 siguen igual (mismos códigos de error) y que el SP no hace commit
- [x] 4.2 Aplicar G3 en `crear` con el ok explícito del usuario (script 08 y su respaldo); verificar que están en `aplicados/` y, con un ensayo con rollback sobre un ticket de prueba, que asignar sin próxima acción deja un solo hito nuevo, de tipo `ASIGNACION` (Risks)
- [x] 4.3 Copiar `08` a `db/procedimientos/` y actualizar `db/README.md`; verificar que el README describe `actualizar_ticket` con próxima acción, asignación y cierre
- [x] 4.4 Ampliar `actualizar-ticket.ts`: `proximaAccion`, `asignarA` y `cerrar`, resueltos con `resolver.ts` antes de abrir la transacción, "al menos un cambio" con los campos nuevos, y un resumen que diga si el ticket quedó finalizado, para facturar o cancelado; verificar con `actualizar-ticket.test.ts` los escenarios de `escritura-tickets` de esta etapa (derivar y asignar, cierre con motivo, falla parcial, sin capacidad, gerencia, asignar a un no operador, próximas acciones inválidas, pasar a esperar al cliente, cierre con presupuesto, cliente desistió, cierre sin motivo, cerrar con próxima acción, ya cerrado, para facturar, previsualizar)
- [x] 4.5 Agregar a `test/integracion/` un caso en ensayo contra `crear` que cierra, cancela y asigna un ticket real; verificar que las respuestas traen el resultado esperado y que después del rollback el ticket no cambió
- [x] 4.6 Actualizar `actualizar_ticket` en `funciones/tickets-functions.json` (parámetros nuevos; la descripción pide confirmar cierre y cancelación mostrando ticket y motivo, y ofrecer un mensaje si falta `gestionarTicket`) y regenerar `test/datos/tools-list-tickets.json`; verificar que `npm test` pasa

## 5. Medición contra la v1

- [x] 5.1 Copiar a `medicion/agente/casos.json` los casos de la etapa de `docs/casos-de-uso/tickets-prompts.json`: `adm-arranque-del-dia`, `adm-frenados-por-nosotros`, `adm-tickets-de-un-cliente`, `adm-recordatorio-presupuestos`, `adm-derivar-y-asignar`, `adm-proxima-accion-por-nombre`, `adm-cerrar-canal-externo`, `ger-quien-tiene-la-pelota` y `cli-que-espera-de-mi`; verificar que el JSON valida con el arnés y que cada caso nombra la tool que lo resuelve
- [x] ~~5.2 Correr la medición v1 contra v2 según `medicion/agente/` y dejar el resultado en la bitácora del workspace~~
  - **No se hace** (decisión del usuario, 2026-12-07). Los casos de la etapa quedan en `casos.json` (5.1); el arnés sigue con la v2 simulada de `medir-agente-v1-v2`.

## 6. Documentación y avisos

- [x] 6.1 Actualizar `README.md` y `docs/instalacion.md` con `listar_presupuestos`, los filtros y campos nuevos y las macros que tiene que tener la base; verificar que el README lista las 15 tools
- [x] 6.2 Agregar a `workspace/decisiones-mcp-tickets.md` las decisiones del 2026-12-06 (próxima acción por resultado, colas con macros y `TICKCONFCI` en lugar de `ESTPENDCLI`, `cerrar.cancelado` con eventos realizados, `asignarA` solo para operadores, antigüedad = días sin movimiento); verificar que cada fila cita este change
- [x] 6.3 Redactar el aviso para flc (Jk3OpenSpec): `ESTPENDCLI` apunta al estado RESUELTO y el contador "pendiente de confirmación" del dashboard cuenta también los PARA FACTURAR; proponer `TICKCONFCI`. Verificar que el texto queda entregado al usuario para que lo pase
- [x] ~~6.4 Confirmar con la facturista que las horas presupuestadas son la suma de `CANTIDAD` de los ítems del presupuesto (D4)~~
  - **Pasa a un change próximo** (decisión del usuario, 2026-12-07), que va a juntar las observaciones de todos los actores. Mientras tanto, D4 sigue A CONFIRMAR y `listar_presupuestos` suma las cantidades de los ítems.

## 7. Verificación integrada

- [x] 7.1 Correr `npm run lint`, `npm test`, los tests de `test/integracion/` contra `crear` y `openspec validate tickets-etapa-2-administradora --strict`; verificar que todo pasa, o que las excepciones conocidas de la etapa 1 (prospección, OAuth) son las únicas

## Workflow follow-up

- Archivar primero `tickets-etapa-1-desarrollador-cliente` y después este change, para que sus deltas de `listado-tickets` y `escritura-tickets` se apliquen en orden.
- Al archivar, listar en orden los scripts de `db-scripts/tickets-etapa-2-administradora/aplicados/` para que el usuario los aplique en `crear-prod`, verificando antes que las macros de flc y las 3 nuevas resuelven a un valor no nulo en esa base.
