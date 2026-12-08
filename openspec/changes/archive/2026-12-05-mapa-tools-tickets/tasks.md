# Tasks

Este change solo fija el mapa de tools, el modelo de permisos y las specs de destino. La implementación (SP en `db-scripts/`, tools TypeScript, tests y medición) va en un change por etapa de D10, así que este change no tiene tareas de base de datos ni de código.

## 1. Cerrar el mapa

- [x] 1.1 Verificar que cada caso `actual` de `docs/casos-de-uso/tickets-prompts.json` figura en al menos una tool de D8 y que cada tool de D8 tiene al menos un caso; verificar con un cruce de ids que dé cero faltantes en los dos sentidos (al 2026-12-05 ningún caso falta en D8).
- [x] 1.2 Verificar que cada tool de D8 aparece en alguna spec de `specs/` y que cada tool nombrada en las specs está en D8; verificar con `grep` sobre los nombres de tool sin diferencias.
- [x] 1.3 Registrar en `design.md` (Open Questions) que cada etapa es un change propio, y decidir con el usuario el destino de `funciones/tickets-ws-functions.json`; verificar que esas dos preguntas quedan marcadas como resueltas, con fecha.
- [x] 1.4 Registrar en `design.md` la respuesta del responsable de la página de tickets sobre la columna de salida nueva de `SET_ASIGNACION_JK3`; verificar que D3 deja de decir "A CONFIRMAR" o que explica la alternativa si la respuesta es no.
- [x] 1.5 Pasar a `workspace/decisiones-mcp-tickets.md` las decisiones generales de este change: capacidades que se suman, códigos de error (`NO_ENCONTRADO` reemplaza a `TICKET_NO_ENCONTRADO`; se suman `SIN_ACCESO`, `SOLO_LECTURA` y `AMBIGUO`) y la visibilidad por perfil; verificar que el documento las incluye y apunta a este design como fuente.

## 2. Dependencias previas

- [x] 2.1 Confirmar el estado de `flc-estados-accionables-tickets` en Jk3OpenSpec y de `RESULTADOS_RECLAMOS` en `crear`; verificar dejando en Risks de `design.md` la fecha y si la etapa 2 usa los estados nuevos o la regla provisoria de próxima acción.
- [x] 2.2 Archivar `agregar-inicio-sesion-oauth` y `agregar-catalogo-funciones-json` (o confirmar que se archivan antes que este), porque sus deltas de `contrato-tools` tocan requisitos vecinos; verificar con `openspec validate mapa-tools-tickets --strict` después de archivarlos.

## 3. Changes de cada etapa

- [x] 3.1 Crear el change de la etapa 1 (desarrollador y cliente) con el alcance de D10, que referencie este design y estas specs y deje en Open Questions el modo `previsualizar` y el avance en una o dos llamadas; verificar con `openspec status --change <etapa-1>` que existe con su proposal.
- [x] 3.2 Crear el change de la etapa 2 (administradora) con su dependencia de `flc-estados-accionables-tickets` en el proposal; verificar con `openspec status --change <etapa-2>`.
- [x] 3.3 Crear el change de la etapa 3 (facturista, gerencia y líder) con sus dependencias (umbral de horas dudosas validado por la facturista y equipos cargados); verificar con `openspec status --change <etapa-3>`.
- [x] 3.4 Validar el change completo; verificar que `openspec validate mapa-tools-tickets --strict` termina sin errores.

## Workflow follow-up

- Archivar este change con sus specs, según lo decidido para los changes por etapa. Cada change de etapa refina con MODIFIED las specs que este deja en `openspec/specs/`.
- El borrado de los 11 `_AG` de tickets va en el change de la etapa 1, no en este (Migration Plan del design).
