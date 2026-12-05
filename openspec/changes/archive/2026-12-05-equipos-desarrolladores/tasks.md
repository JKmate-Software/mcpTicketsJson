# Tasks

Los cambios de base siguen el flujo de [`db-scripts/README.md`](../../../db-scripts/README.md):

- el SQL completo va en `db-scripts/equipos-desarrolladores/pendientes/` y, si modifica algo existente, con su respaldo en `rollback/`;
- cada grupo se aplica con un ok explícito del usuario, en DESARROLLO (`crear`, `firebird-desarrollo`), una sentencia por `execute-query` con `change: equipos-desarrolladores`;
- después se registra en `aplicados/` con `scripts/db-scripts/registrar-aplicado.ps1`.

`crear-prod` la aplica el usuario.

## 1. Confirmaciones previas (solo lectura)

- [x] 1.1 Confirmar con datos de `crear` que `ASIGNACION_JK3.COD_EMPRESA` es el cliente de la tarea (= `CLIENTES.COD_CLIENTE`), comparándolo contra `RECLAMOS.COD_CLIENTE` en las tareas con ticket. Verificar: el resultado queda anotado en el design (D4) y se quita el "A CONFIRMAR", o se ajusta la regla de "cliente de la tarea" si no coincide.
- [x] 1.2 Relevar los SP que llaman a `PROC_VALIDA_ACCESO_MCP` con tipo `DESARROLLADOR` o `TAREA_COMPANERO` y que devuelven varias tareas u horas (D5), partiendo de `GET_ASIGNACION_DESARROLLADORES`. Verificar: la lista de SP afectados, con el punto donde va el filtro, queda en el design (D5).
- [x] 1.3 Pedir al usuario el líder del equipo FUTURO S.A. (o confirmar que queda nulo). Verificar: el dato queda anotado en el design (D6.2).
- [x] 1.4 Guardar una foto "antes" del acceso con los usuarios 11116111 y 11164111 y con un interno: clientes, compañeros y tareas visibles según `FN_MCP_ACCESO_CLIENTE`, `FN_MCP_ACCESO_DESARROLLADOR` y `FN_MCP_ACCESO_TAREA`. Verificar: la consulta queda en `db-scripts/equipos-desarrolladores/datos-prueba/comparar-acceso.sql` y su resultado en `workspace/` (`workspace/equipos-desarrolladores-acceso-antes.md`), para compararlos en 4.1.

## 2. Tablas y equipo de FUTURO

- [x] 2.1 Escribir el DDL de las tablas (D1, D4) en `db-scripts/equipos-desarrolladores/pendientes/01-crear-tablas-equipos.sql`. Verificar: `scripts/db-scripts/partir-sql.ps1` lo parte en 7 sentencias y el design lo referencia en lugar de copiarlo.
- [x] 2.2 Escribir en `pendientes/02-equipo-futuro.sql` la migración de datos de D6.2: equipo externo "FUTURO S.A." (cliente 501777) con los integrantes 11116111 y 11164111 y el líder de 1.3, con el `DELETE` inverso en el encabezado. Además, el `UPDATE` que pone `COD_EMPRESA = 501777` en las 7 tareas sin cliente de 11116111 (D4), con su respaldo en `rollback/02-equipo-futuro-rollback.sql`. Verificar: `partir-sql.ps1` lo parte sin error.
- [x] 2.3 Aplicar el grupo 01–02 con ok explícito del usuario y registrarlo en `aplicados/`. Verificar en `crear`:
  - `describe-table` muestra las dos tablas con sus PK y FK;
  - una consulta devuelve el equipo activo con sus dos integrantes;
  - insertar dos veces el mismo integrante falla por PK.

## 3. Funciones de acceso y filtro de listados

- [x] 3.1 Extraer de `crear` el cuerpo actual de `FN_MCP_ACCESO_CLIENTE`, `FN_MCP_ACCESO_DESARROLLADOR`, `FN_MCP_ACCESO_TAREA` y de cada SP relevado en 1.2 a `rollback/NN-<nombre>-rollback.sql`, uno por cada script que los modifica. Verificar: cada respaldo coincide con `RDB$FUNCTION_SOURCE` / `RDB$PROCEDURE_SOURCE` y se puede ejecutar tal cual.
- [x] 3.2 Escribir en `pendientes/03-fn-mcp-participa-equipo.sql` la función privada `FN_MCP_PARTICIPA_EQUIPO(P_COD_EQUIPO_DES, P_COD_DESARROLLADOR)` (integrante o líder, D3), con el encabezado de `firebird/convenciones.md`. Verificar: `partir-sql.ps1` lo parte sin error.
- [x] 3.3 Escribir en `pendientes/04..06-*.sql` las versiones nuevas de `FN_MCP_ACCESO_CLIENTE`, `FN_MCP_ACCESO_DESARROLLADOR` y `FN_MCP_ACCESO_TAREA` (D4). Usan `CREATE OR ALTER` con la misma firma, toman el cliente de la tarea según 1.1 y no cambian el modo "solo propias". Verificar: `partir-sql.ps1` las parte sin error y la firma coincide con la del respaldo.
- [x] 3.4 Escribir en `pendientes/07..NN-*.sql` el filtro `AND FN_MCP_ACCESO_TAREA(<tarea>, 0) = 1`, marcado `PROVISORIO MCP`, en cada SP relevado en 1.2 (D5). Verificar: el diff de cada script contra su respaldo es solo el filtro.
- [x] 3.5 Aplicar el grupo 03–NN con ok explícito del usuario y registrarlo en `aplicados/`. Verificar en `crear`:
  - `FN_MCP_PARTICIPA_EQUIPO` devuelve 1 para un integrante, 1 para un líder que no es integrante y 0 para un ajeno;
  - `FN_MCP_ACCESO_CLIENTE` para 11116111: el cliente 501777 da 1 y el 502194 da 0. Para un perfil 0, los dos dan 1;
  - `FN_MCP_ACCESO_DESARROLLADOR`: 11116111 → 11164111 da 1 y 11116111 → él mismo da 1;
  - `FN_MCP_ACCESO_TAREA`: una tarea propia da 1, una de 11164111 del cliente 501777 da 1, y el modo 1 sobre la tarea de un compañero da 0.
- [x] 3.6 Probar el préstamo con datos de prueba en `datos-prueba/prestamo-interno.sql`: un interno agregado al equipo de FUTURO, con tareas de 501777 y de otro cliente. Verificar:
  - el listado por el MCP de 11116111 trae solo las tareas de 501777;
  - con el equipo dado de baja, el cliente 501777 da 0;
  - para perfil 0, los SP del 1.2 devuelven las mismas filas que antes.

  Después se corre la limpieza del script.

## 4. Verificación y eliminación de la tabla provisoria

- [x] 4.1 Repetir la foto de 1.4 y compararla con la de "antes" (resultado en `workspace/equipos-desarrolladores-acceso-despues.md`). Verificar:
  - los clientes y compañeros visibles son iguales;
  - las diferencias en tareas se limitan a tareas de clientes ajenos al equipo, y se documentan;
  - para el interno no cambia nada.
- [x] 4.2 Verificar en `crear` que nada depende ya de `MCP_USUARIOS_CLIENTES` (`RDB$DEPENDENCIES`). Verificar: la consulta no devuelve dependientes.
- [x] 4.3 Escribir `pendientes/NN-drop-mcp-usuarios-clientes.sql` y su respaldo en `rollback/` (DDL de la tabla + `INSERT` de sus filas actuales), aplicarlo con ok explícito del usuario y registrarlo en `aplicados/`. Verificar: la tabla no existe y 11116111 sigue viendo el cliente 501777 por el MCP.
- [x] 4.4 Actualizar `workspace/decisiones-mcp-tickets.md` y `workspace/provisorio-acceso-clientes-mcp.sql` (nota de que la tabla provisoria fue reemplazada por los equipos). Verificar: ningún documento vigente indica `MCP_USUARIOS_CLIENTES` como mecanismo actual.

## Workflow follow-up

- Al archivar, listar en orden los scripts de `db-scripts/equipos-desarrolladores/aplicados/` para que el usuario los aplique en `crear-prod`, y repetir ahí la comparación de 4.1.
- Cargar los equipos internos (JK3, Delphi, IA, Soporte) con los integrantes y líderes que dé el usuario. No bloquea el acceso; lo necesita `mapa-tools-tickets`.
- Definir dónde se dan de alta los equipos (JK3, portal o script). Está preguntado al responsable del portal.
- Archivar el change después de la revisión.
