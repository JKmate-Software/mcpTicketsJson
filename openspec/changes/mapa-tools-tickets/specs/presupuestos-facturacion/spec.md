# Spec Delta

## Purpose

Permite consultar los presupuestos de los tickets según lo que falta hacer con ellos (aprobar, facturar o revisar por exceso), con las horas reales al lado, para la administradora y la facturista.

## ADDED Requirements

### Requirement: Presupuestos por situación
La tool `listar_presupuestos` MUST aceptar `situacion` (`pendientes`, `aprobadosSinFactura` o `excedidos`) y filtros de cliente, ticket y antigüedad mínima en días. Cada elemento MUST traer ticket, cliente, comprobante, fecha, estado, importe y, si está aprobado, la fecha de aprobación. MUST paginar según `contrato-tools`.

#### Scenario: Pendientes hace más de 10 días
- **WHEN** la administradora invoca `listar_presupuestos` con `situacion: "pendientes"` y antigüedad mínima de 10 días
- **THEN** la respuesta lista esos presupuestos con cliente, ticket, importe y fecha, y no envía nada al cliente

#### Scenario: Aprobados sin factura
- **WHEN** la facturista invoca `listar_presupuestos` con `situacion: "aprobadosSinFactura"`
- **THEN** cada elemento trae ticket, importe y fecha de aprobación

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
