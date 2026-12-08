-- Change: tickets-etapa-1-desarrollador-cliente | Task: 3.5 | Base: crear | Por: agente | Aplicado: 2026-12-06
-- Objetivo: listado de tareas de buscar_tareas con los filtros de la spec listado-tareas, TOTAL y alcance de la sesión.
-- Inverso: DROP PROCEDURE PROC_MCP_LIST_TAREAS;

SET TERM ^ ;

CREATE OR ALTER PROCEDURE PROC_MCP_LIST_TAREAS (
  P_COD_DESARROLLADOR      INTEGER,
  P_COD_DESARROLLADOR_RESP INTEGER,
  P_EQUIPO                 VARCHAR(50),
  P_COD_RECLAMO            INTEGER,
  P_ESTADOS                VARCHAR(500),
  P_SOLO_PENDIENTES        SMALLINT,
  P_EN_CURSO               SMALLINT,
  P_VENCIDAS               SMALLINT,
  P_ESTANCADAS             INTEGER,
  P_SIN_ESTIMAR            SMALLINT,
  P_PRIORIDAD              INTEGER,
  P_CREADA_DESDE           DATE,
  P_CREADA_HASTA           DATE,
  P_INCLUIR_DESCANSOS      SMALLINT,
  P_LIMITE                 INTEGER,
  P_DESPLAZAMIENTO         INTEGER
)
RETURNS (
  RESULTADO               SMALLINT,
  MENSAJE_ERROR           VARCHAR(255),
  COD_ERROR               VARCHAR(20),
  ENTIDAD                 VARCHAR(30),
  TOTAL                   INTEGER,
  COD_ASIGNACION_JK3      INTEGER,
  NOMBRE                  TYPE OF COLUMN ASIGNACION_JK3.NOMBRE,
  DESCRIPCION             BLOB SUB_TYPE 1,
  ESTADO_ASIGNACION       TYPE OF COLUMN ASIGNACION_JK3.ESTADO_ASIGNACION,
  PRIORIDAD               INTEGER,
  COD_TIPO_ASIGNACION_JK3 INTEGER,
  TIPO_ASIGNACION         TYPE OF COLUMN TIPO_ASIGNACION_JK3.NOMBRE,
  COD_RECLAMO             INTEGER,
  COD_CLIENTE             INTEGER,
  CLIENTE                 TYPE OF COLUMN CLIENTES.NOMBRE,
  COD_DESARROLLADOR       INTEGER,
  DESARROLLADOR           VARCHAR(100),
  COD_DESARROLLADOR_RESP  INTEGER,
  DESARROLLADOR_RESP      VARCHAR(100),
  HORAS_ESTIMADAS         INTEGER,
  FECHA_COMPROMISO        DATE,
  FECHA_FIN               TIMESTAMP,
  VENCIDA                 SMALLINT,
  DIAS_SIN_MOVIMIENTO     INTEGER,
  FECHA_HORA_CREA         TIMESTAMP
)
AS
DECLARE VARIABLE V_PERFIL SMALLINT;
DECLARE VARIABLE V_COD_EQUIPO INTEGER;
DECLARE VARIABLE V_CANT_EQUIPOS INTEGER;
DECLARE VARIABLE V_SOLO_PENDIENTES SMALLINT;
BEGIN
/*
  Nombre: PROC_MCP_LIST_TAREAS
  Descripcion: PÚBLICA (MCP). Tareas para buscar_tareas sobre PRV_MCP_TAREAS_BASE. Reemplaza a
               PROC_LIST_TAREAS_AG: suma equipo, enCurso, vencidas, estancadas, sinEstimar, el
               cliente y el alcance de la sesión, sin restringir por ADMIN_DESARROLLADORES.
  Ultima modificacion: 2026-12-06

  Precondiciones:
  - Personas ya resueltas a código de desarrollador por el MCP ("yo" incluido; el MCP aplica
    desarrollador = "yo" cuando no viene desarrollador, responsable, equipo ni ticket).
  - P_ESTADOS: CSV de estados válidos (los valida el MCP con un enum).

  Postcondiciones:
  - Error (1 fila, RESULTADO = 0): NO_AUTORIZADO sin sesión válida; INVALIDO si no viene
    desarrollador, responsable, equipo ni ticket, por límite fuera de 1..100, desplazamiento
    negativo, fechas invertidas o estancadas negativo; NO_ENCONTRADO (ENTIDAD 'equipo') o AMBIGUO
    si P_EQUIPO no identifica un solo equipo activo (comparación exacta sin mayúsculas ni acentos).
  - P_SOLO_PENDIENTES (por defecto 1) se ignora si viene P_ESTADOS o P_COD_RECLAMO.
  - Equipo: tareas cuyo desarrollador participa del equipo (FN_MCP_PARTICIPA_EQUIPO: integrante o líder).
  - En curso = INICIADA o REABIERTO. Estancadas N = en curso y DIAS_SIN_MOVIMIENTO >= N.
    Vencidas = VENCIDA = 1. Sin estimar = pendiente y sin horas estimadas (NULL o 0) o sin fecha
    de compromiso.
  - TOTAL = tareas que cumplen los filtros. Orden: PRIORIDAD, FECHA_HORA_CREA desc,
    COD_ASIGNACION_JK3 desc. DESCRIPCION viaja siempre; el MCP la descarta si no se pide.
  - El perfil 2 no ve tareas (lista vacía, no error). No modifica datos.
*/
  RESULTADO = 0; COD_ERROR = 'INVALIDO'; ENTIDAD = NULL;
  SELECT S.PERFIL FROM PRV_MCP_SESION S INTO :V_PERFIL;
  IF (ROW_COUNT = 0) THEN
  BEGIN COD_ERROR = 'NO_AUTORIZADO'; MENSAJE_ERROR = 'La sesión no tiene un usuario válido o el usuario está dado de baja'; SUSPEND; EXIT; END
  IF (P_COD_DESARROLLADOR IS NULL AND P_COD_DESARROLLADOR_RESP IS NULL AND P_EQUIPO IS NULL AND P_COD_RECLAMO IS NULL) THEN
  BEGIN MENSAJE_ERROR = 'Indicar desarrollador, responsable, equipo o ticket'; SUSPEND; EXIT; END
  IF (P_LIMITE IS NULL OR P_LIMITE < 1 OR P_LIMITE > 100 OR COALESCE(P_DESPLAZAMIENTO, -1) < 0) THEN
  BEGIN MENSAJE_ERROR = 'Límite entre 1 y 100 y desplazamiento >= 0'; SUSPEND; EXIT; END
  IF (P_CREADA_DESDE IS NOT NULL AND P_CREADA_HASTA IS NOT NULL AND P_CREADA_DESDE > P_CREADA_HASTA) THEN
  BEGIN MENSAJE_ERROR = 'La fecha desde es posterior a la fecha hasta'; SUSPEND; EXIT; END
  IF (P_ESTANCADAS IS NOT NULL AND P_ESTANCADAS < 0) THEN
  BEGIN MENSAJE_ERROR = 'Los días de estancamiento no pueden ser negativos'; SUSPEND; EXIT; END

  V_COD_EQUIPO = NULL;
  IF (P_EQUIPO IS NOT NULL) THEN
  BEGIN
    SELECT COUNT(*), MIN(E.COD_EQUIPO_DES)
    FROM EQUIPOS_DESARROLLADORES E
    WHERE E.FECHA_BAJA IS NULL
      AND TRIM(E.DESCRIPCION) COLLATE ES_ES_CI_AI = TRIM(:P_EQUIPO)
    INTO :V_CANT_EQUIPOS, :V_COD_EQUIPO;
    IF (V_CANT_EQUIPOS = 0) THEN
    BEGIN COD_ERROR = 'NO_ENCONTRADO'; ENTIDAD = 'equipo'; MENSAJE_ERROR = 'No existe un equipo activo llamado "' || P_EQUIPO || '"'; SUSPEND; EXIT; END
    IF (V_CANT_EQUIPOS > 1) THEN
    BEGIN COD_ERROR = 'AMBIGUO'; MENSAJE_ERROR = 'Hay ' || V_CANT_EQUIPOS || ' equipos activos llamados "' || P_EQUIPO || '"'; SUSPEND; EXIT; END
  END

  V_SOLO_PENDIENTES = IIF(P_ESTADOS IS NOT NULL OR P_COD_RECLAMO IS NOT NULL, 0, COALESCE(P_SOLO_PENDIENTES, 1));
  COD_ERROR = NULL;

  FOR
    SELECT COUNT(*) OVER (), T.COD_ASIGNACION_JK3, T.NOMBRE, T.DESCRIPCION, T.ESTADO_ASIGNACION, T.PRIORIDAD,
           T.COD_TIPO_ASIGNACION_JK3, T.TIPO_ASIGNACION, T.COD_RECLAMO, T.COD_CLIENTE, T.CLIENTE,
           T.COD_DESARROLLADOR, T.DESARROLLADOR, T.COD_DESARROLLADOR_RESP, T.DESARROLLADOR_RESP,
           T.HORAS_ESTIMADAS, T.FECHA_COMPROMISO, T.FECHA_FIN, T.VENCIDA, T.DIAS_SIN_MOVIMIENTO,
           T.FECHA_HORA_CREA
    FROM PRV_MCP_TAREAS_BASE(NULL, :P_COD_RECLAMO, :P_COD_DESARROLLADOR, :P_COD_DESARROLLADOR_RESP,
                             :P_ESTADOS, :V_SOLO_PENDIENTES, :P_PRIORIDAD, :P_CREADA_DESDE,
                             :P_CREADA_HASTA, :P_INCLUIR_DESCANSOS) T
    WHERE (:V_COD_EQUIPO IS NULL OR FN_MCP_PARTICIPA_EQUIPO(:V_COD_EQUIPO, T.COD_DESARROLLADOR) = 1)
      AND (COALESCE(:P_EN_CURSO, 0) = 0 OR T.ESTADO_ASIGNACION IN ('INICIADA', 'REABIERTO'))
      AND (COALESCE(:P_VENCIDAS, 0) = 0 OR T.VENCIDA = 1)
      AND (:P_ESTANCADAS IS NULL
           OR (T.ESTADO_ASIGNACION IN ('INICIADA', 'REABIERTO') AND T.DIAS_SIN_MOVIMIENTO >= :P_ESTANCADAS))
      AND (COALESCE(:P_SIN_ESTIMAR, 0) = 0
           OR (T.ESTADO_ASIGNACION NOT IN ('FINALIZADA', 'ARCHIVADO')
               AND (COALESCE(T.HORAS_ESTIMADAS, 0) = 0 OR T.FECHA_COMPROMISO IS NULL)))
    ORDER BY T.PRIORIDAD, T.FECHA_HORA_CREA DESC, T.COD_ASIGNACION_JK3 DESC
    OFFSET :P_DESPLAZAMIENTO ROWS FETCH NEXT :P_LIMITE ROWS ONLY
    INTO :TOTAL, :COD_ASIGNACION_JK3, :NOMBRE, :DESCRIPCION, :ESTADO_ASIGNACION, :PRIORIDAD,
         :COD_TIPO_ASIGNACION_JK3, :TIPO_ASIGNACION, :COD_RECLAMO, :COD_CLIENTE, :CLIENTE,
         :COD_DESARROLLADOR, :DESARROLLADOR, :COD_DESARROLLADOR_RESP, :DESARROLLADOR_RESP,
         :HORAS_ESTIMADAS, :FECHA_COMPROMISO, :FECHA_FIN, :VENCIDA, :DIAS_SIN_MOVIMIENTO,
         :FECHA_HORA_CREA
  DO
  BEGIN
    RESULTADO = 1; MENSAJE_ERROR = '';
    SUSPEND;
  END
END^

SET TERM ; ^
