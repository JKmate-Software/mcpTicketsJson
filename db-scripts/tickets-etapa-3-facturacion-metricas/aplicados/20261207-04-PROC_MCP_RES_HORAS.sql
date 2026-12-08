-- Change: tickets-etapa-3-facturacion-metricas | Task: 2.2 | Base: crear | Por: agente | Aplicado: 2026-12-07
-- Objetivo: resumen de horas por dimensiones (cliente, desarrollador, tipo, artículo, facturable, con ticket, mes) con confiables y dudosas separadas, para resumir_horas (design D2 y D3).
-- Inverso: DROP PROCEDURE PROC_MCP_RES_HORAS;

SET TERM ^ ;

CREATE OR ALTER PROCEDURE PROC_MCP_RES_HORAS (
  P_DESDE             DATE,
  P_HASTA             DATE,
  P_COD_CLIENTE       INTEGER,
  P_COD_DESARROLLADOR INTEGER,
  P_COD_EQUIPO        INTEGER,
  P_COD_RECLAMO       INTEGER,
  P_DIMENSIONES       VARCHAR(200),
  P_UMBRAL_MIN        INTEGER,
  P_LIMITE            INTEGER
)
RETURNS (
  RESULTADO               SMALLINT,
  MENSAJE_ERROR           VARCHAR(255),
  COD_ERROR               VARCHAR(20),
  ENTIDAD                 VARCHAR(30),
  FILA                    VARCHAR(10),
  COD_CLIENTE             INTEGER,
  CLIENTE                 TYPE OF COLUMN CLIENTES.NOMBRE,
  COD_DESARROLLADOR       INTEGER,
  DESARROLLADOR           VARCHAR(100),
  COD_TIPO                INTEGER,
  TIPO                    TYPE OF COLUMN TIPO_ASIGNACION_JK3.NOMBRE,
  COD_ARTICULO            TYPE OF COLUMN TIPO_ASIGNACION_JK3.COD_ARTICULO,
  FACTURABLE              SMALLINT,
  MOTIVO_NO_FACTURABLE    VARCHAR(15),
  CON_TICKET              SMALLINT,
  MES                     VARCHAR(7),
  MIN_CONFIABLES          BIGINT,
  MIN_DUDOSOS             BIGINT,
  REGISTROS               INTEGER,
  REGISTROS_DUDOSOS       INTEGER,
  MIN_FACTURABLES         BIGINT,
  MIN_SIN_ARTICULO        BIGINT,
  MIN_SIN_CLIENTE         BIGINT,
  MIN_SIN_TAREA           BIGINT,
  GRUPOS_FUERA            INTEGER
)
AS
DECLARE VARIABLE V_PERFIL SMALLINT;
DECLARE VARIABLE V_RESTO VARCHAR(200);
DECLARE VARIABLE V_DIM VARCHAR(30);
DECLARE VARIABLE V_POS INTEGER;
DECLARE VARIABLE V_VISTAS VARCHAR(200);
DECLARE VARIABLE D_CLI SMALLINT = 0;
DECLARE VARIABLE D_DES SMALLINT = 0;
DECLARE VARIABLE D_TIP SMALLINT = 0;
DECLARE VARIABLE D_ART SMALLINT = 0;
DECLARE VARIABLE D_FAC SMALLINT = 0;
DECLARE VARIABLE D_TIC SMALLINT = 0;
DECLARE VARIABLE D_MES SMALLINT = 0;
DECLARE VARIABLE V_EQ_EXISTE SMALLINT;
DECLARE VARIABLE V_EQ_CLIENTE INTEGER;
DECLARE VARIABLE V_N INTEGER;
DECLARE VARIABLE F_CONF BIGINT = 0;
DECLARE VARIABLE F_DUD BIGINT = 0;
DECLARE VARIABLE F_GRUPOS INTEGER = 0;
BEGIN
/*
  Nombre: PROC_MCP_RES_HORAS
  Descripcion: PÚBLICA (MCP). Resumen de horas para resumir_horas sobre PRV_MCP_HORAS_BASE (la única
               definición de hora dudosa y del alcance de las horas), agrupado por las dimensiones
               pedidas en una sola pasada.
  Ultima modificacion: 2026-12-07

  Precondiciones:
  - P_UMBRAL_MIN lo pasa el MCP desde MCP_HORAS_DUDOSAS_MAX_HORAS.
  - Cliente, desarrollador y equipo ya resueltos por el MCP dentro del alcance de la sesión
    (PROC_MCP_RESOLVER_NOMBRE). El período ya resuelto (el MCP pone el mes en curso por defecto).
  - P_DIMENSIONES: CSV sin espacios con cero o más de cliente, desarrollador, tipo, articulo,
    facturable, conTicket, mes, sin repetir.

  Postcondiciones:
  - Error (1 fila, RESULTADO = 0): NO_AUTORIZADO sin sesión válida; SIN_ACCESO para el perfil 2;
    INVALIDO por umbral <= 0, fechas invertidas, dimensión desconocida o repetida, o límite < 1;
    NO_ENCONTRADO (ENTIDAD 'equipo') si P_COD_EQUIPO no existe o está dado de baja.
  - Universo: registros de PRV_MCP_HORAS_BASE del período, SIN descansos (ES_DESCANSO = 1 no suma
    en ningún total; A CONFIRMAR con la facturista, design D2), con los filtros de cliente,
    desarrollador, ticket y equipo. Equipo = integrantes de EQUIPOS_DES_INTEGRANTES; si el equipo
    tiene cliente (externo), también limitado a ese cliente.
  - Clasificación (design D2), en orden: sin tarea -> no facturable 'sinTarea'; sin cliente ->
    'sinCliente'; tipo sin COD_ARTICULO -> 'sinArticulo'; resto facturable.
  - Medidas: MIN_CONFIABLES = minutos de los registros no dudosos cerrados; MIN_DUDOSOS = minutos de
    los dudosos cerrados; un reloj sin detener suma 0 minutos y cuenta en REGISTROS_DUDOSOS (mismo
    criterio que PROC_MCP_LIST_HORAS). Las dudosas nunca se suman a las confiables.
  - FILA = 'TOTAL' (siempre, primero): totales del universo y desglose de MIN_CONFIABLES en
    MIN_FACTURABLES, MIN_SIN_ARTICULO, MIN_SIN_CLIENTE y MIN_SIN_TAREA.
  - FILA = 'GRUPO': una por combinación de las dimensiones pedidas (las no pedidas vienen NULL y no
    parten el grupo; 'facturable' agrupa por FACTURABLE y MOTIVO_NO_FACTURABLE), ordenadas por
    MIN_CONFIABLES desc. Sin dimensiones no hay filas GRUPO. MES = 'AAAA-MM' de HORARIO_INICIO.
  - Con P_LIMITE: solo los primeros P_LIMITE grupos, y una fila FILA = 'FUERA' con GRUPOS_FUERA,
    MIN_CONFIABLES y MIN_DUDOSOS de los que quedaron afuera (0 si ninguno). La suma de los GRUPO
    más FUERA es igual a TOTAL.
  - No modifica datos.
*/
  RESULTADO = 0; COD_ERROR = 'INVALIDO'; ENTIDAD = NULL; FILA = NULL;
  SELECT S.PERFIL FROM PRV_MCP_SESION S INTO :V_PERFIL;
  IF (ROW_COUNT = 0) THEN
  BEGIN COD_ERROR = 'NO_AUTORIZADO'; MENSAJE_ERROR = 'La sesión no tiene un usuario válido o el usuario está dado de baja'; SUSPEND; EXIT; END
  IF (V_PERFIL = 2) THEN
  BEGIN COD_ERROR = 'SIN_ACCESO'; MENSAJE_ERROR = 'Un usuario de cliente no puede ver horas registradas'; SUSPEND; EXIT; END
  IF (P_UMBRAL_MIN IS NULL OR P_UMBRAL_MIN <= 0) THEN
  BEGIN MENSAJE_ERROR = 'El umbral de horas dudosas debe ser positivo'; SUSPEND; EXIT; END
  IF (P_DESDE IS NOT NULL AND P_HASTA IS NOT NULL AND P_DESDE > P_HASTA) THEN
  BEGIN MENSAJE_ERROR = 'La fecha desde es posterior a la fecha hasta'; SUSPEND; EXIT; END
  IF (P_LIMITE IS NOT NULL AND P_LIMITE < 1) THEN
  BEGIN MENSAJE_ERROR = 'El límite debe ser un entero positivo'; SUSPEND; EXIT; END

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
    IF (V_DIM NOT IN ('cliente', 'desarrollador', 'tipo', 'articulo', 'facturable', 'conTicket', 'mes')) THEN
    BEGIN
      MENSAJE_ERROR = 'Dimensión inválida: ' || V_DIM || '. Valores: cliente, desarrollador, tipo, articulo, facturable, conTicket, mes';
      SUSPEND; EXIT;
    END
    IF (POSITION(',' || V_DIM || ',' IN V_VISTAS) > 0) THEN
    BEGIN MENSAJE_ERROR = 'Dimensión repetida: ' || V_DIM; SUSPEND; EXIT; END
    V_VISTAS = V_VISTAS || V_DIM || ',';
    IF (V_DIM = 'cliente') THEN D_CLI = 1;
    ELSE IF (V_DIM = 'desarrollador') THEN D_DES = 1;
    ELSE IF (V_DIM = 'tipo') THEN D_TIP = 1;
    ELSE IF (V_DIM = 'articulo') THEN D_ART = 1;
    ELSE IF (V_DIM = 'facturable') THEN D_FAC = 1;
    ELSE IF (V_DIM = 'conTicket') THEN D_TIC = 1;
    ELSE D_MES = 1;
  END

  IF (P_COD_EQUIPO IS NOT NULL) THEN
  BEGIN
    V_EQ_EXISTE = 0;
    SELECT 1, E.COD_CLIENTE FROM EQUIPOS_DESARROLLADORES E
    WHERE E.COD_EQUIPO_DES = :P_COD_EQUIPO AND E.FECHA_BAJA IS NULL
    INTO :V_EQ_EXISTE, :V_EQ_CLIENTE;
    IF (V_EQ_EXISTE = 0) THEN
    BEGIN COD_ERROR = 'NO_ENCONTRADO'; ENTIDAD = 'equipo'; MENSAJE_ERROR = 'No existe un equipo activo con el código ' || P_COD_EQUIPO; SUSPEND; EXIT; END
  END

  RESULTADO = 1; MENSAJE_ERROR = ''; COD_ERROR = NULL;

  /* Fila TOTAL. */
  FILA = 'TOTAL';
  SELECT COALESCE(SUM(X.M_CONF), 0), COALESCE(SUM(X.M_DUD), 0), COUNT(*), COALESCE(SUM(X.ES_DUDOSA), 0),
         COALESCE(SUM(IIF(X.MOTIVO IS NULL, X.M_CONF, 0)), 0),
         COALESCE(SUM(IIF(X.MOTIVO = 'sinArticulo', X.M_CONF, 0)), 0),
         COALESCE(SUM(IIF(X.MOTIVO = 'sinCliente', X.M_CONF, 0)), 0),
         COALESCE(SUM(IIF(X.MOTIVO = 'sinTarea', X.M_CONF, 0)), 0)
  FROM (
    SELECT IIF(H.ES_DUDOSA = 0, COALESCE(H.DURACION_MIN, 0), 0) AS M_CONF,
           IIF(H.ES_DUDOSA = 1, COALESCE(H.DURACION_MIN, 0), 0) AS M_DUD,
           H.ES_DUDOSA,
           CAST(CASE WHEN H.COD_ASIGNACION_JK3 IS NULL THEN 'sinTarea'
                     WHEN H.COD_CLIENTE IS NULL THEN 'sinCliente'
                     WHEN H.COD_ARTICULO IS NULL THEN 'sinArticulo' END AS VARCHAR(15)) AS MOTIVO
    FROM PRV_MCP_HORAS_BASE(:P_DESDE, :P_HASTA, :P_UMBRAL_MIN) H
    WHERE H.ES_DESCANSO = 0
      AND (:P_COD_CLIENTE IS NULL OR H.COD_CLIENTE = :P_COD_CLIENTE)
      AND (:P_COD_DESARROLLADOR IS NULL OR H.COD_DESARROLLADOR = :P_COD_DESARROLLADOR)
      AND (:P_COD_RECLAMO IS NULL OR H.COD_RECLAMO = :P_COD_RECLAMO)
      AND (:P_COD_EQUIPO IS NULL
           OR (EXISTS (SELECT 1 FROM EQUIPOS_DES_INTEGRANTES I
                       WHERE I.COD_EQUIPO_DES = :P_COD_EQUIPO AND I.COD_DESARROLLADOR = H.COD_DESARROLLADOR)
               AND (:V_EQ_CLIENTE IS NULL OR H.COD_CLIENTE = :V_EQ_CLIENTE)))
  ) X
  INTO :MIN_CONFIABLES, :MIN_DUDOSOS, :REGISTROS, :REGISTROS_DUDOSOS,
       :MIN_FACTURABLES, :MIN_SIN_ARTICULO, :MIN_SIN_CLIENTE, :MIN_SIN_TAREA;
  SUSPEND;

  IF (D_CLI + D_DES + D_TIP + D_ART + D_FAC + D_TIC + D_MES = 0) THEN
    EXIT;

  /* Filas GRUPO (y FUERA con P_LIMITE). */
  MIN_FACTURABLES = NULL; MIN_SIN_ARTICULO = NULL; MIN_SIN_CLIENTE = NULL; MIN_SIN_TAREA = NULL;
  V_N = 0;
  FOR
    SELECT X.C_CLI, MAX(X.N_CLI), X.C_DES, MAX(X.N_DES), X.C_TIP, MAX(X.N_TIP), X.C_ART,
           X.FAC, X.MOTIVO, X.TIC, X.MES,
           SUM(X.M_CONF), SUM(X.M_DUD), COUNT(*), SUM(X.ES_DUDOSA)
    FROM (
      SELECT IIF(:D_CLI = 1, H.COD_CLIENTE, NULL) AS C_CLI,
             IIF(:D_CLI = 1, H.CLIENTE, NULL) AS N_CLI,
             IIF(:D_DES = 1, H.COD_DESARROLLADOR, NULL) AS C_DES,
             IIF(:D_DES = 1, H.DESARROLLADOR, NULL) AS N_DES,
             IIF(:D_TIP = 1, H.COD_TIPO_ASIGNACION_JK3, NULL) AS C_TIP,
             IIF(:D_TIP = 1, H.TIPO_ASIGNACION, NULL) AS N_TIP,
             IIF(:D_ART = 1, H.COD_ARTICULO, NULL) AS C_ART,
             IIF(:D_FAC = 1,
                 IIF(H.COD_ASIGNACION_JK3 IS NULL OR H.COD_CLIENTE IS NULL OR H.COD_ARTICULO IS NULL, 0, 1),
                 NULL) AS FAC,
             IIF(:D_FAC = 1,
                 CAST(CASE WHEN H.COD_ASIGNACION_JK3 IS NULL THEN 'sinTarea'
                           WHEN H.COD_CLIENTE IS NULL THEN 'sinCliente'
                           WHEN H.COD_ARTICULO IS NULL THEN 'sinArticulo' END AS VARCHAR(15)),
                 NULL) AS MOTIVO,
             IIF(:D_TIC = 1, IIF(H.COD_RECLAMO IS NULL, 0, 1), NULL) AS TIC,
             IIF(:D_MES = 1,
                 CAST(EXTRACT(YEAR FROM H.HORARIO_INICIO) AS VARCHAR(4)) || '-' || LPAD(CAST(EXTRACT(MONTH FROM H.HORARIO_INICIO) AS VARCHAR(2)), 2, '0'),
                 NULL) AS MES,
             IIF(H.ES_DUDOSA = 0, COALESCE(H.DURACION_MIN, 0), 0) AS M_CONF,
             IIF(H.ES_DUDOSA = 1, COALESCE(H.DURACION_MIN, 0), 0) AS M_DUD,
             H.ES_DUDOSA
      FROM PRV_MCP_HORAS_BASE(:P_DESDE, :P_HASTA, :P_UMBRAL_MIN) H
      WHERE H.ES_DESCANSO = 0
        AND (:P_COD_CLIENTE IS NULL OR H.COD_CLIENTE = :P_COD_CLIENTE)
        AND (:P_COD_DESARROLLADOR IS NULL OR H.COD_DESARROLLADOR = :P_COD_DESARROLLADOR)
        AND (:P_COD_RECLAMO IS NULL OR H.COD_RECLAMO = :P_COD_RECLAMO)
        AND (:P_COD_EQUIPO IS NULL
             OR (EXISTS (SELECT 1 FROM EQUIPOS_DES_INTEGRANTES I
                         WHERE I.COD_EQUIPO_DES = :P_COD_EQUIPO AND I.COD_DESARROLLADOR = H.COD_DESARROLLADOR)
                 AND (:V_EQ_CLIENTE IS NULL OR H.COD_CLIENTE = :V_EQ_CLIENTE)))
    ) X
    GROUP BY X.C_CLI, X.C_DES, X.C_TIP, X.C_ART, X.FAC, X.MOTIVO, X.TIC, X.MES
    ORDER BY 12 DESC, 13 DESC, X.MES, 2, 4, 6, X.C_ART
    INTO :COD_CLIENTE, :CLIENTE, :COD_DESARROLLADOR, :DESARROLLADOR, :COD_TIPO, :TIPO, :COD_ARTICULO,
         :FACTURABLE, :MOTIVO_NO_FACTURABLE, :CON_TICKET, :MES,
         :MIN_CONFIABLES, :MIN_DUDOSOS, :REGISTROS, :REGISTROS_DUDOSOS
  DO
  BEGIN
    V_N = V_N + 1;
    IF (P_LIMITE IS NULL OR V_N <= P_LIMITE) THEN
    BEGIN
      FILA = 'GRUPO';
      SUSPEND;
    END
    ELSE
    BEGIN
      F_GRUPOS = F_GRUPOS + 1;
      F_CONF = F_CONF + MIN_CONFIABLES;
      F_DUD = F_DUD + MIN_DUDOSOS;
    END
  END

  IF (P_LIMITE IS NOT NULL) THEN
  BEGIN
    FILA = 'FUERA';
    COD_CLIENTE = NULL; CLIENTE = NULL; COD_DESARROLLADOR = NULL; DESARROLLADOR = NULL;
    COD_TIPO = NULL; TIPO = NULL; COD_ARTICULO = NULL; FACTURABLE = NULL; MOTIVO_NO_FACTURABLE = NULL;
    CON_TICKET = NULL; MES = NULL; REGISTROS = NULL; REGISTROS_DUDOSOS = NULL;
    GRUPOS_FUERA = F_GRUPOS; MIN_CONFIABLES = F_CONF; MIN_DUDOSOS = F_DUD;
    SUSPEND;
  END
END^

SET TERM ; ^
