# Design

## Context

El motivo y el alcance están en `proposal.md`. Las capas, las convenciones de los `PROC_MCP_*` y los permisos vienen de `mapa-tools-tickets` (D1 a D9, archivado). El mecanismo de escritura (transacción, `previsualizar` como ensayo, nombres resueltos en TS y errores) viene de la etapa 1 (D2 a D4), y las colas y la próxima acción, de la etapa 2 (D1). Este design no los repite.

Estado verificado en `crear` (firebird-desarrollo) el 2026-12-07, solo con lecturas:

- **Las etapas 1 y 2 están aplicadas en la base** (26 y 8 scripts en sus `aplicados/`). Esta etapa modifica `04-PRV_MCP_HORAS_BASE` y `26-PROC_MCP_RESOLVER_NOMBRE-archivada` de la etapa 1.
- **`PRV_MCP_HORAS_BASE`** ya define hora dudosa (`SIN_DETENER`, `DURACION_EXCESIVA` con umbral por parámetro) y el cliente de cada registro. No devuelve el tipo de la tarea, su artículo ni si es un descanso. La usan `16-PROC_MCP_LIST_HORAS` y `07-PROC_MCP_LIST_PRESUPUESTOS`.
- **Tipos y artículos.** `TIPO_ASIGNACION_JK3.COD_ARTICULO` es el artículo facturable: los 6 tipos de trabajo lo tienen (`HORADESA`, `HORAANAL`, `HORASQL`, `HORAUXUI`, `HORAIMPL`, `HORATEST`) y `DEFECTO` (999, `POR_DEFECTO = 1`) no. Desde septiembre, 71 registros cayeron en `DEFECTO`.
- **Registros de horas desde 2026-09-01:** 3.226. De ellos, 944 no tienen tarea, 1.567 tienen `HORARIOS_DESARROLLADORES.COD_TIPO_ASIGNACION_JK3` nulo y en 76 ese tipo difiere del actual de la tarea. 623 son de tareas con `ES_DESCANSO = 1`, que suman unas 9.300 horas porque hay relojes de descanso sin detener. Solo 1 está editado a mano.
- **No hay historial de estados de tarea, pero la reapertura está modelada.** `TR_ASIGNACION_JK3` solo registra el cambio de desarrollador. Sin embargo, `ESTADO_ASIGNACION` tiene el valor `REABIERTO` (la columna "reabierta" del tablero) y cada registro de horas guarda el estado de la tarea al iniciarse (`HORARIOS_DESARROLLADORES.ESTADO_ASIGNACION`). Desde septiembre, 22 tareas tienen registros hechos en estado `REABIERTO`; hoy hay 5 tareas en ese estado. El criterio inferido que se había previsto (un registro posterior a otro cerrado al 100 %) da 58 tareas, y solo 2 coinciden con las 22 (verificado el 2026-12-07 al aplicar).
- **Hitos de ticket.** `DET_RECLAMOS_CLIENTES.TIPO_HITO` es nulo para los mensajes y los cambios de estado, y tiene valor para `AGENDA`, `ASIGNACION`, `CAMBIO_*`, `ASOC_PRESUPUESTO`, `APROB_PRESUPUESTO`, `RECH_PRESUPUESTO` y `ASOC_FACTURA`. Los cambios de estado son mensajes visibles con el texto "Estado cambiado a …".
- **Facturas.** JK3 ya tiene `PROC_ASOCIAR_FACTURA_TICKET(P_COD_RECLAMO, P_COD_TALONARIO, P_NRO_COMPROBANTE, P_COD_USUARIO)`, que usa `abm/detalleTicketInterno`. Exige `PERMITE_FACTURAR`, tipo `Factura` y que no sea `TPORDNTRAB` (184). Rechaza los tickets finalizados y los comprobantes ya vinculados a ese ticket. Inserta en `RECLAMOS_COMPROBANTES`, pasa el ticket a `TICKFACTDO` (19, FACTURADO) con el hito "Estado cambiado a …" si cambia el estado, y graba el hito `ASOC_FACTURA`. **No** valida el cliente de la factura ni si está anulada, y no revisa el alcance MCP. Devuelve `RESULTADO`, `MENSAJE_ERROR` y `COD_MENSAJE_CLIENTE`.
- **Números de factura.** `NRO_COMPROBANTE` incluye la letra: `A-0002-00010208`. De las 31 facturas vinculadas a tickets, 9 son de otro cliente que el ticket (por ejemplo, una factura a OASIS NORTE SA en un ticket de ORGANIZACION MARTINEZ S.A.) y ninguna está anulada.
- **Equipos.** Hay un solo equipo cargado: FUTURO S.A. (externo, cliente 501777, 2 integrantes). No hay equipos internos con líder. `PROC_MCP_RESOLVER_NOMBRE` no resuelve equipos.

## Goals / Non-Goals

**Goals:**
- Las 4 tools de la etapa sobre la capa `PROC_MCP_*`, con los schemas y los ejemplos de este documento.
- Una sola definición de hora facturable, de descanso y de alcance de métricas, en la base, para todas las tools que totalizan horas o miden personas.

**Non-Goals:**
- `corregir_horas`: sigue sin confirmar con el responsable de JK3 cómo se trata el registro original (fila 36 de las decisiones). Va en otro change (decisión del usuario, 2026-12-07).
- Listados de tareas para el líder (`lid-trabajo-en-paralelo`, `lid-tareas-estancadas`, `lid-tareas-sin-estimar`) y relojes abiertos del equipo: ya los resuelven `buscar_tareas` y `listar_horas` de la etapa 1.
- Presupuestado contra real y excedidos (`fac-presupuestado-contra-real`, `fac-presupuestos-excedidos`): ya están en `listar_presupuestos` (etapa 2).
- Vincular una misma factura a varios tickets en una llamada (la variante "los tickets de TEPIC de la factura …"): el agente lista con `buscar_tickets` y llama a `vincular_factura` por ticket.
- Alta de equipos o de líderes: el MCP solo los lee (pendiente de las decisiones: dónde se dan de alta).

## Decisions

### D1. `PRV_MCP_HORAS_BASE` suma tipo, artículo y descanso

Se agregan 4 columnas de salida **al final**: `COD_TIPO_ASIGNACION_JK3`, `TIPO_ASIGNACION`, `COD_ARTICULO` y `ES_DESCANSO`. Así siguen funcionando `16` y `07`, que leen por nombre de columna. Antes de pedir el ok se verifica `RDB$VALID_BLR` de quienes dependen de ella.

- **El tipo es el de la tarea** (`ASIGNACION_JK3.COD_TIPO_ASIGNACION_JK3`). Si el registro no tiene tarea, se usa el del registro. Se eligió el tipo actual de la tarea y no el del momento del registro porque los casos `fac-horas-no-facturables` y `lid-horas-sin-tipo-facturable` buscan reclasificar tareas para facturar sus horas. Con el tipo del registro, reclasificar no cambiaría nada (spec `horas-registradas`, "Reclasificar una tarea").
- `ES_DESCANSO` = `ASIGNACION_JK3.ES_DESCANSO`; 0 si no tiene tarea.
- La definición de hora dudosa no cambia.

*Alternativa descartada:* una segunda base privada para facturación. Duplicaría el alcance y el criterio de duda, que tienen que ser uno solo (spec `horas-registradas`, "Definición única de hora dudosa").

### D2. Facturable, no facturable y descansos

En la base, una hora se clasifica así:

| Condición, en orden | Clasificación |
|---|---|
| `ES_DESCANSO = 1` | fuera de todos los totales |
| sin tarea | no facturable, `sinTarea` |
| sin cliente (ni en la tarea ni en su ticket) | no facturable, `sinCliente` |
| tipo sin `COD_ARTICULO` | no facturable, `sinArticulo` |
| resto | facturable |

- **Descansos fuera:** confirmado por la facturista el 2026-12-07 (no le sirven). Además, los descansos sin detener inflarían las dudosas con miles de horas que no son trabajo.
- **Registros sin tarea:** 944 desde septiembre. La facturista no sabe qué son: en JK3 solo las tareas juntan horas, así que pueden ser un error del sistema de tickets (2026-12-07). Muchos se superponen en el tiempo para el mismo desarrollador. Queda por investigar su origen. Se informan como no facturables `sinTarea`, así quedan a la vista en lugar de perderse.
- Las horas dudosas también se clasifican, pero nunca se suman a las confiables (spec `horas-registradas`).

### D3. `resumir_horas` sobre `PROC_MCP_RES_HORAS`

`PROC_MCP_RES_HORAS(P_DESDE, P_HASTA, P_COD_CLIENTE, P_COD_DESARROLLADOR, P_COD_EQUIPO, P_COD_RECLAMO, P_DIMENSIONES, P_UMBRAL_MIN, P_LIMITE)`:

- Lee `PRV_MCP_HORAS_BASE` y agrupa en una pasada por todas las dimensiones pedidas. Cada fila trae una columna por dimensión: `COD_CLIENTE`/`CLIENTE`, `COD_DESARROLLADOR`/`DESARROLLADOR`, `COD_TIPO`/`TIPO`, `COD_ARTICULO`, `FACTURABLE` + `MOTIVO_NO_FACTURABLE`, `CON_TICKET` y `MES` (`AAAA-MM`). Las dimensiones que no se piden vienen nulas y no parten el grupo. `P_DIMENSIONES` es un CSV que valida el SP (`INVALIDO` si trae un valor desconocido o repetido).
- **Medidas por fila:** `MIN_CONFIABLES`, `MIN_DUDOSOS`, `REGISTROS` y `REGISTROS_DUDOSOS`. Un reloj sin detener suma 0 minutos y 1 registro dudoso, igual que `listar_horas`.
- **Filas de control:** una fila `FILA = 'TOTAL'` con los totales generales, desglosados en facturable y no facturable; y, con `P_LIMITE`, una fila `FILA = 'FUERA'` con lo que quedó afuera del límite (grupos, confiables y dudosas). Las de datos son `FILA = 'GRUPO'`, ordenadas por `MIN_CONFIABLES` descendente.
- **Equipo:** filtra por los integrantes de `EQUIPOS_DES_INTEGRANTES`; si el equipo es externo, también por su cliente (D5).
- **Alcance:** el de `PRV_MCP_HORAS_BASE`. Con perfil 2 responde `SIN_ACCESO`. Un cliente fuera del alcance responde `NO_ENCONTRADO`, como `listar_horas`. No exige `verMetricasDeOtros`: la facturista y gerencia necesitan las horas por desarrollador, y `listar_horas` ya muestra esos registros (las métricas de personas son las de `metricas_tareas`).
- **Período por defecto:** el mes en curso, en la zona horaria del MCP. Lo calcula el handler y lo devuelve en `periodo`.

### D4. Métricas de tareas sobre `PROC_MCP_MET_TAREAS`

`PROC_MCP_MET_TAREAS(P_DESDE, P_HASTA, P_COD_DESARROLLADOR, P_COD_EQUIPO, P_DIMENSIONES, P_UMBRAL_MIN, P_INCLUIR_REABIERTAS)`:

- **Universo:** las tareas sin descanso de `ASIGNACION_JK3`, de los desarrolladores que permite D5. Se leen las tablas directamente, no `PRV_MCP_TAREAS_BASE` ni `PRV_MCP_HORAS_BASE`: con perfil 1 esas filtran por permiso de lectura (`FN_MCP_ACCESO_TAREA`), que le oculta a un líder las tareas de los integrantes de su equipo interno. El alcance de D5 va escrito en línea en la consulta, porque reevaluar `PRV_MCP_ALCANCE_METRICAS` por fila sería lento. La SP solo se usa para validar la persona pedida. La fecha de fin, el vencimiento y el cliente de la tarea repiten los criterios de `PRV_MCP_TAREAS_BASE`. (Ajustado el 2026-12-07 al escribir el script 07.)
- **Indicadores** (spec `metricas-equipo`, "Criterio de los indicadores de tareas"):
  - `terminadas`: `FECHA_FIN` (`MAX(HORARIO_FIN)` con `PORCENTAJE_FIN = 100`, fila 5 de las decisiones) dentro del período;
  - `enCurso`: el mismo criterio que el filtro `enCurso` de `buscar_tareas`, al momento de la consulta;
  - `vencidas`: `VENCIDA = 1` de `PRV_MCP_TAREAS_BASE`, al momento de la consulta;
  - `horasConfiables` y `horasDudosas`: los registros del período (`PRV_MCP_HORAS_BASE`) de las tareas del universo;
  - `desvio`: sobre las terminadas con `HORAS_ESTIMADAS > 0`. Es (confiables de toda la vida de la tarea − estimadas) / estimadas × 100, como promedio ponderado por horas estimadas del grupo, con un decimal, junto con `consideradas` y `sinEstimacion`;
  - `cumplimiento`: el porcentaje de terminadas con `CAST(FECHA_FIN AS DATE) <= FECHA_COMPROMISO`, sobre las que tienen fecha de compromiso, con `consideradas` y `sinCompromiso`;
  - `reaperturas`: las tareas con un registro iniciado en el período en estado `REABIERTO` (D6).
- **Dimensiones:** `desarrollador`, `tipo` y `mes`. `mes` parte `terminadas`, `desvio`, `cumplimiento` y `horas` por mes de la fecha de fin o del registro. `enCurso` y `vencidas` no tienen mes: vienen solo en la fila total, con el mes nulo.
- **Comparación:** con `P_COD_DESARROLLADOR`, el SP devuelve además una fila `FILA = 'EQUIPO'` con los indicadores sumados sobre los integrantes de los equipos activos de esa persona que la sesión puede ver (un equipo externo cuenta solo las tareas de su cliente), y con `INTEGRANTES`. El MCP divide cantidades y horas por `INTEGRANTES` para el promedio. El desvío y el cumplimiento se calculan sobre el agregado del equipo. Si la fila no viene, `SIN_COMPARACION` dice por qué: `SIN_EQUIPO` (no integra ningún equipo activo) o `SIN_PERMISO` (la sesión no ve métricas de otros: un promedio del equipo también son métricas de otros). La tool responde `comparacion: null` con ese motivo.
- **Reabiertas:** con `P_INCLUIR_REABIERTAS = 1`, filas `FILA = 'REABIERTA'` (tarea, desarrollador, ticket, fecha de la reapertura), hasta 50.

- **Horas reales del desvío** (toda la vida de la tarea): se suman con una subconsulta correlacionada sobre `HORARIOS_DESARROLLADORES` por `COD_ASIGNACION_JK3` (índice `FK_HORARIOS_DESARROLLADORES1`), con la regla de duda de `FN_MCP_MOTIVO_DUDA` (D13). Medido en `crear` el 2026-12-07 con las 411 tareas terminadas en noviembre: 107 ms. Unir `PRV_MCP_TAREAS_BASE` con una tabla derivada agrupada desde `PRV_MCP_HORAS_BASE` tardó **192 segundos**, porque Firebird reevalúa la tabla derivada en cada fila. Por eso se descartó.
- **Horas del período:** salen de `PRV_MCP_HORAS_BASE` en una rama `UNION ALL` aparte (se evalúa una sola vez), y se agregan junto con los indicadores de tareas en una consulta externa agrupada.

*Alternativa descartada:* calcular con `GET_ASIGNACION` (Risks de `mapa-tools-tickets`). Escribe en tablas temporales y filtra por `ADMIN_DESARROLLADORES`, y `PRV_MCP_TAREAS_BASE` ya replica la fecha de fin (D5 de la etapa 1). Queda medir el tiempo en una agregación de varios meses (Risks).

### D5. Alcance de las métricas en `PRV_MCP_ALCANCE_METRICAS`

Nueva privada: devuelve los desarrolladores cuyas métricas puede ver la sesión, con `COD_CLIENTE_LIMITE` (nulo = sin límite). Usa `ALCANCE_METRICAS` de `PRV_MCP_SESION`:

| `ALCANCE_METRICAS` | Desarrolladores | Límite de cliente |
|---|---|---|
| 2 (`ES_ADMIN`) | todos | ninguno |
| 1 (líder) | él mismo + los integrantes de los equipos activos que lidera | el cliente del equipo, si es externo; ninguno para él mismo |
| 0 | él mismo | ninguno |

- Si un desarrollador está en un equipo interno y en uno externo del mismo líder, vale el interno (sin límite).
- `PROC_MCP_MET_TAREAS` responde `SIN_ACCESO` si se pide una persona o un equipo fuera de esta lista, y también si no se pide nadie y la sesión no tiene desarrollador ni `verMetricasDeOtros` (spec `metricas-equipo`). Sin persona ni equipo usa toda la lista, y `"yo"` la restringe al desarrollador de la sesión.
- `resumir_horas` no la usa: su alcance es el de `listar_horas` (D3), y el filtro `equipo` lee el equipo directamente (integrantes y, si es externo, su cliente), con la misma regla de límite de cliente. (Ajustado el 2026-12-07 al escribir el script 04.)

### D6. Reapertura por el estado REABIERTO de los registros de horas

Una tarea está reabierta en el período si tiene un registro de horas iniciado en el período con `HORARIOS_DESARROLLADORES.ESTADO_ASIGNACION = 'REABIERTO'`: la marca explícita de JK3 (columna "reabierta" del tablero), guardada en cada registro. Se cuenta una vez por tarea y período, con la fecha del primer registro en ese estado. Decisión del usuario del 2026-12-07, al encontrar el estado durante la implementación; reemplaza al criterio inferido que el design había previsto.

*Alternativas descartadas:*
- **Inferirla de las horas** (un registro posterior a otro cerrado al 100 %), que era el criterio original. Ignora la marca que JK3 ya tiene y cuenta como reabierta una tarea que se retoma por un pedido nuevo.
- **La unión de los dos criterios.** Mezcla la marca explícita con una inferida que coincide poco con ella (2 de 22).
- **Un trigger que guarde el historial de `ESTADO_ASIGNACION`.** No hace falta: el estado ya viaja en cada registro de horas.

Limitación: una tarea que pasa a "reabierta" y no recibe horas en el período no cuenta. Para el retrabajo eso es lo que importa medir.

### D7. Métricas de tickets sobre `PROC_MCP_MET_TICKETS`

`PROC_MCP_MET_TICKETS(P_DESDE, P_HASTA, P_COD_CLIENTE, P_DIMENSIONES)`:

- **Universo:** los tickets que la sesión puede ver, con el mismo alcance que `PRV_MCP_TICKETS_BASE`. Con perfil 2 responde `SIN_ACCESO`. El SP lee `RECLAMOS` y `DET_RECLAMOS_CLIENTES` en una pasada agrupada (el primer cierre de cada ticket), no `PRV_MCP_TICKETS_BASE`, que calcula el último movimiento ticket por ticket. Para perfil 1 evalúa `FN_MCP_ACCESO_CLIENTE` una vez por cada cliente de un equipo externo y filtra los tickets contra esa lista: evaluar `FN_MCP_ACCESO_TICKET` por ticket tardó 6,4 s en `crear`. (Ajustado el 2026-12-07 al escribir el script 08.)
- **Fecha de cierre:** la del primer hito de `DET_RECLAMOS_CLIENTES` cuyo resultado tiene estado `FINALIZADO = 1` o es `TICKFACT` o `TICKCONFCI` (macros de la etapa 2). Si el ticket se reabrió después, el cierre que cuenta sigue siendo el primero. Confirmado por gerencia el 2026-12-07: es raro que un ticket se reabra.
- **Indicadores:**
  - `entrantes`: `RECLAMOS.FECHA_HORA` en el período;
  - `cerrados`: tickets con fecha de cierre en el período, con `cancelados` (primer cierre con el estado de `ESTCANCEL`) informado aparte, como parte de `cerrados`: un cancelado también deja de estar abierto;
  - `abiertos`: los creados hasta el fin del período sin cierre a esa fecha. Se calcula como los abiertos al inicio del período más entrantes menos cerrados acumulados, así la pasada sobre los hitos es una sola aunque haya varios meses. Verificado contra un conteo directo a fin de septiembre, octubre y noviembre de 2026;
  - `primeraRespuesta`: horas desde la creación hasta el primer mensaje con `TIPO_HITO` nulo, de una categoría visible (`CAT_MENSAJE.ES_PRIVADO = 0`), de un usuario interno (`USUARIOS.PROPIO = 1`) y que no empiece con "Estado cambiado a". Se calcula sobre los entrantes del período, con `consideradas` y `sinRespuesta`. Confirmado por gerencia el 2026-12-07 que el autor interno se distingue con `PROPIO`;
  - `resolucion`: horas desde la creación hasta el cierre, sobre los cerrados del período, sin contar los cancelados.
- Los promedios van en horas corridas con un decimal (spec `metricas-equipo`). Las horas hábiles quedan fuera de alcance.
- **Dimensiones:** `cliente` y `mes`. Con `mes`, cada indicador se asigna al mes de su fecha (creación o cierre), y `abiertos` se toma al fin de cada mes. Solo vienen los meses con algún entrante o cerrado (con `cliente` y `mes`, los de ese cliente). La fila `TOTAL` sale al final, porque se acumula de los grupos. Agrupando solo por `cliente` vienen también los clientes sin entrantes ni cerrados que tienen tickets abiertos (su backlog): el filtro de movimiento es solo por mes (visto en los tests de integración, 2026-12-07).
- **Período por defecto:** el mes en curso. Con `agruparPor: ["mes"]`, el mes en curso y los dos anteriores. Lo calcula el handler y lo devuelve en `periodo`.

### D8. `vincular_factura` sobre `PROC_MCP_INS_FACTURA_TICKET`

`PROC_MCP_INS_FACTURA_TICKET(P_COD_RECLAMO, P_FACTURA)` delega en `PROC_ASOCIAR_FACTURA_TICKET` (D3 de `mapa-tools-tickets`: delegar en JK3):

1. **Sesión.** Sin `CAP_FACTURAR`: `SOLO_LECTURA` si `SOLO_LECTURA = 1`, si no `SIN_ACCESO`.
2. **Ticket.** Si no existe o `FN_MCP_ACCESO_TICKET` = 0: `NO_ENCONTRADO` (entidad `ticket`).
3. **Factura.** Busca en `COMPROBANTES` + `TIPOS_COMPROBANTES` los comprobantes de tipo `Factura`, con `ANULADO = 0` y que no sean del tipo `TPORDNTRAB`, cuyo `NRO_COMPROBANTE` sea igual a `P_FACTURA` o termine en `'-' || P_FACTURA`. Con 0, responde `NO_ENCONTRADO` (entidad `factura`); el mensaje explica si el número es de una orden de trabajo o de un comprobante anulado. Con más de uno responde `AMBIGUO` y devuelve una fila por candidato (comprobante, cliente, fecha, importe), que el handler junta en `detalle.candidatos`.
4. **Otro cliente.** Compara `COMPROBANTES.COD_CLIENTE` con `RECLAMOS.COD_CLIENTE` y devuelve `OTRO_CLIENTE = 1` con los dos clientes. No rechaza (decisión del usuario, 2026-12-07): en `crear` 9 de las 31 facturas vinculadas son de otro cliente, y JK3 lo permite.
5. **Delegación.** Llama a `PROC_ASOCIAR_FACTURA_TICKET` con el usuario de la sesión. Su `MENSAJE_ERROR` se traduce: "ya esta finalizado" y "ya esta asociado" → `INVALIDO`; cualquier otro → `INVALIDO` con el texto de JK3.
6. **Salida.** El ticket resultante (estado, resultado, `FN_MCP_COLA_TICKET`, `FN_MCP_PROX_ACCION_DE`), la factura (comprobante, cliente, fecha, total) y el aviso.

- **Ticket que no está a facturar.** JK3 acepta cualquier ticket no finalizado, y el MCP también: la facturista puede facturar uno que todavía está en gestión. La respuesta trae el resultado anterior para que el agente lo diga.
- **Previsualizar** es el ensayo con rollback de la etapa 1 (fila 33). Consume `GEN_MENSAJES_CLIENTES`, como las demás escrituras.

*Alternativa descartada:* sumar el tipo `factura` a `resolver_nombre`. Su salida tiene `id` entero y la clave de una factura es compuesta (talonario + número). La resolución queda dentro del SP de escritura, que igual tiene que validar todo.

### D9. Equipos por nombre en `PROC_MCP_RESOLVER_NOMBRE`

Se agrega `P_TIPO = 'equipo'`: busca en `EQUIPOS_DESARROLLADORES.DESCRIPCION` los equipos activos (`FECHA_BAJA` nula) con el mismo puntaje que los otros tipos. El alcance sigue al perfil, como los demás tipos: el perfil 0 ve todos los equipos, el perfil 1 los que integra o lidera y el perfil 2 ninguno. No se filtra por `PRV_MCP_ALCANCE_METRICAS` porque el filtro `equipo` de `resumir_horas` lo usa también la facturista, que no siempre es `ES_ADMIN`. Pedir métricas de un equipo fuera del alcance lo rechaza `PROC_MCP_MET_TAREAS` con `SIN_ACCESO` (D5). Se publica también en `resolver_nombre` (enum `tipo`). (Ajustado el 2026-12-07 al escribir el script 03.)

### D13. La regla de hora dudosa en `FN_MCP_MOTIVO_DUDA`

`FN_MCP_MOTIVO_DUDA(P_INICIO, P_FIN, P_UMBRAL_MIN)` devuelve `'SIN_DETENER'`, `'DURACION_EXCESIVA'` o NULL, con la regla de D11 de la etapa 1. `PRV_MCP_HORAS_BASE` pasa a usarla (script 06, sin cambio de comportamiento) y `PROC_MCP_MET_TAREAS` la usa en la subconsulta de horas reales (D4). Así la regla sigue escrita en un solo lugar aunque las métricas no puedan leer `PRV_MCP_HORAS_BASE` por tarea. (Agregado el 2026-12-07 al escribir el script de métricas.)

*Alternativa descartada:* repetir la regla en `PROC_MCP_MET_TAREAS`. Rompe "una sola definición de hora dudosa" (spec `horas-registradas`).

### D10. Scripts de base

Van en `db-scripts/tickets-etapa-3-facturacion-metricas/pendientes/` y se confirman en 3 grupos. Los que modifican un SP existente tienen su respaldo en `rollback/` con la versión aplicada por la etapa 1.

| Grupo | Scripts |
|---|---|
| G1 base | `01-PRV_MCP_HORAS_BASE-tipo-articulo` (rollback), `02-PRV_MCP_ALCANCE_METRICAS`, `03-PROC_MCP_RESOLVER_NOMBRE-equipo` (rollback) |
| G2 lecturas | `04-PROC_MCP_RES_HORAS`, `05-FN_MCP_MOTIVO_DUDA`, `06-PRV_MCP_HORAS_BASE-motivo-duda` (rollback: la versión del script 01), `07-PROC_MCP_MET_TAREAS`, `08-PROC_MCP_MET_TICKETS` |
| G3 escritura | `09-PROC_MCP_INS_FACTURA_TICKET` |

- Todos los nombres tienen 31 caracteres o menos (el más largo, `PROC_MCP_INS_FACTURA_TICKET`, tiene 27).
- `05` y `06` se sumaron al escribir las métricas (D13), y la numeración original de `05` a `07` pasó a `07` a `09`.
- Los SP nuevos y modificados se copian a `db/procedimientos/` y se actualiza `db/README.md`. Los de G2 quedaron como `17-FN_MCP_MOTIVO_DUDA` (antes del 23, que la llama; del 01 al 17 estaban libres desde que se borró la capa `_AG`), `23` (reemplazado), `44-PROC_MCP_RES_HORAS`, `45-PROC_MCP_MET_TAREAS` y `46-PROC_MCP_MET_TICKETS`.
- Los scripts no pueden tener caracteres fuera de ISO8859_1, ni siquiera en comentarios. Al aplicar G2 hubo que cambiar un "−" tipográfico (U+2212) por "-" en el 07 y el 08, con un ok nuevo del usuario.

### D11. Tools: SP, entrada, salida y ejemplo

Siguen las convenciones de D14 de la etapa 1 (`persona`, `fechaHora`, `fecha`, `pag`, `previsualizar`). `periodo` = `{ desde: fecha, hasta: fecha }`. Las horas son números con dos decimales y los porcentajes con uno.

| Tool | SP | Entrada | Salida |
|---|---|---|---|
| `resumir_horas` | `04-PROC_MCP_RES_HORAS` | `desde?`, `hasta?: fecha`, `cliente?: int \| nombre`, `desarrollador?: int \| nombre \| "yo"`, `equipo?: int \| nombre`, `ticketId?: int`, `agruparPor?: ("cliente"\|"desarrollador"\|"tipo"\|"articulo"\|"facturable"\|"conTicket"\|"mes")[]`, `limite?: int ≥ 1` | `{ periodo, totales: { horasConfiables, horasDudosas, registrosDudosos, facturables: { horasConfiables, porcentaje }, noFacturables: { horasConfiables, porcentaje, porMotivo: { sinArticulo, sinCliente, sinTarea } } }, grupos: [{ cliente?: { id, nombre } \| null, desarrollador?: persona, tipo?: { id, nombre } \| null, articulo?: string \| null, facturable?: boolean, motivoNoFacturable?: "sinArticulo"\|"sinCliente"\|"sinTarea"\|null, conTicket?: boolean, mes?: "AAAA-MM", horasConfiables, horasDudosas, registrosDudosos }], fueraDelLimite?: { grupos, horasConfiables, horasDudosas } }` |
| `metricas_tareas` | `07-PROC_MCP_MET_TAREAS` | `desde?`, `hasta?: fecha`, `desarrollador?: int \| nombre \| "yo"`, `equipo?: int \| nombre` (excluyente con `desarrollador`), `agruparPor?: ("desarrollador"\|"tipo"\|"mes")[]`, `incluirReabiertas?: boolean` | `{ periodo, alcance: "propias"\|"equipo"\|"todos", total: indicadores, grupos: [{ desarrollador?, tipo?, mes?, ...indicadores }], comparacion?: { base: "equipo", integrantes, promedio: indicadores } \| null, motivoSinComparacion?: string, reabiertas?: [{ tarea: { id, nombre }, desarrollador: persona, ticketId: int \| null, reabiertaEl: fecha }] }`; `indicadores` = `{ terminadas, enCurso?, vencidas?, horasConfiables, horasDudosas, desvio: { porcentaje \| null, consideradas, sinEstimacion }, cumplimiento: { porcentaje \| null, consideradas, sinCompromiso }, reaperturas }` |
| `metricas_tickets` | `08-PROC_MCP_MET_TICKETS` | `desde?`, `hasta?: fecha`, `cliente?: int \| nombre`, `agruparPor?: ("cliente"\|"mes")[]` | `{ periodo, periodoPorDefecto: boolean, total: indicadores, grupos: [{ cliente?, mes?, ...indicadores }] }`; `indicadores` = `{ entrantes, cerrados, cancelados, abiertos, primeraRespuesta: { horasPromedio \| null, consideradas, sinRespuesta }, resolucion: { horasPromedio \| null, consideradas } }` |
| `vincular_factura` | `09-PROC_MCP_INS_FACTURA_TICKET` | `ticketId: int`, `factura: string(5..30)`, `previsualizar?: boolean` | `{ previsualizacion, ticket: { id, estado, resultado, resultadoAnterior, cola, proximaAccionDe }, factura: { comprobante, cliente: { id, nombre }, fecha, importe }, aviso: { codigo: "FACTURA_DE_OTRO_CLIENTE", clienteFactura, clienteTicket } \| null }` |

- **Agregado al implementar (2026-12-07; solo campos nuevos, ninguno renombrado):** las tres lecturas devuelven `periodoPorDefecto` (no solo `metricas_tickets`), así el agente sabe que el período no lo pidió el usuario. `indicadores` de `metricas_tareas` suma `registrosDudosos` (un reloj sin detener suma 0 horas pero cuenta como dudoso). `motivoSinComparacion` es un código, `SIN_EQUIPO` o `SIN_PERMISO`; la explicación va en el resumen de texto. En `comparacion.promedio`, las cantidades van con un decimal y las horas con dos; `consideradas`, `sinEstimacion` y `sinCompromiso` son los del equipo entero, sin dividir.
- **Annotations:** las tres lecturas llevan `readOnlyHint`. `vincular_factura` lleva `destructiveHint: false` e `idempotentHint: false` (la segunda llamada responde `PARAMETRO_INVALIDO`).
- **Descripciones.** `resumir_horas` explica que las dudosas nunca se suman y que los descansos no cuentan. `metricas_tareas` explica quién ve métricas de otros y sugiere, a quien no las ve, leer una tarea puntual (`dev-metricas-de-otro`). `vincular_factura` pide confirmar mostrando ticket, factura, cliente e importe, y explica que el aviso de otro cliente no bloquea.
- **`resolver_nombre`:** el enum `tipo` suma `equipo`.

**Ejemplos** (recortados; ids ilustrativos)

```json
// resumir_horas { "cliente": "TEPIC", "desde": "2026-11-01", "hasta": "2026-11-30", "agruparPor": ["articulo", "desarrollador"] }
{ "periodo": { "desde": "2026-11-01", "hasta": "2026-11-30" },
  "totales": { "horasConfiables": 42.5, "horasDudosas": 11, "registrosDudosos": 2,
    "facturables": { "horasConfiables": 39.5, "porcentaje": 92.9 },
    "noFacturables": { "horasConfiables": 3, "porcentaje": 7.1, "porMotivo": { "sinArticulo": 3, "sinCliente": 0, "sinTarea": 0 } } },
  "grupos": [
    { "articulo": "HORADESA", "desarrollador": { "id": 20044, "nombre": "Gustavo Oviedo" }, "horasConfiables": 28, "horasDudosas": 11, "registrosDudosos": 1 },
    { "articulo": "HORASQL", "desarrollador": { "id": 15169, "nombre": "Andres Pelaez" }, "horasConfiables": 11.5, "horasDudosas": 0, "registrosDudosos": 0 },
    { "articulo": null, "desarrollador": { "id": 20044, "nombre": "Gustavo Oviedo" }, "horasConfiables": 3, "horasDudosas": 0, "registrosDudosos": 1 } ] }

// resumir_horas { "desde": "2026-09-01", "hasta": "2026-11-30", "agruparPor": ["cliente"], "limite": 5 }
{ "periodo": { "desde": "2026-09-01", "hasta": "2026-11-30" }, "totales": { "horasConfiables": 1840.25, "horasDudosas": 96, "…": "…" },
  "grupos": [{ "cliente": { "id": 501777, "nombre": "FUTURO" }, "horasConfiables": 412, "horasDudosas": 20, "registrosDudosos": 3 }, "…"],
  "fueraDelLimite": { "grupos": 31, "horasConfiables": 610.5, "horasDudosas": 40 } }

// metricas_tareas { "desarrollador": "Gustavo" }
{ "periodo": { "desde": "2026-12-01", "hasta": "2026-12-31" }, "alcance": "equipo",
  "total": { "terminadas": 6, "enCurso": 2, "vencidas": 1, "horasConfiables": 31.5, "horasDudosas": 4,
    "desvio": { "porcentaje": 18.3, "consideradas": 5, "sinEstimacion": 1 },
    "cumplimiento": { "porcentaje": 80, "consideradas": 5, "sinCompromiso": 1 }, "reaperturas": 0 },
  "grupos": [],
  "comparacion": { "base": "equipo", "integrantes": 4,
    "promedio": { "terminadas": 4.5, "enCurso": 2.3, "vencidas": 0.8, "horasConfiables": 28, "horasDudosas": 2.5,
      "desvio": { "porcentaje": 22.1, "consideradas": 15, "sinEstimacion": 3 },
      "cumplimiento": { "porcentaje": 71.4, "consideradas": 14, "sinCompromiso": 4 }, "reaperturas": 0.3 } } }

// metricas_tickets { "desde": "2026-11-01", "hasta": "2026-12-31", "agruparPor": ["mes"] }
{ "periodo": { "desde": "2026-11-01", "hasta": "2026-12-31" }, "periodoPorDefecto": false,
  "total": { "entrantes": 214, "cerrados": 198, "cancelados": 12, "abiertos": 41, "…": "…" },
  "grupos": [
    { "mes": "2026-11", "entrantes": 160, "cerrados": 151, "cancelados": 9, "abiertos": 37,
      "primeraRespuesta": { "horasPromedio": 5.2, "consideradas": 148, "sinRespuesta": 12 },
      "resolucion": { "horasPromedio": 61.7, "consideradas": 142 } },
    { "mes": "2026-12", "entrantes": 54, "cerrados": 47, "cancelados": 3, "abiertos": 41, "…": "…" } ] }

// vincular_factura { "ticketId": 74939, "factura": "0002-00010207", "previsualizar": true }
{ "previsualizacion": true,
  "ticket": { "id": 74939, "estado": "FINALIZADO", "resultado": "FACTURADO", "resultadoAnterior": "PARA FACTURAR",
              "cola": null, "proximaAccionDe": null },
  "factura": { "comprobante": "A-0002-00010207", "cliente": { "id": 502081, "nombre": "OASIS NORTE SA" },
               "fecha": "2026-12-02", "importe": 3506580 },
  "aviso": { "codigo": "FACTURA_DE_OTRO_CLIENTE",
             "clienteFactura": { "id": 502081, "nombre": "OASIS NORTE SA" },
             "clienteTicket": { "id": 502316, "nombre": "ORGANIZACION MARTINEZ S.A." } } }
```

### D12. Código TypeScript

En `src/catalogos/tickets/`:
- **Handlers nuevos:** `resumir-horas.ts`, `metricas-tareas.ts`, `metricas-tickets.ts` y `vincular-factura.ts`, con sus tests.
- **`comunes/periodo.ts`** (nuevo): el período por defecto (mes en curso, o los tres últimos meses en `metricas_tickets` por mes) en la zona horaria del MCP, y la validación `desde <= hasta`. Lo usan las tres lecturas.
- **`comunes/sp-tickets.ts`:** wrappers de los 4 SP y el mapeo de las filas `TOTAL`, `GRUPO`, `FUERA`, `EQUIPO` y `REABIERTA`.
- **`comunes/resolver.ts`:** el tipo `equipo`. `resolver-nombre.ts` suma `equipo` al enum.
- **`vincular-factura.ts`:** usa `comunes/escritura.ts` (transacción y ensayo) y arma `detalle.candidatos` con las filas `AMBIGUO`.
- El umbral de horas dudosas sale de `MCP_HORAS_DUDOSAS_MAX_HORAS`, como en `listar_horas`. No hay configuración nueva.
- `funciones/tickets-functions.json` declara las 4 tools y el tipo `equipo` de `resolver_nombre`.

## Risks / Trade-offs

- **[Equipos sin cargar]** → hoy hay un solo equipo (FUTURO, externo) y ningún líder interno. Los casos `lid-*` y la comparación con el equipo no tienen datos reales en `crear`. Mitigación: los tests de integración crean un equipo de prueba dentro de una transacción con rollback. Los casos `lid-*` se miden cuando se carguen los equipos (dependencia del proposal).
- **[Tiempo de `PROC_MCP_MET_TICKETS`]** → recorre los hitos dos veces (181.000 filas en `crear`): 2,4 s para septiembre a noviembre, con perfil 0 o 1, medido el 2026-12-07 con un bloque de solo lectura. Una variante que parte cada ticket con un join contra dos filas constantes bajó a 1,9 s, pero depende del orden de join que elija el optimizador, y se descartó. Medido con el SP ya creado, al aplicar G2: 1,5 s (perfil 0) y 1,7 s (perfil 1). Si con más datos pasa de 3 segundos, guardar el primer cierre de cada ticket.
- **[Tiempo de las agregaciones]** → `PRV_MCP_HORAS_BASE` hace subconsultas por registro (nombre, cliente), y `PRV_MCP_TAREAS_BASE` calcula la fecha de fin por tarea. Un trimestre son unos 3.000 registros. Medido al escribir G2: unir las tareas con una tabla derivada sobre `PRV_MCP_HORAS_BASE` tardó 192 s, porque Firebird la reevalúa por cada fila. Mitigación: las horas reales por tarea salen de una subconsulta correlacionada indexada sobre `HORARIOS` (107 ms), con la regla de duda en `FN_MCP_MOTIVO_DUDA` (D4, D13). Medido al aplicar G2 (tarea 3.3), con los SPs ya creados: `PROC_MCP_RES_HORAS` de 2026 entero, 0,25 s; `PROC_MCP_MET_TAREAS` de septiembre a noviembre, 0,19 s.
- **[Descansos sin detener]** → suman unas 9.300 horas desde septiembre. Excluirlos (D2) evita que las dudosas pierdan sentido, pero esconde un problema de carga. Mitigación: `listar_horas` sigue mostrándolos. Se avisa a la facturista con la validación del umbral.
- **[Registros sin tarea]** → 944 desde septiembre, con superposiciones. Se informan como `sinTarea` (D2). Si resultan ser basura de JK3, se avisa al responsable de la página de horas.
- **[Reapertura solo con horas]** → una tarea que pasa a "reabierta" pero no recibe horas en el período no cuenta (D6). Mitigación: la lista de reabiertas permite revisarlas, y `buscar_tareas` con el estado reabierta muestra las que están así hoy.
- **[Factura de otro cliente]** → vincularla sin bloquear puede dejar un error de carga. Mitigación: aviso en la respuesta y en la previsualización, y la descripción pide confirmar mostrando los dos clientes.
- **[Número de factura sin letra]** → un mismo número puede existir con letras distintas. Mitigación: `AMBIGUO` con candidatos (D8).
- **[`PROC_ASOCIAR_FACTURA_TICKET` cambia]** → el MCP traduce sus mensajes por texto para distinguir finalizado y repetido. Mitigación: los dos se validan también en el SP del MCP, antes de delegar, con su propio `COD_ERROR`. El texto de JK3 queda solo como respaldo.
- **[Primera respuesta con `PROPIO`]** → si un operador externo responde, no cuenta como respuesta del equipo. Criterio confirmado por gerencia el 2026-12-07 (D7).

## Migration Plan

1. G1 se aplica en `crear` con el ok del usuario. Se verifica que `16-PROC_MCP_LIST_HORAS`, `07-PROC_MCP_LIST_PRESUPUESTOS` y `PROC_MCP_RESOLVER_NOMBRE` siguen con `RDB$VALID_BLR = 1`.
2. G2 y las tres lecturas, con su medición de tiempos.
3. G3 y `vincular_factura`.
4. Al archivar se listan los `aplicados/` en orden para `crear-prod`.

**Rollback:** los SP nuevos se borran sin efecto en JK3. `PRV_MCP_HORAS_BASE` y `PROC_MCP_RESOLVER_NOMBRE` vuelven con sus respaldos de `rollback/`. No se modifica ningún SP ni tabla de JK3.

## Open Questions

- ~~**Umbral de horas dudosas.**~~ Confirmado por la facturista el 2026-12-07: 10 horas (`MCP_HORAS_DUDOSAS_MAX_HORAS`). Cambiarlo no toca ningún SP ni schema.
- **Resolución con cierres masivos.** En noviembre de 2026 se cerraron 187 tickets creados antes de junio: hay más cerrados (505) que entrantes (324), y la resolución promedio da 3.937 horas. Hay que consultar con gerencia si informar la mediana, o excluir los tickets de más de N días, refleja mejor el servicio. Hoy se informa el promedio, como dice la spec. Respuesta de gerencia del 2026-12-07: los datos se están depurando y se deja el promedio.
- ~~**Cierre y primera respuesta (D7), descansos (D2).**~~ Confirmados el 2026-12-07 por la facturista y gerencia. La reapertura usa el estado `REABIERTO` de JK3 (D6).
- **Registros sin tarea (D2).** La facturista no sabe qué son y sospecha un error del sistema de tickets, porque en JK3 solo las tareas juntan horas. Se siguen informando como no facturables `sinTarea`, a la vista. Queda investigar su origen fuera de este change.
