-- Change: tickets-etapa-1-desarrollador-cliente | Task: 2.1 | Base: crear | Por: agente | Aplicado: 2026-12-05
-- Objetivo: única definición de la sesión MCP de tickets: perfil, usuario, desarrollador y capacidades (design D1).
-- Inverso: DROP PROCEDURE PRV_MCP_SESION; (antes, borrar los PROC_MCP_* que la usan)

SET TERM ^ ;

CREATE OR ALTER PROCEDURE PRV_MCP_SESION
RETURNS (
  PERFIL               SMALLINT,
  COD_USUARIO          INTEGER,
  NOMBRE_USUARIO       VARCHAR(50),
  COD_DESARROLLADOR    INTEGER,
  COD_AGENDA_EVENTO    INTEGER,
  CAP_VER_TICKETS      SMALLINT,
  CAP_GESTIONAR_TAREAS SMALLINT,
  CAP_MENSAJE_CLIENTE  SMALLINT,
  CAP_GESTIONAR_TICKET SMALLINT,
  CAP_FACTURAR         SMALLINT,
  ALCANCE_METRICAS     SMALLINT,
  SOLO_LECTURA         SMALLINT
)
AS
DECLARE VARIABLE V_DE_CREAR SMALLINT;
DECLARE VARIABLE V_PUEDE_PRESUPUESTAR SMALLINT;
DECLARE VARIABLE V_PERMITE_FACTURAR SMALLINT;
DECLARE VARIABLE V_ES_ADMIN SMALLINT;
BEGIN
/*
  Nombre: PRV_MCP_SESION
  Descripcion: PRIVADA. Sesión del MCP de tickets, leída de USER_SESSION.COD_USUARIO (y
               COD_DESARROLLADOR, vía FN_MCP_DESARROLLADOR_SESION). Es la única definición de
               perfil y capacidades: todo PROC_MCP_* la lee y nunca toma la identidad de un
               parámetro (design D1 de tickets-etapa-1-desarrollador-cliente).
  Ultima modificacion: 2026-12-05

  Precondiciones: ninguna.

  Postcondiciones:
  - Cero filas si no hay COD_USUARIO en la sesión, si el usuario no existe o si está dado de baja
    (USUARIOS.FECHA_BAJA con valor): el PROC_MCP_* responde NO_AUTORIZADO.
  - Una fila en otro caso. PERFIL = FN_MCP_PERFIL(): 0 interno, 1 desarrollador de cliente,
    2 usuario de cliente.
  - Capacidades (marcas que suman, design D5 de mapa-tools-tickets):
      CAP_VER_TICKETS      = 1 siempre (el alcance por cliente lo ponen las FN_MCP_ACCESO_*).
      CAP_GESTIONAR_TAREAS = DE_CREAR = 1 y COD_DESARROLLADOR con valor.
      CAP_MENSAJE_CLIENTE  = DE_CREAR = 1 o PUEDE_PRESUPUESTAR = 1.
      CAP_GESTIONAR_TICKET = PUEDE_PRESUPUESTAR = 1.
      CAP_FACTURAR         = PERMITE_FACTURAR = 1.
    El perfil 2 no tiene ninguna de las cuatro últimas: solo ve, crea y responde tickets de su empresa.
  - ALCANCE_METRICAS: 2 = USUARIOS.ES_ADMIN = 1 (todos); 1 = líder (COD_DESARROLLADOR_LIDER) de
    algún equipo activo; 0 = solo las propias.
  - SOLO_LECTURA = 1 si no tiene ninguna capacidad de escritura (gerencia pura): las escrituras
    responden SOLO_LECTURA en lugar de SIN_ACCESO. Nunca 1 para el perfil 2 (puede crear y
    responder tickets).
*/
  COD_USUARIO = CAST(RDB$GET_CONTEXT('USER_SESSION', 'COD_USUARIO') AS INTEGER);
  IF (COD_USUARIO IS NULL) THEN
    EXIT;

  SELECT COALESCE(U.NOMBRE, U.ALIAS), U.COD_AGENDA_EVENTO,
         COALESCE(U.DE_CREAR, 0), COALESCE(U.PUEDE_PRESUPUESTAR, 0),
         COALESCE(U.PERMITE_FACTURAR, 0), COALESCE(U.ES_ADMIN, 0)
  FROM USUARIOS U
  WHERE U.COD_USUARIO = :COD_USUARIO
    AND U.FECHA_BAJA IS NULL
  INTO :NOMBRE_USUARIO, :COD_AGENDA_EVENTO,
       :V_DE_CREAR, :V_PUEDE_PRESUPUESTAR, :V_PERMITE_FACTURAR, :V_ES_ADMIN;
  IF (ROW_COUNT = 0) THEN
    EXIT;

  PERFIL = FN_MCP_PERFIL();
  COD_DESARROLLADOR = FN_MCP_DESARROLLADOR_SESION();

  CAP_VER_TICKETS = 1;
  IF (PERFIL = 2) THEN
  BEGIN
    CAP_GESTIONAR_TAREAS = 0;
    CAP_MENSAJE_CLIENTE = 0;
    CAP_GESTIONAR_TICKET = 0;
    CAP_FACTURAR = 0;
  END
  ELSE
  BEGIN
    CAP_GESTIONAR_TAREAS = IIF(V_DE_CREAR = 1 AND COD_DESARROLLADOR IS NOT NULL, 1, 0);
    CAP_MENSAJE_CLIENTE = IIF(V_DE_CREAR = 1 OR V_PUEDE_PRESUPUESTAR = 1, 1, 0);
    CAP_GESTIONAR_TICKET = IIF(V_PUEDE_PRESUPUESTAR = 1, 1, 0);
    CAP_FACTURAR = IIF(V_PERMITE_FACTURAR = 1, 1, 0);
  END

  ALCANCE_METRICAS = 0;
  IF (V_ES_ADMIN = 1) THEN
    ALCANCE_METRICAS = 2;
  ELSE IF (COD_DESARROLLADOR IS NOT NULL AND EXISTS (
             SELECT 1
             FROM EQUIPOS_DESARROLLADORES E
             WHERE E.COD_DESARROLLADOR_LIDER = :COD_DESARROLLADOR
               AND E.FECHA_BAJA IS NULL)) THEN
    ALCANCE_METRICAS = 1;

  /* DE_CREAR sin desarrollador no da gestionarTareas, pero sigue siendo una marca de escritura:
     esa sesión recibe SIN_ACCESO ("no tiene un desarrollador asociado"), no SOLO_LECTURA. */
  SOLO_LECTURA = IIF(PERFIL <> 2 AND V_DE_CREAR = 0 AND CAP_MENSAJE_CLIENTE = 0
                     AND CAP_GESTIONAR_TICKET = 0 AND CAP_FACTURAR = 0, 1, 0);

  SUSPEND;
END^

SET TERM ; ^
