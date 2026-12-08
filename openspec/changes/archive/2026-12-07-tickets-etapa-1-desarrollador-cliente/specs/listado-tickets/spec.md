# Spec Delta

## MODIFIED Requirements

### Requirement: Listado liviano de tickets
La tool `buscar_tickets` (antes `listar_tickets`) MUST devolver `tickets`, donde cada elemento contiene solo: `id`, `titulo`, `estado` (estado público), `resultado` (subestado actual, nullable: el mismo dato y el mismo nombre que `ticket.resultado` de `obtener_contexto_ticket`), `prioridad`, `sistema` (nullable), `cliente` (`{ id, nombre }`), `asignadoA` (persona, nullable), `creadoEn`, `actualizadoEn`, `diasSinMovimiento` (entero), `proximaAgenda` (`{ inicio, usuario }` de la agenda con fecha más reciente del ticket, como la v1; nullable) y `presupuesto` (estado del presupuesto más reciente: `PENDIENTE`, `APROBADO` o `RECHAZADO`; nullable). MUST NOT incluir textos largos (mensajes, pedido normalizado, descripción).

El parámetro `orden` MUST aceptar `actualizacion` (por defecto), `creacion` o `agenda`. Los dos primeros ordenan por la fecha correspondiente en forma descendente; `agenda` ordena por la fecha de `proximaAgenda` en forma ascendente (la más antigua primero, incluidas las vencidas), con los tickets sin agenda al final.

#### Scenario: Elemento liviano
- **WHEN** se invoca `buscar_tickets` sin filtros
- **THEN** ningún elemento de `tickets` contiene `pedidoNormalizado` ni textos de mensajes
- **AND** los elementos están ordenados por `actualizadoEn` descendente

#### Scenario: Agenda y presupuesto sin otra llamada
- **GIVEN** el ticket #74836, con una agenda del usuario 15169 el 2026-10-06 a las 09:00 y sin presupuestos
- **WHEN** aparece en el resultado de `buscar_tickets`
- **THEN** su `proximaAgenda` es `{ "inicio": "2026-10-06T09:00:00-03:00", "usuario": { "id": 15169, "nombre": "Andres Pelaez" } }` y su `presupuesto` es `null`

#### Scenario: Nombre anterior
- **WHEN** un cliente consulta `tools/list`
- **THEN** existe `buscar_tickets` y no existe `listar_tickets`

#### Scenario: Resultado igual al contexto
- **GIVEN** un ticket que aparece en `buscar_tickets`
- **WHEN** se obtiene su contexto con `obtener_contexto_ticket`
- **THEN** su `resultado` en el listado es igual a `ticket.resultado` del contexto
