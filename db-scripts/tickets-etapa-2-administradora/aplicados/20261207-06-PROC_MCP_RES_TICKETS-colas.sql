-- Change: tickets-etapa-2-administradora | Task: 3.2 | Base: crear | Por: agente | Aplicado: 2026-12-07
-- Objetivo: sumar a PROC_MCP_RES_TICKETS las dimensiones COLA y PROXIMA_ACCION_DE con su antigüedad promedio, los tickets más antiguos de cada cola y los filtros nuevos, en una sola pasada (design D2, spec listado-tickets).
-- Inverso: ver rollback/06-PROC_MCP_RES_TICKETS-colas-rollback.sql

SET TERM ^ ;

CREATE OR ALTER PROCEDURE PROC_MCP_RES_TICKETS (
  P_DIMENSION           VARCHAR(20),
  P_ESTADOS             VARCHAR(500),
  P_SOLO_ABIERTOS       SMALLINT,
  P_PRIORIDADES         VARCHAR(200),
  P_SISTEMA             VARCHAR(7),
  P_COD_USUARIO_ASIG    INTEGER,
  P_AGENDADO_A          INTEGER,
  P_COD_CLIENTE         INTEGER,
  P_DIAS_SIN_MOVIMIENTO INTEGER,
  P_CREADO_DESDE        DATE,
  P_CREADO_HASTA        DATE,
  P_TEXTO               VARCHAR(100),
  P_BUSCAR_EN_MENSAJES  SMALLINT,
  P_COLAS               VARCHAR(250) = NULL,
  P_PROXIMA_ACCION_DE   VARCHAR(7)   = NULL,
  P_UMBRAL_PRESUP_DIAS  INTEGER      = NULL
)
RETURNS (
  RESULTADO           SMALLINT,
  MENSAJE_ERROR       VARCHAR(255),
  COD_ERROR           VARCHAR(20),
  ENTIDAD             VARCHAR(30),
  TOTAL               INTEGER,
  CLAVE_ID            INTEGER,
  CLAVE               VARCHAR(100),
  CANTIDAD            INTEGER,
  FILA                VARCHAR(7),
  ANTIGUEDAD_PROMEDIO NUMERIC(9,1),
  COD_RECLAMO         INTEGER,
  TITULO              VARCHAR(200),
  COD_CLIENTE         INTEGER,
  CLIENTE             VARCHAR(100),
  COD_USUARIO_ASIG    INTEGER,
  USUARIO_ASIG        VARCHAR(50),
  ANTIGUEDAD          INTEGER
)
AS
DECLARE VARIABLE V_PERFIL SMALLINT;
DECLARE VARIABLE V_RESTO  VARCHAR(260);
DECLARE VARIABLE V_POS    INTEGER;
DECLARE VARIABLE V_COLA   VARCHAR(250);
DECLARE VARIABLE V_RN     INTEGER;
DECLARE VARIABLE V_PROM   NUMERIC(18,4);
DECLARE VARIABLE V_COD_RECLAMO INTEGER;
DECLARE VARIABLE V_TITULO VARCHAR(200);
DECLARE VARIABLE V_COD_CLIENTE INTEGER;
DECLARE VARIABLE V_CLIENTE VARCHAR(100);
DECLARE VARIABLE V_COD_USUARIO_ASIG INTEGER;
DECLARE VARIABLE V_USUARIO_ASIG VARCHAR(50);
DECLARE VARIABLE V_DIAS   INTEGER;
BEGIN
/*
  Nombre: PROC_MCP_RES_TICKETS
  Descripcion: PÚBLICA (MCP). Cantidad de tickets agrupada por una dimensión, con los mismos
               filtros y el mismo alcance que PROC_MCP_LIST_TICKETS. Reemplaza a
               PROC_LIST_RESUMEN_TICKETS_AG (design D12 de la etapa 1). Desde la etapa 2 agrupa
               también por COLA y por PROXIMA_ACCION_DE, con su antigüedad promedio, y devuelve los
               tickets más antiguos de cada cola (design D2).
  Ultima modificacion: 2026-12-06

  Precondiciones:
  - P_COLAS es CSV de claves de cola sin espacios; P_UMBRAL_PRESUP_DIAS lo pasa el MCP desde
    MCP_PRESUP_SIN_RESPUESTA_DIAS. Los tres parámetros nuevos tienen DEFAULT NULL para que los
    llamados de la etapa 1 sigan funcionando.

  Postcondiciones:
  - Error (1 fila, RESULTADO = 0): NO_AUTORIZADO sin sesión válida; INVALIDO por dimensión
    desconocida, fechas invertidas, texto corto, días negativos, una cola fuera de las 7,
    P_PROXIMA_ACCION_DE fuera de equipo/cliente o umbral menor que 1.
  - Si no, filas FILA = 'GRUPO', una por valor de la dimensión: ESTADO, PRIORIDAD, SISTEMA, COLA,
    PROXIMA_ACCION_DE (CLAVE_ID NULL; CLAVE NULL = sin cola o ticket cerrado), CLIENTE o
    ASIGNADO (CLAVE_ID = código). TOTAL = suma de CANTIDAD de las filas GRUPO (tickets que
    cumplen los filtros), igual en todas las filas. ANTIGUEDAD_PROMEDIO = promedio de
    DIAS_SIN_MOVIMIENTO con un decimal, solo para COLA y PROXIMA_ACCION_DE (NULL en las otras).
  - Solo con COLA: después de cada grupo con CLAVE no nula, hasta 3 filas FILA = 'ANTIGUO' con
    sus tickets de más DIAS_SIN_MOVIMIENTO (desempate COD_RECLAMO): COD_RECLAMO, TITULO, cliente,
    asignado y ANTIGUEDAD = DIAS_SIN_MOVIMIENTO. Llevan la CLAVE de su grupo y CANTIDAD NULL.
  - Orden: CANTIDAD desc, CLAVE, CLAVE_ID; las ANTIGUO de un grupo van a continuación de su GRUPO.
  - Una sola pasada sobre PRV_MCP_TICKETS_BASE (funciones de ventana). Las colas sin tickets
    no aparecen: las completa el MCP. El corte top 20 + "resto" de CLIENTE y ASIGNADO también lo
    hace el MCP. No modifica datos.
  - COLA y PROXIMA_ACCION_DE salen de FN_MCP_COLA_TICKET y FN_MCP_PROX_ACCION_DE. Con P_COLAS se
    ignora P_SOLO_ABIERTOS (a la base se le pasa 0).
*/
  RESULTADO = 0; COD_ERROR = 'INVALIDO'; ENTIDAD = NULL;
  SELECT S.PERFIL FROM PRV_MCP_SESION S INTO :V_PERFIL;
  IF (ROW_COUNT = 0) THEN
  BEGIN COD_ERROR = 'NO_AUTORIZADO'; MENSAJE_ERROR = 'La sesión no tiene un usuario válido o el usuario está dado de baja'; SUSPEND; EXIT; END
  IF (P_DIMENSION IS NULL OR P_DIMENSION NOT IN ('ESTADO', 'PRIORIDAD', 'SISTEMA', 'CLIENTE', 'ASIGNADO', 'COLA', 'PROXIMA_ACCION_DE')) THEN
  BEGIN MENSAJE_ERROR = 'Dimensión inválida. Valores: ESTADO, PRIORIDAD, SISTEMA, CLIENTE, ASIGNADO, COLA, PROXIMA_ACCION_DE'; SUSPEND; EXIT; END
  IF (P_CREADO_DESDE IS NOT NULL AND P_CREADO_HASTA IS NOT NULL AND P_CREADO_DESDE > P_CREADO_HASTA) THEN
  BEGIN MENSAJE_ERROR = 'La fecha desde es posterior a la fecha hasta'; SUSPEND; EXIT; END
  IF (P_TEXTO IS NOT NULL AND CHAR_LENGTH(TRIM(P_TEXTO)) < 3) THEN
  BEGIN MENSAJE_ERROR = 'El texto de búsqueda debe tener al menos 3 caracteres'; SUSPEND; EXIT; END
  IF (P_DIAS_SIN_MOVIMIENTO IS NOT NULL AND P_DIAS_SIN_MOVIMIENTO < 0) THEN
  BEGIN MENSAJE_ERROR = 'Los días sin movimiento no pueden ser negativos'; SUSPEND; EXIT; END
  IF (P_PROXIMA_ACCION_DE IS NOT NULL AND P_PROXIMA_ACCION_DE NOT IN ('equipo', 'cliente')) THEN
  BEGIN MENSAJE_ERROR = 'Próxima acción de inválida. Valores: equipo, cliente'; SUSPEND; EXIT; END
  IF (P_UMBRAL_PRESUP_DIAS IS NOT NULL AND P_UMBRAL_PRESUP_DIAS < 1) THEN
  BEGIN MENSAJE_ERROR = 'El umbral de presupuesto sin respuesta debe ser de al menos 1 día'; SUSPEND; EXIT; END
  IF (P_COLAS IS NOT NULL) THEN
  BEGIN
    V_RESTO = P_COLAS || ',';
    WHILE (V_RESTO <> '') DO
    BEGIN
      V_POS = POSITION(',' IN V_RESTO);
      V_COLA = TRIM(SUBSTRING(V_RESTO FROM 1 FOR V_POS - 1));
      V_RESTO = SUBSTRING(V_RESTO FROM V_POS + 1);
      IF (V_COLA NOT IN ('paraRevisar', 'paraAgendar', 'paraEnviarPresupuesto', 'presupuestoSinRespuesta',
                         'esperandoConfirmacion', 'paraFacturar', 'cancelados')) THEN
      BEGIN
        MENSAJE_ERROR = 'Cola inválida: ' || LEFT(V_COLA, 40) || '. Valores: paraRevisar, paraAgendar, paraEnviarPresupuesto, presupuestoSinRespuesta, esperandoConfirmacion, paraFacturar, cancelados';
        SUSPEND; EXIT;
      END
    END
  END

  COD_ERROR = NULL;
  FOR
    SELECT Y.TOT, Y.CLAVE_ID, Y.CLAVE, Y.CANT, Y.PROM, Y.RN,
           Y.COD_RECLAMO, Y.TITULO, Y.COD_CLIENTE, Y.CLIENTE, Y.COD_USUARIO_ASIG, Y.USUARIO_ASIG, Y.DIAS
    FROM (
      SELECT Z.CLAVE_ID, Z.CLAVE, Z.DIAS, Z.COD_RECLAMO, Z.TITULO, Z.COD_CLIENTE, Z.CLIENTE,
             Z.COD_USUARIO_ASIG, Z.USUARIO_ASIG,
             COUNT(*) OVER () AS TOT,
             COUNT(*) OVER (PARTITION BY Z.CLAVE_ID, Z.CLAVE) AS CANT,
             AVG(CAST(Z.DIAS AS NUMERIC(18,4))) OVER (PARTITION BY Z.CLAVE_ID, Z.CLAVE) AS PROM,
             ROW_NUMBER() OVER (PARTITION BY Z.CLAVE_ID, Z.CLAVE ORDER BY Z.DIAS DESC, Z.COD_RECLAMO) AS RN
      FROM (
        SELECT DECODE(:P_DIMENSION, 'CLIENTE', X.COD_CLIENTE, 'ASIGNADO', X.COD_USUARIO_ASIG) AS CLAVE_ID,
               DECODE(:P_DIMENSION, 'ESTADO', X.ESTADO, 'PRIORIDAD', X.PRIORIDAD, 'SISTEMA', X.TIPO_SISTEMA,
                      'CLIENTE', X.CLIENTE, 'ASIGNADO', X.USUARIO_ASIG,
                      'COLA', X.COLA, 'PROXIMA_ACCION_DE', X.PROX) AS CLAVE,
               X.DIAS_SIN_MOVIMIENTO AS DIAS, X.COD_RECLAMO, X.TITULO, X.COD_CLIENTE, X.CLIENTE,
               X.COD_USUARIO_ASIG, X.USUARIO_ASIG
        FROM (
          SELECT B.COD_RECLAMO, B.TITULO, B.PEDIDO_NORMALIZADO, B.ESTADO, B.PRIORIDAD, B.TIPO_SISTEMA,
                 B.COD_CLIENTE, B.CLIENTE, B.COD_USUARIO_ASIG, B.USUARIO_ASIG, B.DIAS_SIN_MOVIMIENTO,
                 FN_MCP_COLA_TICKET(B.COD_RESULTADO_RECLAMO, B.COD_ESTADO_RECLAMO, B.DIAS_SIN_MOVIMIENTO, :P_UMBRAL_PRESUP_DIAS) AS COLA,
                 FN_MCP_PROX_ACCION_DE(B.COD_RESULTADO_RECLAMO, B.COD_ESTADO_RECLAMO, B.FINALIZADO) AS PROX
          FROM PRV_MCP_TICKETS_BASE(NULL, :P_COD_CLIENTE, :P_COD_USUARIO_ASIG, :P_AGENDADO_A, :P_ESTADOS,
                                    IIF(:P_COLAS IS NULL, :P_SOLO_ABIERTOS, 0), :P_PRIORIDADES, :P_SISTEMA,
                                    :P_CREADO_DESDE, :P_CREADO_HASTA) B
        ) X
        WHERE (:P_DIAS_SIN_MOVIMIENTO IS NULL OR X.DIAS_SIN_MOVIMIENTO >= :P_DIAS_SIN_MOVIMIENTO)
          AND (:P_COLAS IS NULL OR (',' || :P_COLAS || ',') CONTAINING (',' || X.COLA || ','))
          AND (:P_PROXIMA_ACCION_DE IS NULL OR X.PROX = :P_PROXIMA_ACCION_DE)
          AND (:P_TEXTO IS NULL
               OR X.TITULO COLLATE ES_ES_CI_AI CONTAINING :P_TEXTO
               OR X.PEDIDO_NORMALIZADO COLLATE ES_ES_CI_AI CONTAINING :P_TEXTO
               OR (COALESCE(:P_BUSCAR_EN_MENSAJES, 0) = 1 AND EXISTS (
                     SELECT 1
                     FROM DET_RECLAMOS_CLIENTES D
                     JOIN MENSAJES_CLIENTES M ON M.COD_MENSAJE_CLIENTE = D.COD_MENSAJE_CLIENTE
                     LEFT JOIN CAT_MENSAJE CM ON CM.COD_CATEGORIA_MENSAJE = M.COD_CATEGORIA_MENSAJE
                     WHERE D.COD_RECLAMO = X.COD_RECLAMO
                       AND COALESCE(M.ELIMINADO, 0) = 0
                       AND (:V_PERFIL <> 2 OR COALESCE(CM.ES_PRIVADO, 0) = 0)
                       AND M.MENSAJE COLLATE ES_ES_CI_AI CONTAINING :P_TEXTO)))
      ) Z
    ) Y
    WHERE Y.RN <= IIF(:P_DIMENSION = 'COLA', 3, 1)
    ORDER BY Y.CANT DESC, Y.CLAVE, Y.CLAVE_ID, Y.RN
    INTO :TOTAL, :CLAVE_ID, :CLAVE, :CANTIDAD, :V_PROM, :V_RN,
         :V_COD_RECLAMO, :V_TITULO, :V_COD_CLIENTE, :V_CLIENTE, :V_COD_USUARIO_ASIG, :V_USUARIO_ASIG, :V_DIAS
  DO
  BEGIN
    RESULTADO = 1; MENSAJE_ERROR = '';
    IF (V_RN = 1) THEN
    BEGIN
      FILA = 'GRUPO';
      ANTIGUEDAD_PROMEDIO = IIF(P_DIMENSION IN ('COLA', 'PROXIMA_ACCION_DE'), CAST(V_PROM AS NUMERIC(9,1)), NULL);
      COD_RECLAMO = NULL; TITULO = NULL; COD_CLIENTE = NULL; CLIENTE = NULL;
      COD_USUARIO_ASIG = NULL; USUARIO_ASIG = NULL; ANTIGUEDAD = NULL;
      SUSPEND;
    END
    IF (P_DIMENSION = 'COLA' AND CLAVE IS NOT NULL) THEN
    BEGIN
      FILA = 'ANTIGUO'; CANTIDAD = NULL; ANTIGUEDAD_PROMEDIO = NULL;
      COD_RECLAMO = V_COD_RECLAMO; TITULO = V_TITULO; COD_CLIENTE = V_COD_CLIENTE; CLIENTE = V_CLIENTE;
      COD_USUARIO_ASIG = V_COD_USUARIO_ASIG; USUARIO_ASIG = V_USUARIO_ASIG; ANTIGUEDAD = V_DIAS;
      SUSPEND;
    END
  END
END^

SET TERM ; ^
