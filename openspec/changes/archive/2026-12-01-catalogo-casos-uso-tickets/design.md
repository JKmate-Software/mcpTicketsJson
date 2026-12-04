# Design

## Context

El motivo y los actores están en `proposal.md`, y lo que cada actor tiene que poder resolver en `specs/casos-de-uso-agente/spec.md`. Este diseño define cómo se arma el catálogo de prompts que acompaña a la spec y el vocabulario que usan los casos.

Este change no define tools ni SP. La regla del proyecto de documentar, para cada tool, su SP, sus schemas y un ejemplo aplica a los changes siguientes, que toman este catálogo como entrada.

Datos relevados para escribir los casos. Se consultó la base local `crear` porque crear-prod no respondía. Todo lo que figura acá está **A CONFIRMAR** contra producción:

- Horas reales: `HORARIOS_DESARROLLADORES` (inicio, fin, nota y % por tarea y desarrollador).
- Cliente de una tarea: `ASIGNACION_JK3.COD_EMPRESA` (coincide con `CLIENTES.COD_CLIENTE`). Solo el 14 % de los registros de horas tiene ticket.
- Artículo facturable: `TIPO_ASIGNACION_JK3.COD_ARTICULO` (HORADESA, HORAANAL, HORASQL, HORATEST, HORAIMPL, HORAUXUI). El tipo 999 DEFECTO no tiene artículo.
- Fecha de fin de una tarea: no es una columna. `GET_ASIGNACION` la calcula como `MAX(HORARIO_FIN)` de `HORARIOS_DESARROLLADORES` con `PORCENTAJE_FIN = 100`, y la devuelve como `FECHA_HORA_FIN_TAREA` (verificado en crear-prod el 2026-12-01). Es el criterio que deben usar los indicadores de tareas terminadas y de cumplimiento.
- Ticket y comprobante: `RECLAMOS_COMPROBANTES`, que relaciona el ticket con su presupuesto (y si está aprobado) y con su factura. La columna `COD_ASIGNACION_JK3` existe pero no se usa.
- Estado público y próxima acción: `ESTADOS_RECLAMOS` y `RESULTADOS_RECLAMOS`, después de `flc-estados-accionables-tickets` (Jk3OpenSpec).
- Acceso por perfil: `MCP_USUARIOS_CLIENTES` para el perfil 1 y `CLIENTES_USUARIOS` para el perfil 2, según `workspace/provisorio-acceso-clientes-mcp.sql`, que todavía no está aplicado.

## Goals / Non-Goals

**Goals:**
- Un catálogo que sirva a la vez para diseñar las tools y para medirlas.
- Que cada escenario de la spec se pueda rastrear a un caso del catálogo, y al revés.

**Non-Goals:**
- Agrupar casos en tools ni proponer SP.
- Fijar umbrales, como cuándo una hora es dudosa o cuántos días hacen que un ticket esté frenado. Los define el change de tools, con validación del negocio.

## Decisions

### D1. Dos artefactos: la spec manda y el catálogo amplía
La spec tiene uno o dos escenarios representativos por requirement. El catálogo en `docs/casos-de-uso/tickets-prompts.json` tiene todos los prompts, con variantes de redacción.

Cada caso del catálogo referencia el requirement que ejercita. Si un caso no tiene requirement, falta un requirement. Si un requirement no tiene caso, falta un caso.

*Alternativa descartada:* poner todos los prompts como escenarios. La spec quedaría ilegible, y las variantes de redacción no son comportamiento distinto.

### D2. El catálogo es compatible con `medicion/agente/casos.json`
Cada caso conserva los campos que usa el arnés (`id`, `tipo`, `pedido`, `criterio` y los parámetros del caso, como `ticketId`) y agrega estos:

| Campo | Valores | Para qué |
|---|---|---|
| `actor` | `desarrollador`, `cliente`, `administradora`, `facturista`, `gerencia`, `lider` | Agrupar y priorizar |
| `canal` | `skill`, `prompt`, `claude`, `desktop` | Un skill pide de forma determinística; un prompt libre, no |
| `perfil` | `interno`, `desarrollador-cliente`, `usuario-cliente` | Qué puede ver y hacer (ver la spec) |
| `requirement` | nombre exacto del requirement de la spec | Rastreo de D1 |
| `escenario` | nombre exacto del escenario de la spec, opcional | Rastreo de D1: todo escenario tiene su caso |
| `variantes` | otras redacciones del mismo pedido | Probar que la tool no dependa de una redacción |
| `intencion` | texto | Para qué lo pide el actor; ayuda a agrupar casos en tools |
| `datos` | lista de datos de negocio que necesita | Insumo para diseñar las tools y los SP |
| `efecto`, `confirmacion` | texto, solo en escrituras | Qué cambia y si requiere confirmación (D4) |
| `noDebeExponer` | lista, opcional | Criterio negativo por perfil |
| `vigencia` | `actual` o `futuro` | `futuro` = depende de una decisión pendiente (por ejemplo, el cliente aprueba presupuestos) |
| `validado` | `true` / `false` (por defecto `false`) | `true` cuando el actor confirmó que el caso refleja lo que necesita |

El arnés ignora los campos que no conoce, así que los casos se pueden copiar a `medicion/agente/` sin transformarlos.

### D3. Vocabulario de negocio, nunca códigos
Los pedidos y criterios usan estos términos:
- **estado público:** lo que ve el cliente, como "en trámite" o "esperando su respuesta".
- **próxima acción:** la cola interna, como "para revisar" o "para presupuestar".
- **cola de trabajo**, **horas confiables** y **horas dudosas**.
- **quién tiene la próxima acción:** el equipo o el cliente.

Así los casos sobreviven a la posible reducción a 5 estados públicos que propone el equipo. Ningún caso menciona códigos de resultado, de usuario o de tipo.

### D4. Los casos de escritura nombran efecto y confirmación
Cada caso de escritura indica qué cambia y si requiere confirmación con el texto exacto: los mensajes visibles para el cliente y los cierres. Los comentarios técnicos en tareas que hacen los skills no la requieren, según la convención vigente en Jk3OpenSpec.

### D5. Orden de prioridad
Los casos se ordenan por actor según la prioridad acordada: desarrollador, cliente, administradora, facturista, gerencia. El líder de equipo se sumó después y va sexto. Como también es desarrollador, sus casos propios son solo los de eficiencia. Dentro de cada actor van primero los de mayor frecuencia.

Para el desarrollador, los primeros casos reemplazan las fricciones relevadas en Jk3OpenSpec:
- traer un ticket o una tarea;
- tareas de un ticket;
- crear una tarea y obtener su número;
- comentar y cerrar.

## Risks / Trade-offs

- **[Los datos de producción difieren de la copia local]** → Todo dato del contexto está A CONFIRMAR. Los casos hablan de negocio, así que una diferencia de esquema no los invalida.
- **[Prompts imaginados que nadie pide]** → Los del desarrollador salen de usos reales. Los de cliente, administradora, facturista y gerencia son hipótesis: se validan con cada actor antes del change de tools.
- **[El catálogo de estados cambia]** → Mitigado por D3.
- **[Horas dudosas mal clasificadas]** → La spec exige separarlas, pero el umbral lo fija el change de tools y lo valida la facturista.

## Open Questions

- ¿Gerencia necesita indicadores que no salen de estas tablas, como satisfacción del cliente o rentabilidad por cliente? Si aparecen, se agregan como casos `futuro`.
