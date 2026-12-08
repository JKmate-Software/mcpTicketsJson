# Design

## Context

El motivo y el alcance están en `proposal.md`. Las capas, las convenciones de los `PROC_MCP_*` y los permisos vienen de `mapa-tools-tickets` (D1 a D9, archivado). El mecanismo de escritura (transacción, `previsualizar` como ensayo, nombres resueltos en TS y errores) viene de la etapa 1 (`tickets-etapa-1-desarrollador-cliente`, D2 a D4). Este design no los repite.

Estado verificado en `crear` (firebird-desarrollo) el 2026-12-06, solo con lecturas:

- **La etapa 1 está aplicada.** Sus 26 scripts están en `db-scripts/tickets-etapa-1-desarrollador-cliente/aplicados/`. Los que esta etapa modifica son `02-PRV_MCP_TICKETS_BASE`, `10-PROC_MCP_LIST_TICKETS`, `11-PROC_MCP_RES_TICKETS` (hoy rechaza `COLA` y `PROXIMA_ACCION_DE`) y `21-PROC_MCP_UPD_TICKET` (hoy solo mensajes).
- **`PRV_MCP_TICKETS_BASE`** devuelve el resultado actual (`COD_RESULTADO_RECLAMO`), `FINALIZADO`, el asignado (`COD_USUARIO_DESTINO` del último hito), `CONTACTO` y `DIAS_SIN_MOVIMIENTO`. Para tickets, este último ya son los días desde el último hito, el mismo criterio que las colas de JK3. No devuelve el código de estado.
- **Catálogo de flc aplicado.** Los nombres de `crear` no son los del design de flc:

| Resultado | Cód. | Estado (cód.) | `FINALIZADO` |
|---|---|---|---|
| PARA REVISAR | 12 | NUEVO (4) | 0 |
| PARA PRESUPUESTAR | 11 | EN TRÁMITE (2) | 0 |
| PARA AGENDAR / PARA ENVIAR PRESUPUESTO / EN GESTIÓN | 13 / 14 / 15 | EN TRÁMITE (2) | 0 |
| PRESUPUESTO PENDIENTE APROBACIÓN / ESPERANDO INFORMACIÓN DEL CLIENTE | 8 / 21 | ESPERANDO SU RESPUESTA (101) | 0 |
| PARA FACTURAR / ESPERANDO CONFIRMACIÓN DE CIERRE | 18 / 20 | RESUELTO (9) | 0 |
| FINALIZADO OK / FACTURADO | 5 / 19 | FINALIZADO (3) | 1 |
| CANCELADO / PRESUPUESTO RECHAZADO | 100 / 7 | CANCELADO (100) | 1 |

- **Macros de flc** (`CONFIGURACION_GENERAL`, leídas con `PROC_GET_CONFIG_GENERAL_X_MACRO`). Son resultados: `COLREVISAR`=12, `COLAGENDAR`=13, `COLENVPRES`=14, `EST10DIAS`=8, `TICKFACT`=18, `TICKCIERRE`=5. Son estados: `ESTCANCEL`=100 y **`ESTPENDCLI`=9 (RESUELTO)**. El dashboard de JK3 (`PROC_GET_COLAS_TRABAJO_TICKETS`) cuenta "pendiente de confirmación" por el estado 9, así que también cuenta los PARA FACTURAR (ver Risks).
- **`PROC_INS_MEN_TICKET_PORTAL`** (15 parámetros) ya hace la próxima acción y la asignación. Con `P_NUEVO_COD_RESULTADO_RECLAMO` graba el hito "Estado cambiado a …". Con `P_COD_USUARIO_DESTINO` graba el hito `ASIGNACION` y la notificación "Ticket asignado" (`PROC_INS_NOTIF_MSJ_TICKET`, una fila que se procesa después del commit). El cambio de resultado exige `DE_CREAR = 1`. Su validación inicial **no** cuenta `P_COD_USUARIO_DESTINO`: una llamada que solo asigna responde "Debe indicar un mensaje…".
- **`PROC_CERRAR_TICKET_PORTAL(ticket, usuario, motivo)`** exige `DE_CREAR = 1`, rechaza los tickets con `FINALIZADO`, `CERRADO` o `ARCHIVADO` y delega en `PRV_CERRAR_RECLAMO`. Ese SP elige `TICKFACT` si el ticket tiene un presupuesto aprobado sin factura (las órdenes de trabajo `TPORDNTRAB` no cuentan como factura) y si no, `TICKCIERRE`. Además graba el motivo como mensaje visible y marca los eventos del ticket como realizados. **PARA FACTURAR no está finalizado**, así que el SP de JK3 deja cerrar de nuevo un ticket que ya está para facturar.
- **Cancelar.** No hay un SP de negocio para cancelar. Los 586 hitos CANCELADO de los últimos 180 días son una limpieza masiva del 2026-11-02, hecha con `MENSAJES_CLIENTES` + `DET_RECLAMOS_CLIENTES`.
- **Permisos.** Los 2 usuarios con `PUEDE_PRESUPUESTAR = 1` (capacidad `gestionarTicket`) también tienen `DE_CREAR = 1`. Hoy no hay nadie que el MCP deje gestionar y JK3 rechace.
- **Presupuestos.** `RECLAMOS_COMPROBANTES` tiene `APROBADO` (1 aprobado, 0 rechazado, NULL pendiente), `FECHA_HORA_APROBO` y `COD_USUARIO_APROBO`. Los ítems están en `DET_COMPROBANTES`. Los últimos 5 presupuestos de `crear` tienen un solo ítem, "Desarrollo de software", con `CANTIDAD` = horas: 2,000 → $100 y 6,000 → $300.

## Goals / Non-Goals

**Goals:**
- Colas, quién tiene la próxima acción, gestión del ticket y presupuestos sobre la capa `PROC_MCP_*`, con los schemas y los ejemplos de este documento.
- Una sola definición de cola y de próxima acción, en la base, para las tres tools que la exponen.

**Non-Goals:**
- Corregir el contador "pendiente de confirmación" del dashboard de JK3: es de flc. Se avisa (Risks).
- `cola` y `proximaAccionDe` en `obtener_contexto_ticket`: ninguna spec lo pide.
- Sumar `proximaAccion` a `registrar_avance_tarea` (Open Question de la etapa 1): `dev-cierre-del-trabajo` se resuelve con `actualizar_ticket`. El desarrollador que no tiene `gestionarTicket` recibe `SIN_ACCESO` y el agente le ofrece dejar un mensaje.
- Reasignación masiva (la variante "todos los tickets de Gustavo a Andrés"): el agente lista con `buscar_tickets`, confirma la lista e invoca `actualizar_ticket` por cada ticket.
- Aprobar o rechazar presupuestos (`cli-aprobar-presupuesto`, futuro).

## Decisions

### D1. Cola y próxima acción en dos funciones, sobre macros

```
 PRV_MCP_TICKETS_BASE  (+ COD_ESTADO_RECLAMO, última columna de salida)
        |  COD_RESULTADO_RECLAMO, COD_ESTADO_RECLAMO, FINALIZADO, DIAS_SIN_MOVIMIENTO
        v
 FN_MCP_COLA_TICKET(resultado, estado, dias, umbral)  -> 'paraRevisar' | ... | NULL
 FN_MCP_PROX_ACCION_DE(resultado, estado, finalizado) -> 'equipo' | 'cliente' | NULL
        |
        v
 PROC_MCP_LIST_TICKETS / PROC_MCP_RES_TICKETS / PROC_MCP_UPD_TICKET
```

- **Funciones y no columnas de `PRV_MCP_TICKETS_BASE`.** La cola depende del umbral de días (D4 de `mapa-tools-tickets`: un parámetro, con el valor por defecto en la configuración del MCP). Sumarle un parámetro de entrada a `PRV_MCP_TICKETS_BASE` obligaría a tocar a todos los que la llaman (`06`, `10`, `11`, `21`, `22` y `23`; ver D5), porque pasan los parámetros por posición. Una columna de salida al final, en cambio, no rompe a nadie. Las dos funciones son puras y las usan los tres públicos.
- **Los códigos salen de macros, nunca del texto del catálogo**, igual que en flc. Se reusan `COLREVISAR`, `COLAGENDAR`, `COLENVPRES`, `EST10DIAS`, `TICKFACT` y `ESTCANCEL`. Se agregan 3 macros (script `01`, mismo formato que `alta-macros-colas-trabajo.sql` de flc):

| Macro | Apunta a | Para qué |
|---|---|---|
| `TICKCONFCI` | resultado ESPERANDO CONFIRMACIÓN DE CIERRE (20) | cola `esperandoConfirmacion` y próxima acción del cliente |
| `ESTESPCLI` | estado ESPERANDO SU RESPUESTA (101) | próxima acción del cliente (resultados 8 y 21) |
| `TICKCANCEL` | resultado CANCELADO (100) | `cerrar.cancelado` (D3) |

- **Cola** (spec `listado-tickets`). `paraRevisar`, `paraAgendar`, `paraEnviarPresupuesto` y `paraFacturar` salen de su macro de resultado. `presupuestoSinRespuesta` es `EST10DIAS` con `dias > umbral`, el mismo `FECHA_ORDEN < CURRENT_DATE - 10` del dashboard. `esperandoConfirmacion` es `TICKCONFCI` y `cancelados` es el estado `ESTCANCEL`. Cualquier otro caso devuelve NULL.
- **Próxima acción.** Con `FINALIZADO = 1` devuelve NULL. Es `cliente` si el estado es `ESTESPCLI` o el resultado es `TICKCONFCI`, y `equipo` en cualquier otro caso. Así lo confirmó el usuario el 2026-12-06: por resultado.
- *Alternativa descartada:* usar `ESTPENDCLI` como el dashboard. Mete los PARA FACTURAR en "esperando confirmación" y los haría del cliente.
- *Alternativa descartada:* obtener el estado 101 como "el estado padre de `EST10DIAS`" para no crear `ESTESPCLI`. Es una regla implícita y se rompe sin aviso si se reorganiza el catálogo.

### D2. Colas y próxima acción en las lecturas

- **`PROC_MCP_LIST_TICKETS`** suma al final las entradas `P_COLAS` (CSV de las 7 claves), `P_PROXIMA_ACCION_DE` y `P_UMBRAL_PRESUP_DIAS`, y las salidas `COLA` y `PROXIMA_ACCION_DE`. Con `P_COLAS` le pasa `P_SOLO_ABIERTOS = 0` a la base y filtra por `COLA`: es la regla de "con `colas` se ignora `soloAbiertos`". El filtro `proximaAccionDe` (ya en la spec, pendiente desde la etapa 1) se resuelve acá.
- **`PROC_MCP_RES_TICKETS`** acepta las dimensiones `COLA` y `PROXIMA_ACCION_DE` y los mismos filtros nuevos. Suma las salidas `FILA`, `ANTIGUEDAD_PROMEDIO` y las de un ticket (`COD_RECLAMO`, `TITULO`, `COD_CLIENTE`, `CLIENTE`, `COD_USUARIO_ASIG`, `USUARIO_ASIG`, `ANTIGUEDAD`):
  - `FILA = 'GRUPO'`: una fila por clave, con `CANTIDAD` y, para `COLA` y `PROXIMA_ACCION_DE`, `ANTIGUEDAD_PROMEDIO` (promedio de `DIAS_SIN_MOVIMIENTO`, con un decimal).
  - `FILA = 'ANTIGUO'`, solo con `COLA`: hasta 3 por cola, con `ROW_NUMBER() OVER (PARTITION BY cola ORDER BY DIAS_SIN_MOVIMIENTO DESC, COD_RECLAMO)`.
  - Una sola pasada sobre la base, como el dashboard. *Alternativa descartada:* que la tool llame 7 veces a `PROC_MCP_LIST_TICKETS` con `limite: 3`; serían 7 recorridos completos de `PRV_MCP_TICKETS_BASE`.
  - El MCP completa con `cantidad: 0` las colas que no aparecen y arma `masAntiguos`.
- **Umbral.** `MCP_PRESUP_SIN_RESPUESTA_DIAS`, por defecto 10, en `src/config.ts`. Lo pasan las tres tools.

### D3. Gestión del ticket en `PROC_MCP_UPD_TICKET`

Se le suman, al final, `P_COD_RESULTADO_NUEVO`, `P_COD_USUARIO_ASIGNAR`, `P_MOTIVO_CIERRE`, `P_CANCELAR` y `P_UMBRAL_PRESUP_DIAS`, y las salidas `COLA` y `PROXIMA_ACCION_DE`. El handler TS resuelve antes los nombres: `proximaAccion` con el tipo `proximaAccion` y `asignarA` con el tipo `persona` (D4 de la etapa 1).

Validaciones, todas antes de grabar:
1. Sesión, `SOLO_LECTURA`, ticket existente y alcance, como hoy.
2. Si hay próxima acción, asignación o cierre, hace falta `CAP_GESTIONAR_TICKET`; si no, `SIN_ACCESO`.
   - `asignarA` solo admite operadores (`USUARIOS.DE_CREAR = 1`): si no lo es → `INVALIDO` (confirmado por el usuario el 2026-12-06).
3. `P_COD_RESULTADO_NUEVO` y `P_MOTIVO_CIERRE` no pueden venir juntos → `INVALIDO`.
4. Próxima acción → `INVALIDO` si el resultado no está activo, si su estado tiene `FINALIZADO = 1` ("para cerrar usá `cerrar`") o si es `TICKFACT`. FACTURADO ya queda afuera por estar finalizado.
5. Cierre → `INVALIDO` si el motivo está vacío, si el ticket ya está finalizado o si su resultado es `TICKFACT` ("ya está cerrado y pendiente de facturar").

Orden de grabación, en la transacción de la tool:
1. **Próxima acción y/o asignación:** una llamada a `PROC_INS_MEN_TICKET_PORTAL` con `P_NUEVO_COD_RESULTADO_RECLAMO` y `P_COD_USUARIO_DESTINO`, y `P_MENSAJE` en NULL. Si solo se asigna, se pasa como resultado nuevo **el actual**. Con eso se cumple su validación inicial y no se graba ningún hito de estado, porque el SP solo cambia el estado si el resultado es distinto.
2. **Mensaje al cliente y nota interna:** como en la etapa 1. Quedan con el resultado y el asignado nuevos.
3. **Cierre:**
   - Sin `cancelado`: `PROC_CERRAR_TICKET_PORTAL`. La decisión de facturar sigue en JK3 (`PRV_CERRAR_RECLAMO`).
   - Con `cancelado`: `PROC_INS_MEN_TICKET_PORTAL` con `P_NUEVO_COD_RESULTADO_RECLAMO = TICKCANCEL` y el motivo como `P_MENSAJE` visible (igual que el motivo de un cierre normal). Después, `UPDATE EVENTOS SET REALIZADO = 1 WHERE COD_RECLAMO = ...`, el mismo efecto que `PRV_CERRAR_RECLAMO` (confirmado por el usuario el 2026-12-06). Es la única escritura directa del SP: JK3 no tiene un SP que la haga sola.
   - Un `OK = 0` de cualquier SP de negocio → `INVALIDO` con su `ERROR_MSG`. La tool hace rollback de todo (escritura atómica).
4. Lee el ticket resultante de `PRV_MCP_TICKETS_BASE` y le calcula `COLA` y `PROXIMA_ACCION_DE`.

- *Alternativa descartada:* INSERT directo del hito de cancelación, como la limpieza masiva. Se perderían la validación de operador y el formato de hito de JK3.
- *Alternativa descartada:* sumarle a `PROC_INS_MEN_TICKET_PORTAL` una rama "solo asignar". Es un SP de negocio de JK3 y el atajo del resultado actual no lo necesita.

### D4. `listar_presupuestos` sobre `PROC_MCP_LIST_PRESUPUESTOS`

`PROC_MCP_LIST_PRESUPUESTOS(P_SITUACION, P_COD_CLIENTE, P_COD_RECLAMO, P_ANTIGUEDAD_MIN, P_INCLUIR_HORAS, P_UMBRAL_HORAS_MIN, P_LIMITE, P_DESPLAZAMIENTO)` es nuevo. `PROC_MCP_LIST_PRESUP_TICKET` (`08`) sigue siendo el de un solo ticket para `obtener_contexto_ticket`.

- **Fuente.** `RECLAMOS_COMPROBANTES` + `COMPROBANTES` + `TIPOS_COMPROBANTES` con `TIPO_COMPROBANTE = 'Presupuesto'` y no anulados, el criterio de `08` y de `PRV_MCP_TICKETS_BASE`. El ticket, el cliente y el contacto (`RECLAMOS.CONTACTO`) salen de `PRV_MCP_TICKETS_BASE`, que aplica el alcance de la sesión. Con perfil 2 la respuesta es `SIN_ACCESO`.
- **Situaciones:**
  - `pendientes`: `APROBADO IS NULL`; la antigüedad se cuenta desde `COMPROBANTES.FECHA`.
  - `aprobadosSinFactura`: `APROBADO = 1` y el ticket sin comprobante `Factura`. Las órdenes de trabajo `TPORDNTRAB` no cuentan como factura, igual que en `PRV_CERRAR_RECLAMO`. La antigüedad se cuenta desde `FECHA_HORA_APROBO`.
  - `excedidos`: `APROBADO = 1` y horas confiables mayores que las presupuestadas.
- **Horas.** Las presupuestadas son la suma de `DET_COMPROBANTES.CANTIDAD` del presupuesto, **A CONFIRMAR** con la facturista que todos los ítems de un presupuesto son horas (hoy son un solo ítem "Desarrollo de software"). La confirmación pasa a un change próximo que junta las observaciones de todos los actores (decisión del usuario, 2026-12-07). Las confiables y las dudosas de las tareas del ticket salen de `PRV_MCP_HORAS_BASE(NULL, NULL, umbral)` agrupando por `COD_RECLAMO`: es la única definición de hora dudosa (D11 de la etapa 1). Con `excedidos` siempre se calculan; con las otras dos situaciones, solo con `incluirHoras`.
  - `exceso.horas` = confiables − presupuestadas.
  - `exceso.porcentaje` = exceso / presupuestadas × 100, con un decimal.
  - Un presupuesto con horas presupuestadas 0 o nulas no entra en `excedidos`.
- **Orden:** `antiguedadDias` descendente; en `excedidos`, `exceso.porcentaje` descendente. Desempate: número de ticket.

### D5. Scripts de base

Van en `db-scripts/tickets-etapa-2-administradora/pendientes/` y se confirman en 3 grupos. Cada uno que modifica un SP existente tiene su respaldo en `rollback/`, con la versión aplicada por la etapa 1.

| Grupo | Scripts |
|---|---|
| G1 base | `01-macros-mcp-tickets` (INSERT de `TICKCONFCI`, `ESTESPCLI` y `TICKCANCEL`, resueltos por texto una sola vez, como flc; el inverso es un DELETE por `MACRO`), `02-FN_MCP_COLA_TICKET`, `03-FN_MCP_PROX_ACCION_DE`, `04-PRV_MCP_TICKETS_BASE-cod-estado` (rollback) |
| G2 lecturas | `05-PROC_MCP_LIST_TICKETS-colas` (rollback), `06-PROC_MCP_RES_TICKETS-colas` (rollback), `07-PROC_MCP_LIST_PRESUPUESTOS` |
| G3 escritura | `08-PROC_MCP_UPD_TICKET-gestion` (rollback) |

- **`04` antes que nada.** Agregar una columna de salida al final de `PRV_MCP_TICKETS_BASE` no debería invalidar a quienes la llaman (todos leen por nombre de columna). Antes de pedir el ok se verifica en DESARROLLO que siguen compilando (`RDB$VALID_BLR`) los que dependen de ella según `RDB$DEPENDENCIES`: `06-PROC_MCP_GET_TICKET`, `10-PROC_MCP_LIST_TICKETS`, `11-PROC_MCP_RES_TICKETS`, `21-PROC_MCP_UPD_TICKET`, `22-PROC_MCP_INS_TICKET` y `23-PROC_MCP_GRABAR_EVENTO` (lista verificada en `crear` el 2026-12-06; ninguno la lee con `SELECT *`). Verificado después de aplicar `04`: los seis siguen con `RDB$VALID_BLR = 1`.
- Los SP nuevos y modificados se copian a `db/procedimientos/` y se actualiza `db/README.md`.

### D6. Tools: SP, entrada, salida y ejemplo

Siguen las convenciones de D14 de la etapa 1 (`persona`, `fechaHora`, `fecha`, `pag`, `previsualizar`). Solo se agregan campos de respuesta; no se renombra ninguno.

| Tool | SP | Entrada (lo nuevo) | Salida (lo nuevo) |
|---|---|---|---|
| `buscar_tickets` | `05-PROC_MCP_LIST_TICKETS` | `colas?: cola[]` (enum de las 7), `proximaAccionDe?: "equipo"\|"cliente"` | cada ticket + `cola: cola \| null`, `proximaAccionDe: "equipo"\|"cliente"\|null` |
| `resumir_tickets` | `06-PROC_MCP_RES_TICKETS` | `colas?`, `proximaAccionDe?`; `agruparPor` admite `"cola"` y `"proximaAccionDe"` | `porCola?: [{ clave: cola \| null, cantidad, antiguedadPromedioDias: number \| null, masAntiguos?: [{ id, titulo, cliente, asignadoA: persona \| null, antiguedadDias }] }]`, `porProximaAccionDe?: [{ clave, cantidad, antiguedadPromedioDias }]` |
| `actualizar_ticket` | `08-PROC_MCP_UPD_TICKET` | `proximaAccion?: string(1..100)` (nombre), `asignarA?: int \| nombre \| "yo"`, `cerrar?: { motivo: string(1..3000), cancelado?: boolean }` | `ticket` + `cola`, `proximaAccionDe` |
| `listar_presupuestos` (nueva) | `07-PROC_MCP_LIST_PRESUPUESTOS` | `situacion: "pendientes"\|"aprobadosSinFactura"\|"excedidos"`, `cliente?: int \| nombre`, `ticketId?: int`, `antiguedadMinimaDias?: int ≥ 0`, `incluirHoras?: boolean`, `pag` | `{ presupuestos: [{ ticket: { id, titulo }, cliente, contacto: string \| null, comprobante, fecha, estado, importe, aprobadoEn: fechaHora \| null, antiguedadDias, horas?: { presupuestadas, confiables, dudosas }, exceso?: { horas, porcentaje } }], pag }` |

- **Al menos un cambio** en `actualizar_ticket`: ahora cuenta cualquiera de `mensajeAlCliente`, `notaInterna`, `proximaAccion`, `asignarA` o `cerrar`.
- **Annotations:** `listar_presupuestos` lleva `readOnlyHint`. `actualizar_ticket` sigue con `destructiveHint: true`.
- **Descripciones.** `actualizar_ticket` explica que cerrar y cancelar piden confirmación, mostrando el ticket y el motivo (`adm-cerrar-canal-externo`), y que sin `gestionarTicket` se puede dejar un mensaje. `listar_presupuestos` explica que no envía nada al cliente y que los recordatorios se mandan con `actualizar_ticket`.

**Ejemplos** (recortados; ids ilustrativos)

```json
// resumir_tickets { "agruparPor": ["cola"] }
{ "total": 41, "porCola": [
    { "clave": "paraRevisar", "cantidad": 9, "antiguedadPromedioDias": 3.4,
      "masAntiguos": [{ "id": 75402, "titulo": "No imprime remitos", "cliente": { "id": 502312, "nombre": "TEPIC" },
                        "asignadoA": null, "antiguedadDias": 12 }] },
    { "clave": "paraAgendar", "cantidad": 0, "antiguedadPromedioDias": null, "masAntiguos": [] },
    { "clave": null, "cantidad": 22, "antiguedadPromedioDias": 6.1 } ] }

// buscar_tickets { "proximaAccionDe": "equipo", "diasSinMovimiento": 7 }
{ "tickets": [{ "id": 75301, "titulo": "Error en cierre de caja", "estado": "EN TRÁMITE", "resultado": "EN GESTIÓN",
    "cola": null, "proximaAccionDe": "equipo", "diasSinMovimiento": 9, "…": "…" }],
  "total": 1, "limite": 20, "desplazamiento": 0, "hayMas": false }

// actualizar_ticket { "ticketId": 75496, "proximaAccion": "para presupuestar", "asignarA": "Gustavo Oviedo" }
{ "previsualizacion": false, "ticket": { "id": 75496, "estado": "EN TRÁMITE", "resultado": "PARA PRESUPUESTAR",
    "asignadoA": { "id": 20044, "nombre": "Gustavo Oviedo" }, "cola": null, "proximaAccionDe": "equipo" },
  "mensajeAlClienteId": null, "notaInternaId": null, "mensajeAlCliente": null, "notaInterna": null }

// actualizar_ticket { "ticketId": 75301, "cerrar": { "motivo": "Lo confirmaron por WhatsApp" }, "previsualizar": true }
{ "previsualizacion": true, "ticket": { "id": 75301, "estado": "RESUELTO", "resultado": "PARA FACTURAR",
    "asignadoA": { "id": 15169, "nombre": "Andres Pelaez" }, "cola": "paraFacturar", "proximaAccionDe": "equipo" },
  "mensajeAlClienteId": null, "notaInternaId": null, "mensajeAlCliente": null, "notaInterna": null }

// listar_presupuestos { "situacion": "pendientes", "antiguedadMinimaDias": 10 }
{ "presupuestos": [{ "ticket": { "id": 75268, "titulo": "Reporte de ventas por zona" },
    "cliente": { "id": 501777, "nombre": "FUTURO" }, "contacto": "Lorena", "comprobante": "P-0001-00000202",
    "fecha": "2026-11-18", "estado": "PENDIENTE", "importe": 150, "aprobadoEn": null, "antiguedadDias": 18 }],
  "total": 1, "limite": 20, "desplazamiento": 0, "hayMas": false }

// listar_presupuestos { "situacion": "excedidos" }
{ "presupuestos": [{ "ticket": { "id": 75458, "titulo": "Ajuste de liquidación" }, "…": "…",
    "estado": "APROBADO", "importe": 100, "aprobadoEn": "2026-11-20T10:15:00-03:00", "antiguedadDias": 16,
    "horas": { "presupuestadas": 2, "confiables": 3.5, "dudosas": 1 },
    "exceso": { "horas": 1.5, "porcentaje": 75.0 } }],
  "total": 1, "limite": 20, "desplazamiento": 0, "hayMas": false }
```

### D7. Código TypeScript

En `src/catalogos/tickets/`:
- **`comunes/esquemas-tickets.ts`:** enum `cola` (las 7 claves) y `proximaAccionDe`.
- **`comunes/filtros-tickets.ts`:** `colas` y `proximaAccionDe`, compartidos por `buscar_tickets` y `resumir_tickets`.
- **`comunes/sp-tickets.ts`:** los parámetros nuevos de los SP, el wrapper de `PROC_MCP_LIST_PRESUPUESTOS` y el mapeo de `FILA` a `masAntiguos`.
- **Handlers:** se amplían `buscar-tickets.ts`, `resumir-tickets.ts` (saca el rechazo de `cola` y `proximaAccionDe`) y `actualizar-ticket.ts` (resuelve nombres, arma el resumen de cierre y cancelación). Se agrega `listar-presupuestos.ts`.
- **`src/config.ts`:** `MCP_PRESUP_SIN_RESPUESTA_DIAS` (por defecto 10). `funciones/tickets-functions.json` declara `listar_presupuestos` y los parámetros nuevos.
- **Medición:** los casos `adm-*` y `ger-quien-tiene-la-pelota` se copian a `medicion/agente/casos.json` y se miden contra la v1.

## Risks / Trade-offs

- **[El dashboard de JK3 cuenta PARA FACTURAR como pendiente de confirmación]** → `ESTPENDCLI` apunta al estado RESUELTO, que también contiene PARA FACTURAR. El MCP y el dashboard van a dar números distintos para esa cola. Mitigación: el MCP usa `TICKCONFCI` (D1) y se avisa en flc (Jk3OpenSpec) para que el dashboard use la misma macro.
- **[El catálogo de `crear-prod` difiere]** → los códigos nuevos son "próximos libres" y pueden no coincidir. Mitigación: todo va por macros, y el script `01` resuelve los textos al aplicarse en cada base. Si un texto no existe, la macro queda en NULL y la cola correspondiente queda vacía: antes de aplicar en `crear-prod`, verificar que `VALOR_ENTERO` no sea NULL.
- **[Asignar sin próxima acción usa el resultado actual como resultado nuevo]** → depende de que `PROC_INS_MEN_TICKET_PORTAL` no grabe un hito cuando el resultado no cambia, como hace hoy. Mitigación: un test de integración verifica que asignar deja un solo hito nuevo, el `ASIGNACION`.
- **[Cancelar escribe `EVENTOS` directo]** → replica una línea de `PRV_CERRAR_RECLAMO`. Si JK3 cambia cómo cierra los eventos, el MCP queda distinto. Mitigación: un test de integración compara los eventos de un ticket cancelado con los de uno cerrado.
- **[La previsualización genera notificaciones]** → no: la notificación de asignación es una fila en `NOTIF_MENSAJE_TICKET` que el rollback del ensayo descarta (riesgo ya revisado en la tarea 4.1 de la etapa 1).
- **[`PRV_MCP_HORAS_BASE` sin rango de fechas en `excedidos`]** → recorre todos los registros de horas. Mitigación: se mide en `crear`. Si es lento, el público filtra antes por los tickets con presupuesto aprobado y le pasa como `P_DESDE` la fecha del presupuesto más viejo.
  - *Medido en `crear` el 2026-12-07* (156 presupuestos, 3310 registros de horas): `excedidos` tarda 0,19 s y `pendientes` sin horas, 0,03 s. No hizo falta el `P_DESDE`. Un LEFT JOIN de los presupuestos contra el agregado de horas tardaba 13,5 s, porque Firebird reejecuta el agregado por cada fila. Por eso el `07` usa un `UNION ALL` agrupado por presupuesto y toma el ticket con un LEFT JOIN dependiente de `PRV_MCP_TICKETS_BASE(RC.COD_RECLAMO, …)`, en lugar de recorrer todos los tickets (3,6 s).
- **[`resumir_tickets` por cola tarda 4,5 s]** → medido en `crear` el 2026-12-07. 3,3 s son el recorrido de `PRV_MCP_TICKETS_BASE` sobre los tickets abiertos, que ya tardaba eso en la etapa 1 (la dimensión `ESTADO` da lo mismo), y alrededor de 1,1 s son las dos funciones (una lectura indexada de macros por ticket y función). La etapa no empeora el recorrido base. Optimizarlo (por ejemplo, el último hito sin `FIRST 1` por ticket, como hace el dashboard) queda para otro change.
- **[`buscar_tickets` con `colas` tarda de 7 a 8 s]** → medido en `crear` el 2026-12-07 con `test/integracion/listados.test.ts` (`cancelados`: 7,8 s; `paraRevisar` + `paraAgendar`: 7,3 s). Con `colas` se ignora `soloAbiertos` (D7) y el recorrido incluye los ~2800 cancelados y los finalizados. Si se confirma que las 6 colas que no son `cancelados` solo tienen tickets abiertos, el SP podría pasar `soloAbiertos = 1` cuando `colas` no incluye `cancelados`. Eso cambia el `05` y necesita un ok nuevo, así que no se hace en esta etapa sin confirmación. `listar_presupuestos` tarda entre 40 y 190 ms y `resumir_tickets` por cola y próxima acción, 6,3 s.
- **[Conteos contra el dashboard]** → verificado en `crear` el 2026-12-07: las 7 colas dan lo mismo que `PROC_GET_COLAS_TRABAJO_TICKETS`, salvo `esperandoConfirmacion` (43 contra 45). La diferencia son los 2 PARA FACTURAR, como se preveía en D1.
- **[Horas presupuestadas = `CANTIDAD` de los ítems]** → si un presupuesto incluye ítems que no son horas (materiales, viáticos), el exceso sale mal. Lo confirma la facturista (marcado A CONFIRMAR en D4).
- **[Choque con la etapa 1 al archivar]** → la etapa 1 modifica "Listado liviano de tickets" y esta etapa agrega requirements nuevos en la misma spec. Mitigación: esta etapa no hace MODIFIED de ese requirement, y la etapa 1 se archiva primero.

## Migration Plan

1. G1 en `crear`, con el ok del grupo y la verificación de `RDB$VALID_BLR` de D5.
2. G2 y las lecturas TS (`buscar_tickets`, `resumir_tickets`, `listar_presupuestos`).
3. G3 y `actualizar_ticket`.
4. Se copian a `db/procedimientos/` y se registran en `aplicados/`.
5. Medición de los casos `adm-*` contra la v1.
6. Al archivar se listan los `aplicados/` en orden para `crear-prod`, con la verificación de macros de Risks.

**Rollback:** los SP modificados vuelven con su script de `rollback/` (la versión de la etapa 1). Las funciones y `PROC_MCP_LIST_PRESUPUESTOS` se borran. Las macros se borran con el DELETE inverso del script `01`.

## Open Questions

Ninguna. Las dos del primer borrador las resolvió el usuario el 2026-12-06: la cancelación marca los eventos como realizados (D3) y `asignarA` solo admite operadores (D3).
