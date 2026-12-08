# Spec Delta

## MODIFIED Requirements

### Requirement: Handler genérico declarado una vez
El motor genérico de `listar_catalogo` MUST estar disponible para cualquier catálogo. Se publica con una tool `"tipo": "agrupadora"` (ver `tool-agrupadora`) cuyo nombre, título y descripción salen del archivo. Sus variantes son las tools `procedure` o `webservice` con `grupo` igual al nombre de esa tool, y MUST NOT publicarse sueltas. Una agrupadora sin variantes, o una variante cuyo grupo no existe, MUST invalidar el archivo.

#### Scenario: Catálogos agrupados
- **GIVEN** una tool `listar_catalogo` con `"tipo": "agrupadora"` y las variantes `barrios`, `localidades` y `resultados`
- **WHEN** un cliente consulta `tools/list`
- **THEN** aparece `listar_catalogo` y no aparece ninguna tool llamada `barrios`, `localidades` ni `resultados`

#### Scenario: Catálogo nuevo sin código
- **GIVEN** un catálogo que agrega la variante `provincias` sobre un procedure existente
- **WHEN** se guarda el archivo
- **THEN** `listar_catalogo` acepta `catalogo: "provincias"` sin haber modificado código
