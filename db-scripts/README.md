# db-scripts

Scripts SQL de los cambios de base de datos que salen de changes de OpenSpec: creación o modificación de tablas, columnas, procedures, funciones, vistas, triggers, índices y datos de catálogo o de migración.

Es el mismo patrón que usan `Jk3OpenSpec` y `Delphi` (`db-scripts/`), adaptado a este repo.

**Relación con `db/`.** `db/procedimientos/` es el set de instalación de los SP que llama el servidor (la capa `PROC_MCP_*` / `PRV_MCP_*`): la última versión de cada uno, en orden de ejecución (ver `db/README.md`). `db-scripts/` es el historial por change. Si un change crea, modifica o elimina uno de esos SP, el script pasa por `db-scripts/` y, una vez aplicado, `db/procedimientos/` se actualiza para reflejarlo.

## Estructura

```
db-scripts/
  <nombre-change>/
    pendientes/
    aplicados/
    rollback/
    datos-prueba/
```

Hay una carpeta por change, con el mismo nombre que `openspec/changes/<nombre-change>/`. Las subcarpetas se crean cuando hacen falta.

La división no es DDL contra DML, sino **lo que persiste contra lo descartable**:

| Carpeta | Qué va | Nombre | Ciclo de vida |
|---|---|---|---|
| `pendientes/` | Scripts sin confirmar | `NN-<nombre>.sql` (`NN` = orden de ejecución: `01`, `02`...) | Pasa a `aplicados/` o se borra |
| `aplicados/` | Lo que cambió la base y debe persistir: DDL, seeds de catálogo, migraciones de datos | `AAAAMMDD-NN-<nombre>.sql` | Inmutable |
| `rollback/` | Estado previo a un cambio destructivo | `NN-<nombre>-rollback.sql`; al aplicar, toma la fecha del aplicado | Permanente |
| `datos-prueba/` | Datos de humo o de desarrollo | `<nombre>.sql` | Descartable; no pasa por confirmación ni llega a `aplicados/` |

## Reglas de escritura

- SQL completo y ejecutable, compatible con **Firebird 3.0** (sin `INT128`, `DECFLOAT`, `TIME ZONE` ni otras features de FB4/5). Identificadores de 31 caracteres como máximo.
- Scripts cortos e **idempotentes** cuando se pueda: `CREATE OR ALTER`, o verificaciones contra `RDB$*` si se va a reejecutar. La ejecución para en el primer error y no hay rollback automático.
- `SET TERM ^ ;` ... `SET TERM ; ^` alrededor de procedures, funciones y triggers.
- Los `.sql` se guardan en **UTF-8**. La base usa `ISO8859_1`: al correrlos a mano, conectarse con charset UTF8 (ver `db/README.md`).
- Naming, contrato `RESULTADO`/`MENSAJE_ERROR`, encabezado de comentarios y tipos: hub JKMate-Knowledge `firebird/convenciones.md` (skill `convenciones-jkmate:firebird-conventions`).
- Encabezado mínimo:

  ```sql
  -- Change: <nombre-change> | Task: <n.m>
  -- Objetivo: <una línea>
  -- Inverso: <DROP/DELETE que lo deshace, o "ver rollback/NN-<nombre>-rollback.sql">
  ```

## Flujo

1. **Propuesta**: el SQL completo de cada tarea de base se escribe en `<change>/pendientes/NN-<nombre>.sql`, y la tarea lo referencia. El design.md del change también lo referencia en lugar de copiarlo. Si el cambio es destructivo, su respaldo va en `rollback/` (ver Rollback). Los datos de prueba van directo a `datos-prueba/`.
2. **Confirmación explícita del usuario**, una vez por grupo. El agente muestra todos los `.sql` del grupo en `pendientes/`, con sus respaldos (lista y contenido actual), y un solo ok autoriza a aplicar todo lo mostrado. No valen como confirmación la aprobación del change ni un "seguí" genérico. Si un archivo cambia, se agrega o se quita después del ok, hace falta un ok nuevo.
3. **Aplicación** en DESARROLLO (`crear`, server `firebird-desarrollo` de `.mcp.json`, que necesita `ALLOW_RAW_SQL=true`):
   - **Por el agente**: ejecuta el contenido confirmado en orden, con una sentencia por llamada a `execute-query`, cada una con el parámetro `change` = nombre del change. Se detiene en el primer error, sin rollback, y el reporte detalla qué quedó aplicado. Nunca usa `execute-batch-queries` para DDL. Las sentencias salen de `scripts/db-scripts/partir-sql.ps1` (sin `SET TERM` ni terminador), no de una copia a mano.
   - **Manual** (alternativa): el usuario corre los scripts confirmados a mano en tres casos: el server no está conectado, no tiene escritura habilitada, o rechazó una sentencia con `SECURITY_ERROR` por el filtro `validateSql`. En ese caso el script **no** se reescribe para esquivar el filtro.
4. **Registro**: el script se registra recién cuando se aplicó, ya sea por el agente o porque el usuario confirmó que lo corrió a mano. Se mueve a `<change>/aplicados/AAAAMMDD-NN-<nombre>.sql` con esta primera línea, que **reemplaza** a la línea `-- Change: ... | Task: ...` del encabezado mínimo, y la tarea se marca como hecha:

   ```sql
   -- Change: <nombre-change> | Task: <n.m> | Base: <alias> | Por: <agente o manual> | Aplicado: AAAA-MM-DD
   ```

   Si tiene respaldo, se renombra con el mismo prefijo de fecha y queda en `rollback/`. Las dos cosas las hace `scripts/db-scripts/registrar-aplicado.ps1`:

   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/db-scripts/registrar-aplicado.ps1 -Script db-scripts\<change>\pendientes\01-x.sql -Task 2.1 -Base crear -Por agente
   ```

## Producción

`aplicados/` significa **aplicado en DESARROLLO**. `crear-prod` la actualiza el usuario, nunca el agente: en este entorno está registrada como solo lectura. Al archivar el change, se listan en orden los scripts de `aplicados/` para que el usuario los lleve a producción.

## Rollback

El respaldo es obligatorio solo ante un cambio destructivo sobre algo que ya existe:

- **`ALTER`, `DROP` o `CREATE OR ALTER` de un objeto existente:** se guarda su DDL actual, extraído con `firebird-desarrollo` (`describe-procedure`, `describe-function`, `describe-table`, o `execute-query` sobre `RDB$PROCEDURE_SOURCE` / `RDB$FUNCTION_SOURCE` / `RDB$TRIGGER_SOURCE`).
- **`UPDATE` o `DELETE`:** se guarda el `UPDATE` inverso o un respaldo de las filas afectadas.

Un `CREATE` nuevo o un `INSERT` no llevan archivo aparte: el `DROP` o `DELETE` inverso va en el encabezado del propio script.

El respaldo se escribe junto al pendiente y se confirma con él, porque después del `ALTER` el cuerpo viejo ya no se recupera. Ejecutar un rollback es un cambio más: se copia a `aplicados/AAAAMMDD-NN-revertir-<nombre>.sql` y el original queda en `rollback/`.

## Datos de prueba

Son idempotentes y llevan este encabezado:

```sql
-- DATOS DE PRUEBA - NO EJECUTAR EN PRODUCCIÓN
-- Base destino: crear | Change: <nombre-change>
-- Limpieza: <DELETE que lo deshace, o "idempotente: reejecutable">
```

## Límites conocidos

- **Sin atomicidad entre sentencias:** cada `execute-query` hace su propio commit. Si un grupo falla a mitad, lo anterior ya quedó aplicado. Mitigación: parar en el primer error, reportar qué se aplicó y escribir scripts reejecutables. `execute-batch-queries` no sirve como transacción.
- **Falsos positivos de `validateSql`:** algunos scripts legítimos pueden salir rechazados con `SECURITY_ERROR`. Pasa con un bloque PSQL que tiene `;` seguido de `DROP`, y con un DDL que no es PSQL y lleva `UNION SELECT` o varias sentencias. Ese script lo corre el usuario a mano; nunca se reescribe para esquivar el filtro. Historia y casos: `D:\Desarrollo\_Repos\mcpFirebird\ISSUE_FILTRO_SEGURIDAD_SQL.md`.
