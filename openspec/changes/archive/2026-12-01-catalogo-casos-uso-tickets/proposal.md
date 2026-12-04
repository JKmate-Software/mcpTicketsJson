# Proposal

## Why

Queremos rediseñar el MCP de tickets para que esté orientado a agentes, con SP nuevos y tools reescritas. Antes de diseñar tools hay que saber **quién lo va a usar, desde dónde y para pedir qué**. Hoy esa información está dispersa o falta:

- **Hay un solo consumidor real**: los skills de desarrollo de `Jk3OpenSpec` (`jkmate-explore`, `jkmate-propose`, `jkmate-archive`, `jkmate-update`, `crear-tarea-dev`, entre otros). Usan las 23 tools "pasamano" de `tickets-jkmate-mcp` (v1) y cargan con workarounds documentados:
  - Para traer un ticket hacen dos llamadas y arman el resumen a mano.
  - No hay detalle de tarea por código: se lista por desarrollador con un rango de fechas amplio.
  - `crear_tarea` no devuelve el código creado, y no hay forma de saber qué tareas tiene un ticket.
  - `editar_tarea` pisa los campos que no se mandan, y no se puede marcar una tarea como terminada.
  - Los códigos de resultado están hardcodeados (20, 5, 100) y el instructivo y el skill se contradicen.
  - Los adjuntos no llegan por el MCP.
  - Un ticket inexistente responde con todos los campos en `null`, sin error.
  - El charset ISO-8859-1 rompe caracteres en las tareas.
  - Hay que pasar a mano "quién soy yo".
- **La v2 de este repo** tiene 4 tools de lectura con SP `_AG`. La estimación del 2026-10-20 le da entre 5 % y 78 % menos de costo que la v1, pero no tiene escrituras. En paralelo, `funciones/tickets-ws-functions.json` (2026-11-26) migra las 23 tools de la v1 tal cual.
- **Cinco actores más** van a usar el MCP desde Claude o Claude Desktop sin un skill que los guíe: el cliente final, la administradora de tickets, la facturista, gerencia y el líder de equipo. Nadie relevó todavía qué le van a pedir.
- **El dominio está cambiando.** `flc-estados-accionables-tickets` (Jk3OpenSpec) separó el estado público del ticket de la próxima acción interna y armó colas de trabajo en el dashboard interno. El equipo propone reducir el estado público a 5 valores.
- **Faltan datos para facturación y gerencia.** Las horas reales están en `HORARIOS_DESARROLLADORES` y ninguna tool las expone. En la base local, el 85 % de las horas cargadas desde 2026-08-28 está en registros de más de 10 h seguidas, que parecen relojes que nunca se detuvieron. Un agente que las sume sin aviso factura de más.

Este change fija los casos de uso por actor como **prompts concretos con un criterio verificable**. Son el insumo de los changes siguientes: tools y SP nuevos, y también casos de medición.

## What Changes

- **Seis actores**, los cinco primeros en orden de necesidad y el sexto sumado después, cada uno con su canal y su perfil de acceso:
  1. **Desarrollador interno o externo.** Usa un skill en VS Code o un prompt libre. Interno o perfil 1 (desarrollador de cliente).
  2. **Cliente final.** Usa Claude o Claude Desktop. Perfil 2 (usuario de cliente): tickets y mensajes de su empresa, y consulta de los eventos agendados visibles para el cliente (sin crearlos ni modificarlos).
  3. **Administradora de tickets.** Usa Claude Desktop. Interna.
  4. **Facturista.** Usa Claude Desktop. Interna. Factura presupuestos aprobados y horas de tareas.
  5. **Gerencia.** Usa Claude o Claude Desktop. Interna, solo lectura.
  6. **Líder de equipo.** Usa un prompt en VS Code o Claude Desktop. Es interno y también desarrollador, así que tiene todos los casos del desarrollador. Además pregunta por la eficiencia del equipo, en general y por persona.
- **Una spec nueva, `casos-de-uso-agente`.** Tiene un requirement por actor. Cada prompt es un escenario GIVEN/WHEN/THEN con lo que la respuesta debe resolver y lo que no debe exponer según el perfil.
- **Un catálogo de prompts en `docs/casos-de-uso/tickets-prompts.json`.** Tiene la forma de `medicion/agente/casos.json` más el actor, el canal y los datos que necesita cada caso. Así sirve a la vez de referencia para diseñar y de juego de casos para medir las tools nuevas.
- **Fuera de alcance:**
  - Crear o cambiar tools o SP.
  - Decidir el catálogo final de estados de ticket.
  - Cambiar los skills de Jk3OpenSpec.
  - Corregir los datos de horas.

  No hay **BREAKING**.

## Capabilities

### New Capabilities
- `casos-de-uso-agente`: qué tiene que poder resolver un agente con el MCP de tickets, para cada actor y canal, expresado como prompts de negocio con criterio verificable. No define tools ni SP.

### Modified Capabilities
(ninguna)

## Impact

- **Archivos nuevos:**
  - `openspec/specs/casos-de-uso-agente/spec.md` (al archivar).
  - `docs/casos-de-uso/tickets-prompts.json`.
- **Sin cambios** de código, base de datos ni configuración.
- **Lo consumen los changes siguientes:**
  - Diseño de tools orientadas a agentes, de lectura y escritura.
  - SP nuevos con sufijo `_AG`.
  - Ampliación de `medir-agente-v1-v2` con estos casos.
- **Preguntas abiertas** (se resuelven en los changes siguientes, no bloquean este):
  - **Horas dudosas.** ¿Se confirma en producción lo de los registros de más de 10 h? ¿Se corrigen, o la facturista ya los filtra con algún criterio?
  - **Indicadores de gerencia.** Los propuestos (volumen, tiempos de primera respuesta y resolución, carga por desarrollador, horas por cliente, tickets frenados por nosotros o por el cliente) los tiene que validar gerencia.
  - **`funciones/tickets-ws-functions.json`.** ¿Queda como puente hasta tener las tools nuevas, o se descarta?
  - **Catálogo de estados.** Puede pasar a 5 estados públicos. Los prompts usan lenguaje de negocio (estado público, próxima acción, cola), nunca códigos, para no depender de esa decisión.
  - **Cliente final.** Confirmar resolución y aprobar o rechazar presupuestos quedan como casos futuros: hoy el perfil 2 no tiene presupuestos.
  - **Agendas del cliente.** El perfil 2 consulta los eventos visibles para el cliente. El script provisorio `workspace/provisorio-acceso-clientes-mcp.sql` (sección 4.8) bloquea las agendas para el perfil 2 y hay que alinearlo antes de aplicarlo.
  - **Métricas individuales (resuelto el 2026-12-01).** Cada desarrollador ve las suyas; el líder y gerencia ven las de todos.
  - **Fecha de fin de una tarea (resuelto el 2026-12-01).** Es dato de la tarea: el último fin de registro de horas cerrado con el 100 % de avance (`FECHA_HORA_FIN_TAREA` de `GET_ASIGNACION`).
  - **Datos de eficiencia.** En la base local, desde agosto, solo la mitad de las tareas tiene horas estimadas y el 8 % tiene fecha de compromiso. Las métricas de estimación y cumplimiento van a ser parciales hasta que se carguen esos datos.
  - **Cómo se identifica al líder de equipo.** No hay un rol en los datos relevados. Se define en el change de tools (por ejemplo, una lista de usuarios o un campo de desarrollador).
  - **Agendar tareas.** Hoy lo resuelve un skill personal escribiendo directo en Firebird (`PROC_GRABAR_EVENTO` + `PROC_INS_EVENTO_ASISTENTES`). Se incorpora como caso del desarrollador.
