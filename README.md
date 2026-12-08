# mcp-tickets-json

MCP de tickets de JKMate, versión 2. Reemplaza de a poco a `tickets-jkmate-mcp` (v1): en lugar de 23 tools que pasan tal cual la salida de stored procedures, expone **19 tools diseñadas para agentes** (12 de lectura y 7 de escritura), que devuelven JSON tipado (`structuredContent` + `outputSchema`) y un resumen en texto.

| Tool | Para qué |
|---|---|
| `obtener_contexto_ticket` | Todo el contexto de un ticket en **una** llamada: detalle, historial compacto, tareas, agendas, presupuestos y adjuntos. |
| `buscar_tickets` | Listado liviano con filtros combinables (incluidas las colas de trabajo y de quién es la próxima acción), texto libre, paginación y total. |
| `resumir_tickets` | Conteos por estado, prioridad, sistema, cliente, asignado, cola o próxima acción, calculados en la base. |
| `obtener_tarea` | Una tarea por su número, con la descripción y los comentarios. |
| `buscar_tareas` | Tareas de desarrollo por desarrollador, responsable, equipo, ticket, estado o situación (vencidas, estancadas, sin estimar). |
| `resolver_nombre` | Candidatos con código y puntaje para un nombre de persona, desarrollador, cliente, próxima acción, tipo de tarea, columna del tablero o equipo. |
| `listar_agenda` | Eventos de la agenda en un rango de días y disponibilidad de personas. |
| `listar_horas` | Registros de horas con los dudosos marcados y los totales confiables y dudosos. |
| `resumir_horas` | Horas agrupadas por cliente, desarrollador, tipo, artículo, facturable, con o sin ticket y/o mes, con las dudosas aparte y el desglose facturable / no facturable. |
| `metricas_tareas` | Indicadores de tareas: terminadas, en curso, vencidas, horas, desvío de estimación, cumplimiento de compromisos y reaperturas, con el promedio del equipo. |
| `metricas_tickets` | Entrantes, cerrados, abiertos y tiempos promedio de primera respuesta y de resolución, por cliente y/o mes. |
| `listar_presupuestos` | Presupuestos pendientes de aprobación, aprobados sin factura o excedidos en horas. |
| `crear_tarea` | Alta de una tarea, vinculada o no a un ticket. |
| `modificar_tarea` | Cambio parcial de una tarea, incluido moverla en el tablero. |
| `registrar_avance_tarea` | Comentario, cambio de estado y mensaje al cliente en una sola llamada. |
| `actualizar_ticket` | Mensaje al cliente, nota interna, próxima acción, asignación y cierre de un ticket. |
| `crear_ticket` | Alta de un ticket. |
| `vincular_factura` | Vincula una factura a un ticket a facturar y lo deja FACTURADO. |
| `guardar_evento` | Alta, cambio o baja de un evento de agenda de un ticket o de una tarea. |

Las escrituras aceptan `previsualizar: true`: validan y muestran lo que grabarían, sin grabar nada (ver [Tools](#tools)). Los cambios respecto de la versión anterior y de la v1 están en [docs/migracion-etapa-1.md](docs/migracion-etapa-1.md).

La especificación y las decisiones de diseño están en [`openspec/`](openspec/) (specs vigentes en `openspec/specs/`, changes en `openspec/changes/`).

El mismo proyecto publica también el **MCP de prospección** (CRM de vendedores, migrado de la v1): ver [Catálogos](#catálogos). Cada proceso publica uno solo, elegido por `MCP_CATALOGO`. Cada MCP se define en un [archivo de funciones](#archivo-de-funciones) (`funciones/<catalogo>-functions.json`) con sus textos y sus tools, que pueden ser pasamanos a un procedure, métodos de webservice de la base o lógica en código.

## Requisitos

- Node.js 22 o superior.
- Firebird 3 con la base de tickets y los SP `PROC_MCP_*` / `PRV_MCP_*` creados (scripts en [`db/`](db/README.md)).

## Usarlo desde Claude Desktop

El servidor es local y habla MCP por **stdio**: Claude Desktop lo lanza como proceso hijo. No hay URL, puerto ni OAuth. La guía completa, con verificación y solución de problemas, está en [docs/instalacion.md](docs/instalacion.md).

1. Compilá una vez:

   ```bash
   npm install
   npm run build
   ```

2. Abrí `claude_desktop_config.json` (en Windows, `%APPDATA%\Claude\claude_desktop_config.json`; también desde Claude Desktop → Settings → Developer → Edit Config) y agregá:

   ```json
   {
     "mcpServers": {
       "tickets-v2": {
         "command": "node",
         "args": ["D:\Desarrollo\_Repos\mcpTicketsJson\dist\index.js"],
         "env": {
           "MCP_COD_USUARIO": "15169",
           "FIREBIRD_HOST": "127.0.0.1",
           "FIREBIRD_DATABASE": "E:\Bases\CREAR_JK3_20261016.fdb",
           "FIREBIRD_USER": "SYSDBA",
           "FIREBIRD_PASSWORD": "<password>"
         }
       }
     }
   }
   ```

3. Reiniciá Claude Desktop. Las 19 tools aparecen bajo `tickets-v2`. Si no arranca, el motivo queda en el log del servidor (`%APPDATA%\Claude\logs\mcp-server-tickets-v2.log`).

## Configuración

| Variable | Default | Descripción |
|---|---|---|
| `MCP_CATALOGO` | `tickets` | Qué MCP publica el proceso: el nombre de un archivo `funciones/<nombre>-functions.json` (`tickets`, `prospeccion` o uno propio; ver [Archivo de funciones](#archivo-de-funciones)). |
| `MCP_FUNCIONES_ARCHIVO` | — | Ruta del archivo de funciones; tiene prioridad sobre `MCP_CATALOGO`. |
| `MCP_WEBSERVICE_CACHE_SEGUNDOS` | `60` | Segundos que se reusa la definición de un método de `METODOS_WEBSERVICES` (`0` = leerla en cada llamada, como la v1). |
| `MCP_TRANSPORTE` | `stdio` | `stdio` (proceso local, lo lanza el cliente) o `http` (servicio con inicio de sesión OAuth; ver [Publicarlo por HTTP](#publicarlo-por-http)). |
| `MCP_COD_USUARIO` | — | **Obligatoria en stdio con tickets.** `COD_USUARIO` de JKMate de quien usa el servidor. Es la identidad de todas las invocaciones. En http se ignora. |
| `MCP_COD_VENDEDOR` | — | **Obligatoria en stdio con prospección.** `COD_VENDEDOR` de quien usa el servidor. En http se ignora. |
| `MCP_COD_DESARROLLADOR`, `MCP_COD_PROVEEDOR`, `MCP_COD_CLIENTE`, `MCP_COD_EMPRESA`, `MCP_SECUENCIAL_EMPRESA` | — | Resto de la identidad en stdio. Es obligatoria la que el catálogo declara como `claimRequerida`. En http se ignoran. |
| `MCP_BUSQUEDA_CACHE_MAX_FILAS` | `200000` | Tope de filas en memoria de la caché de catálogos con búsqueda aproximada (prospección). |
| `FIREBIRD_DATABASE` | — | **Obligatoria.** Ruta o alias de la base de tickets. |
| `FIREBIRD_HOST`, `FIREBIRD_PORT` | `127.0.0.1`, `3050` | Servidor Firebird. |
| `FIREBIRD_USER`, `FIREBIRD_PASSWORD` | `SYSDBA`, — | Credenciales. |
| `FIREBIRD_POOL_MAX` | `5` | Conexiones máximas del pool. |
| `ZONA_HORARIA_BASE` | `America/Argentina/Buenos_Aires` | Zona de los `TIMESTAMP` de Firebird; las fechas salen en ISO 8601 con ese offset. |
| `LOG_LEVEL` | `info` | Nivel de Pino. Los logs van a stderr (stdout es el canal MCP). |
| `SEQ_URL`, `SEQ_API_KEY` | — | Si hay `SEQ_URL`, los logs también van a Seq. |

Ninguna tool recibe la identidad como parámetro. Los filtros por persona aceptan `"yo"`: en tickets es el usuario de la sesión; en tareas, su `COD_DESARROLLADOR`. En stdio la sesión es `MCP_COD_USUARIO` (el desarrollador se resuelve en la base al arrancar) y no hay autenticación: quien configura el proceso decide con qué usuario consulta. En http la sesión sale del token de cada request.

## Publicarlo por HTTP

Con `MCP_TRANSPORTE=http` el servidor atiende MCP Streamable HTTP en `/mcp` (sin estado: solo `POST`) y exige un token OAuth. El inicio de sesión es el mismo que el del MCP de tickets v1 (`mcp-server/`): mismos endpoints, mismas variables y mismo formato de token. Si los dos comparten `MCP_JWT_SIGNING_KEY`, un token emitido por uno sirve en el otro.

| Endpoint | Para qué |
|---|---|
| `/.well-known/oauth-protected-resource`, `/.well-known/oauth-authorization-server` | Descubrimiento (RFC 9728 / RFC 8414). El 401 de `/mcp` apunta acá. |
| `POST /register` | Registro dinámico de cliente (devuelve siempre el mismo `client_id` público). |
| `GET`/`POST /authorize` | Página de inicio de sesión (Authorization Code + PKCE S256). |
| `POST /token` | Emite el token: `grant_type=authorization_code` o `client_credentials` (`client_id`/`client_secret` = los campos del login). |
| `POST /token/renovar` | Con `Authorization: Bearer <token>`, emite un token nuevo con la misma identidad. |

El login lo resuelve `PROC_GET_AUTH_CREDENCIAL(MCP_AUTH_TIPO, apikey, apisecret)`; el servidor no conoce la lógica de cada tipo. Con `alias/clave` además exige una fila activa en `MCP_OAUTH_CREDENCIALES`, y lo vuelve a comprobar en cada request. Un token revocado (su `jti` en `MCP_OAUTH_TOKENS_REVOCADOS`) deja de servir. Un token sin la identidad que exige el catálogo (`COD_USUARIO` en tickets, `COD_VENDEDOR` en prospección) recibe 403.

| Variable | Default | Descripción |
|---|---|---|
| `MCP_HTTP_PUERTO` | `3000` | Puerto HTTP. |
| `MCP_URL_PUBLICA` | — | URL base pública, si está detrás de un proxy (ej. `https://mcp.ejemplo.com/tickets-v2`). Sin valor se arma con el host del request. |
| `MCP_JWT_SIGNING_KEY` | — | **Obligatoria en http.** Secreto HS256 de los tokens. Nunca en el repo. |
| `MCP_JWT_EXPIRACION_SOBRE_DIAS` | `15` | Vigencia del token. |
| `MCP_AUTH_TIPO` | `alias/clave` | Tipo de inicio de sesión (1.er parámetro de `PROC_GET_AUTH_CREDENCIAL`): `alias/clave`, `desarrollador/clave`, `tlfvendedor`… |
| `MCP_AUTH_TITULO_AUTORIZACION` | `Autorizar acceso al MCP` | Título de la página de inicio de sesión. |
| `MCP_AUTH_APIKEY_REQUERIDO`, `MCP_AUTH_APIKEY_TITULO` | `true`, `Usuario` | Si se muestra el primer campo y con qué etiqueta. |
| `MCP_AUTH_APISECRET_REQUERIDO`, `MCP_AUTH_APISECRET_TITULO` | `true`, `Clave` | Si se muestra el campo de clave y con qué etiqueta. Booleanos: `true`/`false`/`1`/`0`. |
| `MCP_OAUTH_DB_HOST`, `_PORT`, `_PATH`, `_USER`, `_PASSWORD` | `FIREBIRD_*` | Base de OAuth, si es otra distinta de la de tickets. |

Para agregarlo en Claude Code: `claude mcp add --transport http tickets-v2 http://<host>:<puerto>/mcp` (se abre la página de inicio de sesión en el navegador). Los pasos completos están en [docs/instalacion.md](docs/instalacion.md#publicarlo-por-http).

## Catálogos

| `MCP_CATALOGO` | `serverInfo.name` | Identidad requerida | Tools |
|---|---|---|---|
| `tickets` (default) | `mcp-tickets-json` | `COD_USUARIO` | Las 14 de arriba. |
| `prospeccion` | `mcp-prospeccion-json` | `COD_VENDEDOR` | 11: `user_info`, `obtener_instrucciones`, `resumen_prospeccion`, `totales_resultado_prospeccion`, `buscar_prospectos_vendedor`, `agendas_prospectos_vendedor`, `historial_mensajes_prospecto`, `registrar_gestion_prospecto`, `registrar_prospecto`, `modificar_prospecto` y `listar_catalogo`. |

### Prospección

Migrado de `prospeccion-functions.json` del MCP v1, con el contrato de este proyecto: JSON tipado, campos en camelCase, booleanos reales, fechas ISO y `outputSchema` en todas las tools. Los nombres de las tools son los mismos que en la v1. Todas operan sobre el vendedor de la sesión, que nunca es un parámetro. Las instrucciones de uso (`funciones/prospeccion-instructions.md`) se sirven con `obtener_instrucciones`, no en el handshake.

- **Escrituras** (`registrar_*`, `modificar_prospecto`): `readOnlyHint: false`. Corren en una transacción propia: si el procedure las rechaza (`SALIDA = -1`), la tool responde `OPERACION_RECHAZADA` con el motivo y se deshace todo.
- **`listar_catalogo`**: un solo punto para los 8 catálogos de referencia (`grupos`, `canales`, `categorias`, `resultados`, `acciones`, `campanias`, `localidades`, `barrios`). Cada elemento trae `codigo` y `nombre`. `resultados` exige `codPadre` (la categoría) y `categorias` lo acepta opcional. `canales`, `campanias`, `localidades` y `barrios` aceptan `buscar` con búsqueda aproximada (mismo algoritmo y mismos puntajes que la v1, con caché de 60 minutos). Es el [`listar_catalogo` genérico](#listar_catalogo-un-catálogo-nuevo-sin-código): los 8 catálogos son variantes `procedure` declaradas en `funciones/prospeccion-functions.json`.
- **Login típico**: `MCP_AUTH_TIPO=tlfvendedor` con `MCP_AUTH_APISECRET_REQUERIDO=false` (el vendedor entra con su teléfono).

Equivalencias de parámetros v1 → v2:

| v1 | v2 |
|---|---|
| `COD_VENDEDOR_IN`, `FILTRO_COD_VENDEDOR_IN`, `COD_USUARIO_IN`, `FILTRO_USUARIO_IN`, `COD_VENDEDOR`, `COD_USUARIO` | (de la sesión) |
| `FECHA_REFERENCIA_IN`, `INTERVALO_IN` | `fechaReferencia`, `intervalo` |
| `COD_CAMPANIA_IN`, `FECHA_AGENDA_IN`, `FILTRO_FECHA_IN` (0/1/2) | `codCampania`, `fechaAgenda`, `filtroFecha` (omitido / `cita` / `gestion`) |
| `CLIENTE_IN`, `COD_BARRIO_IN`, `COD_ACCION_IN`, `ARCHIVADO_IN`, `MAX_FILAS_IN` | `cliente`, `codBarrio`, `codAccion`, `archivado`, `maxFilas` |
| `FECHA_AGENDA_DESDE`, `FECHA_AGENDA_HASTA` | `fechaDesde`, `fechaHasta` |
| `COD_CLIENTE_ING`, `COD_PROSPECTO_ING`, `COD_CLIENTE_FIREBIRD` | `codCliente`, `codProspecto`, `codCliente` |
| `COD_GRUPO_PROSPECTO`, `COD_COMERCIALIZADORA`, `COD_CATEGORIA_MENSAJE`, `COD_RESULTADO_RECLAMO` | `codGrupoProspecto`, `codComercializadora`, `codCategoriaMensaje`, `codResultado` |
| `FECHA_HORA_AGENDA`, `FECHA_HORA`, `MENSAJE`, `COD_RECLAMO` | `fechaHoraAgenda`, `fechaHora`, `mensaje`, `codReclamo` |
| `APELLIDO_SOLO`, `NOMBRE_SOLO`, `TELEFONO`, `TELEFONO_MOVIL`, `EMAIL` | `apellido`, `nombre`, `telefono`, `telefonoMovil`, `email` |
| `TIPO_DOCUMENTO`, `NRO_DOCUMENTO`, `FECHA_NACIMIENTO`, `DOMICILIO` | `tipoDocumento`, `nroDocumento`, `fechaNacimiento`, `domicilio` |
| `COD_BARRIO`, `COD_LOCALIDAD`, `COD_PROVINCIA`, `FECHA_CIERRE_POSIBLE`, `TIPO_PLAN_DISPONIBLE`, `COD_PLAN_DISPONIBLE`, `FORECAST`, `MONTO_COTIZACION`, `CANT_EMPLEADOS` | `codBarrio`, `codLocalidad`, `codProvincia`, `fechaCierrePosible`, `tipoPlanDisponible`, `codPlanDisponible`, `forecast`, `montoCotizacion`, `cantEmpleados` |
| `listar_catalogo`: `CATALOGO`, `COD_PADRE`, `BUSCAR`; columnas `COD_*`/`NOMBRE`, `SIMILITUD`, `EXIGE_AGENDAMIENTO` | `catalogo`, `codPadre`, `buscar`; `codigo`/`nombre`, `similitud`, `exigeAgendamiento` |

## Archivo de funciones

Cada MCP que publica este proyecto se define en un archivo `funciones/<catalogo>-functions.json`, como los `*-functions.json` del MCP v1: la info del servidor y la lista de tools con sus textos. **Ningún texto que ve el agente está en el código fuente:** el nombre del servidor, las instrucciones, el título y la descripción de cada tool y de cada parámetro se editan en el JSON y se toman sin recompilar.

```json
{
  "$schema": "./functions.schema.json",
  "servidor": { "nombre": "mcp-prospeccion-json", "claimRequerida": "COD_VENDEDOR", "instrucciones": "prospeccion-instructions.md" },
  "tools": [ { "tipo": "procedure", "nombre": "listar_barrios", "procedure": "PROC_GET_BARRIOS", "descripcion": "..." } ]
}
```

- `$schema` apunta a `funciones/functions.schema.json`: VS Code autocompleta y valida mientras editás. Si cambiás `src/funciones/esquema.ts`, regeneralo con `npm run schema:funciones`.
- **Recarga en caliente:** el servidor vigila el archivo y su `.md` de instrucciones. Al guardar, el siguiente `tools/list` ya muestra el cambio. Si la versión nueva es inválida, se loguea el error y se sigue con la anterior.
- **Antes de publicar un cambio,** corré `npm run validar-funciones`: contra la base del `.env`, verifica que existan los procedures, los métodos y sus parámetros, sin ejecutar ninguna tool.

### `servidor`

| Campo | Para qué |
|---|---|
| `nombre` | `serverInfo.name` del handshake. |
| `claimRequerida` | Clave de identidad que necesitan las tools: `COD_USUARIO`, `COD_VENDEDOR`, `COD_DESARROLLADOR`, `COD_PROVEEDOR`, `COD_CLIENTE`, `COD_EMPRESA` o `SECUENCIAL_EMPRESA`. En http, un token sin ella recibe 403; en stdio es obligatoria su variable `MCP_COD_*`. |
| `version` | `serverInfo.version` (opcional). |
| `instrucciones` | `.md` al lado del archivo; lo devuelve la tool `obtener_instrucciones`. |
| `instruccionesEnHandshake` | `true` = enviarlas también como `instructions` del handshake (por defecto no, como en la v1). |
| `completarSesion` | Archivo `src/catalogos/<mcp>/comunes/<nombre>.ts` que completa la sesión stdio desde la base (`completar-sesion-tickets` resuelve el desarrollador). |

### Tipos de tool

| `tipo` | Qué declara | Cómo se ejecuta |
|---|---|---|
| `procedure` | `procedure` y `parametros` | Pasamano: lee de la base el orden y los tipos de los parámetros (`RDB$PROCEDURE_PARAMETERS`) y arma `SELECT * FROM P(?, ...)`, o `EXECUTE PROCEDURE` si es ejecutable. Sin parámetros, sin `()`. |
| `webservice` | `metodo` y `parametros` | Usa la definición guardada en `METODOS_WEBSERVICES` (`PROC_GET_METODO_WEBSERV_X_NOMB` y `PROC_GET_PARAMS_METODOS_WEBSERV`, como JKMate3 y la v1) para componer la llamada: verifica los parámetros contra el método, convierte cada valor según su tipo y ejecuta el SSQL directo en Firebird (no hay HTTP). La definición se reusa `MCP_WEBSERVICE_CACHE_SEGUNDOS`. |
| `compleja` | `handler` y la descripción de sus `parametros` | Lógica escrita en código en `src/catalogos/<mcp>/<handler>.ts` (o en `compartidas/`), que se carga sola por el nombre; el archivo aporta los textos. Ver [Dónde va cada cosa](#dónde-va-cada-cosa). |
| `agrupadora` | `descripcion` y la descripción de `catalogo`, `codPadre` y `buscar` | Una sola tool (como `listar_catalogo`) para varios listados simples, declarados como variantes `procedure` o `webservice` con `"grupo"`. El motor es genérico y no lleva código propio. |

Las tools `procedure` y `webservice` responden `{ resultado: [filas] }` con las columnas en camelCase (`COD_BARRIO` → `codBarrio`), fechas ISO y textos sin relleno.

### Parámetros y opciones de `procedure` y `webservice`

| Opción | En el `inputSchema` | Qué hace |
|---|---|---|
| `parametros[].nombre` / `tipo` | — | Nombre real en el procedure o el método; tipo `entero`, `decimal`, `texto`, `booleano`, `fecha`, `fechaHora` o `json` (también `Entero`, `Texto`... de la v1). |
| `alias` | visible con el alias | El agente lo ve y lo manda con otro nombre; a la base va con el real. |
| `descripcion`, `requerido`, `default` | visible | Como en la v1. |
| `valorFijo` | oculto | Siempre ese valor. |
| `campoUsuario` | oculto | Siempre el `COD_USUARIO` de la sesión. |
| `campoVendedor`, `campoDesarrollador`, `campoProveedor`, `campoCliente`, `campoEmpresa`, `campoSecuencialEmpresa` | oculto si el parámetro es `requerido` (forzado); visible si no (autocompletado) | Valor de la sesión; en modo autocompletado, el del agente si lo mandó. Sin el dato en la sesión: `NO_AUTORIZADO`. |
| `sanitizar: false` | — | No quitarle HTML/JavaScript a ese parámetro. |
| `salida` | — | Columnas a devolver, en orden: `"NOMBRE"` o `{ "columna": "COD_BARRIO", "nombre": "id", "tipo": "entero" }`. |
| `maxFilas` | — | Tope de filas; agrega `hayMas`. |
| `busqueda` | agrega `buscar` | Búsqueda aproximada con caché, igual que la v1 (`campos`, `columnas`, `maxResultados`, `umbral`, `maxSinBusqueda`, `cacheMinutos`, `cacheAlcance`). |
| `escritura`, `destructiva` | — | Transacción de escritura y annotations. Sin `escritura`, solo lectura. |
| `rechazo` | — | `{ "columna": "SALIDA", "valoresExito": [0], "columnaMensaje": "MENSAJE" }`: otro valor responde `OPERACION_RECHAZADA` y deshace todo. Una `EXCEPTION` del procedure también. |
| `conexionExclusiva` | — | Conexión propia fuera del pool (procedures que escriben claves propias en `USER_SESSION`). |

**Contexto de sesión:** antes de ejecutar, todas las claves de identidad de la sesión se escriben con `RDB$SET_CONTEXT('USER_SESSION', ...)` en la conexión de la tool (NULL las vacías), como en la v1. Se reescriben en cada invocación, así una conexión reutilizada del pool nunca conserva la identidad de otro usuario.

**Sanitización:** a toda tool, de cualquier tipo, se le quita el HTML y el JavaScript ejecutable de los textos que recibe, también dentro de objetos y de textos con un JSON. Un texto sin marcado (`Pérez & Hijos`, `monto < 500`) llega igual. Los métodos webservice de categoría 100 y 200 quedan exentos, como en JKMate3.

### `listar_catalogo`: un catálogo nuevo sin código

`listar_catalogo` es una tool `"tipo": "agrupadora"`: su motor es genérico y está escrito una sola vez. Cada listado simple de opciones se declara como una variante `procedure` o `webservice` con `"grupo": "listar_catalogo"`: no se publica suelta, y la tool única la elige con `catalogo`, le pasa `codPadre` y `buscar`, y devuelve siempre `{ catalogo, elementos, avisos, busqueda? }`. La descripción se genera con una línea por variante.

```json
{ "tipo": "agrupadora", "nombre": "listar_catalogo", "descripcion": "Catálogos de referencia. ...",
  "parametros": [ { "nombre": "catalogo", "descripcion": "Catálogo a listar." } ] },
{ "tipo": "procedure", "nombre": "resultados", "grupo": "listar_catalogo", "procedure": "PROC_GET_RESULTADOS_RECL_X_CAT",
  "descripcion": "Resultados de una acción.", "uso": "codigo → registrar_*.codResultado",
  "parametros": [ { "nombre": "COD_CATEGORIA_MENSAJE", "tipo": "entero", "requerido": true } ],
  "padre": { "parametro": "COD_CATEGORIA_MENSAJE", "catalogo": "categorias" },
  "salida": [ { "columna": "COD_RESULTADO_RECLAMO", "nombre": "codigo", "tipo": "entero" },
              { "columna": "DESCRIPCION", "nombre": "nombre", "tipo": "texto" },
              { "columna": "EXIGE_AGENDAMIENTO", "nombre": "exigeAgendamiento", "tipo": "booleano" } ] }
```

- Toda variante define en `salida` los campos `codigo` y `nombre`; el resto es libre.
- `padre`: qué parámetro recibe `codPadre` y de qué catálogo sale (`requerido: false` = opcional).
- `orden`: `[{ "campo": "fechaFin", "desc": true }]`.
- Una variante no puede tener parámetros obligatorios que no sean el padre (usar `valorFijo` o un campo de sesión) ni `escritura`.

### Montar un MCP nuevo

1. Creá `funciones/<nombre>-functions.json` con `servidor` y las tools (`procedure`, `webservice`, una `agrupadora` como `listar_catalogo`, y complejas comunes como `user-info`).
2. `MCP_CATALOGO=<nombre> npm run validar-funciones`.
3. Lanzalo con `MCP_CATALOGO=<nombre>` (o `MCP_FUNCIONES_ARCHIVO` con la ruta del archivo).

### Dónde va cada cosa

| Qué | Dónde |
|---|---|
| Tools `procedure`, `webservice` y `agrupadora` | Solo en el archivo de funciones: no llevan código. |
| Una tool compleja de un MCP | `src/catalogos/<mcp>/<handler>.ts`, donde `<mcp>` es el nombre de su archivo de funciones sin `-functions.json` (`tickets`, `prospeccion`). Un archivo por tool, con su test al lado (`<handler>.test.ts`). El nombre del archivo es el `handler` del JSON: kebab-case, igual que la tool (`buscar_tickets` → `tickets/buscar-tickets.ts`). |
| Una tool compleja que sirve a cualquier MCP (`user-info`, `obtener-instrucciones`) | `src/catalogos/compartidas/<handler>.ts`. |
| Lo que comparten las tools complejas de un MCP (procedures, esquemas, campos, mapeos, `completarSesion`) | `src/catalogos/<mcp>/comunes/` (`tickets/comunes/sp-tickets.ts`). Lo que compartan varios MCP, en `compartidas/comunes/`. |
| El motor (carga del archivo, procedure, webservice, agrupadora, sanitización) | `src/funciones/` y `src/nucleo/`. |

**Para agregar una tool compleja:**

1. Creá `src/catalogos/<mcp>/<handler>.ts` con la lógica (o en `compartidas/` si no es de un MCP): validador zod de la entrada (sin descripciones), `outputSchema`, annotations y `ejecutar`. El archivo exporta `export const handler: HandlerCompleja = { crear: ({ deps }) => ... }`.
2. Si necesita llamadas a procedures o campos que comparte con otras tools del MCP, van en `src/catalogos/<mcp>/comunes/`.
3. Declarala en el archivo de funciones con `"tipo": "compleja"`, `"handler": "<handler>"` y sus textos.
4. Su test al lado, con la base simulada de `test/apoyo.ts` (`toolDe('<catalogo>', '<tool>', deps)`).

No hay registro que mantener: el servidor importa el archivo por el nombre del `handler`, buscándolo primero en la carpeta del MCP y después en `compartidas/` (si está en las dos, falla por ambiguo). `npm test` falla si un JSON nombra un handler que no existe, si un archivo no exporta `handler`, si una tool de `<mcp>/` no la usa ese MCP (o una de `compartidas/` ninguno), o si hay una carpeta sin su archivo de funciones. Cambiar el código de una tool requiere `npm run build` y reiniciar; sus textos se siguen editando en caliente.

### Equivalencias con `functions.json` de la v1

| v1 | acá |
|---|---|
| entrada con `metodo` | `"tipo": "webservice"` + `metodo` |
| — | `"tipo": "procedure"` + `procedure` (sin registrar un método) |
| `nombre`, `titulo`, `descripcion` | iguales |
| `parametros[]`: `nombre`, `alias`, `tipo`, `descripcion`, `requerido`, `default`, `valorFijo` | iguales (más el tipo `json` y `sanitizar`) |
| `CAMPO_USUARIO` | `campoUsuario` |
| `campoDesarrollador`, `campoVendedor`, `campoProveedor`, `campoCliente`, `campoEmpresa`, `campoSecuencialEmpresa` | iguales |
| `salida: ["COD_BARRIO"]` | igual, o con objetos para renombrar y tipar |
| `busqueda` | igual; el parámetro virtual es `buscar` (minúscula) |
| `"tipo": "grupo"` + variantes con `grupo`, `uso`, `padre` | `"tipo": "agrupadora"` + variantes con `grupo`, `uso`, `padre`; la entrada es `catalogo`, `codPadre`, `buscar` |
| `{ "resultado": [...] }` con columnas tal cual | `{ "resultado": [...] }` con columnas en camelCase |
| `reporte` (PDF) | todavía no |

## Desde la terminal

Para correrlo a mano, copiá `.env.example` a `.env` y completalo:

```bash
npm run dev     # corre src/ con tsx (lee .env)
npm start       # corre dist/ (lee .env)
```

Queda esperando mensajes MCP por stdin. Para explorarlo con una interfaz: `npx @modelcontextprotocol/inspector node dist/index.js` (las variables se cargan en la pantalla del inspector).

## Tests

```bash
npm test                  # unitarios y de contrato; no necesitan base
npm run test:integracion  # contra Firebird (incluye una sesión stdio real); usa FIREBIRD_* del .env y se saltea si no están
npm run lint
npm run typecheck
```

Los tests de integración de tickets se saltean solos si la base no tiene los `PROC_MCP_*`. El de las escrituras (`test/integracion/escrituras-ensayo.test.ts`) corre solo con `MCP_PROBAR_ENSAYO=1`: invoca cada escritura con `previsualizar: true` y comprueba que no quedan filas nuevas. El de inicio de sesión (`test/integracion/oauth.test.ts`) corre solo si además están `OAUTH_PRUEBA_APIKEY`, `OAUTH_PRUEBA_APISECRET` (vacía para un login sin clave) y, opcional, `OAUTH_PRUEBA_TIPO`. Usá una base de pruebas: nunca la de producción.

## Medición v1 contra v2

`medicion/tickets.json` define el conjunto fijo (debe incluir el #74836): tickets para comparar el contexto completo y casos de listado con los argumentos de cada versión. Con `MEDICION_URL_V1` y `MEDICION_TOKEN_V1` (la v1 es remota) y las variables de la v2 en el `.env`:

```bash
npm run medir
```

La v2 se lanza sola por stdio desde `dist/`.

Por cada ticket, la estrategia v1 es la que seguiría un agente: `detalle_ticket`, `historial_ticket`, `agendas_ticket`, `presupuestos_ticket` y `listar_tareas_responsable` desde la creación del ticket. La v2 es una sola llamada a `obtener_contexto_ticket`. Se miden las llamadas y los caracteres de `content[].text` en las dos versiones, más los de `structuredContent` en la v2. El reporte queda en `medicion/resultados/AAAA-MM-DD-HHmm.{json,md}`, solo con números: sin textos de tickets ni tokens.

## Medición con agente

Mide el **tiempo y el costo** de un agente real (Claude Opus 5.5, effort `medium`, caché de prompts activo) resolviendo 5 pedidos habituales con la v1 y con la v2. Lo único que cambia entre las dos es la lista de tools. Los casos están en `medicion/agente/casos.json`: 3 de lectura (estado del #74836, mis tickets agendados y mis tareas pendientes) y 2 de escritura (crear una tarea, y subir la prioridad de un ticket con un mensaje). El archivo tiene además los 9 casos de la etapa 2 (`adm-*`, `ger-*`, `cli-*`) y los 20 de la etapa 3 (`fac-*`, `ger-*`, `lid-*`, `dev-*`), cada uno con la tool que lo resuelve y el actor con cuya identidad hay que correrlo. No tienen verificador automático (la corrida queda "revisar a mano"), no corren por defecto y se piden con `--casos`.

**Ninguna escritura llega a la base.** El arnés intercepta las tools de escritura (`medicion/agente/tools.json`), valida los argumentos que armó el agente y responde con una plantilla tomada de una respuesta real (`medicion/agente/plantillas/`). Las tools de escritura de la v2 (`crear_tarea` y `actualizar_ticket`, con objetos compuestos) existen solo en el arnés (`medicion/agente/escritura-v2.json`).

### Requisitos

- La v1 (`mcp-tickets`) corriendo local con `MCP_FUNCTIONS_FILE=tickets-functions.json` y sin `MCP_INSTRUCTIONS_FILE`, sobre la misma base que la v2. En el `.env`: `MEDICION_URL_V1` y `MEDICION_TOKEN_V1`. El token dura 15 días y se renueva con `client_credentials`.
- Las variables de la v2 en el `.env` (`MCP_COD_USUARIO` y `FIREBIRD_*`). La base se usa en modo lectura para la verdad de referencia de cada caso.
- Credenciales de la API de Anthropic: `ANTHROPIC_API_KEY` en el `.env`, o un perfil de `ant auth login`.

Antes de la primera llamada al modelo, el arnés comprueba la conexión a la v1 y a la API, y falla con un mensaje claro si algo falta.

### Comandos

```bash
# Corrida de prueba: 1 repetición (10 corridas), corta a los US$ 5
npm run medir:agente -- --repeticiones 1 --tope-usd 5

# Corrida completa: 5 repeticiones por caso y versión (50 corridas)
npm run medir:agente -- --tope-usd 30

# Subconjunto de casos o versiones
npm run medir:agente -- --casos estado-ticket,crear-tarea --versiones v2

# Regenerar el reporte sin volver a llamar al modelo (por ejemplo, después de cambiar precios.json)
npm run medir:agente -- --solo-reporte                     # el último registro
npm run medir:agente -- --solo-reporte medicion/agente/corridas/2026-10-20-1200.jsonl
```

**Costo estimado:** entre US$ 5 y 25 para la corrida completa de 50 corridas. Primero hay que hacer la corrida de prueba para conocer el costo real por corrida. `--tope-usd` corta la ejecución antes del siguiente request cuando el costo acumulado llega al tope. Los precios (USD por millón de tokens) están en `medicion/agente/precios.json`.

### Cómo leer el reporte

El reporte queda en `medicion/agente/resultados/AAAA-MM-DD-HHmm.{json,md}`. Tiene una tabla por caso y otra con el total. Cada fila compara la v1 con la v2:

- **Costo por tarea bien resuelta**: el costo total de las repeticiones dividido por las que resolvieron bien el caso. Es la cifra para decidir. Si ninguna repetición tuvo éxito, dice "sin éxitos".
- **Éxito**: cuántas corridas resolvieron bien el caso. Las lecturas se comparan con datos tomados de la base al empezar. En las escrituras se revisan los argumentos que armó el agente.
- Costo, tiempo total, tiempo del modelo, tiempo de las tools, turnos y tokens por tipo (entrada, salida, lectura y escritura de caché): **mediana (mínimo–máximo)**.
- **Diferencia v1 → v2** = (v2 − v1) / v1 sobre la mediana. Un valor negativo significa que la v2 cuesta o tarda menos. La diferencia de éxito está en puntos porcentuales.
- Errores de tool, con los de parámetros entre paréntesis, y cómo terminó cada corrida (`end_turn`, `max_turnos`, `refusal`, …).

El encabezado informa el modelo, el effort y el tamaño de las tools de cada versión (cantidad, caracteres y tokens). Las cifras absolutas son menores que en Claude Desktop, porque el prompt de sistema es corto y neutro. La comparación sigue siendo válida porque el prompt es el mismo para las dos versiones. El reporte no tiene textos de tickets ni respuestas del agente. Los registros completos, que sí los tienen, quedan en `medicion/agente/corridas/` y están fuera de git.

### Estimación sin API

Sirve mientras no haya credenciales de la API de Anthropic. Da un aproximado de tokens y costo **sin llamar al modelo**: simula una conversación fija por caso y versión (`medicion/agente/guiones.json`) con las definiciones de tools y las respuestas reales de los dos servidores. Las escrituras se interceptan igual que en la medición con agente. Necesita la v1 y la v2 (mismos requisitos de arriba, salvo la API key).

```bash
npm run estimar:agente                          # los 5 casos con v1 y v2
npm run estimar:agente -- --razon 3.2           # otra razón de caracteres por token
npm run estimar:agente -- --casos estado-ticket --versiones v2
```

El reporte queda en `medicion/agente/estimaciones/AAAA-MM-DD-HHmm.{json,md}`, con dos escenarios: **sesión caliente** (tools y sistema ya en caché, el principal) y **sin caché** (cota superior). Los supuestos (razón de caracteres por token, thinking por turno, respuesta final y prompt de tool use) están en `medicion/agente/estimacion.json` y se declaran en el reporte, que incluye además un rango con razones de 3 y 4. No mide el thinking real, los reintentos ni la tasa de éxito.

## Tools

Las fechas salen en ISO 8601 con offset (`fecha` sola: `AAAA-MM-DD`); los booleanos son `true`/`false`; las personas son `{ id, nombre }`. Los listados paginan con `limite` (20 por defecto, máximo 100) y `desplazamiento`, y devuelven `total`, `limite`, `desplazamiento` y `hayMas`.

**Alcance por perfil.** La identidad sale siempre de la sesión. Un usuario interno ve todo; un desarrollador de cliente, los tickets de los clientes que atiende y las tareas suyas y de sus compañeros de equipo; un usuario de cliente, los tickets de su empresa, sin notas internas, sin tareas ni horas, y solo las agendas visibles para el cliente. Lo que está fuera del alcance responde `SIN_ACCESO` sin mostrar datos.

**Nombres.** Los parámetros que nombran a alguien o algo (desarrollador, persona, cliente, próxima acción, tipo de tarea, columna del tablero, asistentes) aceptan el código, el nombre o `"yo"` donde corresponde. Un nombre con varias coincidencias responde `AMBIGUO` con los candidatos en `detalle.candidatos`; sin ninguna, `NO_ENCONTRADO`. `resolver_nombre` sirve para desambiguar antes.

**Errores.** Tienen siempre la forma `{ "error": { "codigo", "mensaje", "detalle"? } }` con `isError: true`. El código sale del código estable que devuelve la base, nunca del texto:

| `codigo` | Cuándo |
|---|---|
| `PARAMETRO_INVALIDO` | Un parámetro no cumple el esquema o la base lo rechaza (por ejemplo, un texto de más de 3000 caracteres). |
| `NO_ENCONTRADO` | No existe lo pedido; `detalle.entidad` dice qué (`ticket`, `tarea`, `persona`, …). |
| `SIN_ACCESO` | Existe pero está fuera del alcance de la sesión, o el perfil no tiene la capacidad (por ejemplo, un usuario de cliente con `notaInterna`). |
| `SOLO_LECTURA` | El perfil puede ver el dato pero no modificarlo. |
| `AMBIGUO` | Un nombre coincide con varios; los candidatos van en `detalle.candidatos`. |
| `NO_AUTORIZADO` | No hay una sesión válida. |
| `BASE_NO_DISPONIBLE` | La base no responde (sin detalles de conexión). |
| `ERROR_INTERNO` | Cualquier otro error; el detalle queda en el log del servidor. |

### Lectura

Todas son de solo lectura (`readOnlyHint: true`).

#### `obtener_contexto_ticket`

```json
{ "ticketId": 74836 }
```

Opcional: `limiteHistorial` (50 por defecto, máximo 200; si hay más, trae los movimientos más recientes y `totalHistorial` informa el total). La visibilidad del historial sale del perfil de la sesión, no de un parámetro.

```text
Ticket #74836 "error al cargar asiento" — AGENDADO, prioridad CRITICA, asignado a Andres Pelaez. 5 movimientos, 0 tareas, 1 agenda, 0 presupuestos, 2 adjuntos.
```

#### `buscar_tickets`

```json
{ "asignadoA": "yo", "estados": ["AGENDADO", "EN TRÁMITE"], "texto": "asiento", "limite": 10 }
```

Filtros: `estados`, `soloAbiertos` (`true` por defecto), `prioridades`, `sistema`, `asignadoA` y `agendadoA` (código de usuario, nombre o `"yo"`), `cliente` (nombre) o `clienteId`, `diasSinMovimiento`, `creadoDesde`/`creadoHasta`, `texto` (en título y pedido normalizado, sin distinguir mayúsculas ni acentos) y `buscarEnMensajes`. Orden: `actualizacion` (por defecto), `creacion` o `agenda`. Cada ticket trae `estado` y `resultado` (la próxima acción, el mismo campo que en el contexto), `cola` y `proximaAccionDe`.

**Colas de trabajo.** `colas` filtra por una o más de las 7 colas del dashboard de JK3: `paraRevisar`, `paraAgendar`, `paraEnviarPresupuesto`, `presupuestoSinRespuesta` (presupuesto pendiente con más días sin movimiento que `MCP_PRESUP_SIN_RESPUESTA_DIAS`), `esperandoConfirmacion`, `paraFacturar` y `cancelados`. Con `colas` se ignora `soloAbiertos`. `proximaAccionDe` (`equipo` o `cliente`) filtra por quién tiene la próxima acción de un ticket abierto. Las dos se calculan en la base con las macros de `CONFIGURACION_GENERAL` (ver [`db/README.md`](db/README.md)).

#### `resumir_tickets`

```json
{ "asignadoA": "yo", "agruparPor": ["estado", "prioridad"] }
```

Acepta los mismos filtros que `buscar_tickets` y `agruparPor` (`estado`, `prioridad`, `sistema`, `cliente`, `asignado`, `cola`, `proximaAccionDe`; por defecto los tres primeros). En `cliente` y `asignado` trae los 20 con más tickets y una fila con `clave: null` que acumula el resto (y los sin asignar). `porCola` trae siempre las 7 colas (con `cantidad: 0` las vacías) más una fila `clave: null` con los que no están en ninguna, cada una con `antiguedadPromedioDias` y, salvo la última, los 3 tickets más antiguos (`masAntiguos`). `porProximaAccionDe` trae `equipo` y `cliente` con su antigüedad promedio, y `null` (cerrados) si hay alguno.

```text
12 tickets abiertos. Por estado: AGENDADO 7, EN TRÁMITE 5. Por prioridad: BAJA 6, CRITICA 4, MEDIA 2.
```

#### `obtener_tarea`

```json
{ "tareaId": 6459 }
```

La tarea con su `descripcion` y `comentarios` (del más viejo al más nuevo), aunque no sea tuya, si está en tu alcance. Opcional: `limiteComentarios` (50 por defecto, máximo 200; `totalComentarios` informa el total).

#### `buscar_tareas`

```json
{ "ticketId": 74703, "soloPendientes": false }
```

Filtros: `desarrollador` y `responsable` (código, nombre o `"yo"`), `equipo`, `ticketId`, `estados`, `soloPendientes` (`true` por defecto: excluye `FINALIZADA` y `ARCHIVADO`), `enCurso`, `vencidas`, `estancadas` (días), `sinEstimar`, `prioridad`, `creadaDesde`/`creadaHasta`, `incluirDescansos` e `incluirDescripcion`. Sin desarrollador, responsable, equipo ni ticket, trae las tareas propias. No depende de a quién administrás en JK3.

#### `resolver_nombre`

```json
{ "tipo": "desarrollador", "texto": "gustavo" }
```

`tipo`: `persona`, `desarrollador`, `cliente`, `proximaAccion`, `tipoTarea`, `columnaTablero` o `equipo` (equipos de desarrolladores activos; un desarrollador de cliente solo ve los que integra o lidera). Devuelve `candidatos` (`id`, `nombre`, `puntaje`: 1 nombre igual, 0,8 empieza con el texto, 0,5 lo contiene) y `total`. Opcional: `limite` (10 por defecto, máximo 50).

#### `listar_agenda`

```json
{ "desde": "2026-12-10", "disponibilidad": { "desde": "2026-12-10T09:00:00-03:00", "hasta": "2026-12-10T11:00:00-03:00", "personas": ["yo", "Gustavo Oviedo"] } }
```

Filtros: `desde`, `hasta` (por defecto igual a `desde`), `persona` (por defecto `"yo"`), `cliente`, `ticketId` y `tareaId`. Con `disponibilidad` informa por persona si está libre y qué eventos la ocupan. Un usuario de cliente ve los eventos visibles de su empresa y no puede consultar disponibilidad.

#### `listar_horas`

```json
{ "soloDudosas": true }
```

Filtros: `desde`, `hasta`, `desarrollador` (por defecto `"yo"`), `cliente`, `tareaId`, `soloDudosas` y `soloAbiertos`. Cada registro trae `esDudoso` y `motivoDuda`: `SIN_DETENER` (reloj abierto desde antes de hoy) o `DURACION_EXCESIVA` (más largo que `MCP_HORAS_DUDOSAS_MAX_HORAS`). `horasConfiables` y `horasDudosas` se calculan sobre todo el filtro, no solo la página.

#### `resumir_horas`

```json
{ "desde": "2026-11-01", "hasta": "2026-11-30", "agruparPor": ["cliente"], "limite": 5 }
```

Filtros: `desde`, `hasta` (sin los dos, el mes en curso, informado en `periodo`), `cliente`, `desarrollador`, `equipo` y `ticketId`. `agruparPor`: `cliente`, `desarrollador`, `tipo`, `articulo`, `facturable` (también por motivo), `conTicket` y `mes`. Cuenta los mismos registros que `listar_horas`: las horas dudosas se informan aparte y nunca se suman a las confiables. Las confiables se desglosan en facturables (tarea con cliente y tipo con artículo) y no facturables por motivo (`sinArticulo`, `sinCliente`, `sinTarea`). Las tareas de descanso no cuentan. Con `limite`, el resto de los grupos se suma en `fueraDelLimite`. Un usuario de cliente recibe `SIN_ACCESO`.

#### `metricas_tareas`

```json
{ "desarrollador": "Gustavo", "agruparPor": ["mes"], "desde": "2026-09-01" }
```

Filtros: `desde`, `hasta` (por defecto el mes en curso), `desarrollador` o `equipo` (excluyentes), `agruparPor` (`desarrollador`, `tipo`, `mes`) e `incluirReabiertas`. Da las terminadas en el período, en curso y vencidas (al momento de la consulta), horas confiables y dudosas, desvío entre horas estimadas y reales, cumplimiento de la fecha de compromiso y reaperturas (una tarea es reabierta si pasó por el estado REABIERTO en el período), cada uno con sobre cuántas tareas se calculó. Con `desarrollador`, cada indicador viene junto al promedio por integrante de sus equipos (`comparacion`). **Alcance:** un desarrollador ve solo sus métricas; un líder, las de los integrantes de sus equipos (de un equipo de cliente, solo las tareas de ese cliente); un administrador, las de todos. Fuera de eso responde `SIN_ACCESO`. Para las métricas de líder los equipos tienen que estar cargados en JK3 con su líder.

#### `metricas_tickets`

```json
{ "agruparPor": ["mes"] }
```

Filtros: `desde`, `hasta`, `cliente` y `agruparPor` (`cliente`, `mes`). Sin período usa el mes en curso, o los tres últimos meses si se agrupa por mes (`periodoPorDefecto: true`). Da entrantes, cerrados (primer cierre; los cancelados aparte), abiertos al cierre del período y los tiempos promedio de primera respuesta (primer mensaje visible de un operador) y de resolución (hasta el primer cierre, sin cancelados), en horas corridas. Cuenta solo los tickets del alcance de la sesión; un usuario de cliente recibe `SIN_ACCESO`.

#### `listar_presupuestos`

```json
{ "situacion": "pendientes", "antiguedadMinimaDias": 10 }
```

`situacion` (obligatoria): `pendientes` (sin aprobar ni rechazar; la antigüedad se cuenta desde la fecha del presupuesto), `aprobadosSinFactura` (aprobados y con el ticket sin factura vinculada; desde la aprobación) o `excedidos` (aprobados con más horas confiables que las presupuestadas, ordenados por porcentaje de exceso). Filtros: `cliente` (código o nombre), `ticketId` y `antiguedadMinimaDias`. Cada presupuesto trae el ticket, el cliente, el contacto del ticket, el comprobante, la fecha, el importe y la antigüedad. Con `incluirHoras` (siempre en `excedidos`) suma `horas` (presupuestadas, confiables y dudosas, con el criterio de `listar_horas`) y `exceso`. Es solo lectura: los recordatorios se mandan con `actualizar_ticket` (`mensajeAlCliente`). Un usuario de cliente recibe `SIN_ACCESO`.

### Escritura

Cada escritura corre en **una** transacción: si algo falla, no se graba nada. Los nombres se resuelven antes de abrirla, así que un `AMBIGUO` o un `NO_ENCONTRADO` no toca la base. Ninguna es idempotente. Annotations: `crear_tarea`, `crear_ticket` y `vincular_factura` tienen `destructiveHint: false`; las otras cuatro, `destructiveHint: true`.

**`previsualizar`.** Toda escritura acepta `previsualizar: true`: ejecuta la escritura real y la deshace, así que responde con los mismos errores y el mismo resultado efectivo que la escritura real, sin dejar nada grabado. La respuesta trae `previsualizacion: true`, las personas y los catálogos ya resueltos y los textos exactos. En `crear_tarea` y `crear_ticket` el `id` es `null`. Las descripciones de las tools le piden al agente previsualizar antes de todo lo que ve el cliente y grabar solo con la confirmación del usuario. Un ensayo consume números de los generadores (quedan huecos en la numeración).

#### `crear_tarea`

```json
{ "nombre": "Revisar error", "descripcion": "…", "desarrollador": "Gustavo Oviedo", "ticketId": 74836 }
```

Opcionales: `desarrollador` (por defecto `"yo"`), `ticketId`, `tipo`, `horasEstimadas`, `fechaCompromiso` y `prioridad`. La tarea queda en `POR INICIAR` y el creador es siempre la sesión. Responde `{ previsualizacion, tarea }`.

#### `modificar_tarea`

```json
{ "tareaId": 6459, "columnaTablero": "en revisión" }
```

Cambia solo lo que se indica (al menos uno de `nombre`, `descripcion`, `desarrollador`, `tipo`, `horasEstimadas`, `fechaCompromiso`, `prioridad`, `estado` o `columnaTablero`). Mover en el tablero es cambiar el estado: `columnaTablero` acepta "por iniciar", "en curso", "reabierta", "en revisión", "terminada" y "archivada"; `posicion` ubica la tarjeta (0 = arriba). No vacía campos. Responde `{ previsualizacion, tarea, cambios }` con el estado efectivo.

#### `registrar_avance_tarea`

```json
{ "tareaId": 6979, "comentario": "Cierre: …", "estado": "FINALIZADA", "mensajeAlCliente": "Ya está resuelto", "previsualizar": true }
```

Comentario interno, estado opcional y mensaje al cliente opcional (en el ticket de la tarea; exige que la tarea tenga ticket y la capacidad de mensajes al cliente). Un comentario repetido no se duplica: responde `yaExistia: true`. Responde `{ previsualizacion, comentario: { id, yaExistia }, estado, mensajeAlCliente }`.

#### `actualizar_ticket`

```json
{ "ticketId": 75496, "proximaAccion": "para presupuestar", "asignarA": "Gustavo", "notaInterna": "Lo cotiza Gustavo" }
```

Al menos uno de `mensajeAlCliente`, `notaInterna` (hasta 3000 caracteres cada uno), `proximaAccion` (resultado por nombre o código), `asignarA` (operador por nombre, código o `"yo"`) y `cerrar` (`{ motivo, cancelado? }`), todo en una transacción. Próxima acción, asignación y cierre exigen la capacidad `gestionarTicket` (`SIN_ACCESO` si no está) y se graban con los SP de JK3:

- `proximaAccion` solo acepta resultados activos que no cierran el ticket: para cerrar se usa `cerrar`, y PARA FACTURAR y FACTURADO se rechazan (`PARAMETRO_INVALIDO`).
- `asignarA` solo acepta operadores activos (`PARAMETRO_INVALIDO` para un usuario de cliente).
- `cerrar` sin `cancelado` deja el ticket PARA FACTURAR si tiene un presupuesto aprobado sin factura, y si no, finalizado. Con `cancelado: true` queda CANCELADO. En los dos casos las agendas del ticket quedan realizadas y el motivo queda como mensaje visible para el cliente. No se combina con `proximaAccion`, y un ticket ya cerrado o PARA FACTURAR responde `PARAMETRO_INVALIDO`.

Un usuario de cliente solo puede dejar un mensaje en los tickets de su empresa. Responde `{ previsualizacion, ticket: { id, estado, resultado, asignadoA, cola, proximaAccionDe }, mensajeAlClienteId, notaInternaId, mensajeAlCliente, notaInterna, proximaAccion, asignarA, cierre }`.

#### `crear_ticket`

```json
{ "titulo": "Error al facturar la propuesta 7718", "pedido": "…" }
```

`titulo` (hasta 100), `pedido` (hasta 3000), `cliente` (código o nombre; obligatorio salvo para un usuario de cliente, que crea para su empresa) y `sistema`. El ticket queda `NUEVO`, sin asignar y con próxima acción `PARA REVISAR`. Responde `{ previsualizacion, ticket: { id, titulo, estado, resultado, cliente } }`.

#### `vincular_factura`

```json
{ "ticketId": 75420, "factura": "0002-00010208", "previsualizar": true }
```

`factura`: el comprobante completo (`A-0002-00010208`) o sin la letra. Solo considera facturas no anuladas: una orden de trabajo de horas o un presupuesto responden `NO_ENCONTRADO` con el motivo, y un número que coincide con varias facturas responde `AMBIGUO` con los candidatos (comprobante, cliente, fecha e importe) en `detalle.candidatos`. Exige la capacidad `facturar` ("Permite facturar" en el usuario de JK3): sin ella, `SIN_ACCESO`, o `SOLO_LECTURA` si el usuario no puede escribir nada. Un ticket ya finalizado o una factura ya vinculada a ese ticket responden `PARAMETRO_INVALIDO`. Graba con `PROC_ASOCIAR_FACTURA_TICKET` de JK3. Una factura de otro cliente se vincula igual y la respuesta trae `aviso: { codigo: "FACTURA_DE_OTRO_CLIENTE", clienteFactura, clienteTicket }`, también al previsualizar. Responde `{ previsualizacion, ticket: { id, estado, resultado, resultadoAnterior, cola, proximaAccionDe }, factura: { comprobante, cliente, fecha, importe }, aviso }`.

#### `guardar_evento`

```json
{ "tareaId": 6459, "inicio": "2026-12-10T09:00:00-03:00", "fin": "2026-12-10T11:00:00-03:00", "asistentes": ["yo", "Gustavo Oviedo"] }
```

- **Alta:** `ticketId` o `tareaId` (uno solo), `inicio` y `fin` (o `todoElDia`), y opcionalmente `titulo` y `asistentes` (por defecto la sesión; el primero es el dueño). Un evento de ticket es visible para el cliente y deja el ticket agendado, salvo `interno: true`; uno de tarea es siempre interno.
- **Cambio:** `eventoId` y solo lo que cambia (sin `asistentes` conserva los anteriores).
- **Baja:** `eventoId` y `baja: true`. Un evento de ticket que ya dejó hitos se da de baja desde JK3.

Responde `{ previsualizacion, evento, estadoTicket, superpuestos }`, donde `superpuestos` son los asistentes que ya tenían algo en ese horario.

## Estructura

```
src/
  index.ts              arranque: config, logger, base, catálogo activo y transporte (stdio o http)
  http.ts               express: rutas OAuth + /mcp Streamable HTTP sin estado
  config.ts             variables de entorno (validación por transporte y catálogo)
  nucleo/               genérico: DefinicionTool, wrapper común de ejecución (sanitización), Server del SDK
  funciones/            motor del archivo de funciones: esquema, carga de handlers por nombre, recarga,
                        tipos procedure y webservice, agrupadora y validar-funciones
  catalogos/            tools complejas, una carpeta por MCP (como su <mcp>-functions.json)
    tickets/            sus 19 tools (<handler>.ts + test) y comunes/ (SP PROC_MCP_*, esquemas, filtros,
                        resolver de nombres, escritura con previsualizar, completarSesion)
    prospeccion/        sus 9 tools y comunes/ (procedures, campos, registro)
    compartidas/        tools que sirven a cualquier MCP: user-info, obtener-instrucciones
  auth/                 sesión, JWT, credenciales (PROC_GET_AUTH_CREDENCIAL), login, Bearer
  busqueda/             búsqueda aproximada (port de la v1) y caché de catálogos
  db/firebird.ts        pool, transacciones (lectura y escritura) y errores de conexión
  mapeo/                fechas con offset, booleanos, personas, HTML a texto
  errores.ts            ErrorTool y códigos estables
  logger.ts             Pino a stderr (+ Seq)
test/                   apoyo, datos simulados, contrato, http e integración
funciones/              un archivo <catalogo>-functions.json por MCP, sus instrucciones y functions.schema.json
```
