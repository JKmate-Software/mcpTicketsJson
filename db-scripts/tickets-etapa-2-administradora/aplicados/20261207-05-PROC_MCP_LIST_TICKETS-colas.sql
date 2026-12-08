-- Change: tickets-etapa-2-administradora | Task: 3.1 | Base: crear | Por: agente | Aplicado: 2026-12-07
-- Objetivo: sumar a PROC_MCP_LIST_TICKETS los filtros por cola y por quién tiene la próxima acción, y las salidas COLA y PROXIMA_ACCION_DE (design D2, spec listado-tickets).
-- Inverso: ver rollback/05-PROC_MCP_LIST_TICKETS-colas-rollback.sql

SET TERM ^ ;

CREATE OR ALTER PROCEDURE PROC_MCP_LIST_TICKETS (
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
  P_ORDEN               VARCHAR(15),
  P_LIMITE              INTEGER,
  P_DESPLAZAMIENTO      INTEGER,
  P_COLAS               VARCHAR(250) = NULL,
  P_PROXIMA_ACCION_DE   VARCHAR(7)   = NULL,
  P_UMBRAL_PRESUP_DIAS  INTEGER      = NULL
)
RETURNS (
  RESULTADO             SMALLINT,
  MENSAJE_ERROR         VARCHAR(255),
  COD_ERROR             VARCHAR(20),
  ENTIDAD               VARCHAR(30),
  TOTAL                 INTEGER,
  COD_RECLAMO           INTEGER,
  TITULO                VARCHAR(200),
  ESTADO                VARCHAR(50),
  COD_RESULTADO_RECLAMO INTEGER,
  RESULTADO_RECLAMO     VARCHAR(100),
  PRIORIDAD             VARCHAR(15),
  TIPO_SISTEMA          VARCHAR(7),
  COD_CLIENTE           INTEGER,
  CLIENTE               VARCHAR(100),
  COD_USUARIO_ASIG      INTEGER,
  USUARIO_ASIG          VARCHAR(50),
  FECHA_CREACION        TIMESTAMP,
  FECHA_ULTIMO_CAMBIO   TIMESTAMP,
  DIAS_SIN_MOVIMIENTO   INTEGER,
  AGENDA_FECHA          TIMESTAMP,
  AGENDA_COD_USUARIO    INTEGER,
  AGENDA_USUARIO        VARCHAR(50),
  ESTADO_PRESUPUESTO    VARCHAR(10),
  COLA                  VARCHAR(25),
  PROXIMA_ACCION_DE     VARCHAR(7)
)
AS
DECLARE VARIABLE V_PERFIL SMALLINT;
DECLARE VARIABLE V_RESTO  VARCHAR(260);
DECLARE VARIABLE V_POS    INTEGER;
DECLARE VARIABLE V_COLA   VARCHAR(250);
BEGIN
/*
  Nombre: PROC_MCP_LIST_TICKETS
  Descripcion: PÚBLICA (MCP). Listado liviano de tickets para buscar_tickets. Reemplaza a
               PROC_LIST_TICKETS_AG: mismos filtros, más P_DIAS_SIN_MOVIMIENTO, el resultado
               (subestado) y el alcance de la sesión. Desde la etapa 2, cada ticket trae su cola
               de trabajo y quién tiene la próxima acción, y se puede filtrar por las dos.
  Ultima modificacion: 2026-12-06

  Precondiciones:
  - P_ESTADOS y P_PRIORIDADES son CSV de valores de catálogo (los valida el MCP con enums).
  - Cliente y personas ya vienen resueltos a código por el MCP (resolver_nombre).
  - P_COLAS es CSV de claves de cola sin espacios; P_UMBRAL_PRESUP_DIAS lo pasa el MCP desde
    MCP_PRESUP_SIN_RESPUESTA_DIAS. Los tres parámetros nuevos tienen DEFAULT NULL para que los
    llamados de la etapa 1 sigan funcionando.

  Postcondiciones:
  - Error (1 fila, RESULTADO = 0): NO_AUTORIZADO sin sesión válida; INVALIDO por límite fuera de
    1..100, desplazamiento negativo, fechas invertidas, texto de menos de 3 caracteres, días sin
    movimiento negativos, orden desconocido, una cola fuera de las 7, P_PROXIMA_ACCION_DE fuera
    de equipo/cliente o umbral menor que 1.
  - Si no, la página pedida con TOTAL = tickets que cumplen los filtros (sin paginar). Solo
    tickets del alcance de la sesión (PRV_MCP_TICKETS_BASE).
  - P_TEXTO busca sin mayúsculas ni acentos en título y pedido normalizado; con
    P_BUSCAR_EN_MENSAJES = 1 también en los mensajes no eliminados que la sesión puede ver (el
    perfil 2 no busca en mensajes privados: un cliente no encuentra un ticket por una nota interna).
  - P_DIAS_SIN_MOVIMIENTO: tickets con DIAS_SIN_MOVIMIENTO >= ese valor.
  - COLA = FN_MCP_COLA_TICKET (NULL si no está en ninguna; con P_UMBRAL_PRESUP_DIAS NULL ningún
    presupuesto pendiente está en presupuestoSinRespuesta). PROXIMA_ACCION_DE =
    FN_MCP_PROX_ACCION_DE (NULL en un ticket cerrado).
  - P_COLAS: tickets cuya COLA es una de las indicadas (OR entre valores). Con P_COLAS se ignora
    P_SOLO_ABIERTOS (a la base se le pasa 0), como con P_ESTADOS.
  - P_PROXIMA_ACCION_DE: tickets con ese PROXIMA_ACCION_DE.
  - Orden: actualizacion (por defecto, FECHA_ULTIMO_CAMBIO desc), creacion (desc) o agenda
    (AGENDA_FECHA asc, sin agenda al final). Desempate: COD_RECLAMO desc.
  - No modifica datos.
*/
  RESULTADO = 0; COD_ERROR = 'INVALIDO'; ENTIDAD = NULL;
  SELECT S.PERFIL FROM PRV_MCP_SESION S INTO :V_PERFIL;
  IF (ROW_COUNT = 0) THEN
  BEGIN COD_ERROR = 'NO_AUTORIZADO'; MENSAJE_ERROR = 'La sesión no tiene un usuario válido o el usuario está dado de baja'; SUSPEND; EXIT; END
  IF (P_LIMITE IS NULL OR P_LIMITE < 1 OR P_LIMITE > 100 OR COALESCE(P_DESPLAZAMIENTO, -1) < 0) THEN
  BEGIN MENSAJE_ERROR = 'Límite entre 1 y 100 y desplazamiento >= 0'; SUSPEND; EXIT; END
  IF (P_CREADO_DESDE IS NOT NULL AND P_CREADO_HASTA IS NOT NULL AND P_CREADO_DESDE > P_CREADO_HASTA) THEN
  BEGIN MENSAJE_ERROR = 'La fecha desde es posterior a la fecha hasta'; SUSPEND; EXIT; END
  IF (P_TEXTO IS NOT NULL AND CHAR_LENGTH(TRIM(P_TEXTO)) < 3) THEN
  BEGIN MENSAJE_ERROR = 'El texto de búsqueda debe tener al menos 3 caracteres'; SUSPEND; EXIT; END
  IF (P_DIAS_SIN_MOVIMIENTO IS NOT NULL AND P_DIAS_SIN_MOVIMIENTO < 0) THEN
  BEGIN MENSAJE_ERROR = 'Los días sin movimiento no pueden ser negativos'; SUSPEND; EXIT; END
  IF (COALESCE(P_ORDEN, 'actualizacion') NOT IN ('actualizacion', 'creacion', 'agenda')) THEN
  BEGIN MENSAJE_ERROR = 'Orden inválido. Valores: actualizacion, creacion, agenda'; SUSPEND; EXIT; END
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
    SELECT COUNT(*) OVER (), X.COD_RECLAMO, X.TITULO, X.ESTADO, X.COD_RESULTADO_RECLAMO, X.RESULTADO_RECLAMO,
           X.PRIORIDAD, X.TIPO_SISTEMA, X.COD_CLIENTE, X.CLIENTE, X.COD_USUARIO_ASIG, X.USUARIO_ASIG,
           X.FECHA_CREACION, X.FECHA_ULTIMO_CAMBIO, X.DIAS_SIN_MOVIMIENTO,
           X.AGENDA_FECHA, X.AGENDA_COD_USUARIO, X.AGENDA_USUARIO, X.ESTADO_PRESUPUESTO,
           X.COLA, X.PROX
    FROM (
      SELECT B.COD_RECLAMO, B.TITULO, B.PEDIDO_NORMALIZADO, B.ESTADO, B.COD_RESULTADO_RECLAMO, B.RESULTADO_RECLAMO,
             B.PRIORIDAD, B.TIPO_SISTEMA, B.COD_CLIENTE, B.CLIENTE, B.COD_USUARIO_ASIG, B.USUARIO_ASIG,
             B.FECHA_CREACION, B.FECHA_ULTIMO_CAMBIO, B.DIAS_SIN_MOVIMIENTO,
             B.AGENDA_FECHA, B.AGENDA_COD_USUARIO, B.AGENDA_USUARIO, B.ESTADO_PRESUPUESTO,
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
    ORDER BY
      CASE WHEN COALESCE(:P_ORDEN, 'actualizacion') = 'actualizacion' THEN X.FECHA_ULTIMO_CAMBIO END DESC,
      CASE WHEN :P_ORDEN = 'creacion' THEN X.FECHA_CREACION END DESC,
      CASE WHEN :P_ORDEN = 'agenda' THEN X.AGENDA_FECHA END ASC NULLS LAST,
      X.COD_RECLAMO DESC
    OFFSET :P_DESPLAZAMIENTO ROWS FETCH NEXT :P_LIMITE ROWS ONLY
    INTO :TOTAL, :COD_RECLAMO, :TITULO, :ESTADO, :COD_RESULTADO_RECLAMO, :RESULTADO_RECLAMO,
         :PRIORIDAD, :TIPO_SISTEMA, :COD_CLIENTE, :CLIENTE, :COD_USUARIO_ASIG, :USUARIO_ASIG,
         :FECHA_CREACION, :FECHA_ULTIMO_CAMBIO, :DIAS_SIN_MOVIMIENTO,
         :AGENDA_FECHA, :AGENDA_COD_USUARIO, :AGENDA_USUARIO, :ESTADO_PRESUPUESTO,
         :COLA, :PROXIMA_ACCION_DE
  DO
  BEGIN
    RESULTADO = 1; MENSAJE_ERROR = '';
    SUSPEND;
  END
END^

SET TERM ; ^
