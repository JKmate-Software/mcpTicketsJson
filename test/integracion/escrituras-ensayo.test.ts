import { afterAll, describe, expect, it } from 'vitest';
import type { AccesoDatos } from '../../src/db/firebird.js';
import type { ListadoTareas } from '../../src/catalogos/tickets/buscar-tareas.js';
import { conectarCliente, toolsDe } from '../apoyo.js';
import { accesoDesdeEntorno, consultarDirecto, hayProcedimientosMcp } from './base.js';

/*
 * Tarea 4.15 de tickets-etapa-1-desarrollador-cliente: las 6 escrituras con `previsualizar: true`
 * contra `crear` no dejan filas nuevas (design D3: la escritura real corre y se deshace).
 *
 * Opt-in con MCP_PROBAR_ENSAYO=1: aunque no queden filas, un ensayo consume valores de los
 * generadores (huecos en la numeración, riesgo aceptado en el design), así que no corre solo con
 * `npm run test:integracion`. Compara el MAX de cada clave antes y después: un usuario real que
 * grabe en DESARROLLO mientras corre puede dar un falso positivo.
 */
const habilitado = process.env.MCP_PROBAR_ENSAYO === '1' && (await hayProcedimientosMcp());

/** Última clave de cada tabla que escriben las 6 tools. */
const CLAVES = [
  ['ASIGNACION_JK3', 'COD_ASIGNACION_JK3'],
  ['MENSAJES_ASIGNACION', 'COD_MENSAJES_ASIGNACION'],
  ['MENSAJES_CLIENTES', 'COD_MENSAJE_CLIENTE'],
  ['RECLAMOS', 'COD_RECLAMO'],
  ['EVENTOS', 'COD_EVENTO'],
] as const;

async function ultimasClaves(): Promise<Record<string, number>> {
  const sql = CLAVES.map(([tabla, clave]) => `SELECT '${tabla}' AS TABLA, MAX(${clave}) AS ULTIMA FROM ${tabla}`).join(' UNION ALL ');
  const filas = await consultarDirecto<{ TABLA: string; ULTIMA: number }>(sql);
  return Object.fromEntries(filas.map((f) => [f.TABLA.trim(), Number(f.ULTIMA)]));
}

describe.skipIf(!habilitado)('escrituras previsualizadas contra la base de desarrollo', { timeout: 120_000 }, () => {
  let acceso: AccesoDatos;
  afterAll(async () => acceso?.cerrar());

  async function llamar<T>(tool: string, args: Record<string, unknown>) {
    acceso ??= accesoDesdeEntorno();
    const { cliente, eventos } = await conectarCliente(await toolsDe('tickets', { acceso, zonaHoraria: 'America/Argentina/Buenos_Aires' }));
    await cliente.listTools();
    const resultado = await cliente.callTool({ name: tool, arguments: args });
    const detalle = eventos.find((e) => e.msg === 'Error inesperado en una tool') as { err?: { message?: string } } | undefined;
    expect(resultado.isError, `${tool}: ${JSON.stringify(resultado.structuredContent)} ${detalle?.err?.message ?? ''}`).toBeFalsy();
    return resultado.structuredContent as T & { previsualizacion: boolean };
  }

  it('las 6 escrituras con previsualizar: true responden previsualizacion y no dejan filas nuevas', async () => {
    // Datos reales: una tarea con ticket del #74703 y el cliente de ese ticket.
    const { tareas } = await llamar<ListadoTareas>('buscar_tareas', { ticketId: 74703 });
    const tarea = tareas[0]!;
    const clienteId = (await consultarDirecto<{ C: number }>('SELECT COD_CLIENTE AS C FROM RECLAMOS WHERE COD_RECLAMO = 74703'))[0]!.C;

    const antes = await ultimasClaves();
    const prev = { previsualizar: true };
    const respuestas = [
      await llamar('crear_tarea', { nombre: 'Ensayo MCP (no se graba)', descripcion: 'Previsualización de prueba', ticketId: 74703, ...prev }),
      await llamar('modificar_tarea', { tareaId: tarea.id, horasEstimadas: (tarea.horasEstimadas ?? 0) + 1, ...prev }),
      await llamar('registrar_avance_tarea', { tareaId: tarea.id, comentario: `Ensayo MCP ${Date.now()}`, mensajeAlCliente: 'Ensayo MCP (no se envía)', ...prev }),
      await llamar('actualizar_ticket', { ticketId: 74703, mensajeAlCliente: 'Ensayo MCP (no se envía)', notaInterna: 'Ensayo MCP', ...prev }),
      await llamar('crear_ticket', { titulo: 'Ensayo MCP (no se graba)', pedido: 'Previsualización de prueba', cliente: clienteId, ...prev }),
      await llamar('guardar_evento', { tareaId: tarea.id, inicio: '2030-01-07T09:00:00-03:00', fin: '2030-01-07T10:00:00-03:00', ...prev }),
    ];
    expect(respuestas.every((r) => r.previsualizacion)).toBe(true);
    expect(await ultimasClaves()).toEqual(antes);
  });
});
