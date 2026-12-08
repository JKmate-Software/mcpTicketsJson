import { describe, expect, it } from 'vitest';
import { ErrorTool } from '../../../errores.js';
import type { EjecutarSp, Fila, ValorParametro } from '../../../db/firebird.js';
import {
  aplicarContrato,
  llamar,
  traducirExcepcion,
  buscarTareas,
  listarAdjuntosTicket,
  listarEventos,
  listarHistorial,
  listarOcupados,
  listarPresupuestosTicket,
  listarComentariosTarea,
  obtenerTarea,
  listarTickets,
  obtenerTicket,
  parsearAsistentes,
  resumirTickets,
  separarFilasResumen,
} from './sp-tickets.js';

/** EjecutarSp simulado: registra las llamadas y devuelve las filas indicadas. */
function spSimulado(filas: Fila[] = []) {
  const llamadas: { nombre: string; parametros: ValorParametro[] }[] = [];
  const sp: EjecutarSp = async (nombre, parametros) => {
    llamadas.push({ nombre, parametros });
    return filas.map((f) => ({ ...f }));
  };
  return { sp, llamadas };
}

const ERROR = { RESULTADO: 0, MENSAJE_ERROR: 'Límite entre 1 y 100 y desplazamiento >= 0' };

describe('contrato RESULTADO/MENSAJE_ERROR/COD_ERROR/ENTIDAD', () => {
  const error = (fila: Fila) => {
    try {
      aplicarContrato('PROC_X', [fila]);
    } catch (e) {
      expect(e).toBeInstanceOf(ErrorTool);
      return e as ErrorTool;
    }
    return expect.unreachable();
  };

  it.each([
    ['NO_ENCONTRADO', 'NO_ENCONTRADO'],
    ['SIN_ACCESO', 'SIN_ACCESO'],
    ['SOLO_LECTURA', 'SOLO_LECTURA'],
    ['AMBIGUO', 'AMBIGUO'],
    ['NO_AUTORIZADO', 'NO_AUTORIZADO'],
    ['INVALIDO', 'PARAMETRO_INVALIDO'],
  ] as const)('COD_ERROR %s → %s con el mensaje del SP', (codBase, codigo) => {
    const e = error({ RESULTADO: 0, MENSAJE_ERROR: 'algo pasó', COD_ERROR: codBase, ENTIDAD: null });
    expect(e.codigo).toBe(codigo);
    expect(e.message).toBe('algo pasó');
  });

  it('NO_ENCONTRADO lleva la entidad en detalle', () => {
    const e = error({ RESULTADO: 0, MENSAJE_ERROR: 'El ticket 1 no existe', COD_ERROR: 'NO_ENCONTRADO', ENTIDAD: 'TICKET' });
    expect(e.serializar()).toEqual({ codigo: 'NO_ENCONTRADO', mensaje: 'El ticket 1 no existe', detalle: { entidad: 'ticket' } });
  });

  it('el código sale de COD_ERROR, nunca del texto del mensaje', () => {
    expect(error({ RESULTADO: 0, MENSAJE_ERROR: 'SIN_ACCESO: NO_AUTORIZADO: no podés', COD_ERROR: 'INVALIDO' }).codigo).toBe('PARAMETRO_INVALIDO');
    expect(error({ RESULTADO: 0, MENSAJE_ERROR: 'NO_AUTORIZADO: no podés' }).codigo).toBe('PARAMETRO_INVALIDO');
  });

  it('filas con RESULTADO = 1 se devuelven sin las columnas del contrato', () => {
    expect(
      aplicarContrato('PROC_X', [
        { RESULTADO: 1, MENSAJE_ERROR: '', COD_ERROR: null, ENTIDAD: null, A: 1 },
        { RESULTADO: 1, MENSAJE_ERROR: '', A: 2 },
      ]),
    ).toEqual([{ A: 1 }, { A: 2 }]);
  });

  it('cero filas = sin datos, no error', () => {
    expect(aplicarContrato('PROC_X', [])).toEqual([]);
  });
});

describe('excepción EXC_MCP_SIN_ACCESO de los SP de negocio', () => {
  const deFirebird = (mensaje: string, gdsparams: unknown[] = [5]) => Object.assign(new Error(mensaje), { gdscode: 335544517, gdsparams });

  it('se reconoce por el nombre de la excepción y pasa a SIN_ACCESO con su texto', () => {
    const e = traducirExcepcion(
      deFirebird("exception 5, EXC_MCP_SIN_ACCESO, El ticket no pertenece a tus clientes, At procedure 'PROC_VALIDA_ACCESO_MCP' line: 12, col: 5"),
    );
    expect(e).toBeInstanceOf(ErrorTool);
    expect((e as ErrorTool).codigo).toBe('SIN_ACCESO');
    expect((e as ErrorTool).message).toBe('El ticket no pertenece a tus clientes');
  });

  it('otra excepción o un texto parecido no cambian', () => {
    const otra = deFirebird('exception 7, EXC_OTRA, SIN ACCESO al ticket');
    expect(traducirExcepcion(otra)).toBe(otra);
    const errorSql = new Error('Column unknown EXC_MCP_SIN_ACCESO_X');
    expect(traducirExcepcion(errorSql)).toBe(errorSql);
  });

  it('llamar traduce la excepción que lanza el SP', async () => {
    const sp: EjecutarSp = async () => {
      throw deFirebird('exception 5, EXC_MCP_SIN_ACCESO, Sin acceso a la tarea');
    };
    await expect(llamar(sp, 'PROC_MCP_GET_TAREA', [1])).rejects.toMatchObject({ codigo: 'SIN_ACCESO', message: 'Sin acceso a la tarea' });
  });
});

describe('wrappers de los SP públicos', () => {
  it('PROC_MCP_GET_TICKET: una fila, o el error del contrato con la entidad', async () => {
    const { sp, llamadas } = spSimulado([{ RESULTADO: 1, MENSAJE_ERROR: '', COD_ERROR: null, ENTIDAD: null, COD_RECLAMO: 74836, ESTADO: 'AGENDADO' }]);
    expect(await obtenerTicket(sp, 74836)).toEqual({ COD_RECLAMO: 74836, ESTADO: 'AGENDADO' });
    expect(llamadas).toEqual([{ nombre: 'PROC_MCP_GET_TICKET', parametros: [74836] }]);
    const noExiste = spSimulado([{ RESULTADO: 0, MENSAJE_ERROR: 'El ticket 1 no existe', COD_ERROR: 'NO_ENCONTRADO', ENTIDAD: 'ticket' }]);
    await expect(obtenerTicket(noExiste.sp, 1)).rejects.toMatchObject({ codigo: 'NO_ENCONTRADO', detalle: { entidad: 'ticket' } });
  });

  it('PROC_MCP_LIST_HIST_TICKET: solo ticket y límite (la visibilidad sale del perfil)', async () => {
    const { sp, llamadas } = spSimulado();
    await listarHistorial(sp, { codReclamo: 74836, limite: 10 });
    expect(llamadas).toEqual([{ nombre: 'PROC_MCP_LIST_HIST_TICKET', parametros: [74836, 10] }]);
  });

  it('PROC_MCP_LIST_TAREAS: orden de la firma, banderas y defaults', async () => {
    const { sp, llamadas } = spSimulado();
    await buscarTareas(sp, { codDesarrollador: 100936, equipo: 'Web', estados: ['INICIADA'], estancadas: 5, vencidas: true, limite: 20, desplazamiento: 40 });
    expect(llamadas[0]).toEqual({
      nombre: 'PROC_MCP_LIST_TAREAS',
      parametros: [100936, null, 'Web', null, 'INICIADA', 1, 0, 1, 5, 0, null, null, null, 0, 20, 40],
    });
  });

  it('PROC_MCP_LIST_AGENDA: modo EVENTOS y modo OCUPADOS', async () => {
    const { sp, llamadas } = spSimulado();
    await listarEventos(sp, { desde: '2026-12-10 00:00:00', hasta: '2026-12-11 00:00:00', codUsuario: 15169, limite: 20, desplazamiento: 0 });
    await listarOcupados(sp, { desde: '2026-12-10 09:00:00', hasta: '2026-12-10 11:00:00', codUsuarios: [15169, 20044], excluirEvento: 4410 });
    expect(llamadas.map((l) => [l.nombre, l.parametros])).toEqual([
      ['PROC_MCP_LIST_AGENDA', ['EVENTOS', '2026-12-10 00:00:00', '2026-12-11 00:00:00', 15169, null, null, null, null, null, 20, 0]],
      ['PROC_MCP_LIST_AGENDA', ['OCUPADOS', '2026-12-10 09:00:00', '2026-12-10 11:00:00', null, null, null, null, '15169,20044', 4410, null, null]],
    ]);
  });

  it('asistentes "cod|nombre;..." → personas', () => {
    expect(parsearAsistentes('15169|Andres Pelaez;20044|Gustavo | Oviedo;0|x;99|')).toEqual([
      { id: 15169, nombre: 'Andres Pelaez' },
      { id: 20044, nombre: 'Gustavo | Oviedo' },
      { id: 99, nombre: '99' },
    ]);
    expect(parsearAsistentes('')).toEqual([]);
    expect(parsearAsistentes(null)).toEqual([]);
  });

  it('PROC_MCP_LIST_TICKETS: arreglos a CSV, opcionales a NULL y defaults', async () => {
    const { sp, llamadas } = spSimulado();
    await listarTickets(sp, {
      estados: ['NUEVO', 'AGENDADO'],
      prioridades: ['ALTA'],
      codUsuarioAsignado: 15169,
      diasSinMovimiento: 7,
      creadoDesde: '2026-09-01',
      texto: 'asiento',
      orden: 'agenda',
      limite: 20,
      desplazamiento: 40,
    });
    expect(llamadas[0]).toEqual({
      nombre: 'PROC_MCP_LIST_TICKETS',
      parametros: ['NUEVO,AGENDADO', 1, 'ALTA', null, 15169, null, null, 7, '2026-09-01', null, 'asiento', 0, 'agenda', 20, 40, null, null, null],
    });
  });

  it('PROC_MCP_LIST_TICKETS: colas, próxima acción y umbral al final (etapa 2)', async () => {
    const { sp, llamadas } = spSimulado();
    await listarTickets(sp, { colas: ['paraRevisar', 'cancelados'], proximaAccionDe: 'cliente', umbralPresupDias: 10, orden: 'actualizacion', limite: 20, desplazamiento: 0 });
    expect(llamadas[0]?.parametros.slice(12)).toEqual(['actualizacion', 20, 0, 'paraRevisar,cancelados', 'cliente', 10]);
  });

  it('PROC_MCP_LIST_TICKETS: propaga el error de validación del SP', async () => {
    const { sp } = spSimulado([ERROR]);
    await expect(listarTickets(sp, { orden: 'actualizacion', limite: 500, desplazamiento: 0 })).rejects.toMatchObject({
      codigo: 'PARAMETRO_INVALIDO',
    });
  });

  it('PROC_MCP_RES_TICKETS: dimensión primero y mismos filtros', async () => {
    const { sp, llamadas } = spSimulado([
      { RESULTADO: 1, MENSAJE_ERROR: '', TOTAL: 12, CLAVE_ID: null, CLAVE: 'AGENDADO', CANTIDAD: 7 },
    ]);
    const filas = await resumirTickets(sp, 'ESTADO', { soloAbiertos: false, sistema: 'JK3' });
    expect(filas).toEqual([{ TOTAL: 12, CLAVE_ID: null, CLAVE: 'AGENDADO', CANTIDAD: 7 }]);
    expect(llamadas[0]).toEqual({ nombre: 'PROC_MCP_RES_TICKETS', parametros: ['ESTADO', null, 0, null, 'JK3', null, null, null, null, null, null, null, 0, null, null, null] });
  });

  it('separarFilasResumen: GRUPO (o sin FILA, etapa 1) y ANTIGUO, con CHAR rellenado', () => {
    const g = { TOTAL: 2, CLAVE_ID: null, CLAVE: 'paraRevisar', CANTIDAD: 2, FILA: 'GRUPO  ' };
    const a = { TOTAL: 2, CLAVE_ID: null, CLAVE: 'paraRevisar', CANTIDAD: null, FILA: 'ANTIGUO', COD_RECLAMO: 1 };
    const viejo = { TOTAL: 2, CLAVE_ID: null, CLAVE: 'NUEVO', CANTIDAD: 2 };
    expect(separarFilasResumen([g, a, viejo])).toEqual({ grupos: [g, viejo], antiguos: [a] });
  });

  it('PROC_MCP_GET_TAREA y PROC_MCP_LIST_COMENT_TAREA', async () => {
    const { sp, llamadas } = spSimulado([{ RESULTADO: 1, MENSAJE_ERROR: '', COD_ASIGNACION_JK3: 6459 }]);
    expect(await obtenerTarea(sp, 6459)).toEqual({ COD_ASIGNACION_JK3: 6459 });
    await listarComentariosTarea(sp, { codAsignacion: 6459, limite: 50 });
    expect(llamadas).toEqual([
      { nombre: 'PROC_MCP_GET_TAREA', parametros: [6459] },
      { nombre: 'PROC_MCP_LIST_COMENT_TAREA', parametros: [6459, 50] },
    ]);
  });

  it.each([
    ['PROC_MCP_LIST_PRESUP_TICKET', listarPresupuestosTicket],
    ['PROC_MCP_LIST_ADJ_TICKET', listarAdjuntosTicket],
  ] as const)('%s recibe solo el ticket y aplica el contrato', async (nombre, wrapper) => {
    const { sp, llamadas } = spSimulado([{ RESULTADO: 1, MENSAJE_ERROR: '', X: 1 }]);
    expect(await wrapper(sp, 74836)).toEqual([{ X: 1 }]);
    expect(llamadas).toEqual([{ nombre, parametros: [74836] }]);
    await expect(wrapper(spSimulado([{ RESULTADO: 0, MENSAJE_ERROR: 'Falta el número de ticket' }]).sp, 0)).rejects.toMatchObject({
      codigo: 'PARAMETRO_INVALIDO',
    });
  });
});
