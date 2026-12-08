-- Change: tickets-etapa-2-administradora | Task: 3.3 | Base: crear | Por: agente | Aplicado: 2026-12-07
-- Objetivo: presupuestos por situación (pendientes, aprobados sin factura, excedidos) con antigüedad, contacto y horas reales, para listar_presupuestos (design D4, spec presupuestos-facturacion).
-- Inverso: DROP PROCEDURE PROC_MCP_LIST_PRESUPUESTOS;
--
-- A CONFIRMAR con la facturista (tarea 6.4): las horas presupuestadas son la suma de
-- DET_COMPROBANTES.CANTIDAD de los ítems del presupuesto (hoy todos tienen un solo ítem
-- "Desarrollo de software" con CANTIDAD = horas). Si un presupuesto incluyera ítems que no son
-- horas, el exceso saldría mal.

SET TERM ^ ;

CREATE OR ALTER PROCEDURE PROC_MCP_LIST_PRESUPUESTOS (
  P_SITUACION        VARCHAR(20),
  P_COD_CLIENTE      INTEGER,
  P_COD_RECLAMO      INTEGER,
  P_ANTIGUEDAD_MIN   INTEGER,
  P_INCLUIR_HORAS    SMALLINT,
  P_UMBRAL_HORAS_MIN INTEGER,
  P_LIMITE           INTEGER,
  P_DESPLAZAMIENTO   INTEGER
)
RETURNS (
  RESULTADO            SMALLINT,
  MENSAJE_ERROR        VARCHAR(255),
  COD_ERROR            VARCHAR(20),
  ENTIDAD              VARCHAR(30),
  TOTAL                INTEGER,
  COD_RECLAMO          INTEGER,
  TITULO               VARCHAR(200),
  COD_CLIENTE          INTEGER,
  CLIENTE              VARCHAR(100),
  CONTACTO             VARCHAR(100),
  NRO_COMPROBANTE      VARCHAR(15),
  FECHA                DATE,
  ESTADO               VARCHAR(10),
  IMPORTE              NUMERIC(18,3),
  FECHA_HORA_APROBO    TIMESTAMP,
  ANTIGUEDAD_DIAS      INTEGER,
  HORAS_PRESUPUESTADAS NUMERIC(18,3),
  MIN_CONFIABLES       INTEGER,
  MIN_DUDOSOS          INTEGER,
  EXCESO_HORAS         NUMERIC(18,2),
  EXCESO_PORCENTAJE    NUMERIC(9,1)
)
AS
DECLARE VARIABLE V_PERFIL     SMALLINT;
DECLARE VARIABLE V_CON_HORAS  SMALLINT;
DECLARE VARIABLE V_COD_TIPO_OT INTEGER;
BEGIN
/*
  Nombre: PROC_MCP_LIST_PRESUPUESTOS
  Descripcion: PÚBLICA (MCP). Presupuestos de los tickets según lo que falta hacer con ellos, para
               listar_presupuestos. PROC_MCP_LIST_PRESUP_TICKET sigue siendo el de un solo ticket
               (obtener_contexto_ticket).
  Ultima modificacion: 2026-12-06

  Precondiciones:
  - Cliente ya resuelto a código por el MCP (resolver_nombre).
  - P_UMBRAL_HORAS_MIN > 0 (minutos): lo pasa el MCP desde MCP_HORAS_DUDOSAS_MAX_HORAS. Es
    obligatorio con P_SITUACION = 'excedidos' o P_INCLUIR_HORAS = 1.

  Postcondiciones:
  - Error (1 fila, RESULTADO = 0): NO_AUTORIZADO sin sesión válida; SIN_ACCESO con perfil 2
    (usuario de cliente: presupuestos todavía no habilitados); INVALIDO por situación ausente o
    desconocida, antigüedad mínima negativa, límite fuera de 1..100, desplazamiento negativo o
    umbral de horas ausente o menor que 1 cuando hacen falta las horas.
  - Presupuesto = comprobante de tipo 'Presupuesto' no anulado vinculado a un ticket
    (RECLAMOS_COMPROBANTES), el mismo criterio que PROC_MCP_LIST_PRESUP_TICKET. Solo los de
    tickets del alcance de la sesión: ticket, cliente y contacto salen de PRV_MCP_TICKETS_BASE.
  - Situaciones:
      pendientes          APROBADO IS NULL; antigüedad desde COMPROBANTES.FECHA.
      aprobadosSinFactura APROBADO = 1 y el ticket sin comprobante 'Factura' vinculado; las
                          órdenes de trabajo (tipo de la macro TPORDNTRAB) no cuentan como
                          factura, igual que en PRV_CERRAR_RECLAMO. Antigüedad desde
                          FECHA_HORA_APROBO (si es nula, desde la fecha del comprobante).
      excedidos           APROBADO = 1, horas presupuestadas > 0 y horas confiables mayores que
                          las presupuestadas. Antigüedad como en aprobadosSinFactura.
  - ANTIGUEDAD_DIAS >= P_ANTIGUEDAD_MIN cuando tiene valor.
  - Horas (solo con excedidos o P_INCLUIR_HORAS = 1; si no, NULL): HORAS_PRESUPUESTADAS = suma de
    DET_COMPROBANTES.CANTIDAD (A CONFIRMAR); MIN_CONFIABLES y MIN_DUDOSOS = minutos de los
    registros cerrados de las tareas del ticket, de PRV_MCP_HORAS_BASE (única definición de hora
    dudosa), con el mismo criterio que PROC_MCP_LIST_HORAS. EXCESO_HORAS = confiables -
    presupuestadas; EXCESO_PORCENTAJE = exceso / presupuestadas * 100, con un decimal (NULL si
    las presupuestadas son 0 o nulas). Si un ticket tiene varios presupuestos aprobados, cada uno
    trae las horas de todo el ticket.
  - Orden: ANTIGUEDAD_DIAS desc; en excedidos, EXCESO_PORCENTAJE desc. Desempate: COD_RECLAMO,
    NRO_COMPROBANTE. TOTAL = presupuestos que cumplen los filtros (sin paginar).
  - PRV_MCP_HORAS_BASE se recorre una sola vez (rama del UNION ALL agrupada por ticket): un
    LEFT JOIN contra su agregado la reejecutaría por cada presupuesto (medido: 13 s contra 0,1 s).
    Sin horas, se le pasa un P_DESDE imposible para que no lea ningún registro.
  - No modifica datos.
*/
  RESULTADO = 0; COD_ERROR = 'INVALIDO'; ENTIDAD = NULL;
  SELECT S.PERFIL FROM PRV_MCP_SESION S INTO :V_PERFIL;
  IF (ROW_COUNT = 0) THEN
  BEGIN COD_ERROR = 'NO_AUTORIZADO'; MENSAJE_ERROR = 'La sesión no tiene un usuario válido o el usuario está dado de baja'; SUSPEND; EXIT; END
  IF (V_PERFIL = 2) THEN
  BEGIN COD_ERROR = 'SIN_ACCESO'; MENSAJE_ERROR = 'Los presupuestos todavía no están habilitados para usuarios de cliente'; SUSPEND; EXIT; END
  IF (P_SITUACION IS NULL OR P_SITUACION NOT IN ('pendientes', 'aprobadosSinFactura', 'excedidos')) THEN
  BEGIN MENSAJE_ERROR = 'Situación inválida. Valores: pendientes, aprobadosSinFactura, excedidos'; SUSPEND; EXIT; END
  IF (P_ANTIGUEDAD_MIN IS NOT NULL AND P_ANTIGUEDAD_MIN < 0) THEN
  BEGIN MENSAJE_ERROR = 'La antigüedad mínima no puede ser negativa'; SUSPEND; EXIT; END
  IF (P_LIMITE IS NULL OR P_LIMITE < 1 OR P_LIMITE > 100 OR COALESCE(P_DESPLAZAMIENTO, -1) < 0) THEN
  BEGIN MENSAJE_ERROR = 'Límite entre 1 y 100 y desplazamiento >= 0'; SUSPEND; EXIT; END
  V_CON_HORAS = IIF(P_SITUACION = 'excedidos' OR COALESCE(P_INCLUIR_HORAS, 0) = 1, 1, 0);
  IF (V_CON_HORAS = 1 AND (P_UMBRAL_HORAS_MIN IS NULL OR P_UMBRAL_HORAS_MIN < 1)) THEN
  BEGIN MENSAJE_ERROR = 'Falta el umbral de horas dudosas (minutos, mayor que 0)'; SUSPEND; EXIT; END

  SELECT CAST(C.VALOR_NUMERICO AS INTEGER) FROM CONFIGURACION_GENERAL C WHERE C.MACRO = 'TPORDNTRAB'
  INTO :V_COD_TIPO_OT;

  COD_ERROR = NULL;
  FOR
    SELECT COUNT(*) OVER (), W.COD_RECLAMO, W.TITULO, W.COD_CLIENTE, W.CLIENTE, W.CONTACTO,
           W.NRO_COMPROBANTE, W.FECHA, W.ESTADO, W.IMPORTE, W.FECHA_HORA_APROBO, W.ANTIG,
           IIF(:V_CON_HORAS = 1, W.PRESUP_HS, NULL),
           IIF(:V_CON_HORAS = 1, W.MIN_CONF, NULL),
           IIF(:V_CON_HORAS = 1, W.MIN_DUD, NULL),
           IIF(:V_CON_HORAS = 1, W.EXC_HS, NULL),
           IIF(:V_CON_HORAS = 1, W.EXC_PORC, NULL)
    FROM (
      SELECT P.*,
             IIF(P.PRESUP_HS > 0, CAST(CAST(P.MIN_CONF AS NUMERIC(18,4)) / 60 - P.PRESUP_HS AS NUMERIC(18,2)), NULL) AS EXC_HS,
             IIF(P.PRESUP_HS > 0,
                 CAST((CAST(P.MIN_CONF AS NUMERIC(18,4)) / 60 - P.PRESUP_HS) * 100 / P.PRESUP_HS AS NUMERIC(9,1)), NULL) AS EXC_PORC
      FROM (
        SELECT U.COD_TALONARIO, U.NRO_COMPROBANTE,
               MAX(U.COD_RECLAMO) AS COD_RECLAMO, MAX(U.TITULO) AS TITULO,
               MAX(U.COD_CLIENTE) AS COD_CLIENTE, MAX(U.CLIENTE) AS CLIENTE, MAX(U.CONTACTO) AS CONTACTO,
               MAX(U.FECHA) AS FECHA, MAX(U.ESTADO) AS ESTADO, MAX(U.IMPORTE) AS IMPORTE,
               MAX(U.FECHA_HORA_APROBO) AS FECHA_HORA_APROBO, MAX(U.ANTIG) AS ANTIG,
               MAX(U.TIENE_FACTURA) AS TIENE_FACTURA, MAX(U.PRESUP_HS) AS PRESUP_HS,
               CAST(SUM(U.MIN_CONF) AS INTEGER) AS MIN_CONF, CAST(SUM(U.MIN_DUD) AS INTEGER) AS MIN_DUD
        FROM (
          /* Presupuestos del alcance de la sesión, con los datos del ticket. */
          SELECT 1 AS EN_ALCANCE, RC.COD_TALONARIO, RC.NRO_COMPROBANTE,
                 B.COD_RECLAMO, B.TITULO, B.COD_CLIENTE, B.CLIENTE, B.CONTACTO,
                 C.FECHA, DECODE(RC.APROBADO, 1, 'APROBADO', 0, 'RECHAZADO', 'PENDIENTE') AS ESTADO,
                 C.TOTAL AS IMPORTE, RC.FECHA_HORA_APROBO,
                 IIF(:P_SITUACION = 'pendientes',
                     DATEDIFF(DAY FROM C.FECHA TO CURRENT_DATE),
                     DATEDIFF(DAY FROM COALESCE(CAST(RC.FECHA_HORA_APROBO AS DATE), C.FECHA) TO CURRENT_DATE)) AS ANTIG,
                 IIF(EXISTS (
                       SELECT 1
                       FROM RECLAMOS_COMPROBANTES RF
                       JOIN COMPROBANTES CF ON CF.COD_TALONARIO = RF.COD_TALONARIO AND CF.NRO_COMPROBANTE = RF.NRO_COMPROBANTE
                       JOIN TIPOS_COMPROBANTES TF ON TF.COD_TIPO_COMPROBANTE = CF.COD_TIPO_COMPROBANTE
                       WHERE RF.COD_RECLAMO = RC.COD_RECLAMO
                         AND TF.TIPO_COMPROBANTE = 'Factura'
                         AND CF.COD_TIPO_COMPROBANTE <> COALESCE(:V_COD_TIPO_OT, -1)), 1, 0) AS TIENE_FACTURA,
                 (SELECT SUM(DC.CANTIDAD)
                  FROM DET_COMPROBANTES DC
                  WHERE DC.COD_TALONARIO = RC.COD_TALONARIO AND DC.NRO_COMPROBANTE = RC.NRO_COMPROBANTE) AS PRESUP_HS,
                 CAST(0 AS BIGINT) AS MIN_CONF, CAST(0 AS BIGINT) AS MIN_DUD
          FROM RECLAMOS_COMPROBANTES RC
          JOIN COMPROBANTES C ON C.COD_TALONARIO = RC.COD_TALONARIO AND C.NRO_COMPROBANTE = RC.NRO_COMPROBANTE
          JOIN TIPOS_COMPROBANTES TC ON TC.COD_TIPO_COMPROBANTE = C.COD_TIPO_COMPROBANTE
          LEFT JOIN PRV_MCP_TICKETS_BASE(RC.COD_RECLAMO, NULL, NULL, NULL, NULL, 0, NULL, NULL, NULL, NULL) B
            ON B.COD_RECLAMO = RC.COD_RECLAMO
          WHERE TC.TIPO_COMPROBANTE = 'Presupuesto'
            AND COALESCE(C.ANULADO, 0) = 0
            AND B.COD_RECLAMO IS NOT NULL
            AND (:P_COD_RECLAMO IS NULL OR RC.COD_RECLAMO = :P_COD_RECLAMO)
            AND (:P_COD_CLIENTE IS NULL OR B.COD_CLIENTE = :P_COD_CLIENTE)
            AND ((:P_SITUACION = 'pendientes' AND RC.APROBADO IS NULL)
                 OR (:P_SITUACION <> 'pendientes' AND RC.APROBADO = 1))
          UNION ALL
          /* Minutos por ticket, en una sola pasada por PRV_MCP_HORAS_BASE. */
          SELECT 0, RC.COD_TALONARIO, RC.NRO_COMPROBANTE,
                 NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,
                 HB.MIN_CONF, HB.MIN_DUD
          FROM (
            SELECT H.COD_RECLAMO,
                   CAST(COALESCE(SUM(IIF(H.ES_DUDOSA = 0, H.DURACION_MIN, 0)), 0) AS BIGINT) AS MIN_CONF,
                   CAST(COALESCE(SUM(IIF(H.ES_DUDOSA = 1, H.DURACION_MIN, 0)), 0) AS BIGINT) AS MIN_DUD
            FROM PRV_MCP_HORAS_BASE(IIF(:V_CON_HORAS = 1, NULL, DATE '9999-12-31'), NULL, :P_UMBRAL_HORAS_MIN) H
            WHERE H.COD_RECLAMO IS NOT NULL
            GROUP BY H.COD_RECLAMO
          ) HB
          JOIN RECLAMOS_COMPROBANTES RC ON RC.COD_RECLAMO = HB.COD_RECLAMO
        ) U
        GROUP BY U.COD_TALONARIO, U.NRO_COMPROBANTE
        HAVING MAX(U.EN_ALCANCE) = 1
      ) P
    ) W
    WHERE (:P_ANTIGUEDAD_MIN IS NULL OR W.ANTIG >= :P_ANTIGUEDAD_MIN)
      AND (:P_SITUACION <> 'aprobadosSinFactura' OR W.TIENE_FACTURA = 0)
      AND (:P_SITUACION <> 'excedidos' OR (W.PRESUP_HS > 0 AND W.EXC_HS > 0))
    ORDER BY
      CASE WHEN :P_SITUACION = 'excedidos' THEN W.EXC_PORC END DESC,
      W.ANTIG DESC, W.COD_RECLAMO, W.NRO_COMPROBANTE
    OFFSET :P_DESPLAZAMIENTO ROWS FETCH NEXT :P_LIMITE ROWS ONLY
    INTO :TOTAL, :COD_RECLAMO, :TITULO, :COD_CLIENTE, :CLIENTE, :CONTACTO,
         :NRO_COMPROBANTE, :FECHA, :ESTADO, :IMPORTE, :FECHA_HORA_APROBO, :ANTIGUEDAD_DIAS,
         :HORAS_PRESUPUESTADAS, :MIN_CONFIABLES, :MIN_DUDOSOS, :EXCESO_HORAS, :EXCESO_PORCENTAJE
  DO
  BEGIN
    RESULTADO = 1; MENSAJE_ERROR = '';
    SUSPEND;
  END
END^

SET TERM ; ^
