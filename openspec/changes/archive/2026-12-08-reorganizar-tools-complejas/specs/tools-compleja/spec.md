# Spec Delta

## MODIFIED Requirements

### Requirement: Lógica en código, referenciada desde el archivo
Una tool `compleja` MUST declarar `handler` con el nombre del archivo que contiene su lógica, según la ubicación y la carga que define `carga-tools-complejas`. El código MUST aportar la validación de la entrada (tipos, enums, rangos, defaults), el `outputSchema`, las annotations y la ejecución. Los textos los aporta el archivo.

#### Scenario: Tool de prospección como compleja
- **GIVEN** `funciones/prospeccion-functions.json` con una tool `registrar_prospecto` de tipo `compleja` y `handler: "registrar-prospecto"`
- **WHEN** se invoca con los mismos argumentos que antes de este cambio
- **THEN** la respuesta es la misma que antes de este cambio

#### Scenario: Una misma lógica con dos nombres
- **GIVEN** dos tools `compleja` de catálogos distintos con el mismo handler
- **WHEN** cada catálogo se publica
- **THEN** cada una usa el nombre, el título y la descripción de su propio archivo

### Requirement: Handlers comunes
`user_info` y `obtener_instrucciones` MUST estar disponibles como tools complejas compartidas (`handler: "user-info"` y `handler: "obtener-instrucciones"`), utilizables desde cualquier catálogo. `listar_catalogo` MUST NOT ser un handler: se declara como tool `"tipo": "agrupadora"` (ver `tool-agrupadora`). `user_info` MUST devolver las claves de identidad no vacías de la sesión. `obtener_instrucciones` MUST devolver el contenido de `servidor.instrucciones`, y su uso en un catálogo sin instrucciones MUST invalidar el archivo.

#### Scenario: Catálogo nuevo con user_info
- **GIVEN** un catálogo con solo tools `procedure` más una tool `compleja` con `handler: "user-info"`
- **WHEN** un vendedor la invoca por HTTP
- **THEN** recibe su `codVendedor`
