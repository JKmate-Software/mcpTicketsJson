import { z } from 'zod';
import type { DefinicionSinTextos } from '../../nucleo/definicion.js';
import type { DependenciasFunciones, HandlerCompleja } from '../../funciones/tipos.js';
import { ErrorTool } from '../../errores.js';
import { aFecha, aFechaHoraIso, aFechaHoraIsoONull, aTextoBase, aTimestampBase, esFechaIsoParametro } from '../../mapeo/fecha.js';
import { aBooleano, aTextoONull, type Persona } from '../../mapeo/valores.js';
import { ANOTACIONES_CAMBIO, conDefs, PERSONA_NOMBRE_O_YO_JSON, personaNombreOYoZod, ref, refNullable } from './comunes/esquemas-tickets.js';
import { campoPrevisualizar, ejecutarEscritura, ESQUEMA_PREVISUALIZAR, validarCaracteres } from './comunes/escritura.js';
import { ejecutarLectura } from './comunes/lectura.js';
import { resolver } from './comunes/resolver.js';
import { grabarEvento, listarOcupados, parsearAsistentes, type FilaEventoGrabado, type FilaOcupado } from './comunes/sp-tickets.js';

/*
 * guardar_evento (design D10): alta, cambio o baja de un evento de agenda vinculado a un ticket o a
 * una tarea. Los asistentes se resuelven antes de abrir la escritura (design D4); los superpuestos
 * salen de PROC_MCP_LIST_AGENDA (modo OCUPADOS) en la misma transacción, con el evento ya grabado
 * y excluido, así que una previsualización los informa igual.
 */

/** Máximo de asistentes de un evento. */
const MAX_ASISTENTES = 20;
const MAX_TITULO = 200;

const fechaHoraZod = z.string().trim().refine(esFechaIsoParametro, 'Fecha y hora ISO 8601 inválida (ej. 2026-12-10T10:00:00-03:00)');

const entrada = z
  .object({
    eventoId: z.number().int().min(1).optional(),
    ticketId: z.number().int().min(1).optional(),
    tareaId: z.number().int().min(1).optional(),
    inicio: fechaHoraZod.optional(),
    fin: fechaHoraZod.optional(),
    todoElDia: z.boolean().optional(),
    titulo: z.string().trim().min(1, 'El título no puede quedar vacío').max(MAX_TITULO).optional(),
    asistentes: z.array(personaNombreOYoZod).min(1).max(MAX_ASISTENTES).optional(),
    interno: z.boolean().optional(),
    baja: z.boolean().optional(),
    previsualizar: campoPrevisualizar,
  })
  .strict();

type Entrada = z.infer<typeof entrada>;

interface EventoGrabado {
  /** null en la previsualización de un alta: el número del ensayo se descarta. */
  id: number | null;
  inicio: string;
  fin: string | null;
  todoElDia: boolean;
  titulo: string | null;
  asistentes: Persona[];
  ticketId: number | null;
  tareaId: number | null;
  visibleCliente: boolean;
}

interface Superpuesto {
  persona: Persona;
  eventoId: number;
  inicio: string;
  fin: string | null;
}

export interface ResultadoGuardarEvento {
  previsualizacion: boolean;
  /** null en una baja. */
  evento: EventoGrabado | null;
  /** Estado público del ticket después de grabar; null para una tarea o una baja. */
  estadoTicket: string | null;
  superpuestos: Superpuesto[];
}

const UN_MINUTO = 60_000;
const UN_DIA = 24 * 60 * UN_MINUTO;

/**
 * Rango del evento grabado para buscar superpuestos, con la misma semántica que el SP 15: un evento
 * de todo el día ocupa desde las 0 de su primer día hasta el final del último. Un evento de duración
 * cero se busca en su primer minuto (el SP exige desde < hasta).
 */
export function rangoOcupacion(f: Pick<FilaEventoGrabado, 'FECHA_EVENTO' | 'FECHA_HASTA' | 'TODO_DIA'>): { desde: string; hasta: string } {
  const inicio = f.FECHA_EVENTO!;
  const fin = f.FECHA_HASTA ?? inicio;
  if (aBooleano(f.TODO_DIA)) {
    const ultimoDia = new Date(`${aFecha(fin)}T00:00:00Z`).getTime() + UN_DIA;
    return { desde: `${aFecha(inicio)} 00:00:00`, hasta: aTextoBase(new Date(ultimoDia)) };
  }
  const hasta = fin.getTime() > inicio.getTime() ? fin : new Date(inicio.getTime() + UN_MINUTO);
  return { desde: aTextoBase(inicio), hasta: aTextoBase(hasta) };
}

export function armarSuperpuestos(asistentes: Persona[], ocupados: FilaOcupado[], zona: string): Superpuesto[] {
  const nombre = new Map(asistentes.map((a) => [a.id, a.nombre]));
  return ocupados.map((o) => ({
    persona: { id: o.COD_USUARIO_OCUPADO, nombre: nombre.get(o.COD_USUARIO_OCUPADO) ?? String(o.COD_USUARIO_OCUPADO) },
    eventoId: o.COD_EVENTO,
    inicio: aFechaHoraIso(o.FECHA_EVENTO, zona),
    fin: aFechaHoraIsoONull(o.FECHA_HASTA, zona),
  }));
}

function textoEvento(e: EventoGrabado): string {
  const vinculo = e.ticketId !== null ? `ticket #${e.ticketId}` : `tarea #${e.tareaId}`;
  const cuando = e.todoElDia ? `${e.inicio.slice(0, 10)} todo el día` : `${e.inicio.slice(0, 16).replace('T', ' ')} a ${e.fin?.slice(11, 16) ?? '?'}`;
  const quienes = e.asistentes.map((a) => a.nombre).join(', ') || 'sin asistentes';
  return `${vinculo}, ${cuando}, con ${quienes}${e.visibleCliente ? ', visible para el cliente' : ', interno'}`;
}

export function resumirEvento(r: ResultadoGuardarEvento, args: Pick<Entrada, 'eventoId' | 'baja'>): string {
  const pre = r.previsualizacion ? 'Previsualización: ' : '';
  const fin = r.previsualizacion ? ' No se grabó nada.' : '';
  if (!r.evento) return `${pre}${r.previsualizacion ? 'se daría' : 'Se dio'} de baja el evento #${args.eventoId}.${fin}`;
  const accion = args.eventoId !== undefined ? (r.previsualizacion ? `el evento #${args.eventoId} quedaría` : `Evento #${r.evento.id} modificado:`) : r.previsualizacion ? 'se agendaría' : `Evento #${r.evento.id} agendado:`;
  const estado = r.estadoTicket ? ` El ticket ${r.previsualizacion ? 'quedaría' : 'quedó'} en ${r.estadoTicket}.` : '';
  const choques = r.superpuestos.length
    ? ` Superposiciones: ${r.superpuestos.map((s) => `${s.persona.nombre} (evento #${s.eventoId}, ${s.inicio.slice(11, 16)})`).join('; ')}.`
    : ' Ningún asistente tenía otra cosa en ese horario.';
  return `${pre}${accion} ${textoEvento(r.evento)}.${estado}${choques}${fin}`;
}

const PERSONA = ref('persona');

export function crearGuardarEvento({ acceso, zonaHoraria }: DependenciasFunciones): DefinicionSinTextos<Entrada, ResultadoGuardarEvento> {
  return {
    inputSchema: {
      type: 'object',
      properties: {
        eventoId: { type: 'integer', minimum: 1 },
        ticketId: { type: 'integer', minimum: 1 },
        tareaId: { type: 'integer', minimum: 1 },
        inicio: { type: 'string', format: 'date-time' },
        fin: { type: 'string', format: 'date-time' },
        todoElDia: { type: 'boolean' },
        titulo: { type: 'string', minLength: 1, maxLength: MAX_TITULO },
        asistentes: { type: 'array', items: PERSONA_NOMBRE_O_YO_JSON, minItems: 1, maxItems: MAX_ASISTENTES },
        interno: { type: 'boolean' },
        baja: { type: 'boolean' },
        previsualizar: ESQUEMA_PREVISUALIZAR,
      },
      additionalProperties: false,
    },
    outputSchema: conDefs({
      type: 'object',
      properties: {
        previsualizacion: { type: 'boolean' },
        evento: {
          anyOf: [
            {
              type: 'object',
              properties: {
                id: { type: ['integer', 'null'], description: 'Número del evento; null en la previsualización de un alta' },
                inicio: ref('fechaHora'),
                fin: refNullable('fechaHora'),
                todoElDia: { type: 'boolean' },
                titulo: { type: ['string', 'null'] },
                asistentes: { type: 'array', items: PERSONA },
                ticketId: { type: ['integer', 'null'] },
                tareaId: { type: ['integer', 'null'] },
                visibleCliente: { type: 'boolean' },
              },
              required: ['id', 'inicio', 'fin', 'todoElDia', 'titulo', 'asistentes', 'ticketId', 'tareaId', 'visibleCliente'],
            },
            { type: 'null' },
          ],
        },
        estadoTicket: refNullable('estadoTicket'),
        superpuestos: {
          type: 'array',
          items: {
            type: 'object',
            properties: { persona: PERSONA, eventoId: { type: 'integer' }, inicio: ref('fechaHora'), fin: refNullable('fechaHora') },
            required: ['persona', 'eventoId', 'inicio', 'fin'],
          },
        },
      },
      required: ['previsualizacion', 'evento', 'estadoTicket', 'superpuestos'],
    }),
    annotations: ANOTACIONES_CAMBIO,
    entrada,

    async ejecutar(args, ctx) {
      // Lo que no necesita la base se valida antes de resolver nombres y de abrir la escritura.
      if (args.ticketId !== undefined && args.tareaId !== undefined) {
        throw new ErrorTool('PARAMETRO_INVALIDO', 'Un evento se vincula a un ticket o a una tarea, no a los dos: indicá solo ticketId o solo tareaId.');
      }
      if (args.baja && args.eventoId === undefined) throw new ErrorTool('PARAMETRO_INVALIDO', 'Para dar de baja un evento indicá su eventoId.');
      if (args.eventoId === undefined && args.ticketId === undefined && args.tareaId === undefined) {
        throw new ErrorTool('PARAMETRO_INVALIDO', 'Para agendar indicá ticketId o tareaId; para cambiar o dar de baja un evento, su eventoId.');
      }
      const inicio = args.inicio === undefined ? undefined : aTimestampBase(args.inicio, zonaHoraria);
      const fin = args.fin === undefined ? undefined : aTimestampBase(args.fin, zonaHoraria);
      if (inicio !== undefined && fin !== undefined && fin < inicio) {
        throw new ErrorTool('PARAMETRO_INVALIDO', `El fin (${args.fin}) es anterior al inicio (${args.inicio}).`);
      }
      validarCaracteres({ titulo: args.titulo });

      // Asistentes por id, nombre o "yo", sin repetir y en orden: el primero es el dueño del evento.
      const asistentes =
        args.asistentes === undefined || args.baja
          ? undefined
          : await ejecutarLectura(acceso, ctx, async (sp) => {
              const personas: Persona[] = [];
              for (const valor of args.asistentes!) {
                const p = await resolver(sp, ctx.sesion, 'persona', valor);
                if (!personas.some((x) => x.id === p.id)) personas.push(p);
              }
              return personas;
            });

      const { previsualizacion, fila, ocupados } = await ejecutarEscritura(acceso, ctx, args.previsualizar, async (sp) => {
        const grabado = await grabarEvento(sp, {
          codEvento: args.eventoId,
          codReclamo: args.ticketId,
          codAsignacion: args.tareaId,
          inicio,
          fin,
          todoElDia: args.todoElDia,
          titulo: args.titulo,
          codUsuarios: asistentes?.map((a) => a.id),
          interno: args.interno,
          baja: args.baja,
        });
        if (!grabado) throw new ErrorTool('ERROR_INTERNO', 'PROC_MCP_GRABAR_EVENTO no devolvió el evento.');
        if (aBooleano(grabado.BAJA) || grabado.FECHA_EVENTO === null) return { fila: grabado, ocupados: [] as FilaOcupado[] };
        const codUsuarios = parsearAsistentes(grabado.ASISTENTES).map((a) => a.id);
        const ocupados = codUsuarios.length
          ? await listarOcupados(sp, { ...rangoOcupacion(grabado), codUsuarios, excluirEvento: grabado.COD_EVENTO })
          : [];
        return { fila: grabado, ocupados };
      });

      let datos: ResultadoGuardarEvento;
      if (aBooleano(fila.BAJA)) {
        datos = { previsualizacion, evento: null, estadoTicket: null, superpuestos: [] };
      } else {
        const personas = parsearAsistentes(fila.ASISTENTES);
        datos = {
          previsualizacion,
          evento: {
            id: previsualizacion && args.eventoId === undefined ? null : fila.COD_EVENTO,
            inicio: aFechaHoraIso(fila.FECHA_EVENTO!, zonaHoraria),
            fin: aFechaHoraIsoONull(fila.FECHA_HASTA, zonaHoraria),
            todoElDia: aBooleano(fila.TODO_DIA),
            titulo: aTextoONull(fila.TITULO),
            asistentes: personas,
            ticketId: fila.COD_RECLAMO,
            tareaId: fila.COD_ASIGNACION_JK3,
            visibleCliente: aBooleano(fila.VISIBLE_CLIENTE),
          },
          estadoTicket: aTextoONull(fila.ESTADO_TICKET),
          superpuestos: armarSuperpuestos(personas, ocupados, zonaHoraria),
        };
      }
      return { datos, resumen: resumirEvento(datos, args) };
    },
  };
}

export const handler: HandlerCompleja = { crear: ({ deps }) => crearGuardarEvento(deps) };
