import { crearAccesoFirebird, type AccesoDatos, type ConsultaSql } from '../../src/db/firebird.js';

/**
 * Integración contra la base de desarrollo: solo corre si hay FIREBIRD_* en el entorno.
 * Los tests de tickets además se saltean si la base no tiene los `PROC_MCP_*` (hayProcedimientosMcp).
 */
export const hayBase = Boolean(process.env.FIREBIRD_DATABASE);

export function accesoDesdeEntorno(): AccesoDatos & ConsultaSql {
  const env = process.env;
  return crearAccesoFirebird({
    FIREBIRD_HOST: env.FIREBIRD_HOST ?? '127.0.0.1',
    FIREBIRD_PORT: Number(env.FIREBIRD_PORT ?? 3050),
    FIREBIRD_DATABASE: env.FIREBIRD_DATABASE ?? '',
    FIREBIRD_USER: env.FIREBIRD_USER ?? 'SYSDBA',
    FIREBIRD_PASSWORD: env.FIREBIRD_PASSWORD,
    FIREBIRD_POOL_MAX: 2,
  });
}

/** true si la base ya tiene los `PROC_MCP_*` de lectura (grupo G2 de tickets-etapa-1 aplicado). */
export async function hayProcedimientosMcp(): Promise<boolean> {
  if (!hayBase) return false;
  try {
    const filas = await consultarDirecto<{ N: number }>(
      "SELECT COUNT(*) AS N FROM RDB$PROCEDURES WHERE RDB$PROCEDURE_NAME IN ('PROC_MCP_GET_TICKET', 'PROC_MCP_LIST_AGENDA')",
    );
    return Number(filas[0]?.N) === 2;
  } catch {
    return false;
  }
}

/** Consulta SQL directa, solo para tests que comparan enums contra tablas de catálogo. */
export async function consultarDirecto<T = Record<string, unknown>>(sql: string): Promise<T[]> {
  const env = process.env;
  const Firebird = (await import('node-firebird')).default;
  const db = await Firebird.attachAsync({
    host: env.FIREBIRD_HOST ?? '127.0.0.1',
    port: Number(env.FIREBIRD_PORT ?? 3050),
    database: env.FIREBIRD_DATABASE,
    user: env.FIREBIRD_USER ?? 'SYSDBA',
    password: env.FIREBIRD_PASSWORD ?? '',
    encoding: 'UTF8',
  });
  try {
    return await db.queryAsync<T>(sql);
  } finally {
    await db.detachAsync();
  }
}

/** Ejecutar SQL dentro de la transacción de un ensayo directo. */
export type SqlEnsayo = <T = Record<string, unknown>>(sql: string, parametros?: unknown[]) => Promise<T[]>;

/**
 * Transacción de lectura-escritura que se deshace SIEMPRE (también si `trabajo` termina bien), para
 * tests que necesitan datos de prueba visibles solo dentro de la transacción. Carga el contexto
 * USER_SESSION dado antes de correr `trabajo`. Solo con un opt-in explícito (MCP_PROBAR_ENSAYO=1).
 */
export async function enEnsayoDirecto<T>(contexto: Record<string, string | null>, trabajo: (sql: SqlEnsayo) => Promise<T>): Promise<T> {
  const env = process.env;
  const Firebird = (await import('node-firebird')).default;
  const db = await Firebird.attachAsync({
    host: env.FIREBIRD_HOST ?? '127.0.0.1',
    port: Number(env.FIREBIRD_PORT ?? 3050),
    database: env.FIREBIRD_DATABASE,
    user: env.FIREBIRD_USER ?? 'SYSDBA',
    password: env.FIREBIRD_PASSWORD ?? '',
    encoding: 'UTF8',
  });
  try {
    const tx = await db.transactionAsync({ isolation: Firebird.ISOLATION_READ_COMMITTED, readOnly: false, wait: false });
    try {
      const claves = Object.keys(contexto);
      if (claves.length) {
        const columnas = claves.map((c, i) => `RDB$SET_CONTEXT('USER_SESSION', '${c}', ?) AS C${i}`).join(', ');
        await tx.queryAsync(`SELECT ${columnas} FROM RDB$DATABASE`, claves.map((c) => contexto[c] ?? null));
      }
      return await trabajo(async <R,>(sql: string, parametros: unknown[] = []) => {
        const resultado: unknown = await tx.queryAsync<R>(sql, parametros as never[]);
        return (Array.isArray(resultado) ? resultado : []) as R[];
      });
    } finally {
      await tx.rollbackAsync();
    }
  } finally {
    await db.detachAsync();
  }
}
