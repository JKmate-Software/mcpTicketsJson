import { describe, expect, it } from 'vitest';
import { accesoSimulado, conectarCliente, type ManejadorSp } from '../../../test/apoyo.js';
import { NOMBRES, resolverSimulado } from '../../../test/datos/tickets-simulados.js';
import { CacheCatalogos } from '../../busqueda/catalogo.js';
import type { Fila, ValorParametro } from '../../db/firebird.js';
import { crearCrearTicket, type ResultadoCrearTicket } from './crear-ticket.js';

const ZONA = 'America/Argentina/Buenos_Aires';

/** Clientes al alcance de la sesión simulada (FUTURO no está: es de otra empresa). */
NOMBRES.cliente = [
  [502312, 'TEPIC'],
  [502313, 'TEPIC SUR'],
  [500001, 'Cliente Uno'],
];

/** Posición de cada parámetro de PROC_MCP_INS_TICKET. */
const P = { CLIENTE: 0, TITULO: 1, PEDIDO: 2, SISTEMA: 3 } as const;

/** PROC_MCP_INS_TICKET simulado: crea el 75530; sin cliente, el de la empresa del usuario (TEPIC). */
const insertarSimulado: ManejadorSp = (p: ValorParametro[]) => {
  const cod = (p[P.CLIENTE] as number | null) ?? 502312;
  return [
    {
      COD_RECLAMO: 75530,
      TITULO: p[P.TITULO],
      ESTADO: 'NUEVO',
      COD_RESULTADO_RECLAMO: 12,
      RESULTADO_RECLAMO: 'PARA REVISAR',
      COD_CLIENTE: cod,
      CLIENTE: NOMBRES.cliente!.find(([c]) => c === cod)?.[1] ?? null,
    },
  ];
};

const errorSp = (cod: string, mensaje: string, entidad: string | null = null): ManejadorSp => () => [{ RESULTADO: 0, MENSAJE_ERROR: mensaje, COD_ERROR: cod, ENTIDAD: entidad }];

async function crear(args: Record<string, unknown>, sp: ManejadorSp = insertarSimulado) {
  const { acceso, llamadas, transacciones } = accesoSimulado({ PROC_MCP_INS_TICKET: sp, PROC_MCP_RESOLVER_NOMBRE: resolverSimulado });
  const definicion = crearCrearTicket({ acceso, zonaHoraria: ZONA, cache: new CacheCatalogos() });
  const { cliente, eventos } = await conectarCliente([{ nombre: 'crear_ticket', titulo: 'Crear un ticket', descripcion: 'Crea un ticket', ...definicion }]);
  await cliente.listTools(); // el cliente valida structuredContent contra el outputSchema publicado
  const resultado = await cliente.callTool({ name: 'crear_ticket', arguments: args });
  const datos = resultado.structuredContent as unknown as ResultadoCrearTicket & { error?: { codigo: string; mensaje: string; detalle?: unknown } };
  const texto = (resultado.content as { text: string }[])[0]?.text ?? '';
  const insercion = llamadas.find((l) => l.nombre === 'PROC_MCP_INS_TICKET');
  return { datos, llamadas, insercion, transacciones, eventos, texto };
}

const BASE = { titulo: 'Error al facturar la propuesta 7718', pedido: 'Al confirmar la propuesta da error de asiento.' };

describe('crear_ticket', () => {
  it('cliente crea un ticket sin indicar cliente: queda para su empresa y la respuesta trae número, estado y próxima acción', async () => {
    const { datos, insercion, llamadas, transacciones, texto } = await crear(BASE);
    expect(datos).toEqual({
      previsualizacion: false,
      ticket: { id: 75530, titulo: BASE.titulo, estado: 'NUEVO', resultado: 'PARA REVISAR', cliente: { id: 502312, nombre: 'TEPIC' } },
    });
    // Sin cliente no se resuelve nada: lo decide el SP con la sesión.
    expect(llamadas.map((l) => l.nombre)).toEqual(['PROC_MCP_INS_TICKET']);
    expect(insercion?.escritura).toBe(true);
    expect(insercion?.parametros).toEqual([null, BASE.titulo, BASE.pedido, null]);
    expect(transacciones).toEqual({ confirmadas: 1, deshechas: 0 });
    expect(texto).toBe('Ticket #75530 "Error al facturar la propuesta 7718" creado para TEPIC, en NUEVO / PARA REVISAR.');
  });

  it('interno con cliente por nombre: lo resuelve antes de escribir e informa el cliente como { id, nombre }', async () => {
    const { datos, insercion, llamadas } = await crear({ ...BASE, cliente: 'tepic', sistema: 'JK3' });
    expect(llamadas.map((l) => [l.nombre, l.escritura])).toEqual([
      ['PROC_MCP_RESOLVER_NOMBRE', false],
      ['PROC_MCP_INS_TICKET', true],
    ]);
    expect(insercion?.parametros).toEqual([502312, BASE.titulo, BASE.pedido, 'JK3']);
    expect(datos.ticket.cliente).toEqual({ id: 502312, nombre: 'TEPIC' });
  });

  it('cliente por código: se valida contra el alcance y se pasa', async () => {
    const { insercion } = await crear({ ...BASE, cliente: 500001 });
    expect(insercion?.parametros[P.CLIENTE]).toBe(500001);
  });

  it('cliente de otra empresa por nombre: NO_ENCONTRADO y no se crea nada', async () => {
    const { datos, insercion, transacciones } = await crear({ ...BASE, cliente: 'FUTURO' });
    expect(datos.error).toMatchObject({ codigo: 'NO_ENCONTRADO', detalle: { entidad: 'cliente' } });
    expect(insercion).toBeUndefined();
    expect(transacciones).toEqual({ confirmadas: 0, deshechas: 0 });
  });

  it('interno sin cliente: PARAMETRO_INVALIDO que pide el cliente, con rollback', async () => {
    const { datos, transacciones } = await crear(BASE, errorSp('INVALIDO', 'Indicá el cliente del ticket'));
    expect(datos.error).toEqual({ codigo: 'PARAMETRO_INVALIDO', mensaje: 'Indicá el cliente del ticket' });
    expect(transacciones).toEqual({ confirmadas: 0, deshechas: 1 });
  });

  it('usuario de cliente con varias empresas: AMBIGUO con una empresa por candidato', async () => {
    const ambiguo: ManejadorSp = () =>
      [
        { RESULTADO: 0, MENSAJE_ERROR: 'El usuario tiene varias empresas: indicá para cuál es el ticket', COD_ERROR: 'AMBIGUO', COD_CLIENTE: 502312, CLIENTE: 'TEPIC' },
        { RESULTADO: 0, MENSAJE_ERROR: 'El usuario tiene varias empresas: indicá para cuál es el ticket', COD_ERROR: 'AMBIGUO', COD_CLIENTE: 502313, CLIENTE: 'TEPIC SUR' },
      ] as Fila[];
    const { datos, transacciones } = await crear(BASE, ambiguo);
    expect(datos.error).toEqual({
      codigo: 'AMBIGUO',
      mensaje: 'El usuario tiene varias empresas: indicá para cuál es el ticket',
      detalle: {
        candidatos: [
          { id: 502312, nombre: 'TEPIC' },
          { id: 502313, nombre: 'TEPIC SUR' },
        ],
        total: 2,
      },
    });
    expect(transacciones).toEqual({ confirmadas: 0, deshechas: 1 });
  });

  it('previsualizar: corre el alta real, la deshace y responde con id null', async () => {
    const { datos, transacciones, texto, eventos } = await crear({ ...BASE, previsualizar: true });
    expect(datos.previsualizacion).toBe(true);
    expect(datos.ticket).toMatchObject({ id: null, titulo: BASE.titulo, cliente: { id: 502312, nombre: 'TEPIC' } });
    expect(transacciones).toEqual({ confirmadas: 0, deshechas: 1 });
    expect(texto).toBe('Previsualización: se crearía el ticket "Error al facturar la propuesta 7718" para TEPIC, en NUEVO / PARA REVISAR. No se grabó nada.');
    expect(eventos.find((e) => e.evento === 'invocacion_tool')?.previsualizacion).toBe(true);
  });

  it('pedido vacío o de más de 3000 caracteres: PARAMETRO_INVALIDO sin tocar la base', async () => {
    const vacio = await crear({ ...BASE, pedido: '  ' });
    expect(vacio.datos.error).toMatchObject({ codigo: 'PARAMETRO_INVALIDO', mensaje: 'pedido no puede estar vacío.' });
    expect(vacio.llamadas).toHaveLength(0);

    const largo = await crear({ ...BASE, pedido: 'x'.repeat(3001) });
    expect(largo.datos.error?.mensaje).toContain('máximo es de 3000 caracteres');
    expect(largo.llamadas).toHaveLength(0);
  });

  it('valida la entrada sin tocar la base: título vacío o largo, sistema desconocido, "yo" como cliente', async () => {
    for (const args of [{ ...BASE, titulo: ' ' }, { ...BASE, titulo: 'x'.repeat(101) }, { ...BASE, sistema: 'WEB' }]) {
      const { datos, llamadas } = await crear(args);
      expect(datos.error?.codigo).toBe('PARAMETRO_INVALIDO');
      expect(llamadas).toHaveLength(0);
    }
    const yo = await crear({ ...BASE, cliente: 'yo' });
    expect(yo.datos.error?.codigo).toBe('PARAMETRO_INVALIDO');
    expect(yo.llamadas.filter((l) => l.escritura)).toHaveLength(0);
  });
});
