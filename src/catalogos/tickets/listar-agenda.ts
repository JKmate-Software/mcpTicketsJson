import { z } from 'zod';
import { usuarioRequerido, type Sesion } from '../../auth/sesion.js';
import type { EjecutarSp } from '../../db/firebird.js';
import { listarEventos, listarOcupados, parsearAsistentes, type FilaEvento, type FilaOcupado, type FiltrosAgenda } from './comunes/sp-tickets.js';
import { ErrorTool } from '../../errores.js';
import { aFechaHoraIso, aFechaHoraIsoONull, aTimestampBase, esFechaIsoParametro } from '../../mapeo/fecha.js';
import { aBooleano, aRefNombre, aTextoONull, type Persona, type RefNombre } from '../../mapeo/valores.js';
import type { DefinicionSinTextos } from '../../nucleo/definicion.js';
import {
  ANOTACIONES_LECTURA,
  conDefs,
  DESPLAZAMIENTO_JSON,
  desplazamientoZod,
  fechaZod,
  LIMITE_LISTADO_JSON,
  limiteZod,
  PERSONA_NOMBRE_O_YO_JSON,
  personaNombreOYoZod,
  ref,
  refNullable,
} from './comunes/esquemas-tickets.js';
import { ejecutarLectura } from './comunes/lectura.js';
import { resolver } from './comunes/resolver.js';
import type { DependenciasFunciones, HandlerCompleja } from '../../funciones/tipos.js';
import { plural, rango } from './comunes/mapeo-tickets.js';

/** Máximo de personas en una consulta de disponibilidad. */
const MAX_PERSONAS_DISPONIBILIDAD = 20;

const fechaHoraZod = z.string().trim().refine(esFechaIsoParametro, 'Fecha y hora ISO 8601 inválida (ej. 2026-12-10T10:00:00-03:00)');

const entrada = z
  .object({
    desde: fechaZod,
    hasta: fechaZod.optional(),
    persona: personaNombreOYoZod.optional(),
    cliente: z.union([z.number().int().positive(), z.string().trim().min(2, 'El nombre del cliente debe tener al menos 2 caracteres')]).optional(),
    ticketId: z.number().int().positive().optional(),
    tareaId: z.number().int().positive().optional(),
    disponibilidad: z
      .object({
        desde: fechaHoraZod,
        hasta: fechaHoraZod,
        personas: z.array(personaNombreOYoZod).min(1).max(MAX_PERSONAS_DISPONIBILIDAD),
      })
      .strict()
      .optional(),
    limite: limiteZod,
    desplazamiento: desplazamientoZod,
  })
  .strict()
  .refine((a) => !a.hasta || a.desde <= a.hasta, { message: 'desde es posterior a hasta', path: ['desde'] });

type Entrada = z.infer<typeof entrada>;

interface Evento {
  id: number;
  inicio: string;
  fin: string | null;
  todoElDia: boolean;
  titulo: string | null;
  asistentes: Persona[];
  ticketId: number | null;
  tareaId: number | null;
  cliente: RefNombre | null;
  visibleCliente: boolean;
}

interface Ocupacion {
  eventoId: number;
  inicio: string;
  fin: string | null;
}

interface Disponibilidad {
  persona: Persona;
  libre: boolean;
  ocupadoPor: Ocupacion[];
}

export interface Agenda {
  total: number;
  limite: number;
  desplazamiento: number;
  hayMas: boolean;
  eventos: Evento[];
  disponibilidad?: Disponibilidad[];
}

/** 'AAAA-MM-DD' + días → 'AAAA-MM-DD' (aritmética de calendario, sin zona). */
function sumarDias(fecha: string, dias: number): string {
  const d = new Date(`${fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/**
 * Código de usuario del filtro `persona`: un entero va tal cual (fuera del alcance, el SP no
 * devuelve eventos), "yo" sale de la sesión y un nombre se resuelve (AMBIGUO / NO_ENCONTRADO).
 */
async function codPersonaFiltro(sp: EjecutarSp, sesion: Sesion, valor: number | string): Promise<number> {
  if (typeof valor === 'number') return valor;
  if (valor.trim().toLowerCase() === 'yo') return usuarioRequerido(sesion);
  return (await resolver(sp, sesion, 'persona', valor)).id;
}

export function mapearEvento(f: FilaEvento, zona: string): Evento {
  return {
    id: f.COD_EVENTO,
    inicio: aFechaHoraIso(f.FECHA_EVENTO, zona),
    fin: aFechaHoraIsoONull(f.FECHA_HASTA, zona),
    todoElDia: aBooleano(f.TODO_DIA),
    titulo: aTextoONull(f.TITULO),
    asistentes: parsearAsistentes(f.ASISTENTES),
    ticketId: f.COD_RECLAMO,
    tareaId: f.COD_ASIGNACION_JK3,
    cliente: f.COD_CLIENTE === null ? null : (aRefNombre(f.COD_CLIENTE, f.CLIENTE) ?? { id: f.COD_CLIENTE, nombre: String(f.COD_CLIENTE) }),
    visibleCliente: aBooleano(f.VISIBLE_CLIENTE),
  };
}

/** Una entrada por persona pedida (sin repetir), con los eventos que se superponen con el rango. */
export function armarDisponibilidad(personas: Persona[], ocupados: FilaOcupado[], zona: string): Disponibilidad[] {
  const vistas = new Set<number>();
  return personas
    .filter((p) => !vistas.has(p.id) && vistas.add(p.id))
    .map((persona) => {
      const ocupadoPor = ocupados
        .filter((o) => o.COD_USUARIO_OCUPADO === persona.id)
        .map((o) => ({ eventoId: o.COD_EVENTO, inicio: aFechaHoraIso(o.FECHA_EVENTO, zona), fin: aFechaHoraIsoONull(o.FECHA_HASTA, zona) }));
      return { persona, libre: ocupadoPor.length === 0, ocupadoPor };
    });
}

function textoEvento(e: Evento): string {
  const vinculo = e.ticketId !== null ? `ticket #${e.ticketId}` : e.tareaId !== null ? `tarea #${e.tareaId}` : 'sin vínculo';
  const hora = e.todoElDia ? 'todo el día' : e.inicio.slice(11, 16);
  return `${e.inicio.slice(0, 10)} ${hora} ${vinculo}${e.titulo ? ` "${e.titulo}"` : ''}`;
}

export function resumirAgenda(a: Agenda, desde: string, hasta: string): string {
  const periodo = desde === hasta ? `el ${desde}` : `del ${desde} al ${hasta}`;
  const partes = [`${plural(a.total, 'evento')} ${periodo} (${rango(a.desplazamiento, a.eventos.length)})${a.eventos.length ? `: ${a.eventos.map(textoEvento).join('; ')}` : ''}.`];
  if (a.disponibilidad) {
    const libres = a.disponibilidad.filter((d) => d.libre).map((d) => d.persona.nombre);
    const ocupados = a.disponibilidad.filter((d) => !d.libre).map((d) => `${d.persona.nombre} (${plural(d.ocupadoPor.length, 'evento')})`);
    partes.push(`Disponibilidad: libres ${libres.length ? libres.join(', ') : 'ninguno'}; ocupados ${ocupados.length ? ocupados.join(', ') : 'ninguno'}.`);
  }
  return partes.join(' ');
}

const PERSONA = ref('persona');

export function crearListarAgenda({ acceso, zonaHoraria }: DependenciasFunciones): DefinicionSinTextos<Entrada, Agenda> {
  return {
    inputSchema: conDefs({
      type: 'object',
      properties: {
        desde: ref('fecha'),
        hasta: ref('fecha'),
        persona: PERSONA_NOMBRE_O_YO_JSON,
        cliente: { anyOf: [{ type: 'integer', minimum: 1 }, { type: 'string', minLength: 2 }] },
        ticketId: { type: 'integer', minimum: 1 },
        tareaId: { type: 'integer', minimum: 1 },
        disponibilidad: {
          type: 'object',
          properties: {
            desde: { type: 'string', format: 'date-time' },
            hasta: { type: 'string', format: 'date-time' },
            personas: { type: 'array', items: PERSONA_NOMBRE_O_YO_JSON, minItems: 1, maxItems: MAX_PERSONAS_DISPONIBILIDAD },
          },
          required: ['desde', 'hasta', 'personas'],
          additionalProperties: false,
        },
        limite: LIMITE_LISTADO_JSON,
        desplazamiento: DESPLAZAMIENTO_JSON,
      },
      required: ['desde'],
      additionalProperties: false,
    }),
    outputSchema: conDefs({
      type: 'object',
      properties: {
        total: { type: 'integer' },
        limite: { type: 'integer' },
        desplazamiento: { type: 'integer' },
        hayMas: { type: 'boolean' },
        eventos: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'integer' },
              inicio: ref('fechaHora'),
              fin: refNullable('fechaHora'),
              todoElDia: { type: 'boolean' },
              titulo: { type: ['string', 'null'] },
              asistentes: { type: 'array', items: PERSONA },
              ticketId: { type: ['integer', 'null'] },
              tareaId: { type: ['integer', 'null'] },
              cliente: refNullable('refNombre'),
              visibleCliente: { type: 'boolean' },
            },
            required: ['id', 'inicio', 'fin', 'todoElDia', 'titulo', 'asistentes', 'ticketId', 'tareaId', 'cliente', 'visibleCliente'],
          },
        },
        disponibilidad: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              persona: PERSONA,
              libre: { type: 'boolean' },
              ocupadoPor: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: { eventoId: { type: 'integer' }, inicio: ref('fechaHora'), fin: refNullable('fechaHora') },
                  required: ['eventoId', 'inicio', 'fin'],
                },
              },
            },
            required: ['persona', 'libre', 'ocupadoPor'],
          },
        },
      },
      required: ['total', 'limite', 'desplazamiento', 'hayMas', 'eventos'],
    }),
    annotations: ANOTACIONES_LECTURA,
    entrada,

    async ejecutar(args, ctx) {
      const desde = args.desde;
      const hasta = args.hasta ?? args.desde;
      const disp = args.disponibilidad && {
        desde: aTimestampBase(args.disponibilidad.desde, zonaHoraria),
        hasta: aTimestampBase(args.disponibilidad.hasta, zonaHoraria),
      };
      if (disp && disp.desde >= disp.hasta) {
        throw new ErrorTool('PARAMETRO_INVALIDO', 'En disponibilidad, desde tiene que ser anterior a hasta.');
      }
      // Sin persona, ticket, tarea ni cliente: la agenda propia. El perfil 2 ve igual todos los
      // eventos visibles de su empresa (el SP 15 ignora la persona para ese perfil).
      const persona = args.persona ?? (args.ticketId === undefined && args.tareaId === undefined && args.cliente === undefined ? 'yo' : undefined);

      const { filas, total, ocupados, personas } = await ejecutarLectura(acceso, ctx, async (sp) => {
        const codUsuario = persona === undefined ? undefined : await codPersonaFiltro(sp, ctx.sesion, persona);
        const codCliente =
          args.cliente === undefined ? undefined : typeof args.cliente === 'number' ? args.cliente : (await resolver(sp, ctx.sesion, 'cliente', args.cliente)).id;
        const personas: Persona[] = [];
        // En disponibilidad cada persona se valida y trae su nombre ("yo" incluido).
        for (const p of args.disponibilidad?.personas ?? []) personas.push(await resolver(sp, ctx.sesion, 'persona', p));

        const filtros: FiltrosAgenda = {
          desde: `${desde} 00:00:00`,
          hasta: `${sumarDias(hasta, 1)} 00:00:00`,
          ...(codUsuario !== undefined ? { codUsuario } : {}),
          ...(codCliente !== undefined ? { codCliente } : {}),
          ...(args.ticketId !== undefined ? { codReclamo: args.ticketId } : {}),
          ...(args.tareaId !== undefined ? { codAsignacion: args.tareaId } : {}),
          limite: args.limite,
          desplazamiento: args.desplazamiento,
        };
        const [filas, ocupados] = await Promise.all([
          listarEventos(sp, filtros),
          disp ? listarOcupados(sp, { ...disp, codUsuarios: personas.map((p) => p.id) }) : Promise.resolve([]),
        ]);
        if (filas.length || args.desplazamiento === 0) return { filas, total: filas[0]?.TOTAL ?? 0, ocupados, personas };
        // Desplazamiento más allá del final: no hay filas que traigan TOTAL; se recalcula aparte.
        const primera = await listarEventos(sp, { ...filtros, limite: 1, desplazamiento: 0 });
        return { filas, total: primera[0]?.TOTAL ?? 0, ocupados, personas };
      });

      const eventos = filas.map((f) => mapearEvento(f, zonaHoraria));
      const datos: Agenda = {
        total,
        limite: args.limite,
        desplazamiento: args.desplazamiento,
        hayMas: args.desplazamiento + eventos.length < total,
        eventos,
        ...(disp ? { disponibilidad: armarDisponibilidad(personas, ocupados, zonaHoraria) } : {}),
      };
      return { datos, resumen: resumirAgenda(datos, desde, hasta) };
    },
  };
}

export const handler: HandlerCompleja = { crear: ({ deps }) => crearListarAgenda(deps) };
