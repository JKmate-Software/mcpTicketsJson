-- Change: tickets-etapa-2-administradora | Task: 3.2
-- Objetivo: respaldo de PROC_MCP_RES_TICKETS antes de 06 (cuerpo aplicado por la etapa 1, script 11, el 2026-12-06; verificado igual al de crear el 2026-12-06 por largo de fuente, 13 entradas, 8 salidas).
-- Inverso: no aplica (es el respaldo)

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
  P_BUSCAR_EN_MENSAJES  SMALLINT
)
RETURNS (
  RESULTADO     SMALLINT,
  MENSAJE_ERROR VARCHAR(255),
  COD_ERROR     VARCHAR(20),
  ENTIDAD       VARCHAR(30),
  TOTAL         INTEGER,
  CLAVE_ID      INTEGER,
  CLAVE         VARCHAR(100),
  CANTIDAD      INTEGER
)
AS
DECLARE VARIABLE V_PERFIL SMALLINT;
BEGIN
/*
  Nombre: PROC_MCP_RES_TICKETS
  Descripcion: PÚBLICA (MCP). Cantidad de tickets agrupada por una dimensión, con los mismos
               filtros y el mismo alcance que PROC_MCP_LIST_TICKETS. Reemplaza a
               PROC_LIST_RESUMEN_TICKETS_AG (design D12).
  Ultima modificacion: 2026-12-06

  Postcondiciones:
  - Error (1 fila, RESULTADO = 0): NO_AUTORIZADO sin sesión válida; INVALIDO por dimensión
    desconocida (COLA y PROXIMA_ACCION_DE se rechazan con un mensaje propio: son de la etapa 2),
    fechas invertidas, texto corto o días negativos.
  - Si no, una fila por valor de la dimensión: ESTADO, PRIORIDAD, SISTEMA (CLAVE_ID NULL),
    CLIENTE o ASIGNADO (CLAVE_ID = código). TOTAL = suma de CANTIDAD (tickets que cumplen los
    filtros), igual en todas las filas. Orden: CANTIDAD desc, CLAVE.
  - El corte top 20 + "resto" de CLIENTE y ASIGNADO lo hace el MCP. No modifica datos.
*/
  RESULTADO = 0; COD_ERROR = 'INVALIDO'; ENTIDAD = NULL;
  SELECT S.PERFIL FROM PRV_MCP_SESION S INTO :V_PERFIL;
  IF (ROW_COUNT = 0) THEN
  BEGIN COD_ERROR = 'NO_AUTORIZADO'; MENSAJE_ERROR = 'La sesión no tiene un usuario válido o el usuario está dado de baja'; SUSPEND; EXIT; END
  IF (P_DIMENSION IN ('COLA', 'PROXIMA_ACCION_DE')) THEN
  BEGIN MENSAJE_ERROR = 'Agrupar por cola o por próxima acción todavía no está disponible'; SUSPEND; EXIT; END
  IF (P_DIMENSION IS NULL OR P_DIMENSION NOT IN ('ESTADO', 'PRIORIDAD', 'SISTEMA', 'CLIENTE', 'ASIGNADO')) THEN
  BEGIN MENSAJE_ERROR = 'Dimensión inválida. Valores: ESTADO, PRIORIDAD, SISTEMA, CLIENTE, ASIGNADO'; SUSPEND; EXIT; END
  IF (P_CREADO_DESDE IS NOT NULL AND P_CREADO_HASTA IS NOT NULL AND P_CREADO_DESDE > P_CREADO_HASTA) THEN
  BEGIN MENSAJE_ERROR = 'La fecha desde es posterior a la fecha hasta'; SUSPEND; EXIT; END
  IF (P_TEXTO IS NOT NULL AND CHAR_LENGTH(TRIM(P_TEXTO)) < 3) THEN
  BEGIN MENSAJE_ERROR = 'El texto de búsqueda debe tener al menos 3 caracteres'; SUSPEND; EXIT; END
  IF (P_DIAS_SIN_MOVIMIENTO IS NOT NULL AND P_DIAS_SIN_MOVIMIENTO < 0) THEN
  BEGIN MENSAJE_ERROR = 'Los días sin movimiento no pueden ser negativos'; SUSPEND; EXIT; END

  COD_ERROR = NULL;
  FOR
    SELECT SUM(G.CANT) OVER (), G.CLAVE_ID, G.CLAVE, G.CANT
    FROM (
      SELECT DECODE(:P_DIMENSION, 'CLIENTE', B.COD_CLIENTE, 'ASIGNADO', B.COD_USUARIO_ASIG) AS CLAVE_ID,
             DECODE(:P_DIMENSION, 'ESTADO', B.ESTADO, 'PRIORIDAD', B.PRIORIDAD, 'SISTEMA', B.TIPO_SISTEMA,
                    'CLIENTE', B.CLIENTE, 'ASIGNADO', B.USUARIO_ASIG) AS CLAVE,
             COUNT(*) AS CANT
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
      GROUP BY 1, 2
    ) G
    ORDER BY G.CANT DESC, G.CLAVE
    INTO :TOTAL, :CLAVE_ID, :CLAVE, :CANTIDAD
  DO
  BEGIN
    RESULTADO = 1; MENSAJE_ERROR = '';
    SUSPEND;
  END
END^

SET TERM ; ^
