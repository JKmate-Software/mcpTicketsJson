# Proposal

## Why

El catálogo `docs/casos-de-uso/tickets-prompts.json` (change archivado `catalogo-casos-uso-tickets`) fija 73 casos de uso para 6 actores. Las 4 tools de lectura de la v2 cubren solo una parte, y nada de escritura, horas, métricas, presupuestos ni agenda.

Entre el 02/12 y el 03/12 se tomaron en explore las decisiones de fondo para cubrirlos: capas de SP, prefijos, que no haya pasamanos, delegar en los SP de negocio y permisos por marcas. Esas decisiones no quedaron en ningún change; solo estaban en el transcript de la sesión.

Este change las registra y arma el **mapa completo de tools**: qué tools hay, qué casos cubre cada una, qué SP las alimentan y qué puede hacer cada perfil. A partir del mapa se diseñan e implementan las tools por etapas.

## What Changes

- **Mapa de unas 20 tools** que cubre los 73 casos: 12 de lectura y 8 de escritura (design D8). Se reescriben las 4 actuales:
  - `obtener_contexto_ticket` (pasa a tener visibilidad por perfil y contenido de adjuntos);
  - `listar_tickets` → `buscar_tickets`;
  - `listar_tareas` → `buscar_tareas`;
  - `resumir_tickets`.
- **Tres capas.** Las tools son TypeScript de tipo `compleja`. Debajo van los SP públicos `PROC_MCP_*` y debajo los privados `PRV_MCP_*`, con una sola definición por concepto de negocio: alcance, tickets, tareas y horas.
- **Sin pasamanos.** Ninguna tool es de tipo `procedure` ni `webservice`, y el catálogo de tickets no usa `listar_catalogo`.
- **Delegar en los SP de negocio de JK3** para lecturas y escrituras siempre que se pueda. Las tablas se leen directo solo cuando ningún SP resuelve el dato, por ejemplo en las agregaciones de horas. A `SET_ASIGNACION_JK3` se le agrega solo una columna de salida con el número de la tarea creada.
- **BREAKING:**
  - se eliminan los 11 SP `_AG` de tickets y sus scripts de `db/procedimientos/` (los `_AG` de fondos, comprobantes de proveedor y prospección no se tocan);
  - cambian los nombres y las formas de respuesta de las 4 tools actuales.
- **La visibilidad la decide la base.** La identidad sale de `USER_SESSION`. Ningún `PROC_MCP_*` recibe el usuario por parámetro, y el perfil 2 no puede pedir notas internas aunque una tool tenga un bug.
- **Permisos por marcas que se suman.** Salen de `USUARIOS` y `DESARROLLADORES`. Gerencia queda en solo lectura porque no tiene ninguna marca de escritura. El líder es quien lidera un equipo, según `equipos-desarrolladores`.
- **Nombres en vez de códigos.** Las escrituras reciben nombres de personas, clientes, próximas acciones, tipos de tarea y columnas del tablero. Un único `PROC_MCP_RESOLVER_NOMBRE` los resuelve, y la tool responde `AMBIGUO` con los candidatos si hay más de uno.
- **Errores con código estable** (`COD_ERROR`): `NO_ENCONTRADO`, `SIN_ACCESO`, `SOLO_LECTURA`, `INVALIDO`, `AMBIGUO`.
- **Implementación por etapas** según el orden de prioridad del catálogo: desarrollador y cliente; administradora; facturista, gerencia y líder (design D10).

## Capabilities

### New Capabilities
- `acceso-sesion`: identidad, perfil y capacidades de quien llama, derivadas de la sesión y de las marcas de usuario y desarrollador. Incluye el rechazo de escrituras por falta de permiso.
- `resolucion-nombres`: resolución de personas, clientes y valores de catálogo por nombre, con respuesta ambigua y candidatos.
- `escritura-tickets`: crear un ticket, dejar un mensaje al cliente o una nota interna, cambiar la próxima acción, asignar, cerrar y vincular una factura.
- `escritura-tareas`: crear y modificar tareas en forma parcial, registrar el avance (comentario sin duplicar, estado, tablero) y corregir horas propias.
- `horas-registradas`: resumen y detalle de las horas cargadas, con las dudosas y las no facturables siempre separadas.
- `metricas-equipo`: indicadores de tareas y de tickets por persona, equipo y período, con visibilidad según el rol.
- `presupuestos-facturacion`: presupuestos pendientes, aprobados sin factura y excedidos.
- `agenda-tickets`: consulta de la agenda propia, del equipo y del cliente, disponibilidad, y alta o cambio de eventos de tickets y de tareas.

### Modified Capabilities
- `contexto-ticket`:
  - la visibilidad pasa a depender del perfil de la sesión y deja de ser un parámetro;
  - los adjuntos traen acceso a su contenido;
  - las tareas del ticket se completan.
- `listado-tickets`:
  - la tool pasa a llamarse `buscar_tickets`;
  - se agregan filtros por cliente por nombre, por quién tiene la próxima acción y por días sin movimiento;
  - `resumir_tickets` suma dimensiones de cola y de quién tiene la próxima acción.
- `listado-tareas`:
  - la tool pasa a llamarse `buscar_tareas`;
  - se agregan filtros de vencidas, estancadas, sin estimar y en curso;
  - se suma la tool `obtener_tarea`.
- `contrato-tools`:
  - la identidad sale de la sesión también en http;
  - las annotations ya no son solo de lectura;
  - el error suma el código estable;
  - las escrituras devuelven el objeto resultante.

## Impact

- **Base de datos:**
  - SP nuevos `PROC_MCP_*` y `PRV_MCP_*`;
  - se eliminan los 11 `_AG` de tickets;
  - se modifica `SET_ASIGNACION_JK3` (columna de salida nueva, compatible hacia atrás; aprobado por el responsable de la página de tickets el 2026-12-05).
  - Cada SP se propone en el design de su etapa y no se aplica sin confirmación.
- **Código:**
  - `src/catalogos/tickets/` se reescribe;
  - `funciones/tickets-functions.json` pasa de 4 tools a unas 20;
  - cambian los datos de prueba (`test/datos/`) y la captura de contrato.
- **Medición:** los casos del catálogo se copian a `medicion/agente/casos.json` a medida que existan las tools.
- **Dependencias:**
  - `equipos-desarrolladores` va primero (acceso de externos y líder);
  - `flc-estados-accionables-tickets` (Jk3OpenSpec) bloquea los casos de colas y de quién tiene la próxima acción.
- **Fuera de alcance:**
  - el catálogo final de estados de ticket;
  - corregir los datos de horas;
  - cambiar los skills de Jk3OpenSpec.
