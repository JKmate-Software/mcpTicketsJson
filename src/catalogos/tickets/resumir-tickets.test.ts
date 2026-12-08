import { describe, expect, it } from 'vitest';
import { accesoSimulado, conectarCliente, toolDe } from '../../../test/apoyo.js';
import { resolverSimulado, resumenSimulado, TICKETS, TICKETS_COLAS, type TicketSimulado } from '../../../test/datos/tickets-simulados.js';
import { conteosRef, type ResumenTickets } from './resumir-tickets.js';

async function resumir(args: Record<string, unknown>, tickets: TicketSimulado[] = TICKETS) {
  const { acceso, llamadas: todas } = accesoSimulado({ PROC_MCP_RES_TICKETS: resumenSimulado(tickets), PROC_MCP_RESOLVER_NOMBRE: resolverSimulado });
  const { cliente, eventos } = await conectarCliente([await toolDe('tickets', 'resumir_tickets', { acceso, zonaHoraria: 'UTC' })]);
  await cliente.listTools();
  const resultado = await cliente.callTool({ name: 'resumir_tickets', arguments: args });
  const texto = (resultado.content as { text: string }[])[0]?.text ?? '';
  const llamadas = todas.filter((l) => l.nombre === 'PROC_MCP_RES_TICKETS');
  return { resultado, datos: resultado.structuredContent as unknown as ResumenTickets, llamadas, eventos, texto };
}

const suma = (c: { cantidad: number }[] = []) => c.reduce((s, x) => s + x.cantidad, 0);

describe('resumir_tickets', () => {
  it('conteo por estado', async () => {
    const base = TICKETS[3]!; // INICIADO
    const tickets = [
      ...[1, 2, 3].map((i) => ({ ...base, id: i, estado: 'NUEVO' })),
      ...[4, 5].map((i) => ({ ...base, id: i, estado: 'AGENDADO' })),
    ];
    const { datos } = await resumir({ agruparPor: ['estado'] }, tickets);
    expect(datos).toEqual({
      total: 5,
      porEstado: [
        { clave: 'NUEVO', cantidad: 3 },
        { clave: 'AGENDADO', cantidad: 2 },
      ],
    });
  });

  it('dimensiones por defecto: estado, prioridad y cliente; una llamada por dimensión', async () => {
    const { datos, llamadas, eventos } = await resumir({});
    expect(Object.keys(datos).sort()).toEqual(['porCliente', 'porEstado', 'porPrioridad', 'total']);
    expect(llamadas.map((l) => l.parametros[0])).toEqual(['ESTADO', 'PRIORIDAD', 'CLIENTE']);
    expect(eventos.find((e) => e.evento === 'invocacion_tool')).toMatchObject({ llamadasBase: 3 });
  });

  it('solo abiertos por defecto y los mismos filtros que buscar_tickets', async () => {
    const { datos, llamadas } = await resumir({ agruparPor: ['estado'], asignadoA: 'yo' });
    expect(datos.total).toBe(2);
    expect(llamadas[0]?.parametros).toEqual(['ESTADO', null, 1, null, null, 15169, null, null, null, null, null, null, 0, null, null, 10]);
  });

  it('cliente y persona por nombre y días sin movimiento, como buscar_tickets', async () => {
    const { datos, llamadas } = await resumir({ agruparPor: ['estado'], cliente: 'otro cliente', asignadoA: 'carolina', diasSinMovimiento: 7 });
    expect(llamadas[0]?.parametros.slice(5, 9)).toEqual([15200, null, 501877, 7]);
    expect(datos).toEqual({ total: 1, porEstado: [{ clave: 'ESPERANDO SU RESPUESTA', cantidad: 1 }] });
  });

  describe('colas y próxima acción (etapa 2)', () => {
    it('arranque del día: 8 elementos, las 7 colas en orden más el de clave null, con masAntiguos', async () => {
      const { datos, llamadas, texto } = await resumir({ agruparPor: ['cola'] }, TICKETS_COLAS);
      expect(llamadas[0]?.parametros[0]).toBe('COLA');
      expect(datos.porCola?.map((c) => c.clave)).toEqual([
        'paraRevisar',
        'paraAgendar',
        'paraEnviarPresupuesto',
        'presupuestoSinRespuesta',
        'esperandoConfirmacion',
        'paraFacturar',
        'cancelados',
        null,
      ]);
      const revisar = datos.porCola?.[0];
      expect(revisar).toMatchObject({ cantidad: 4, antiguedadPromedioDias: 6 });
      expect(revisar?.masAntiguos).toEqual([
        { id: 75001, titulo: 'pedido nuevo uno', cliente: { id: 503001, nombre: 'Cliente Colas SA' }, asignadoA: { id: 15169, nombre: 'Andres Pelaez' }, antiguedadDias: 12 },
        { id: 75010, titulo: 'pedido nuevo tres', cliente: { id: 503001, nombre: 'Cliente Colas SA' }, asignadoA: null, antiguedadDias: 8 },
        { id: 75002, titulo: 'pedido nuevo dos', cliente: { id: 503001, nombre: 'Cliente Colas SA' }, asignadoA: null, antiguedadDias: 3 },
      ]);
      expect(datos.porCola?.[7]).toEqual({ clave: null, cantidad: 2, antiguedadPromedioDias: 3 });
      expect(texto).toContain('paraRevisar 4 (más antiguo #75001, 12 días)');
      expect(texto).toContain('sin cola 2');
    });

    it('cola vacía: cantidad 0, promedio null y masAntiguos vacío', async () => {
      const { datos } = await resumir({ agruparPor: ['cola'] }, TICKETS_COLAS);
      expect(datos.porCola?.find((c) => c.clave === 'paraAgendar')).toEqual({ clave: 'paraAgendar', cantidad: 0, antiguedadPromedioDias: null, masAntiguos: [] });
    });

    it('suma de las colas igual al total con cualquier combinación de filtros', async () => {
      for (const args of [{}, { soloAbiertos: false }, { colas: ['cancelados', 'paraRevisar'] }, { proximaAccionDe: 'cliente' }, { asignadoA: 'yo' }]) {
        const { datos } = await resumir({ ...args, agruparPor: ['cola', 'proximaAccionDe'] }, TICKETS_COLAS);
        expect(suma(datos.porCola)).toBe(datos.total);
        expect(suma(datos.porProximaAccionDe)).toBe(datos.total);
      }
    });

    it('con colas se ignora soloAbiertos y se pasan a la base', async () => {
      const { datos, llamadas } = await resumir({ agruparPor: ['cola'], colas: ['cancelados'] }, TICKETS_COLAS);
      expect(llamadas[0]?.parametros.slice(13)).toEqual(['cancelados', null, 10]);
      expect(datos.total).toBe(1);
      expect(datos.porCola?.find((c) => c.clave === 'cancelados')?.masAntiguos?.map((t) => t.id)).toEqual([75009]);
    });

    it('quién tiene la próxima acción: equipo y cliente, y cerrados solo si hay', async () => {
      const abiertos = await resumir({ agruparPor: ['proximaAccionDe'] }, TICKETS_COLAS);
      expect(abiertos.llamadas[0]?.parametros[0]).toBe('PROXIMA_ACCION_DE');
      expect(abiertos.datos.porProximaAccionDe).toEqual([
        { clave: 'equipo', cantidad: 6, antiguedadPromedioDias: 7.7 },
        { clave: 'cliente', cantidad: 3, antiguedadPromedioDias: 7 },
      ]);
      const todos = await resumir({ agruparPor: ['proximaAccionDe'], soloAbiertos: false }, TICKETS_COLAS);
      expect(todos.datos.porProximaAccionDe?.[2]).toEqual({ clave: null, cantidad: 2, antiguedadPromedioDias: 35 });
      expect(todos.texto).toContain('cerrados 2');
    });

    it('el umbral de presupuesto sin respuesta sale de la configuración', async () => {
      const { acceso, llamadas } = accesoSimulado({ PROC_MCP_RES_TICKETS: resumenSimulado(TICKETS_COLAS), PROC_MCP_RESOLVER_NOMBRE: resolverSimulado });
      const { cliente } = await conectarCliente([await toolDe('tickets', 'resumir_tickets', { acceso, zonaHoraria: 'UTC', presupSinRespuestaDias: 3 })]);
      const r = await cliente.callTool({ name: 'resumir_tickets', arguments: { agruparPor: ['cola'] } });
      expect(llamadas[0]?.parametros[15]).toBe(3);
      expect((r.structuredContent as unknown as ResumenTickets).porCola?.find((c) => c.clave === 'presupuestoSinRespuesta')?.cantidad).toBe(2);
    });

    it('cola inexistente → PARAMETRO_INVALIDO sin ir a la base', async () => {
      const { resultado, llamadas } = await resumir({ agruparPor: ['cola'], colas: ['urgentes'] });
      expect(resultado.structuredContent).toMatchObject({ error: { codigo: 'PARAMETRO_INVALIDO' } });
      expect(llamadas).toHaveLength(0);
    });
  });

  it('suma de conteos igual al total en cualquier dimensión y combinación de filtros', async () => {
    for (const args of [{}, { soloAbiertos: false }, { asignadoA: 'yo' }, { texto: 'imagen', buscarEnMensajes: true }]) {
      const { datos } = await resumir({ ...args, agruparPor: ['estado', 'prioridad', 'sistema', 'cliente', 'asignado'] });
      for (const dim of [datos.porEstado, datos.porPrioridad, datos.porSistema, datos.porCliente, datos.porAsignado]) {
        expect(suma(dim)).toBe(datos.total);
      }
    }
  });

  it('top de clientes: 20 con nombre más una fila null con el resto', async () => {
    const tickets: TicketSimulado[] = Array.from({ length: 25 }, (_, i) =>
      Array.from({ length: 30 - i }, (_, j) => ({ ...TICKETS[3]!, id: i * 100 + j, cliente: [600000 + i, `Cliente ${i}`] as [number, string] })),
    ).flat();
    const { datos } = await resumir({ agruparPor: ['cliente'] }, tickets);
    expect(datos.porCliente).toHaveLength(21);
    expect(datos.porCliente?.[0]).toEqual({ clave: { id: 600000, nombre: 'Cliente 0' }, cantidad: 30 });
    expect(datos.porCliente?.[20]).toEqual({ clave: null, cantidad: 10 + 9 + 8 + 7 + 6 });
    expect(suma(datos.porCliente)).toBe(datos.total);
  });

  it('porAsignado: la fila null acumula además los tickets sin asignar', async () => {
    const { datos } = await resumir({ agruparPor: ['asignado'], soloAbiertos: false });
    expect(datos.porAsignado).toEqual([
      { clave: { id: 15169, nombre: 'Andres Pelaez' }, cantidad: 3 },
      { clave: { id: 15200, nombre: 'Carolina Guerra' }, cantidad: 1 },
      { clave: null, cantidad: 2 },
    ]);
  });

  it('tickets sin sistema', async () => {
    const { datos } = await resumir({ agruparPor: ['sistema'] });
    expect(datos.porSistema).toContainEqual({ clave: null, cantidad: 1 });
  });

  it('resumen en texto', async () => {
    const { texto } = await resumir({ asignadoA: 'yo', agruparPor: ['estado', 'prioridad'] });
    expect(texto).toBe('2 tickets abiertos. Por estado: AGENDADO 2. Por prioridad: ALTA 1, CRITICA 1.');
  });

  it('sin tickets: total 0 y dimensiones vacías', async () => {
    const { datos, resultado } = await resumir({ estados: ['A PRESUPUESTAR'], agruparPor: ['estado', 'cliente'] });
    expect(resultado.isError).toBeFalsy();
    expect(datos).toEqual({ total: 0, porEstado: [], porCliente: [] });
  });

  it('dimensión inválida o repetida → PARAMETRO_INVALIDO', async () => {
    for (const agruparPor of [['color'], ['estado', 'estado'], []]) {
      const { resultado } = await resumir({ agruparPor });
      expect(resultado.structuredContent).toMatchObject({ error: { codigo: 'PARAMETRO_INVALIDO' } });
    }
  });

  it('conteosRef no agrega la fila null si no hay resto', () => {
    expect(conteosRef([{ TOTAL: 1, CLAVE_ID: 1, CLAVE: 'A', CANTIDAD: 1 }])).toEqual([{ clave: { id: 1, nombre: 'A' }, cantidad: 1 }]);
  });
});
