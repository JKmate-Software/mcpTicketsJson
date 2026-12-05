# Design

## Context

El motivo está en `proposal.md`. El modelo se decidió en la sesión de explore del 02/12 y el 03/12; las decisiones generales del MCP están en `workspace/decisiones-mcp-tickets.md`.

Estado de `crear` (firebird-desarrollo), verificado el 2026-12-04:

- **Motor.** Firebird **3.0.13**. Los identificadores admiten como máximo 31 caracteres.
- **Script provisorio aplicado.** `workspace/provisorio-acceso-clientes-mcp.sql` está aplicado completo, incluida la sección 4. Existen `MCP_USUARIOS_CLIENTES`, `FN_MCP_PERFIL`, `FN_MCP_DESARROLLADOR_SESION`, `FN_MCP_ACCESO_CLIENTE`, `FN_MCP_ACCESO_TICKET`, `FN_MCP_ACCESO_NRO_TICKET`, `FN_MCP_ACCESO_DESARROLLADOR`, `FN_MCP_ACCESO_TAREA` y `PROC_VALIDA_ACCESO_MCP`.
- **Quién depende de `MCP_USUARIOS_CLIENTES`.** Solo `FN_MCP_ACCESO_CLIENTE` y `FN_MCP_ACCESO_DESARROLLADOR`.
- **Quién depende de las funciones `FN_MCP_*` y de `PROC_VALIDA_ACCESO_MCP`:** 18 SP de negocio. `GET_ASIGNACION`, `GET_ASIGNACION_DESARROLLADORES`, `SET_ASIGNACION_JK3`, `UDP_ASIGNACION_JK3`, `SET_ORDEN_KANBAN_ASIGNACION`, `PROC_GET_MENSAJES_ASIGNACION`, `PROC_INSERT_MENSAJES_ASIGNACION`, `PROC_GRABAR_EVENTO`, `PROC_GET_EVTOS_X_USUARIO`, `PROC_CHECK_DISPONIB_AGENDAS`, `PROC_GET_AGENDAS_TICKET_ADMIN`, `PROC_GET_PRES_TICKET_PORTAL`, `PROC_GET_HITOS_TICKET_PORTAL`, `PROC_GET_INFO_TICKET_PORTAL`, `PROC_GET_TICKETS_ADMIN_PORTAL`, `PROC_GET_CLIENTES_X_NOMBRE`, `PROC_INSERT_MENSAJE_RECLAMO_JK3` y `PROC_INS_MEN_TICKET_PORTAL`.
- **Contenido de `MCP_USUARIOS_CLIENTES` (4 filas):**

  | Usuario | Perfil | `COD_DESARROLLADOR` | Cliente |
  |---|---|---|---|
  | 11116111 | 1 | 11116111 | 501777 FUTURO S.A. |
  | 11164111 | 1 | 11164111 | 501777 FUTURO S.A. |
  | 15232 | 2 | nulo | 502194 DESARROLLO URBANO DE TEPIC |
  | 15261 | 2 | nulo | 502194 DESARROLLO URBANO DE TEPIC |

  Las dos filas de TEPIC no tienen efecto. Son usuarios de perfil 2, para los que `FN_MCP_ACCESO_CLIENTE` lee `CLIENTES_USUARIOS`, y ahí ya figuran con el mismo cliente.
- **Patrón existente.** `EQUIPO_VENDEDORES` (vacía) es una cabecera con `COD_EQUIPO`, `COD_JEFE_EQUIPO`, `DESCRIPCION`, `OBSERVACION` y `FECHA_BAJA`.
- **`ADMIN_DESARROLLADORES`** (199 filas, 50 desarrolladores) es la lista de a pares que usa JK3 para decidir quién ve las tareas y horas de quién. No es un equipo y este change no la toca.
- **`ASIGNACION_JK3`** tiene `COD_DESARROLLADOR`, `COD_EMPRESA` y `NRO_TICKET`. Que `COD_EMPRESA` sea el cliente de la tarea (= `CLIENTES.COD_CLIENTE`) viene del relevamiento del catálogo de casos de uso: **A CONFIRMAR**.

## Goals / Non-Goals

**Goals:**
- Modelar los equipos con líder, integrantes y cliente opcional.
- Que el acceso de los externos (perfil 1) salga de los equipos, con la misma firma en las funciones.
- Que un interno prestado a un equipo externo no exponga a ese equipo nada fuera de su cliente.

**Non-Goals:**
- Cambiar lo que ven los internos (perfil 0) o los usuarios de cliente (perfil 2).
- Reemplazar `ADMIN_DESARROLLADORES`.
- Definir las capacidades del MCP v2, como ver métricas de otros. Eso va en `mapa-tools-tickets`, que lee estas tablas.

## Decisions

### D1. Dos tablas, relación N:M

```
EQUIPOS_DESARROLLADORES                     EQUIPOS_DES_INTEGRANTES
  COD_EQUIPO_DES          PK  <-----------+   COD_EQUIPO_DES     PK, FK
  DESCRIPCION             NOT NULL        +-- COD_DESARROLLADOR  PK, FK -> DESARROLLADORES
  COD_CLIENTE             FK, NULL = interno
  COD_DESARROLLADOR_LIDER FK, NULL = sin líder
  OBSERVACION
  FECHA_BAJA              NULL = activo
```

- **N:M.** Un desarrollador puede estar en más de un equipo (confirmado el 2026-12-02).
- **El líder es una columna de la cabecera, no un integrante marcado.** "¿Quién lidera?" se resuelve con una sola fila, y un equipo no puede tener dos líderes por error. El líder participa del equipo aunque no figure como integrante (D3).
- **Nombres.** `EQUIPOS_DES_INTEGRANTES` lo eligió el usuario el 2026-12-04. Las columnas y constraints usan `EQUIPO_DES` / `EQ_DES` para quedar dentro de los 31 caracteres.
- **Baja lógica con `FECHA_BAJA`**, como en `EQUIPO_VENDEDORES`. Un equipo dado de baja no da acceso.

*Alternativa descartada:* una columna `COD_EQUIPO` en `DESARROLLADORES`. No admite varios equipos ni préstamos.

*Alternativa descartada:* reusar `EQUIPO_VENDEDORES`. Es de vendedores (`COD_JEFE_EQUIPO` apunta a vendedores) y tiene columnas comerciales.

### D2. El cliente define si el equipo es interno o externo

- **`COD_CLIENTE` nulo:** equipo interno (JK3, Delphi, IA, Soporte). No da acceso a nada en el MCP: los internos ya ven todo por ser perfil 0. Sirve para la pertenencia y el liderazgo que usan las métricas.
- **`COD_CLIENTE` con valor:** equipo externo. Para un usuario de perfil 1, solo cuentan los equipos externos activos.

### D3. "Participar" de un equipo

Un desarrollador participa de un equipo si figura en `EQUIPOS_DES_INTEGRANTES` o si es su `COD_DESARROLLADOR_LIDER`. El desarrollador de la sesión sale de `FN_MCP_DESARROLLADOR_SESION()`. Un usuario de perfil 1 sin `COD_DESARROLLADOR` no participa de nada y queda sin acceso, igual que hoy.

### D4. Reglas de acceso del perfil 1, con la misma firma

| Función | Regla nueva (perfil 1) | Antes |
|---|---|---|
| `FN_MCP_ACCESO_CLIENTE(P_COD_CLIENTE)` | 1 si participa de un equipo externo activo de ese cliente | estaba en `MCP_USUARIOS_CLIENTES` |
| `FN_MCP_ACCESO_DESARROLLADOR(P_COD_DESARROLLADOR)` | 1 si es él mismo, o si los dos participan de un mismo equipo externo activo | compartían un cliente |
| `FN_MCP_ACCESO_TAREA(P_COD_ASIGNACION_JK3, 0)` | 1 si la tarea es propia, o si existe un equipo externo activo **del cliente de la tarea** del que participan él y el desarrollador de la tarea | la tarea era de un compañero, de cualquier cliente |
| `FN_MCP_ACCESO_TAREA(..., 1)` | sin cambios: solo la propia | |

Para perfil 0, para perfil 2 y sin sesión MCP, las tres funciones devuelven lo mismo que hoy.

- **Cliente de la tarea:** `ASIGNACION_JK3.COD_EMPRESA`. Si es nulo y `NRO_TICKET` es numérico, se usa `RECLAMOS.COD_CLIENTE` del ticket. Si no hay cliente, solo la ve el desarrollador de la tarea. La equivalencia entre `COD_EMPRESA` y el cliente está **A CONFIRMAR**.
- **El préstamo.** Si Gustavo, interno, se presta al equipo "FUTURO Cupones", sus compañeros externos ven solo sus tareas de FUTURO. Sin esta regla verían en qué trabaja para otros clientes (confirmado el 2026-12-03).
- **Cambio de comportamiento para FUTURO.** Hoy un externo ve todas las tareas de un compañero; después, solo las de FUTURO. Como los compañeros actuales son desarrolladores de FUTURO, en la práctica no debería cambiar nada. Lo verifica la tarea de comparación antes y después.

Script propuesto (no se aplica sin confirmación; una vez aplicado se versiona en `db/` y este design pasa a referenciarlo):

```sql
CREATE GENERATOR GEN_EQUIPOS_DESARROLLADORES;

CREATE TABLE EQUIPOS_DESARROLLADORES (
  COD_EQUIPO_DES           INTEGER NOT NULL,
  DESCRIPCION              VARCHAR(50) NOT NULL,
  COD_CLIENTE              INTEGER,
  COD_DESARROLLADOR_LIDER  INTEGER,
  OBSERVACION              BLOB SUB_TYPE TEXT,
  FECHA_BAJA               DATE,
  CONSTRAINT PK_EQUIPOS_DESARROLLADORES PRIMARY KEY (COD_EQUIPO_DES),
  CONSTRAINT FK_EQ_DES_CLIENTES FOREIGN KEY (COD_CLIENTE) REFERENCES CLIENTES (COD_CLIENTE),
  CONSTRAINT FK_EQ_DES_LIDER FOREIGN KEY (COD_DESARROLLADOR_LIDER)
    REFERENCES DESARROLLADORES (COD_DESARROLLADOR)
);

CREATE TABLE EQUIPOS_DES_INTEGRANTES (
  COD_EQUIPO_DES     INTEGER NOT NULL,
  COD_DESARROLLADOR  INTEGER NOT NULL,
  CONSTRAINT PK_EQUIPOS_DES_INTEGRANTES PRIMARY KEY (COD_EQUIPO_DES, COD_DESARROLLADOR),
  CONSTRAINT FK_EQ_DES_INT_EQUIPO FOREIGN KEY (COD_EQUIPO_DES)
    REFERENCES EQUIPOS_DESARROLLADORES (COD_EQUIPO_DES) ON DELETE CASCADE,
  CONSTRAINT FK_EQ_DES_INT_DESARROLLADOR FOREIGN KEY (COD_DESARROLLADOR)
    REFERENCES DESARROLLADORES (COD_DESARROLLADOR)
);

CREATE INDEX IX_EQ_DES_INT_DESARROLLADOR ON EQUIPOS_DES_INTEGRANTES (COD_DESARROLLADOR);
CREATE INDEX IX_EQ_DES_CLIENTE ON EQUIPOS_DESARROLLADORES (COD_CLIENTE);

COMMENT ON TABLE EQUIPOS_DESARROLLADORES IS
  'Equipos de desarrollo. COD_CLIENTE nulo = interno; con cliente = externo (sus integrantes ven solo ese cliente por el MCP).';
COMMENT ON TABLE EQUIPOS_DES_INTEGRANTES IS
  'Integrantes de cada equipo de desarrollo (N:M). El líder participa aunque no figure acá.';
```

El núcleo común de las tres funciones es "¿la sesión y el desarrollador X participan de un equipo externo activo del cliente C?". Ejemplo para `FN_MCP_ACCESO_TAREA`, con `C` como el cliente de la tarea y `X` como su desarrollador:

```sql
EXISTS (
  SELECT 1
  FROM EQUIPOS_DESARROLLADORES E
  WHERE E.COD_CLIENTE = :C
    AND E.FECHA_BAJA IS NULL
    AND (E.COD_DESARROLLADOR_LIDER = :V_YO
         OR EXISTS (SELECT 1 FROM EQUIPOS_DES_INTEGRANTES I
                    WHERE I.COD_EQUIPO_DES = E.COD_EQUIPO_DES AND I.COD_DESARROLLADOR = :V_YO))
    AND (E.COD_DESARROLLADOR_LIDER = :X
         OR EXISTS (SELECT 1 FROM EQUIPOS_DES_INTEGRANTES I
                    WHERE I.COD_EQUIPO_DES = E.COD_EQUIPO_DES AND I.COD_DESARROLLADOR = :X)))
```

`FN_MCP_ACCESO_DESARROLLADOR` es la misma condición sin filtrar por cliente (solo `COD_CLIENTE IS NOT NULL`). `FN_MCP_ACCESO_CLIENTE` es solo la mitad que mira a la sesión. Para no repetir la lógica tres veces, puede ir en una función privada `FN_MCP_PARTICIPA_EQUIPO(P_COD_EQUIPO_DES, P_COD_DESARROLLADOR)`: 24 caracteres. El texto final de las funciones se escribe al aplicar y sigue la convención de encabezado de `firebird/convenciones.md`.

### D5. Listados que validan por desarrollador, no por tarea

`FN_MCP_ACCESO_DESARROLLADOR` responde sí o no. Con préstamos no alcanza: "sí, pero solo lo de este cliente". Hay SP que validan una sola vez por desarrollador y después devuelven todas sus tareas. El caso verificado es `GET_ASIGNACION_DESARROLLADORES`, que llama a `PROC_VALIDA_ACCESO_MCP('DESARROLLADOR', ...)` y lista sin más filtro.

En esos SP se agrega un filtro por fila, `AND FN_MCP_ACCESO_TAREA(<tarea>, 0) = 1`, marcado `PROVISORIO MCP` como las líneas que ya agregó el script. Para perfil 0 la función devuelve 1 sin consultar nada, así que JK3 y el portal no cambian.

- **Pendiente:** relevar todos los SP que llaman a `PROC_VALIDA_ACCESO_MCP` con tipo `DESARROLLADOR` o `TAREA_COMPANERO` y que devuelven varias tareas u horas. Va como tarea del change.

*Alternativa descartada:* que la función devuelva la lista de clientes permitidos. Cambiaría la firma, y con ella los 18 dependientes.

### D6. Migración y eliminación de `MCP_USUARIOS_CLIENTES`

1. Crear las tablas.
2. Crear el equipo externo "FUTURO S.A." (cliente 501777) con los integrantes 11116111 y 11164111. Líder: **A CONFIRMAR** (puede quedar nulo).
3. Reescribir las tres funciones (D4) y agregar el filtro de D5.
4. Comparar antes y después con los dos usuarios de FUTURO y con un interno: clientes visibles, compañeros y tareas visibles.
5. Eliminar `MCP_USUARIOS_CLIENTES`. Las filas de TEPIC se descartan porque son redundantes con `CLIENTES_USUARIOS`.

Los equipos internos (JK3, Delphi, IA, Soporte) se cargan con datos que da el usuario (ver Open Questions). Que todavía no estén cargados no afecta el acceso, porque solo los usan las métricas del MCP v2.

## Risks / Trade-offs

- **[Un SP lista por desarrollador sin el filtro de D5]** → un externo vería tareas de otros clientes de un interno prestado. Mitigación: el relevamiento de D5 se hace antes de habilitar el primer préstamo. Hasta entonces no se prestan internos, y sin préstamos la regla nueva equivale a la anterior.
- **[`COD_EMPRESA` no es el cliente de la tarea]** → las tareas sin ticket de un compañero quedarían invisibles o mal filtradas. Mitigación: confirmarlo con datos antes de aplicar (A CONFIRMAR).
- **[Cambio en infraestructura compartida]** → la v1 y el portal usan las mismas funciones. Mitigación: misma firma, sin cambios para perfil 0 y sin sesión MCP, comparación antes y después (D6.4) y aplicar primero en `crear`.
- **[Costo de las funciones por fila]** → los `EXISTS` corren por fila en los listados. Mitigación: índices de D4. Los equipos son pocos.

## Migration Plan

- Aplicar en `crear` (firebird-desarrollo), verificar con D6.4 y recién después en `crear-prod`, que está registrada en solo lectura en este entorno y la aplica el usuario.
- **Rollback:** antes del paso 5 alcanza con restaurar las versiones actuales de las funciones, que están en el script provisorio. Después del paso 5 hay que recrear `MCP_USUARIOS_CLIENTES` con sus 2 filas útiles. Por eso el paso 5 va último, separado del resto.

## Open Questions

- **Dónde se dan de alta los equipos.** ¿Formulario de JK3, el portal o un script mientras tanto? Está preguntado al responsable de la página de tickets en el artifact del 03/12. No cambia el modelo.
- **Integrantes y líderes de los equipos internos** (JK3, Delphi, IA, Soporte) y el líder del equipo de FUTURO. Los da el usuario.
