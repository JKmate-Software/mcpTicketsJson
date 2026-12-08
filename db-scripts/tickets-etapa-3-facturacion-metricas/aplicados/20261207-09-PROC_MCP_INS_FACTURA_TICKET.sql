-- Change: tickets-etapa-3-facturacion-metricas | Task: 4.1 | Base: crear | Por: agente | Aplicado: 2026-12-07
-- Objetivo: vincular_factura: busca la factura por número (completo o sin la letra), valida sesión, ticket y factura, y delega en PROC_ASOCIAR_FACTURA_TICKET de JK3 (design D8).
-- Inverso: DROP PROCEDURE PROC_MCP_INS_FACTURA_TICKET;

SET TERM ^ ;

CREATE OR ALTER PROCEDURE PROC_MCP_INS_FACTURA_TICKET (
  P_COD_RECLAMO INTEGER,
  P_FACTURA     VARCHAR(30)
)
RETURNS (
  RESULTADO               SMALLINT,
  MENSAJE_ERROR           VARCHAR(500),
  COD_ERROR               VARCHAR(20),
  ENTIDAD                 VARCHAR(30),
  COD_TALONARIO           INTEGER,
  COMPROBANTE             VARCHAR(15),
  FECHA_FACTURA           DATE,
  IMPORTE                 NUMERIC(18,3),
  COD_CLIENTE_FACTURA     INTEGER,
  CLIENTE_FACTURA         VARCHAR(100),
  COD_RECLAMO             INTEGER,
  COD_CLIENTE_TICKET      INTEGER,
  CLIENTE_TICKET          VARCHAR(100),
  OTRO_CLIENTE            SMALLINT,
  ESTADO                  TYPE OF COLUMN ESTADOS_RECLAMOS.ESTADO,
  COD_RESULTADO_RECLAMO   INTEGER,
  RESULTADO_RECLAMO       TYPE OF COLUMN RESULTADOS_RECLAMOS.DESCRIPCION,
  COD_RESULTADO_ANTERIOR  INTEGER,
  RESULTADO_ANTERIOR      TYPE OF COLUMN RESULTADOS_RECLAMOS.DESCRIPCION,
  COLA                    VARCHAR(25),
  PROXIMA_ACCION_DE       VARCHAR(7),
  COD_MENSAJE_CLIENTE     INTEGER
)
AS
DECLARE VARIABLE V_COD_USUARIO INTEGER;
DECLARE VARIABLE V_CAP_FACTURAR SMALLINT;
DECLARE VARIABLE V_SOLO_LECTURA SMALLINT;
DECLARE VARIABLE V_FINALIZADO SMALLINT;
DECLARE VARIABLE V_COD_ESTADO INTEGER;
DECLARE VARIABLE V_DIAS INTEGER;
DECLARE VARIABLE V_FACTURA VARCHAR(30);
DECLARE VARIABLE V_CON_LETRA SMALLINT;
DECLARE VARIABLE V_LETRAS VARCHAR(27) = '-ABCDEFGHIJKLMNOPQRSTUVWXYZ';
DECLARE VARIABLE V_I INTEGER;
DECLARE VARIABLE V_NRO VARCHAR(15);
DECLARE VARIABLE V_COD_TIPO_OT INTEGER;
DECLARE VARIABLE V_TAL INTEGER;
DECLARE VARIABLE V_NRO_HALLADO VARCHAR(15);
DECLARE VARIABLE V_TIPO VARCHAR(25);
DECLARE VARIABLE V_COD_TIPO INTEGER;
DECLARE VARIABLE V_ANULADO SMALLINT;
DECLARE VARIABLE V_VALIDAS INTEGER = 0;
DECLARE VARIABLE V_OT INTEGER = 0;
DECLARE VARIABLE V_ANULADAS INTEGER = 0;
DECLARE VARIABLE V_OTRO_TIPO INTEGER = 0;
DECLARE VARIABLE V_TIPO_HALLADO VARCHAR(25);
DECLARE VARIABLE V_OK SMALLINT;
DECLARE VARIABLE V_MSJ_NEGOCIO VARCHAR(500);
BEGIN
/*
  Nombre: PROC_MCP_INS_FACTURA_TICKET
  Descripcion: PÚBLICA (MCP). vincular_factura: vincula una factura de venta a un ticket y lo deja
               FACTURADO. Busca la factura por su número, valida sesión, ticket y factura con sus
               propios códigos de error, y delega la grabación en PROC_ASOCIAR_FACTURA_TICKET de JK3
               (la misma que usa abm/detalleTicketInterno), con el usuario de la sesión.
  Ultima modificacion: 2026-12-07

  Precondiciones:
  - La tool abre la transacción y hace commit o rollback de todo (previsualizar = rollback
    siempre). Este SP no hace commit.
  - P_FACTURA es el número del comprobante completo (A-0002-00010208) o sin la letra
    (0002-00010208); se compara sin espacios y en mayúsculas.
  - Macros TPORDNTRAB (tipo de comprobante de las órdenes de trabajo de horas) y TICKFACTDO
    (resultado FACTURADO) en CONFIGURACION_GENERAL.

  Postcondiciones:
  - Error (RESULTADO = 0), todo validado antes de grabar, en este orden:
      NO_AUTORIZADO  sesión sin usuario válido.
      SOLO_LECTURA   sin capacidad facturar y sin ninguna capacidad de escritura (gerencia).
      SIN_ACCESO     sin capacidad facturar (PRV_MCP_SESION.CAP_FACTURAR).
      INVALIDO       número de factura vacío o de más de 15 caracteres.
      NO_ENCONTRADO  ENTIDAD 'ticket': no existe o FN_MCP_ACCESO_TICKET = 0 (no se distingue,
                     para no revelar tickets ajenos).
      INVALIDO       ticket ya finalizado.
      NO_ENCONTRADO  ENTIDAD 'factura': ninguna factura no anulada con ese número; el mensaje dice
                     si el número es de una orden de trabajo de horas, de una factura anulada o de
                     otro tipo de comprobante.
      AMBIGUO        más de una factura con ese número (número sin letra o talonarios distintos):
                     UNA FILA POR CANDIDATO, todas con RESULTADO = 0 y COD_ERROR = 'AMBIGUO', con
                     COD_TALONARIO, COMPROBANTE, FECHA_FACTURA, IMPORTE y el cliente de la factura.
      INVALIDO       la factura ya está vinculada a este ticket.
      INVALIDO       PROC_ASOCIAR_FACTURA_TICKET respondió RESULTADO <> 1 (su texto en el mensaje).
  - Factura de otro cliente: NO se rechaza (decisión del usuario, 2026-12-07; JK3 lo permite).
    OTRO_CLIENTE = 1 si los dos clientes son conocidos y distintos.
  - Éxito: 1 fila con RESULTADO = 1: la factura, los dos clientes, OTRO_CLIENTE, el resultado
    anterior y el ticket después de grabar (PRV_MCP_TICKETS_BASE, FN_MCP_COLA_TICKET,
    FN_MCP_PROX_ACCION_DE) y COD_MENSAJE_CLIENTE del hito ASOC_FACTURA.
  - Graba solo a través de PROC_ASOCIAR_FACTURA_TICKET: RECLAMOS_COMPROBANTES, el hito "Estado
    cambiado a ..." si cambia el estado, y el hito ASOC_FACTURA (consume GEN_MENSAJES_CLIENTES).
*/
  RESULTADO = 0;
  MENSAJE_ERROR = '';
  COD_RECLAMO = P_COD_RECLAMO;
  OTRO_CLIENTE = 0;

  /* 1. Sesión y capacidad */
  SELECT S.COD_USUARIO, S.CAP_FACTURAR, S.SOLO_LECTURA
  FROM PRV_MCP_SESION S
  INTO :V_COD_USUARIO, :V_CAP_FACTURAR, :V_SOLO_LECTURA;
  IF (ROW_COUNT = 0) THEN
  BEGIN
    COD_ERROR = 'NO_AUTORIZADO';
    MENSAJE_ERROR = 'La sesión no tiene un usuario válido o el usuario está dado de baja';
    SUSPEND; EXIT;
  END
  IF (COALESCE(V_CAP_FACTURAR, 0) = 0) THEN
  BEGIN
    IF (V_SOLO_LECTURA = 1) THEN
    BEGIN
      COD_ERROR = 'SOLO_LECTURA';
      MENSAJE_ERROR = 'El usuario solo tiene permisos de lectura';
    END
    ELSE
    BEGIN
      COD_ERROR = 'SIN_ACCESO';
      MENSAJE_ERROR = 'El usuario no tiene permiso para facturar (Permite facturar en su usuario de JK3)';
    END
    SUSPEND; EXIT;
  END

  /* 2. Número de factura */
  V_FACTURA = UPPER(TRIM(COALESCE(P_FACTURA, '')));
  IF (V_FACTURA = '' OR CHAR_LENGTH(V_FACTURA) > 15) THEN
  BEGIN
    COD_ERROR = 'INVALIDO';
    MENSAJE_ERROR = 'Indicá el número de la factura completo (A-0002-00010208) o sin la letra (0002-00010208)';
    SUSPEND; EXIT;
  END

  /* 3. Ticket: existe y está al alcance; no finalizado */
  IF (NOT EXISTS (SELECT 1 FROM RECLAMOS R WHERE R.COD_RECLAMO = :P_COD_RECLAMO)
      OR FN_MCP_ACCESO_TICKET(:P_COD_RECLAMO) = 0) THEN
  BEGIN
    COD_ERROR = 'NO_ENCONTRADO';
    ENTIDAD = 'ticket';
    MENSAJE_ERROR = 'No existe el ticket ' || COALESCE(P_COD_RECLAMO, 0) || ' a tu alcance';
    SUSPEND; EXIT;
  END

  SELECT B.FINALIZADO, B.COD_RESULTADO_RECLAMO, B.RESULTADO_RECLAMO
  FROM PRV_MCP_TICKETS_BASE(:P_COD_RECLAMO, NULL, NULL, NULL, NULL, 0, NULL, NULL, NULL, NULL) B
  INTO :V_FINALIZADO, :COD_RESULTADO_ANTERIOR, :RESULTADO_ANTERIOR;
  IF (COALESCE(V_FINALIZADO, 0) = 1) THEN
  BEGIN
    COD_ERROR = 'INVALIDO';
    MENSAJE_ERROR = 'El ticket ' || P_COD_RECLAMO || ' ya está finalizado (' || TRIM(COALESCE(RESULTADO_ANTERIOR, '')) || '): no se le puede vincular una factura';
    SUSPEND; EXIT;
  END

  SELECT R.COD_CLIENTE, C.NOMBRE
  FROM RECLAMOS R
  LEFT JOIN CLIENTES C ON C.COD_CLIENTE = R.COD_CLIENTE
  WHERE R.COD_RECLAMO = :P_COD_RECLAMO
  INTO :COD_CLIENTE_TICKET, :CLIENTE_TICKET;

  /* 4. Factura. Con letra: búsqueda exacta. Sin letra: el número tal cual y con cada letra
        delante (una búsqueda por índice de NRO_COMPROBANTE por cada una). Se cuentan los
        comprobantes del número por categoría para explicar un NO_ENCONTRADO. */
  SELECT CAST(G.VALOR_NUMERICO AS INTEGER) FROM PROC_GET_CONFIG_GENERAL_X_MACRO('TPORDNTRAB') G INTO :V_COD_TIPO_OT;
  V_CON_LETRA = IIF(SUBSTRING(V_FACTURA FROM 2 FOR 1) = '-' AND SUBSTRING(V_FACTURA FROM 1 FOR 1) BETWEEN 'A' AND 'Z', 1, 0);
  V_I = 1;
  WHILE (V_I <= IIF(V_CON_LETRA = 1, 1, CHAR_LENGTH(V_LETRAS))) DO
  BEGIN
    /* Posición 1 de V_LETRAS ('-'): el número tal cual; las demás: la letra delante. */
    V_NRO = IIF(V_I = 1, V_FACTURA, SUBSTRING(V_LETRAS FROM V_I FOR 1) || '-' || V_FACTURA);
    IF (CHAR_LENGTH(V_NRO) <= 15) THEN
    BEGIN
      FOR SELECT C.COD_TALONARIO, TRIM(C.NRO_COMPROBANTE), TC.TIPO_COMPROBANTE, C.COD_TIPO_COMPROBANTE, COALESCE(C.ANULADO, 0)
          FROM COMPROBANTES C
          JOIN TIPOS_COMPROBANTES TC ON TC.COD_TIPO_COMPROBANTE = C.COD_TIPO_COMPROBANTE
          WHERE C.NRO_COMPROBANTE = :V_NRO
          INTO :V_TAL, :V_NRO_HALLADO, :V_TIPO, :V_COD_TIPO, :V_ANULADO
      DO
      BEGIN
        IF (V_COD_TIPO = COALESCE(V_COD_TIPO_OT, -1)) THEN V_OT = V_OT + 1;
        ELSE IF (V_TIPO <> 'Factura') THEN
        BEGIN
          V_OTRO_TIPO = V_OTRO_TIPO + 1;
          V_TIPO_HALLADO = V_TIPO;
        END
        ELSE IF (V_ANULADO = 1) THEN V_ANULADAS = V_ANULADAS + 1;
        ELSE
        BEGIN
          V_VALIDAS = V_VALIDAS + 1;
          COD_TALONARIO = V_TAL;
          COMPROBANTE = V_NRO_HALLADO;
        END
      END
    END
    V_I = V_I + 1;
  END

  IF (V_VALIDAS = 0) THEN
  BEGIN
    COD_ERROR = 'NO_ENCONTRADO';
    ENTIDAD = 'factura';
    MENSAJE_ERROR = 'No hay ninguna factura no anulada con el número ' || V_FACTURA;
    IF (V_OT > 0) THEN
      MENSAJE_ERROR = MENSAJE_ERROR || ': el número es de una orden de trabajo de horas, que no es una factura';
    ELSE IF (V_ANULADAS > 0) THEN
      MENSAJE_ERROR = MENSAJE_ERROR || ': la factura con ese número está anulada';
    ELSE IF (V_OTRO_TIPO > 0) THEN
      MENSAJE_ERROR = MENSAJE_ERROR || ': el comprobante con ese número no es una factura (' || TRIM(V_TIPO_HALLADO) || ')';
    COD_TALONARIO = NULL;
    COMPROBANTE = NULL;
    SUSPEND; EXIT;
  END

  IF (V_VALIDAS > 1) THEN
  BEGIN
    /* Una fila por candidato: el MCP las junta en detalle.candidatos. */
    COD_ERROR = 'AMBIGUO';
    ENTIDAD = 'factura';
    MENSAJE_ERROR = 'Hay ' || V_VALIDAS || ' facturas con el número ' || V_FACTURA || ': indicá el comprobante completo, con la letra';
    V_I = 1;
    WHILE (V_I <= IIF(V_CON_LETRA = 1, 1, CHAR_LENGTH(V_LETRAS))) DO
    BEGIN
      V_NRO = IIF(V_I = 1, V_FACTURA, SUBSTRING(V_LETRAS FROM V_I FOR 1) || '-' || V_FACTURA);
      IF (CHAR_LENGTH(V_NRO) <= 15) THEN
      BEGIN
        FOR SELECT C.COD_TALONARIO, TRIM(C.NRO_COMPROBANTE), C.FECHA, C.TOTAL, C.COD_CLIENTE,
                   COALESCE(CL.NOMBRE, C.CLIENTE)
            FROM COMPROBANTES C
            JOIN TIPOS_COMPROBANTES TC ON TC.COD_TIPO_COMPROBANTE = C.COD_TIPO_COMPROBANTE
            LEFT JOIN CLIENTES CL ON CL.COD_CLIENTE = C.COD_CLIENTE
            WHERE C.NRO_COMPROBANTE = :V_NRO
              AND TC.TIPO_COMPROBANTE = 'Factura'
              AND COALESCE(C.ANULADO, 0) = 0
              AND C.COD_TIPO_COMPROBANTE <> COALESCE(:V_COD_TIPO_OT, -1)
            ORDER BY C.FECHA DESC, C.COD_TALONARIO
            INTO :COD_TALONARIO, :COMPROBANTE, :FECHA_FACTURA, :IMPORTE, :COD_CLIENTE_FACTURA, :CLIENTE_FACTURA
        DO
          SUSPEND;
      END
      V_I = V_I + 1;
    END
    EXIT;
  END

  SELECT C.FECHA, C.TOTAL, C.COD_CLIENTE, COALESCE(CL.NOMBRE, C.CLIENTE)
  FROM COMPROBANTES C
  LEFT JOIN CLIENTES CL ON CL.COD_CLIENTE = C.COD_CLIENTE
  WHERE C.COD_TALONARIO = :COD_TALONARIO AND C.NRO_COMPROBANTE = :COMPROBANTE
  INTO :FECHA_FACTURA, :IMPORTE, :COD_CLIENTE_FACTURA, :CLIENTE_FACTURA;

  /* 5. Repetida (también lo valida JK3; acá con un mensaje propio, sin depender de su texto) */
  IF (EXISTS (SELECT 1 FROM RECLAMOS_COMPROBANTES RC
              WHERE RC.COD_TALONARIO = :COD_TALONARIO
                AND RC.NRO_COMPROBANTE = :COMPROBANTE
                AND RC.COD_RECLAMO = :P_COD_RECLAMO)) THEN
  BEGIN
    COD_ERROR = 'INVALIDO';
    MENSAJE_ERROR = 'La factura ' || COMPROBANTE || ' ya está vinculada al ticket ' || P_COD_RECLAMO;
    SUSPEND; EXIT;
  END

  /* 6. Otro cliente: aviso, sin rechazar */
  OTRO_CLIENTE = IIF(COD_CLIENTE_FACTURA IS NOT NULL AND COD_CLIENTE_TICKET IS NOT NULL
                     AND COD_CLIENTE_FACTURA <> COD_CLIENTE_TICKET, 1, 0);

  /* 7. Delegación en JK3, con el usuario de la sesión */
  SELECT A.RESULTADO, A.MENSAJE_ERROR, A.COD_MENSAJE_CLIENTE
  FROM PROC_ASOCIAR_FACTURA_TICKET(:P_COD_RECLAMO, :COD_TALONARIO, :COMPROBANTE, :V_COD_USUARIO) A
  INTO :V_OK, :V_MSJ_NEGOCIO, :COD_MENSAJE_CLIENTE;
  IF (COALESCE(V_OK, 0) <> 1) THEN
  BEGIN
    COD_ERROR = 'INVALIDO';
    MENSAJE_ERROR = COALESCE(NULLIF(TRIM(V_MSJ_NEGOCIO), ''), 'JK3 no pudo vincular la factura al ticket');
    COD_MENSAJE_CLIENTE = NULL;
    SUSPEND; EXIT;
  END

  /* 8. Ticket después de grabar */
  SELECT B.ESTADO, B.COD_RESULTADO_RECLAMO, B.RESULTADO_RECLAMO, B.FINALIZADO, B.COD_ESTADO_RECLAMO, B.DIAS_SIN_MOVIMIENTO
  FROM PRV_MCP_TICKETS_BASE(:P_COD_RECLAMO, NULL, NULL, NULL, NULL, 0, NULL, NULL, NULL, NULL) B
  INTO :ESTADO, :COD_RESULTADO_RECLAMO, :RESULTADO_RECLAMO, :V_FINALIZADO, :V_COD_ESTADO, :V_DIAS;

  /* Sin umbral: un ticket facturado nunca está en presupuestoSinRespuesta. */
  COLA = FN_MCP_COLA_TICKET(:COD_RESULTADO_RECLAMO, :V_COD_ESTADO, :V_DIAS, NULL);
  PROXIMA_ACCION_DE = FN_MCP_PROX_ACCION_DE(:COD_RESULTADO_RECLAMO, :V_COD_ESTADO, :V_FINALIZADO);

  RESULTADO = 1;
  MENSAJE_ERROR = '';
  COD_ERROR = NULL;
  ENTIDAD = NULL;
  SUSPEND;
END^

SET TERM ; ^
