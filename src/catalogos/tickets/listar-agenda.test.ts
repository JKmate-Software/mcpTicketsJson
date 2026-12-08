import { describe, expect, it } from 'vitest';
import { accesoSimulado, conectarCliente, r, toolDe } from '../../../test/apoyo.js';
import { NOMBRES, resolverSimulado } from '../../../test/datos/tickets-simulados.js';
import type { Sesion } from '../../auth/sesion.js';
import type { Fila, ValorParametro } from '../../db/firebird.js';
import type { Agenda } from './listar-agenda.js';

const ZONA = 'America/Argentina/Buenos_Aires';

/** Evento principal de la tabla simulada; `asistentes` = [codUsuario, nombre][]. */
interface EventoSimulado {
  id: number;
  inicio: string;
  fin: string | null;
  todoElDia?: boolean;
  titulo: string;
  ticket?: number;
  tarea?: number;
  cliente?: [number, string];
  interno?: boolean;
  asistentes: [number, string][];
}

const ANDRES: [number, string] = [15169, 'Andres Pelaez'];
const GUSTAVO: [number, string] = [20044, 'Gustavo Oviedo'];
const CLIENTE: [number, string] = [502312, 'Suscripciones del Cielo SA'];

const EVENTOS: EventoSimulado[] = [
  { id: 4401, inicio: '2026-12-10 09:00:00', fin: '2026-12-10 11:00:00', titulo: 'Revisar error de asiento', tarea: 6459, cliente: CLIENTE, interno: true, asistentes: [ANDRES, GUSTAVO] },
  { id: 4402, inicio: '2026-12-10 14:00:00', fin: '2026-12-10 15:00:00', titulo: 'Visita', ticket: 74836, cliente: CLIENTE, asistentes: [ANDRES] },
  { id: 4403, inicio: '2026-12-10 10:00:00', fin: '2026-12-10 12:00:00', titulo: 'Capacitación', asistentes: [GUSTAVO] },
  { id: 4404, inicio: '2026-12-11 00:00:00', fin: null, todoElDia: true, titulo: 'Feriado puente', asistentes: [ANDRES] },
];

/** Sesión de usuario de cliente (perfil 2): el SP solo le da eventos visibles de su empresa e ignora la persona. */
const SESION_CLIENTE: Sesion = { codUsuario: 15246, codDesarrollador: null, codVendedor: null, transporte: 'stdio' };

const visible = (e: EventoSimulado) => e.ticket !== undefined && !e.interno;
const finEfectivo = (e: EventoSimulado) => (e.todoElDia ? `${e.inicio.slice(0, 10)} 23:59:59` : (e.fin ?? e.inicio));
const seSuperpone = (e: EventoSimulado, desde: string, hasta: string) => e.inicio < hasta && (finEfectivo(e) > desde || e.inicio >= desde);

/** Emula PROC_MCP_LIST_AGENDA (15, con el 25 aplicado: el perfil 2 ignora P_COD_USUARIO). */
function agendaSimulada(eventos: EventoSimulado[], perfil: 0 | 2) {
  return (p: ValorParametro[]): Fila[] => {
    const [modo, desde, hasta, usuario, cliente, ticket, tarea, personas, , limite, desplazamiento] = p as [string, string, string, number | null, number | null, number | null, number | null, string | null, null, number, number];
    if (modo === 'OCUPADOS') {
      if (perfil === 2) return [{ RESULTADO: 0, MENSAJE_ERROR: 'Un usuario de cliente no puede consultar la disponibilidad de otras personas', COD_ERROR: 'SIN_ACCESO' }];
      const cods = String(personas).split(',').map(Number);
      return eventos
        .filter((e) => seSuperpone(e, desde, hasta))
        .flatMap((e) => e.asistentes.filter(([c]) => cods.includes(c)).map(([c]) => ({ e, c })))
        .map(({ e, c }) => ({ COD_USUARIO_OCUPADO: c, COD_EVENTO: e.id, FECHA_EVENTO: r(e.inicio), FECHA_HASTA: e.fin ? r(e.fin) : null, TODO_DIA: e.todoElDia ? 1 : 0 }));
    }
    const filtrados = eventos.filter(
      (e) =>
        seSuperpone(e, desde, hasta) &&
        (perfil !== 2 || visible(e)) &&
        (usuario === null || perfil === 2 || e.asistentes.some(([c]) => c === usuario)) &&
        (cliente === null || e.cliente?.[0] === cliente) &&
        (ticket === null || e.ticket === ticket) &&
        (tarea === null || e.tarea === tarea),
    );
    const ordenados = [...filtrados].sort((a, b) => a.inicio.localeCompare(b.inicio) || a.id - b.id);
    return ordenados.slice(desplazamiento, desplazamiento + limite).map((e) => ({
      TOTAL: filtrados.length,
      COD_EVENTO: e.id,
      FECHA_EVENTO: r(e.inicio),
      FECHA_HASTA: e.fin ? r(e.fin) : null,
      TODO_DIA: e.todoElDia ? 1 : 0,
      REALIZADO: 0,
      TITULO: e.titulo,
      COD_RECLAMO: e.ticket ?? null,
      COD_ASIGNACION_JK3: e.tarea ?? null,
      COD_CLIENTE: e.cliente?.[0] ?? null,
      CLIENTE: e.cliente?.[1] ?? null,
      VISIBLE_CLIENTE: visible(e) ? 1 : 0,
      ASISTENTES: e.asistentes.map(([c, n]) => `${c}|${n}`).join(';'),
    }));
  };
}

NOMBRES.persona = [ANDRES, GUSTAVO, [20050, 'Gustavo Ríos'], [20060, 'Marta Díaz']];
NOMBRES.cliente = [CLIENTE];

async function agenda(args: Record<string, unknown>, o: { perfil?: 0 | 2; eventos?: EventoSimulado[] } = {}) {
  const perfil = o.perfil ?? 0;
  const { acceso, llamadas: todas, contextos } = accesoSimulado({
    PROC_MCP_LIST_AGENDA: agendaSimulada(o.eventos ?? EVENTOS, perfil),
    PROC_MCP_RESOLVER_NOMBRE: resolverSimulado,
  });
  const { cliente } = await conectarCliente([await toolDe('tickets', 'listar_agenda', { acceso, zonaHoraria: ZONA })], perfil === 2 ? SESION_CLIENTE : undefined);
  await cliente.listTools(); // el cliente valida structuredContent contra el outputSchema publicado
  const resultado = await cliente.callTool({ name: 'listar_agenda', arguments: args });
  const texto = (resultado.content as { text: string }[])[0]?.text ?? '';
  const llamadas = todas.filter((l) => l.nombre === 'PROC_MCP_LIST_AGENDA');
  return { resultado, datos: resultado.structuredContent as unknown as Agenda, llamadas, todas, contextos, texto };
}

const error = (r: unknown) => (r as { structuredContent?: { error?: { codigo: string; mensaje: string } } }).structuredContent?.error;

describe('listar_agenda', () => {
  it('mi agenda del día: mis eventos con horario y el ticket o la tarea de cada uno', async () => {
    const { datos, llamadas, contextos } = await agenda({ desde: '2026-12-10', persona: 'yo' });
    expect(datos.eventos.map((e) => [e.id, e.inicio, e.fin, e.ticketId, e.tareaId])).toEqual([
      [4401, '2026-12-10T09:00:00-03:00', '2026-12-10T11:00:00-03:00', null, 6459],
      [4402, '2026-12-10T14:00:00-03:00', '2026-12-10T15:00:00-03:00', 74836, null],
    ]);
    expect(llamadas[0]?.parametros).toEqual(['EVENTOS', '2026-12-10 00:00:00', '2026-12-11 00:00:00', 15169, null, null, null, null, null, 20, 0]);
    expect(contextos[0]?.valores).toMatchObject({ COD_USUARIO: '15169' });
  });

  it('sin persona, ticket, tarea ni cliente: "yo" por defecto', async () => {
    const { llamadas } = await agenda({ desde: '2026-12-10' });
    expect(llamadas[0]?.parametros[3]).toBe(15169);
  });

  it('elemento del evento completo', async () => {
    const { datos } = await agenda({ desde: '2026-12-10' });
    expect(datos.eventos[0]).toEqual({
      id: 4401,
      inicio: '2026-12-10T09:00:00-03:00',
      fin: '2026-12-10T11:00:00-03:00',
      todoElDia: false,
      titulo: 'Revisar error de asiento',
      asistentes: [
        { id: 15169, nombre: 'Andres Pelaez' },
        { id: 20044, nombre: 'Gustavo Oviedo' },
      ],
      ticketId: null,
      tareaId: 6459,
      cliente: { id: 502312, nombre: 'Suscripciones del Cielo SA' },
      visibleCliente: false,
    });
    expect(datos).toMatchObject({ total: 2, limite: 20, desplazamiento: 0, hayMas: false });
  });

  it('rango de varios días y evento de todo el día', async () => {
    const { datos, llamadas } = await agenda({ desde: '2026-12-10', hasta: '2026-12-11' });
    expect(llamadas[0]?.parametros.slice(1, 3)).toEqual(['2026-12-10 00:00:00', '2026-12-12 00:00:00']);
    expect(datos.eventos.find((e) => e.id === 4404)).toMatchObject({ todoElDia: true, fin: null });
  });

  it('agenda de un ticket: sin "yo" por defecto', async () => {
    const { datos, llamadas } = await agenda({ desde: '2026-12-01', hasta: '2026-12-31', ticketId: 74836 });
    expect(llamadas[0]?.parametros.slice(3, 7)).toEqual([null, null, 74836, null]);
    expect(datos.eventos.map((e) => e.id)).toEqual([4402]);
  });

  it('persona y cliente por nombre', async () => {
    const { datos, llamadas } = await agenda({ desde: '2026-12-10', persona: 'Gustavo Oviedo', cliente: 'suscripciones' });
    expect(llamadas[0]?.parametros.slice(3, 5)).toEqual([20044, 502312]);
    expect(datos.eventos.map((e) => e.id)).toEqual([4401]);
    expect(error((await agenda({ desde: '2026-12-10', persona: 'gustavo' })).resultado)?.codigo).toBe('AMBIGUO');
  });

  it('cliente ve sus agendas: solo eventos visibles de su empresa, aunque se pase "yo"', async () => {
    const { datos, resultado } = await agenda({ desde: '2026-12-10' }, { perfil: 2 });
    expect(resultado.isError).toBeFalsy();
    expect(datos.eventos.map((e) => e.id)).toEqual([4402]);
    expect(datos.eventos.every((e) => e.visibleCliente)).toBe(true);
  });

  it('disponibilidad: quién está libre y qué eventos ocupan a los demás', async () => {
    const { datos, llamadas, texto } = await agenda({
      desde: '2026-12-10',
      disponibilidad: { desde: '2026-12-10T10:00:00-03:00', hasta: '2026-12-10T12:00:00-03:00', personas: ['yo', 'Gustavo Oviedo', 20060] },
    });
    expect(llamadas[1]?.parametros).toEqual(['OCUPADOS', '2026-12-10 10:00:00', '2026-12-10 12:00:00', null, null, null, null, '15169,20044,20060', null, null, null]);
    expect(datos.disponibilidad).toEqual([
      {
        persona: { id: 15169, nombre: 'Andres Pelaez' },
        libre: false,
        ocupadoPor: [{ eventoId: 4401, inicio: '2026-12-10T09:00:00-03:00', fin: '2026-12-10T11:00:00-03:00' }],
      },
      {
        persona: { id: 20044, nombre: 'Gustavo Oviedo' },
        libre: false,
        ocupadoPor: [
          { eventoId: 4401, inicio: '2026-12-10T09:00:00-03:00', fin: '2026-12-10T11:00:00-03:00' },
          { eventoId: 4403, inicio: '2026-12-10T10:00:00-03:00', fin: '2026-12-10T12:00:00-03:00' },
        ],
      },
      { persona: { id: 20060, nombre: 'Marta Díaz' }, libre: true, ocupadoPor: [] },
    ]);
    expect(texto).toContain('Disponibilidad: libres Marta Díaz; ocupados Andres Pelaez (1 evento), Gustavo Oviedo (2 eventos).');
  });

  it('disponibilidad con la hora en otra zona se convierte a la hora de la base', async () => {
    const { llamadas } = await agenda({
      desde: '2026-12-10',
      disponibilidad: { desde: '2026-12-10T13:00:00Z', hasta: '2026-12-10T15:00:00Z', personas: [20044] },
    });
    expect(llamadas[1]?.parametros.slice(1, 3)).toEqual(['2026-12-10 10:00:00', '2026-12-10 12:00:00']);
  });

  it('disponibilidad invertida o con fecha inválida → PARAMETRO_INVALIDO sin ir a la base', async () => {
    for (const disponibilidad of [
      { desde: '2026-12-10T12:00:00-03:00', hasta: '2026-12-10T10:00:00-03:00', personas: ['yo'] },
      { desde: 'mañana', hasta: '2026-12-10T10:00:00-03:00', personas: ['yo'] },
      { desde: '2026-12-10T10:00:00-03:00', hasta: '2026-12-10T12:00:00-03:00', personas: [] },
    ]) {
      const { resultado, todas } = await agenda({ desde: '2026-12-10', disponibilidad });
      expect(error(resultado)?.codigo).toBe('PARAMETRO_INVALIDO');
      expect(todas).toHaveLength(0);
    }
  });

  it('un usuario de cliente no consulta disponibilidad → SIN_ACCESO', async () => {
    const { resultado } = await agenda(
      { desde: '2026-12-10', disponibilidad: { desde: '2026-12-10T10:00:00-03:00', hasta: '2026-12-10T12:00:00-03:00', personas: [15169] } },
      { perfil: 2 },
    );
    expect(error(resultado)?.codigo).toBe('SIN_ACCESO');
  });

  it('rango de días invertido → PARAMETRO_INVALIDO', async () => {
    expect(error((await agenda({ desde: '2026-12-11', hasta: '2026-12-10' })).resultado)?.codigo).toBe('PARAMETRO_INVALIDO');
  });

  it('desplazamiento mayor al total: informa el total', async () => {
    const { datos, llamadas } = await agenda({ desde: '2026-12-10', desplazamiento: 10 });
    expect(datos).toMatchObject({ total: 2, hayMas: false, eventos: [] });
    expect(llamadas).toHaveLength(2);
  });

  it('resumen en texto', async () => {
    const { texto } = await agenda({ desde: '2026-12-10' });
    expect(texto).toBe('2 eventos el 2026-12-10 (mostrando 1–2): 2026-12-10 09:00 tarea #6459 "Revisar error de asiento"; 2026-12-10 14:00 ticket #74836 "Visita".');
  });
});
