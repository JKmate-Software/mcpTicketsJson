import { z } from 'zod';
import type { Sesion } from '../../auth/sesion.js';
import type { EjecutarSp } from '../../db/firebird.js';
import { listarHoras, type FilaHora, type FiltrosHoras } from './comunes/sp-tickets.js';
import { ErrorTool } from '../../errores.js';
import { aFechaHoraIso, aFechaHoraIsoONull } from '../../mapeo/fecha.js';
import { aRefNombre, type Persona, type RefNombre } from '../../mapeo/valores.js';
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
import { aHoras, plural, rango } from './comunes/mapeo-tickets.js';

/** Umbral de horas dudosas si la configuración no lo trae (MCP_HORAS_DUDOSAS_MAX_HORAS). */
export const UMBRAL_HORAS_POR_DEFECTO = 10;

const entrada = z
  .object({
    desde: fechaZod.optional(),
    hasta: fechaZod.optional(),
    desarrollador: personaNombreOYoZod.optional(),
    cliente: z.union([z.number().int().positive(), z.string().trim().min(2, 'El nombre del cliente debe tener al menos 2 caracteres')]).optional(),
    tareaId: z.number().int().positive().optional(),
    soloDudosas: z.boolean().default(false),
    soloAbiertos: z.boolean().default(false),
    limite: limiteZod,
    desplazamiento: desplazamientoZod,
  })
  .strict()
  .refine((a) => !a.desde || !a.hasta || a.desde <= a.hasta, { message: 'desde es posterior a hasta', path: ['desde'] });

type Entrada = z.infer<typeof entrada>;

type MotivoDuda = 'SIN_DETENER' | 'DURACION_EXCESIVA';

interface RegistroHoras {
  id: number;
  desarrollador: Persona;
  tarea: RefNombre | null;
  ticketId: number | null;
  cliente: RefNombre | null;
  inicio: string;
  fin: string | null;
  duracionMin: number | null;
  esDudoso: boolean;
  motivoDuda: MotivoDuda | null;
}

export interface ListadoHoras {
  total: number;
  limite: number;
  desplazamiento: number;
  hayMas: boolean;
  registros: RegistroHoras[];
  /** Sobre todos los registros del filtro, no solo la página. */
  horasConfiables: number;
  horasDudosas: number;
  registrosDudosos: number;
}

/**
 * Código de desarrollador del filtro: un entero va tal cual (fuera del alcance, el SP no devuelve
 * registros), "yo" sale de la sesión y un nombre se resuelve (AMBIGUO / NO_ENCONTRADO).
 */
async function codDesarrollador(sp: EjecutarSp, sesion: Sesion, valor: number | string): Promise<number> {
  if (typeof valor === 'number') return valor;
  if (valor.trim().toLowerCase() !== 'yo') return (await resolver(sp, sesion, 'desarrollador', valor)).id;
  if (sesion.codDesarrollador === null) {
    throw new ErrorTool(
      'PARAMETRO_INVALIDO',
      '"desarrollador: yo" no aplica: el usuario de la sesión no tiene un desarrollador asociado. Indicá un desarrollador por nombre o código, un cliente o un tareaId.',
    );
  }
  return sesion.codDesarrollador;
}

export function mapearRegistroHoras(f: FilaHora, zona: string): RegistroHoras {
  return {
    id: f.COD_HORARIOS_DESARROLLADORES,
    desarrollador: aRefNombre(f.COD_DESARROLLADOR, f.DESARROLLADOR) ?? { id: f.COD_DESARROLLADOR, nombre: String(f.COD_DESARROLLADOR) },
    tarea: f.COD_ASIGNACION_JK3 === null ? null : (aRefNombre(f.COD_ASIGNACION_JK3, f.TAREA) ?? { id: f.COD_ASIGNACION_JK3, nombre: `Tarea ${f.COD_ASIGNACION_JK3}` }),
    ticketId: f.COD_RECLAMO,
    cliente: f.COD_CLIENTE === null ? null : (aRefNombre(f.COD_CLIENTE, f.CLIENTE) ?? { id: f.COD_CLIENTE, nombre: String(f.COD_CLIENTE) }),
    inicio: aFechaHoraIso(f.HORARIO_INICIO, zona),
    fin: aFechaHoraIsoONull(f.HORARIO_FIN, zona),
    duracionMin: f.DURACION_MIN,
    esDudoso: f.ES_DUDOSA === 1,
    motivoDuda: f.ES_DUDOSA === 1 ? (f.MOTIVO_DUDA ?? null) : null,
  };
}

function textoDuracion(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`;
}

function textoRegistro(r: RegistroHoras): string {
  const tarea = r.tarea ? ` tarea #${r.tarea.id}` : ' sin tarea';
  const duracion = r.duracionMin === null ? 'abierto' : textoDuracion(r.duracionMin);
  const duda = r.esDudoso ? ` [${r.motivoDuda}]` : '';
  return `#${r.id} ${r.inicio.slice(0, 10)} ${r.inicio.slice(11, 16)} ${r.desarrollador.nombre}${tarea} ${duracion}${duda}`;
}

export function resumirHoras(l: ListadoHoras): string {
  const cabecera = `${plural(l.total, 'registro')} de horas (${rango(l.desplazamiento, l.registros.length)})`;
  const totales = `${l.horasConfiables} h confiables, ${l.horasDudosas} h dudosas (${plural(l.registrosDudosos, 'registro dudoso', 'registros dudosos')})`;
  const items = l.registros.length ? `: ${l.registros.map(textoRegistro).join('; ')}` : '';
  return `${cabecera}. ${totales}${items}.`;
}

export function crearListarHoras({ acceso, zonaHoraria, horasDudosasMaxHoras }: DependenciasFunciones): DefinicionSinTextos<Entrada, ListadoHoras> {
  const umbralMin = Math.round((horasDudosasMaxHoras ?? UMBRAL_HORAS_POR_DEFECTO) * 60);
  return {
    inputSchema: conDefs({
      type: 'object',
      properties: {
        desde: ref('fecha'),
        hasta: ref('fecha'),
        desarrollador: PERSONA_NOMBRE_O_YO_JSON,
        cliente: { anyOf: [{ type: 'integer', minimum: 1 }, { type: 'string', minLength: 2 }] },
        tareaId: { type: 'integer', minimum: 1 },
        soloDudosas: { type: 'boolean', default: false },
        soloAbiertos: { type: 'boolean', default: false },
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
        registros: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'integer' },
              desarrollador: ref('persona'),
              tarea: refNullable('refNombre'),
              ticketId: { type: ['integer', 'null'] },
              cliente: refNullable('refNombre'),
              inicio: ref('fechaHora'),
              fin: { ...refNullable('fechaHora'), description: 'null si el reloj sigue abierto' },
              duracionMin: { type: ['integer', 'null'], description: 'null si el reloj sigue abierto' },
              esDudoso: { type: 'boolean' },
              motivoDuda: {
                enum: ['SIN_DETENER', 'DURACION_EXCESIVA', null],
                description: 'SIN_DETENER: abierto desde antes de hoy. DURACION_EXCESIVA: cerrado y más largo que el umbral configurado.',
              },
            },
            required: ['id', 'desarrollador', 'tarea', 'ticketId', 'cliente', 'inicio', 'fin', 'duracionMin', 'esDudoso', 'motivoDuda'],
          },
        },
        horasConfiables: { type: 'number', description: 'Horas de los registros confiables de todo el filtro (no solo la página)' },
        horasDudosas: { type: 'number', description: 'Horas de los registros dudosos cerrados de todo el filtro; un reloj sin detener suma 0' },
        registrosDudosos: { type: 'integer', description: 'Cantidad de registros dudosos de todo el filtro, abiertos incluidos' },
      },
      required: ['total', 'limite', 'desplazamiento', 'hayMas', 'registros', 'horasConfiables', 'horasDudosas', 'registrosDudosos'],
    }),
    annotations: ANOTACIONES_LECTURA,
    entrada,

    async ejecutar(args, ctx) {
      // Sin cliente ni tarea, por defecto son las horas propias.
      const desarrollador = args.desarrollador ?? (args.cliente === undefined && args.tareaId === undefined ? 'yo' : undefined);

      const filas = await ejecutarLectura(acceso, ctx, async (sp) => {
        const codDes = desarrollador === undefined ? undefined : await codDesarrollador(sp, ctx.sesion, desarrollador);
        const codCliente =
          args.cliente === undefined ? undefined : typeof args.cliente === 'number' ? args.cliente : (await resolver(sp, ctx.sesion, 'cliente', args.cliente)).id;
        const filtros: FiltrosHoras = {
          ...(args.desde ? { desde: args.desde } : {}),
          ...(args.hasta ? { hasta: args.hasta } : {}),
          ...(codDes !== undefined ? { codDesarrollador: codDes } : {}),
          ...(codCliente !== undefined ? { codCliente } : {}),
          ...(args.tareaId !== undefined ? { codAsignacion: args.tareaId } : {}),
          soloDudosas: args.soloDudosas,
          soloAbiertos: args.soloAbiertos,
          umbralMin,
          limite: args.limite,
          desplazamiento: args.desplazamiento,
        };
        const filas = await listarHoras(sp, filtros);
        if (filas.length || args.desplazamiento === 0) return filas;
        // Desplazamiento más allá del final: no hay filas que traigan los totales; se piden aparte.
        return { totales: (await listarHoras(sp, { ...filtros, limite: 1, desplazamiento: 0 }))[0] };
      });

      const pagina = Array.isArray(filas) ? filas : [];
      const totales = Array.isArray(filas) ? filas[0] : filas.totales;
      const registros = pagina.map((f) => mapearRegistroHoras(f, zonaHoraria));
      const total = totales?.TOTAL ?? 0;
      const datos: ListadoHoras = {
        total,
        limite: args.limite,
        desplazamiento: args.desplazamiento,
        hayMas: args.desplazamiento + registros.length < total,
        registros,
        horasConfiables: aHoras(totales?.MIN_CONFIABLES ?? 0),
        horasDudosas: aHoras(totales?.MIN_DUDOSOS ?? 0),
        registrosDudosos: totales?.CANT_DUDOSOS ?? 0,
      };
      return { datos, resumen: resumirHoras(datos) };
    },
  };
}

export const handler: HandlerCompleja = { crear: ({ deps }) => crearListarHoras(deps) };
