import { describe, expect, it } from 'vitest';
import { accesoSimulado, conectarCliente, r, toolDe } from '../../../test/apoyo.js';
import { tareaSimulada } from '../../../test/datos/ticket-74836.js';
import type { Fila, ValorParametro } from '../../db/firebird.js';
import type { TareaDetalle } from './obtener-tarea.js';

const ZONA = 'America/Argentina/Buenos_Aires';

/** Tarea 6459, de otro desarrollador (Gustavo Oviedo), vinculada al ticket 74836. */
const TAREA_6459 = tareaSimulada({
  COD_ASIGNACION_JK3: 6459,
  NOMBRE: 'Revisar error de asiento',
  DESCRIPCION: '<p>Revisar el <b>error</b> al cargar asientos</p>',
  ESTADO_ASIGNACION: 'INICIADA',
  COD_RECLAMO: 74836,
  COD_DESARROLLADOR: 1117419,
  DESARROLLADOR: 'Gustavo Oviedo',
  COD_DESARROLLADOR_RESP: null,
  DESARROLLADOR_RESP: null,
  HORAS_ESTIMADAS: 4,
  FECHA_COMPROMISO: r('2026-12-10'),
});

const comentario = (i: number): Fila => ({
  COD_MENSAJES_ASIGNACION: 88000 + i,
  FECHA_HORA: new Date(r('2026-12-01 09:00:00').getTime() + i * 60_000),
  COD_USUARIO: 15169,
  USUARIO: 'Andres Pelaez',
  MENSAJE: `<p>Avance ${i}</p>`,
});

interface Opciones {
  tarea?: Fila;
  comentarios?: Fila[];
  error?: Fila;
}

/** PROC_MCP_LIST_COMENT_TAREA: los últimos N, en orden ascendente, con TOTAL. */
function comentariosSimulados(lista: Fila[]) {
  return ([, limite]: ValorParametro[]) => lista.slice(-Number(limite)).map((c) => ({ ...c, TOTAL: lista.length }));
}

async function obtener(args: Record<string, unknown>, o: Opciones = {}) {
  const conError = <T,>(f: T) => (o.error ? () => [o.error!] : f);
  const { acceso, llamadas, contextos } = accesoSimulado({
    PROC_MCP_GET_TAREA: conError(() => [o.tarea ?? TAREA_6459]),
    PROC_MCP_LIST_COMENT_TAREA: conError(comentariosSimulados(o.comentarios ?? [comentario(1)])),
  });
  const { cliente, eventos } = await conectarCliente([await toolDe('tickets', 'obtener_tarea', { acceso, zonaHoraria: ZONA })]);
  await cliente.listTools(); // el cliente valida structuredContent contra el outputSchema publicado
  const resultado = await cliente.callTool({ name: 'obtener_tarea', arguments: args });
  const texto = (resultado.content as { text: string }[])[0]?.text ?? '';
  return { resultado, datos: resultado.structuredContent as unknown as TareaDetalle, llamadas, contextos, eventos, texto };
}

describe('obtener_tarea', () => {
  it('tarea de otro desarrollador: nombre, descripción completa, estado, desarrollador, ticket y comentarios', async () => {
    const { datos, resultado, llamadas, contextos, eventos } = await obtener({ tareaId: 6459 });
    expect(resultado.isError).toBeFalsy();
    expect(datos).toEqual({
      id: 6459,
      nombre: 'Revisar error de asiento',
      estado: 'INICIADA',
      prioridad: 2,
      tipo: { id: 1, nombre: 'DESARROLLO' },
      ticketId: 74836,
      desarrollador: { id: 1117419, nombre: 'Gustavo Oviedo' },
      responsable: null,
      horasEstimadas: 4,
      fechaCompromiso: '2026-12-10',
      fechaFin: null,
      vencida: false,
      diasSinMovimiento: 3,
      creadaEn: '2026-10-07T11:29:47.440-03:00',
      descripcion: '<p>Revisar el <b>error</b> al cargar asientos</p>',
      comentarios: [{ id: 88001, fecha: '2026-12-01T09:01:00-03:00', autor: { id: 15169, nombre: 'Andres Pelaez' }, texto: 'Avance 1' }],
      totalComentarios: 1,
    });
    expect(llamadas.map((l) => [l.nombre, l.parametros])).toEqual([
      ['PROC_MCP_GET_TAREA', [6459]],
      ['PROC_MCP_LIST_COMENT_TAREA', [6459, 50]],
    ]);
    expect(contextos[0]?.valores).toMatchObject({ COD_USUARIO: '15169' });
    expect(eventos.find((e) => e.evento === 'invocacion_tool')).toMatchObject({ llamadasBase: 2 });
  });

  it('tarea con muchos comentarios: los 50 más recientes en orden ascendente y el total', async () => {
    const { datos, texto } = await obtener({ tareaId: 6459 }, { comentarios: Array.from({ length: 80 }, (_, i) => comentario(i)) });
    expect(datos.totalComentarios).toBe(80);
    expect(datos.comentarios).toHaveLength(50);
    expect(datos.comentarios[0]?.id).toBe(88030);
    expect(datos.comentarios[49]?.id).toBe(88079);
    expect(texto).toContain('80 comentarios (se muestran los últimos 50)');
  });

  it('límite de comentarios explícito y fuera de rango', async () => {
    const { llamadas } = await obtener({ tareaId: 6459, limiteComentarios: 5 });
    expect(llamadas[1]?.parametros).toEqual([6459, 5]);
    const { resultado } = await obtener({ tareaId: 6459, limiteComentarios: 500 });
    expect(resultado.structuredContent).toMatchObject({ error: { codigo: 'PARAMETRO_INVALIDO' } });
  });

  it('tarea sin comentarios', async () => {
    const { datos } = await obtener({ tareaId: 6459 }, { comentarios: [] });
    expect(datos.comentarios).toEqual([]);
    expect(datos.totalComentarios).toBe(0);
  });

  it('tarea sin descripción: null', async () => {
    const { datos } = await obtener({ tareaId: 6459 }, { tarea: { ...TAREA_6459, DESCRIPCION: null } });
    expect(datos.descripcion).toBeNull();
  });

  it('tarea inexistente → NO_ENCONTRADO', async () => {
    const error = { RESULTADO: 0, MENSAJE_ERROR: 'La tarea 1 no existe', COD_ERROR: 'NO_ENCONTRADO', ENTIDAD: 'tarea' };
    const { resultado } = await obtener({ tareaId: 1 }, { error });
    expect(resultado.isError).toBe(true);
    expect(resultado.structuredContent).toEqual({ error: { codigo: 'NO_ENCONTRADO', mensaje: 'La tarea 1 no existe', detalle: { entidad: 'tarea' } } });
  });

  it('fuera del alcance → SIN_ACCESO sin datos de la tarea', async () => {
    const error = { RESULTADO: 0, MENSAJE_ERROR: 'No tenés acceso a la tarea 6459', COD_ERROR: 'SIN_ACCESO', ENTIDAD: null };
    const { resultado } = await obtener({ tareaId: 6459 }, { error });
    expect(resultado.structuredContent).toEqual({ error: { codigo: 'SIN_ACCESO', mensaje: 'No tenés acceso a la tarea 6459' } });
    expect(JSON.stringify(resultado)).not.toContain('Revisar error de asiento');
  });

  it('resumen en texto', async () => {
    const { texto } = await obtener({ tareaId: 6459 });
    expect(texto).toBe('Tarea #6459 "Revisar error de asiento" — INICIADA, de Gustavo Oviedo, ticket #74836. 1 comentario.');
  });
});
