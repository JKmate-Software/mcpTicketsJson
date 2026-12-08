import { describe, expect, it } from 'vitest';
import { accesoSimulado, conectarCliente, r, toolDe } from '../../../test/apoyo.js';
import { resolverSimulado } from '../../../test/datos/tickets-simulados.js';
import type { Sesion } from '../../auth/sesion.js';
import type { Fila, ValorParametro } from '../../db/firebird.js';
import type { ListadoHoras } from './listar-horas.js';

const ZONA = 'America/Argentina/Buenos_Aires';
/** "Hoy" de la base simulada: un reloj abierto iniciado este día no es dudoso. */
const HOY = '2026-12-06';

/** Registro de HORARIOS_DESARROLLADORES simulado. */
interface Registro {
  id: number;
  dev: [number, string];
  tarea: [number, string] | null;
  ticket?: number;
  cliente: [number, string] | null;
  inicio: string;
  fin: string | null;
}

const ANDRES: [number, string] = [100936, 'Andres Pelaez'];
const GUSTAVO: [number, string] = [1117419, 'Gustavo Oviedo'];
const TEPIC: [number, string] = [500100, 'TEPIC SA'];
const FUTURO: [number, string] = [500200, 'FUTURO SRL'];
const TAREA: [number, string] = [6459, 'Revisar error de asiento'];

const BASE: Registro[] = [
  { id: 19980, dev: ANDRES, tarea: TAREA, ticket: 74836, cliente: TEPIC, inicio: '2026-12-04 09:00:00', fin: null }, // abierto desde antes de hoy
  { id: 19981, dev: ANDRES, tarea: TAREA, ticket: 74836, cliente: TEPIC, inicio: '2026-12-06 09:00:00', fin: null }, // abierto hoy
  { id: 19982, dev: ANDRES, tarea: TAREA, ticket: 74836, cliente: TEPIC, inicio: '2026-12-03 08:00:00', fin: '2026-12-03 20:00:00' }, // 12 h
  { id: 19983, dev: ANDRES, tarea: TAREA, ticket: 74836, cliente: TEPIC, inicio: '2026-12-02 09:00:00', fin: '2026-12-02 12:30:00' }, // 3 h 30
  { id: 19984, dev: GUSTAVO, tarea: [6500, 'Migrar reportes'], cliente: FUTURO, inicio: '2026-11-20 09:00:00', fin: '2026-11-20 11:00:00' },
  { id: 19985, dev: GUSTAVO, tarea: null, cliente: null, inicio: '2026-11-21 09:00:00', fin: '2026-11-21 10:00:00' },
];

const minutos = (a: string, b: string) => (r(b).getTime() - r(a).getTime()) / 60_000;

/** Clasificación de PRV_MCP_HORAS_BASE (spec horas-registradas). */
function clasificar(x: Registro, umbralMin: number): { duracion: number | null; motivo: 'SIN_DETENER' | 'DURACION_EXCESIVA' | null } {
  if (x.fin === null) return { duracion: null, motivo: x.inicio.slice(0, 10) < HOY ? 'SIN_DETENER' : null };
  const duracion = minutos(x.inicio, x.fin);
  return { duracion, motivo: duracion > umbralMin ? 'DURACION_EXCESIVA' : null };
}

/** Emula PROC_MCP_LIST_HORAS (16): perfil 2 → SIN_ACCESO; totales sobre todo el filtro. */
function horasSimuladas(registros: Registro[], perfil: 0 | 2) {
  return (p: ValorParametro[]): Fila[] => {
    const [desde, hasta, dev, cliente, tarea, soloDudosas, soloAbiertos, umbral, limite, desplazamiento] = p as [
      string | null, string | null, number | null, number | null, number | null, number, number, number, number, number,
    ];
    if (perfil === 2) return [{ RESULTADO: 0, MENSAJE_ERROR: 'Un usuario de cliente no puede consultar registros de horas', COD_ERROR: 'SIN_ACCESO', ENTIDAD: null }];
    const filtrados = registros
      .map((x) => ({ x, ...clasificar(x, umbral) }))
      .filter(
        ({ x, motivo }) =>
          (desde === null || x.inicio.slice(0, 10) >= desde) &&
          (hasta === null || x.inicio.slice(0, 10) <= hasta) &&
          (dev === null || x.dev[0] === dev) &&
          (cliente === null || x.cliente?.[0] === cliente) &&
          (tarea === null || x.tarea?.[0] === tarea) &&
          (!soloDudosas || motivo !== null) &&
          (!soloAbiertos || x.fin === null),
      );
    const suma = (dudosa: boolean) => filtrados.filter((f) => (f.motivo !== null) === dudosa).reduce((s, f) => s + (f.duracion ?? 0), 0);
    const ordenados = [...filtrados].sort((a, b) => b.x.inicio.localeCompare(a.x.inicio) || b.x.id - a.x.id);
    return ordenados.slice(desplazamiento, desplazamiento + limite).map(({ x, duracion, motivo }) => ({
      TOTAL: filtrados.length,
      MIN_CONFIABLES: suma(false),
      MIN_DUDOSOS: suma(true),
      CANT_DUDOSOS: filtrados.filter((f) => f.motivo !== null).length,
      COD_HORARIOS_DESARROLLADORES: x.id,
      COD_DESARROLLADOR: x.dev[0],
      DESARROLLADOR: x.dev[1],
      COD_ASIGNACION_JK3: x.tarea?.[0] ?? null,
      TAREA: x.tarea?.[1] ?? null,
      COD_RECLAMO: x.ticket ?? null,
      COD_CLIENTE: x.cliente?.[0] ?? null,
      CLIENTE: x.cliente?.[1] ?? null,
      HORARIO_INICIO: r(x.inicio),
      HORARIO_FIN: x.fin ? r(x.fin) : null,
      DURACION_MIN: duracion,
      ES_DUDOSA: motivo ? 1 : 0,
      MOTIVO_DUDA: motivo,
    }));
  };
}

/** Resolver simulado: desarrolladores y clientes de este test; el resto, de tickets-simulados. */
function resolverHoras(p: ValorParametro[]): Fila[] {
  const [tipo, texto] = p;
  const fuente = tipo === 'desarrollador' ? [ANDRES, GUSTAVO] : tipo === 'cliente' ? [TEPIC] : null; // FUTURO fuera del alcance
  if (!fuente) return resolverSimulado(p);
  const hallados = fuente.filter(([, n]) => n.toLowerCase().includes(String(texto).toLowerCase()));
  return hallados.map(([ID, NOMBRE]) => ({ ID, NOMBRE, PUNTAJE: 1, TOTAL: hallados.length }));
}

const SESION_CLIENTE: Sesion = { codUsuario: 15246, codDesarrollador: null, codVendedor: null, transporte: 'stdio' };

interface Opciones {
  registros?: Registro[];
  perfil?: 0 | 2;
  umbralHoras?: number;
}

async function listar(args: Record<string, unknown>, o: Opciones = {}) {
  const perfil = o.perfil ?? 0;
  const { acceso, llamadas: todas } = accesoSimulado({
    PROC_MCP_LIST_HORAS: horasSimuladas(o.registros ?? BASE, perfil),
    PROC_MCP_RESOLVER_NOMBRE: resolverHoras,
  });
  const deps = { acceso, zonaHoraria: ZONA, ...(o.umbralHoras !== undefined ? { horasDudosasMaxHoras: o.umbralHoras } : {}) };
  const { cliente } = await conectarCliente([await toolDe('tickets', 'listar_horas', deps)], perfil === 2 ? SESION_CLIENTE : undefined);
  await cliente.listTools(); // el cliente valida structuredContent contra el outputSchema publicado
  const resultado = await cliente.callTool({ name: 'listar_horas', arguments: args });
  const texto = (resultado.content as { text: string }[])[0]?.text ?? '';
  const llamadas = todas.filter((l) => l.nombre === 'PROC_MCP_LIST_HORAS');
  return { resultado, datos: resultado.structuredContent as unknown as ListadoHoras, llamadas, todas, texto };
}

describe('listar_horas', () => {
  it('sin filtros: mis registros, con el umbral por defecto (10 h = 600 min) y "yo" desde la sesión', async () => {
    const { datos, llamadas, todas } = await listar({});
    expect(llamadas[0]?.parametros).toEqual([null, null, 100936, null, null, 0, 0, 600, 20, 0]);
    expect(todas.some((l) => l.nombre === 'PROC_MCP_RESOLVER_NOMBRE')).toBe(false);
    expect(datos.total).toBe(4);
    expect(datos.registros.map((x) => x.id)).toEqual([19981, 19980, 19982, 19983]);
  });

  it('reloj abierto desde ayer: SIN_DETENER, sin fin ni duración', async () => {
    const { datos } = await listar({});
    expect(datos.registros.find((x) => x.id === 19980)).toEqual({
      id: 19980,
      desarrollador: { id: 100936, nombre: 'Andres Pelaez' },
      tarea: { id: 6459, nombre: 'Revisar error de asiento' },
      ticketId: 74836,
      cliente: { id: 500100, nombre: 'TEPIC SA' },
      inicio: '2026-12-04T09:00:00-03:00',
      fin: null,
      duracionMin: null,
      esDudoso: true,
      motivoDuda: 'SIN_DETENER',
    });
  });

  it('reloj abierto de hoy: no es dudoso', async () => {
    const { datos } = await listar({});
    expect(datos.registros.find((x) => x.id === 19981)).toMatchObject({ fin: null, duracionMin: null, esDudoso: false, motivoDuda: null });
  });

  it('registro de 12 h con umbral de 10 h: DURACION_EXCESIVA; con umbral de 13 h, confiable', async () => {
    const { datos } = await listar({}, { umbralHoras: 10 });
    expect(datos.registros.find((x) => x.id === 19982)).toMatchObject({ duracionMin: 720, esDudoso: true, motivoDuda: 'DURACION_EXCESIVA' });
    const { datos: otro, llamadas } = await listar({}, { umbralHoras: 13 });
    expect(llamadas[0]?.parametros[7]).toBe(780);
    expect(otro.registros.find((x) => x.id === 19982)).toMatchObject({ esDudoso: false, motivoDuda: null });
  });

  it('umbral fraccionario: 8.5 h → 510 min', async () => {
    const { llamadas } = await listar({}, { umbralHoras: 8.5 });
    expect(llamadas[0]?.parametros[7]).toBe(510);
  });

  it('mis relojes dudosos: soloDudosas con "yo"', async () => {
    const { datos, llamadas } = await listar({ desarrollador: 'yo', soloDudosas: true });
    expect(llamadas[0]?.parametros.slice(2, 7)).toEqual([100936, null, null, 1, 0]);
    expect(datos.registros.map((x) => [x.id, x.motivoDuda])).toEqual([
      [19980, 'SIN_DETENER'],
      [19982, 'DURACION_EXCESIVA'],
    ]);
  });

  it('soloAbiertos: también el reloj de hoy', async () => {
    const { datos } = await listar({ soloAbiertos: true });
    expect(datos.registros.map((x) => x.id)).toEqual([19981, 19980]);
  });

  it('totales sobre todo el filtro, no solo la página; las dudosas aparte', async () => {
    const { datos } = await listar({ limite: 1 });
    expect(datos.registros).toHaveLength(1);
    expect(datos).toMatchObject({ total: 4, hayMas: true, horasConfiables: 3.5, horasDudosas: 12, registrosDudosos: 2 });
  });

  it('30 registros, 2 dudosos, límite 10: 10 registros, total 30 y totales de los 30', async () => {
    const registros: Registro[] = Array.from({ length: 30 }, (_, i) => {
      const dia = String(i + 1).padStart(2, '0');
      const largo = i < 2;
      return { id: 30000 + i, dev: ANDRES, tarea: TAREA, cliente: TEPIC, inicio: `2026-11-${dia} 08:00:00`, fin: `2026-11-${dia} ${largo ? '20' : '09'}:00:00` };
    });
    const { datos } = await listar({ limite: 10 }, { registros });
    expect(datos.registros).toHaveLength(10);
    expect(datos).toMatchObject({ total: 30, hayMas: true, horasConfiables: 28, horasDudosas: 24, registrosDudosos: 2 });
  });

  it('dudosas de un cliente en un mes: el cliente por nombre, sin "yo" por defecto', async () => {
    const { datos, llamadas } = await listar({ cliente: 'tepic', desde: '2026-12-01', hasta: '2026-12-31', soloDudosas: true });
    expect(llamadas[0]?.parametros.slice(0, 7)).toEqual(['2026-12-01', '2026-12-31', null, 500100, null, 1, 0]);
    expect(datos.registros.every((x) => x.cliente?.id === 500100 && x.esDudoso)).toBe(true);
    expect(datos.horasDudosas).toBe(12);
  });

  it('desarrollador por nombre y por tarea', async () => {
    const { datos } = await listar({ desarrollador: 'Gustavo' });
    expect(datos.registros.map((x) => x.id)).toEqual([19985, 19984]);
    expect(datos.registros[0]).toMatchObject({ tarea: null, cliente: null, ticketId: null });
    const { llamadas } = await listar({ tareaId: 6459 });
    expect(llamadas[0]?.parametros.slice(2, 5)).toEqual([null, null, 6459]);
  });

  it('cliente fuera del alcance → NO_ENCONTRADO, sin listar registros', async () => {
    const { resultado, llamadas } = await listar({ cliente: 'FUTURO' });
    expect(resultado.isError).toBe(true);
    expect(resultado.structuredContent).toMatchObject({ error: { codigo: 'NO_ENCONTRADO' } });
    expect(llamadas).toHaveLength(0);
  });

  it('usuario de cliente → SIN_ACCESO', async () => {
    const { resultado } = await listar({ cliente: 500100 }, { perfil: 2 });
    expect(resultado.structuredContent).toEqual({ error: { codigo: 'SIN_ACCESO', mensaje: 'Un usuario de cliente no puede consultar registros de horas' } });
  });

  it('"yo" sin desarrollador en la sesión → PARAMETRO_INVALIDO', async () => {
    const { resultado } = await listar({}, { perfil: 2 });
    expect(resultado.structuredContent).toMatchObject({ error: { codigo: 'PARAMETRO_INVALIDO' } });
  });

  it('desplazamiento más allá del final: lista vacía con el total y los totales', async () => {
    const { datos, llamadas } = await listar({ desplazamiento: 40 });
    expect(datos).toMatchObject({ total: 4, hayMas: false, registros: [], horasConfiables: 3.5, horasDudosas: 12, registrosDudosos: 2 });
    expect(llamadas).toHaveLength(2);
  });

  it('fechas invertidas → PARAMETRO_INVALIDO', async () => {
    const { resultado } = await listar({ desde: '2026-12-10', hasta: '2026-12-01' });
    expect(resultado.structuredContent).toMatchObject({ error: { codigo: 'PARAMETRO_INVALIDO' } });
  });

  it('resumen en texto', async () => {
    const { texto } = await listar({ soloDudosas: true });
    expect(texto).toBe(
      '2 registros de horas (mostrando 1–2). 0 h confiables, 12 h dudosas (2 registros dudosos): ' +
        '#19980 2026-12-04 09:00 Andres Pelaez tarea #6459 abierto [SIN_DETENER]; #19982 2026-12-03 08:00 Andres Pelaez tarea #6459 12 h [DURACION_EXCESIVA].',
    );
  });
});
