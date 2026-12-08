-- Change: tickets-etapa-1-desarrollador-cliente | Task: 3.5 | Base: crear | Por: agente | Aplicado: 2026-12-06
-- Objetivo: adjuntos de un ticket, sin los de notas internas para un usuario de cliente (design D13).
-- Inverso: DROP PROCEDURE PROC_MCP_LIST_ADJ_TICKET;

SET TERM ^ ;

CREATE OR ALTER PROCEDURE PROC_MCP_LIST_ADJ_TICKET (
  P_COD_RECLAMO INTEGER
)
RETURNS (
  RESULTADO           SMALLINT,
  MENSAJE_ERROR       VARCHAR(255),
  COD_ERROR           VARCHAR(20),
  ENTIDAD             VARCHAR(30),
  COD_ARCHIVO         INTEGER,
  RUTA                VARCHAR(500),
  RUTA_REAL           VARCHAR(500),
  OBSERVACION         VARCHAR(500),
  COD_MENSAJE_CLIENTE INTEGER,
  FECHA               DATE
)
AS
DECLARE VARIABLE V_PERFIL SMALLINT;
BEGIN
/*
  Nombre: PROC_MCP_LIST_ADJ_TICKET
  Descripcion: PÚBLICA (MCP). Adjuntos del ticket. Envuelve PROC_GET_ARCHIVO_ADJ_SAC_X_RECL, como
               PROC_LIST_ADJUNTOS_TICKET_AG, al que reemplaza. El nombre a mostrar lo arma el MCP.
  Ultima modificacion: 2026-12-06

  Postcondiciones:
  - Error según PRV_MCP_VALIDA_TICKET (NO_AUTORIZADO, INVALIDO, NO_ENCONTRADO o SIN_ACCESO).
  - Perfil 2: sin los adjuntos de mensajes privados (CAT_MENSAJE.ES_PRIVADO = 1, notas internas),
    la misma regla de visibilidad que el historial.
  - Orden: FECHA, COD_ARCHIVO. No modifica datos.
*/
  RESULTADO = 0;
  SELECT V.COD_ERROR, V.ENTIDAD, V.MENSAJE_ERROR, V.PERFIL FROM PRV_MCP_VALIDA_TICKET(:P_COD_RECLAMO) V
  INTO :COD_ERROR, :ENTIDAD, :MENSAJE_ERROR, :V_PERFIL;
  IF (COD_ERROR IS NOT NULL) THEN
  BEGIN SUSPEND; EXIT; END

  FOR
    SELECT A.COD_ARCHIVO, A.RUTA, A.RUTA_REAL, A.OBSERVACION, A.COD_MENSAJE_CLIENTE, CAST(A.FECHA AS DATE)
    FROM PROC_GET_ARCHIVO_ADJ_SAC_X_RECL(:P_COD_RECLAMO) A
    WHERE :V_PERFIL <> 2
       OR NOT EXISTS (SELECT 1
                      FROM MENSAJES_CLIENTES M
                      JOIN CAT_MENSAJE CM ON CM.COD_CATEGORIA_MENSAJE = M.COD_CATEGORIA_MENSAJE
                      WHERE M.COD_MENSAJE_CLIENTE = A.COD_MENSAJE_CLIENTE
                        AND COALESCE(CM.ES_PRIVADO, 0) = 1)
    ORDER BY A.FECHA, A.COD_ARCHIVO
    INTO :COD_ARCHIVO, :RUTA, :RUTA_REAL, :OBSERVACION, :COD_MENSAJE_CLIENTE, :FECHA
  DO
  BEGIN
    RESULTADO = 1; MENSAJE_ERROR = ''; COD_ERROR = NULL;
    SUSPEND;
  END
END^

SET TERM ; ^
