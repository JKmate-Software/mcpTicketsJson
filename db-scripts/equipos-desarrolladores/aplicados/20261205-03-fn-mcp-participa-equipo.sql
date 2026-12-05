-- Change: equipos-desarrolladores | Task: 3.2 | Base: crear | Por: agente | Aplicado: 2026-12-05
-- Objetivo: función privada que dice si un desarrollador participa de un equipo, como integrante o como líder (design D3).
-- Inverso: DROP FUNCTION FN_MCP_PARTICIPA_EQUIPO; (antes, revertir 04..06, que la usan)

SET TERM ^ ;

CREATE OR ALTER FUNCTION FN_MCP_PARTICIPA_EQUIPO (
  P_COD_EQUIPO_DES INTEGER,
  P_COD_DESARROLLADOR INTEGER
)
RETURNS SMALLINT
AS
/*
  Nombre: FN_MCP_PARTICIPA_EQUIPO
  Descripcion: PRIVADA. 1 si P_COD_DESARROLLADOR participa del equipo P_COD_EQUIPO_DES:
               figura en EQUIPOS_DES_INTEGRANTES o es su COD_DESARROLLADOR_LIDER.
               No mira si el equipo es interno o externo ni si esta dado de baja: eso lo
               filtra quien la llama (FN_MCP_ACCESO_CLIENTE / _DESARROLLADOR / _TAREA).
  Precondiciones: ninguna. Parametros NULL o equipo inexistente devuelven 0.
  Postcondiciones: no modifica datos.
  Ultima modificacion: 2026-12-05
*/
BEGIN
  IF (P_COD_EQUIPO_DES IS NULL OR P_COD_DESARROLLADOR IS NULL) THEN
    RETURN 0;

  IF (EXISTS (SELECT 1
              FROM EQUIPOS_DESARROLLADORES E
              WHERE E.COD_EQUIPO_DES = :P_COD_EQUIPO_DES
                AND E.COD_DESARROLLADOR_LIDER = :P_COD_DESARROLLADOR)) THEN
    RETURN 1;

  IF (EXISTS (SELECT 1
              FROM EQUIPOS_DES_INTEGRANTES I
              WHERE I.COD_EQUIPO_DES = :P_COD_EQUIPO_DES
                AND I.COD_DESARROLLADOR = :P_COD_DESARROLLADOR)) THEN
    RETURN 1;

  RETURN 0;
END^

SET TERM ; ^
