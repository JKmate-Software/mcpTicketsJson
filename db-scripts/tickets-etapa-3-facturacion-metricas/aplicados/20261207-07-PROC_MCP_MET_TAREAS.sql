-- Change: tickets-etapa-3-facturacion-metricas | Task: 3.1 | Base: crear | Por: agente | Aplicado: 2026-12-07
-- Objetivo: métricas de tareas (terminadas, en curso, vencidas, horas, desvío, cumplimiento, reaperturas) por desarrollador, tipo y mes, con la comparación con el equipo, para metricas_tareas (design D4, D5, D6).
-- Inverso: DROP PROCEDURE PROC_MCP_MET_TAREAS;

SET TERM ^ ;

CREATE OR ALTER PROCEDURE PROC_MCP_MET_TAREAS (
  P_DESDE               DATE,
  P_HASTA               DATE,
  P_COD_DESARROLLADOR   INTEGER,
  P_COD_EQUIPO          INTEGER,
  P_DIMENSIONES         VARCHAR(100),
  P_UMBRAL_MIN          INTEGER,
  P_INCLUIR_REABIERTAS  SMALLINT
)
RETURNS (
  RESULTADO             SMALLINT,
  MENSAJE_ERROR         VARCHAR(255),
  COD_ERROR             VARCHAR(20),
  ENTIDAD               VARCHAR(30),
  FILA                  VARCHAR(10),
  ALCANCE               VARCHAR(10),
  SIN_COMPARACION       VARCHAR(15),
  INTEGRANTES           INTEGER,
  COD_DESARROLLADOR     INTEGER,
  DESARROLLADOR         VARCHAR(100),
  COD_TIPO              INTEGER,
  TIPO                  TYPE OF COLUMN TIPO_ASIGNACION_JK3.NOMBRE,
  MES                   VARCHAR(7),
  TERMINADAS            INTEGER,
  EN_CURSO              INTEGER,
  VENCIDAS              INTEGER,
  MIN_CONFIABLES        BIGINT,
  MIN_DUDOSOS           BIGINT,
  REGISTROS_DUDOSOS     INTEGER,
  DESVIO_PCT            NUMERIC(9,1),
  DESVIO_CONSIDERADAS   INTEGER,
  SIN_ESTIMACION        INTEGER,
  CUMPL_PCT             NUMERIC(9,1),
  CUMPL_CONSIDERADAS    INTEGER,
  SIN_COMPROMISO        INTEGER,
  REAPERTURAS           INTEGER,
  COD_TAREA             INTEGER,
  TAREA                 TYPE OF COLUMN ASIGNACION_JK3.NOMBRE,
  COD_RECLAMO           INTEGER,
  REABIERTA_EL          DATE
)
AS
DECLARE VARIABLE V_PERFIL SMALLINT;
DECLARE VARIABLE V_ALCANCE SMALLINT;
DECLARE VARIABLE V_YO INTEGER;
DECLARE VARIABLE V_DESDE TIMESTAMP;
DECLARE VARIABLE V_HASTA TIMESTAMP;
DECLARE VARIABLE V_RESTO VARCHAR(100);
DECLARE VARIABLE V_DIM VARCHAR(30);
DECLARE VARIABLE V_POS INTEGER;
DECLARE VARIABLE V_VISTAS VARCHAR(100);
DECLARE VARIABLE D_DES SMALLINT = 0;
DECLARE VARIABLE D_TIP SMALLINT = 0;
DECLARE VARIABLE D_MES SMALLINT = 0;
DECLARE VARIABLE V_EQ_EXISTE SMALLINT;
DECLARE VARIABLE V_EQ_CLIENTE INTEGER;
DECLARE VARIABLE V_EQ_LIDER INTEGER;
DECLARE VARIABLE V_EXISTE SMALLINT;
DECLARE VARIABLE V_PASO SMALLINT;
DECLARE VARIABLE V_EST_SUM BIGINT;
DECLARE VARIABLE V_REAL_MIN BIGINT;
DECLARE VARIABLE V_CUMPLIDAS INTEGER;
DECLARE VARIABLE V_FILAS INTEGER;
BEGIN
/*
  Nombre: PROC_MCP_MET_TAREAS
  Descripcion: PÚBLICA (MCP). Indicadores de tareas para metricas_tareas. Lee ASIGNACION_JK3 y
               HORARIOS_DESARROLLADORES directamente con el alcance de métricas de
               PRV_MCP_ALCANCE_METRICAS (design D5), y NO con PRV_MCP_TAREAS_BASE ni
               PRV_MCP_HORAS_BASE: esas filtran por permiso de lectura y le ocultarían a un líder las
               tareas de los integrantes de su equipo interno. La regla de hora dudosa es
               FN_MCP_MOTIVO_DUDA (D13), la misma de PRV_MCP_HORAS_BASE.
  Ultima modificacion: 2026-12-07

  Precondiciones:
  - P_DESDE y P_HASTA resueltos por el MCP (mes en curso por defecto, design D12).
  - P_UMBRAL_MIN lo pasa el MCP desde MCP_HORAS_DUDOSAS_MAX_HORAS.
  - Desarrollador y equipo resueltos por el MCP (PROC_MCP_RESOLVER_NOMBRE); "yo" llega como el
    desarrollador de la sesión.
  - P_DIMENSIONES: CSV sin espacios con cero o más de desarrollador, tipo, mes, sin repetir.

  Postcondiciones:
  - Error (1 fila, RESULTADO = 0): NO_AUTORIZADO sin sesión válida; SIN_ACCESO para el perfil 2,
    para una persona o un equipo fuera del alcance, o sin persona ni equipo y sin desarrollador
    en la sesión; INVALIDO por período faltante o invertido, umbral <= 0, dimensión desconocida o
    repetida, o persona y equipo a la vez; NO_ENCONTRADO (ENTIDAD 'desarrollador' o 'equipo').
  - Alcance (D5, equivalente a PRV_MCP_ALCANCE_METRICAS, escrito en línea para no reevaluar la SP
    por fila): ALCANCE_METRICAS 2 todos; 1 el propio y los integrantes de los equipos activos que
    lidera (un equipo externo limita a las tareas de su cliente); 0 el propio. El cliente de una
    tarea es COD_EMPRESA o, si es nulo, el del ticket. ALCANCE = 'todos', 'equipo' o 'propias'.
  - Universo: tareas sin descanso del alcance, filtradas por persona (desarrollador asignado) o
    por equipo (integrantes; si el equipo es externo, solo las tareas de su cliente).
  - Indicadores (spec metricas-equipo, design D4):
      TERMINADAS: fecha de fin (MAX(HORARIO_FIN) con PORCENTAJE_FIN = 100) en el período;
      EN_CURSO (INICIADA o REABIERTO) y VENCIDAS (pendiente con compromiso anterior a hoy): al
        momento de la consulta;
      MIN_CONFIABLES, MIN_DUDOSOS, REGISTROS_DUDOSOS: registros iniciados en el período sobre tareas
        del universo, por el desarrollador que registró (un reloj sin detener suma 0 minutos);
      DESVIO_PCT: sobre las terminadas con HORAS_ESTIMADAS > 0, (minutos confiables/60 - estimadas) /
        estimadas × 100, ponderado; las horas reales son las confiables de la tarea registradas
        hasta el fin del período (reproducible); DESVIO_CONSIDERADAS y SIN_ESTIMACION;
      CUMPL_PCT: terminadas con fecha de fin <= FECHA_COMPROMISO sobre las que tienen compromiso;
        CUMPL_CONSIDERADAS y SIN_COMPROMISO;
      REAPERTURAS: tareas con un registro iniciado en el período con ESTADO_ASIGNACION = 'REABIERTO'
        (D6), una vez por tarea, en el mes del primero de esos registros.
  - FILA = 'TOTAL' (siempre, primero, en cero si el universo está vacío), con ALCANCE y SIN_COMPARACION.
  - FILA = 'GRUPO': una por combinación de las dimensiones pedidas (las no pedidas vienen NULL).
    Con 'mes', EN_CURSO y VENCIDAS vienen NULL en los grupos (solo están en TOTAL).
  - FILA = 'EQUIPO' (solo con P_COD_DESARROLLADOR): los mismos indicadores sumados sobre los
    integrantes visibles de los equipos activos que integra esa persona (un equipo externo cuenta
    solo las tareas de su cliente), con INTEGRANTES; el MCP divide las cantidades y horas por
    INTEGRANTES para el promedio. No viene si SIN_COMPARACION no es NULL: 'SIN_EQUIPO' (no integra
    ningún equipo activo) o 'SIN_PERMISO' (la sesión no ve métricas de otros).
  - FILA = 'REABIERTA' (con P_INCLUIR_REABIERTAS = 1): hasta 50 tareas reabiertas del período con
    desarrollador, ticket y REABIERTA_EL, por fecha.
  - No modifica datos.
*/
  RESULTADO = 0; COD_ERROR = 'INVALIDO'; ENTIDAD = NULL; FILA = NULL;
  SELECT S.PERFIL, S.ALCANCE_METRICAS, S.COD_DESARROLLADOR FROM PRV_MCP_SESION S
  INTO :V_PERFIL, :V_ALCANCE, :V_YO;
  IF (ROW_COUNT = 0) THEN
  BEGIN COD_ERROR = 'NO_AUTORIZADO'; MENSAJE_ERROR = 'La sesión no tiene un usuario válido o el usuario está dado de baja'; SUSPEND; EXIT; END
  IF (V_PERFIL = 2) THEN
  BEGIN COD_ERROR = 'SIN_ACCESO'; MENSAJE_ERROR = 'Un usuario de cliente no puede ver métricas de tareas'; SUSPEND; EXIT; END
  IF (P_DESDE IS NULL OR P_HASTA IS NULL) THEN
  BEGIN MENSAJE_ERROR = 'Falta el período (desde y hasta)'; SUSPEND; EXIT; END
  IF (P_DESDE > P_HASTA) THEN
  BEGIN MENSAJE_ERROR = 'La fecha desde es posterior a la fecha hasta'; SUSPEND; EXIT; END
  IF (P_UMBRAL_MIN IS NULL OR P_UMBRAL_MIN <= 0) THEN
  BEGIN MENSAJE_ERROR = 'El umbral de horas dudosas debe ser positivo'; SUSPEND; EXIT; END
  IF (P_COD_DESARROLLADOR IS NOT NULL AND P_COD_EQUIPO IS NOT NULL) THEN
  BEGIN MENSAJE_ERROR = 'Indicá una persona o un equipo, no los dos'; SUSPEND; EXIT; END

  /* Dimensiones: CSV validado, sin repetir. */
  V_RESTO = TRIM(COALESCE(P_DIMENSIONES, ''));
  V_VISTAS = ',';
  WHILE (V_RESTO <> '') DO
  BEGIN
    V_POS = POSITION(',' IN V_RESTO);
    IF (V_POS = 0) THEN
    BEGIN V_DIM = V_RESTO; V_RESTO = ''; END
    ELSE
    BEGIN V_DIM = SUBSTRING(V_RESTO FROM 1 FOR V_POS - 1); V_RESTO = SUBSTRING(V_RESTO FROM V_POS + 1); END
    V_DIM = TRIM(V_DIM);
    IF (V_DIM NOT IN ('desarrollador', 'tipo', 'mes')) THEN
    BEGIN MENSAJE_ERROR = 'Dimensión inválida: ' || V_DIM || '. Valores: desarrollador, tipo, mes'; SUSPEND; EXIT; END
    IF (POSITION(',' || V_DIM || ',' IN V_VISTAS) > 0) THEN
    BEGIN MENSAJE_ERROR = 'Dimensión repetida: ' || V_DIM; SUSPEND; EXIT; END
    V_VISTAS = V_VISTAS || V_DIM || ',';
    IF (V_DIM = 'desarrollador') THEN D_DES = 1;
    ELSE IF (V_DIM = 'tipo') THEN D_TIP = 1;
    ELSE D_MES = 1;
  END

  /* Persona o equipo pedidos: existencia y alcance. */
  IF (P_COD_DESARROLLADOR IS NOT NULL) THEN
  BEGIN
    V_EXISTE = 0;
    SELECT 1 FROM DESARROLLADORES D WHERE D.COD_DESARROLLADOR = :P_COD_DESARROLLADOR INTO :V_EXISTE;
    IF (V_EXISTE = 0) THEN
    BEGIN COD_ERROR = 'NO_ENCONTRADO'; ENTIDAD = 'desarrollador'; MENSAJE_ERROR = 'No existe el desarrollador con el código ' || P_COD_DESARROLLADOR; SUSPEND; EXIT; END
    IF (NOT EXISTS (SELECT 1 FROM PRV_MCP_ALCANCE_METRICAS M WHERE M.COD_DESARROLLADOR = :P_COD_DESARROLLADOR)) THEN
    BEGIN COD_ERROR = 'SIN_ACCESO'; MENSAJE_ERROR = 'No podés ver las métricas de ese desarrollador: solo las propias o las de los integrantes de los equipos que liderás'; SUSPEND; EXIT; END
  END
  ELSE IF (P_COD_EQUIPO IS NOT NULL) THEN
  BEGIN
    V_EQ_EXISTE = 0;
    SELECT 1, E.COD_CLIENTE, E.COD_DESARROLLADOR_LIDER FROM EQUIPOS_DESARROLLADORES E
    WHERE E.COD_EQUIPO_DES = :P_COD_EQUIPO AND E.FECHA_BAJA IS NULL
    INTO :V_EQ_EXISTE, :V_EQ_CLIENTE, :V_EQ_LIDER;
    IF (V_EQ_EXISTE = 0) THEN
    BEGIN COD_ERROR = 'NO_ENCONTRADO'; ENTIDAD = 'equipo'; MENSAJE_ERROR = 'No existe un equipo activo con el código ' || P_COD_EQUIPO; SUSPEND; EXIT; END
    IF (V_ALCANCE <> 2 AND V_EQ_LIDER IS DISTINCT FROM V_YO) THEN
    BEGIN COD_ERROR = 'SIN_ACCESO'; MENSAJE_ERROR = 'Solo el líder del equipo o un administrador ve las métricas del equipo'; SUSPEND; EXIT; END
  END
  ELSE IF (V_ALCANCE = 0 AND V_YO IS NULL) THEN
  BEGIN COD_ERROR = 'SIN_ACCESO'; MENSAJE_ERROR = 'La sesión no tiene un desarrollador asociado: no tiene métricas propias'; SUSPEND; EXIT; END

  V_DESDE = CAST(P_DESDE AS TIMESTAMP);
  V_HASTA = DATEADD(1 DAY TO CAST(P_HASTA AS TIMESTAMP));
  ALCANCE = CASE V_ALCANCE WHEN 2 THEN 'todos' WHEN 1 THEN 'equipo' ELSE 'propias' END;

  /* Comparación con el equipo: solo para una persona. */
  SIN_COMPARACION = NULL;
  INTEGRANTES = NULL;
  IF (P_COD_DESARROLLADOR IS NOT NULL) THEN
  BEGIN
    IF (V_ALCANCE = 0) THEN
      SIN_COMPARACION = 'SIN_PERMISO';
    ELSE
    BEGIN
      SELECT COUNT(DISTINCT I.COD_DESARROLLADOR)
      FROM EQUIPOS_DESARROLLADORES E
      JOIN EQUIPOS_DES_INTEGRANTES IP ON IP.COD_EQUIPO_DES = E.COD_EQUIPO_DES
      JOIN EQUIPOS_DES_INTEGRANTES I ON I.COD_EQUIPO_DES = E.COD_EQUIPO_DES
      WHERE E.FECHA_BAJA IS NULL
        AND IP.COD_DESARROLLADOR = :P_COD_DESARROLLADOR
        AND (:V_ALCANCE = 2 OR I.COD_DESARROLLADOR = :V_YO
           OR (:V_ALCANCE = 1 AND EXISTS (
                 SELECT 1 FROM EQUIPOS_DESARROLLADORES EL
                 JOIN EQUIPOS_DES_INTEGRANTES IL ON IL.COD_EQUIPO_DES = EL.COD_EQUIPO_DES
                 WHERE EL.COD_DESARROLLADOR_LIDER = :V_YO AND EL.FECHA_BAJA IS NULL
                   AND IL.COD_DESARROLLADOR = I.COD_DESARROLLADOR
                   AND (EL.COD_CLIENTE IS NULL OR EL.COD_CLIENTE = E.COD_CLIENTE))))
      INTO :INTEGRANTES;
      IF (COALESCE(INTEGRANTES, 0) = 0) THEN
      BEGIN
        SIN_COMPARACION = 'SIN_EQUIPO';
        INTEGRANTES = NULL;
      END
    END
  END

  RESULTADO = 1; MENSAJE_ERROR = ''; COD_ERROR = NULL;

  /* Paso 1 TOTAL, 2 GRUPO, 3 EQUIPO: la misma consulta con otra agrupación y otro filtro. */
  V_PASO = 1;
  WHILE (V_PASO <= 3) DO
  BEGIN
    IF ((V_PASO = 2 AND D_DES + D_TIP + D_MES = 0)
        OR (V_PASO = 3 AND (P_COD_DESARROLLADOR IS NULL OR SIN_COMPARACION IS NOT NULL))) THEN
    BEGIN
      V_PASO = V_PASO + 1;
      CONTINUE;
    END
    FILA = CASE V_PASO WHEN 1 THEN 'TOTAL' WHEN 2 THEN 'GRUPO' ELSE 'EQUIPO' END;
    V_FILAS = 0;
    FOR
      WITH TAR AS (
        SELECT A.COD_ASIGNACION_JK3 AS COD_TAREA, A.COD_DESARROLLADOR AS COD_DES,
               A.COD_TIPO_ASIGNACION_JK3 AS COD_TIPO, A.ESTADO_ASIGNACION AS ESTADO,
               A.HORAS_ESTIMADAS AS EST, CAST(A.FECHA_COMPROMISO AS DATE) AS COMPROMISO,
               COALESCE(A.COD_EMPRESA,
                        (SELECT R.COD_CLIENTE FROM RECLAMOS R
                         WHERE R.COD_RECLAMO = IIF(TRIM(A.NRO_TICKET) SIMILAR TO '[0-9]{1,9}',
                                                   CAST(TRIM(A.NRO_TICKET) AS INTEGER), NULL))) AS COD_CLI
        FROM ASIGNACION_JK3 A
        WHERE COALESCE(A.ES_DESCANSO, 0) = 0),
      EV AS (
        /* T: terminadas en el período. */
        SELECT CAST('T' AS CHAR(1)) AS RAMA, T.COD_DES, T.COD_CLI, T.COD_TIPO,
               CAST(EXTRACT(YEAR FROM X.FECHA_FIN) AS VARCHAR(4)) || '-' || LPAD(CAST(EXTRACT(MONTH FROM X.FECHA_FIN) AS VARCHAR(2)), 2, '0') AS MES,
               1 AS TERM, 0 AS CUR, 0 AS VEN,
               IIF(T.EST > 0, 1, 0) AS CON_EST, IIF(T.EST > 0, 0, 1) AS SIN_EST,
               IIF(T.EST > 0, T.EST, 0) AS EST_H,
               IIF(T.EST > 0,
                   (SELECT COALESCE(SUM(DATEDIFF(MINUTE FROM H.HORARIO_INICIO TO H.HORARIO_FIN)), 0)
                    FROM HORARIOS_DESARROLLADORES H
                    WHERE H.COD_ASIGNACION_JK3 = T.COD_TAREA
                      AND H.HORARIO_INICIO < :V_HASTA
                      AND H.HORARIO_FIN IS NOT NULL
                      AND FN_MCP_MOTIVO_DUDA(H.HORARIO_INICIO, H.HORARIO_FIN, :P_UMBRAL_MIN) IS NULL),
                   0) AS REAL_MIN,
               IIF(T.COMPROMISO IS NOT NULL, 1, 0) AS CON_COMP, IIF(T.COMPROMISO IS NULL, 1, 0) AS SIN_COMP,
               IIF(T.COMPROMISO IS NOT NULL AND CAST(X.FECHA_FIN AS DATE) <= T.COMPROMISO, 1, 0) AS CUMPL,
               CAST(0 AS BIGINT) AS M_CONF, CAST(0 AS BIGINT) AS M_DUD, 0 AS R_DUD, 0 AS REAB
        FROM (SELECT T0.COD_TAREA,
                     (SELECT MAX(H.HORARIO_FIN) FROM HORARIOS_DESARROLLADORES H
                      WHERE H.COD_ASIGNACION_JK3 = T0.COD_TAREA AND H.PORCENTAJE_FIN = 100) AS FECHA_FIN
              FROM TAR T0) X
        JOIN TAR T ON T.COD_TAREA = X.COD_TAREA
        WHERE X.FECHA_FIN >= :V_DESDE AND X.FECHA_FIN < :V_HASTA
        UNION ALL
        /* C: en curso y vencidas, al momento de la consulta. */
        SELECT 'C', T.COD_DES, T.COD_CLI, T.COD_TIPO, CAST(NULL AS VARCHAR(7)),
               0, IIF(T.ESTADO IN ('INICIADA', 'REABIERTO'), 1, 0),
               IIF(T.COMPROMISO IS NOT NULL AND T.COMPROMISO < CURRENT_DATE, 1, 0),
               0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0
        FROM TAR T
        WHERE T.ESTADO NOT IN ('FINALIZADA', 'ARCHIVADO')
          AND (T.ESTADO IN ('INICIADA', 'REABIERTO') OR (T.COMPROMISO IS NOT NULL AND T.COMPROMISO < CURRENT_DATE))
        UNION ALL
        /* H: horas del período, por quien las registró. */
        SELECT 'H', H.COD_DESARROLLADOR, T.COD_CLI, T.COD_TIPO, CAST(EXTRACT(YEAR FROM H.HORARIO_INICIO) AS VARCHAR(4)) || '-' || LPAD(CAST(EXTRACT(MONTH FROM H.HORARIO_INICIO) AS VARCHAR(2)), 2, '0'),
               0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
               IIF(FN_MCP_MOTIVO_DUDA(H.HORARIO_INICIO, H.HORARIO_FIN, :P_UMBRAL_MIN) IS NULL,
                   COALESCE(DATEDIFF(MINUTE FROM H.HORARIO_INICIO TO H.HORARIO_FIN), 0), 0),
               IIF(FN_MCP_MOTIVO_DUDA(H.HORARIO_INICIO, H.HORARIO_FIN, :P_UMBRAL_MIN) IS NULL,
                   0, COALESCE(DATEDIFF(MINUTE FROM H.HORARIO_INICIO TO H.HORARIO_FIN), 0)),
               IIF(FN_MCP_MOTIVO_DUDA(H.HORARIO_INICIO, H.HORARIO_FIN, :P_UMBRAL_MIN) IS NULL, 0, 1),
               0
        FROM HORARIOS_DESARROLLADORES H
        JOIN TAR T ON T.COD_TAREA = H.COD_ASIGNACION_JK3
        WHERE H.HORARIO_INICIO >= :V_DESDE AND H.HORARIO_INICIO < :V_HASTA
        UNION ALL
        /* R: reabiertas en el período (D6), en el mes del primer registro en ese estado. */
        SELECT 'R', T.COD_DES, T.COD_CLI, T.COD_TIPO, CAST(EXTRACT(YEAR FROM MIN(H.HORARIO_INICIO)) AS VARCHAR(4)) || '-' || LPAD(CAST(EXTRACT(MONTH FROM MIN(H.HORARIO_INICIO)) AS VARCHAR(2)), 2, '0'),
               0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1
        FROM HORARIOS_DESARROLLADORES H
        JOIN TAR T ON T.COD_TAREA = H.COD_ASIGNACION_JK3
        WHERE H.HORARIO_INICIO >= :V_DESDE AND H.HORARIO_INICIO < :V_HASTA
          AND H.ESTADO_ASIGNACION = 'REABIERTO'
        GROUP BY T.COD_TAREA, T.COD_DES, T.COD_CLI, T.COD_TIPO
      )
      SELECT IIF(:V_PASO = 2 AND :D_DES = 1, EV.COD_DES, NULL) AS G_DES,
             IIF(:V_PASO = 2 AND :D_TIP = 1, EV.COD_TIPO, NULL) AS G_TIP,
             IIF(:V_PASO = 2 AND :D_MES = 1, EV.MES, NULL) AS G_MES,
             SUM(EV.TERM), SUM(EV.CUR), SUM(EV.VEN), SUM(EV.M_CONF), SUM(EV.M_DUD), SUM(EV.R_DUD),
             SUM(EV.EST_H), SUM(EV.REAL_MIN), SUM(EV.CON_EST), SUM(EV.SIN_EST),
             SUM(EV.CUMPL), SUM(EV.CON_COMP), SUM(EV.SIN_COMP), SUM(EV.REAB)
      FROM EV
      WHERE (:V_PASO <> 2 OR :D_MES = 0 OR EV.RAMA <> 'C')
        AND (:V_ALCANCE = 2 OR EV.COD_DES = :V_YO
           OR (:V_ALCANCE = 1 AND EXISTS (
                 SELECT 1 FROM EQUIPOS_DESARROLLADORES EL
                 JOIN EQUIPOS_DES_INTEGRANTES IL ON IL.COD_EQUIPO_DES = EL.COD_EQUIPO_DES
                 WHERE EL.COD_DESARROLLADOR_LIDER = :V_YO AND EL.FECHA_BAJA IS NULL
                   AND IL.COD_DESARROLLADOR = EV.COD_DES
                   AND (EL.COD_CLIENTE IS NULL OR EL.COD_CLIENTE = EV.COD_CLI))))
        AND (:V_PASO = 3
             OR ((:P_COD_DESARROLLADOR IS NULL OR EV.COD_DES = :P_COD_DESARROLLADOR)
           AND (:P_COD_EQUIPO IS NULL
                OR (EXISTS (SELECT 1 FROM EQUIPOS_DES_INTEGRANTES IQ
                            WHERE IQ.COD_EQUIPO_DES = :P_COD_EQUIPO AND IQ.COD_DESARROLLADOR = EV.COD_DES)
                    AND (:V_EQ_CLIENTE IS NULL OR EV.COD_CLI = :V_EQ_CLIENTE)))))
        AND (:V_PASO <> 3
             OR EXISTS (SELECT 1 FROM EQUIPOS_DESARROLLADORES EP
                        JOIN EQUIPOS_DES_INTEGRANTES IP ON IP.COD_EQUIPO_DES = EP.COD_EQUIPO_DES
                        JOIN EQUIPOS_DES_INTEGRANTES IE ON IE.COD_EQUIPO_DES = EP.COD_EQUIPO_DES
                        WHERE EP.FECHA_BAJA IS NULL
                          AND IP.COD_DESARROLLADOR = :P_COD_DESARROLLADOR
                          AND IE.COD_DESARROLLADOR = EV.COD_DES
                          AND (EP.COD_CLIENTE IS NULL OR EP.COD_CLIENTE = EV.COD_CLI)))
      GROUP BY 1, 2, 3
      ORDER BY 3, 4 DESC, 1, 2
      INTO :COD_DESARROLLADOR, :COD_TIPO, :MES,
           :TERMINADAS, :EN_CURSO, :VENCIDAS, :MIN_CONFIABLES, :MIN_DUDOSOS, :REGISTROS_DUDOSOS,
           :V_EST_SUM, :V_REAL_MIN, :DESVIO_CONSIDERADAS, :SIN_ESTIMACION,
           :V_CUMPLIDAS, :CUMPL_CONSIDERADAS, :SIN_COMPROMISO, :REAPERTURAS
    DO
    BEGIN
      V_FILAS = V_FILAS + 1;
      IF (V_PASO = 2 AND D_MES = 1) THEN
      BEGIN EN_CURSO = NULL; VENCIDAS = NULL; END
      DESVIO_PCT = IIF(V_EST_SUM > 0, CAST((V_REAL_MIN / 60.0 - V_EST_SUM) * 100.0 / V_EST_SUM AS NUMERIC(9,1)), NULL);
      CUMPL_PCT = IIF(CUMPL_CONSIDERADAS > 0, CAST(V_CUMPLIDAS * 100.0 / CUMPL_CONSIDERADAS AS NUMERIC(9,1)), NULL);
      DESARROLLADOR = NULL;
      IF (COD_DESARROLLADOR IS NOT NULL) THEN
        DESARROLLADOR = COALESCE((SELECT FIRST 1 COALESCE(U.NOMBRE, U.ALIAS) FROM USUARIOS U
                       WHERE U.COD_DESARROLLADOR = :COD_DESARROLLADOR
                       ORDER BY IIF(U.ALIAS STARTING WITH 'DEV-', 1, 0), U.COD_USUARIO),
                      (SELECT D.NOMBRE FROM DESARROLLADORES D WHERE D.COD_DESARROLLADOR = :COD_DESARROLLADOR));
      TIPO = NULL;
      IF (COD_TIPO IS NOT NULL) THEN
        SELECT T.NOMBRE FROM TIPO_ASIGNACION_JK3 T WHERE T.COD_TIPO_ASIGNACION_JK3 = :COD_TIPO INTO :TIPO;
      SUSPEND;
    END
    /* GROUP BY sin filas no devuelve nada: TOTAL y EQUIPO salen igual, en cero. */
    IF (V_PASO <> 2 AND V_FILAS = 0) THEN
    BEGIN
      COD_DESARROLLADOR = NULL; DESARROLLADOR = NULL; COD_TIPO = NULL; TIPO = NULL; MES = NULL;
      TERMINADAS = 0; EN_CURSO = 0; VENCIDAS = 0; MIN_CONFIABLES = 0; MIN_DUDOSOS = 0;
      REGISTROS_DUDOSOS = 0; DESVIO_PCT = NULL; DESVIO_CONSIDERADAS = 0; SIN_ESTIMACION = 0;
      CUMPL_PCT = NULL; CUMPL_CONSIDERADAS = 0; SIN_COMPROMISO = 0; REAPERTURAS = 0;
      SUSPEND;
    END
    V_PASO = V_PASO + 1;
  END

  IF (COALESCE(P_INCLUIR_REABIERTAS, 0) = 0) THEN
    EXIT;

  /* Filas REABIERTA: hasta 50, por fecha de la reapertura. */
  FILA = 'REABIERTA';
  INTEGRANTES = NULL; COD_TIPO = NULL; TIPO = NULL; MES = NULL;
  TERMINADAS = NULL; EN_CURSO = NULL; VENCIDAS = NULL; MIN_CONFIABLES = NULL; MIN_DUDOSOS = NULL;
  REGISTROS_DUDOSOS = NULL; DESVIO_PCT = NULL; DESVIO_CONSIDERADAS = NULL; SIN_ESTIMACION = NULL;
  CUMPL_PCT = NULL; CUMPL_CONSIDERADAS = NULL; SIN_COMPROMISO = NULL; REAPERTURAS = NULL;
  FOR
    WITH TAR AS (
        SELECT A.COD_ASIGNACION_JK3 AS COD_TAREA, A.COD_DESARROLLADOR AS COD_DES,
               A.COD_TIPO_ASIGNACION_JK3 AS COD_TIPO, A.ESTADO_ASIGNACION AS ESTADO,
               A.HORAS_ESTIMADAS AS EST, CAST(A.FECHA_COMPROMISO AS DATE) AS COMPROMISO,
               COALESCE(A.COD_EMPRESA,
                        (SELECT R.COD_CLIENTE FROM RECLAMOS R
                         WHERE R.COD_RECLAMO = IIF(TRIM(A.NRO_TICKET) SIMILAR TO '[0-9]{1,9}',
                                                   CAST(TRIM(A.NRO_TICKET) AS INTEGER), NULL))) AS COD_CLI
        FROM ASIGNACION_JK3 A
        WHERE COALESCE(A.ES_DESCANSO, 0) = 0)
    SELECT FIRST 50 T.COD_TAREA, T.COD_DES, CAST(MIN(H.HORARIO_INICIO) AS DATE)
    FROM HORARIOS_DESARROLLADORES H
    JOIN TAR T ON T.COD_TAREA = H.COD_ASIGNACION_JK3
    WHERE H.HORARIO_INICIO >= :V_DESDE AND H.HORARIO_INICIO < :V_HASTA
      AND H.ESTADO_ASIGNACION = 'REABIERTO'
      AND (:V_ALCANCE = 2 OR T.COD_DES = :V_YO
           OR (:V_ALCANCE = 1 AND EXISTS (
                 SELECT 1 FROM EQUIPOS_DESARROLLADORES EL
                 JOIN EQUIPOS_DES_INTEGRANTES IL ON IL.COD_EQUIPO_DES = EL.COD_EQUIPO_DES
                 WHERE EL.COD_DESARROLLADOR_LIDER = :V_YO AND EL.FECHA_BAJA IS NULL
                   AND IL.COD_DESARROLLADOR = T.COD_DES
                   AND (EL.COD_CLIENTE IS NULL OR EL.COD_CLIENTE = T.COD_CLI))))
      AND (:P_COD_DESARROLLADOR IS NULL OR T.COD_DES = :P_COD_DESARROLLADOR)
           AND (:P_COD_EQUIPO IS NULL
                OR (EXISTS (SELECT 1 FROM EQUIPOS_DES_INTEGRANTES IQ
                            WHERE IQ.COD_EQUIPO_DES = :P_COD_EQUIPO AND IQ.COD_DESARROLLADOR = T.COD_DES)
                    AND (:V_EQ_CLIENTE IS NULL OR T.COD_CLI = :V_EQ_CLIENTE)))
    GROUP BY T.COD_TAREA, T.COD_DES
    ORDER BY 3, 1
    INTO :COD_TAREA, :COD_DESARROLLADOR, :REABIERTA_EL
  DO
  BEGIN
    SELECT A.NOMBRE,
           IIF(TRIM(A.NRO_TICKET) SIMILAR TO '[0-9]{1,9}', CAST(TRIM(A.NRO_TICKET) AS INTEGER), NULL)
    FROM ASIGNACION_JK3 A WHERE A.COD_ASIGNACION_JK3 = :COD_TAREA
    INTO :TAREA, :COD_RECLAMO;
    DESARROLLADOR = NULL;
    IF (COD_DESARROLLADOR IS NOT NULL) THEN
      DESARROLLADOR = COALESCE((SELECT FIRST 1 COALESCE(U.NOMBRE, U.ALIAS) FROM USUARIOS U
                       WHERE U.COD_DESARROLLADOR = :COD_DESARROLLADOR
                       ORDER BY IIF(U.ALIAS STARTING WITH 'DEV-', 1, 0), U.COD_USUARIO),
                      (SELECT D.NOMBRE FROM DESARROLLADORES D WHERE D.COD_DESARROLLADOR = :COD_DESARROLLADOR));
    SUSPEND;
  END
END^

SET TERM ; ^
