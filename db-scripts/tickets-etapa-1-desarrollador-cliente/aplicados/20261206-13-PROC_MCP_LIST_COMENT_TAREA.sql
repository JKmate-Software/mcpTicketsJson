-- Change: tickets-etapa-1-desarrollador-cliente | Task: 3.5 | Base: crear | Por: agente | Aplicado: 2026-12-06
-- Objetivo: comentarios de una tarea para obtener_tarea, con límite y total (design, tabla de tools de lectura).
-- Inverso: DROP PROCEDURE PROC_MCP_LIST_COMENT_TAREA;

SET TERM ^ ;

CREATE OR ALTER PROCEDURE PROC_MCP_LIST_COMENT_TAREA (
  P_COD_ASIGNACION INTEGER,
  P_LIMITE         INTEGER
)
RETURNS (
  RESULTADO               SMALLINT,
  MENSAJE_ERROR           VARCHAR(255),
  COD_ERROR               VARCHAR(20),
  ENTIDAD                 VARCHAR(30),
  TOTAL                   INTEGER,
  COD_MENSAJES_ASIGNACION INTEGER,
  FECHA_HORA              TIMESTAMP,
  COD_USUARIO             INTEGER,
  USUARIO                 VARCHAR(50),
  MENSAJE                 BLOB SUB_TYPE 1
)
AS
BEGIN
/*
  Nombre: PROC_MCP_LIST_COMENT_TAREA
  Descripcion: PÚBLICA (MCP). Últimos P_LIMITE comentarios (MENSAJES_ASIGNACION) de una tarea,
               devueltos en orden cronológico ascendente, con TOTAL.
  Ultima modificacion: 2026-12-06

  Postcondiciones:
  - Error según PRV_MCP_VALIDA_TAREA, o INVALIDO si P_LIMITE no está entre 1 y 200.
  - Una tarea sin comentarios devuelve 0 filas (no es error).
  - Autor = COALESCE(USUARIOS.NOMBRE, USUARIOS.ALIAS) del usuario que comentó.
  - Orden: FECHA_HORA_CREO, COD_MENSAJES_ASIGNACION. No modifica datos.
*/
  RESULTADO = 0;
  SELECT V.COD_ERROR, V.ENTIDAD, V.MENSAJE_ERROR FROM PRV_MCP_VALIDA_TAREA(:P_COD_ASIGNACION) V
  INTO :COD_ERROR, :ENTIDAD, :MENSAJE_ERROR;
  IF (COD_ERROR IS NOT NULL) THEN
  BEGIN SUSPEND; EXIT; END
  IF (P_LIMITE IS NULL OR P_LIMITE < 1 OR P_LIMITE > 200) THEN
  BEGIN COD_ERROR = 'INVALIDO'; MENSAJE_ERROR = 'El límite de comentarios debe estar entre 1 y 200'; SUSPEND; EXIT; END

  FOR
    SELECT X.TOTAL, X.COD_MENSAJES_ASIGNACION, X.FECHA_HORA_CREO, X.COD_USUARIO,
           COALESCE(U.NOMBRE, U.ALIAS), X.MENSAJE
    FROM (
      SELECT M.COD_MENSAJES_ASIGNACION, M.FECHA_HORA_CREO, M.COD_USUARIO, M.MENSAJE,
             COUNT(*) OVER () AS TOTAL,
             ROW_NUMBER() OVER (ORDER BY M.FECHA_HORA_CREO DESC, M.COD_MENSAJES_ASIGNACION DESC) AS RN
      FROM MENSAJES_ASIGNACION M
      WHERE M.COD_ASIGNACION_JK3 = :P_COD_ASIGNACION
    ) X
    LEFT JOIN USUARIOS U ON U.COD_USUARIO = X.COD_USUARIO
    WHERE X.RN <= :P_LIMITE
    ORDER BY X.RN DESC
    INTO :TOTAL, :COD_MENSAJES_ASIGNACION, :FECHA_HORA, :COD_USUARIO, :USUARIO, :MENSAJE
  DO
  BEGIN
    RESULTADO = 1; MENSAJE_ERROR = ''; COD_ERROR = NULL;
    SUSPEND;
  END
END^

SET TERM ; ^
