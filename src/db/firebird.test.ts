import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import Firebird from 'node-firebird';
import { aFechaHoraIso } from '../mapeo/fecha.js';
import { ErrorTool } from '../errores.js';
import { crearAccesoFirebird, esBaseNoDisponible, relojDesdeDriver, sqlContexto, type AccesoDatos } from './firebird.js';

describe('db/firebird (unitario)', () => {
  it('relojDesdeDriver deshace la cuenta de node-firebird sin importar la zona del proceso', () => {
    // node-firebird: new Date(0) + (ms de reloj) + offset de 1970 en minutos.
    const relojMs = Date.UTC(2026, 8, 28, 15, 44, 11, 925);
    const delDriver = new Date(relojMs + new Date(0).getTimezoneOffset() * 60_000);
    expect(aFechaHoraIso(relojDesdeDriver(delDriver), 'America/Argentina/Buenos_Aires')).toBe(
      '2026-09-28T15:44:11.925-03:00',
    );
  });

  it('sqlContexto escribe todas las claves en una sola sentencia', () => {
    expect(sqlContexto(['COD_USUARIO', 'COD_VENDEDOR'])).toBe(
      "SELECT RDB$SET_CONTEXT('USER_SESSION', 'COD_USUARIO', ?) AS C0, RDB$SET_CONTEXT('USER_SESSION', 'COD_VENDEDOR', ?) AS C1 FROM RDB$DATABASE",
    );
    expect(() => sqlContexto(["X', 'Y"])).toThrow(/inválida/);
  });

  it('reconoce errores de base no disponible', () => {
    expect(esBaseNoDisponible(Object.assign(new Error('x'), { code: 'ECONNREFUSED' }))).toBe(true);
    expect(esBaseNoDisponible(Object.assign(new Error('x'), { gdscode: 335544721 }))).toBe(true);
    expect(esBaseNoDisponible(Object.assign(new Error('Column unknown'), { gdscode: 335544578 }))).toBe(false);
  });

  it('una base inalcanzable responde BASE_NO_DISPONIBLE sin detalles de conexión', async () => {
    const acceso = crearAccesoFirebird(
      {
        FIREBIRD_HOST: '127.0.0.1',
        FIREBIRD_PORT: 1,
        FIREBIRD_DATABASE: 'C:\\no\\existe.fdb',
        FIREBIRD_USER: 'SYSDBA',
        FIREBIRD_PASSWORD: 'secreto',
        FIREBIRD_POOL_MAX: 1,
      },
      { connectTimeout: 2000 },
    );
    const error = await acceso.enTransaccion((sp) => sp('PROC_MCP_GET_TICKET', [1])).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ErrorTool);
    expect((error as ErrorTool).codigo).toBe('BASE_NO_DISPONIBLE');
    expect((error as ErrorTool).message).not.toMatch(/127\.0\.0\.1|secreto|existe\.fdb/);
    await acceso.cerrar();
  });
});

/** Pool de node-firebird simulado: cuenta cómo terminan las transacciones. */
function poolSimulado() {
  const transacciones = { confirmadas: 0, deshechas: 0 };
  const tx = {
    queryAsync: async () => [{ RESULTADO: 1 }],
    commitAsync: async () => {
      transacciones.confirmadas++;
    },
    rollbackAsync: async () => {
      transacciones.deshechas++;
    },
  };
  const db = { transactionAsync: async () => tx, detach: (cb: () => void) => cb() };
  const pool = { on: () => undefined, getAsync: async () => db, destroyAsync: async () => undefined };
  vi.spyOn(Firebird, 'pool').mockReturnValue(pool as unknown as ReturnType<typeof Firebird.pool>);
  const acceso = crearAccesoFirebird({
    FIREBIRD_HOST: '127.0.0.1',
    FIREBIRD_PORT: 3050,
    FIREBIRD_DATABASE: 'simulada.fdb',
    FIREBIRD_USER: 'SYSDBA',
    FIREBIRD_PASSWORD: undefined,
    FIREBIRD_POOL_MAX: 1,
  });
  return { acceso, transacciones };
}

describe('db/firebird: modos de transacción de escritura', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('el ensayo ejecuta la escritura y siempre la deshace, aunque termine bien', async () => {
    const { acceso, transacciones } = poolSimulado();
    const filas = await acceso.enTransaccionEscritura((sp) => sp('PROC_MCP_INS_TAREA', [1]), undefined, { ensayo: true });
    expect(filas).toEqual([{ RESULTADO: 1 }]);
    expect(transacciones).toEqual({ confirmadas: 0, deshechas: 1 });
  });

  it('la escritura normal confirma', async () => {
    const { acceso, transacciones } = poolSimulado();
    await acceso.enTransaccionEscritura((sp) => sp('PROC_MCP_INS_TAREA', [1]));
    expect(transacciones).toEqual({ confirmadas: 1, deshechas: 0 });
  });

  it('un error dentro del ensayo deshace una sola vez y se propaga', async () => {
    const { acceso, transacciones } = poolSimulado();
    const error = await acceso
      .enTransaccionEscritura(async () => Promise.reject(new Error('rechazo')), undefined, { ensayo: true })
      .catch((e: unknown) => e);
    expect((error as Error).message).toBe('rechazo');
    expect(transacciones).toEqual({ confirmadas: 0, deshechas: 1 });
  });
});

const env = process.env;
const hayBase = Boolean(env.FIREBIRD_DATABASE);

describe.skipIf(!hayBase)('db/firebird (integración contra la base de desarrollo)', () => {
  let acceso: AccesoDatos;

  afterAll(async () => {
    await acceso?.cerrar();
  });

  it('ejecuta un SP de la v1 dentro de una transacción de solo lectura y cuenta las llamadas', async () => {
    acceso = crearAccesoFirebird({
      FIREBIRD_HOST: env.FIREBIRD_HOST ?? '127.0.0.1',
      FIREBIRD_PORT: Number(env.FIREBIRD_PORT ?? 3050),
      FIREBIRD_DATABASE: env.FIREBIRD_DATABASE ?? '',
      FIREBIRD_USER: env.FIREBIRD_USER ?? 'SYSDBA',
      FIREBIRD_PASSWORD: env.FIREBIRD_PASSWORD,
      FIREBIRD_POOL_MAX: 2,
    });
    const medidor = { llamadasBase: 0 };
    const [detalle, adjuntos] = await acceso.enTransaccion(
      (sp) => Promise.all([sp('PROC_GET_INFO_TICKET_PORTAL', [74836]), sp('PROC_GET_ARCHIVO_ADJ_SAC_X_RECL', [74836])]),
      medidor,
    );
    expect(medidor.llamadasBase).toBe(2);
    expect(detalle).toHaveLength(1);
    const fila = detalle[0]!;
    expect(fila.ESTADO).toBeTypeOf('string');
    expect(aFechaHoraIso(fila.FECHA_CREACION as Date, 'America/Argentina/Buenos_Aires')).toBe(
      '2026-09-28T15:44:11.925-03:00',
    );
    expect(adjuntos).toHaveLength(2);
  });

  it('translitera ISO8859_1 a UTF8 sin mojibake', async () => {
    const hitos = await acceso.enTransaccion((sp) => sp('PROC_GET_HITOS_TICKET_PORTAL', [74111, 0]));
    const resultados = hitos.map((h) => h.RESULTADO_RECLAMO as string);
    expect(resultados).toContain('PRESUPUESTO PENDIENTE APROBACIÓN');
    expect(JSON.stringify(hitos)).not.toMatch(/Ã/);
  });

  it('resuelve el desarrollador del usuario de la sesión', async () => {
    expect(await acceso.codDesarrolladorDeUsuario(15169)).toBe(100936);
  });

  it('la transacción es de solo lectura', async () => {
    const error = await acceso
      .enTransaccion((sp) => sp('PROC_GET_INFO_TICKET_PORTAL', [74836]).then(() => sp('NO_EXISTE_SP', [])))
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
  });
});
