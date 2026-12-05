# catalogos-servidor Specification

## Purpose

Permite que un mismo proyecto aloje varios servidores MCP (catálogos) y que cada instalación elija cuál publica, con su propio nombre, tools, instrucciones e identidad requerida.

## Requirements

### Requirement: Selección del catálogo por configuración
El servidor MUST publicar un único catálogo por proceso. `MCP_CATALOGO` MUST nombrar un archivo de la carpeta `funciones/` (`MCP_CATALOGO=barrios` usa `funciones/barrios-functions.json`). Sin la variable MUST usar `tickets`. `MCP_FUNCIONES_ARCHIVO`, si está definida, MUST tener prioridad e indicar la ruta del archivo. Un catálogo inexistente MUST impedir el arranque con un error que liste los archivos disponibles.

#### Scenario: Default tickets
- **GIVEN** una configuración sin `MCP_CATALOGO`
- **WHEN** un cliente consulta `tools/list`
- **THEN** recibe exactamente las tools de tickets que se publicaban antes de este cambio

#### Scenario: Catálogo de prospección
- **GIVEN** `MCP_CATALOGO=prospeccion`
- **WHEN** un cliente consulta `tools/list`
- **THEN** recibe solo las tools de prospección y ninguna de tickets

#### Scenario: Catálogo nuevo sin código
- **GIVEN** un archivo `funciones/barrios-functions.json` con tools `procedure` solamente
- **WHEN** se lanza el servidor con `MCP_CATALOGO=barrios`
- **THEN** publica las tools de ese archivo sin haber modificado código TypeScript

#### Scenario: Catálogo desconocido
- **WHEN** se lanza el servidor con `MCP_CATALOGO=ventas` y no existe `funciones/ventas-functions.json`
- **THEN** el proceso termina con un error que nombra los catálogos disponibles, entre ellos `tickets` y `prospeccion`

### Requirement: Identidad del servidor por catálogo
El `serverInfo.name` del handshake MUST identificar al catálogo: `mcp-tickets-json` para tickets y `mcp-prospeccion-json` para prospección.

#### Scenario: Nombre en el handshake
- **GIVEN** `MCP_CATALOGO=prospeccion`
- **WHEN** un cliente hace `initialize`
- **THEN** `serverInfo.name` es `mcp-prospeccion-json`

### Requirement: Claim de identidad requerida por catálogo
Cada catálogo MUST declarar en `servidor.claimRequerida` la claim que exige, que MUST ser una de las 7 claves de identidad: `COD_USUARIO` para tickets y `COD_VENDEDOR` para prospección. En HTTP, un token con esa claim vacía MUST rechazarse con 403, según el requisito "Token sin la identidad que exige el servidor" de `autenticacion-oauth`.

#### Scenario: Token sin vendedor en prospección
- **GIVEN** `MCP_CATALOGO=prospeccion` y un token `alias/clave` con `COD_VENDEDOR` vacío
- **WHEN** se usa en `/mcp`
- **THEN** recibe 403 con un mensaje que nombra `COD_VENDEDOR`

#### Scenario: Login de vendedor por teléfono
- **GIVEN** `MCP_CATALOGO=prospeccion`, `MCP_AUTH_TIPO=tlfvendedor` y `MCP_AUTH_APISECRET_REQUERIDO=false`
- **WHEN** un vendedor inicia sesión con su teléfono y llama a `resumen_prospeccion`
- **THEN** recibe el resumen de su propia cartera

#### Scenario: Catálogo que exige cliente
- **GIVEN** un catálogo con `claimRequerida: "COD_CLIENTE"` y un token con `COD_CLIENTE` vacío
- **WHEN** se usa en `/mcp`
- **THEN** recibe 403 con un mensaje que nombra `COD_CLIENTE`

### Requirement: Vendedor en la sesión
La sesión MUST incluir el vendedor. En HTTP sale de la claim `COD_VENDEDOR` del token (vacía → sin vendedor). En stdio, con el catálogo `prospeccion`, MUST salir de `MCP_COD_VENDEDOR`, que es obligatoria; `MCP_COD_USUARIO` pasa a ser opcional. Sin `MCP_COD_VENDEDOR`, el proceso MUST terminar con un error que la nombre.

#### Scenario: Prospección por stdio sin vendedor
- **GIVEN** `MCP_CATALOGO=prospeccion` y transporte stdio
- **WHEN** se lanza el servidor sin `MCP_COD_VENDEDOR`
- **THEN** el proceso termina con un error en stderr que nombra `MCP_COD_VENDEDOR`, sin escribir en stdout
