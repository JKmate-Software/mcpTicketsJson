# presupuestos-facturacion Specification

## Purpose
Permite consultar los presupuestos de los tickets según lo que falta hacer con ellos (aprobar, facturar o revisar por exceso), con las horas reales al lado, para la administradora y la facturista.

## Requirements

### Requirement: Presupuestos por situación
La tool `listar_presupuestos` MUST aceptar `situacion` (`pendientes`, `aprobadosSinFactura` o `excedidos`) y filtros de cliente, ticket y antigüedad mínima en días. Cada elemento MUST traer ticket, cliente, contacto del ticket, comprobante, fecha, estado, importe, antigüedad en días y, si está aprobado, la fecha de aprobación. MUST paginar según `contrato-tools`.

#### Scenario: Pendientes hace más de 10 días
- **WHEN** la administradora invoca `listar_presupuestos` con `situacion: "pendientes"` y antigüedad mínima de 10 días
- **THEN** la respuesta lista esos presupuestos con cliente, ticket, importe y fecha, y no envía nada al cliente

#### Scenario: Aprobados sin factura
- **WHEN** la facturista invoca `listar_presupuestos` con `situacion: "aprobadosSinFactura"`
- **THEN** cada elemento trae ticket, importe y fecha de aprobación

#### Scenario: Contacto para el recordatorio
- **WHEN** la administradora invoca `listar_presupuestos` con `situacion: "pendientes"`
- **THEN** cada elemento trae el contacto del ticket, o `null` si el ticket no tiene uno, para redactar el recordatorio sin otra llamada

### Requirement: Presupuesto contra horas reales
Con `incluirHoras: true`, cada presupuesto MUST traer las horas confiables y las dudosas de las tareas del ticket, por separado. Con `situacion: "excedidos"`, MUST listar solo los aprobados cuyas horas confiables superan lo presupuestado, con el exceso en horas y en porcentaje.

#### Scenario: Excedidos
- **WHEN** se invoca `listar_presupuestos` con `situacion: "excedidos"`
- **THEN** cada elemento trae el exceso en horas y en porcentaje, calculado solo con horas confiables, y las dudosas aparte

### Requirement: Presupuestos y perfil de cliente
Mientras el perfil de usuario de cliente no tenga presupuestos habilitados, `listar_presupuestos` MUST responder `SIN_ACCESO` a ese perfil.

#### Scenario: Cliente pide presupuestos
- **GIVEN** un usuario de cliente
- **WHEN** invoca `listar_presupuestos`
- **THEN** la respuesta es un error con código `SIN_ACCESO`

### Requirement: Criterio de cada situación
Un presupuesto es un comprobante de tipo Presupuesto vinculado a un ticket. `pendientes` MUST listar los que no están aprobados ni rechazados, con antigüedad desde su fecha. `aprobadosSinFactura` MUST listar los aprobados de tickets sin comprobante de tipo Factura vinculado, con antigüedad desde la aprobación. Los dos MUST ordenarse por antigüedad descendente.

#### Scenario: Ticket ya facturado
- **GIVEN** un ticket con un presupuesto aprobado y una factura vinculada
- **WHEN** se invoca `listar_presupuestos` con `situacion: "aprobadosSinFactura"`
- **THEN** ese presupuesto no aparece

#### Scenario: Presupuesto rechazado
- **GIVEN** un presupuesto rechazado
- **WHEN** se invoca con `situacion: "pendientes"`
- **THEN** ese presupuesto no aparece

#### Scenario: Los más viejos primero
- **WHEN** se invoca con `situacion: "pendientes"`
- **THEN** los elementos están ordenados por `antiguedadDias` descendente

### Requirement: Situación obligatoria
`listar_presupuestos` MUST exigir `situacion`. Una llamada sin ella o con un valor fuera de `pendientes`, `aprobadosSinFactura` y `excedidos` MUST responder `PARAMETRO_INVALIDO`, y una antigüedad mínima negativa también.

#### Scenario: Situación inexistente
- **WHEN** se invoca `listar_presupuestos` con `situacion: "vencidos"`
- **THEN** la respuesta es un error con código `PARAMETRO_INVALIDO`

### Requirement: Presupuestos dentro del alcance de la sesión
`listar_presupuestos` MUST considerar solo los presupuestos de los tickets que la sesión puede ver según `acceso-sesion`.

#### Scenario: Externo ve solo su cliente
- **GIVEN** un desarrollador de cliente con alcance solo sobre FUTURO
- **WHEN** invoca `listar_presupuestos` con `situacion: "pendientes"`
- **THEN** todos los elementos son de tickets de FUTURO
