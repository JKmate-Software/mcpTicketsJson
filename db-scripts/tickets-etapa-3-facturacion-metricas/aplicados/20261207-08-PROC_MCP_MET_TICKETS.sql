-- Change: tickets-etapa-3-facturacion-metricas | Task: 3.2 | Base: crear | Por: agente | Aplicado: 2026-12-07
-- Objetivo: métricas de tickets (entrantes, cerrados, cancelados, abiertos, primera respuesta y resolución) por cliente y mes, para metricas_tickets (design D7).
-- Inverso: DROP PROCEDURE PROC_MCP_MET_TICKETS;

SET TERM ^ ;

CREATE OR ALTER PROCEDURE PROC_MCP_MET_TICKETS (
  P_DESDE        DATE,
  P_HASTA        DATE,
  P_COD_CLIENTE  INTEGER,
  P_DIMENSIONES  VARCHAR(100)
)
RETURNS (
  RESULTADO          SMALLINT,
  MENSAJE_ERROR      VARCHAR(255),
  COD_ERROR          VARCHAR(20),
  ENTIDAD            VARCHAR(30),
  FILA               VARCHAR(10),
  COD_CLIENTE        INTEGER,
  CLIENTE            TYPE OF COLUMN CLIENTES.NOMBRE,
  MES                VARCHAR(7),
  ENTRANTES          INTEGER,
  CERRADOS           INTEGER,
  CANCELADOS         INTEGER,
  ABIERTOS           INTEGER,
  PR_HORAS_PROM      NUMERIC(9,1),
  PR_CONSIDERADAS    INTEGER,
  SIN_RESPUESTA      INTEGER,
  RES_HORAS_PROM     NUMERIC(9,1),
  RES_CONSIDERADAS   INTEGER
)
AS
DECLARE VARIABLE V_PERFIL SMALLINT;
DECLARE VARIABLE V_DESDE TIMESTAMP;
DECLARE VARIABLE V_HASTA TIMESTAMP;
DECLARE VARIABLE V_FACT INTEGER;
DECLARE VARIABLE V_CONF INTEGER;
DECLARE VARIABLE V_CANCEL INTEGER;
DECLARE VARIABLE V_RESTO VARCHAR(100);
DECLARE VARIABLE V_DIM VARCHAR(30);
DECLARE VARIABLE V_POS INTEGER;
DECLARE VARIABLE V_VISTAS VARCHAR(100);
DECLARE VARIABLE D_CLI SMALLINT = 0;
DECLARE VARIABLE D_MES SMALLINT = 0;
DECLARE VARIABLE V_EXISTE SMALLINT;
DECLARE VARIABLE V_CLIENTES VARCHAR(8000);
DECLARE VARIABLE V_A0 INTEGER;
DECLARE VARIABLE V_PR_MIN BIGINT;
DECLARE VARIABLE V_RES_MIN BIGINT;
DECLARE VARIABLE V_PRIMERO SMALLINT = 1;
DECLARE VARIABLE V_CLI_ANT INTEGER;
DECLARE VARIABLE V_CORRIDO INTEGER = 0;
DECLARE VARIABLE T_ENT INTEGER = 0;
DECLARE VARIABLE T_CER INTEGER = 0;
DECLARE VARIABLE T_CAN INTEGER = 0;
DECLARE VARIABLE T_A0 INTEGER = 0;
DECLARE VARIABLE T_PR_MIN BIGINT = 0;
DECLARE VARIABLE T_PR_N INTEGER = 0;
DECLARE VARIABLE T_SIN_R INTEGER = 0;
DECLARE VARIABLE T_RES_MIN BIGINT = 0;
DECLARE VARIABLE T_RES_N INTEGER = 0;
BEGIN
/*
  Nombre: PROC_MCP_MET_TICKETS
  Descripcion: PÚBLICA (MCP). Indicadores de tickets para metricas_tickets, en una sola pasada
               agrupada sobre RECLAMOS y DET_RECLAMOS_CLIENTES. Los códigos de resultado y estado
               salen de las macros de CONFIGURACION_GENERAL (TICKFACT, TICKCONFCI, ESTCANCEL):
               nunca hay códigos fijos acá.
  Ultima modificacion: 2026-12-07

  Precondiciones:
  - P_DESDE y P_HASTA resueltos por el MCP (mes en curso por defecto; con 'mes', el mes en curso y
    los dos anteriores; design D7 y D12).
  - Cliente resuelto por el MCP dentro del alcance de la sesión.
  - P_DIMENSIONES: CSV sin espacios con cero o más de cliente, mes, sin repetir.

  Postcondiciones:
  - Error (1 fila, RESULTADO = 0): NO_AUTORIZADO sin sesión válida; SIN_ACCESO para el perfil 2
    (spec metricas-equipo); INVALIDO por período faltante o invertido o dimensión desconocida o
    repetida; NO_ENCONTRADO (ENTIDAD 'cliente') si P_COD_CLIENTE no existe.
  - Universo: tickets que la sesión puede ver, filtrados por cliente. Perfil 0 todos; perfil 1 los
    de los clientes con FN_MCP_ACCESO_CLIENTE = 1 (el mismo alcance que FN_MCP_ACCESO_TICKET y
    PRV_MCP_TICKETS_BASE). Para no evaluar la función por ticket (6 s en crear), se evalúa una vez
    por cada cliente de un equipo externo, los únicos que esa función habilita a un perfil 1.
  - Fecha de cierre = FECHA_ORDEN del PRIMER hito cuyo resultado tiene estado FINALIZADO = 1 o es
    la macro TICKFACT o TICKCONFCI. Un ticket reabierto conserva su primer cierre.
    A CONFIRMAR con gerencia si la resolución debería medirse hasta el último cierre.
  - ENTRANTES: creados (RECLAMOS.FECHA_HORA) en el período.
  - CERRADOS: con fecha de cierre en el período; CANCELADOS es la parte de CERRADOS cuyo primer
    cierre tiene el estado de la macro ESTCANCEL (los cancelados también salen de los abiertos).
  - ABIERTOS: creados antes del fin del período (o del mes) y sin cierre a esa fecha. Se calcula
    como los abiertos al inicio del período más entrantes menos cerrados acumulados, así que
    ABIERTOS del mes N = ABIERTOS del mes N-1 + ENTRANTES - CERRADOS del mes N.
  - Primera respuesta (sobre los ENTRANTES): horas corridas desde la creación hasta el primer hito
    posterior a la creación con TIPO_HITO nulo, mensaje no eliminado, de una categoría visible
    (CAT_MENSAJE.ES_PRIVADO = 0 o sin categoría), de un usuario interno (USUARIOS.PROPIO = 1) y
    cuyo texto no empieza con 'Estado cambiado a'. PR_CONSIDERADAS = con respuesta;
    SIN_RESPUESTA = entrantes sin ninguna.
    A CONFIRMAR que el autor interno se distingue con PROPIO y que los mensajes cortos que deja el
    operador al agendar o revisar ("Agenda", "Revision") cuentan como respuesta.
  - Resolución (sobre los CERRADOS no cancelados): horas corridas desde la creación hasta el cierre.
  - Promedios con un decimal; NULL si no hay tickets considerados.
  - FILA = 'GRUPO': una por combinación de las dimensiones pedidas (las no pedidas vienen NULL),
    ordenadas por cliente y mes. Con 'mes', ABIERTOS es al fin de cada mes y solo vienen los meses
    con algún entrante o cerrado (con 'cliente' y 'mes', los de ese cliente).
  - FILA = 'TOTAL' (siempre, al final porque se acumula de los grupos): ABIERTOS al fin del período.
  - No modifica datos.
*/
  RESULTADO = 0; COD_ERROR = 'INVALIDO'; ENTIDAD = NULL; FILA = NULL;
  SELECT S.PERFIL FROM PRV_MCP_SESION S INTO :V_PERFIL;
  IF (ROW_COUNT = 0) THEN
  BEGIN COD_ERROR = 'NO_AUTORIZADO'; MENSAJE_ERROR = 'La sesión no tiene un usuario válido o el usuario está dado de baja'; SUSPEND; EXIT; END
  IF (V_PERFIL = 2) THEN
  BEGIN COD_ERROR = 'SIN_ACCESO'; MENSAJE_ERROR = 'Un usuario de cliente no puede ver métricas de tickets'; SUSPEND; EXIT; END
  IF (P_DESDE IS NULL OR P_HASTA IS NULL) THEN
  BEGIN MENSAJE_ERROR = 'Falta el período (desde y hasta)'; SUSPEND; EXIT; END
  IF (P_DESDE > P_HASTA) THEN
  BEGIN MENSAJE_ERROR = 'La fecha desde es posterior a la fecha hasta'; SUSPEND; EXIT; END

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
    IF (V_DIM NOT IN ('cliente', 'mes')) THEN
    BEGIN MENSAJE_ERROR = 'Dimensión inválida: ' || V_DIM || '. Valores: cliente, mes'; SUSPEND; EXIT; END
    IF (POSITION(',' || V_DIM || ',' IN V_VISTAS) > 0) THEN
    BEGIN MENSAJE_ERROR = 'Dimensión repetida: ' || V_DIM; SUSPEND; EXIT; END
    V_VISTAS = V_VISTAS || V_DIM || ',';
    IF (V_DIM = 'cliente') THEN D_CLI = 1;
    ELSE D_MES = 1;
  END

  IF (P_COD_CLIENTE IS NOT NULL) THEN
  BEGIN
    V_EXISTE = 0;
    SELECT 1 FROM CLIENTES C WHERE C.COD_CLIENTE = :P_COD_CLIENTE INTO :V_EXISTE;
    IF (V_EXISTE = 0) THEN
    BEGIN COD_ERROR = 'NO_ENCONTRADO'; ENTIDAD = 'cliente'; MENSAJE_ERROR = 'No existe el cliente con el código ' || P_COD_CLIENTE; SUSPEND; EXIT; END
  END

  SELECT MAX(IIF(C.MACRO = 'TICKFACT',   C.VALOR_ENTERO, NULL)),
         MAX(IIF(C.MACRO = 'TICKCONFCI', C.VALOR_ENTERO, NULL)),
         MAX(IIF(C.MACRO = 'ESTCANCEL',  C.VALOR_ENTERO, NULL))
  FROM CONFIGURACION_GENERAL C
  WHERE C.MACRO IN ('TICKFACT', 'TICKCONFCI', 'ESTCANCEL')
  INTO :V_FACT, :V_CONF, :V_CANCEL;

  V_CLIENTES = '';
  IF (V_PERFIL = 1) THEN
    SELECT COALESCE(LIST(DISTINCT E.COD_CLIENTE), '')
    FROM EQUIPOS_DESARROLLADORES E
    WHERE E.COD_CLIENTE IS NOT NULL
      AND FN_MCP_ACCESO_CLIENTE(E.COD_CLIENTE) = 1
    INTO :V_CLIENTES;

  V_DESDE = CAST(P_DESDE AS TIMESTAMP);
  V_HASTA = DATEADD(1 DAY TO CAST(P_HASTA AS TIMESTAMP));
  RESULTADO = 1; MENSAJE_ERROR = ''; COD_ERROR = NULL;
  FILA = 'GRUPO';

  FOR
    WITH TK AS (
      /* Un ticket por fila con su primer cierre (C) y su primer cierre cancelado (CC). Solo los
         creados antes del fin del período y no cerrados antes de su inicio. */
      SELECT R.COD_CLIENTE AS COD_CLI, R.FECHA_HORA AS F, X.C, X.CC
      FROM (SELECT D.COD_RECLAMO,
                   MIN(IIF(ER.FINALIZADO = 1 OR D.COD_RESULTADO_RECLAMO IN (:V_FACT, :V_CONF),
                           D.FECHA_ORDEN, NULL)) AS C,
                   MIN(IIF(RR.COD_ESTADO_RECLAMO = :V_CANCEL, D.FECHA_ORDEN, NULL)) AS CC
            FROM DET_RECLAMOS_CLIENTES D
            JOIN RESULTADOS_RECLAMOS RR ON RR.COD_RESULTADO_RECLAMO = D.COD_RESULTADO_RECLAMO
            JOIN ESTADOS_RECLAMOS ER ON ER.COD_ESTADO_RECLAMO = RR.COD_ESTADO_RECLAMO
            GROUP BY D.COD_RECLAMO
            /* El filtro de cierre va acá para que FN_MCP_ACCESO_TICKET se evalúe solo sobre los
               tickets que quedan (unos pocos miles), no sobre todos. */
            HAVING MIN(IIF(ER.FINALIZADO = 1 OR D.COD_RESULTADO_RECLAMO IN (:V_FACT, :V_CONF),
                           D.FECHA_ORDEN, NULL)) IS NULL
                OR MIN(IIF(ER.FINALIZADO = 1 OR D.COD_RESULTADO_RECLAMO IN (:V_FACT, :V_CONF),
                           D.FECHA_ORDEN, NULL)) >= :V_DESDE) X
      JOIN RECLAMOS R ON R.COD_RECLAMO = X.COD_RECLAMO
      WHERE R.FECHA_HORA < :V_HASTA
        AND (:P_COD_CLIENTE IS NULL OR R.COD_CLIENTE = :P_COD_CLIENTE)
        AND (:V_PERFIL = 0 OR (',' || :V_CLIENTES || ',') CONTAINING (',' || R.COD_CLIENTE || ','))
    ),
    EV AS (
      /* E: entrantes del período, con su primera respuesta. */
      SELECT R.COD_CLIENTE AS COD_CLI, CAST(EXTRACT(YEAR FROM R.FECHA_HORA) AS VARCHAR(4)) || '-' || LPAD(CAST(EXTRACT(MONTH FROM R.FECHA_HORA) AS VARCHAR(2)), 2, '0') AS MES,
             0 AS A0, 1 AS ENT, 0 AS CER, 0 AS CAN,
             (SELECT MIN(D.FECHA_ORDEN)
              FROM DET_RECLAMOS_CLIENTES D
              JOIN MENSAJES_CLIENTES M ON M.COD_MENSAJE_CLIENTE = D.COD_MENSAJE_CLIENTE
              JOIN USUARIOS U ON U.COD_USUARIO = M.COD_USUARIO
              LEFT JOIN CAT_MENSAJE CM ON CM.COD_CATEGORIA_MENSAJE = M.COD_CATEGORIA_MENSAJE
              WHERE D.COD_RECLAMO = R.COD_RECLAMO
                AND D.FECHA_ORDEN > R.FECHA_HORA
                AND D.TIPO_HITO IS NULL
                AND COALESCE(M.ELIMINADO, 0) = 0
                AND COALESCE(CM.ES_PRIVADO, 0) = 0
                AND U.PROPIO = 1
                AND NOT (COALESCE(NULLIF(M.MENSAJE_EDITADO, ''), M.MENSAJE) STARTING WITH 'Estado cambiado a')) AS PR,
             R.FECHA_HORA AS F, CAST(NULL AS TIMESTAMP) AS C
      FROM RECLAMOS R
      WHERE R.FECHA_HORA >= :V_DESDE AND R.FECHA_HORA < :V_HASTA
        AND (:P_COD_CLIENTE IS NULL OR R.COD_CLIENTE = :P_COD_CLIENTE)
        AND (:V_PERFIL = 0 OR (',' || :V_CLIENTES || ',') CONTAINING (',' || R.COD_CLIENTE || ','))
      UNION ALL
      /* A0: abiertos al inicio del período (mes nulo: arrancan el acumulado de cada cliente). */
      SELECT T.COD_CLI, CAST(NULL AS VARCHAR(7)), 1, 0, 0, 0,
             CAST(NULL AS TIMESTAMP), CAST(NULL AS TIMESTAMP), CAST(NULL AS TIMESTAMP)
      FROM TK T
      WHERE T.F < :V_DESDE
      UNION ALL
      /* C: cerrados en el período (primer cierre), en el mes del cierre. */
      SELECT T.COD_CLI, CAST(EXTRACT(YEAR FROM T.C) AS VARCHAR(4)) || '-' || LPAD(CAST(EXTRACT(MONTH FROM T.C) AS VARCHAR(2)), 2, '0'), 0, 0, 1, IIF(T.CC = T.C, 1, 0),
             CAST(NULL AS TIMESTAMP), T.F, IIF(T.CC IS DISTINCT FROM T.C, T.C, NULL)
      FROM TK T
      WHERE T.C >= :V_DESDE AND T.C < :V_HASTA
    )
    SELECT IIF(:D_CLI = 1, EV.COD_CLI, NULL) AS G_CLI,
           IIF(:D_MES = 1, EV.MES, NULL) AS G_MES,
           SUM(EV.A0), SUM(EV.ENT), SUM(EV.CER), SUM(EV.CAN),
           SUM(IIF(EV.PR IS NOT NULL, DATEDIFF(MINUTE FROM EV.F TO EV.PR), 0)),
           SUM(IIF(EV.ENT = 1 AND EV.PR IS NOT NULL, 1, 0)),
           SUM(IIF(EV.ENT = 1 AND EV.PR IS NULL, 1, 0)),
           SUM(IIF(EV.C IS NOT NULL, DATEDIFF(MINUTE FROM EV.F TO EV.C), 0)),
           SUM(IIF(EV.C IS NOT NULL, 1, 0))
    FROM EV
    GROUP BY 1, 2
    ORDER BY 1 NULLS FIRST, 2 NULLS FIRST
    INTO :COD_CLIENTE, :MES, :V_A0, :ENTRANTES, :CERRADOS, :CANCELADOS,
         :V_PR_MIN, :PR_CONSIDERADAS, :SIN_RESPUESTA, :V_RES_MIN, :RES_CONSIDERADAS
  DO
  BEGIN
    T_A0 = T_A0 + V_A0; T_ENT = T_ENT + ENTRANTES; T_CER = T_CER + CERRADOS; T_CAN = T_CAN + CANCELADOS;
    T_PR_MIN = T_PR_MIN + V_PR_MIN; T_PR_N = T_PR_N + PR_CONSIDERADAS; T_SIN_R = T_SIN_R + SIN_RESPUESTA;
    T_RES_MIN = T_RES_MIN + V_RES_MIN; T_RES_N = T_RES_N + RES_CONSIDERADAS;

    /* Abiertos corridos por cliente: se reinicia al cambiar de cliente. */
    IF (V_PRIMERO = 1 OR COD_CLIENTE IS DISTINCT FROM V_CLI_ANT) THEN
      V_CORRIDO = 0;
    V_PRIMERO = 0;
    V_CLI_ANT = COD_CLIENTE;
    V_CORRIDO = V_CORRIDO + V_A0 + ENTRANTES - CERRADOS;

    /* Con 'mes', la fila de mes nulo solo trae los abiertos al inicio: no es un grupo. */
    IF (D_CLI + D_MES > 0 AND NOT (D_MES = 1 AND MES IS NULL)) THEN
    BEGIN
      ABIERTOS = V_CORRIDO;
      PR_HORAS_PROM = IIF(PR_CONSIDERADAS > 0, CAST(V_PR_MIN / 60.0 / PR_CONSIDERADAS AS NUMERIC(9,1)), NULL);
      RES_HORAS_PROM = IIF(RES_CONSIDERADAS > 0, CAST(V_RES_MIN / 60.0 / RES_CONSIDERADAS AS NUMERIC(9,1)), NULL);
      CLIENTE = NULL;
      IF (COD_CLIENTE IS NOT NULL) THEN
        SELECT C.NOMBRE FROM CLIENTES C WHERE C.COD_CLIENTE = :COD_CLIENTE INTO :CLIENTE;
      SUSPEND;
    END
  END

  FILA = 'TOTAL';
  COD_CLIENTE = NULL; CLIENTE = NULL; MES = NULL;
  ENTRANTES = T_ENT; CERRADOS = T_CER; CANCELADOS = T_CAN;
  ABIERTOS = T_A0 + T_ENT - T_CER;
  PR_CONSIDERADAS = T_PR_N; SIN_RESPUESTA = T_SIN_R; RES_CONSIDERADAS = T_RES_N;
  PR_HORAS_PROM = IIF(T_PR_N > 0, CAST(T_PR_MIN / 60.0 / T_PR_N AS NUMERIC(9,1)), NULL);
  RES_HORAS_PROM = IIF(T_RES_N > 0, CAST(T_RES_MIN / 60.0 / T_RES_N AS NUMERIC(9,1)), NULL);
  SUSPEND;
END^

SET TERM ; ^
