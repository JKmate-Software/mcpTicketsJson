import { afterAll, describe, expect, it } from 'vitest';
import type { AccesoDatos } from '../../src/db/firebird.js';
import type { ResultadoActualizarTicket } from '../../src/catalogos/tickets/actualizar-ticket.js';
import type { ResultadoVincularFactura } from '../../src/catalogos/tickets/vincular-factura.js';
import type { Sesion } from '../../src/auth/sesion.js';
import { conectarCliente, SESION_PRUEBA, toolsDe } from '../apoyo.js';
import { accesoDesdeEntorno, consultarDirecto, hayProcedimientosMcp } from './base.js';

/*
 * Tarea 4.5 de tickets-etapa-2-administradora: actualizar_ticket cierra, cancela y asigna un ticket
 * real de `crear` con `previsualizar: true` (la escritura corre y se deshace). Las respuestas traen
 * el resultado esperado y, después, el ticket sigue igual: mismo resultado, asignado, hitos y agendas
 * pendientes.
 *
 * Opt-in con MCP_PROBAR_ENSAYO=1, como escrituras-ensayo.test.ts: un ensayo consume valores de los
 * generadores. El usuario de prueba (SESION_PRUEBA) tiene que tener la capacidad gestionarTicket.
 */
const habilitado = process.env.MCP_PROBAR_ENSAYO === '1' && (await hayProcedimientosMcp());

interface Foto {
  COD_RESULTADO_RECLAMO: number;
  COD_USUARIO_ASIG: number | null;
  FINALIZADO: number;
  HITOS: number;
  EVENTOS_PENDIENTES: number;
}

/** Estado del ticket que no tiene que cambiar después de un ensayo. */
async function foto(id: number): Promise<Foto> {
  const [fila] = await consultarDirecto<Foto>(
    `SELECT B.COD_RESULTADO_RECLAMO, B.COD_USUARIO_ASIG, B.FINALIZADO,
            (SELECT COUNT(*) FROM PROC_GET_HITOS_TICKET_PORTAL(${id}, 0)) AS HITOS,
            (SELECT COUNT(*) FROM EVENTOS E WHERE E.COD_RECLAMO = ${id} AND COALESCE(E.REALIZADO, 0) = 0) AS EVENTOS_PENDIENTES
     FROM PRV_MCP_TICKETS_BASE(${id}, NULL, NULL, NULL, NULL, 0, NULL, NULL, NULL, NULL) B`,
  );
  return fila!;
}

describe.skipIf(!habilitado)('actualizar_ticket: gestión previsualizada contra la base de desarrollo', { timeout: 120_000 }, () => {
  let acceso: AccesoDatos;
  afterAll(async () => acceso?.cerrar());

  async function actualizar(args: Record<string, unknown>) {
    acceso ??= accesoDesdeEntorno();
    const { cliente, eventos } = await conectarCliente(await toolsDe('tickets', { acceso, zonaHoraria: 'America/Argentina/Buenos_Aires' }));
    await cliente.listTools();
    const resultado = await cliente.callTool({ name: 'actualizar_ticket', arguments: { ...args, previsualizar: true } });
    const detalle = eventos.find((e) => e.msg === 'Error inesperado en una tool') as { err?: { message?: string } } | undefined;
    expect(resultado.isError, `${JSON.stringify(resultado.structuredContent)} ${detalle?.err?.message ?? ''}`).toBeFalsy();
    return resultado.structuredContent as unknown as ResultadoActualizarTicket;
  }

  it('cierra, cancela y asigna un ticket abierto; después del rollback el ticket no cambió', async () => {
    // Un ticket abierto del usuario de prueba, que no esté PARA FACTURAR (18) ni esperando confirmación (20).
    const [ticket] = await consultarDirecto<{ COD_RECLAMO: number; COD_USUARIO_ASIG: number }>(
      `SELECT FIRST 1 B.COD_RECLAMO, B.COD_USUARIO_ASIG
       FROM PRV_MCP_TICKETS_BASE(NULL, NULL, ${SESION_PRUEBA.codUsuario}, NULL, NULL, 1, NULL, NULL, DATEADD(-180 DAY TO CURRENT_DATE), NULL) B
       WHERE B.COD_RESULTADO_RECLAMO NOT IN (18, 20)
       ORDER BY B.COD_RECLAMO DESC`,
    );
    expect(ticket, 'no hay un ticket abierto del usuario de prueba para ensayar').toBeDefined();
    const id = ticket!.COD_RECLAMO;
    const [otro] = await consultarDirecto<{ COD_USUARIO: number }>(
      `SELECT FIRST 1 U.COD_USUARIO FROM USUARIOS U
       WHERE U.DE_CREAR = 1 AND U.FECHA_BAJA IS NULL AND U.COD_USUARIO NOT IN (${ticket!.COD_USUARIO_ASIG ?? 0}, ${SESION_PRUEBA.codUsuario})
       ORDER BY U.COD_USUARIO`,
    );
    const antes = await foto(id);

    const cierre = await actualizar({ ticketId: id, cerrar: { motivo: 'Ensayo MCP (no se graba)' } });
    expect(cierre.previsualizacion).toBe(true);
    expect(['FINALIZADO OK', 'PARA FACTURAR']).toContain(cierre.ticket.resultado);
    expect(cierre.ticket.cola).toBe(cierre.ticket.resultado === 'PARA FACTURAR' ? 'paraFacturar' : null);

    const cancelacion = await actualizar({ ticketId: id, cerrar: { motivo: 'Ensayo MCP (no se graba)', cancelado: true } });
    expect(cancelacion.ticket).toMatchObject({ estado: 'CANCELADO', cola: 'cancelados', proximaAccionDe: null });

    const asignacion = await actualizar({ ticketId: id, asignarA: otro!.COD_USUARIO });
    expect(asignacion.ticket.asignadoA?.id).toBe(otro!.COD_USUARIO);
    expect(asignacion.asignarA?.id).toBe(otro!.COD_USUARIO);
    expect(asignacion.ticket.proximaAccionDe).not.toBeNull();

    expect(await foto(id)).toEqual(antes);
  });
});

/*
 * Tarea 4.6 de tickets-etapa-3-facturacion-metricas: vincular_factura previsualizado vincula una
 * factura real a un ticket PARA FACTURAR (la escritura de PROC_ASOCIAR_FACTURA_TICKET corre y se
 * deshace). La respuesta trae FACTURADO y, después del rollback, el ticket sigue igual y no hay fila
 * nueva en RECLAMOS_COMPROBANTES. Corre con el primer usuario activo con "Permite facturar".
 */
describe.skipIf(!habilitado)('vincular_factura: ensayo contra la base de desarrollo', { timeout: 120_000 }, () => {
  let acceso: AccesoDatos;
  afterAll(async () => acceso?.cerrar());

  it('vincula una factura del cliente a un ticket a facturar; después del rollback no cambió nada', async () => {
    const [facturista] = await consultarDirecto<{ COD_USUARIO: number; COD_DESARROLLADOR: number | null }>(
      `SELECT FIRST 1 U.COD_USUARIO, U.COD_DESARROLLADOR FROM USUARIOS U
       WHERE U.PERMITE_FACTURAR = 1 AND U.FECHA_BAJA IS NULL ORDER BY U.COD_USUARIO`,
    );
    expect(facturista, 'no hay un usuario activo con Permite facturar').toBeDefined();
    const [ticket] = await consultarDirecto<{ COD_RECLAMO: number; COD_CLIENTE: number }>(
      `SELECT FIRST 1 B.COD_RECLAMO, R.COD_CLIENTE
       FROM PRV_MCP_TICKETS_BASE(NULL, NULL, NULL, NULL, NULL, 1, NULL, NULL, DATEADD(-365 DAY TO CURRENT_DATE), NULL) B
       JOIN RECLAMOS R ON R.COD_RECLAMO = B.COD_RECLAMO
       WHERE B.COD_RESULTADO_RECLAMO = 18
       ORDER BY B.COD_RECLAMO DESC`,
    );
    expect(ticket, 'no hay un ticket PARA FACTURAR en el último año').toBeDefined();
    const id = ticket!.COD_RECLAMO;
    // Una factura no anulada del cliente del ticket, con un número único y sin vincular a ese ticket.
    const [factura] = await consultarDirecto<{ NRO_COMPROBANTE: string; TOTAL: number; COD_CLIENTE: number }>(
      `SELECT FIRST 1 C.NRO_COMPROBANTE, C.TOTAL, C.COD_CLIENTE
       FROM COMPROBANTES C
       JOIN TIPOS_COMPROBANTES TC ON TC.COD_TIPO_COMPROBANTE = C.COD_TIPO_COMPROBANTE
       WHERE C.COD_CLIENTE = ${ticket!.COD_CLIENTE} AND TC.TIPO_COMPROBANTE = 'Factura' AND COALESCE(C.ANULADO, 0) = 0
         AND NOT EXISTS (SELECT 1 FROM RECLAMOS_COMPROBANTES RC
                         WHERE RC.COD_RECLAMO = ${id} AND RC.COD_TALONARIO = C.COD_TALONARIO AND RC.NRO_COMPROBANTE = C.NRO_COMPROBANTE)
         AND (SELECT COUNT(*) FROM COMPROBANTES C2 WHERE C2.NRO_COMPROBANTE = C.NRO_COMPROBANTE) = 1
       ORDER BY C.FECHA DESC`,
    );
    expect(factura, `el cliente del ticket ${id} no tiene una factura para ensayar`).toBeDefined();
    const comprobante = factura!.NRO_COMPROBANTE.trim();
    const vinculadas = async () =>
      (await consultarDirecto<{ N: number }>(`SELECT COUNT(*) AS N FROM RECLAMOS_COMPROBANTES RC WHERE RC.COD_RECLAMO = ${id}`))[0]!.N;
    const antes = { foto: await foto(id), vinculadas: await vinculadas() };

    const sesion: Sesion = { codUsuario: facturista!.COD_USUARIO, codDesarrollador: facturista!.COD_DESARROLLADOR, codVendedor: null, transporte: 'stdio' };
    acceso ??= accesoDesdeEntorno();
    const { cliente, eventos } = await conectarCliente(await toolsDe('tickets', { acceso, zonaHoraria: 'America/Argentina/Buenos_Aires' }), sesion);
    await cliente.listTools();
    const resultado = await cliente.callTool({ name: 'vincular_factura', arguments: { ticketId: id, factura: comprobante, previsualizar: true } });
    const detalle = eventos.find((e) => e.msg === 'Error inesperado en una tool') as { err?: { message?: string } } | undefined;
    expect(resultado.isError, `${JSON.stringify(resultado.structuredContent)} ${detalle?.err?.message ?? ''}`).toBeFalsy();
    const datos = resultado.structuredContent as unknown as ResultadoVincularFactura;

    expect(datos.previsualizacion).toBe(true);
    expect(datos.ticket).toMatchObject({ id, resultado: 'FACTURADO', resultadoAnterior: 'PARA FACTURAR', cola: null });
    expect(datos.factura).toMatchObject({ comprobante, importe: Number(factura!.TOTAL) });
    expect(datos.factura.cliente?.id).toBe(factura!.COD_CLIENTE);
    expect(datos.aviso).toBeNull();

    expect({ foto: await foto(id), vinculadas: await vinculadas() }).toEqual(antes);
  });
});
