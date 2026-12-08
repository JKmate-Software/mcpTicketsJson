-- Change: tickets-etapa-3-facturacion-metricas | Task: 1.4 | Base: crear | Por: agente | Aplicado: 2026-12-07
-- Objetivo: resolver también equipos por nombre (P_TIPO = 'equipo'), para filtrar horas y métricas por equipo (design D9).
-- Inverso: ver rollback/03-PROC_MCP_RESOLVER_NOMBRE-equipo-rollback.sql

SET TERM ^ ;

CREATE OR ALTER PROCEDURE PROC_MCP_RESOLVER_NOMBRE (
  P_TIPO   VARCHAR(20),
  P_TEXTO  VARCHAR(100),
  P_LIMITE INTEGER,
  P_ID     INTEGER
)
RETURNS (
  RESULTADO     SMALLINT,
  MENSAJE_ERROR VARCHAR(255),
  COD_ERROR     VARCHAR(20),
  ENTIDAD       VARCHAR(30),
  ID            INTEGER,
  NOMBRE        VARCHAR(200),
  PUNTAJE       NUMERIC(3,2),
  TOTAL         INTEGER
)
AS
DECLARE VARIABLE V_PERFIL SMALLINT;
DECLARE VARIABLE V_COD_USUARIO INTEGER;
DECLARE VARIABLE V_YO INTEGER;
DECLARE VARIABLE V_TEXTO VARCHAR(100);
DECLARE VARIABLE V_I SMALLINT;
DECLARE VARIABLE V_ALIAS VARCHAR(30);
DECLARE VARIABLE V_ESTADO VARCHAR(30);
DECLARE VARIABLE V_EMITIDOS INTEGER;
DECLARE VARIABLE V_LIMITE INTEGER;
BEGIN
/*
  Nombre: PROC_MCP_RESOLVER_NOMBRE
  Descripcion: PÚBLICA (MCP). Candidatos para un nombre recibido por una tool, filtrados por el
               alcance de la sesión (PRV_MCP_SESION / FN_MCP_ACCESO_*). Lo usa resolver_nombre y
               el helper de nombres de las escrituras, ANTES de abrir la transacción de escritura.
  Ultima modificacion: 2026-12-07 (etapa 3: tipo equipo)

  Parámetros:
  - P_TIPO: persona | desarrollador | cliente | proximaAccion | tipoTarea | columnaTablero | equipo.
  - P_TEXTO: al menos 2 caracteres (sin contar espacios). Se ignora si viene P_ID.
  - P_LIMITE: 1..50 (NULL = 10).
  - P_ID: opcional. Valida que ese id exista y esté en el alcance (para enteros recibidos por una
    tool): 0 o 1 fila con PUNTAJE 1. No aplica a columnaTablero.

  Postcondiciones:
  - Error (1 fila, RESULTADO = 0): COD_ERROR INVALIDO por tipo desconocido, texto corto o límite
    fuera de rango; NO_AUTORIZADO si la sesión no tiene un usuario válido (sin usuario, inexistente
    o dado de baja: PRV_MCP_SESION sin fila).
  - Si no: hasta P_LIMITE filas ordenadas por PUNTAJE desc y NOMBRE, cada una con TOTAL =
    coincidencias dentro del alcance. Cero filas = ninguna coincidencia.
  - PUNTAJE (comparación sin mayúsculas ni acentos, COLLATE ES_ES_CI_AI): 1 nombre completo igual,
    0.8 empieza con el texto, 0.5 lo contiene.
  - Fuentes y alcance:
      persona        USUARIOS sin FECHA_BAJA (id = COD_USUARIO, nombre = COALESCE(NOMBRE, ALIAS)).
                     Perfil 0 todos; perfil 1 él, sus compañeros de equipo externo
                     (FN_MCP_ACCESO_DESARROLLADOR) y los usuarios de sus clientes; perfil 2 los
                     usuarios de su empresa (CLIENTES_USUARIOS).
      desarrollador  DESARROLLADORES activos (id = COD_DESARROLLADOR, nombre canónico de
                     listado-tareas), con FN_MCP_ACCESO_DESARROLLADOR.
      cliente        CLIENTES.NOMBRE, con FN_MCP_ACCESO_CLIENTE.
      proximaAccion  RESULTADOS_RECLAMOS con ACTIVO = 1 (id = COD_RESULTADO_RECLAMO).
      tipoTarea      TIPO_ASIGNACION_JK3.NOMBRE.
      columnaTablero alias fijos de estado (design D6): id = orden 1..6, nombre = ESTADO_ASIGNACION.
                     Coincide por el alias o por el estado.
      equipo         EQUIPOS_DESARROLLADORES activos (FECHA_BAJA NULL; id = COD_EQUIPO_DES, nombre =
                     DESCRIPCION). Perfil 0 todos; perfil 1 los que integra o lidera; perfil 2
                     ninguno. No filtra por PRV_MCP_ALCANCE_METRICAS: las métricas de un equipo fuera
                     de alcance las rechaza PROC_MCP_MET_TAREAS (design D9 de
                     tickets-etapa-3-facturacion-metricas).
  - No modifica datos.
*/
  RESULTADO = 0; COD_ERROR = 'INVALIDO'; ENTIDAD = NULL; TOTAL = 0;
  V_TEXTO = TRIM(COALESCE(P_TEXTO, ''));
  V_LIMITE = COALESCE(P_LIMITE, 10);

  IF (COALESCE(P_TIPO, '') NOT IN ('persona', 'desarrollador', 'cliente', 'proximaAccion', 'tipoTarea', 'columnaTablero', 'equipo')) THEN
  BEGIN
    MENSAJE_ERROR = 'Tipo inválido. Valores: persona, desarrollador, cliente, proximaAccion, tipoTarea, columnaTablero, equipo';
    SUSPEND; EXIT;
  END
  IF (P_ID IS NULL AND CHAR_LENGTH(V_TEXTO) < 2) THEN
  BEGIN MENSAJE_ERROR = 'El texto a buscar debe tener al menos 2 caracteres'; SUSPEND; EXIT; END
  IF (V_LIMITE < 1 OR V_LIMITE > 50) THEN
  BEGIN MENSAJE_ERROR = 'El límite debe estar entre 1 y 50'; SUSPEND; EXIT; END

  SELECT S.PERFIL, S.COD_USUARIO, S.COD_DESARROLLADOR FROM PRV_MCP_SESION S
  INTO :V_PERFIL, :V_COD_USUARIO, :V_YO;
  IF (ROW_COUNT = 0) THEN
  BEGIN MENSAJE_ERROR = 'La sesión no tiene un usuario válido o el usuario está dado de baja'; COD_ERROR = 'NO_AUTORIZADO'; SUSPEND; EXIT; END

  RESULTADO = 1; MENSAJE_ERROR = ''; COD_ERROR = NULL;

  IF (P_TIPO = 'persona') THEN
    FOR
      SELECT COUNT(*) OVER (), X.ID, X.NOMBRE,
             CASE WHEN :P_ID IS NOT NULL OR X.NOMBRE COLLATE ES_ES_CI_AI = :V_TEXTO THEN 1
                  WHEN X.NOMBRE COLLATE ES_ES_CI_AI STARTING WITH :V_TEXTO THEN 0.8
                  ELSE 0.5 END AS P
      FROM (SELECT U.COD_USUARIO AS ID, COALESCE(U.NOMBRE, U.ALIAS) AS NOMBRE, U.COD_DESARROLLADOR AS COD_DES
            FROM USUARIOS U
            WHERE U.FECHA_BAJA IS NULL) X
      WHERE (:P_ID IS NULL OR X.ID = :P_ID)
        AND (:P_ID IS NOT NULL OR X.NOMBRE COLLATE ES_ES_CI_AI CONTAINING :V_TEXTO)
        AND (:V_PERFIL = 0
             OR X.ID = :V_COD_USUARIO
             OR (:V_PERFIL = 1 AND X.COD_DES IS NOT NULL AND FN_MCP_ACCESO_DESARROLLADOR(X.COD_DES) = 1)
             OR (:V_PERFIL = 1 AND EXISTS (SELECT 1 FROM CLIENTES_USUARIOS CU
                                          WHERE CU.COD_USUARIO = X.ID
                                            AND FN_MCP_ACCESO_CLIENTE(CU.COD_CLIENTE) = 1))
             OR (:V_PERFIL = 2 AND EXISTS (SELECT 1 FROM CLIENTES_USUARIOS CU
                                          JOIN CLIENTES_USUARIOS YO ON YO.COD_CLIENTE = CU.COD_CLIENTE
                                          WHERE CU.COD_USUARIO = X.ID
                                            AND YO.COD_USUARIO = :V_COD_USUARIO)))
      ORDER BY 4 DESC, X.NOMBRE
      FETCH FIRST :V_LIMITE ROWS ONLY
      INTO :TOTAL, :ID, :NOMBRE, :PUNTAJE
    DO SUSPEND;

  ELSE IF (P_TIPO = 'desarrollador') THEN
    FOR
      SELECT COUNT(*) OVER (), X.ID, X.NOMBRE,
             CASE WHEN :P_ID IS NOT NULL OR X.NOMBRE COLLATE ES_ES_CI_AI = :V_TEXTO THEN 1
                  WHEN X.NOMBRE COLLATE ES_ES_CI_AI STARTING WITH :V_TEXTO THEN 0.8
                  ELSE 0.5 END AS P
      FROM (SELECT D.COD_DESARROLLADOR AS ID,
                   CAST(COALESCE((SELECT FIRST 1 COALESCE(U.NOMBRE, U.ALIAS)
                                  FROM USUARIOS U
                                  WHERE U.COD_DESARROLLADOR = D.COD_DESARROLLADOR
                                  ORDER BY IIF(U.ALIAS STARTING WITH 'DEV-', 1, 0), U.COD_USUARIO), D.NOMBRE)
                        AS VARCHAR(100) CHARACTER SET ISO8859_1) AS NOMBRE
            FROM DESARROLLADORES D
            WHERE (:P_ID IS NOT NULL OR COALESCE(D.ACTIVO, 1) = 1)) X
      WHERE (:P_ID IS NULL OR X.ID = :P_ID)
        AND (:P_ID IS NOT NULL OR X.NOMBRE COLLATE ES_ES_CI_AI CONTAINING :V_TEXTO)
        AND (:V_PERFIL = 0 OR FN_MCP_ACCESO_DESARROLLADOR(X.ID) = 1)
      ORDER BY 4 DESC, X.NOMBRE
      FETCH FIRST :V_LIMITE ROWS ONLY
      INTO :TOTAL, :ID, :NOMBRE, :PUNTAJE
    DO SUSPEND;

  ELSE IF (P_TIPO = 'cliente') THEN
    FOR
      SELECT COUNT(*) OVER (), C.COD_CLIENTE, C.NOMBRE,
             CASE WHEN :P_ID IS NOT NULL OR C.NOMBRE COLLATE ES_ES_CI_AI = :V_TEXTO THEN 1
                  WHEN C.NOMBRE COLLATE ES_ES_CI_AI STARTING WITH :V_TEXTO THEN 0.8
                  ELSE 0.5 END AS P
      FROM CLIENTES C
      WHERE (:P_ID IS NULL OR C.COD_CLIENTE = :P_ID)
        AND (:P_ID IS NOT NULL OR C.NOMBRE COLLATE ES_ES_CI_AI CONTAINING :V_TEXTO)
        AND (:V_PERFIL = 0 OR FN_MCP_ACCESO_CLIENTE(C.COD_CLIENTE) = 1)
      ORDER BY 4 DESC, C.NOMBRE
      FETCH FIRST :V_LIMITE ROWS ONLY
      INTO :TOTAL, :ID, :NOMBRE, :PUNTAJE
    DO SUSPEND;

  ELSE IF (P_TIPO = 'proximaAccion') THEN
    FOR
      SELECT COUNT(*) OVER (), R.COD_RESULTADO_RECLAMO, R.DESCRIPCION,
             CASE WHEN :P_ID IS NOT NULL OR R.DESCRIPCION COLLATE ES_ES_CI_AI = :V_TEXTO THEN 1
                  WHEN R.DESCRIPCION COLLATE ES_ES_CI_AI STARTING WITH :V_TEXTO THEN 0.8
                  ELSE 0.5 END AS P
      FROM RESULTADOS_RECLAMOS R
      WHERE R.ACTIVO = 1
        AND (:P_ID IS NULL OR R.COD_RESULTADO_RECLAMO = :P_ID)
        AND (:P_ID IS NOT NULL OR R.DESCRIPCION COLLATE ES_ES_CI_AI CONTAINING :V_TEXTO)
      ORDER BY 4 DESC, R.DESCRIPCION
      FETCH FIRST :V_LIMITE ROWS ONLY
      INTO :TOTAL, :ID, :NOMBRE, :PUNTAJE
    DO SUSPEND;

  ELSE IF (P_TIPO = 'tipoTarea') THEN
    FOR
      SELECT COUNT(*) OVER (), T.COD_TIPO_ASIGNACION_JK3, T.NOMBRE,
             CASE WHEN :P_ID IS NOT NULL OR T.NOMBRE COLLATE ES_ES_CI_AI = :V_TEXTO THEN 1
                  WHEN T.NOMBRE COLLATE ES_ES_CI_AI STARTING WITH :V_TEXTO THEN 0.8
                  ELSE 0.5 END AS P
      FROM TIPO_ASIGNACION_JK3 T
      WHERE (:P_ID IS NULL OR T.COD_TIPO_ASIGNACION_JK3 = :P_ID)
        AND (:P_ID IS NOT NULL OR T.NOMBRE COLLATE ES_ES_CI_AI CONTAINING :V_TEXTO)
      ORDER BY 4 DESC, T.NOMBRE
      FETCH FIRST :V_LIMITE ROWS ONLY
      INTO :TOTAL, :ID, :NOMBRE, :PUNTAJE
    DO SUSPEND;

  ELSE IF (P_TIPO = 'equipo') THEN
    FOR
      SELECT COUNT(*) OVER (), E.COD_EQUIPO_DES, E.DESCRIPCION,
             CASE WHEN :P_ID IS NOT NULL OR E.DESCRIPCION COLLATE ES_ES_CI_AI = :V_TEXTO THEN 1
                  WHEN E.DESCRIPCION COLLATE ES_ES_CI_AI STARTING WITH :V_TEXTO THEN 0.8
                  ELSE 0.5 END AS P
      FROM EQUIPOS_DESARROLLADORES E
      WHERE E.FECHA_BAJA IS NULL
        AND (:P_ID IS NULL OR E.COD_EQUIPO_DES = :P_ID)
        AND (:P_ID IS NOT NULL OR E.DESCRIPCION COLLATE ES_ES_CI_AI CONTAINING :V_TEXTO)
        AND (:V_PERFIL = 0
             OR (:V_PERFIL = 1 AND :V_YO IS NOT NULL
                 AND (E.COD_DESARROLLADOR_LIDER = :V_YO
                      OR EXISTS (SELECT 1 FROM EQUIPOS_DES_INTEGRANTES I
                                 WHERE I.COD_EQUIPO_DES = E.COD_EQUIPO_DES
                                   AND I.COD_DESARROLLADOR = :V_YO))))
      ORDER BY 4 DESC, E.DESCRIPCION
      FETCH FIRST :V_LIMITE ROWS ONLY
      INTO :TOTAL, :ID, :NOMBRE, :PUNTAJE
    DO SUSPEND;

  ELSE
  BEGIN
    /* columnaTablero: alias fijos (design D6; confirmados en la tarea 4.4, con 'archivada').
       Dos pasadas: la primera cuenta (TOTAL), la segunda emite primero las exactas. */
    TOTAL = 0;
    V_I = 1;
    WHILE (V_I <= 6) DO
    BEGIN
      V_ALIAS = DECODE(V_I, 1, 'por iniciar', 2, 'en curso', 3, 'reabierta', 4, 'en revision', 5, 'terminada', 6, 'archivada');
      V_ESTADO = DECODE(V_I, 1, 'POR INICIAR', 2, 'INICIADA', 3, 'REABIERTO', 4, 'FINALIZA DESARROLLO', 5, 'FINALIZADA', 6, 'ARCHIVADO');
      IF (CAST(V_ALIAS AS VARCHAR(30) CHARACTER SET ISO8859_1) COLLATE ES_ES_CI_AI CONTAINING V_TEXTO
          OR CAST(V_ESTADO AS VARCHAR(30) CHARACTER SET ISO8859_1) COLLATE ES_ES_CI_AI CONTAINING V_TEXTO) THEN
        TOTAL = TOTAL + 1;
      V_I = V_I + 1;
    END
    V_EMITIDOS = 0;
    V_I = 1;
    WHILE (V_I <= 12 AND V_EMITIDOS < V_LIMITE) DO
    BEGIN
      /* Vueltas 1..6: coincidencias exactas; 7..12: el resto. */
      V_ALIAS = DECODE(MOD(V_I - 1, 6) + 1, 1, 'por iniciar', 2, 'en curso', 3, 'reabierta', 4, 'en revision', 5, 'terminada', 6, 'archivada');
      V_ESTADO = DECODE(MOD(V_I - 1, 6) + 1, 1, 'POR INICIAR', 2, 'INICIADA', 3, 'REABIERTO', 4, 'FINALIZA DESARROLLO', 5, 'FINALIZADA', 6, 'ARCHIVADO');
      IF (CAST(V_ALIAS AS VARCHAR(30) CHARACTER SET ISO8859_1) COLLATE ES_ES_CI_AI = V_TEXTO
          OR CAST(V_ESTADO AS VARCHAR(30) CHARACTER SET ISO8859_1) COLLATE ES_ES_CI_AI = V_TEXTO) THEN
        PUNTAJE = 1;
      ELSE IF (CAST(V_ALIAS AS VARCHAR(30) CHARACTER SET ISO8859_1) COLLATE ES_ES_CI_AI STARTING WITH V_TEXTO
               OR CAST(V_ESTADO AS VARCHAR(30) CHARACTER SET ISO8859_1) COLLATE ES_ES_CI_AI STARTING WITH V_TEXTO) THEN
        PUNTAJE = 0.8;
      ELSE IF (CAST(V_ALIAS AS VARCHAR(30) CHARACTER SET ISO8859_1) COLLATE ES_ES_CI_AI CONTAINING V_TEXTO
               OR CAST(V_ESTADO AS VARCHAR(30) CHARACTER SET ISO8859_1) COLLATE ES_ES_CI_AI CONTAINING V_TEXTO) THEN
        PUNTAJE = 0.5;
      ELSE
        PUNTAJE = 0;
      IF ((V_I <= 6 AND PUNTAJE = 1) OR (V_I > 6 AND PUNTAJE > 0 AND PUNTAJE < 1)) THEN
      BEGIN
        ID = MOD(V_I - 1, 6) + 1;
        NOMBRE = V_ESTADO;
        V_EMITIDOS = V_EMITIDOS + 1;
        SUSPEND;
      END
      V_I = V_I + 1;
    END
  END
END^

SET TERM ; ^
