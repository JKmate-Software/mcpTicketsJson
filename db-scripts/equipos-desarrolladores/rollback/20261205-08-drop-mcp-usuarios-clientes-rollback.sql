-- Change: equipos-desarrolladores | Task: 4.3 | Respaldo de: pendientes/08-drop-mcp-usuarios-clientes.sql
-- Objetivo: recrear MCP_USUARIOS_CLIENTES tal como estaba en crear antes del DROP (2026-12-05).
--   DDL tomado de workspace/provisorio-acceso-clientes-mcp.sql y verificado contra RDB$RELATION_CONSTRAINTS
--   (PK + 2 FK con RESTRICT, sin otros índices, triggers ni permisos). Filas: las 4 que tenía.
-- Ojo: recrear la tabla no devuelve el acceso por cliente. Para eso hay que restaurar además
--   rollback/20261205-04..05-*-rollback.sql (las funciones anteriores, que la leen).

CREATE TABLE MCP_USUARIOS_CLIENTES (
  COD_USUARIO INTEGER NOT NULL,
  COD_CLIENTE INTEGER NOT NULL,
  CONSTRAINT PK_MCP_USUARIOS_CLIENTES PRIMARY KEY (COD_USUARIO, COD_CLIENTE),
  CONSTRAINT FK_MCP_USU_CLI_USUARIOS FOREIGN KEY (COD_USUARIO) REFERENCES USUARIOS (COD_USUARIO),
  CONSTRAINT FK_MCP_USU_CLI_CLIENTES FOREIGN KEY (COD_CLIENTE) REFERENCES CLIENTES (COD_CLIENTE)
);

COMMENT ON TABLE MCP_USUARIOS_CLIENTES IS
  'PROVISORIO MCP: clientes cuyos tickets gestiona un usuario desarrollador externo (DE_CREAR=1, PROPIO=0).';

INSERT INTO MCP_USUARIOS_CLIENTES (COD_USUARIO, COD_CLIENTE) VALUES (11116111, 501777);

INSERT INTO MCP_USUARIOS_CLIENTES (COD_USUARIO, COD_CLIENTE) VALUES (11164111, 501777);

INSERT INTO MCP_USUARIOS_CLIENTES (COD_USUARIO, COD_CLIENTE) VALUES (15232, 502194);

INSERT INTO MCP_USUARIOS_CLIENTES (COD_USUARIO, COD_CLIENTE) VALUES (15261, 502194);
