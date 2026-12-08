import { afterEach, describe, expect, it, vi } from 'vitest';
import { accesoSimulado, conectarCliente, r, toolDe } from '../../../test/apoyo.js';
import type { Sesion } from '../../auth/sesion.js';
import type { Fila, ValorParametro } from '../../db/firebird.js';
import type { MetricasTickets } from './metricas-tickets.js';

const ZONA = 'America/Argentina/Buenos_Aires';

type Ref = [number, string];
const TEPIC: Ref = [500100, 'TEPIC SA'];
const FUTURO: Ref = [500200, 'FUTURO SRL'];

/** Ticket simulado: creación, primer mensaje visible de un operador y primer cierre. */
interface Ticket {
  cliente: Ref;
  creado: string;
  respuesta: string | null;
  cierre: string | null;
  cancelado?: boolean;
}

const TICKETS: Ticket[] = [
  { cliente: TEPIC, creado: '2026-11-02 09:00:00', respuesta: '2026-11-02 12:00:00', cierre: '2026-11-05 09:00:00' }, // lunes 9 → 12: 3 h
  { cliente: TEPIC, creado: '2026-11-10 10:00:00', respuesta: null, cierre: null }, // sin respuesta, abierto
  { cliente: FUTURO, creado: '2026-11-15 08:00:00', respuesta: '2026-11-15 09:30:00', cierre: '2026-12-03 08:00:00', cancelado: true },
  { cliente: FUTURO, creado: '2026-12-01 09:00:00', respuesta: '2026-12-01 15:00:00', cierre: '2026-12-02 09:00:00' },
  { cliente: TEPIC, creado: '2026-10-20 09:00:00', respuesta: '2026-10-20 10:00:00', cierre: '2026-11-20 09:00:00' },
];

const horas = (a: string, b: string) => (r(b).getTime() - r(a).getTime()) / 3_600_000;
const promedio = (valores: number[]) => (valores.length ? Math.round((valores.reduce((s, v) => s + v, 0) / valores.length) * 10) / 10 : null);
const dia = (texto: string) => texto.slice(0, 10);
const finDeMes = (mes: string) => {
  const [a, m] = mes.split('-').map(Number) as [number, number];
  return `${mes}-${String(new Date(Date.UTC(a, m, 0)).getUTCDate()).padStart(2, '0')}`;
};

const siguienteMes = (mes: string) => new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 1)).toISOString().slice(0, 7);

/** Indicadores de design D7 para los tickets dados entre `desde` y `hasta` (abiertos al día `corte`). */
function indicadores(tickets: Ticket[], desde: string, hasta: string, corte: string): Fila {
  const enRango = (t: string | null) => t !== null && dia(t) >= desde && dia(t) <= hasta;
  const entrantes = tickets.filter((t) => enRango(t.creado));
  const cerrados = tickets.filter((t) => enRango(t.cierre));
  const conRespuesta = entrantes.filter((t) => t.respuesta !== null);
  const resueltos = cerrados.filter((t) => !t.cancelado);
  return {
    ENTRANTES: entrantes.length,
    CERRADOS: cerrados.length,
    CANCELADOS: cerrados.filter((t) => t.cancelado).length,
    ABIERTOS: tickets.filter((t) => dia(t.creado) <= corte && (t.cierre === null || dia(t.cierre) > corte)).length,
    PR_HORAS_PROM: promedio(conRespuesta.map((t) => horas(t.creado, t.respuesta!))),
    PR_CONSIDERADAS: conRespuesta.length,
    SIN_RESPUESTA: entrantes.length - conRespuesta.length,
    RES_HORAS_PROM: promedio(resueltos.map((t) => horas(t.creado, t.cierre!))),
    RES_CONSIDERADAS: resueltos.length,
  };
}

/** Emula PROC_MCP_MET_TICKETS (46): perfil 2 → SIN_ACCESO; GRUPO por cliente y/o mes con movimiento; TOTAL al final. */
function metricasSimuladas(perfil: 0 | 2) {
  return (p: ValorParametro[]): Fila[] => {
    const [desde, hasta, cliente, dims] = p as [string, string, number | null, string | null];
    if (perfil === 2) return [{ RESULTADO: 0, MENSAJE_ERROR: 'Un usuario de cliente no puede ver métricas de tickets', COD_ERROR: 'SIN_ACCESO', ENTIDAD: null }];
    const dimensiones = dims ? dims.split(',') : [];
    const universo = TICKETS.filter((t) => cliente === null || t.cliente[0] === cliente);
    const clientes = dimensiones.includes('cliente') ? [TEPIC, FUTURO].filter((c) => universo.some((t) => t.cliente[0] === c[0])) : [null];
    const meses: (string | null)[] = [];
    if (dimensiones.includes('mes')) {
      for (let m = desde.slice(0, 7); m <= hasta.slice(0, 7); m = siguienteMes(m)) meses.push(m);
    } else meses.push(null);
    const grupos: Fila[] = [];
    for (const c of clientes) {
      for (const mes of meses) {
        const tickets = universo.filter((t) => c === null || t.cliente[0] === c[0]);
        const d = mes ? (`${mes}-01` > desde ? `${mes}-01` : desde) : desde;
        const h = mes ? (finDeMes(mes) < hasta ? finDeMes(mes) : hasta) : hasta;
        const ind = indicadores(tickets, d, h, h);
        if (dimensiones.length && ind.ENTRANTES === 0 && ind.CERRADOS === 0) continue; // solo con movimiento
        grupos.push({ FILA: 'GRUPO', COD_CLIENTE: c?.[0] ?? null, CLIENTE: c?.[1] ?? null, MES: mes, ...ind });
      }
    }
    const total = { FILA: 'TOTAL', COD_CLIENTE: null, CLIENTE: null, MES: null, ...indicadores(universo, desde, hasta, hasta) };
    return dimensiones.length ? [...grupos, total] : [total];
  };
}

function resolverClientes([tipo, texto, limite, id]: ValorParametro[]): Fila[] {
  const fuente = tipo === 'cliente' ? [TEPIC, FUTURO] : [];
  const hallados = id !== null ? fuente.filter(([c]) => c === id) : fuente.filter(([, n]) => n.toLowerCase().includes(String(texto).toLowerCase()));
  return hallados.slice(0, Number(limite)).map(([ID, NOMBRE]) => ({ ID, NOMBRE, PUNTAJE: 0.8, TOTAL: hallados.length }));
}

const SESION_CLIENTE: Sesion = { codUsuario: 15246, codDesarrollador: null, codVendedor: null, transporte: 'stdio' };

async function medir(args: Record<string, unknown>, perfil: 0 | 2 = 0) {
  const { acceso, llamadas: todas } = accesoSimulado({ PROC_MCP_MET_TICKETS: metricasSimuladas(perfil), PROC_MCP_RESOLVER_NOMBRE: resolverClientes });
  const { cliente } = await conectarCliente([await toolDe('tickets', 'metricas_tickets', { acceso, zonaHoraria: ZONA })], perfil === 2 ? SESION_CLIENTE : undefined);
  await cliente.listTools(); // el cliente valida structuredContent contra el outputSchema publicado
  const resultado = await cliente.callTool({ name: 'metricas_tickets', arguments: args });
  const texto = (resultado.content as { text: string }[])[0]?.text ?? '';
  const llamadas = todas.filter((l) => l.nombre === 'PROC_MCP_MET_TICKETS');
  return { resultado, datos: resultado.structuredContent as unknown as MetricasTickets, llamadas, todas, texto };
}

describe('metricas_tickets (spec metricas-equipo)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('mes contra el anterior: entrantes, cerrados y abiertos de cada mes, sin listar tickets', async () => {
    const { datos, llamadas, texto } = await medir({ desde: '2026-11-01', hasta: '2026-12-31', agruparPor: ['mes'] });
    expect(llamadas[0]?.parametros).toEqual(['2026-11-01', '2026-12-31', null, 'mes']);
    expect(datos.periodoPorDefecto).toBe(false);
    expect(datos.grupos).toEqual([
      {
        mes: '2026-11',
        entrantes: 3,
        cerrados: 2,
        cancelados: 0,
        abiertos: 2,
        primeraRespuesta: { horasPromedio: 2.3, consideradas: 2, sinRespuesta: 1 },
        resolucion: { horasPromedio: 408, consideradas: 2 },
      },
      {
        mes: '2026-12',
        entrantes: 1,
        cerrados: 2,
        cancelados: 1,
        abiertos: 1,
        primeraRespuesta: { horasPromedio: 6, consideradas: 1, sinRespuesta: 0 },
        resolucion: { horasPromedio: 24, consideradas: 1 },
      },
    ]);
    // abiertos de diciembre = abiertos de noviembre + entrantes - cerrados de diciembre
    expect(datos.grupos[1]!.abiertos).toBe(datos.grupos[0]!.abiertos + datos.grupos[1]!.entrantes - datos.grupos[1]!.cerrados);
    expect(datos.total).toEqual({
      entrantes: 4,
      cerrados: 4,
      cancelados: 1,
      abiertos: 1,
      primeraRespuesta: { horasPromedio: 3.5, consideradas: 3, sinRespuesta: 1 },
      resolucion: { horasPromedio: 280, consideradas: 3 },
    });
    expect(Object.keys(datos)).not.toContain('tickets');
    expect(texto).toContain('Tiempos en horas corridas');
  });

  it('período por defecto: el mes en curso, informado en periodo y periodoPorDefecto', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-07T13:00:00Z'));
    const { datos, llamadas, texto } = await medir({});
    expect(llamadas[0]?.parametros.slice(0, 2)).toEqual(['2026-12-01', '2026-12-31']);
    expect(datos).toMatchObject({ periodo: { desde: '2026-12-01', hasta: '2026-12-31' }, periodoPorDefecto: true, grupos: [] });
    expect(texto).toContain('(mes en curso, por defecto)');
  });

  it('período por defecto agrupando por mes: el mes en curso y los dos anteriores', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-07T13:00:00Z'));
    const { datos, texto } = await medir({ agruparPor: ['mes'] });
    expect(datos.periodo).toEqual({ desde: '2026-10-01', hasta: '2026-12-31' });
    expect(datos.periodoPorDefecto).toBe(true);
    expect(datos.grupos.map((g) => g.mes)).toEqual(['2026-10', '2026-11', '2026-12']);
    expect(texto).toContain('mes en curso y los dos anteriores, por defecto');
  });

  it('tiempos por cliente: cada cliente con primera respuesta y resolución, y sobre cuántos tickets', async () => {
    const { datos } = await medir({ desde: '2026-09-01', hasta: '2026-11-30', agruparPor: ['cliente'] });
    expect(datos.grupos).toEqual([
      {
        cliente: { id: TEPIC[0], nombre: TEPIC[1] },
        entrantes: 3,
        cerrados: 2,
        cancelados: 0,
        abiertos: 1,
        primeraRespuesta: { horasPromedio: 2, consideradas: 2, sinRespuesta: 1 },
        resolucion: { horasPromedio: 408, consideradas: 2 },
      },
      {
        cliente: { id: FUTURO[0], nombre: FUTURO[1] },
        entrantes: 1,
        cerrados: 0,
        cancelados: 0,
        abiertos: 1,
        primeraRespuesta: { horasPromedio: 1.5, consideradas: 1, sinRespuesta: 0 },
        resolucion: { horasPromedio: null, consideradas: 0 },
      },
    ]);
  });

  it('primera respuesta: un ticket del lunes 9 respondido el lunes 12 aporta 3 horas', async () => {
    const { datos } = await medir({ desde: '2026-11-02', hasta: '2026-11-02' });
    expect(datos.total.primeraRespuesta).toEqual({ horasPromedio: 3, consideradas: 1, sinRespuesta: 0 });
  });

  it('ticket sin respuesta: no entra en el promedio y se informa entre los sin respuesta', async () => {
    const { datos } = await medir({ desde: '2026-11-10', hasta: '2026-11-10' });
    expect(datos.total.primeraRespuesta).toEqual({ horasPromedio: null, consideradas: 0, sinRespuesta: 1 });
  });

  it('filtro de cliente por nombre: pasa el código resuelto', async () => {
    const { llamadas, texto } = await medir({ cliente: 'FUTURO', desde: '2026-11-01', hasta: '2026-11-30' });
    expect(llamadas[0]?.parametros[2]).toBe(FUTURO[0]);
    expect(texto).toContain('Tickets de FUTURO SRL');
  });

  it('usuario de cliente → SIN_ACCESO', async () => {
    const { resultado } = await medir({}, 2);
    expect(resultado.isError).toBe(true);
    expect(resultado.structuredContent).toEqual({ error: { codigo: 'SIN_ACCESO', mensaje: 'Un usuario de cliente no puede ver métricas de tickets' } });
  });

  it('dimensión desconocida o fechas invertidas → PARAMETRO_INVALIDO sin tocar la base', async () => {
    for (const args of [{ agruparPor: ['estado'] }, { agruparPor: ['mes', 'mes'] }, { desde: '2026-12-10', hasta: '2026-12-01' }]) {
      const { resultado, todas } = await medir(args);
      expect(resultado.structuredContent).toMatchObject({ error: { codigo: 'PARAMETRO_INVALIDO' } });
      expect(todas).toHaveLength(0);
    }
  });
});
