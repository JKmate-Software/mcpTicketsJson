# Design

> Change de análisis: no se implementa. Describe cómo podría ser un modelo de capacidades común a los MCP, para decidir si se adopta. La decisión vigente sigue siendo `mapa-tools-tickets` D5, con permisos por marcas de `USUARIOS`.

## Context

El motivo está en `proposal.md`. Hoy conviven tres mecanismos. Todo lo que sigue se verificó en `crear` (firebird-desarrollo) el 2026-12-04.

### 1. Marcas en `USUARIOS` (y `DESARROLLADORES.ES_ANALISTA`)

- Hay **22 columnas** de tipo marca, por ejemplo:
  - `ES_ADMIN`, `ES_MEDICO`, `ES_ENFERMERO`, `ES_ASESOR_FUNERARIA`;
  - `PUEDE_PRESUPUESTAR`, `PUEDE_AUTORIZAR`, `PUEDE_RECIBIR_CAJA`;
  - `PERMITE_FACTURAR`, `PERMITE_VER_DEUDA`, `PERMITE_OTORGAR_DESCUENTOS`, `PERMITE_EDITAR_VENDEDOR`;
  - `INGRESA_MJES_COBRANZA`, `INGRESA_MJES_PROSPECCION`;
  - `DE_CREAR`, `PROPIO`.
- Cada permiso nuevo exige una columna nueva y un cambio en el formulario de usuarios.
- Las marcas no tienen alcance ni dicen a qué módulo pertenecen.

### 2. RBAC de JK3

```
USUARIOS --< USUARIOS_PERFILES_SEGURIDAD >-- PERFILES_SEGURIDAD
                                                   |
                         +-------------------------+------------------------+
                         v                                                  v
          PERMISOS_PROCESOS_SISTEMAS                               PERMISOS_CAT_PROCESOS
          (perfil x proceso)                                       (perfil x categoría de procesos)
          ACCESO, REGISTRO, AUTORIZACION, CONFIGURACION,           mismas columnas; el permiso
          SOLO_LECTURA, RESTRINGIDO_INSERTAR/MODIFICAR/BORRAR,     directo pisa al de la categoría
          MAIL_*
                         |
                         v
          PROCESOS_SISTEMAS (5059 filas: formularios, browsers, procesos web; 46 columnas
                             con HTML, JS, módulos, menú, estado del formulario)
```

- **Resolución.** `PERMISOS_EFECTIVOS_PROCESO(COD_USUARIO, COD_PROCESO_SISTEMA)` resuelve el permiso efectivo (el MAX entre los perfiles del usuario) con herencia por categoría. También están `PERMISOS_EFECTIVOS`, `_LIST`, `_X_PROCESOS` y `PROC_PERM_EFEC_TODOS`.
- **Uso en `crear`.** Se usa poco: 2 perfiles ("General" con 16 usuarios y 34 permisos; "listados" con 2 usuarios y 3 permisos), y 28 permisos por categoría. Si en las bases de los clientes es la forma real de administrar la seguridad está **A CONFIRMAR**.
- **Tablas vacías.** `GRUPOS` y `REPORTES_WEB_WEBSERV_GRUPOS` (webservices por grupo) están vacías. `METODOS_WEBSERVICES` no tiene columna de permiso, solo `REQUIERE_TOKEN`.

### 3. Alcance por datos en los MCP

- **Claim de identidad.** Cada archivo de funciones declara la que requiere: `COD_USUARIO` en tickets y `COD_VENDEDOR` en prospección, previsión, prenecesidad y demo.
- **Alcance por cliente.** Tickets suma el alcance con `FN_MCP_PERFIL` / `FN_MCP_ACCESO_*` y los equipos (`equipos-desarrolladores`).
- **Equipos de vendedores.** Existe `EQUIPO_VENDEDORES` (`COD_JEFE_EQUIPO`), que es el equivalente comercial de los equipos de desarrollo.
- **Credenciales OAuth.** `MCP_OAUTH_CREDENCIALES` tiene 599 credenciales, cada una de un usuario. Hoy una credencial da exactamente los permisos de su usuario.

## Goals / Non-Goals

**Goals:**
- Un modelo que sirva para cualquier MCP, no solo para tickets.
- Separar "qué puede hacer" de "sobre qué datos".
- Que una tool declare qué necesita y que el servidor lo aplique en forma genérica.
- Un camino de adopción que no rompa lo que ya funciona con marcas.

**Non-Goals:**
- Reemplazar el RBAC de JK3 para formularios.
- Diseñar la pantalla de administración.
- Implementar o migrar algo en este change.

## Decisions

### D1. Tres ejes independientes

```
  IDENTIDAD                    CAPACIDAD                        ALCANCE
  "quién es"                   "qué puede hacer"                "sobre qué datos"
  -------------------------    -----------------------------    ------------------------------
  sesión: COD_USUARIO,         verbo de negocio de un MCP:      PROPIO < EQUIPO < TODOS
  COD_VENDEDOR, ... (claims    tickets.gestionar_ticket,        + el filtro de perfil externo
  del token o config stdio)    comercial.otorgar_descuento      (clientes, equipos externos)
  -------------------------    -----------------------------    ------------------------------
  ya resuelto (OAuth)          ESTE ANÁLISIS                    equipos / FN_MCP_ACCESO_* /
                                                                EQUIPO_VENDEDORES
```

- **La capacidad lleva un nivel de alcance (PROPIO, EQUIPO, TODOS)**, pero no la lista concreta de datos. Qué es "el equipo" lo resuelve cada MCP con sus tablas: `EQUIPOS_DES_INTEGRANTES` en tickets y `EQUIPO_VENDEDORES` en comercial.
- **El perfil externo es un techo.** Una capacidad nunca amplía lo que permite `FN_MCP_ACCESO_*`. Un desarrollador de cliente con `TODOS` sigue viendo solo los clientes de sus equipos.

*Alternativa descartada:* meter el alcance en la capacidad, como `ver_metricas_todos` y `ver_metricas_equipo`. Multiplica las capacidades y obliga a cada SP a conocer las variantes.

### D2. Granularidad: una capacidad es una acción de negocio

- **No es una tool ni un SP.** Varias tools comparten capacidad: `actualizar_ticket` y `guardar_evento` de una visita usan las dos `tickets.gestionar_ticket`. Si la capacidad fuera la tool, renombrar una tool rompería los permisos.
- **Código estable `<mcp>.<accion>`**, en snake_case y con el MCP como prefijo: `tickets.ver_metricas_otros`, `comercial.ver_prospectos`. El prefijo evita choques entre MCP y permite listar las capacidades de uno.
- **La lectura básica no es una capacidad.** Lo que cualquiera con acceso al MCP puede ver lo controla el alcance, no una capacidad. Así no hace falta conceder `tickets.ver_tickets` a todos.

### D3. Dónde guardarlas: cuatro alternativas

| Criterio | A. Marcas en `USUARIOS` (hoy) | B. Tablas `MCP_*` propias con perfiles propios | C. RBAC de JK3 (`PROCESOS_SISTEMAS`) | D. Catálogo `MCP_*` + perfiles de seguridad de JK3 + marcas como fuente heredada |
|---|---|---|---|---|
| Capacidad nueva | DDL + formulario | INSERT | INSERT de un "proceso" | INSERT |
| Alcance (PROPIO/EQUIPO/TODOS) | no | sí | no (verbos fijos: acceso, registro, autorización) | sí |
| Agrupa por MCP | no | sí | por categoría | sí |
| Administración | formulario de usuarios (existe) | pantalla nueva + perfiles nuevos | formulario de perfiles de JK3 (existe) | perfiles de JK3 (existe) + pantalla del catálogo |
| Roles | no (marca por usuario) | sí, duplicados con JK3 | sí | sí, los mismos de JK3 |
| Excepción por usuario | sí (es lo único) | sí | no | sí |
| Restringir una credencial (agente automático) | no | sí | no | sí |
| Mezcla con formularios | no | no | **sí**: un permiso de MCP sería una fila más entre 5059 formularios con HTML y JS | no |
| Compatible con lo que hay | total | nada | parcial | total (D7) |

**Recomendación: D.**
- **A** no escala: suma una columna por permiso, no tiene alcance ni agrupa por MCP.
- **B** duplica roles que JK3 ya tiene, y obligaría a administrar dos conjuntos de perfiles.
- **C** reusa lo que existe, pero `PROCESOS_SISTEMAS` es la tabla de formularios. Sus verbos fijos no expresan alcance, y mezclar capacidades con formularios ensucia las dos cosas.
- **D** reusa los *perfiles* y la asignación de usuarios de JK3, pero no `PROCESOS_SISTEMAS`. Agrega solo el catálogo y las concesiones, y deja que las marcas sigan valiendo como fuente.

### D4. Modelo de tablas (alternativa D)

```
MCP_CAPACIDADES                               catálogo, uno por capacidad
  COD_CAPACIDAD_MCP     PK
  CODIGO                VARCHAR(60) UNIQUE    'tickets.gestionar_ticket'
  MCP                   VARCHAR(30)           'tickets'
  DESCRIPCION           VARCHAR(250)
  ES_ESCRITURA          SMALLINT              para annotations y para "solo lectura"
  USA_ALCANCE           SMALLINT              0 = sí/no; 1 = PROPIO/EQUIPO/TODOS
  CAMPO_HEREDADO        VARCHAR(31) NULL      columna de USUARIOS que la concede (D7),
                                              ej. 'PUEDE_PRESUPUESTAR'
  ALCANCE_HEREDADO      VARCHAR(10) NULL      alcance que da esa columna
  ACTIVO                SMALLINT

MCP_PERFILES_CAPACIDADES                      concesión por perfil de seguridad de JK3
  COD_PERFIL_SEGURIDAD  PK, FK -> PERFILES_SEGURIDAD
  COD_CAPACIDAD_MCP     PK, FK
  ALCANCE               VARCHAR(10) NULL      PROPIO | EQUIPO | TODOS

MCP_USUARIOS_CAPACIDADES                      excepción por usuario
  COD_USUARIO           PK, FK -> USUARIOS
  COD_CAPACIDAD_MCP     PK, FK
  CONCEDE               SMALLINT              1 = concede, 0 = revoca (gana sobre todo)
  ALCANCE               VARCHAR(10) NULL
  FECHA_HASTA           DATE NULL             concesiones temporales (reemplazos, préstamos)

MCP_CREDENCIALES_CAPACIDADES                  opcional: restringe una credencial OAuth
  COD_CREDENCIAL_MCP    PK, FK -> MCP_OAUTH_CREDENCIALES
  COD_CAPACIDAD_MCP     PK, FK                si la credencial tiene filas, solo puede
                                              usar esas (intersección con las del usuario)
```

Todos los nombres entran en el límite de 31 caracteres de Firebird 3.0.13; el más largo, `MCP_CREDENCIALES_CAPACIDADES`, tiene 28.

**Resolución.** Un `PRV_MCP_CAPACIDADES` lee la sesión y devuelve `(CODIGO, ALCANCE)` efectivos. Una `FN_MCP_CAPACIDAD('tickets.gestionar_ticket')` devuelve el alcance o NULL, para usar dentro de los SP.

```
 concedidas = perfiles de seguridad del usuario  (MCP_PERFILES_CAPACIDADES)
            + marcas heredadas en 1               (CAMPO_HEREDADO)
            + excepciones con CONCEDE = 1 vigentes
 efectivas  = concedidas - excepciones con CONCEDE = 0
            ∩ credencial (si MCP_CREDENCIALES_CAPACIDADES tiene filas para el token)
 alcance    = el mayor entre las fuentes (TODOS > EQUIPO > PROPIO)
```

- **La credencial restringe pero nunca amplía.** Resuelve el caso del usuario "Agente de Tickets" de `mapa-tools-tickets`: un flujo automático puede tener una credencial que solo comenta tareas, aunque el usuario tenga más permisos.
- **`FECHA_HASTA`** cubre reemplazos por vacaciones sin tocar perfiles.

### D5. Integración con el archivo de funciones y el servidor

```
 funciones/<mcp>-functions.json                        base
 ------------------------------                        ----
 servidor.capacidades: [                               MCP_CAPACIDADES  <-- se siembra desde
   { codigo, descripcion, esEscritura, usaAlcance } ]        el JSON (script idempotente)
 tools[].requiere: ["tickets.gestionar_ticket"]        concesiones: las administra JK3

 por cada request (http sin estado) o al iniciar (stdio):
   PRV_MCP_CAPACIDADES  -->  conjunto efectivo de la sesión
        |
        +--> tools/list: oculta las tools cuyo "requiere" no se cumple   (opcional por MCP)
        +--> tools/call: rechaza con error uniforme SIN_PERMISO + capacidad faltante
        +--> el SP vuelve a verificar con FN_MCP_CAPACIDAD                (defensa en profundidad)
```

- **El JSON define el catálogo y la base, las concesiones.** El texto de una capacidad se edita como cualquier texto del MCP (`agregar-catalogo-funciones-json`). Quién la tiene se administra en JK3. `validar-funciones` verifica que todo `requiere` exista en `servidor.capacidades`.
- **Las capacidades no viajan en el token.** El JWT lleva solo la identidad, y las capacidades se resuelven en la base en cada request. Así una revocación tiene efecto inmediato, coherente con "la visibilidad la decide la base" (decisión 18). El costo es una consulta por request; se puede cachear por `jti` unos segundos si hace falta.
- **Ocultar o rechazar.** Ocultar tools baja el costo de las definiciones (el cliente final usaría unas 6 de 20) y evita que el agente intente lo que no puede. Rechazar es más transparente para quien prueba. Por eso se configura por MCP.
- **Es genérico.** Un MCP nuevo declara sus capacidades en el JSON y no escribe código de permisos. Los handlers `procedure` y `webservice` también pueden declarar `requiere`.

### D6. Cómo quedaría tickets

| Capacidad | Escritura | Alcance | Fuente heredada (hoy) | Reemplaza en `mapa-tools-tickets` D5 |
|---|---|---|---|---|
| `tickets.gestionar_tareas` | sí | PROPIO / EQUIPO | `DE_CREAR` → PROPIO | gestionarTareas |
| `tickets.mensaje_al_cliente` | sí | - | `DE_CREAR`, `PUEDE_PRESUPUESTAR` | mensajeAlCliente |
| `tickets.gestionar_ticket` | sí | - | `PUEDE_PRESUPUESTAR` | gestionarTicket |
| `tickets.facturar` | sí | - | `PERMITE_FACTURAR` | facturar |
| `tickets.ver_metricas_otros` | no | EQUIPO / TODOS | `ES_ADMIN` → TODOS | verMetricasDeOtros |

- **Varias fuentes heredadas.** `CAMPO_HEREDADO` admite una sola columna. Para `mensaje_al_cliente` (dos marcas) harían falta dos filas de herencia, o una tabla `MCP_CAPACIDADES_HEREDADAS`. Se resuelve al implementar.
- **El líder con alcance EQUIPO.** Hoy ser líder sale de `EQUIPOS_DESARROLLADORES.COD_DESARROLLADOR_LIDER`, no de una concesión. Hay dos opciones:
  - una regla del MCP: liderar un equipo concede `ver_metricas_otros` con alcance EQUIPO;
  - un perfil de seguridad "Líderes" con esa concesión.

  La primera evita que alguien quede como líder sin el permiso, o con el permiso sin ser líder. Queda abierta.
- **Gerencia** no tiene ninguna capacidad de escritura: sigue en solo lectura sin una regla especial.

### D7. Adopción sin romper

```
 Fase 0  catálogo con CAMPO_HEREDADO en todas las capacidades
         -> se comporta exactamente igual que las marcas de hoy
 Fase 1  capacidades nuevas (MCP comerciales, aprobaciones) solo por perfiles de seguridad
         -> ninguna columna nueva en USUARIOS
 Fase 2  opcional: pasar las marcas a perfiles y borrar CAMPO_HEREDADO
         -> solo si JK3 deja de leer esas columnas en otros lugares
```

Si tickets adopta el modelo antes de su etapa 1, `PRV_MCP_SESION` (de `mapa-tools-tickets`) llama a `PRV_MCP_CAPACIDADES` en lugar de leer las marcas. Las tools no cambian: siguen recibiendo capacidades.

## Ejemplo: un MCP comercial (prospección / previsión)

| Capacidad | Alcance | Fuente | Ejemplo |
|---|---|---|---|
| `comercial.ver_prospectos` | PROPIO / EQUIPO / TODOS | perfil "Vendedores" → PROPIO; jefe de `EQUIPO_VENDEDORES` → EQUIPO | el jefe ve los prospectos de su equipo |
| `comercial.registrar_prospecto` | - | perfil "Vendedores" | |
| `comercial.otorgar_descuento` | - | `PERMITE_OTORGAR_DESCUENTOS` (heredada) | |
| `comercial.ver_deuda` | - | `PERMITE_VER_DEUDA` (heredada) | |
| `comercial.autorizar` | - | `PUEDE_AUTORIZAR` (heredada) | aprobar una venta fuera de política |

Muestra por qué el alcance va separado: "equipo" significa `EQUIPO_VENDEDORES` en comercial y `EQUIPOS_DES_INTEGRANTES` en tickets, pero la capacidad y su nivel se modelan igual.

## Risks / Trade-offs

- **[Los permisos quedan en dos lugares: marcas y concesiones]** → Mitigación: la fase 0 usa solo marcas, y un `PRV_MCP_CAPACIDADES` único es la sola fuente que leen los MCP. Hace falta una consulta "por qué tengo esta capacidad" que devuelva la fuente, para diagnosticar.
- **[Los perfiles de seguridad casi no se usan, al menos en `crear`]** → si los clientes tampoco los usan, la alternativa D pierde su ventaja principal. Mitigación: relevarlo en 2 o 3 bases de clientes antes de decidir (A CONFIRMAR).
- **[No hay pantalla para el catálogo ni para las excepciones]** → sin ella, las concesiones se cargan por script. Mitigación: el catálogo se siembra desde el JSON. Las excepciones son pocas, y su pantalla sería un formulario JK3 simple, fuera de alcance.
- **[Costo por request]** → una consulta más por llamada en http. Mitigación: es un SP liviano (pocas filas por usuario), con caché corta por `jti` si la medición lo justifica.
- **[Un MCP se instala en la base de cada cliente]** → cada base necesita su catálogo. Mitigación: siembra idempotente desde el JSON al desplegar.

## Open Questions

- ¿Los clientes administran la seguridad con `PERFILES_SEGURIDAD`, o con las marcas? Define si D vale la pena o si alcanza con B simplificada (sin perfiles propios, solo concesiones por usuario).
- ¿Ser líder de un equipo concede capacidades por regla, o por perfil? (D6)
- ¿El vocabulario de alcance (PROPIO, EQUIPO, TODOS) alcanza para todos los MCP, o alguno necesita otro nivel, como SUCURSAL?
- ¿Ocultar tools en `tools/list` según las capacidades es el comportamiento por defecto, o se activa por MCP?
- Si se adopta, ¿va antes de la etapa 1 de tickets, o tickets arranca con marcas y migra en la fase 0?
