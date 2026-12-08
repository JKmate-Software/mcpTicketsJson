-- Change: tickets-etapa-1-desarrollador-cliente | Task: 3.12 | Base: crear | Por: agente | Aplicado: 2026-12-06
-- Objetivo: que PROC_MCP_LIST_AGENDA ignore P_COD_USUARIO para el perfil 2 (usuario de cliente), así listar_agenda le muestra los eventos visibles de su empresa aunque el MCP pase "yo" (design D14).
-- Inverso: ver rollback/25-PROC_MCP_LIST_AGENDA-perfil-cliente-rollback.sql

SET TERM ^ ;

CREATE OR ALTER PROCEDURE PROC_MCP_LIST_AGENDA (
  P_MODO             VARCHAR(10),
  P_DESDE            TIMESTAMP,
  P_HASTA            TIMESTAMP,
  P_COD_USUARIO      INTEGER,
  P_COD_CLIENTE      INTEGER,
  P_COD_RECLAMO      INTEGER,
  P_COD_ASIGNACION   INTEGER,
  P_PERSONAS         VARCHAR(1000),
  P_EXCLUIR_EVENTO   INTEGER,
  P_LIMITE           INTEGER,
  P_DESPLAZAMIENTO   INTEGER
)
RETURNS (
  RESULTADO          SMALLINT,
  MENSAJE_ERROR      VARCHAR(255),
  COD_ERROR          VARCHAR(20),
  ENTIDAD            VARCHAR(30),
  TOTAL              INTEGER,
  COD_EVENTO         INTEGER,
  FECHA_EVENTO       TIMESTAMP,
  FECHA_HASTA        TIMESTAMP,
  TODO_DIA           SMALLINT,
  REALIZADO          SMALLINT,
  TITULO             VARCHAR(200),
  COD_RECLAMO        INTEGER,
  COD_ASIGNACION_JK3 INTEGER,
  COD_CLIENTE        INTEGER,
  CLIENTE            VARCHAR(100),
  VISIBLE_CLIENTE    SMALLINT,
  ASISTENTES         VARCHAR(4000),
  COD_USUARIO_OCUPADO INTEGER
)
AS
DECLARE VARIABLE V_PERFIL SMALLINT;
DECLARE VARIABLE V_YO INTEGER;
DECLARE VARIABLE V_COD_USUARIO INTEGER;
DECLARE VARIABLE V_NOMBRE VARCHAR(100);
BEGIN
/*
  Nombre: PROC_MCP_LIST_AGENDA
  Descripcion: PÚBLICA (MCP). Agenda de eventos (EVENTOS + AGENDA_EVENTOS + EVENTOS_USUARIOS).
               Reemplaza a PROC_LIST_AGENDAS_TICKET_AG. Dos modos:
               - EVENTOS: una fila por evento principal (las copias de los asistentes, con
                 COD_EVENTO_PRINCIPAL, no se listan aparte), paginado con TOTAL.
               - OCUPADOS: una fila por (persona de P_PERSONAS, evento) que se superpone con el
                 rango. Lo usan la disponibilidad de listar_agenda y guardar_evento (23).
  Ultima modificacion: 2026-12-06 (25: el perfil 2 ignora P_COD_USUARIO)

  Precondiciones:
  - P_DESDE < P_HASTA; el MCP convierte las fechas de la tool a [desde 00:00, hasta + 1 día).
  - Personas ya resueltas a COD_USUARIO por el MCP; P_PERSONAS es un CSV de COD_USUARIO.

  Postcondiciones:
  - Error (1 fila, RESULTADO = 0): NO_AUTORIZADO sin sesión válida; INVALIDO por modo
    desconocido, rango faltante o invertido, límite fuera de 1..100, desplazamiento negativo o
    P_PERSONAS vacío en OCUPADOS; SIN_ACCESO si el perfil 2 pide OCUPADOS.
  - Superposición: el evento empieza antes de P_HASTA y termina después de P_DESDE (o, si dura
    0 minutos, empieza dentro del rango). Fin efectivo = FECHA_HASTA (o FECHA_EVENTO si es nula);
    un evento de todo el día termina al final de su último día.
  - Ticket y tarea salen del evento principal (las copias no llevan COD_ASIGNACION_JK3, D10).
    Cliente = el del ticket; si no hay ticket, el de la tarea (COD_EMPRESA o el de su ticket).
  - VISIBLE_CLIENTE = 1 si el evento tiene ticket e INTERNO = 0.
  - ASISTENTES = "codUsuario|nombre;..." sin repetidos: el dueño de la agenda del principal, los
    dueños de las agendas de sus copias y los de EVENTOS_USUARIOS. Nombre = COALESCE(NOMBRE, ALIAS).
  - P_COD_USUARIO filtra los eventos donde esa persona es asistente (en el sentido de ASISTENTES).
    El perfil 2 lo ignora: ve todos los eventos visibles de su empresa (design D14, listar_agenda).
  - Alcance (modo EVENTOS): perfil 0 todos; perfil 1 los de tickets o tareas de su alcance y
    aquellos a los que asiste; perfil 2 solo los visibles para el cliente de tickets de su empresa.
  - Orden: FECHA_EVENTO, COD_EVENTO. P_EXCLUIR_EVENTO saca ese evento (principal) del resultado.
  - No modifica datos.
*/
  RESULTADO = 0; COD_ERROR = 'INVALIDO'; ENTIDAD = NULL;
  SELECT S.PERFIL, S.COD_USUARIO FROM PRV_MCP_SESION S INTO :V_PERFIL, :V_YO;
  IF (ROW_COUNT = 0) THEN
  BEGIN COD_ERROR = 'NO_AUTORIZADO'; MENSAJE_ERROR = 'La sesión no tiene un usuario válido o el usuario está dado de baja'; SUSPEND; EXIT; END
  IF (P_MODO IS NULL OR P_MODO NOT IN ('EVENTOS', 'OCUPADOS')) THEN
  BEGIN MENSAJE_ERROR = 'Modo inválido. Valores: EVENTOS, OCUPADOS'; SUSPEND; EXIT; END
  IF (P_DESDE IS NULL OR P_HASTA IS NULL OR P_DESDE >= P_HASTA) THEN
  BEGIN MENSAJE_ERROR = 'Indicar un rango con el inicio anterior al fin'; SUSPEND; EXIT; END

  IF (P_MODO = 'OCUPADOS') THEN
  BEGIN
    IF (V_PERFIL = 2) THEN
    BEGIN COD_ERROR = 'SIN_ACCESO'; MENSAJE_ERROR = 'Un usuario de cliente no puede consultar la disponibilidad de otras personas'; SUSPEND; EXIT; END
    IF (TRIM(COALESCE(P_PERSONAS, '')) = '') THEN
    BEGIN MENSAJE_ERROR = 'Indicar las personas de la disponibilidad'; SUSPEND; EXIT; END

    COD_ERROR = NULL;
    FOR
      SELECT X.COD_USUARIO, X.COD_EVENTO, E.FECHA_EVENTO, E.FECHA_HASTA, E.TODO_DIA
      FROM (
        SELECT AE.COD_USUARIO, COALESCE(EV.COD_EVENTO_PRINCIPAL, EV.COD_EVENTO) AS COD_EVENTO
        FROM EVENTOS EV
        JOIN AGENDA_EVENTOS AE ON AE.COD_AGENDA_EVENTO = EV.COD_AGENDA
        WHERE (',' || REPLACE(:P_PERSONAS, ' ', '') || ',') CONTAINING (',' || AE.COD_USUARIO || ',')
          AND EV.FECHA_EVENTO < :P_HASTA
        UNION
        SELECT EU.COD_USUARIO, EV.COD_EVENTO
        FROM EVENTOS_USUARIOS EU
        JOIN EVENTOS EV ON EV.COD_EVENTO = EU.COD_EVENTO
        WHERE (',' || REPLACE(:P_PERSONAS, ' ', '') || ',') CONTAINING (',' || EU.COD_USUARIO || ',')
          AND EV.FECHA_EVENTO < :P_HASTA
      ) X
      JOIN EVENTOS E ON E.COD_EVENTO = X.COD_EVENTO
      WHERE (:P_EXCLUIR_EVENTO IS NULL OR E.COD_EVENTO <> :P_EXCLUIR_EVENTO)
        AND E.FECHA_EVENTO < :P_HASTA
        AND (IIF(COALESCE(E.TODO_DIA, 0) = 1,
                 DATEADD(1 DAY TO CAST(CAST(COALESCE(E.FECHA_HASTA, E.FECHA_EVENTO) AS DATE) AS TIMESTAMP)),
                 COALESCE(E.FECHA_HASTA, E.FECHA_EVENTO)) > :P_DESDE
             OR E.FECHA_EVENTO >= :P_DESDE)
      ORDER BY X.COD_USUARIO, E.FECHA_EVENTO, E.COD_EVENTO
      INTO :COD_USUARIO_OCUPADO, :COD_EVENTO, :FECHA_EVENTO, :FECHA_HASTA, :TODO_DIA
    DO
    BEGIN
      RESULTADO = 1; MENSAJE_ERROR = '';
      SUSPEND;
    END
    EXIT;
  END

  IF (P_LIMITE IS NULL OR P_LIMITE < 1 OR P_LIMITE > 100 OR COALESCE(P_DESPLAZAMIENTO, -1) < 0) THEN
  BEGIN MENSAJE_ERROR = 'Límite entre 1 y 100 y desplazamiento >= 0'; SUSPEND; EXIT; END

  COD_ERROR = NULL;
  FOR
    SELECT COUNT(*) OVER (), X.COD_EVENTO, X.FECHA_EVENTO, X.FECHA_HASTA, X.TODO_DIA, X.REALIZADO, X.EVENTO,
           X.COD_RECLAMO, X.COD_ASIGNACION_JK3, X.V_CLIENTE, X.V_VISIBLE
    FROM (
      SELECT E.*,
             COALESCE((SELECT R.COD_CLIENTE FROM RECLAMOS R WHERE R.COD_RECLAMO = E.COD_RECLAMO),
                      (SELECT COALESCE(A.COD_EMPRESA,
                                       (SELECT R2.COD_CLIENTE FROM RECLAMOS R2
                                        WHERE R2.COD_RECLAMO = IIF(TRIM(A.NRO_TICKET) SIMILAR TO '[0-9]{1,9}',
                                                                   CAST(TRIM(A.NRO_TICKET) AS INTEGER), NULL)))
                       FROM ASIGNACION_JK3 A WHERE A.COD_ASIGNACION_JK3 = E.COD_ASIGNACION_JK3)) AS V_CLIENTE,
             IIF(E.COD_RECLAMO IS NOT NULL AND COALESCE(E.INTERNO, 0) = 0, 1, 0) AS V_VISIBLE
      FROM EVENTOS E
      WHERE E.COD_EVENTO_PRINCIPAL IS NULL
        AND E.FECHA_EVENTO < :P_HASTA
        AND (IIF(COALESCE(E.TODO_DIA, 0) = 1,
                 DATEADD(1 DAY TO CAST(CAST(COALESCE(E.FECHA_HASTA, E.FECHA_EVENTO) AS DATE) AS TIMESTAMP)),
                 COALESCE(E.FECHA_HASTA, E.FECHA_EVENTO)) > :P_DESDE
             OR E.FECHA_EVENTO >= :P_DESDE)
        AND (:P_EXCLUIR_EVENTO IS NULL OR E.COD_EVENTO <> :P_EXCLUIR_EVENTO)
        AND (:P_COD_RECLAMO IS NULL OR E.COD_RECLAMO = :P_COD_RECLAMO)
        AND (:P_COD_ASIGNACION IS NULL OR E.COD_ASIGNACION_JK3 = :P_COD_ASIGNACION)
    ) X
    WHERE (:P_COD_CLIENTE IS NULL OR X.V_CLIENTE = :P_COD_CLIENTE)
      AND (:P_COD_USUARIO IS NULL
           OR :V_PERFIL = 2
           OR EXISTS (SELECT 1 FROM AGENDA_EVENTOS A1
                      WHERE A1.COD_AGENDA_EVENTO = X.COD_AGENDA AND A1.COD_USUARIO = :P_COD_USUARIO)
           OR EXISTS (SELECT 1 FROM EVENTOS C JOIN AGENDA_EVENTOS A2 ON A2.COD_AGENDA_EVENTO = C.COD_AGENDA
                      WHERE C.COD_EVENTO_PRINCIPAL = X.COD_EVENTO AND A2.COD_USUARIO = :P_COD_USUARIO)
           OR EXISTS (SELECT 1 FROM EVENTOS_USUARIOS EU
                      WHERE EU.COD_EVENTO = X.COD_EVENTO AND EU.COD_USUARIO = :P_COD_USUARIO))
      AND (:V_PERFIL = 0
           OR (:V_PERFIL = 2 AND X.V_VISIBLE = 1 AND FN_MCP_ACCESO_TICKET(X.COD_RECLAMO) = 1)
           OR (:V_PERFIL = 1
               AND ((X.COD_RECLAMO IS NOT NULL AND FN_MCP_ACCESO_TICKET(X.COD_RECLAMO) = 1)
                    OR (X.COD_ASIGNACION_JK3 IS NOT NULL AND FN_MCP_ACCESO_TAREA(X.COD_ASIGNACION_JK3, 0) = 1)
                    OR EXISTS (SELECT 1 FROM AGENDA_EVENTOS A3
                               WHERE A3.COD_AGENDA_EVENTO = X.COD_AGENDA AND A3.COD_USUARIO = :V_YO)
                    OR EXISTS (SELECT 1 FROM EVENTOS C2 JOIN AGENDA_EVENTOS A4 ON A4.COD_AGENDA_EVENTO = C2.COD_AGENDA
                               WHERE C2.COD_EVENTO_PRINCIPAL = X.COD_EVENTO AND A4.COD_USUARIO = :V_YO)
                    OR EXISTS (SELECT 1 FROM EVENTOS_USUARIOS EU2
                               WHERE EU2.COD_EVENTO = X.COD_EVENTO AND EU2.COD_USUARIO = :V_YO))))
    ORDER BY X.FECHA_EVENTO, X.COD_EVENTO
    OFFSET :P_DESPLAZAMIENTO ROWS FETCH NEXT :P_LIMITE ROWS ONLY
    INTO :TOTAL, :COD_EVENTO, :FECHA_EVENTO, :FECHA_HASTA, :TODO_DIA, :REALIZADO, :TITULO,
         :COD_RECLAMO, :COD_ASIGNACION_JK3, :COD_CLIENTE, :VISIBLE_CLIENTE
  DO
  BEGIN
    CLIENTE = NULL;
    IF (COD_CLIENTE IS NOT NULL) THEN
      SELECT C.NOMBRE FROM CLIENTES C WHERE C.COD_CLIENTE = :COD_CLIENTE INTO :CLIENTE;

    ASISTENTES = '';
    FOR
      SELECT P.COD_USUARIO, COALESCE(U.NOMBRE, U.ALIAS)
      FROM (
        SELECT AE.COD_USUARIO FROM EVENTOS E2
        JOIN AGENDA_EVENTOS AE ON AE.COD_AGENDA_EVENTO = E2.COD_AGENDA
        WHERE E2.COD_EVENTO = :COD_EVENTO OR E2.COD_EVENTO_PRINCIPAL = :COD_EVENTO
        UNION
        SELECT EU.COD_USUARIO FROM EVENTOS_USUARIOS EU WHERE EU.COD_EVENTO = :COD_EVENTO
      ) P
      LEFT JOIN USUARIOS U ON U.COD_USUARIO = P.COD_USUARIO
      WHERE P.COD_USUARIO IS NOT NULL
      ORDER BY P.COD_USUARIO
      INTO :V_COD_USUARIO, :V_NOMBRE
    DO
      ASISTENTES = ASISTENTES || IIF(ASISTENTES = '', '', ';') || V_COD_USUARIO || '|' || COALESCE(V_NOMBRE, '');

    RESULTADO = 1; MENSAJE_ERROR = '';
    SUSPEND;
  END
END^

SET TERM ; ^
