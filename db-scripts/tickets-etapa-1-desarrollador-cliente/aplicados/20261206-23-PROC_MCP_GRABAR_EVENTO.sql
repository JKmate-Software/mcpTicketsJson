-- Change: tickets-etapa-1-desarrollador-cliente | Task: 4.9 | Base: crear | Por: agente | Aplicado: 2026-12-06
-- Objetivo: alta, cambio y baja de un evento de ticket o de tarea para guardar_evento, con la validación que PROC_MODIFICAR_EVENTO y PROC_INS_EVENTO_ASISTENTES no hacen (spec agenda-tickets, design D10 y D14).
-- Inverso: DROP PROCEDURE PROC_MCP_GRABAR_EVENTO;

SET TERM ^ ;

CREATE OR ALTER PROCEDURE PROC_MCP_GRABAR_EVENTO (
  P_COD_EVENTO     INTEGER,
  P_COD_RECLAMO    INTEGER,
  P_COD_ASIGNACION INTEGER,
  P_INICIO         TIMESTAMP,
  P_FIN            TIMESTAMP,
  P_TODO_DIA       SMALLINT,
  P_TITULO         VARCHAR(200),
  P_ASISTENTES     VARCHAR(1000),
  P_INTERNO        SMALLINT,
  P_BAJA           SMALLINT
)
RETURNS (
  RESULTADO          SMALLINT,
  MENSAJE_ERROR      VARCHAR(255),
  COD_ERROR          VARCHAR(20),
  ENTIDAD            VARCHAR(30),
  BAJA               SMALLINT,
  COD_EVENTO         INTEGER,
  FECHA_EVENTO       TIMESTAMP,
  FECHA_HASTA        TIMESTAMP,
  TODO_DIA           SMALLINT,
  TITULO             VARCHAR(200),
  COD_RECLAMO        INTEGER,
  COD_ASIGNACION_JK3 INTEGER,
  VISIBLE_CLIENTE    SMALLINT,
  ASISTENTES         VARCHAR(4000),
  ESTADO_TICKET      TYPE OF COLUMN ESTADOS_RECLAMOS.ESTADO
)
AS
DECLARE VARIABLE V_PERFIL SMALLINT;
DECLARE VARIABLE V_COD_USUARIO INTEGER;
DECLARE VARIABLE V_SOLO_LECTURA SMALLINT;
DECLARE VARIABLE V_CAP_TAREAS SMALLINT;
DECLARE VARIABLE V_CAP_TICKET SMALLINT;
DECLARE VARIABLE V_DES_SESION INTEGER;
DECLARE VARIABLE V_PRINCIPAL INTEGER;
DECLARE VARIABLE V_AGENDA INTEGER;
DECLARE VARIABLE V_FECHA TIMESTAMP;
DECLARE VARIABLE V_DESCRIPCION BLOB SUB_TYPE 1;
DECLARE VARIABLE V_TIEMPO_AVISO INTEGER;
DECLARE VARIABLE V_REALIZADO SMALLINT;
DECLARE VARIABLE V_TIPO_AVISO VARCHAR(6);
DECLARE VARIABLE V_EJECUTABLE VARCHAR(80);
DECLARE VARIABLE V_MANDA_MAIL SMALLINT;
DECLARE VARIABLE V_COD_CONFIG INTEGER;
DECLARE VARIABLE V_COD_CREDITO INTEGER;
DECLARE VARIABLE V_COD_MEDIO INTEGER;
DECLARE VARIABLE V_FECHA_HASTA_EMISION TIMESTAMP;
DECLARE VARIABLE V_INTERNO SMALLINT;
DECLARE VARIABLE V_PARTE VARCHAR(32000);
DECLARE VARIABLE V_ID INTEGER;
DECLARE VARIABLE V_AGENDA_ID INTEGER;
DECLARE VARIABLE V_PRIMERO SMALLINT;
DECLARE VARIABLE V_LISTA VARCHAR(4000);
DECLARE VARIABLE V_RES_NEGOCIO INTEGER;
DECLARE VARIABLE V_MSJ_NEGOCIO VARCHAR(400);
DECLARE VARIABLE V_COD_USUARIO_A INTEGER;
DECLARE VARIABLE V_NOMBRE VARCHAR(100);
BEGIN
/*
  Nombre: PROC_MCP_GRABAR_EVENTO
  Descripcion: PÚBLICA (MCP). Alta, cambio o baja de un evento de agenda vinculado a un ticket o a
               una tarea (guardar_evento, design D10). Alta con PROC_GRABAR_EVENTO; cambio con
               PROC_MODIFICAR_EVENTO (borra asistentes y copias) y recarga de asistentes con
               PROC_INS_EVENTO_ASISTENTES; baja con el mismo patrón de borrado que
               PROC_MODIFICAR_EVENTO. El creador sale de PRV_MCP_SESION.
  Ultima modificacion: 2026-12-06

  Precondiciones:
  - Personas ya resueltas a COD_USUARIO por la tool: P_ASISTENTES es un CSV de COD_USUARIO. El
    primero es el dueño del evento (su agenda es la del evento principal; para un ticket, es "el
    usuario" del hito "Ticket agendado"); al resto se los carga como asistentes.
  - La tool abre la transacción y hace commit o rollback (design D3). Este SP no hace commit.
  - Los asistentes superpuestos los calcula la tool con PROC_MCP_LIST_AGENDA (modo OCUPADOS,
    P_EXCLUIR_EVENTO = este evento) en la misma transacción.

  Postcondiciones:
  - Error (1 fila, RESULTADO = 0), validado antes de grabar:
      NO_AUTORIZADO, SOLO_LECTURA,
      SIN_ACCESO     perfil 2 (sugiere dejar un mensaje en el ticket); ticket sin gestionarTicket;
                     tarea sin gestionarTareas; ticket, tarea o asistente fuera del alcance.
      INVALIDO       ticket y tarea a la vez; alta sin ticket ni tarea o sin inicio; fin anterior al
                     inicio; baja o cambio de un evento que no es de un ticket ni de una tarea;
                     cambio de su ticket o tarea; asistente sin agenda; título de más de 70
                     caracteres o descripción de más de 3000 en un cambio (límites de
                     PROC_MODIFICAR_EVENTO); baja de un evento que dejó hitos en el ticket
                     (MENSAJES_CLIENTES.COD_EVENTO, FK sin cascada: se da de baja desde JK3,
                     decidido el 2026-12-06); error de un SP de negocio con su mensaje.
      NO_ENCONTRADO  ENTIDAD 'evento', 'ticket', 'tarea' o 'persona'.
  - Un evento de tarea es siempre interno (P_INTERNO se ignora). Un evento nuevo de ticket es
    visible salvo P_INTERNO = 1; PROC_GRABAR_EVENTO deja el ticket en TICKAGEND con sus hitos.
  - Cambio: NULL en un parámetro = no cambia; sin P_ASISTENTES se recargan los de antes.
  - Alta sin P_ASISTENTES: el usuario de la sesión. Título por defecto (alta): "Ticket N: título"
    o "Tarea N: nombre", cortado a 70 caracteres para que el evento se pueda modificar después.
  - Éxito: 1 fila con RESULTADO = 1. Baja: BAJA = 1 y COD_EVENTO. Si no: el evento con la forma de
    PROC_MCP_LIST_AGENDA (ASISTENTES = "codUsuario|nombre;...") y ESTADO_TICKET, el estado
    público del ticket después de grabar (NULL para una tarea).
*/
  RESULTADO = 0;
  MENSAJE_ERROR = '';
  BAJA = 0;

  SELECT S.PERFIL, S.COD_USUARIO, S.SOLO_LECTURA, S.CAP_GESTIONAR_TAREAS, S.CAP_GESTIONAR_TICKET,
         S.COD_DESARROLLADOR
  FROM PRV_MCP_SESION S
  INTO :V_PERFIL, :V_COD_USUARIO, :V_SOLO_LECTURA, :V_CAP_TAREAS, :V_CAP_TICKET, :V_DES_SESION;
  IF (ROW_COUNT = 0) THEN
  BEGIN
    COD_ERROR = 'NO_AUTORIZADO';
    MENSAJE_ERROR = 'La sesión no tiene un usuario válido o el usuario está dado de baja';
    SUSPEND; EXIT;
  END
  IF (V_PERFIL = 2) THEN
  BEGIN
    COD_ERROR = 'SIN_ACCESO';
    MENSAJE_ERROR = 'Un usuario de cliente no puede agendar: dejá un mensaje en el ticket pidiendo la visita';
    SUSPEND; EXIT;
  END
  IF (V_SOLO_LECTURA = 1) THEN
  BEGIN
    COD_ERROR = 'SOLO_LECTURA';
    MENSAJE_ERROR = 'El usuario solo tiene permisos de lectura';
    SUSPEND; EXIT;
  END

  COD_ERROR = 'INVALIDO';
  IF (P_COD_RECLAMO IS NOT NULL AND P_COD_ASIGNACION IS NOT NULL) THEN
  BEGIN
    MENSAJE_ERROR = 'Un evento se vincula a un ticket o a una tarea, no a los dos';
    SUSPEND; EXIT;
  END
  IF (COALESCE(P_BAJA, 0) = 1 AND P_COD_EVENTO IS NULL) THEN
  BEGIN
    MENSAJE_ERROR = 'Para dar de baja un evento indicá su número';
    SUSPEND; EXIT;
  END

  /* ------------------------------------------------ evento existente (cambio o baja) */
  IF (P_COD_EVENTO IS NOT NULL) THEN
  BEGIN
    SELECT COALESCE(E.COD_EVENTO_PRINCIPAL, E.COD_EVENTO) FROM EVENTOS E
    WHERE E.COD_EVENTO = :P_COD_EVENTO
    INTO :V_PRINCIPAL;
    IF (V_PRINCIPAL IS NULL) THEN
    BEGIN
      COD_ERROR = 'NO_ENCONTRADO';
      ENTIDAD = 'evento';
      MENSAJE_ERROR = 'El evento ' || P_COD_EVENTO || ' no existe';
      SUSPEND; EXIT;
    END

    SELECT E.COD_AGENDA, E.FECHA, E.TODO_DIA, E.EVENTO, E.DESCRIPCION, E.TIEMPO_AVISO, E.REALIZADO,
           E.TIPO_AVISO, E.FECHA_EVENTO, E.EJECUTABLE, E.MANDA_MAIL, E.FECHA_HASTA, E.COD_CONFIGURACION,
           E.COD_CREDITO, E.COD_MEDIO_COBRO, E.FECHA_HASTA_EMISION, E.INTERNO, E.COD_RECLAMO,
           E.COD_ASIGNACION_JK3
    FROM EVENTOS E
    WHERE E.COD_EVENTO = :V_PRINCIPAL
    INTO :V_AGENDA, :V_FECHA, :TODO_DIA, :TITULO, :V_DESCRIPCION, :V_TIEMPO_AVISO, :V_REALIZADO,
         :V_TIPO_AVISO, :FECHA_EVENTO, :V_EJECUTABLE, :V_MANDA_MAIL, :FECHA_HASTA, :V_COD_CONFIG,
         :V_COD_CREDITO, :V_COD_MEDIO, :V_FECHA_HASTA_EMISION, :V_INTERNO, :COD_RECLAMO,
         :COD_ASIGNACION_JK3;

    IF (COD_RECLAMO IS NULL AND COD_ASIGNACION_JK3 IS NULL) THEN
    BEGIN
      MENSAJE_ERROR = 'El evento ' || V_PRINCIPAL || ' no está vinculado a un ticket ni a una tarea';
      SUSPEND; EXIT;
    END
    IF ((P_COD_RECLAMO IS NOT NULL AND P_COD_RECLAMO IS DISTINCT FROM COD_RECLAMO)
        OR (P_COD_ASIGNACION IS NOT NULL AND P_COD_ASIGNACION IS DISTINCT FROM COD_ASIGNACION_JK3)) THEN
    BEGIN
      MENSAJE_ERROR = 'No se puede cambiar el ticket o la tarea de un evento: dalo de baja y creá otro';
      SUSPEND; EXIT;
    END
    COD_EVENTO = V_PRINCIPAL;
  END
  ELSE
  BEGIN
    IF (P_COD_RECLAMO IS NULL AND P_COD_ASIGNACION IS NULL) THEN
    BEGIN
      MENSAJE_ERROR = 'Indicá el ticket o la tarea del evento';
      SUSPEND; EXIT;
    END
    COD_RECLAMO = P_COD_RECLAMO;
    COD_ASIGNACION_JK3 = P_COD_ASIGNACION;
  END

  /* ------------------------------------------------ capacidad y alcance del vínculo */
  IF (COD_RECLAMO IS NOT NULL) THEN
  BEGIN
    IF (NOT EXISTS (SELECT 1 FROM RECLAMOS R WHERE R.COD_RECLAMO = :COD_RECLAMO)) THEN
    BEGIN
      COD_ERROR = 'NO_ENCONTRADO';
      ENTIDAD = 'ticket';
      MENSAJE_ERROR = 'El ticket ' || COD_RECLAMO || ' no existe';
      SUSPEND; EXIT;
    END
    IF (V_CAP_TICKET = 0) THEN
    BEGIN
      COD_ERROR = 'SIN_ACCESO';
      MENSAJE_ERROR = 'El usuario no puede agendar tickets';
      SUSPEND; EXIT;
    END
    IF (FN_MCP_ACCESO_TICKET(:COD_RECLAMO) = 0) THEN
    BEGIN
      COD_ERROR = 'SIN_ACCESO';
      MENSAJE_ERROR = 'No tenés acceso al ticket ' || COD_RECLAMO;
      SUSPEND; EXIT;
    END
  END
  ELSE
  BEGIN
    IF (NOT EXISTS (SELECT 1 FROM ASIGNACION_JK3 A WHERE A.COD_ASIGNACION_JK3 = :COD_ASIGNACION_JK3)) THEN
    BEGIN
      COD_ERROR = 'NO_ENCONTRADO';
      ENTIDAD = 'tarea';
      MENSAJE_ERROR = 'La tarea ' || COD_ASIGNACION_JK3 || ' no existe';
      SUSPEND; EXIT;
    END
    IF (V_CAP_TAREAS = 0) THEN
    BEGIN
      COD_ERROR = 'SIN_ACCESO';
      IF (V_DES_SESION IS NULL) THEN
        MENSAJE_ERROR = 'El usuario no tiene un desarrollador asociado: no puede gestionar tareas';
      ELSE
        MENSAJE_ERROR = 'El usuario no puede gestionar tareas';
      SUSPEND; EXIT;
    END
    IF (V_PERFIL <> 0 AND FN_MCP_ACCESO_TAREA(:COD_ASIGNACION_JK3, 0) = 0) THEN
    BEGIN
      COD_ERROR = 'SIN_ACCESO';
      MENSAJE_ERROR = 'No tenés acceso a la tarea ' || COD_ASIGNACION_JK3;
      SUSPEND; EXIT;
    END
  END

  /* ------------------------------------------------ baja */
  IF (COALESCE(P_BAJA, 0) = 1) THEN
  BEGIN
    IF (EXISTS (SELECT 1 FROM MENSAJES_CLIENTES M
                WHERE M.COD_EVENTO = :COD_EVENTO
                   OR M.COD_EVENTO IN (SELECT C.COD_EVENTO FROM EVENTOS C WHERE C.COD_EVENTO_PRINCIPAL = :COD_EVENTO))) THEN
    BEGIN
      COD_ERROR = 'INVALIDO';
      MENSAJE_ERROR = 'El evento ' || COD_EVENTO || ' ya dejó hitos en el ticket: dalo de baja desde JK3';
      SUSPEND; EXIT;
    END

    DELETE FROM EVENTOS_USUARIOS
    WHERE COD_EVENTO = :COD_EVENTO
       OR COD_EVENTO IN (SELECT C.COD_EVENTO FROM EVENTOS C WHERE C.COD_EVENTO_PRINCIPAL = :COD_EVENTO);
    DELETE FROM EVENTOS WHERE COD_EVENTO_PRINCIPAL = :COD_EVENTO;
    DELETE FROM EVENTOS WHERE COD_EVENTO = :COD_EVENTO;

    BAJA = 1;
    RESULTADO = 1; MENSAJE_ERROR = ''; COD_ERROR = NULL;
    SUSPEND; EXIT;
  END

  /* ------------------------------------------------ fechas, visibilidad y título */
  FECHA_EVENTO = COALESCE(P_INICIO, FECHA_EVENTO);
  TODO_DIA = COALESCE(P_TODO_DIA, TODO_DIA, 0);
  FECHA_HASTA = COALESCE(P_FIN, FECHA_HASTA);
  IF (FECHA_EVENTO IS NULL) THEN
  BEGIN
    MENSAJE_ERROR = 'Indicá el inicio del evento';
    SUSPEND; EXIT;
  END
  IF (FECHA_HASTA IS NULL AND TODO_DIA = 1) THEN
    FECHA_HASTA = FECHA_EVENTO;
  IF (FECHA_HASTA IS NULL) THEN
  BEGIN
    MENSAJE_ERROR = 'Indicá el fin del evento o que es de todo el día';
    SUSPEND; EXIT;
  END
  IF (FECHA_HASTA < FECHA_EVENTO) THEN
  BEGIN
    MENSAJE_ERROR = 'El fin del evento no puede ser anterior al inicio';
    SUSPEND; EXIT;
  END

  IF (COD_ASIGNACION_JK3 IS NOT NULL) THEN
    V_INTERNO = 1;
  ELSE
    V_INTERNO = COALESCE(P_INTERNO, V_INTERNO, 0);

  IF (P_TITULO IS NOT NULL AND TRIM(P_TITULO) <> '') THEN
    TITULO = TRIM(P_TITULO);
  ELSE IF (TITULO IS NULL) THEN
  BEGIN
    IF (COD_RECLAMO IS NOT NULL) THEN
      SELECT LEFT('Ticket ' || R.COD_RECLAMO || ': ' || COALESCE(R.TITULO, ''), 70)
      FROM RECLAMOS R WHERE R.COD_RECLAMO = :COD_RECLAMO INTO :TITULO;
    ELSE
      SELECT LEFT('Tarea ' || A.COD_ASIGNACION_JK3 || ': ' || COALESCE(A.NOMBRE, ''), 70)
      FROM ASIGNACION_JK3 A WHERE A.COD_ASIGNACION_JK3 = :COD_ASIGNACION_JK3 INTO :TITULO;
  END

  IF (COD_EVENTO IS NOT NULL AND (CHAR_LENGTH(TITULO) > 70 OR CHAR_LENGTH(COALESCE(V_DESCRIPCION, '')) > 3000)) THEN
  BEGIN
    MENSAJE_ERROR = 'JK3 solo permite modificar eventos con título de hasta 70 caracteres y descripción de hasta 3000';
    SUSPEND; EXIT;
  END

  /* ------------------------------------------------ asistentes */
  V_LISTA = '';
  IF (P_ASISTENTES IS NULL AND COD_EVENTO IS NULL) THEN
    P_ASISTENTES = V_COD_USUARIO;

  IF (P_ASISTENTES IS NOT NULL) THEN
  BEGIN
    V_PRIMERO = 1;
    FOR
      SELECT TRIM(S.PART) FROM SPLIT_STRING_DELIMITADOR(:P_ASISTENTES, ',', '') S
      WHERE TRIM(S.PART) <> ''
      INTO :V_PARTE
    DO
    BEGIN
      IF (NOT (V_PARTE SIMILAR TO '[0-9]{1,9}')) THEN
      BEGIN
        MENSAJE_ERROR = 'Asistente inválido: ' || LEFT(V_PARTE, 50);
        SUSPEND; EXIT;
      END
      V_ID = CAST(V_PARTE AS INTEGER);
      V_AGENDA_ID = NULL;
      SELECT U.COD_AGENDA_EVENTO FROM USUARIOS U
      WHERE U.COD_USUARIO = :V_ID AND U.FECHA_BAJA IS NULL
      INTO :V_AGENDA_ID;
      IF (ROW_COUNT = 0) THEN
      BEGIN
        COD_ERROR = 'NO_ENCONTRADO';
        ENTIDAD = 'persona';
        MENSAJE_ERROR = 'La persona ' || V_ID || ' no existe o está dada de baja';
        SUSPEND; EXIT;
      END
      IF (V_PERFIL <> 0 AND NOT EXISTS (
            SELECT 1 FROM PROC_MCP_RESOLVER_NOMBRE('persona', NULL, 1, :V_ID) R WHERE R.RESULTADO = 1)) THEN
      BEGIN
        COD_ERROR = 'SIN_ACCESO';
        MENSAJE_ERROR = 'No podés agendar a la persona ' || V_ID;
        SUSPEND; EXIT;
      END
      IF (V_AGENDA_ID IS NULL) THEN
      BEGIN
        MENSAJE_ERROR = 'La persona ' || V_ID || ' no tiene agenda en JK3';
        SUSPEND; EXIT;
      END
      IF (V_PRIMERO = 1) THEN
      BEGIN
        V_AGENDA = V_AGENDA_ID;   /* el primero es el dueño del evento */
        V_PRIMERO = 0;
      END
      ELSE IF (NOT ((';' || V_LISTA || ';') CONTAINING (';' || V_AGENDA_ID || ',' || V_ID || ';'))) THEN
        V_LISTA = V_LISTA || IIF(V_LISTA = '', '', ';') || V_AGENDA_ID || ',' || V_ID;
    END
  END
  ELSE
  BEGIN
    /* Cambio sin asistentes: los de antes (copias: agenda y creador; EVENTOS_USUARIOS del principal). */
    FOR
      SELECT C.COD_AGENDA || ',' || C.COD_USUARIO_CREADOR
      FROM EVENTOS C
      WHERE C.COD_EVENTO_PRINCIPAL = :COD_EVENTO AND C.COD_USUARIO_CREADOR IS NOT NULL
      UNION
      SELECT :V_AGENDA || ',' || EU.COD_USUARIO
      FROM EVENTOS_USUARIOS EU
      WHERE EU.COD_EVENTO = :COD_EVENTO
      INTO :V_PARTE
    DO
      V_LISTA = V_LISTA || IIF(V_LISTA = '', '', ';') || V_PARTE;
  END

  /* ------------------------------------------------ alta o cambio */
  IF (COD_EVENTO IS NULL) THEN
  BEGIN
    SELECT N.RESULTADO, N.MENSAJE_ERROR, N.COD_EVENTO_RESULTADO
    FROM PROC_GRABAR_EVENTO(
           CURRENT_TIMESTAMP,     /* FECHA */
           :V_AGENDA,             /* COD_AGENDA: la del dueño */
           :TITULO,               /* EVENTO */
           NULL,                  /* DESCRIPCION */
           :TODO_DIA,             /* TODO_DIA */
           10, 0, 'Minuto',       /* TIEMPO_AVISO, REALIZADO, TIPO_AVISO: como JK3 */
           :FECHA_EVENTO,         /* FECHA_EVENTO */
           NULL, 1,               /* EJECUTABLE, MANDA_MAIL: como JK3 */
           :FECHA_HASTA,          /* FECHA_HASTA */
           :V_COD_USUARIO,        /* COD_USUARIO_CREADOR: siempre la sesión */
           NULL, NULL, NULL, NULL, NULL, /* configuración, crédito, medio de cobro, emisión, mensaje */
           :COD_RECLAMO,          /* COD_RECLAMO */
           :V_INTERNO,            /* P_INTERNO */
           :COD_ASIGNACION_JK3) N /* COD_ASIGNACION_JK3 */
    INTO :V_RES_NEGOCIO, :V_MSJ_NEGOCIO, :COD_EVENTO;
    IF (COALESCE(V_RES_NEGOCIO, 0) <> 1 OR COD_EVENTO IS NULL) THEN
    BEGIN
      COD_ERROR = 'INVALIDO';
      MENSAJE_ERROR = COALESCE(NULLIF(TRIM(V_MSJ_NEGOCIO), ''), 'No se pudo grabar el evento');
      COD_EVENTO = NULL;
      SUSPEND; EXIT;
    END
  END
  ELSE
  BEGIN
    SELECT N.RESULTADO, N.MENSAJE_ERROR
    FROM PROC_MODIFICAR_EVENTO(
           :COD_EVENTO, :V_FECHA, :V_AGENDA, :TITULO, :V_DESCRIPCION, :TODO_DIA, :V_TIEMPO_AVISO,
           :V_REALIZADO, :V_TIPO_AVISO, :FECHA_EVENTO, :V_EJECUTABLE, :V_MANDA_MAIL, :FECHA_HASTA,
           :V_COD_CONFIG, :V_COD_CREDITO, :V_COD_MEDIO, :V_FECHA_HASTA_EMISION, :V_INTERNO,
           :COD_ASIGNACION_JK3) N
    INTO :V_RES_NEGOCIO, :V_MSJ_NEGOCIO;
    IF (COALESCE(V_RES_NEGOCIO, 0) <> 1) THEN
    BEGIN
      COD_ERROR = 'INVALIDO';
      MENSAJE_ERROR = COALESCE(NULLIF(TRIM(V_MSJ_NEGOCIO), ''), 'No se pudo modificar el evento');
      SUSPEND; EXIT;
    END
  END

  IF (V_LISTA <> '') THEN
  BEGIN
    SELECT N.RESULTADO, N.MENSAJE_ERROR
    FROM PROC_INS_EVENTO_ASISTENTES(:COD_EVENTO, :V_LISTA) N
    INTO :V_RES_NEGOCIO, :V_MSJ_NEGOCIO;
    IF (COALESCE(V_RES_NEGOCIO, 0) <> 1) THEN
    BEGIN
      COD_ERROR = 'INVALIDO';
      MENSAJE_ERROR = COALESCE(NULLIF(TRIM(V_MSJ_NEGOCIO), ''), 'No se pudieron cargar los asistentes');
      SUSPEND; EXIT;
    END
  END

  /* ------------------------------------------------ respuesta: el evento como quedó */
  SELECT E.FECHA_EVENTO, E.FECHA_HASTA, E.TODO_DIA, E.EVENTO,
         IIF(E.COD_RECLAMO IS NOT NULL AND COALESCE(E.INTERNO, 0) = 0, 1, 0)
  FROM EVENTOS E WHERE E.COD_EVENTO = :COD_EVENTO
  INTO :FECHA_EVENTO, :FECHA_HASTA, :TODO_DIA, :TITULO, :VISIBLE_CLIENTE;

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
    INTO :V_COD_USUARIO_A, :V_NOMBRE
  DO
    ASISTENTES = ASISTENTES || IIF(ASISTENTES = '', '', ';') || V_COD_USUARIO_A || '|' || COALESCE(V_NOMBRE, '');

  IF (COD_RECLAMO IS NOT NULL) THEN
    SELECT B.ESTADO
    FROM PRV_MCP_TICKETS_BASE(:COD_RECLAMO, NULL, NULL, NULL, NULL, 0, NULL, NULL, NULL, NULL) B
    INTO :ESTADO_TICKET;

  RESULTADO = 1;
  MENSAJE_ERROR = '';
  COD_ERROR = NULL;
  SUSPEND;
END^

SET TERM ; ^
