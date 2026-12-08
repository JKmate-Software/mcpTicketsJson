import { afterEach, describe, expect, it, vi } from 'vitest';
import { accesoSimulado, conectarCliente, r, toolDe } from '../../../test/apoyo.js';
import type { Sesion } from '../../auth/sesion.js';
import type { Fila, ValorParametro } from '../../db/firebird.js';
import type { ResumenHoras } from './resumir-horas.js';

const ZONA = 'America/Argentina/Buenos_Aires';
/** "Hoy" de la base simulada: un reloj abierto desde antes de hoy es SIN_DETENER. */
const HOY = '2026-12-06';

type Ref = [number, string];
interface Tipo {
  ref: Ref;
  articulo: string | null;
  descanso?: boolean;
}

/** Registro de PRV_MCP_HORAS_BASE simulado, con la tarea, su tipo y su cliente. */
interface Registro {
  dev: Ref;
  tarea: number | null;
  tipo: Tipo | null;
  cliente: Ref | null;
  ticket?: number;
  inicio: string;
  fin: string | null;
}

const ANDRES: Ref = [100936, 'Andres Pelaez'];
const GUSTAVO: Ref = [1117419, 'Gustavo Oviedo'];
const GABRIELA: Ref = [1117500, 'Gabriela Ruiz'];
const TEPIC: Ref = [500100, 'TEPIC SA'];
const FUTURO: Ref = [500200, 'FUTURO SRL'];
const DESARROLLO: Tipo = { ref: [10, 'Desarrollo'], articulo: 'HORADESA' };
const SQL: Tipo = { ref: [11, 'SQL'], articulo: 'HORASQL' };
const DEFECTO: Tipo = { ref: [1, 'DEFECTO'], articulo: null };
const DESCANSO: Tipo = { ref: [20, 'Descanso'], articulo: null, descanso: true };
/** Equipo externo de FUTURO: Gustavo y Gabriela, limitado al cliente FUTURO. */
const EQUIPO_FUTURO = { id: 7, nombre: 'FUTURO externo', integrantes: [GUSTAVO[0], GABRIELA[0]], cliente: FUTURO[0] };

const BASE: Registro[] = [
  { dev: ANDRES, tarea: 6459, tipo: DESARROLLO, cliente: TEPIC, ticket: 74836, inicio: '2026-11-03 09:00:00', fin: '2026-11-03 12:00:00' }, // 3 h
  { dev: ANDRES, tarea: 6459, tipo: DESARROLLO, cliente: TEPIC, ticket: 74836, inicio: '2026-11-04 09:00:00', fin: '2026-11-04 11:30:00' }, // 2,5 h
  { dev: GUSTAVO, tarea: 6500, tipo: SQL, cliente: TEPIC, inicio: '2026-11-05 08:00:00', fin: '2026-11-05 20:00:00' }, // 12 h: dudosa
  { dev: GUSTAVO, tarea: 6510, tipo: DEFECTO, cliente: TEPIC, inicio: '2026-11-06 09:00:00', fin: '2026-11-06 12:00:00' }, // 3 h sin artículo
  { dev: GUSTAVO, tarea: 6520, tipo: DESARROLLO, cliente: FUTURO, ticket: 74900, inicio: '2026-11-10 09:00:00', fin: '2026-11-10 13:00:00' }, // 4 h
  { dev: GABRIELA, tarea: 6530, tipo: DESARROLLO, cliente: FUTURO, inicio: '2026-11-11 09:00:00', fin: '2026-11-11 11:00:00' }, // 2 h
  { dev: GABRIELA, tarea: null, tipo: null, cliente: null, inicio: '2026-11-12 09:00:00', fin: '2026-11-12 10:00:00' }, // 1 h sin tarea
  { dev: ANDRES, tarea: 6540, tipo: DESARROLLO, cliente: null, inicio: '2026-11-13 09:00:00', fin: '2026-11-13 10:30:00' }, // 1,5 h sin cliente
  { dev: ANDRES, tarea: 9000, tipo: DESCANSO, cliente: null, inicio: '2026-11-03 12:00:00', fin: '2026-11-03 13:00:00' }, // descanso
  { dev: GUSTAVO, tarea: 6500, tipo: SQL, cliente: TEPIC, inicio: '2026-11-20 09:00:00', fin: null }, // sin detener
  { dev: ANDRES, tarea: 6459, tipo: DESARROLLO, cliente: TEPIC, ticket: 74836, inicio: '2026-12-02 09:00:00', fin: '2026-12-02 12:30:00' }, // 3,5 h
];

const minutos = (a: string, b: string) => (r(b).getTime() - r(a).getTime()) / 60_000;
const DIMENSIONES = ['cliente', 'desarrollador', 'tipo', 'articulo', 'facturable', 'conTicket', 'mes'];
const error = (cod: string, mensaje: string, entidad: string | null = null): Fila[] => [{ RESULTADO: 0, MENSAJE_ERROR: mensaje, COD_ERROR: cod, ENTIDAD: entidad }];

/** Motivo de no facturable de design D2, en orden. */
const motivo = (x: Registro) => (x.tarea === null ? 'sinTarea' : x.cliente === null ? 'sinCliente' : x.tipo?.articulo ? null : 'sinArticulo');

/**
 * Emula PROC_MCP_RES_HORAS (44): perfil 2 → SIN_ACCESO; perfil 1 (externo de FUTURO) ve FUTURO y
 * sus propios registros sin cliente; descansos fuera; TOTAL, GRUPO ordenados por confiables y FUERA.
 */
function resumenSimulado(registros: Registro[], perfil: 0 | 1 | 2, devSesion: number) {
  return (p: ValorParametro[]): Fila[] => {
    const [desde, hasta, cliente, dev, equipo, ticket, dims, umbral, limite] = p as [string, string, number | null, number | null, number | null, number | null, string | null, number, number | null];
    if (perfil === 2) return error('SIN_ACCESO', 'Un usuario de cliente no puede ver horas registradas');
    const dimensiones = dims ? dims.split(',') : [];
    const desconocida = dimensiones.find((d) => !DIMENSIONES.includes(d));
    if (desconocida) return error('INVALIDO', `Dimensión inválida: ${desconocida}`);
    if (equipo !== null && equipo !== EQUIPO_FUTURO.id) return error('NO_ENCONTRADO', `No existe un equipo activo con el código ${equipo}`, 'equipo');
    const medidos = registros
      .filter((x) => perfil === 0 || x.cliente?.[0] === FUTURO[0] || (x.cliente === null && x.dev[0] === devSesion))
      .filter(
        (x) =>
          !x.tipo?.descanso &&
          x.inicio.slice(0, 10) >= desde &&
          x.inicio.slice(0, 10) <= hasta &&
          (cliente === null || x.cliente?.[0] === cliente) &&
          (dev === null || x.dev[0] === dev) &&
          (ticket === null || x.ticket === ticket) &&
          (equipo === null || (EQUIPO_FUTURO.integrantes.includes(x.dev[0]) && x.cliente?.[0] === EQUIPO_FUTURO.cliente)),
      )
      .map((x) => {
        const duracion = x.fin === null ? 0 : minutos(x.inicio, x.fin);
        const dudosa = x.fin === null ? x.inicio.slice(0, 10) < HOY : duracion > umbral;
        return { x, conf: dudosa ? 0 : duracion, dud: dudosa ? duracion : 0, dudosa: dudosa ? 1 : 0, motivo: motivo(x) };
      });
    const sumar = (filas: typeof medidos) => ({
      MIN_CONFIABLES: filas.reduce((s, f) => s + f.conf, 0),
      MIN_DUDOSOS: filas.reduce((s, f) => s + f.dud, 0),
      REGISTROS: filas.length,
      REGISTROS_DUDOSOS: filas.reduce((s, f) => s + f.dudosa, 0),
    });
    const conMotivo = (m: string | null) => medidos.filter((f) => f.motivo === m).reduce((s, f) => s + f.conf, 0);
    const total: Fila = {
      FILA: 'TOTAL',
      ...sumar(medidos),
      MIN_FACTURABLES: conMotivo(null),
      MIN_SIN_ARTICULO: conMotivo('sinArticulo'),
      MIN_SIN_CLIENTE: conMotivo('sinCliente'),
      MIN_SIN_TAREA: conMotivo('sinTarea'),
    };
    if (!dimensiones.length) return [total];
    const tiene = (d: string) => dimensiones.includes(d);
    const claves = (f: (typeof medidos)[number]): Fila => ({
      COD_CLIENTE: tiene('cliente') ? (f.x.cliente?.[0] ?? null) : null,
      CLIENTE: tiene('cliente') ? (f.x.cliente?.[1] ?? null) : null,
      COD_DESARROLLADOR: tiene('desarrollador') ? f.x.dev[0] : null,
      DESARROLLADOR: tiene('desarrollador') ? f.x.dev[1] : null,
      COD_TIPO: tiene('tipo') ? (f.x.tipo?.ref[0] ?? null) : null,
      TIPO: tiene('tipo') ? (f.x.tipo?.ref[1] ?? null) : null,
      COD_ARTICULO: tiene('articulo') ? (f.x.tipo?.articulo ?? null) : null,
      FACTURABLE: tiene('facturable') ? (f.motivo === null ? 1 : 0) : null,
      MOTIVO_NO_FACTURABLE: tiene('facturable') ? f.motivo : null,
      CON_TICKET: tiene('conTicket') ? (f.x.ticket ? 1 : 0) : null,
      MES: tiene('mes') ? f.x.inicio.slice(0, 7) : null,
    });
    const grupos = new Map<string, { claves: Fila; filas: typeof medidos }>();
    for (const f of medidos) {
      const c = claves(f);
      const k = JSON.stringify(c);
      if (!grupos.has(k)) grupos.set(k, { claves: c, filas: [] });
      grupos.get(k)!.filas.push(f);
    }
    const ordenados = [...grupos.values()]
      .map((g) => ({ FILA: 'GRUPO', ...g.claves, ...sumar(g.filas) }))
      .sort((a, b) => b.MIN_CONFIABLES - a.MIN_CONFIABLES || b.MIN_DUDOSOS - a.MIN_DUDOSOS);
    if (limite === null) return [total, ...ordenados];
    const afuera = ordenados.slice(limite);
    return [
      total,
      ...ordenados.slice(0, limite),
      { FILA: 'FUERA', GRUPOS_FUERA: afuera.length, MIN_CONFIABLES: afuera.reduce((s, g) => s + g.MIN_CONFIABLES, 0), MIN_DUDOSOS: afuera.reduce((s, g) => s + g.MIN_DUDOSOS, 0) },
    ];
  };
}

/** PROC_MCP_RESOLVER_NOMBRE simulado: por id (validación de alcance) o por texto. */
function resolverHoras([tipo, texto, limite, id]: ValorParametro[]): Fila[] {
  const fuentes: Record<string, Ref[]> = {
    cliente: [TEPIC, FUTURO],
    desarrollador: [ANDRES, GUSTAVO, GABRIELA],
    equipo: [[EQUIPO_FUTURO.id, EQUIPO_FUTURO.nombre]],
  };
  const fuente = fuentes[String(tipo)] ?? [];
  const hallados = id !== null ? fuente.filter(([c]) => c === id) : fuente.filter(([, n]) => n.toLowerCase().includes(String(texto).toLowerCase()));
  return hallados.slice(0, Number(limite)).map(([ID, NOMBRE]) => ({ ID, NOMBRE, PUNTAJE: 0.8, TOTAL: hallados.length }));
}

const SESION_CLIENTE: Sesion = { codUsuario: 15246, codDesarrollador: null, codVendedor: null, transporte: 'stdio' };
const SESION_EXTERNA: Sesion = { codUsuario: 20500, codDesarrollador: GABRIELA[0], codVendedor: null, transporte: 'stdio' };

interface Opciones {
  registros?: Registro[];
  perfil?: 0 | 1 | 2;
}

async function resumir(args: Record<string, unknown>, o: Opciones = {}) {
  const perfil = o.perfil ?? 0;
  const sesion = perfil === 2 ? SESION_CLIENTE : perfil === 1 ? SESION_EXTERNA : undefined;
  const { acceso, llamadas: todas } = accesoSimulado({
    PROC_MCP_RES_HORAS: resumenSimulado(o.registros ?? BASE, perfil, sesion?.codDesarrollador ?? ANDRES[0]),
    PROC_MCP_RESOLVER_NOMBRE: resolverHoras,
  });
  const { cliente } = await conectarCliente([await toolDe('tickets', 'resumir_horas', { acceso, zonaHoraria: ZONA })], sesion);
  await cliente.listTools(); // el cliente valida structuredContent contra el outputSchema publicado
  const resultado = await cliente.callTool({ name: 'resumir_horas', arguments: args });
  const texto = (resultado.content as { text: string }[])[0]?.text ?? '';
  const llamadas = todas.filter((l) => l.nombre === 'PROC_MCP_RES_HORAS');
  return { resultado, datos: resultado.structuredContent as unknown as ResumenHoras, llamadas, todas, texto };
}

const NOVIEMBRE = { desde: '2026-11-01', hasta: '2026-11-30' };

describe('resumir_horas (spec horas-registradas, etapa 3)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('horas de un cliente por artículo y desarrollador, con las dudosas aparte', async () => {
    const { datos, llamadas, texto } = await resumir({ cliente: 'TEPIC', ...NOVIEMBRE, agruparPor: ['articulo', 'desarrollador'] });
    expect(llamadas[0]?.parametros).toEqual(['2026-11-01', '2026-11-30', TEPIC[0], null, null, null, 'articulo,desarrollador', 600, null]);
    expect(datos.periodo).toEqual(NOVIEMBRE);
    expect(datos.periodoPorDefecto).toBe(false);
    expect(datos.totales).toMatchObject({ horasConfiables: 8.5, horasDudosas: 12, registrosDudosos: 2 });
    expect(datos.grupos).toEqual([
      { articulo: 'HORADESA', desarrollador: { id: ANDRES[0], nombre: ANDRES[1] }, horasConfiables: 5.5, horasDudosas: 0, registrosDudosos: 0 },
      { articulo: null, desarrollador: { id: GUSTAVO[0], nombre: GUSTAVO[1] }, horasConfiables: 3, horasDudosas: 0, registrosDudosos: 0 },
      { articulo: 'HORASQL', desarrollador: { id: GUSTAVO[0], nombre: GUSTAVO[1] }, horasConfiables: 0, horasDudosas: 12, registrosDudosos: 2 },
    ]);
    expect(datos.fueraDelLimite).toBeUndefined();
    expect(texto).toContain('Dudosas aparte, sin sumar: 12 h en 2 registros dudosos');
  });

  it('las dudosas nunca se suman a las confiables', async () => {
    const { datos } = await resumir({ ...NOVIEMBRE, agruparPor: ['desarrollador'] });
    // 3 + 2,5 + 3 + 4 + 2 + 1 + 1,5 confiables; el registro de 12 h y el reloj sin detener van aparte.
    expect(datos.totales.horasConfiables).toBe(17);
    expect(datos.totales.horasDudosas).toBe(12);
    const suma = datos.grupos.reduce((s, g) => s + g.horasConfiables, 0);
    expect(suma).toBe(17);
  });

  it('ranking de clientes con límite: informa lo que quedó afuera', async () => {
    const { datos, llamadas, texto } = await resumir({ ...NOVIEMBRE, agruparPor: ['cliente'], limite: 1 });
    expect(llamadas[0]?.parametros.at(-1)).toBe(1);
    expect(datos.grupos).toEqual([{ cliente: { id: TEPIC[0], nombre: TEPIC[1] }, horasConfiables: 8.5, horasDudosas: 12, registrosDudosos: 2 }]);
    expect(datos.fueraDelLimite).toEqual({ grupos: 2, horasConfiables: 8.5, horasDudosas: 0 });
    expect(datos.grupos[0]!.horasConfiables + datos.fueraDelLimite!.horasConfiables).toBe(datos.totales.horasConfiables);
    expect(texto).toContain('Fuera del límite: 2 grupos con 8.5 h confiables');
  });

  it('período por defecto: el 7/12/2026 usa diciembre entero y lo informa', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-07T13:00:00Z'));
    const { datos, llamadas, texto } = await resumir({});
    expect(llamadas[0]?.parametros.slice(0, 2)).toEqual(['2026-12-01', '2026-12-31']);
    expect(datos.periodo).toEqual({ desde: '2026-12-01', hasta: '2026-12-31' });
    expect(datos.periodoPorDefecto).toBe(true);
    expect(datos.totales.horasConfiables).toBe(3.5);
    expect(datos.grupos).toEqual([]);
    expect(texto).toContain('mes en curso, por defecto');
  });

  it('horas de un equipo por desarrollador y con o sin ticket (equipo externo: solo su cliente)', async () => {
    const { datos, llamadas, todas } = await resumir({ ...NOVIEMBRE, equipo: 'FUTURO', agruparPor: ['desarrollador', 'conTicket'] });
    expect(todas.find((l) => l.nombre === 'PROC_MCP_RESOLVER_NOMBRE')?.parametros.slice(0, 2)).toEqual(['equipo', 'FUTURO']);
    expect(llamadas[0]?.parametros[4]).toBe(EQUIPO_FUTURO.id);
    expect(datos.grupos).toEqual([
      { desarrollador: { id: GUSTAVO[0], nombre: GUSTAVO[1] }, conTicket: true, horasConfiables: 4, horasDudosas: 0, registrosDudosos: 0 },
      { desarrollador: { id: GABRIELA[0], nombre: GABRIELA[1] }, conTicket: false, horasConfiables: 2, horasDudosas: 0, registrosDudosos: 0 },
    ]);
  });

  it('facturables contra no facturables, con porcentaje sobre las confiables y el motivo', async () => {
    const { datos, texto } = await resumir({ ...NOVIEMBRE, agruparPor: ['facturable'] });
    expect(datos.totales.facturables).toEqual({ horasConfiables: 11.5, porcentaje: 67.6 });
    expect(datos.totales.noFacturables).toEqual({ horasConfiables: 5.5, porcentaje: 32.4, porMotivo: { sinArticulo: 3, sinCliente: 1.5, sinTarea: 1 } });
    expect(datos.grupos).toEqual([
      { facturable: true, motivoNoFacturable: null, horasConfiables: 11.5, horasDudosas: 12, registrosDudosos: 2 },
      { facturable: false, motivoNoFacturable: 'sinArticulo', horasConfiables: 3, horasDudosas: 0, registrosDudosos: 0 },
      { facturable: false, motivoNoFacturable: 'sinCliente', horasConfiables: 1.5, horasDudosas: 0, registrosDudosos: 0 },
      { facturable: false, motivoNoFacturable: 'sinTarea', horasConfiables: 1, horasDudosas: 0, registrosDudosos: 0 },
    ]);
    expect(texto).toContain('no facturables 5.5 h, 32.4 %: sin artículo 3 h, sin cliente 1.5 h, sin tarea 1 h');
  });

  it('tarea con tipo DEFECTO: sus horas son no facturables sinArticulo; reclasificada a Desarrollo, facturables', async () => {
    const antes = await resumir({ cliente: TEPIC[0], ...NOVIEMBRE, agruparPor: ['facturable'] });
    expect(antes.datos.grupos).toContainEqual({ facturable: false, motivoNoFacturable: 'sinArticulo', horasConfiables: 3, horasDudosas: 0, registrosDudosos: 0 });

    const reclasificada = BASE.map((x) => (x.tarea === 6510 ? { ...x, tipo: DESARROLLO } : x));
    const despues = await resumir({ cliente: TEPIC[0], ...NOVIEMBRE, agruparPor: ['facturable'] }, { registros: reclasificada });
    expect(despues.datos.grupos.find((g) => g.facturable === false)).toBeUndefined();
    expect(despues.datos.totales.facturables.horasConfiables).toBe(8.5);
    expect(despues.datos.totales.noFacturables.porMotivo.sinArticulo).toBe(0);
  });

  it('el descanso no suma en ningún total', async () => {
    const { datos } = await resumir({ desarrollador: ANDRES[0], desde: '2026-11-03', hasta: '2026-11-03' });
    expect(datos.totales).toMatchObject({ horasConfiables: 3, horasDudosas: 0, registrosDudosos: 0 });
  });

  it('"yo" filtra por el desarrollador de la sesión', async () => {
    const { llamadas } = await resumir({ desarrollador: 'yo', ...NOVIEMBRE });
    expect(llamadas[0]?.parametros[3]).toBe(ANDRES[0]);
  });

  it('usuario de cliente → SIN_ACCESO', async () => {
    const { resultado } = await resumir({}, { perfil: 2 });
    expect(resultado.isError).toBe(true);
    expect(resultado.structuredContent).toEqual({ error: { codigo: 'SIN_ACCESO', mensaje: 'Un usuario de cliente no puede ver horas registradas' } });
  });

  it('externo resume por cliente: un solo grupo de su cliente más sus horas sin cliente', async () => {
    const { datos } = await resumir({ ...NOVIEMBRE, agruparPor: ['cliente'] }, { perfil: 1 });
    expect(datos.grupos).toEqual([
      { cliente: { id: FUTURO[0], nombre: FUTURO[1] }, horasConfiables: 6, horasDudosas: 0, registrosDudosos: 0 },
      { cliente: null, horasConfiables: 1, horasDudosas: 0, registrosDudosos: 0 },
    ]);
  });

  it('cliente fuera del alcance → NO_ENCONTRADO sin llamar al resumen', async () => {
    const { resultado, llamadas } = await resumir({ cliente: 999999, ...NOVIEMBRE });
    expect(resultado.structuredContent).toMatchObject({ error: { codigo: 'NO_ENCONTRADO', detalle: { entidad: 'cliente' } } });
    expect(llamadas).toHaveLength(0);
  });

  it('dimensión inexistente → PARAMETRO_INVALIDO con las dimensiones válidas, sin tocar la base', async () => {
    const { resultado, todas } = await resumir({ agruparPor: ['proyecto'] });
    expect(resultado.structuredContent).toMatchObject({ error: { codigo: 'PARAMETRO_INVALIDO' } });
    // El detalle de la validación nombra el campo y las opciones válidas.
    const mensaje = JSON.stringify((resultado.structuredContent as { error: { detalle: unknown } }).error.detalle);
    expect(mensaje).toContain('agruparPor');
    for (const d of ['cliente', 'desarrollador', 'tipo', 'articulo', 'facturable', 'conTicket', 'mes']) expect(mensaje).toContain(d);
    expect(todas).toHaveLength(0);
  });

  it('dimensión repetida, límite no positivo o fechas invertidas → PARAMETRO_INVALIDO', async () => {
    for (const args of [{ agruparPor: ['mes', 'mes'] }, { limite: 0 }, { desde: '2026-12-10', hasta: '2026-12-01' }]) {
      const { resultado, todas } = await resumir(args);
      expect(resultado.structuredContent).toMatchObject({ error: { codigo: 'PARAMETRO_INVALIDO' } });
      expect(todas).toHaveLength(0);
    }
  });

  it('agrupa por tipo y por mes con sus claves', async () => {
    const { datos } = await resumir({ desde: '2026-11-01', hasta: '2026-12-31', desarrollador: ANDRES[0], agruparPor: ['tipo', 'mes'] });
    expect(datos.grupos).toEqual([
      { tipo: { id: 10, nombre: 'Desarrollo' }, mes: '2026-11', horasConfiables: 7, horasDudosas: 0, registrosDudosos: 0 },
      { tipo: { id: 10, nombre: 'Desarrollo' }, mes: '2026-12', horasConfiables: 3.5, horasDudosas: 0, registrosDudosos: 0 },
    ]);
  });
});
