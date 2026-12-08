-- Change: tickets-etapa-1-desarrollador-cliente | Task: 4.9 | Base: crear | Por: agente | Aplicado: 2026-12-06
-- Objetivo: alta de un ticket para crear_ticket sobre PROC_INSERT_MENSAJE_RECLAMO_JK3, con los valores de la página de tickets (spec escritura-tickets, design D9 y D14).
-- Inverso: DROP PROCEDURE PROC_MCP_INS_TICKET;

SET TERM ^ ;

CREATE OR ALTER PROCEDURE PROC_MCP_INS_TICKET (
  P_COD_CLIENTE  INTEGER,
  P_TITULO       VARCHAR(100),
  P_PEDIDO       BLOB SUB_TYPE 1,
  P_TIPO_SISTEMA VARCHAR(7)
)
RETURNS (
  RESULTADO             SMALLINT,
  MENSAJE_ERROR         VARCHAR(255),
  COD_ERROR             VARCHAR(20),
  ENTIDAD               VARCHAR(30),
  COD_RECLAMO           INTEGER,
  TITULO                VARCHAR(200),
  ESTADO                TYPE OF COLUMN ESTADOS_RECLAMOS.ESTADO,
  COD_RESULTADO_RECLAMO INTEGER,
  RESULTADO_RECLAMO     TYPE OF COLUMN RESULTADOS_RECLAMOS.DESCRIPCION,
  COD_CLIENTE           INTEGER,
  CLIENTE               TYPE OF COLUMN CLIENTES.NOMBRE
)
AS
DECLARE VARIABLE V_PERFIL SMALLINT;
DECLARE VARIABLE V_COD_USUARIO INTEGER;
DECLARE VARIABLE V_NOMBRE_USUARIO VARCHAR(50);
DECLARE VARIABLE V_SOLO_LECTURA SMALLINT;
DECLARE VARIABLE V_CANT_EMPRESAS INTEGER;
DECLARE VARIABLE V_CATEGORIA INTEGER;
DECLARE VARIABLE V_RES_NEGOCIO SMALLINT;
DECLARE VARIABLE V_COD_MENSAJE INTEGER;
DECLARE VARIABLE V_COD_NUEVO INTEGER;
BEGIN
/*
  Nombre: PROC_MCP_INS_TICKET
  Descripcion: PÚBLICA (MCP). Crea un ticket (crear_ticket) delegando en
               PROC_INSERT_MENSAJE_RECLAMO_JK3 con el usuario de la sesión. Valores iguales a los
               de la página de tickets (confirmados el 2026-12-06 con los últimos tickets de crear):
               categoría de la macro CATMENTICK (1003 "Formulario Ticket"), origen 1 "Tickets",
               resultado inicial 12 "PARA REVISAR" para todos los perfiles y prioridad
               'SIN ASIGNAR'. CONTACTO = nombre del usuario de la sesión.
  Ultima modificacion: 2026-12-06

  Precondiciones:
  - El cliente por nombre ya viene resuelto a código por la tool (design D4).
  - La tool abre la transacción y hace commit o rollback (design D3). Este SP no hace commit.

  Postcondiciones:
  - Error (RESULTADO = 0), sin grabar nada:
      NO_AUTORIZADO, SOLO_LECTURA,
      INVALIDO       título vacío, pedido vacío o de más de 3000 caracteres, sistema fuera de
                     JK3/JK2/DESKTOP/CRM, interno o desarrollador de cliente sin cliente, macro
                     CATMENTICK sin configurar, o el SP de negocio no creó el ticket.
      NO_ENCONTRADO  ENTIDAD 'cliente' (perfil 2 sin empresa asociada, o código inexistente).
      SIN_ACCESO     cliente fuera del alcance.
      AMBIGUO        perfil 2 sin cliente y con varias empresas: UNA FILA POR EMPRESA, con
                     COD_CLIENTE y CLIENTE (la tool las devuelve en detalle.candidatos).
  - Perfil 2 sin cliente: su única empresa de CLIENTES_USUARIOS.
  - Éxito: 1 fila con RESULTADO = 1 y el ticket creado leído de PRV_MCP_TICKETS_BASE.
*/
  RESULTADO = 0;
  MENSAJE_ERROR = '';

  SELECT S.PERFIL, S.COD_USUARIO, S.NOMBRE_USUARIO, S.SOLO_LECTURA
  FROM PRV_MCP_SESION S
  INTO :V_PERFIL, :V_COD_USUARIO, :V_NOMBRE_USUARIO, :V_SOLO_LECTURA;
  IF (ROW_COUNT = 0) THEN
  BEGIN
    COD_ERROR = 'NO_AUTORIZADO';
    MENSAJE_ERROR = 'La sesión no tiene un usuario válido o el usuario está dado de baja';
    SUSPEND; EXIT;
  END
  IF (V_SOLO_LECTURA = 1) THEN
  BEGIN
    COD_ERROR = 'SOLO_LECTURA';
    MENSAJE_ERROR = 'El usuario solo tiene permisos de lectura';
    SUSPEND; EXIT;
  END

  IF (TRIM(COALESCE(P_TITULO, '')) = '') THEN
  BEGIN
    COD_ERROR = 'INVALIDO';
    MENSAJE_ERROR = 'Falta el título del ticket';
    SUSPEND; EXIT;
  END
  IF (P_PEDIDO IS NULL OR TRIM(P_PEDIDO) = '' OR CHAR_LENGTH(P_PEDIDO) > 3000) THEN
  BEGIN
    COD_ERROR = 'INVALIDO';
    MENSAJE_ERROR = 'El pedido debe tener entre 1 y 3000 caracteres (máximo 3000)';
    SUSPEND; EXIT;
  END
  IF (P_TIPO_SISTEMA IS NOT NULL AND P_TIPO_SISTEMA NOT IN ('JK3', 'JK2', 'DESKTOP', 'CRM')) THEN
  BEGIN
    COD_ERROR = 'INVALIDO';
    MENSAJE_ERROR = 'Sistema inválido. Valores: JK3, JK2, DESKTOP, CRM';
    SUSPEND; EXIT;
  END

  COD_CLIENTE = P_COD_CLIENTE;
  IF (COD_CLIENTE IS NULL) THEN
  BEGIN
    IF (V_PERFIL <> 2) THEN
    BEGIN
      COD_ERROR = 'INVALIDO';
      MENSAJE_ERROR = 'Indicá el cliente del ticket';
      SUSPEND; EXIT;
    END

    SELECT COUNT(DISTINCT CU.COD_CLIENTE)
    FROM CLIENTES_USUARIOS CU
    WHERE CU.COD_USUARIO = :V_COD_USUARIO
    INTO :V_CANT_EMPRESAS;

    IF (V_CANT_EMPRESAS = 0) THEN
    BEGIN
      COD_ERROR = 'NO_ENCONTRADO';
      ENTIDAD = 'cliente';
      MENSAJE_ERROR = 'El usuario no tiene una empresa asociada';
      SUSPEND; EXIT;
    END
    IF (V_CANT_EMPRESAS > 1) THEN
    BEGIN
      COD_ERROR = 'AMBIGUO';
      MENSAJE_ERROR = 'El usuario tiene varias empresas: indicá para cuál es el ticket';
      FOR
        SELECT DISTINCT C.COD_CLIENTE, C.NOMBRE
        FROM CLIENTES_USUARIOS CU
        JOIN CLIENTES C ON C.COD_CLIENTE = CU.COD_CLIENTE
        WHERE CU.COD_USUARIO = :V_COD_USUARIO
        ORDER BY C.NOMBRE
        INTO :COD_CLIENTE, :CLIENTE
      DO
        SUSPEND;
      EXIT;
    END

    SELECT FIRST 1 CU.COD_CLIENTE
    FROM CLIENTES_USUARIOS CU
    WHERE CU.COD_USUARIO = :V_COD_USUARIO
    INTO :COD_CLIENTE;
  END

  IF (NOT EXISTS (SELECT 1 FROM CLIENTES C WHERE C.COD_CLIENTE = :COD_CLIENTE)) THEN
  BEGIN
    COD_ERROR = 'NO_ENCONTRADO';
    ENTIDAD = 'cliente';
    MENSAJE_ERROR = 'El cliente ' || COD_CLIENTE || ' no existe';
    COD_CLIENTE = NULL;
    SUSPEND; EXIT;
  END
  IF (V_PERFIL <> 0 AND FN_MCP_ACCESO_CLIENTE(:COD_CLIENTE) = 0) THEN
  BEGIN
    COD_ERROR = 'SIN_ACCESO';
    MENSAJE_ERROR = 'No podés crear tickets para el cliente ' || COD_CLIENTE;
    COD_CLIENTE = NULL;
    SUSPEND; EXIT;
  END

  SELECT VALOR_ENTERO FROM PROC_GET_CONFIG_GENERAL_X_MACRO('CATMENTICK') INTO :V_CATEGORIA;
  IF (V_CATEGORIA IS NULL) THEN
  BEGIN
    COD_ERROR = 'INVALIDO';
    MENSAJE_ERROR = 'No está configurada la macro CATMENTICK';
    SUSPEND; EXIT;
  END

  SELECT N.RESULTADO, N.COD_MENSAJE_CLIENTE, N.COD_RECLAMO_RES
  FROM PROC_INSERT_MENSAJE_RECLAMO_JK3(
         :COD_CLIENTE,                     /* COD_CLIENTE */
         :V_CATEGORIA,                     /* COD_CATEGORIA_MENSAJE: CATMENTICK */
         :V_COD_USUARIO,                   /* COD_USUARIO: siempre la sesión */
         :P_PEDIDO,                        /* MENSAJE */
         NULL, NULL,                       /* COD_VENDEDOR, COD_ENTIDAD */
         12,                               /* COD_RESULTADO_RECLAMO: PARA REVISAR */
         NULL, NULL,                       /* COD_RECLAMO (alta), COD_EVENTO */
         1,                                /* COD_ORIGEN_MENSAJE: Tickets */
         NULL, NULL, NULL, NULL,           /* destino, área, sucursal, propuesta */
         NULL, NULL, NULL, NULL, NULL,     /* costo, motivo anulación, agenda, sepelio, semáforo */
         TRIM(:P_TITULO),                  /* TITULO */
         LEFT(:V_NOMBRE_USUARIO, 100),     /* CONTACTO */
         NULL,                             /* COD_PROCESO_SISTEMA */
         :P_TIPO_SISTEMA,                  /* TIPO_SISTEMA */
         'SIN ASIGNAR',                    /* PRIORIDAD */
         NULL) N                           /* PEDIDO_NORMALIZADO */
  INTO :V_RES_NEGOCIO, :V_COD_MENSAJE, :V_COD_NUEVO;

  IF (COALESCE(V_RES_NEGOCIO, 0) <> 1 OR V_COD_NUEVO IS NULL) THEN
  BEGIN
    COD_ERROR = 'INVALIDO';
    MENSAJE_ERROR = 'No se pudo crear el ticket';
    SUSPEND; EXIT;
  END

  COD_RECLAMO = V_COD_NUEVO;
  SELECT B.TITULO, B.ESTADO, B.COD_RESULTADO_RECLAMO, B.RESULTADO_RECLAMO, B.COD_CLIENTE, B.CLIENTE
  FROM PRV_MCP_TICKETS_BASE(:V_COD_NUEVO, NULL, NULL, NULL, NULL, 0, NULL, NULL, NULL, NULL) B
  INTO :TITULO, :ESTADO, :COD_RESULTADO_RECLAMO, :RESULTADO_RECLAMO, :COD_CLIENTE, :CLIENTE;

  RESULTADO = 1;
  MENSAJE_ERROR = '';
  COD_ERROR = NULL;
  SUSPEND;
END^

SET TERM ; ^
