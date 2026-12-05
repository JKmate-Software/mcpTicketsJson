# Proposal

## Why

En la base no existen los equipos de desarrollo. En la realidad hay un equipo de JK3, otro de Delphi, otro de IA y otro de soporte, y los clientes con desarrolladores propios (FUTURO) arman los suyos.

Hoy el acceso de los desarrolladores externos (perfil 1) se resuelve con `MCP_USUARIOS_CLIENTES`, una tabla provisoria que agrupa programadores por cliente. Esa tabla no puede expresar:

- **Quién lidera.** El catálogo de casos de uso (`casos-de-uso-agente`) necesita saber quién lidera a quién para los casos del líder de equipo y para "Métricas de eficiencia según el rol". No hay ningún dato que lo diga.
- **Qué es "el equipo" de una persona.** Los casos de métricas lo usan para comparar a una persona con su equipo, y hoy no está modelado.
- **Pertenecer a varios equipos.** Un desarrollador puede estar en más de un equipo a la vez.
- **El préstamo de un interno.** Un desarrollador interno se puede sumar al equipo de un cliente.

Por eso este change va antes del mapa de tools (`mapa-tools-tickets`): el control de acceso de los SP de negocio en los que el MCP va a delegar depende de este modelo.

## What Changes

- **Dos tablas nuevas.**
  - `EQUIPOS_DESARROLLADORES` es la cabecera: descripción, líder, cliente (nulo = equipo interno) y fecha de baja.
  - `EQUIPOS_DES_INTEGRANTES` relaciona equipos y desarrolladores, de N a M.
  - El nombre `EQUIPOS_DESARROLLADORES_INTEGRANTES` no entra en el límite de 31 caracteres de Firebird 3.0.13.
- **Equipo externo.** Un equipo con cliente es externo, y sus integrantes ven a través de él solo lo de ese cliente. Esto vale también para un interno prestado.
- **Funciones de acceso.** `FN_MCP_ACCESO_CLIENTE`, `FN_MCP_ACCESO_DESARROLLADOR` y `FN_MCP_ACCESO_TAREA` mantienen su firma y pasan a leer los equipos por dentro. Los SP de negocio que las usan cambian de comportamiento sin tocarlos, igual que el MCP v1 y el portal. La única excepción son los listados que validan por desarrollador y no por tarea (design D5).
- **Migración.** Los dos desarrolladores de FUTURO que hoy están en `MCP_USUARIOS_CLIENTES` pasan a un equipo externo de FUTURO.
- **BREAKING:** se elimina `MCP_USUARIOS_CLIENTES`. Las únicas que dependen de ella son las dos funciones que se reescriben.
- **Fuera de alcance:**
  - La pantalla de JK3 para dar de alta los equipos (ver Open Questions del design).
  - Las tools del MCP v2 que usan los equipos. Van en `mapa-tools-tickets`.
  - Cambiar `ADMIN_DESARROLLADORES`.

## Capabilities

### New Capabilities
- `equipos-desarrolladores`: equipos de desarrollo con líder e integrantes, equipos internos y externos, y cómo determinan qué clientes, compañeros y tareas ve un usuario externo que llega por el MCP.

### Modified Capabilities
(ninguna: el acceso por perfil vive hoy en el script provisorio, no en una spec)

## Impact

- **Base de datos (crear / crear-prod):**
  - DDL de dos tablas, un generador y sus constraints.
  - Se reescriben 3 funciones `FN_MCP_ACCESO_*`.
  - Se agrega un filtro por tarea en los listados que validan por desarrollador (D5).
  - Se elimina `MCP_USUARIOS_CLIENTES`.
- **Dependientes de las funciones:** 18 SP de negocio y las 5 funciones `FN_MCP_*`. Los SP los comparten JK3, el portal de tickets y el MCP v1. Para perfil 0 y para quien no llega por el MCP el resultado no cambia, porque las funciones devuelven "permitido" sin consultar los equipos.
- **Repo:** los scripts siguen el flujo de `db-scripts/` (ver `db-scripts/README.md`), en `db-scripts/equipos-desarrolladores/`. No hay cambios de código TypeScript.
- **Lo consume:** `mapa-tools-tickets`, para la capacidad de ver métricas de otros (líder = quien lidera el equipo) y para la comparación con el equipo.
