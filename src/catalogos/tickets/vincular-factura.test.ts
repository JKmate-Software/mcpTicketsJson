import { describe, expect, it } from 'vitest';
import { accesoSimulado, conectarCliente, type ManejadorSp } from '../../../test/apoyo.js';
import type { Fila, ValorParametro } from '../../db/firebird.js';
import { crearVincularFactura, type ResultadoVincularFactura } from './vincular-factura.js';

const ZONA = 'America/Argentina/Buenos_Aires';

const MARTINEZ = { id: 502316, nombre: 'ORGANIZACION MARTINEZ S.A.' };
const OASIS = { id: 502081, nombre: 'OASIS NORTE SA' };

/** Factura A-0002-00010208 de OASIS NORTE SA. */
const FACTURA: Fila = {
  COD_TALONARIO: 43,
  COMPROBANTE: 'A-0002-00010208',
  FECHA_FACTURA: new Date('2026-12-02T00:00:00Z'),
  IMPORTE: 3506580,
  COD_CLIENTE_FACTURA: OASIS.id,
  CLIENTE_FACTURA: OASIS.nombre,
};

/** PROC_MCP_INS_FACTURA_TICKET simulado: el ticket 75420 (a facturar) queda FACTURADO. */
function vincularSimulado(clienteTicket = OASIS): ManejadorSp {
  return (p: ValorParametro[]) => [
    {
      RESULTADO: 1,
      MENSAJE_ERROR: '',
      COD_ERROR: null,
      ENTIDAD: null,
      ...FACTURA,
      COD_RECLAMO: p[0],
      COD_CLIENTE_TICKET: clienteTicket.id,
      CLIENTE_TICKET: clienteTicket.nombre,
      OTRO_CLIENTE: clienteTicket.id === OASIS.id ? 0 : 1,
      ESTADO: 'FINALIZADO',
      COD_RESULTADO_RECLAMO: 19,
      RESULTADO_RECLAMO: 'FACTURADO',
      COD_RESULTADO_ANTERIOR: 18,
      RESULTADO_ANTERIOR: 'PARA FACTURAR',
      COLA: null,
      PROXIMA_ACCION_DE: null,
      COD_MENSAJE_CLIENTE: 17420,
    },
  ];
}

const errorSp =
  (cod: string, mensaje: string, entidad: string | null = null): ManejadorSp =>
  () => [{ RESULTADO: 0, MENSAJE_ERROR: mensaje, COD_ERROR: cod, ENTIDAD: entidad }];

async function vincular(args: Record<string, unknown>, sp: ManejadorSp = vincularSimulado()) {
  const { acceso, llamadas, transacciones } = accesoSimulado({ PROC_MCP_INS_FACTURA_TICKET: sp });
  const definicion = crearVincularFactura({ acceso, zonaHoraria: ZONA } as Parameters<typeof crearVincularFactura>[0]);
  const { cliente } = await conectarCliente([{ nombre: 'vincular_factura', titulo: 'Vincular una factura', descripcion: 'Vincula una factura', ...definicion }]);
  await cliente.listTools(); // el cliente valida structuredContent contra el outputSchema publicado
  const resultado = await cliente.callTool({ name: 'vincular_factura', arguments: args });
  const datos = resultado.structuredContent as unknown as ResultadoVincularFactura & { error?: { codigo: string; mensaje: string; detalle?: unknown } };
  const texto = (resultado.content as { text: string }[])[0]?.text ?? '';
  const llamada = llamadas.find((l) => l.nombre === 'PROC_MCP_INS_FACTURA_TICKET');
  return { datos, llamada, transacciones, texto };
}

const TICKET_FACTURADO = { id: 75420, estado: 'FINALIZADO', resultado: 'FACTURADO', resultadoAnterior: 'PARA FACTURAR', cola: null, proximaAccionDe: null };
const FACTURA_SALIDA = { comprobante: 'A-0002-00010208', cliente: OASIS, fecha: '2026-12-02', importe: 3506580 };

describe('vincular_factura', () => {
  it('factura del mismo cliente: el ticket queda FACTURADO, sin cola y sin aviso; confirma la transacción', async () => {
    const { datos, llamada, transacciones, texto } = await vincular({ ticketId: 75420, factura: 'A-0002-00010208' });
    expect(datos).toEqual({ previsualizacion: false, ticket: TICKET_FACTURADO, factura: FACTURA_SALIDA, aviso: null });
    expect(llamada?.escritura).toBe(true);
    expect(llamada?.parametros).toEqual([75420, 'A-0002-00010208']);
    expect(transacciones).toEqual({ confirmadas: 1, deshechas: 0 });
    expect(texto).toBe('Ticket #75420: se vinculó la factura A-0002-00010208 (OASIS NORTE SA, 2026-12-02, importe 3.506.580,00). Quedó FINALIZADO / FACTURADO, antes PARA FACTURAR.');
  });

  it('número sin letra: lo pasa tal cual (sin espacios) y responde el comprobante completo', async () => {
    const { datos, llamada } = await vincular({ ticketId: 75420, factura: '  0002-00010208 ' });
    expect(llamada?.parametros).toEqual([75420, '0002-00010208']);
    expect(datos.factura.comprobante).toBe('A-0002-00010208');
  });

  it('otro cliente previsualizado: trae el aviso con los dos clientes y deshace todo', async () => {
    const { datos, transacciones, texto } = await vincular({ ticketId: 75420, factura: 'A-0002-00010208', previsualizar: true }, vincularSimulado(MARTINEZ));
    expect(datos).toEqual({
      previsualizacion: true,
      ticket: TICKET_FACTURADO,
      factura: FACTURA_SALIDA,
      aviso: { codigo: 'FACTURA_DE_OTRO_CLIENTE', clienteFactura: OASIS, clienteTicket: MARTINEZ },
    });
    expect(transacciones).toEqual({ confirmadas: 0, deshechas: 1 });
    expect(texto).toContain('Previsualización: al ticket #75420 se le vincularía la factura A-0002-00010208');
    expect(texto).toContain('la factura es de OASIS NORTE SA y el ticket de ORGANIZACION MARTINEZ S.A.; se vincula igual.');
    expect(texto).toContain('No se grabó nada');
  });

  it('otro cliente confirmado: vincula, confirma y trae el mismo aviso', async () => {
    const { datos, transacciones } = await vincular({ ticketId: 75420, factura: 'A-0002-00010208' }, vincularSimulado(MARTINEZ));
    expect(datos.previsualizacion).toBe(false);
    expect(datos.aviso).toEqual({ codigo: 'FACTURA_DE_OTRO_CLIENTE', clienteFactura: OASIS, clienteTicket: MARTINEZ });
    expect(transacciones).toEqual({ confirmadas: 1, deshechas: 0 });
  });

  it('varias facturas con el mismo número: AMBIGUO con los candidatos (comprobante, cliente, fecha e importe)', async () => {
    const mensaje = 'Hay 2 facturas con el número 0003-00012345: indicá el comprobante completo';
    const candidato = (comprobante: string, cliente: { id: number; nombre: string }, fecha: string, importe: number) => ({
      RESULTADO: 0,
      MENSAJE_ERROR: mensaje,
      COD_ERROR: 'AMBIGUO',
      ENTIDAD: 'factura',
      COD_TALONARIO: 43,
      COMPROBANTE: comprobante,
      FECHA_FACTURA: new Date(`${fecha}T00:00:00Z`),
      IMPORTE: importe,
      COD_CLIENTE_FACTURA: cliente.id,
      CLIENTE_FACTURA: cliente.nombre,
    });
    const sp: ManejadorSp = () => [candidato('A-0003-00012345', OASIS, '2026-11-03', 943.8), candidato('B-0003-00012345', MARTINEZ, '2026-12-02', 480635)];
    const { datos, transacciones } = await vincular({ ticketId: 75420, factura: '0003-00012345' }, sp);
    expect(datos.error).toEqual({
      codigo: 'AMBIGUO',
      mensaje,
      detalle: {
        candidatos: [
          { comprobante: 'A-0003-00012345', cliente: OASIS, fecha: '2026-11-03', importe: 943.8 },
          { comprobante: 'B-0003-00012345', cliente: MARTINEZ, fecha: '2026-12-02', importe: 480635 },
        ],
      },
    });
    expect(transacciones).toEqual({ confirmadas: 0, deshechas: 1 });
  });

  it.each([
    ['orden de trabajo', errorSp('NO_ENCONTRADO', 'H-0013-00000012 es una orden de trabajo del registro de horas, no una factura', 'factura'), 'NO_ENCONTRADO', { entidad: 'factura' }],
    ['ticket inexistente o fuera del alcance', errorSp('NO_ENCONTRADO', 'No existe el ticket 999999999', 'ticket'), 'NO_ENCONTRADO', { entidad: 'ticket' }],
    ['ticket ya finalizado', errorSp('INVALIDO', 'El ticket 75347 ya está finalizado'), 'PARAMETRO_INVALIDO', undefined],
    ['factura repetida', errorSp('INVALIDO', 'La factura A-0002-00010208 ya está vinculada al ticket 75420'), 'PARAMETRO_INVALIDO', undefined],
    ['gerencia sin marcas de escritura', errorSp('SOLO_LECTURA', 'Tu usuario es de solo lectura'), 'SOLO_LECTURA', undefined],
    ['administradora sin permiso de facturar', errorSp('SIN_ACCESO', 'Tu usuario no tiene permiso para facturar'), 'SIN_ACCESO', undefined],
  ])('%s: error del SP sin grabar nada', async (_caso, sp, codigo, detalle) => {
    const { datos, transacciones } = await vincular({ ticketId: 75420, factura: 'A-0002-00010208' }, sp);
    expect(datos.error?.codigo).toBe(codigo);
    expect(datos.error?.detalle).toEqual(detalle);
    expect(transacciones).toEqual({ confirmadas: 0, deshechas: 1 });
  });

  it.each([
    ['factura corta', { ticketId: 75420, factura: '0002' }],
    ['factura demasiado larga', { ticketId: 75420, factura: 'A'.repeat(31) }],
    ['sin factura', { ticketId: 75420 }],
    ['ticketId no positivo', { ticketId: 0, factura: 'A-0002-00010208' }],
  ])('%s: PARAMETRO_INVALIDO sin llamar al SP', async (_caso, args) => {
    const { datos, llamada, transacciones } = await vincular(args);
    expect(datos.error?.codigo).toBe('PARAMETRO_INVALIDO');
    expect(llamada).toBeUndefined();
    expect(transacciones).toEqual({ confirmadas: 0, deshechas: 0 });
  });
});
