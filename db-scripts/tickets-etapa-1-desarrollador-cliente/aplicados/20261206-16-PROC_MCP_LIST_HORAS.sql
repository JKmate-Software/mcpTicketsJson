-- Change: tickets-etapa-1-desarrollador-cliente | Task: 3.5 | Base: crear | Por: agente | Aplicado: 2026-12-06
-- Objetivo: registros de horas para listar_horas, con totales confiables y dudosos sobre todo el filtro (spec horas-registradas, design D11).
-- Inverso: DROP PROCEDURE PROC_MCP_LIST_HORAS;

SET TERM ^ ;

CREATE OR ALTER PROCEDURE PROC_MCP_LIST_HORAS (
  P_DESDE             DATE,
  P_HASTA             DATE,
  P_COD_DESARROLLADOR INTEGER,
  P_COD_CLIENTE       INTEGER,
  P_COD_ASIGNACION    INTEGER,
  P_SOLO_DUDOSAS      SMALLINT,
  P_SOLO_ABIERTOS     SMALLINT,
  P_UMBRAL_MIN        INTEGER,
  P_LIMITE            INTEGER,
  P_DESPLAZAMIENTO    INTEGER
)
RETURNS (
  RESULTADO                    SMALLINT,
  MENSAJE_ERROR                VARCHAR(255),
  COD_ERROR                    VARCHAR(20),
  ENTIDAD                      VARCHAR(30),
  TOTAL                        INTEGER,
  MIN_CONFIABLES               INTEGER,
  MIN_DUDOSOS                  INTEGER,
  CANT_DUDOSOS                 INTEGER,
  COD_HORARIOS_DESARROLLADORES INTEGER,
  COD_DESARROLLADOR            INTEGER,
  DESARROLLADOR                VARCHAR(100),
  COD_ASIGNACION_JK3           INTEGER,
  TAREA                        TYPE OF COLUMN ASIGNACION_JK3.NOMBRE,
  COD_RECLAMO                  INTEGER,
  COD_CLIENTE                  INTEGER,
  CLIENTE                      TYPE OF COLUMN CLIENTES.NOMBRE,
  HORARIO_INICIO               TIMESTAMP,
  HORARIO_FIN                  TIMESTAMP,
  DURACION_MIN                 INTEGER,
  ES_DUDOSA                    SMALLINT,
  MOTIVO_DUDA                  VARCHAR(20)
)
AS
DECLARE VARIABLE V_PERFIL SMALLINT;
BEGIN
/*
  Nombre: PROC_MCP_LIST_HORAS
  Descripcion: PÚBLICA (MCP). Registros de horas para listar_horas sobre PRV_MCP_HORAS_BASE (la
               única definición de hora dudosa), paginados, con totales sobre todo el filtro.
  Ultima modificacion: 2026-12-06

  Precondiciones:
  - P_UMBRAL_MIN lo pasa el MCP desde MCP_HORAS_DUDOSAS_MAX_HORAS.
  - Desarrollador, cliente y tarea ya resueltos por el MCP (desarrollador = "yo" por defecto).

  Postcondiciones:
  - Error (1 fila, RESULTADO = 0): NO_AUTORIZADO sin sesión válida; SIN_ACCESO para el perfil 2
    (un usuario de cliente no ve registros de horas); INVALIDO por umbral <= 0, fechas
    invertidas, límite fuera de 1..100 o desplazamiento negativo.
  - Período sobre HORARIO_INICIO, cada extremo opcional e inclusivo.
  - P_SOLO_DUDOSAS = 1: solo ES_DUDOSA = 1. P_SOLO_ABIERTOS = 1: solo sin HORARIO_FIN.
  - TOTAL = registros que cumplen los filtros. MIN_CONFIABLES = suma de DURACION_MIN de los
    registros no dudosos cerrados; MIN_DUDOSOS = suma de DURACION_MIN de los dudosos cerrados
    (DURACION_EXCESIVA). Un registro sin detener no tiene duración y suma 0: se cuenta en
    CANT_DUDOSOS (todos los dudosos). Los tres van iguales en todas las filas.
  - Orden: HORARIO_INICIO desc, COD_HORARIOS_DESARROLLADORES desc. No modifica datos.
*/
  RESULTADO = 0; COD_ERROR = 'INVALIDO'; ENTIDAD = NULL;
  SELECT S.PERFIL FROM PRV_MCP_SESION S INTO :V_PERFIL;
  IF (ROW_COUNT = 0) THEN
  BEGIN COD_ERROR = 'NO_AUTORIZADO'; MENSAJE_ERROR = 'La sesión no tiene un usuario válido o el usuario está dado de baja'; SUSPEND; EXIT; END
  IF (V_PERFIL = 2) THEN
  BEGIN COD_ERROR = 'SIN_ACCESO'; MENSAJE_ERROR = 'Un usuario de cliente no puede ver registros de horas'; SUSPEND; EXIT; END
  IF (P_UMBRAL_MIN IS NULL OR P_UMBRAL_MIN <= 0) THEN
  BEGIN MENSAJE_ERROR = 'El umbral de horas dudosas debe ser positivo'; SUSPEND; EXIT; END
  IF (P_DESDE IS NOT NULL AND P_HASTA IS NOT NULL AND P_DESDE > P_HASTA) THEN
  BEGIN MENSAJE_ERROR = 'La fecha desde es posterior a la fecha hasta'; SUSPEND; EXIT; END
  IF (P_LIMITE IS NULL OR P_LIMITE < 1 OR P_LIMITE > 100 OR COALESCE(P_DESPLAZAMIENTO, -1) < 0) THEN
  BEGIN MENSAJE_ERROR = 'Límite entre 1 y 100 y desplazamiento >= 0'; SUSPEND; EXIT; END

  COD_ERROR = NULL;
  FOR
    SELECT COUNT(*) OVER (),
           COALESCE(SUM(IIF(H.ES_DUDOSA = 0, H.DURACION_MIN, 0)) OVER (), 0),
           COALESCE(SUM(IIF(H.ES_DUDOSA = 1, H.DURACION_MIN, 0)) OVER (), 0),
           SUM(H.ES_DUDOSA) OVER (),
           H.COD_HORARIOS_DESARROLLADORES, H.COD_DESARROLLADOR, H.DESARROLLADOR, H.COD_ASIGNACION_JK3,
           H.TAREA, H.COD_RECLAMO, H.COD_CLIENTE, H.CLIENTE, H.HORARIO_INICIO, H.HORARIO_FIN,
           H.DURACION_MIN, H.ES_DUDOSA, H.MOTIVO_DUDA
    FROM PRV_MCP_HORAS_BASE(:P_DESDE, :P_HASTA, :P_UMBRAL_MIN) H
    WHERE (:P_COD_DESARROLLADOR IS NULL OR H.COD_DESARROLLADOR = :P_COD_DESARROLLADOR)
      AND (:P_COD_CLIENTE IS NULL OR H.COD_CLIENTE = :P_COD_CLIENTE)
      AND (:P_COD_ASIGNACION IS NULL OR H.COD_ASIGNACION_JK3 = :P_COD_ASIGNACION)
      AND (COALESCE(:P_SOLO_DUDOSAS, 0) = 0 OR H.ES_DUDOSA = 1)
      AND (COALESCE(:P_SOLO_ABIERTOS, 0) = 0 OR H.HORARIO_FIN IS NULL)
    ORDER BY H.HORARIO_INICIO DESC, H.COD_HORARIOS_DESARROLLADORES DESC
    OFFSET :P_DESPLAZAMIENTO ROWS FETCH NEXT :P_LIMITE ROWS ONLY
    INTO :TOTAL, :MIN_CONFIABLES, :MIN_DUDOSOS, :CANT_DUDOSOS,
         :COD_HORARIOS_DESARROLLADORES, :COD_DESARROLLADOR, :DESARROLLADOR, :COD_ASIGNACION_JK3,
         :TAREA, :COD_RECLAMO, :COD_CLIENTE, :CLIENTE, :HORARIO_INICIO, :HORARIO_FIN,
         :DURACION_MIN, :ES_DUDOSA, :MOTIVO_DUDA
  DO
  BEGIN
    RESULTADO = 1; MENSAJE_ERROR = '';
    SUSPEND;
  END
END^

SET TERM ; ^
