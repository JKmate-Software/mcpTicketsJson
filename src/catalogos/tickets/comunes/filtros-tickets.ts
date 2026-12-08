import { z } from 'zod';
import { usuarioRequerido, type Sesion } from '../../../auth/sesion.js';
import type { EjecutarSp } from '../../../db/firebird.js';
import type { FiltrosTickets } from './sp-tickets.js';
import type { EsquemaJson } from '../../../nucleo/definicion.js';
import {
  COLAS_TICKET,
  ESTADOS_TICKET,
  fechaZod,
  PERSONA_NOMBRE_O_YO_JSON,
  personaNombreOYoZod,
  PRIORIDADES_TICKET,
  PROXIMAS_ACCION_DE,
  ref,
  SISTEMAS,
} from './esquemas-tickets.js';
import { resolver } from './resolver.js';

/**
 * Filtros compartidos por buscar_tickets y resumir_tickets (spec listado-tickets; design D14 de
 * tickets-etapa-1-desarrollador-cliente). `colas` y `proximaAccionDe` son de la etapa 2 (design D2 y
 * D7 de tickets-etapa-2-administradora).
 */
export const FILTROS_TICKETS_JSON: Record<string, EsquemaJson> = {
  estados: {
    type: 'array',
    items: ref('estadoTicket'),
    minItems: 1,
    uniqueItems: true,
  },
  soloAbiertos: { type: 'boolean', default: true },
  prioridades: { type: 'array', items: ref('prioridadTicket'), minItems: 1, uniqueItems: true },
  sistema: { enum: [...SISTEMAS] },
  asignadoA: PERSONA_NOMBRE_O_YO_JSON,
  agendadoA: PERSONA_NOMBRE_O_YO_JSON,
  clienteId: { type: 'integer', minimum: 1 },
  cliente: { type: 'string', minLength: 2 },
  diasSinMovimiento: { type: 'integer', minimum: 0 },
  creadoDesde: ref('fecha'),
  creadoHasta: ref('fecha'),
  texto: { type: 'string', minLength: 3, maxLength: 100 },
  buscarEnMensajes: { type: 'boolean', default: false },
  colas: {
    type: 'array',
    items: ref('cola'),
    minItems: 1,
    uniqueItems: true,
  },
  proximaAccionDe: ref('proximaAccionDe'),
};

const sinRepetidos = <T>(valores: T[]) => new Set(valores).size === valores.length;

export const filtrosTicketsZod = {
  estados: z.array(z.enum(ESTADOS_TICKET)).min(1).refine(sinRepetidos, 'Hay estados repetidos').optional(),
  soloAbiertos: z.boolean().default(true),
  prioridades: z.array(z.enum(PRIORIDADES_TICKET)).min(1).refine(sinRepetidos, 'Hay prioridades repetidas').optional(),
  sistema: z.enum(SISTEMAS).optional(),
  asignadoA: personaNombreOYoZod.optional(),
  agendadoA: personaNombreOYoZod.optional(),
  clienteId: z.number().int().positive().optional(),
  cliente: z.string().trim().min(2, 'El nombre del cliente debe tener al menos 2 caracteres').optional(),
  diasSinMovimiento: z.number().int().min(0).optional(),
  creadoDesde: fechaZod.optional(),
  creadoHasta: fechaZod.optional(),
  texto: z
    .string()
    .trim()
    .min(3, 'El texto de búsqueda debe tener al menos 3 caracteres')
    .max(100)
    .optional(),
  buscarEnMensajes: z.boolean().default(false),
  colas: z.array(z.enum(COLAS_TICKET)).min(1).refine(sinRepetidos, 'Hay colas repetidas').optional(),
  proximaAccionDe: z.enum(PROXIMAS_ACCION_DE).optional(),
};

type ValoresFiltros = z.output<z.ZodObject<typeof filtrosTicketsZod>>;

/** Valida que el rango de fechas no esté invertido (las fechas ISO se comparan como texto). */
export function rangoValido(f: { creadoDesde?: string; creadoHasta?: string }): boolean {
  return !f.creadoDesde || !f.creadoHasta || f.creadoDesde <= f.creadoHasta;
}
export const MENSAJE_RANGO = 'creadoDesde es posterior a creadoHasta';

/** `cliente` (nombre) y `clienteId` no van juntos. */
export function clienteUnico(f: { cliente?: string; clienteId?: number }): boolean {
  return f.cliente === undefined || f.clienteId === undefined;
}
export const MENSAJE_CLIENTE = 'Indicá el cliente por nombre (cliente) o por código (clienteId), no los dos';

/**
 * Código de usuario de un filtro de persona: un entero va tal cual (fuera del alcance, el SP no
 * devuelve tickets), "yo" sale de la sesión y un nombre se resuelve (AMBIGUO / NO_ENCONTRADO).
 */
async function codPersona(sp: EjecutarSp, sesion: Sesion, valor: number | string): Promise<number> {
  if (typeof valor === 'number') return valor;
  if (valor.trim().toLowerCase() === 'yo') return usuarioRequerido(sesion);
  return (await resolver(sp, sesion, 'persona', valor)).id;
}

/**
 * Traduce los filtros de la tool a los parámetros de los SP 10 y 11. Resuelve los nombres en la
 * misma transacción de lectura, antes del listado.
 */
export async function resolverFiltros(sp: EjecutarSp, sesion: Sesion, f: ValoresFiltros): Promise<FiltrosTickets> {
  const codUsuarioAsignado = f.asignadoA === undefined ? undefined : await codPersona(sp, sesion, f.asignadoA);
  const agendadoA = f.agendadoA === undefined ? undefined : await codPersona(sp, sesion, f.agendadoA);
  const codCliente = f.cliente !== undefined ? (await resolver(sp, sesion, 'cliente', f.cliente)).id : f.clienteId;
  return {
    ...(f.estados ? { estados: f.estados } : {}),
    soloAbiertos: f.soloAbiertos,
    ...(f.prioridades ? { prioridades: f.prioridades } : {}),
    ...(f.sistema ? { sistema: f.sistema } : {}),
    ...(codUsuarioAsignado !== undefined ? { codUsuarioAsignado } : {}),
    ...(agendadoA !== undefined ? { agendadoA } : {}),
    ...(codCliente !== undefined ? { codCliente } : {}),
    ...(f.diasSinMovimiento !== undefined ? { diasSinMovimiento: f.diasSinMovimiento } : {}),
    ...(f.creadoDesde ? { creadoDesde: f.creadoDesde } : {}),
    ...(f.creadoHasta ? { creadoHasta: f.creadoHasta } : {}),
    ...(f.texto ? { texto: f.texto } : {}),
    buscarEnMensajes: f.buscarEnMensajes,
    ...(f.colas ? { colas: f.colas } : {}),
    ...(f.proximaAccionDe ? { proximaAccionDe: f.proximaAccionDe } : {}),
  };
}

/** "abiertos" cuando aplica el filtro por defecto (sin estados ni colas), para el resumen en texto. */
export function sufijoAbiertos(f: { estados?: readonly string[]; colas?: readonly string[]; soloAbiertos: boolean }): string {
  return !f.estados && !f.colas && f.soloAbiertos ? ' abiertos' : '';
}
