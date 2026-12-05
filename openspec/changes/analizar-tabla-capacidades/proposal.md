# Proposal

## Why

En `mapa-tools-tickets` (D5) se decidió que los permisos del MCP de tickets salgan de las marcas que ya existen en `USUARIOS` y `DESARROLLADORES` (`DE_CREAR`, `PUEDE_PRESUPUESTAR`, `PERMITE_FACTURAR`, `ES_ADMIN`), y se descartó una tabla de capacidades propia. Es la decisión 21 de `workspace/decisiones-mcp-tickets.md`. Para tickets alcanza, pero no escala a los MCP que vienen:

- **Hay un MCP por proceso.** Ya existen catálogos de prospección, previsión, prenecesidad, fondos y comprobantes de proveedor. Cada uno va a necesitar distinguir lectura de escritura, quién aprueba y quién ve los datos de otros.
- **`USUARIOS` ya tiene unas 20 marcas booleanas.** Algunas son `PERMITE_FACTURAR`, `PERMITE_VER_DEUDA`, `PUEDE_AUTORIZAR`, `PERMITE_OTORGAR_DESCUENTOS`, `ES_MEDICO` e `INGRESA_MJES_PROSPECCION`. Cada permiso nuevo es una columna nueva (DDL) y un cambio en el formulario de usuarios.
- **Una marca no tiene alcance.** "Ver métricas de otros" es *de todos* para gerencia, *de su equipo* para un líder y *solo las propias* para un desarrollador. Con una marca booleana eso queda escrito en el código de cada SP.
- **Hoy los permisos no se ven desde el MCP.** Una tool no declara qué permiso necesita, así que el servidor no puede ocultarla ni explicar por qué la rechaza.
- **JK3 ya tiene un modelo de seguridad por perfiles.** Lo forman `PERFILES_SEGURIDAD`, `USUARIOS_PERFILES_SEGURIDAD` y `PERMISOS_PROCESOS_SISTEMAS`. Nadie evaluó todavía si los MCP deberían usarlo.

Este change **analiza** cómo sería un modelo de capacidades común a todos los MCP, para decidir con datos antes de que se repita la solución de tickets en el próximo MCP. **No se implementa.**

## What Changes

- Relevamiento de los tres mecanismos que existen hoy: las marcas de `USUARIOS`, el RBAC de JK3 y el alcance por datos de los MCP (claims `COD_USUARIO` / `COD_VENDEDOR` y equipos).
- Un modelo conceptual que separa tres ejes:
  - **identidad:** quién es;
  - **capacidad:** qué puede hacer;
  - **alcance:** sobre qué datos.
- Cuatro alternativas para guardar las capacidades, con sus pros y contras:
  - **A:** marcas en `USUARIOS`, como hoy;
  - **B:** tablas `MCP_*` propias;
  - **C:** reusar el RBAC de JK3;
  - **D:** catálogo propio con asignación por perfiles de seguridad de JK3 y marcas como fuente heredada.
- Un modelo de tablas propuesto para la alternativa recomendada, con ejemplos de tickets y de un MCP comercial.
- Cómo se integraría con el archivo de funciones: cada tool declara las capacidades que requiere, y el servidor filtra `tools/list` y rechaza en forma uniforme, además del control en la base.
- Qué cambiaría en tickets si se adopta, y un camino de migración desde las marcas.
- **Fuera de alcance:** crear tablas, cambiar SP o código, y cambiar la decisión vigente de `mapa-tools-tickets`. Si el análisis concluye que conviene adoptarlo, se abre otro change.

## Capabilities

### New Capabilities
(ninguna: es un change de análisis sin cambios de comportamiento; `.openspec.yaml` lleva `skip_specs: true`)

### Modified Capabilities
(ninguna)

## Impact

- Sin cambios de código, base de datos ni configuración.
- **Lo consumen:**
  - la decisión 21 de `workspace/decisiones-mcp-tickets.md`, que se confirma o se reemplaza;
  - `mapa-tools-tickets` D5, si se adopta antes de implementar la etapa 1;
  - el diseño de los MCP siguientes (previsión, prenecesidad, fondos).
