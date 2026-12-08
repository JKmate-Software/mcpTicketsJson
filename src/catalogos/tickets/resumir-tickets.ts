import { z } from 'zod';
import { resumirTickets, separarFilasResumen, type DimensionResumen, type FilaResumen } from './comunes/sp-tickets.js';
import { aPersona, aRefNombre, aTextoONull, type Persona, type RefNombre } from '../../mapeo/valores.js';
import type { DefinicionSinTextos } from '../../nucleo/definicion.js';
import {
  ANOTACIONES_LECTURA,
  COLAS_TICKET,
  conDefs,
  PROXIMAS_ACCION_DE,
  ref,
  refNullable,
  type ColaTicket,
  type ProximaAccionDe,
} from './comunes/esquemas-tickets.js';
import {
  clienteUnico,
  FILTROS_TICKETS_JSON,
  filtrosTicketsZod,
  MENSAJE_CLIENTE,
  MENSAJE_RANGO,
  rangoValido,
  resolverFiltros,
  sufijoAbiertos,
} from './comunes/filtros-tickets.js';
import { ejecutarLectura } from './comunes/lectura.js';
import type { DependenciasFunciones, HandlerCompleja } from '../../funciones/tipos.js';
import { plural } from './comunes/mapeo-tickets.js';
import { UMBRAL_PRESUP_DIAS_DEFECTO } from './buscar-tickets.js';

/** Cantidad de claves con nombre en porCliente / porAsignado; el resto va a una fila con clave null. */
export const TOP_REFERENCIAS = 20;

const DIMENSIONES = ['estado', 'prioridad', 'sistema', 'cliente', 'asignado', 'cola', 'proximaAccionDe'] as const;
type Dimension = (typeof DIMENSIONES)[number];

const CAMPO = {
  estado: 'porEstado',
  prioridad: 'porPrioridad',
  sistema: 'porSistema',
  cliente: 'porCliente',
  asignado: 'porAsignado',
  cola: 'porCola',
  proximaAccionDe: 'porProximaAccionDe',
} as const satisfies Record<Dimension, string>;

const DIMENSION_SP: Record<Dimension, DimensionResumen> = {
  estado: 'ESTADO',
  prioridad: 'PRIORIDAD',
  sistema: 'SISTEMA',
  cliente: 'CLIENTE',
  asignado: 'ASIGNADO',
  cola: 'COLA',
  proximaAccionDe: 'PROXIMA_ACCION_DE',
};

const entrada = z
  .object({
    ...filtrosTicketsZod,
    agruparPor: z
      .array(z.enum(DIMENSIONES))
      .min(1)
      .refine((v) => new Set(v).size === v.length, 'Hay dimensiones repetidas')
      .default(['estado', 'prioridad', 'cliente']),
  })
  .strict()
  .refine(rangoValido, { message: MENSAJE_RANGO, path: ['creadoDesde'] })
  .refine(clienteUnico, { message: MENSAJE_CLIENTE, path: ['cliente'] });

type Entrada = z.infer<typeof entrada>;

interface ConteoTexto {
  clave: string | null;
  cantidad: number;
}
interface ConteoRef {
  clave: RefNombre | null;
  cantidad: number;
}

interface TicketAntiguo {
  id: number;
  titulo: string;
  cliente: RefNombre;
  asignadoA: Persona | null;
  antiguedadDias: number;
}
interface ConteoCola {
  clave: ColaTicket | null;
  cantidad: number;
  antiguedadPromedioDias: number | null;
  /** Hasta 3, del más antiguo al más nuevo; no viene en el elemento con clave null. */
  masAntiguos?: TicketAntiguo[];
}
interface ConteoProximaAccion {
  clave: ProximaAccionDe | null;
  cantidad: number;
  antiguedadPromedioDias: number | null;
}

export interface ResumenTickets {
  total: number;
  porEstado?: ConteoTexto[];
  porPrioridad?: ConteoTexto[];
  porSistema?: ConteoTexto[];
  porCliente?: ConteoRef[];
  porAsignado?: ConteoRef[];
  porCola?: ConteoCola[];
  porProximaAccionDe?: ConteoProximaAccion[];
}

function conteosTexto(filas: FilaResumen[]): ConteoTexto[] {
  return filas.map((f) => ({ clave: f.CLAVE?.trim() || null, cantidad: f.CANTIDAD ?? 0 }));
}

const promedio = (f: FilaResumen | undefined) => (f?.ANTIGUEDAD_PROMEDIO === null || f?.ANTIGUEDAD_PROMEDIO === undefined ? null : Number(f.ANTIGUEDAD_PROMEDIO));

/**
 * Las 7 colas en el orden de COLAS_TICKET (las que no vienen de la base, con cantidad 0) y al final
 * el elemento `clave: null` de los tickets sin cola. Las filas ANTIGUO arman `masAntiguos`.
 */
export function conteosCola(filas: FilaResumen[]): ConteoCola[] {
  const { grupos, antiguos } = separarFilasResumen(filas);
  const grupo = (clave: string | null) => grupos.find((f) => aTextoONull(f.CLAVE) === clave);
  const colas: ConteoCola[] = COLAS_TICKET.map((clave) => {
    const g = grupo(clave);
    return {
      clave,
      cantidad: g?.CANTIDAD ?? 0,
      antiguedadPromedioDias: promedio(g),
      masAntiguos: antiguos
        .filter((a) => aTextoONull(a.CLAVE) === clave)
        .map((a) => ({
          id: a.COD_RECLAMO ?? 0,
          titulo: (a.TITULO ?? '').trim(),
          cliente: aRefNombre(a.COD_CLIENTE ?? null, a.CLIENTE ?? null) ?? { id: a.COD_CLIENTE ?? 0, nombre: String(a.COD_CLIENTE ?? '') },
          asignadoA: aPersona(a.COD_USUARIO_ASIG ?? null, a.USUARIO_ASIG ?? null),
          antiguedadDias: a.ANTIGUEDAD ?? 0,
        })),
    };
  });
  const sinCola = grupo(null);
  return [...colas, { clave: null, cantidad: sinCola?.CANTIDAD ?? 0, antiguedadPromedioDias: promedio(sinCola) }];
}

/** equipo y cliente siempre (con cantidad 0 si no hay); `clave: null` (tickets cerrados) solo si hay. */
export function conteosProximaAccion(filas: FilaResumen[]): ConteoProximaAccion[] {
  const { grupos } = separarFilasResumen(filas);
  const conteo = (clave: ProximaAccionDe | null): ConteoProximaAccion => {
    const g = grupos.find((f) => aTextoONull(f.CLAVE) === clave);
    return { clave, cantidad: g?.CANTIDAD ?? 0, antiguedadPromedioDias: promedio(g) };
  };
  const cerrados = conteo(null);
  return [...PROXIMAS_ACCION_DE.map(conteo), ...(cerrados.cantidad > 0 ? [cerrados] : [])];
}

/**
 * Top N con `{ id, nombre }` (las filas ya vienen ordenadas por cantidad) y una fila final con
 * `clave: null` que acumula el resto y los tickets sin clave (sin asignar).
 */
export function conteosRef(filas: FilaResumen[], top = TOP_REFERENCIAS): ConteoRef[] {
  const conClave = filas.filter((f) => f.CLAVE_ID !== null);
  const resto =
    conClave.slice(top).reduce((s, f) => s + (f.CANTIDAD ?? 0), 0) +
    filas.filter((f) => f.CLAVE_ID === null).reduce((s, f) => s + (f.CANTIDAD ?? 0), 0);
  const conteos: ConteoRef[] = conClave.slice(0, top).map((f) => ({
    clave: aRefNombre(f.CLAVE_ID, f.CLAVE),
    cantidad: f.CANTIDAD ?? 0,
  }));
  if (resto > 0) conteos.push({ clave: null, cantidad: resto });
  return conteos;
}

const SIN_CLAVE: Partial<Record<Dimension, string>> = { cola: 'sin cola', proximaAccionDe: 'cerrados' };

function textoDimension(nombre: Dimension, conteos: (ConteoTexto | ConteoRef | ConteoCola | ConteoProximaAccion)[]): string {
  const items = conteos.map((c) => {
    const clave = c.clave === null ? (SIN_CLAVE[nombre] ?? 'otros/sin dato') : typeof c.clave === 'string' ? c.clave : c.clave.nombre;
    const antiguo = 'masAntiguos' in c ? c.masAntiguos?.[0] : undefined;
    return `${clave} ${c.cantidad}${antiguo ? ` (más antiguo #${antiguo.id}, ${plural(antiguo.antiguedadDias, 'día')})` : ''}`;
  });
  return `Por ${nombre}: ${items.length ? items.join(', ') : 'sin datos'}.`;
}

export function resumirResumen(r: ResumenTickets, agruparPor: readonly Dimension[], abiertos: string): string {
  const partes = [`${plural(r.total, 'ticket')}${abiertos}.`];
  for (const d of agruparPor) partes.push(textoDimension(d, r[CAMPO[d]] ?? []));
  return partes.join(' ');
}

const CONTEO_TEXTO = {
  type: 'array',
  items: {
    type: 'object',
    properties: { clave: { type: ['string', 'null'] }, cantidad: { type: 'integer' } },
    required: ['clave', 'cantidad'],
  },
};
const ANTIGUEDAD_PROMEDIO = { type: ['number', 'null'], description: 'Promedio de diasSinMovimiento, con un decimal; null si no hay tickets' };
const CONTEO_COLA = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      clave: { ...refNullable('cola'), description: 'Cola; null para los tickets sin cola' },
      cantidad: { type: 'integer' },
      antiguedadPromedioDias: ANTIGUEDAD_PROMEDIO,
      masAntiguos: {
        type: 'array',
        description: 'Hasta 3 tickets de la cola con más días sin movimiento; no viene en el elemento con clave null',
        items: {
          type: 'object',
          properties: {
            id: { type: 'integer' },
            titulo: { type: 'string' },
            cliente: ref('refNombre'),
            asignadoA: refNullable('persona'),
            antiguedadDias: { type: 'integer', description: 'Igual a diasSinMovimiento' },
          },
          required: ['id', 'titulo', 'cliente', 'asignadoA', 'antiguedadDias'],
        },
      },
    },
    required: ['clave', 'cantidad', 'antiguedadPromedioDias'],
  },
};
const CONTEO_PROXIMA_ACCION = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      clave: { ...refNullable('proximaAccionDe'), description: 'null para los tickets cerrados' },
      cantidad: { type: 'integer' },
      antiguedadPromedioDias: ANTIGUEDAD_PROMEDIO,
    },
    required: ['clave', 'cantidad', 'antiguedadPromedioDias'],
  },
};
const CONTEO_REF = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      clave: { anyOf: [{ $ref: '#/$defs/refNombre' }, { type: 'null' }] },
      cantidad: { type: 'integer' },
    },
    required: ['clave', 'cantidad'],
  },
};

export function crearResumirTickets({ acceso, presupSinRespuestaDias }: DependenciasFunciones): DefinicionSinTextos<Entrada, ResumenTickets> {
  return {
    inputSchema: conDefs({
      type: 'object',
      properties: {
        ...FILTROS_TICKETS_JSON,
        agruparPor: {
          type: 'array',
          items: { enum: [...DIMENSIONES] },
          minItems: 1,
          uniqueItems: true,
          default: ['estado', 'prioridad', 'cliente'],
        },
      },
      additionalProperties: false,
    }),
    outputSchema: conDefs({
      type: 'object',
      properties: {
        total: { type: 'integer' },
        porEstado: CONTEO_TEXTO,
        porPrioridad: CONTEO_TEXTO,
        porSistema: CONTEO_TEXTO,
        porCliente: CONTEO_REF,
        porAsignado: CONTEO_REF,
        porCola: CONTEO_COLA,
        porProximaAccionDe: CONTEO_PROXIMA_ACCION,
      },
      required: ['total'],
    }),
    annotations: ANOTACIONES_LECTURA,
    entrada,

    async ejecutar(args, ctx) {
      const porDimension = await ejecutarLectura(acceso, ctx, async (sp) => {
        const filtros = { ...(await resolverFiltros(sp, ctx.sesion, args)), umbralPresupDias: presupSinRespuestaDias ?? UMBRAL_PRESUP_DIAS_DEFECTO };
        return Promise.all(args.agruparPor.map((d) => resumirTickets(sp, DIMENSION_SP[d], filtros)));
      });

      const datos: ResumenTickets = { total: porDimension[0]?.[0]?.TOTAL ?? 0 };
      args.agruparPor.forEach((d, i) => {
        const filas = porDimension[i] ?? [];
        if (d === 'cliente' || d === 'asignado') datos[CAMPO[d]] = conteosRef(filas);
        else if (d === 'cola') datos.porCola = conteosCola(filas);
        else if (d === 'proximaAccionDe') datos.porProximaAccionDe = conteosProximaAccion(filas);
        else datos[CAMPO[d]] = conteosTexto(filas);
      });
      return { datos, resumen: resumirResumen(datos, args.agruparPor, sufijoAbiertos(args)) };
    },
  };
}

export const handler: HandlerCompleja = { crear: ({ deps }) => crearResumirTickets(deps) };
