-- Change: tickets-etapa-1-desarrollador-cliente | Task: 3.5 | Base: crear | Por: agente | Aplicado: 2026-12-06
-- Objetivo: listado liviano de tickets de buscar_tickets, con filtros, texto libre, paginación con TOTAL y alcance de la sesión (spec listado-tickets).
-- Inverso: DROP PROCEDURE PROC_MCP_LIST_TICKETS;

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
  P_DESPLAZAMIENTO      INTEGER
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
  ESTADO_PRESUPUESTO    VARCHAR(10)
)
AS
DECLARE VARIABLE V_PERFIL SMALLINT;
BEGIN
/*
  Nombre: PROC_MCP_LIST_TICKETS
  Descripcion: PÚBLICA (MCP). Listado liviano de tickets para buscar_tickets. Reemplaza a
               PROC_LIST_TICKETS_AG: mismos filtros, más P_DIAS_SIN_MOVIMIENTO, el resultado
               (subestado) y el alcance de la sesión. proximaAccionDe es de la etapa 2.
  Ultima modificacion: 2026-12-06

  Precondiciones:
  - P_ESTADOS y P_PRIORIDADES son CSV de valores de catálogo (los valida el MCP con enums).
  - Cliente y personas ya vienen resueltos a código por el MCP (resolver_nombre).

  Postcondiciones:
  - Error (1 fila, RESULTADO = 0): NO_AUTORIZADO sin sesión válida; INVALIDO por límite fuera de
    1..100, desplazamiento negativo, fechas invertidas, texto de menos de 3 caracteres, días sin
    movimiento negativos u orden desconocido.
  - Si no, la página pedida con TOTAL = tickets que cumplen los filtros (sin paginar). Solo
    tickets del alcance de la sesión (PRV_MCP_TICKETS_BASE).
  - P_TEXTO busca sin mayúsculas ni acentos en título y pedido normalizado; con
    P_BUSCAR_EN_MENSAJES = 1 también en los mensajes no eliminados que la sesión puede ver (el
    perfil 2 no busca en mensajes privados: un cliente no encuentra un ticket por una nota interna).
  - P_DIAS_SIN_MOVIMIENTO: tickets con DIAS_SIN_MOVIMIENTO >= ese valor.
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

  COD_ERROR = NULL;
  FOR
    SELECT COUNT(*) OVER (), B.COD_RECLAMO, B.TITULO, B.ESTADO, B.COD_RESULTADO_RECLAMO, B.RESULTADO_RECLAMO,
           B.PRIORIDAD, B.TIPO_SISTEMA, B.COD_CLIENTE, B.CLIENTE, B.COD_USUARIO_ASIG, B.USUARIO_ASIG,
           B.FECHA_CREACION, B.FECHA_ULTIMO_CAMBIO, B.DIAS_SIN_MOVIMIENTO,
           B.AGENDA_FECHA, B.AGENDA_COD_USUARIO, B.AGENDA_USUARIO, B.ESTADO_PRESUPUESTO
    FROM PRV_MCP_TICKETS_BASE(NULL, :P_COD_CLIENTE, :P_COD_USUARIO_ASIG, :P_AGENDADO_A, :P_ESTADOS,
                              :P_SOLO_ABIERTOS, :P_PRIORIDADES, :P_SISTEMA, :P_CREADO_DESDE, :P_CREADO_HASTA) B
    WHERE (:P_DIAS_SIN_MOVIMIENTO IS NULL OR B.DIAS_SIN_MOVIMIENTO >= :P_DIAS_SIN_MOVIMIENTO)
      AND (:P_TEXTO IS NULL
           OR B.TITULO COLLATE ES_ES_CI_AI CONTAINING :P_TEXTO
           OR B.PEDIDO_NORMALIZADO COLLATE ES_ES_CI_AI CONTAINING :P_TEXTO
           OR (COALESCE(:P_BUSCAR_EN_MENSAJES, 0) = 1 AND EXISTS (
                 SELECT 1
                 FROM DET_RECLAMOS_CLIENTES D
                 JOIN MENSAJES_CLIENTES M ON M.COD_MENSAJE_CLIENTE = D.COD_MENSAJE_CLIENTE
                 LEFT JOIN CAT_MENSAJE CM ON CM.COD_CATEGORIA_MENSAJE = M.COD_CATEGORIA_MENSAJE
                 WHERE D.COD_RECLAMO = B.COD_RECLAMO
                   AND COALESCE(M.ELIMINADO, 0) = 0
                   AND (:V_PERFIL <> 2 OR COALESCE(CM.ES_PRIVADO, 0) = 0)
                   AND M.MENSAJE COLLATE ES_ES_CI_AI CONTAINING :P_TEXTO)))
    ORDER BY
      CASE WHEN COALESCE(:P_ORDEN, 'actualizacion') = 'actualizacion' THEN B.FECHA_ULTIMO_CAMBIO END DESC,
      CASE WHEN :P_ORDEN = 'creacion' THEN B.FECHA_CREACION END DESC,
      CASE WHEN :P_ORDEN = 'agenda' THEN B.AGENDA_FECHA END ASC NULLS LAST,
      B.COD_RECLAMO DESC
    OFFSET :P_DESPLAZAMIENTO ROWS FETCH NEXT :P_LIMITE ROWS ONLY
    INTO :TOTAL, :COD_RECLAMO, :TITULO, :ESTADO, :COD_RESULTADO_RECLAMO, :RESULTADO_RECLAMO,
         :PRIORIDAD, :TIPO_SISTEMA, :COD_CLIENTE, :CLIENTE, :COD_USUARIO_ASIG, :USUARIO_ASIG,
         :FECHA_CREACION, :FECHA_ULTIMO_CAMBIO, :DIAS_SIN_MOVIMIENTO,
         :AGENDA_FECHA, :AGENDA_COD_USUARIO, :AGENDA_USUARIO, :ESTADO_PRESUPUESTO
  DO
  BEGIN
    RESULTADO = 1; MENSAJE_ERROR = '';
    SUSPEND;
  END
END^

SET TERM ; ^
