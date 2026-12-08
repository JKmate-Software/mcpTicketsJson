import { describe, expect, it } from 'vitest';
import { ErrorTool } from '../../../errores.js';
import { loggerEnMemoria, SESION_PRUEBA, accesoSimulado } from '../../../../test/apoyo.js';
import type { ContextoTool } from '../../../nucleo/definicion.js';
import { ejecutarEscritura } from './escritura.js';
import { llamar } from './sp-tickets.js';

function contexto(): ContextoTool {
  return { sesion: SESION_PRUEBA, logger: loggerEnMemoria().logger, medidor: { llamadasBase: 0 } };
}

describe('ejecutarEscritura', () => {
  it('commit: confirma, responde previsualizacion: false y carga la identidad en el contexto', async () => {
    const { acceso, transacciones, conexionPool, llamadas } = accesoSimulado({ PROC_MCP_INS_TAREA: () => [{ COD_ASIGNACION_JK3: 6990 }] });
    const ctx = contexto();
    const r = await ejecutarEscritura(acceso, ctx, undefined, async (sp) => {
      const [fila] = await llamar<{ COD_ASIGNACION_JK3: number }>(sp, 'PROC_MCP_INS_TAREA', ['x']);
      return { tareaId: fila!.COD_ASIGNACION_JK3 };
    });
    expect(r).toEqual({ previsualizacion: false, tareaId: 6990 });
    expect(transacciones).toEqual({ confirmadas: 1, deshechas: 0 });
    expect(llamadas[0]?.escritura).toBe(true);
    expect(conexionPool.get('COD_USUARIO')).toBe('15169');
    expect(conexionPool.get('COD_DESARROLLADOR')).toBe('100936');
    expect(ctx.medidor).toEqual({ llamadasBase: 1, previsualizacion: false });
  });

  it('RESULTADO = 0 del PROC_MCP_*: rollback de toda la transacción y error con el código estable', async () => {
    const { acceso, transacciones } = accesoSimulado({
      PROC_MCP_INS_AVANCE_TAREA: () => [{ RESULTADO: 0, MENSAJE_ERROR: 'La tarea no tiene ticket', COD_ERROR: 'INVALIDO', ENTIDAD: null }],
    });
    const error = await ejecutarEscritura(acceso, contexto(), false, (sp) => llamar(sp, 'PROC_MCP_INS_AVANCE_TAREA', [1]).then(() => ({}))).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(ErrorTool);
    expect((error as ErrorTool).codigo).toBe('PARAMETRO_INVALIDO');
    expect(transacciones).toEqual({ confirmadas: 0, deshechas: 1 });
  });

  it('excepción EXC_MCP_SIN_ACCESO de un SP de negocio: rollback y SIN_ACCESO', async () => {
    const { acceso, transacciones } = accesoSimulado({
      PROC_MCP_UPD_TICKET: () => {
        throw Object.assign(new Error('exception 5, EXC_MCP_SIN_ACCESO, Sin acceso al ticket'), { gdscode: 335544517 });
      },
    });
    const error = await ejecutarEscritura(acceso, contexto(), false, (sp) => sp('PROC_MCP_UPD_TICKET', [1]).then(() => ({}))).catch((e: unknown) => e);
    expect((error as ErrorTool).codigo).toBe('SIN_ACCESO');
    expect(transacciones).toEqual({ confirmadas: 0, deshechas: 1 });
  });

  it('ensayo: ejecuta la escritura real, la deshace y responde previsualizacion: true', async () => {
    const { acceso, transacciones, llamadas } = accesoSimulado({ PROC_MCP_UPD_TICKET: () => [{ COD_MENSAJE_VISIBLE: 17411 }] });
    const ctx = contexto();
    const r = await ejecutarEscritura(acceso, ctx, true, async (sp, previsualizacion) => {
      const [fila] = await llamar<{ COD_MENSAJE_VISIBLE: number }>(sp, 'PROC_MCP_UPD_TICKET', [75480]);
      return { mensajeAlClienteId: previsualizacion ? null : fila!.COD_MENSAJE_VISIBLE };
    });
    expect(r).toEqual({ previsualizacion: true, mensajeAlClienteId: null });
    expect(llamadas).toHaveLength(1);
    expect(transacciones).toEqual({ confirmadas: 0, deshechas: 1 });
    expect(ctx.medidor.previsualizacion).toBe(true);
  });
});
