import { z } from 'zod';
import type { Sesion } from '../../auth/sesion.js';
import type { EjecutarSp } from '../../db/firebird.js';
import { buscarTareas, type FiltrosTareas } from './comunes/sp-tickets.js';
import { ErrorTool } from '../../errores.js';
import type { DefinicionSinTextos } from '../../nucleo/definicion.js';
import {
  ANOTACIONES_LECTURA,
  conDefs,
  DESPLAZAMIENTO_JSON,
  desplazamientoZod,
  ESTADOS_TAREA,
  fechaZod,
  LIMITE_LISTADO_JSON,
  limiteZod,
  PERSONA_NOMBRE_O_YO_JSON,
  personaNombreOYoZod,
  ref,
} from './comunes/esquemas-tickets.js';
import { ejecutarLectura } from './comunes/lectura.js';
import { resolver } from './comunes/resolver.js';
import type { DependenciasFunciones, HandlerCompleja } from '../../funciones/tipos.js';
import { mapearTarea, plural, rango, type Tarea } from './comunes/mapeo-tickets.js';

const LARGO_NOMBRE_RESUMEN = 50;

const entrada = z
  .object({
    desarrollador: personaNombreOYoZod.optional(),
    responsable: personaNombreOYoZod.optional(),
    equipo: z.string().trim().min(2, 'El nombre del equipo debe tener al menos 2 caracteres').max(50).optional(),
    ticketId: z.number().int().positive().optional(),
    estados: z
      .array(z.enum(ESTADOS_TAREA))
      .min(1)
      .refine((v) => new Set(v).size === v.length, 'Hay estados repetidos')
      .optional(),
    soloPendientes: z.boolean().default(true),
    enCurso: z.boolean().default(false),
    vencidas: z.boolean().default(false),
    estancadas: z.number().int().min(0).optional(),
    sinEstimar: z.boolean().default(false),
    prioridad: z.number().int().optional(),
    creadaDesde: fechaZod.optional(),
    creadaHasta: fechaZod.optional(),
    incluirDescansos: z.boolean().default(false),
    incluirDescripcion: z.boolean().default(false),
    limite: limiteZod,
    desplazamiento: desplazamientoZod,
  })
  .strict()
  .refine((a) => !a.creadaDesde || !a.creadaHasta || a.creadaDesde <= a.creadaHasta, {
    message: 'creadaDesde es posterior a creadaHasta',
    path: ['creadaDesde'],
  });

type Entrada = z.infer<typeof entrada>;

export interface ListadoTareas {
  total: number;
  limite: number;
  desplazamiento: number;
  hayMas: boolean;
  tareas: Tarea[];
}

/**
 * Código de desarrollador de un filtro: un entero va tal cual (fuera del alcance, el SP no devuelve
 * tareas), "yo" sale de la sesión (error claro si no tiene desarrollador) y un nombre se resuelve
 * contra los desarrolladores (AMBIGUO / NO_ENCONTRADO).
 */
async function codDesarrolladorDe(sp: EjecutarSp, sesion: Sesion, valor: number | string | undefined, campo: string): Promise<number | undefined> {
  if (valor === undefined || typeof valor === 'number') return valor;
  if (valor.trim().toLowerCase() !== 'yo') return (await resolver(sp, sesion, 'desarrollador', valor)).id;
  if (sesion.codDesarrollador === null) {
    throw new ErrorTool(
      'PARAMETRO_INVALIDO',
      `"${campo}: yo" no aplica: el usuario de la sesión no tiene un desarrollador asociado. Indicá un desarrollador por nombre o código, un equipo o un ticketId.`,
    );
  }
  return sesion.codDesarrollador;
}

/** Traduce la entrada a los parámetros del SP 14, resolviendo los nombres en la misma transacción. */
export async function resolverFiltrosTareas(sp: EjecutarSp, a: Entrada, sesion: Sesion): Promise<FiltrosTareas> {
  // Sin persona, equipo ni ticket, por defecto son las tareas propias.
  const sinFiltroDePersona = a.responsable === undefined && a.equipo === undefined && a.ticketId === undefined;
  const desarrollador = a.desarrollador ?? (sinFiltroDePersona ? 'yo' : undefined);
  const codDesarrollador = await codDesarrolladorDe(sp, sesion, desarrollador, 'desarrollador');
  const codResponsable = await codDesarrolladorDe(sp, sesion, a.responsable, 'responsable');
  return {
    ...(codDesarrollador !== undefined ? { codDesarrollador } : {}),
    ...(codResponsable !== undefined ? { codDesarrolladorResponsable: codResponsable } : {}),
    ...(a.equipo !== undefined ? { equipo: a.equipo } : {}),
    ...(a.ticketId !== undefined ? { codReclamo: a.ticketId } : {}),
    ...(a.estados ? { estados: a.estados } : {}),
    soloPendientes: a.soloPendientes,
    enCurso: a.enCurso,
    vencidas: a.vencidas,
    ...(a.estancadas !== undefined ? { estancadas: a.estancadas } : {}),
    sinEstimar: a.sinEstimar,
    ...(a.prioridad !== undefined ? { prioridad: a.prioridad } : {}),
    ...(a.creadaDesde ? { creadaDesde: a.creadaDesde } : {}),
    ...(a.creadaHasta ? { creadaHasta: a.creadaHasta } : {}),
    incluirDescansos: a.incluirDescansos,
    limite: a.limite,
    desplazamiento: a.desplazamiento,
  };
}

const recortar = (s: string) => (s.length > LARGO_NOMBRE_RESUMEN ? `${s.slice(0, LARGO_NOMBRE_RESUMEN - 1).trimEnd()}…` : s);

export function resumirTareas(l: ListadoTareas): string {
  const cabecera = `${plural(l.total, 'tarea')} (${rango(l.desplazamiento, l.tareas.length)})`;
  if (!l.tareas.length) return `${cabecera}.`;
  const items = l.tareas.map((t) => {
    const prioridad = t.prioridad !== null ? ` p${t.prioridad}` : '';
    const quien = t.desarrollador ? ` (${t.desarrollador.nombre})` : '';
    return `#${t.id} ${t.estado}${prioridad} "${recortar(t.nombre)}"${quien}`;
  });
  return `${cabecera}. ${items.join('; ')}.`;
}

export function crearBuscarTareas({ acceso, zonaHoraria }: DependenciasFunciones): DefinicionSinTextos<Entrada, ListadoTareas> {
  return {
    inputSchema: conDefs({
      type: 'object',
      properties: {
        desarrollador: PERSONA_NOMBRE_O_YO_JSON,
        responsable: PERSONA_NOMBRE_O_YO_JSON,
        equipo: { type: 'string', minLength: 2, maxLength: 50 },
        ticketId: { type: 'integer', minimum: 1 },
        estados: {
          type: 'array',
          items: ref('estadoTarea'),
          minItems: 1,
          uniqueItems: true,
        },
        soloPendientes: { type: 'boolean', default: true },
        enCurso: { type: 'boolean', default: false },
        vencidas: { type: 'boolean', default: false },
        estancadas: { type: 'integer', minimum: 0 },
        sinEstimar: { type: 'boolean', default: false },
        prioridad: { type: 'integer' },
        creadaDesde: ref('fecha'),
        creadaHasta: ref('fecha'),
        incluirDescansos: { type: 'boolean', default: false },
        incluirDescripcion: { type: 'boolean', default: false },
        limite: LIMITE_LISTADO_JSON,
        desplazamiento: DESPLAZAMIENTO_JSON,
      },
      additionalProperties: false,
    }),
    outputSchema: conDefs({
      type: 'object',
      properties: {
        total: { type: 'integer' },
        limite: { type: 'integer' },
        desplazamiento: { type: 'integer' },
        hayMas: { type: 'boolean' },
        tareas: { type: 'array', items: ref('tarea') },
      },
      required: ['total', 'limite', 'desplazamiento', 'hayMas', 'tareas'],
    }),
    annotations: ANOTACIONES_LECTURA,
    entrada,

    async ejecutar(args, ctx) {
      const { filas, total } = await ejecutarLectura(acceso, ctx, async (sp) => {
        const filtros = await resolverFiltrosTareas(sp, args, ctx.sesion);
        const filas = await buscarTareas(sp, filtros);
        if (filas.length || filtros.desplazamiento === 0) return { filas, total: filas[0]?.TOTAL ?? 0 };
        // Desplazamiento más allá del final: no hay filas que traigan TOTAL; se recalcula aparte.
        const primera = await buscarTareas(sp, { ...filtros, limite: 1, desplazamiento: 0 });
        return { filas, total: primera[0]?.TOTAL ?? 0 };
      });

      const tareas = filas.map((f) => mapearTarea(f, zonaHoraria, args.incluirDescripcion));
      const datos: ListadoTareas = {
        total,
        limite: args.limite,
        desplazamiento: args.desplazamiento,
        hayMas: args.desplazamiento + tareas.length < total,
        tareas,
      };
      return { datos, resumen: resumirTareas(datos) };
    },
  };
}

export const handler: HandlerCompleja = { crear: ({ deps }) => crearBuscarTareas(deps) };
