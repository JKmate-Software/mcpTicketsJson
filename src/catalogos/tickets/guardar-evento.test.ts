import { describe, expect, it } from 'vitest';
import { accesoSimulado, conectarCliente, r, type ManejadorSp } from '../../../test/apoyo.js';
import { NOMBRES, resolverSimulado } from '../../../test/datos/tickets-simulados.js';
import { CacheCatalogos } from '../../busqueda/catalogo.js';
import type { ValorParametro } from '../../db/firebird.js';
import { crearGuardarEvento, rangoOcupacion, type ResultadoGuardarEvento } from './guardar-evento.js';

const ZONA = 'America/Argentina/Buenos_Aires';

NOMBRES.persona = [
  [15169, 'Andres Pelaez'],
  [20044, 'Gustavo Oviedo'],
  [20045, 'Gustavo Oviedo Ruiz'],
];

/** Posición de cada parámetro de PROC_MCP_GRABAR_EVENTO. */
const P = { EVENTO: 0, RECLAMO: 1, TAREA: 2, INICIO: 3, FIN: 4, TODO_DIA: 5, TITULO: 6, ASISTENTES: 7, INTERNO: 8, BAJA: 9 } as const;

const nombre = (id: number) => NOMBRES.persona!.find(([c]) => c === id)?.[1] ?? '';

/**
 * PROC_MCP_GRABAR_EVENTO simulado: el alta sale #4410; un cambio conserva el número y, sin
 * asistentes, los de antes (15169). Un evento de ticket visible deja el ticket AGENDADO.
 */
const grabarSimulado: ManejadorSp = (p: ValorParametro[]) => {
  if (p[P.BAJA] === 1) return [{ BAJA: 1, COD_EVENTO: p[P.EVENTO] }];
  const reclamo = (p[P.RECLAMO] as number | null) ?? (p[P.EVENTO] === 4300 ? 75480 : null);
  const tarea = p[P.TAREA] as number | null;
  const visible = reclamo !== null && p[P.INTERNO] !== 1;
  const asistentes = String(p[P.ASISTENTES] ?? '15169')
    .split(',')
    .map((id) => `${id}|${nombre(Number(id))}`)
    .join(';');
  return [
    {
      BAJA: 0,
      COD_EVENTO: (p[P.EVENTO] as number | null) ?? 4410,
      FECHA_EVENTO: r(String(p[P.INICIO] ?? '2026-12-11 10:00:00') + '.000'),
      FECHA_HASTA: r(String(p[P.FIN] ?? '2026-12-11 11:00:00') + '.000'),
      TODO_DIA: p[P.TODO_DIA] ?? 0,
      TITULO: (p[P.TITULO] as string | null) ?? (tarea ? `Tarea ${tarea}: Revisar error de asiento` : `Ticket ${reclamo}: Visita`),
      COD_RECLAMO: reclamo,
      COD_ASIGNACION_JK3: tarea,
      VISIBLE_CLIENTE: visible ? 1 : 0,
      ASISTENTES: asistentes,
      ESTADO_TICKET: reclamo === null ? null : visible ? 'AGENDADO' : 'NUEVO',
    },
  ];
};

/** Gustavo (20044) ya tiene el evento 4398 de 10 a 12 el 10/12. */
const ocupadosSimulado: ManejadorSp = (p: ValorParametro[]) =>
  String(p[7]).split(',').includes('20044')
    ? [{ COD_USUARIO_OCUPADO: 20044, COD_EVENTO: 4398, FECHA_EVENTO: r('2026-12-10 10:00:00.000'), FECHA_HASTA: r('2026-12-10 12:00:00.000'), TODO_DIA: 0 }]
    : [];

const errorSp = (cod: string, mensaje: string, entidad: string | null = null): ManejadorSp => () => [{ RESULTADO: 0, MENSAJE_ERROR: mensaje, COD_ERROR: cod, ENTIDAD: entidad }];

async function guardar(args: Record<string, unknown>, grabar: ManejadorSp = grabarSimulado) {
  const { acceso, llamadas, transacciones } = accesoSimulado({
    PROC_MCP_GRABAR_EVENTO: grabar,
    PROC_MCP_LIST_AGENDA: ocupadosSimulado,
    PROC_MCP_RESOLVER_NOMBRE: resolverSimulado,
  });
  const definicion = crearGuardarEvento({ acceso, zonaHoraria: ZONA, cache: new CacheCatalogos() });
  const { cliente, eventos } = await conectarCliente([{ nombre: 'guardar_evento', titulo: 'Guardar un evento', descripcion: 'Guarda un evento', ...definicion }]);
  await cliente.listTools(); // el cliente valida structuredContent contra el outputSchema publicado
  const resultado = await cliente.callTool({ name: 'guardar_evento', arguments: args });
  const datos = resultado.structuredContent as unknown as ResultadoGuardarEvento & { error?: { codigo: string; mensaje: string; detalle?: unknown } };
  const texto = (resultado.content as { text: string }[])[0]?.text ?? '';
  const grabacion = llamadas.find((l) => l.nombre === 'PROC_MCP_GRABAR_EVENTO');
  const ocupados = llamadas.find((l) => l.nombre === 'PROC_MCP_LIST_AGENDA');
  return { datos, llamadas, grabacion, ocupados, transacciones, eventos, texto };
}

const JUEVES = { inicio: '2026-12-10T09:00:00-03:00', fin: '2026-12-10T11:00:00-03:00' };
const ANDRES = { id: 15169, nombre: 'Andres Pelaez' };
const GUSTAVO = { id: 20044, nombre: 'Gustavo Oviedo' };

describe('guardar_evento', () => {
  it('agendar una tarea con dos asistentes: evento interno y los superpuestos de cada uno', async () => {
    const { datos, grabacion, ocupados, llamadas, transacciones, texto } = await guardar({ tareaId: 6459, ...JUEVES, asistentes: ['yo', 'Gustavo Oviedo'] });
    expect(datos).toEqual({
      previsualizacion: false,
      evento: {
        id: 4410,
        inicio: '2026-12-10T09:00:00-03:00',
        fin: '2026-12-10T11:00:00-03:00',
        todoElDia: false,
        titulo: 'Tarea 6459: Revisar error de asiento',
        asistentes: [ANDRES, GUSTAVO],
        ticketId: null,
        tareaId: 6459,
        visibleCliente: false,
      },
      estadoTicket: null,
      superpuestos: [{ persona: GUSTAVO, eventoId: 4398, inicio: '2026-12-10T10:00:00-03:00', fin: '2026-12-10T12:00:00-03:00' }],
    });
    // Nombres resueltos en lectura antes de escribir; superpuestos en la misma escritura, sin el evento nuevo.
    expect(llamadas.map((l) => [l.nombre, l.escritura])).toEqual([
      ['PROC_MCP_RESOLVER_NOMBRE', false],
      ['PROC_MCP_RESOLVER_NOMBRE', false],
      ['PROC_MCP_GRABAR_EVENTO', true],
      ['PROC_MCP_LIST_AGENDA', true],
    ]);
    expect(grabacion?.parametros).toEqual([null, null, 6459, '2026-12-10 09:00:00', '2026-12-10 11:00:00', null, null, '15169,20044', null, 0]);
    expect(ocupados?.parametros).toEqual(['OCUPADOS', '2026-12-10 09:00:00', '2026-12-10 11:00:00', null, null, null, null, '15169,20044', 4410, null, null]);
    expect(transacciones).toEqual({ confirmadas: 1, deshechas: 0 });
    expect(texto).toBe(
      'Evento #4410 agendado: tarea #6459, 2026-12-10 09:00 a 11:00, con Andres Pelaez, Gustavo Oviedo, interno. Superposiciones: Gustavo Oviedo (evento #4398, 10:00).',
    );
  });

  it('visita a un cliente: un evento de ticket es visible e informa el estado con el que quedó el ticket', async () => {
    const { datos, grabacion, texto } = await guardar({ ticketId: 75480, inicio: '2026-12-11T10:00:00-03:00', fin: '2026-12-11T11:00:00-03:00' });
    expect(grabacion?.parametros[P.INTERNO]).toBeNull();
    expect(grabacion?.parametros[P.ASISTENTES]).toBeNull(); // sin asistentes, el SP usa la sesión
    expect(datos.evento).toMatchObject({ ticketId: 75480, visibleCliente: true, asistentes: [ANDRES] });
    expect(datos.estadoTicket).toBe('AGENDADO');
    expect(datos.superpuestos).toEqual([]);
    expect(texto).toContain('El ticket quedó en AGENDADO.');
    expect(texto).toContain('Ningún asistente tenía otra cosa en ese horario.');
  });

  it('evento interno de un ticket: no es visible y el ticket no cambia', async () => {
    const { datos, grabacion } = await guardar({ ticketId: 75480, ...JUEVES, interno: true });
    expect(grabacion?.parametros[P.INTERNO]).toBe(1);
    expect(datos.evento?.visibleCliente).toBe(false);
    expect(datos.estadoTicket).toBe('NUEVO');
  });

  it('reprogramar una visita: conserva número y asistentes, sigue visible', async () => {
    const { datos, grabacion } = await guardar({ eventoId: 4300, inicio: '2026-12-11T10:00:00-03:00', fin: '2026-12-11T11:00:00-03:00' });
    expect(grabacion?.parametros).toEqual([4300, null, null, '2026-12-11 10:00:00', '2026-12-11 11:00:00', null, null, null, null, 0]);
    expect(datos.evento).toMatchObject({ id: 4300, inicio: '2026-12-11T10:00:00-03:00', visibleCliente: true, asistentes: [ANDRES] });
  });

  it('previsualizar un alta: corre todo, informa los superpuestos, id null y rollback', async () => {
    const { datos, transacciones, texto, eventos } = await guardar({ tareaId: 6459, ...JUEVES, asistentes: ['yo', 20044], previsualizar: true });
    expect(datos.previsualizacion).toBe(true);
    expect(datos.evento?.id).toBeNull();
    expect(datos.superpuestos).toHaveLength(1);
    expect(transacciones).toEqual({ confirmadas: 0, deshechas: 1 });
    expect(texto).toMatch(/^Previsualización: se agendaría tarea #6459/);
    expect(texto).toContain('No se grabó nada.');
    expect(eventos.find((e) => e.evento === 'invocacion_tool')?.previsualizacion).toBe(true);
  });

  it('previsualizar un cambio conserva el número del evento', async () => {
    const { datos } = await guardar({ eventoId: 4300, inicio: '2026-12-11T10:00:00-03:00', previsualizar: true });
    expect(datos.evento?.id).toBe(4300);
  });

  it('dar de baja: evento null, sin superpuestos, y lo confirma', async () => {
    const { datos, grabacion, ocupados, transacciones, texto } = await guardar({ eventoId: 4410, baja: true });
    expect(grabacion?.parametros).toEqual([4410, null, null, null, null, null, null, null, null, 1]);
    expect(ocupados).toBeUndefined();
    expect(datos).toEqual({ previsualizacion: false, evento: null, estadoTicket: null, superpuestos: [] });
    expect(transacciones).toEqual({ confirmadas: 1, deshechas: 0 });
    expect(texto).toBe('Se dio de baja el evento #4410.');
  });

  it('baja de un evento que dejó hitos: PARAMETRO_INVALIDO que sugiere JK3, con rollback', async () => {
    const { datos, transacciones } = await guardar({ eventoId: 4300, baja: true }, errorSp('INVALIDO', 'El evento 4300 ya dejó hitos en el ticket: dalo de baja desde JK3'));
    expect(datos.error).toEqual({ codigo: 'PARAMETRO_INVALIDO', mensaje: 'El evento 4300 ya dejó hitos en el ticket: dalo de baja desde JK3' });
    expect(transacciones).toEqual({ confirmadas: 0, deshechas: 1 });
  });

  it('ticket y tarea a la vez: PARAMETRO_INVALIDO sin tocar la base', async () => {
    const { datos, llamadas } = await guardar({ ticketId: 75480, tareaId: 6459, ...JUEVES });
    expect(datos.error?.codigo).toBe('PARAMETRO_INVALIDO');
    expect(datos.error?.mensaje).toContain('no a los dos');
    expect(llamadas).toHaveLength(0);
  });

  it('fin anterior al inicio: PARAMETRO_INVALIDO sin tocar la base', async () => {
    const { datos, llamadas } = await guardar({ tareaId: 6459, inicio: '2026-12-10T11:00:00-03:00', fin: '2026-12-10T09:00:00-03:00' });
    expect(datos.error?.codigo).toBe('PARAMETRO_INVALIDO');
    expect(datos.error?.mensaje).toContain('anterior al inicio');
    expect(llamadas).toHaveLength(0);
  });

  it('cliente intenta agendar: SIN_ACCESO que sugiere dejar un mensaje', async () => {
    const { datos } = await guardar({ ticketId: 75496, ...JUEVES }, errorSp('SIN_ACCESO', 'Un usuario de cliente no puede agendar: dejá un mensaje en el ticket pidiendo la visita'));
    expect(datos.error?.codigo).toBe('SIN_ACCESO');
    expect(datos.error?.mensaje).toContain('dejá un mensaje en el ticket');
  });

  it('asistente ambiguo: AMBIGUO con los candidatos y no se graba nada', async () => {
    const { datos, grabacion, transacciones } = await guardar({ tareaId: 6459, ...JUEVES, asistentes: ['Gustavo'] });
    expect(datos.error?.codigo).toBe('AMBIGUO');
    expect(grabacion).toBeUndefined();
    expect(transacciones).toEqual({ confirmadas: 0, deshechas: 0 });
  });

  it('asistentes repetidos ("yo" y su código): se pasan una sola vez, el primero es el dueño', async () => {
    const { grabacion } = await guardar({ tareaId: 6459, ...JUEVES, asistentes: [20044, 'yo', 15169] });
    expect(grabacion?.parametros[P.ASISTENTES]).toBe('20044,15169');
  });

  it('sin vínculo ni evento, o baja sin evento: PARAMETRO_INVALIDO sin tocar la base', async () => {
    for (const args of [{ ...JUEVES }, { baja: true, tareaId: 6459 }, { tareaId: 6459, inicio: 'mañana' }]) {
      const { datos, llamadas } = await guardar(args);
      expect(datos.error?.codigo).toBe('PARAMETRO_INVALIDO');
      expect(llamadas).toHaveLength(0);
    }
  });
});

describe('rangoOcupacion', () => {
  it('todo el día: de las 0 del primer día al final del último', () => {
    expect(rangoOcupacion({ FECHA_EVENTO: r('2026-12-10 00:00:00.000'), FECHA_HASTA: r('2026-12-11 00:00:00.000'), TODO_DIA: 1 })).toEqual({
      desde: '2026-12-10 00:00:00',
      hasta: '2026-12-12 00:00:00',
    });
  });

  it('duración cero: su primer minuto', () => {
    expect(rangoOcupacion({ FECHA_EVENTO: r('2026-12-10 09:00:00.000'), FECHA_HASTA: null, TODO_DIA: 0 })).toEqual({
      desde: '2026-12-10 09:00:00',
      hasta: '2026-12-10 09:01:00',
    });
  });
});
