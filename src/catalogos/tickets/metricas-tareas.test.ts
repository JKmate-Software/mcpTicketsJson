import { afterEach, describe, expect, it, vi } from 'vitest';
import { accesoSimulado, conectarCliente, r, toolDe } from '../../../test/apoyo.js';
import type { Sesion } from '../../auth/sesion.js';
import type { Fila, ValorParametro } from '../../db/firebird.js';
import type { MetricasTareas } from './metricas-tareas.js';

/*
 * Los criterios de los indicadores (terminada, desvío, cumplimiento, reapertura, descansos fuera)
 * los calcula 45-PROC_MCP_MET_TAREAS y se verificaron contra `crear` (tarea 3.1 y los tests de
 * integración). Acá el SP simulado devuelve las filas de cada escenario y aplica el alcance de
 * métricas (design D5) como el real; se verifica lo que hace el handler: parámetros, mapeo,
 * promedio del equipo, motivo sin comparación, reabiertas y errores.
 */

const ZONA = 'America/Argentina/Buenos_Aires';

type Ref = [number, string];
const ANDRES: Ref = [100936, 'Andres Pelaez'];
const GUSTAVO: Ref = [1117419, 'Gustavo Oviedo'];
const GABRIELA: Ref = [1117500, 'Gabriela Ruiz'];
const LUCIA: Ref = [1117600, 'Lucia Gomez'];
const PEDRO: Ref = [1117700, 'Pedro Sosa'];
const EQUIPO_INTERNO: Ref = [8, 'Interno'];

/** Alcance de métricas de cada sesión simulada (PRV_MCP_ALCANCE_METRICAS). */
interface Perfil {
  sesion: Sesion;
  perfil: 0 | 1 | 2;
  alcance: 'propias' | 'equipo' | 'todos';
  /** Desarrolladores cuyas métricas ve; null = todos. */
  visibles: number[] | null;
}

const sesion = (codUsuario: number, codDesarrollador: number | null): Sesion => ({ codUsuario, codDesarrollador, codVendedor: null, transporte: 'stdio' });
const DESARROLLADOR: Perfil = { sesion: sesion(15169, ANDRES[0]), perfil: 0, alcance: 'propias', visibles: [ANDRES[0]] };
/** Líder de un equipo interno de 4: él, Gustavo, Gabriela y Lucía. */
const LIDER: Perfil = { sesion: sesion(15300, ANDRES[0]), perfil: 0, alcance: 'equipo', visibles: [ANDRES[0], GUSTAVO[0], GABRIELA[0], LUCIA[0]] };
const ADMIN: Perfil = { sesion: sesion(1, null), perfil: 0, alcance: 'todos', visibles: null };
const SIN_DESARROLLADOR: Perfil = { sesion: sesion(15400, null), perfil: 0, alcance: 'propias', visibles: [] };
const CLIENTE: Perfil = { sesion: sesion(15246, null), perfil: 2, alcance: 'propias', visibles: [] };

const error = (cod: string, mensaje: string, entidad: string | null = null): Fila[] => [{ RESULTADO: 0, MENSAJE_ERROR: mensaje, COD_ERROR: cod, ENTIDAD: entidad }];

/** Fila de indicadores con valores por defecto en cero. */
function fila(tipo: 'TOTAL' | 'GRUPO' | 'EQUIPO' | 'REABIERTA', valores: Fila = {}): Fila {
  return {
    FILA: tipo,
    ALCANCE: null,
    SIN_COMPARACION: null,
    INTEGRANTES: null,
    COD_DESARROLLADOR: null,
    DESARROLLADOR: null,
    COD_TIPO: null,
    TIPO: null,
    MES: null,
    TERMINADAS: 0,
    EN_CURSO: 0,
    VENCIDAS: 0,
    MIN_CONFIABLES: 0,
    MIN_DUDOSOS: 0,
    REGISTROS_DUDOSOS: 0,
    DESVIO_PCT: null,
    DESVIO_CONSIDERADAS: 0,
    SIN_ESTIMACION: 0,
    CUMPL_PCT: null,
    CUMPL_CONSIDERADAS: 0,
    SIN_COMPROMISO: 0,
    REAPERTURAS: 0,
    COD_TAREA: null,
    TAREA: null,
    COD_RECLAMO: null,
    REABIERTA_EL: null,
    ...valores,
  };
}

interface Pedido {
  desde: string;
  hasta: string;
  dev: number | null;
  equipo: number | null;
  dims: string[];
  umbral: number;
  reabiertas: boolean;
}

/** Emula los errores y el alcance de PROC_MCP_MET_TAREAS (45); las filas de datos las da cada escenario. */
function metricasSimuladas(p: Perfil, datos: (pedido: Pedido, alcance: string) => Fila[]) {
  return (params: ValorParametro[]): Fila[] => {
    const [desde, hasta, dev, equipo, dims, umbral, reabiertas] = params as [string, string, number | null, number | null, string | null, number, number];
    if (p.perfil === 2) return error('SIN_ACCESO', 'Un usuario de cliente no puede ver métricas de tareas');
    if (dev !== null && p.visibles !== null && !p.visibles.includes(dev)) return error('SIN_ACCESO', 'No podés ver las métricas de ese desarrollador');
    if (dev === null && equipo === null && p.visibles?.length === 0) {
      return error('SIN_ACCESO', 'La sesión no tiene un desarrollador asociado: no hay métricas propias. Indicá un desarrollador o un equipo');
    }
    if (equipo !== null && p.alcance === 'propias') return error('SIN_ACCESO', 'No podés ver las métricas de ese equipo');
    const total = (valores: Fila = {}) => fila('TOTAL', { ALCANCE: p.alcance, ...valores });
    const filas = datos({ desde, hasta, dev, equipo, dims: dims ? dims.split(',') : [], umbral, reabiertas: reabiertas === 1 }, p.alcance);
    return filas.length ? filas.map((f) => (f.FILA === 'TOTAL' ? { ...total(), ...f, ALCANCE: p.alcance } : f)) : [total()];
  };
}

function resolverMetricas([tipo, texto, limite, id]: ValorParametro[]): Fila[] {
  const fuentes: Record<string, Ref[]> = {
    desarrollador: [ANDRES, GUSTAVO, GABRIELA, LUCIA, PEDRO],
    equipo: [EQUIPO_INTERNO],
  };
  const fuente = fuentes[String(tipo)] ?? [];
  const hallados = id !== null ? fuente.filter(([c]) => c === id) : fuente.filter(([, n]) => n.toLowerCase().includes(String(texto).toLowerCase()));
  return hallados.slice(0, Number(limite)).map(([ID, NOMBRE]) => ({ ID, NOMBRE, PUNTAJE: 0.8, TOTAL: hallados.length }));
}

async function medir(args: Record<string, unknown>, perfil: Perfil, datos: (pedido: Pedido, alcance: string) => Fila[] = () => []) {
  const { acceso, llamadas: todas } = accesoSimulado({
    PROC_MCP_MET_TAREAS: metricasSimuladas(perfil, datos),
    PROC_MCP_RESOLVER_NOMBRE: resolverMetricas,
  });
  const { cliente } = await conectarCliente([await toolDe('tickets', 'metricas_tareas', { acceso, zonaHoraria: ZONA })], perfil.sesion);
  await cliente.listTools(); // el cliente valida structuredContent contra el outputSchema publicado
  const resultado = await cliente.callTool({ name: 'metricas_tareas', arguments: args });
  const texto = (resultado.content as { text: string }[])[0]?.text ?? '';
  const llamadas = todas.filter((l) => l.nombre === 'PROC_MCP_MET_TAREAS');
  return { resultado, datos: resultado.structuredContent as unknown as MetricasTareas, llamadas, todas, texto };
}

const NOVIEMBRE = { desde: '2026-11-01', hasta: '2026-11-30' };
const persona = ([id, nombre]: Ref) => ({ id, nombre });

describe('metricas_tareas (spec metricas-equipo)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('desvío por tipo: cada grupo con su desvío, las consideradas y las sin estimación', async () => {
    const { datos, llamadas } = await medir({ ...NOVIEMBRE, agruparPor: ['tipo'] }, LIDER, () => [
      fila('TOTAL', { TERMINADAS: 10, DESVIO_PCT: 12.5, DESVIO_CONSIDERADAS: 7, SIN_ESTIMACION: 3 }),
      fila('GRUPO', { COD_TIPO: 10, TIPO: 'Desarrollo', TERMINADAS: 6, DESVIO_PCT: '18.3', DESVIO_CONSIDERADAS: 5, SIN_ESTIMACION: 1 }),
      fila('GRUPO', { COD_TIPO: 11, TIPO: 'SQL', TERMINADAS: 4, DESVIO_PCT: -4, DESVIO_CONSIDERADAS: 2, SIN_ESTIMACION: 2 }),
    ]);
    expect(llamadas[0]?.parametros).toEqual(['2026-11-01', '2026-11-30', null, null, 'tipo', 600, 0]);
    expect(datos.total.desvio).toEqual({ porcentaje: 12.5, consideradas: 7, sinEstimacion: 3 });
    expect(datos.grupos.map((g) => [g.tipo, g.desvio])).toEqual([
      [{ id: 10, nombre: 'Desarrollo' }, { porcentaje: 18.3, consideradas: 5, sinEstimacion: 1 }],
      [{ id: 11, nombre: 'SQL' }, { porcentaje: -4, consideradas: 2, sinEstimacion: 2 }],
    ]);
    expect(datos.comparacion).toBeUndefined();
  });

  it('persona contra el equipo: el promedio por integrante divide cantidades y horas; desvío y cumplimiento del agregado', async () => {
    const { datos, llamadas, texto } = await medir({ desarrollador: 'Gustavo' }, LIDER, ({ dev }) => [
      fila('TOTAL', { TERMINADAS: 6, EN_CURSO: 2, VENCIDAS: 1, MIN_CONFIABLES: 1890, MIN_DUDOSOS: 240, REGISTROS_DUDOSOS: 1, DESVIO_PCT: 18.3, DESVIO_CONSIDERADAS: 5, SIN_ESTIMACION: 1, CUMPL_PCT: 80, CUMPL_CONSIDERADAS: 5, SIN_COMPROMISO: 1 }),
      fila('EQUIPO', { INTEGRANTES: 4, COD_DESARROLLADOR: dev, TERMINADAS: 18, EN_CURSO: 9, VENCIDAS: 3, MIN_CONFIABLES: 6720, MIN_DUDOSOS: 600, REGISTROS_DUDOSOS: 3, DESVIO_PCT: 22.1, DESVIO_CONSIDERADAS: 15, SIN_ESTIMACION: 3, CUMPL_PCT: 71.4, CUMPL_CONSIDERADAS: 14, SIN_COMPROMISO: 4, REAPERTURAS: 1 }),
    ]);
    expect(llamadas[0]?.parametros[2]).toBe(GUSTAVO[0]);
    expect(datos.total).toMatchObject({ terminadas: 6, enCurso: 2, vencidas: 1, horasConfiables: 31.5, horasDudosas: 4 });
    expect(datos.comparacion).toEqual({
      base: 'equipo',
      integrantes: 4,
      promedio: {
        terminadas: 4.5,
        enCurso: 2.3,
        vencidas: 0.8,
        horasConfiables: 28,
        horasDudosas: 2.5,
        registrosDudosos: 0.8,
        desvio: { porcentaje: 22.1, consideradas: 15, sinEstimacion: 3 },
        cumplimiento: { porcentaje: 71.4, consideradas: 14, sinCompromiso: 4 },
        reaperturas: 0.3,
      },
    });
    expect(datos.motivoSinComparacion).toBeUndefined();
    expect(texto).toContain('Métricas de Gustavo Oviedo');
    expect(texto).toContain('Promedio por integrante del equipo (4 integrantes)');
  });

  it('mis métricas: sin persona, un desarrollador ve las propias con las dudosas aparte', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-07T13:00:00Z'));
    const { datos, llamadas, texto } = await medir({}, DESARROLLADOR, () => [fila('TOTAL', { TERMINADAS: 3, MIN_CONFIABLES: 600, MIN_DUDOSOS: 720, REGISTROS_DUDOSOS: 2 })]);
    expect(llamadas[0]?.parametros.slice(0, 4)).toEqual(['2026-12-01', '2026-12-31', null, null]);
    expect(datos).toMatchObject({ periodo: { desde: '2026-12-01', hasta: '2026-12-31' }, periodoPorDefecto: true, alcance: 'propias' });
    expect(datos.total).toMatchObject({ horasConfiables: 10, horasDudosas: 12, registrosDudosos: 2 });
    expect(datos.comparacion).toBeUndefined();
    expect(texto).toContain('Métricas de tus tareas del 2026-12-01 al 2026-12-31 (mes en curso, por defecto)');
    expect(texto).toContain('10 h confiables (12 h dudosas aparte)');
  });

  it('evolución mes a mes: un grupo por mes con su desvío; sin en curso ni vencidas en los grupos', async () => {
    const { datos, llamadas } = await medir({ desarrollador: GABRIELA[0], desde: '2026-09-01', hasta: '2026-11-30', agruparPor: ['mes'] }, LIDER, () => [
      fila('TOTAL', { TERMINADAS: 9, EN_CURSO: 1, VENCIDAS: 0, SIN_COMPARACION: 'SIN_EQUIPO' }),
      ...['2026-09', '2026-10', '2026-11'].map((MES, i) => fila('GRUPO', { MES, TERMINADAS: 3, EN_CURSO: null, VENCIDAS: null, DESVIO_PCT: 10 * i, DESVIO_CONSIDERADAS: 3 - i, SIN_ESTIMACION: i })),
    ]);
    expect(llamadas[0]?.parametros[4]).toBe('mes');
    expect(datos.total).toMatchObject({ enCurso: 1, vencidas: 0 });
    expect(datos.grupos.map((g) => ({ mes: g.mes, desvio: g.desvio, enCurso: g.enCurso, vencidas: g.vencidas }))).toEqual([
      { mes: '2026-09', desvio: { porcentaje: 0, consideradas: 3, sinEstimacion: 0 }, enCurso: undefined, vencidas: undefined },
      { mes: '2026-10', desvio: { porcentaje: 10, consideradas: 2, sinEstimacion: 1 }, enCurso: undefined, vencidas: undefined },
      { mes: '2026-11', desvio: { porcentaje: 20, consideradas: 1, sinEstimacion: 2 }, enCurso: undefined, vencidas: undefined },
    ]);
  });

  it('criterios del SP: sin estimación fuera del desvío, dudosas aparte (+25 %), terminada a tiempo cuenta como cumplida, descanso fuera', async () => {
    // 10 terminadas, 3 sin estimación; una estimada en 4 h con 5 h confiables y 12 h dudosas;
    // la cumplida antes de su compromiso; el descanso no suma ni terminadas ni horas.
    const { datos } = await medir({ ...NOVIEMBRE }, DESARROLLADOR, () => [
      fila('TOTAL', { TERMINADAS: 10, MIN_CONFIABLES: 300, MIN_DUDOSOS: 720, REGISTROS_DUDOSOS: 1, DESVIO_PCT: 25, DESVIO_CONSIDERADAS: 7, SIN_ESTIMACION: 3, CUMPL_PCT: 100, CUMPL_CONSIDERADAS: 1, SIN_COMPROMISO: 9 }),
    ]);
    expect(datos.total).toMatchObject({
      terminadas: 10,
      horasConfiables: 5,
      horasDudosas: 12,
      desvio: { porcentaje: 25, consideradas: 7, sinEstimacion: 3 },
      cumplimiento: { porcentaje: 100, consideradas: 1, sinCompromiso: 9 },
    });
  });

  it('retrabajo: con incluirReabiertas lista cada tarea una vez con desarrollador, ticket y fecha', async () => {
    const { datos, llamadas, texto } = await medir({ ...NOVIEMBRE, incluirReabiertas: true }, LIDER, () => [
      fila('TOTAL', { REAPERTURAS: 1 }),
      fila('REABIERTA', { COD_TAREA: 6459, TAREA: 'Revisar error de asiento', COD_DESARROLLADOR: GUSTAVO[0], DESARROLLADOR: GUSTAVO[1], COD_RECLAMO: 74836, REABIERTA_EL: r('2026-11-10 00:00:00') }),
    ]);
    expect(llamadas[0]?.parametros.at(-1)).toBe(1);
    expect(datos.total.reaperturas).toBe(1);
    expect(datos.reabiertas).toEqual([{ tarea: { id: 6459, nombre: 'Revisar error de asiento' }, desarrollador: persona(GUSTAVO), ticketId: 74836, reabiertaEl: '2026-11-10' }]);
    expect(texto).toContain('Reabiertas: #6459 (2026-11-10)');
  });

  it('sin incluirReabiertas no viene la lista', async () => {
    const { datos } = await medir({ ...NOVIEMBRE }, LIDER, () => [fila('TOTAL', { REAPERTURAS: 2 })]);
    expect(datos.reabiertas).toBeUndefined();
    expect(datos.total.reaperturas).toBe(2);
  });

  it('persona sin equipo: comparación null y la respuesta lo aclara', async () => {
    const { datos, texto } = await medir({ desarrollador: PEDRO[0] }, ADMIN, () => [fila('TOTAL', { TERMINADAS: 2, SIN_COMPARACION: 'SIN_EQUIPO' })]);
    expect(datos.comparacion).toBeNull();
    expect(datos.motivoSinComparacion).toBe('SIN_EQUIPO');
    expect(texto).toContain('no integra ningún equipo activo');
  });

  it('"yo" sin permiso de ver métricas de otros: comparación null con SIN_PERMISO', async () => {
    const { datos, llamadas, texto } = await medir({ desarrollador: 'yo' }, DESARROLLADOR, () => [fila('TOTAL', { SIN_COMPARACION: 'SIN_PERMISO' })]);
    expect(llamadas[0]?.parametros[2]).toBe(ANDRES[0]);
    expect(datos).toMatchObject({ comparacion: null, motivoSinComparacion: 'SIN_PERMISO' });
    expect(texto).toContain('no ve métricas de otros');
  });

  it('líder sin indicar persona: un grupo por cada integrante de su equipo', async () => {
    const { datos } = await medir({ agruparPor: ['desarrollador'], ...NOVIEMBRE }, LIDER, () => [
      fila('TOTAL', { TERMINADAS: 8 }),
      ...[ANDRES, GUSTAVO, GABRIELA, LUCIA].map(([COD_DESARROLLADOR, DESARROLLADOR]) => fila('GRUPO', { COD_DESARROLLADOR, DESARROLLADOR, TERMINADAS: 2 })),
    ]);
    expect(datos.alcance).toBe('equipo');
    expect(datos.grupos.map((g) => g.desarrollador)).toEqual([ANDRES, GUSTAVO, GABRIELA, LUCIA].map(persona));
  });

  it('gerencia ve la sobrecarga: alcance todos, con en curso y vencidas por desarrollador', async () => {
    const { datos } = await medir({ agruparPor: ['desarrollador'] }, ADMIN, () => [
      fila('TOTAL', { EN_CURSO: 14, VENCIDAS: 5 }),
      fila('GRUPO', { COD_DESARROLLADOR: PEDRO[0], DESARROLLADOR: PEDRO[1], EN_CURSO: 9, VENCIDAS: 4 }),
      fila('GRUPO', { COD_DESARROLLADOR: LUCIA[0], DESARROLLADOR: LUCIA[1], EN_CURSO: 5, VENCIDAS: 1 }),
    ]);
    expect(datos.alcance).toBe('todos');
    expect(datos.grupos.map((g) => [g.desarrollador?.nombre, g.enCurso, g.vencidas])).toEqual([
      [PEDRO[1], 9, 4],
      [LUCIA[1], 5, 1],
    ]);
  });

  it('equipo: pasa el código resuelto y no hay comparación', async () => {
    const { datos, llamadas } = await medir({ equipo: 'Interno' }, LIDER, () => [fila('TOTAL', { TERMINADAS: 4 })]);
    expect(llamadas[0]?.parametros.slice(2, 4)).toEqual([null, EQUIPO_INTERNO[0]]);
    expect(datos.comparacion).toBeUndefined();
  });

  it('integrante prestado: la base limita al cliente del equipo externo; el handler pasa la persona sin filtrar más', async () => {
    const externo: Perfil = { ...LIDER, visibles: [ANDRES[0], GUSTAVO[0]] };
    const { datos, llamadas } = await medir({ desarrollador: GUSTAVO[0] }, externo, () => [fila('TOTAL', { TERMINADAS: 1, SIN_COMPARACION: 'SIN_PERMISO' })]);
    expect(llamadas[0]?.parametros.slice(2, 4)).toEqual([GUSTAVO[0], null]);
    expect(datos.total.terminadas).toBe(1);
  });

  it('líder pide un desarrollador fuera de su equipo → SIN_ACCESO', async () => {
    const { resultado } = await medir({ desarrollador: PEDRO[0] }, LIDER);
    expect(resultado.isError).toBe(true);
    expect(resultado.structuredContent).toMatchObject({ error: { codigo: 'SIN_ACCESO' } });
  });

  it('sesión sin desarrollador ni permiso, sin persona → SIN_ACCESO que explica que no tiene métricas propias', async () => {
    const { resultado } = await medir({}, SIN_DESARROLLADOR);
    expect(resultado.structuredContent).toMatchObject({ error: { codigo: 'SIN_ACCESO' } });
    expect((resultado.structuredContent as { error: { mensaje: string } }).error.mensaje).toContain('no hay métricas propias');
  });

  it('usuario de cliente → SIN_ACCESO', async () => {
    const { resultado } = await medir({}, CLIENTE);
    expect(resultado.structuredContent).toMatchObject({ error: { codigo: 'SIN_ACCESO' } });
  });

  it('desarrollador y equipo a la vez, o dimensión desconocida → PARAMETRO_INVALIDO sin tocar la base', async () => {
    for (const args of [{ desarrollador: GUSTAVO[0], equipo: EQUIPO_INTERNO[0] }, { agruparPor: ['cliente'] }, { agruparPor: ['mes', 'mes'] }]) {
      const { resultado, todas } = await medir(args, ADMIN);
      expect(resultado.structuredContent).toMatchObject({ error: { codigo: 'PARAMETRO_INVALIDO' } });
      expect(todas).toHaveLength(0);
    }
  });
});
