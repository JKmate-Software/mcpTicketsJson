import { describe, expect, it } from 'vitest';
import { accesoSimulado, SESION_PRUEBA } from '../../../../test/apoyo.js';
import type { EjecutarSp, ValorParametro } from '../../../db/firebird.js';
import { ErrorTool } from '../../../errores.js';
import { elegirCandidato, resolver, resolverOpcional } from './resolver.js';

type Persona = { id: number; nombre: string };

const DESARROLLADORES: Persona[] = [
  { id: 1117419, nombre: 'Gustavo Oviedo' },
  { id: 1117420, nombre: 'Gustavo Oviedo Ruiz' },
  { id: 1117502, nombre: 'Gustavo Ríos' },
  { id: 100936, nombre: 'Andres Pelaez' },
];

const normalizar = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/** PROC_MCP_RESOLVER_NOMBRE simulado: puntaje 1 / 0,8 / 0,5, TOTAL y límite, como el SP. */
function resolverSimulado(fuente: Persona[] = DESARROLLADORES) {
  return (p: ValorParametro[]) => {
    const [, texto, limite, id] = p as [string, string | null, number, number | null];
    if (id !== null) return fuente.filter((d) => d.id === id).map((d) => ({ ID: d.id, NOMBRE: d.nombre, PUNTAJE: 1, TOTAL: 1 }));
    const t = normalizar(texto ?? '');
    const coinciden = fuente
      .map((d) => {
        const n = normalizar(d.nombre);
        return { d, puntaje: n === t ? 1 : n.startsWith(t) ? 0.8 : n.includes(t) ? 0.5 : 0 };
      })
      .filter((x) => x.puntaje > 0)
      .sort((a, b) => b.puntaje - a.puntaje || a.d.nombre.localeCompare(b.d.nombre));
    return coinciden.slice(0, limite).map((x) => ({ ID: x.d.id, NOMBRE: x.d.nombre, PUNTAJE: x.puntaje.toFixed(2), TOTAL: coinciden.length }));
  };
}

function sp(fuente?: Persona[]) {
  const { acceso, llamadas } = accesoSimulado({ PROC_MCP_RESOLVER_NOMBRE: resolverSimulado(fuente) });
  const ejecutar = (trabajo: (sp: EjecutarSp) => Promise<unknown>) => acceso.enTransaccion(trabajo);
  return { ejecutar, llamadas };
}

async function fallo(promesa: Promise<unknown>): Promise<ErrorTool> {
  const e = await promesa.catch((x: unknown) => x);
  expect(e).toBeInstanceOf(ErrorTool);
  return e as ErrorTool;
}

describe('resolver (nombres de las tools, design D4)', () => {
  it('entero: valida el id contra el alcance y devuelve su nombre', async () => {
    const { ejecutar, llamadas } = sp();
    expect(await ejecutar((s) => resolver(s, SESION_PRUEBA, 'desarrollador', 1117419))).toEqual({ id: 1117419, nombre: 'Gustavo Oviedo' });
    expect(llamadas[0]?.parametros).toEqual(['desarrollador', null, 1, 1117419]);
  });

  it('entero fuera del alcance o inexistente: NO_ENCONTRADO con la entidad', async () => {
    const { ejecutar } = sp();
    const e = await fallo(ejecutar((s) => resolver(s, SESION_PRUEBA, 'desarrollador', 999)));
    expect(e.codigo).toBe('NO_ENCONTRADO');
    expect(e.detalle).toEqual({ entidad: 'desarrollador' });
  });

  it('"yo" como desarrollador: el de la sesión', async () => {
    const { ejecutar, llamadas } = sp();
    expect(await ejecutar((s) => resolver(s, SESION_PRUEBA, 'desarrollador', 'yo'))).toEqual({ id: 100936, nombre: 'Andres Pelaez' });
    expect(llamadas[0]?.parametros).toEqual(['desarrollador', null, 1, 100936]);
  });

  it('"yo" como persona: el usuario de la sesión', async () => {
    const { ejecutar, llamadas } = sp([{ id: 15169, nombre: 'Andres Pelaez' }]);
    expect(await ejecutar((s) => resolver(s, SESION_PRUEBA, 'persona', 'Yo'))).toEqual({ id: 15169, nombre: 'Andres Pelaez' });
    expect(llamadas[0]?.parametros).toEqual(['persona', null, 1, 15169]);
  });

  it('"yo" sin desarrollador en la sesión: PARAMETRO_INVALIDO que lo explica, sin ir a la base', async () => {
    const { ejecutar, llamadas } = sp();
    const e = await fallo(ejecutar((s) => resolver(s, { ...SESION_PRUEBA, codDesarrollador: null }, 'desarrollador', 'yo')));
    expect(e.codigo).toBe('PARAMETRO_INVALIDO');
    expect(e.message).toMatch(/no tiene un desarrollador/);
    expect(llamadas).toHaveLength(0);
  });

  it('"yo" para un tipo que no es persona: PARAMETRO_INVALIDO', async () => {
    const { ejecutar } = sp();
    expect((await fallo(ejecutar((s) => resolver(s, SESION_PRUEBA, 'cliente', 'yo')))).codigo).toBe('PARAMETRO_INVALIDO');
  });

  it('nombre con un solo candidato: lo usa', async () => {
    const { ejecutar, llamadas } = sp();
    expect(await ejecutar((s) => resolver(s, SESION_PRUEBA, 'desarrollador', 'rios'))).toEqual({ id: 1117502, nombre: 'Gustavo Ríos' });
    expect(llamadas[0]?.parametros).toEqual(['desarrollador', 'rios', 10, null]);
  });

  it('nombre completo entre parecidos: usa la coincidencia exacta (spec resolucion-nombres)', async () => {
    const { ejecutar } = sp();
    expect(await ejecutar((s) => resolver(s, SESION_PRUEBA, 'desarrollador', 'gustavo oviedo'))).toEqual({ id: 1117419, nombre: 'Gustavo Oviedo' });
  });

  it('nombre ambiguo: AMBIGUO con los candidatos en el detalle', async () => {
    const { ejecutar } = sp();
    const e = await fallo(ejecutar((s) => resolver(s, SESION_PRUEBA, 'desarrollador', 'Gustavo')));
    expect(e.codigo).toBe('AMBIGUO');
    expect(e.detalle).toEqual({
      candidatos: [
        { id: 1117419, nombre: 'Gustavo Oviedo' },
        { id: 1117420, nombre: 'Gustavo Oviedo Ruiz' },
        { id: 1117502, nombre: 'Gustavo Ríos' },
      ],
      total: 3,
    });
  });

  it('nombre sin coincidencias: NO_ENCONTRADO', async () => {
    const { ejecutar } = sp();
    const e = await fallo(ejecutar((s) => resolver(s, SESION_PRUEBA, 'proximaAccion', 'no existe')));
    expect(e.codigo).toBe('NO_ENCONTRADO');
    expect(e.detalle).toEqual({ entidad: 'proximaAccion' });
  });

  it('equipo ambiguo: AMBIGUO con los candidatos (etapa 3, D9)', async () => {
    const equipos = [
      { id: 1, nombre: 'FUTURO S.A.' },
      { id: 2, nombre: 'FUTURO Mobile' },
    ];
    const { ejecutar, llamadas } = sp(equipos);
    const e = await fallo(ejecutar((s) => resolver(s, SESION_PRUEBA, 'equipo', 'futuro')));
    expect(e.codigo).toBe('AMBIGUO');
    expect(e.detalle).toEqual({ candidatos: [{ id: 2, nombre: 'FUTURO Mobile' }, { id: 1, nombre: 'FUTURO S.A.' }], total: 2 });
    expect(llamadas[0]?.parametros[0]).toBe('equipo');
  });

  it('equipo inexistente: NO_ENCONTRADO con entidad equipo', async () => {
    const { ejecutar } = sp([{ id: 1, nombre: 'FUTURO S.A.' }]);
    const e = await fallo(ejecutar((s) => resolver(s, SESION_PRUEBA, 'equipo', 'soporte')));
    expect(e.codigo).toBe('NO_ENCONTRADO');
    expect(e.detalle).toEqual({ entidad: 'equipo' });
    expect(e.message).toContain('ningún equipo');
  });

  it('"yo" no vale para un equipo', async () => {
    const { ejecutar } = sp([{ id: 1, nombre: 'FUTURO S.A.' }]);
    expect((await fallo(ejecutar((s) => resolver(s, SESION_PRUEBA, 'equipo', 'yo')))).codigo).toBe('PARAMETRO_INVALIDO');
  });

  it('dos exactos (homónimos): AMBIGUO', () => {
    const candidatos = [
      { id: 1, nombre: 'Juan Perez', puntaje: 1 },
      { id: 2, nombre: 'Juan Perez', puntaje: 1 },
    ];
    expect(() => elegirCandidato('persona', 'juan perez', { candidatos, total: 2 })).toThrow(ErrorTool);
  });

  it('resolverOpcional: undefined no consulta la base', async () => {
    const { ejecutar, llamadas } = sp();
    expect(await ejecutar((s) => resolverOpcional(s, SESION_PRUEBA, 'cliente', undefined))).toBeUndefined();
    expect(llamadas).toHaveLength(0);
  });
});
