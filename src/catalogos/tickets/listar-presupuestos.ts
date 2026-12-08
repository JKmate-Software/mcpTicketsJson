import { z } from 'zod';
import { listarPresupuestos, type FilaListadoPresupuesto, type SituacionPresupuesto } from './comunes/sp-tickets.js';
import { aFecha, aFechaHoraIsoONull } from '../../mapeo/fecha.js';
import { aRefNombre, aTextoONull, type RefNombre } from '../../mapeo/valores.js';
import type { DefinicionSinTextos } from '../../nucleo/definicion.js';
import {
  ANOTACIONES_LECTURA,
  conDefs,
  DESPLAZAMIENTO_JSON,
  desplazamientoZod,
  LIMITE_LISTADO_JSON,
  limiteZod,
  ref,
  refNullable,
} from './comunes/esquemas-tickets.js';
import { ejecutarLectura } from './comunes/lectura.js';
import { resolver } from './comunes/resolver.js';
import type { DependenciasFunciones, HandlerCompleja } from '../../funciones/tipos.js';
import { plural, rango } from './comunes/mapeo-tickets.js';

/** Umbral de horas dudosas si la configuración no lo trae (MCP_HORAS_DUDOSAS_MAX_HORAS), igual que listar_horas. */
const UMBRAL_HORAS_POR_DEFECTO = 10;

const SITUACIONES = ['pendientes', 'aprobadosSinFactura', 'excedidos'] as const satisfies readonly SituacionPresupuesto[];

const entrada = z
  .object({
    situacion: z.enum(SITUACIONES),
    cliente: z.union([z.number().int().positive(), z.string().trim().min(2, 'El nombre del cliente debe tener al menos 2 caracteres')]).optional(),
    ticketId: z.number().int().positive().optional(),
    antiguedadMinimaDias: z.number().int().min(0).optional(),
    incluirHoras: z.boolean().default(false),
    limite: limiteZod,
    desplazamiento: desplazamientoZod,
  })
  .strict();

type Entrada = z.infer<typeof entrada>;

interface PresupuestoListado {
  ticket: { id: number; titulo: string };
  cliente: RefNombre;
  contacto: string | null;
  comprobante: string;
  fecha: string;
  estado: string;
  importe: number | null;
  aprobadoEn: string | null;
  antiguedadDias: number;
  /** Solo con incluirHoras o en excedidos. */
  horas?: { presupuestadas: number; confiables: number; dudosas: number };
  /** Solo con incluirHoras o en excedidos, si el presupuesto tiene horas. */
  exceso?: { horas: number; porcentaje: number | null };
}

export interface ListadoPresupuestos {
  total: number;
  limite: number;
  desplazamiento: number;
  hayMas: boolean;
  presupuestos: PresupuestoListado[];
}

/** Minutos → horas con dos decimales. */
const aHoras = (minutos: number | null) => Math.round(((minutos ?? 0) / 60) * 100) / 100;
const aNumeroONull = (v: number | string | null) => (v === null ? null : Number(v));

export function mapearPresupuesto(f: FilaListadoPresupuesto, zona: string, conHoras: boolean): PresupuestoListado {
  const p: PresupuestoListado = {
    ticket: { id: f.COD_RECLAMO, titulo: f.TITULO.trim() },
    cliente: aRefNombre(f.COD_CLIENTE, f.CLIENTE) ?? { id: f.COD_CLIENTE, nombre: String(f.COD_CLIENTE) },
    contacto: aTextoONull(f.CONTACTO),
    comprobante: f.NRO_COMPROBANTE.trim(),
    fecha: aFecha(f.FECHA),
    estado: f.ESTADO.trim(),
    importe: aNumeroONull(f.IMPORTE),
    aprobadoEn: aFechaHoraIsoONull(f.FECHA_HORA_APROBO, zona),
    antiguedadDias: f.ANTIGUEDAD_DIAS,
  };
  if (!conHoras) return p;
  p.horas = {
    presupuestadas: Math.round(Number(f.HORAS_PRESUPUESTADAS ?? 0) * 100) / 100,
    confiables: aHoras(f.MIN_CONFIABLES),
    dudosas: aHoras(f.MIN_DUDOSOS),
  };
  if (f.EXCESO_HORAS !== null) p.exceso = { horas: Number(f.EXCESO_HORAS), porcentaje: aNumeroONull(f.EXCESO_PORCENTAJE) };
  return p;
}

const TITULO_SITUACION: Record<SituacionPresupuesto, string> = {
  pendientes: 'pendientes de aprobación',
  aprobadosSinFactura: 'aprobados sin factura',
  excedidos: 'excedidos en horas',
};

function textoPresupuesto(p: PresupuestoListado): string {
  const importe = p.importe === null ? '' : ` $${p.importe}`;
  const exceso = p.exceso ? `, exceso ${p.exceso.horas} h${p.exceso.porcentaje === null ? '' : ` (${p.exceso.porcentaje}%)`}` : '';
  return `${p.comprobante} ticket #${p.ticket.id} ${p.cliente.nombre}${importe}, ${plural(p.antiguedadDias, 'día')}${exceso}`;
}

export function resumirPresupuestos(l: ListadoPresupuestos, situacion: SituacionPresupuesto): string {
  const cabecera = `${plural(l.total, 'presupuesto')} ${TITULO_SITUACION[situacion]} (${rango(l.desplazamiento, l.presupuestos.length)})`;
  if (!l.presupuestos.length) return `${cabecera}.`;
  return `${cabecera}. ${l.presupuestos.map(textoPresupuesto).join('; ')}.`;
}

export function crearListarPresupuestos({ acceso, zonaHoraria, horasDudosasMaxHoras }: DependenciasFunciones): DefinicionSinTextos<Entrada, ListadoPresupuestos> {
  const umbralHorasMin = Math.round((horasDudosasMaxHoras ?? UMBRAL_HORAS_POR_DEFECTO) * 60);
  return {
    inputSchema: conDefs({
      type: 'object',
      properties: {
        situacion: { enum: [...SITUACIONES] },
        cliente: { anyOf: [{ type: 'integer', minimum: 1 }, { type: 'string', minLength: 2 }] },
        ticketId: { type: 'integer', minimum: 1 },
        antiguedadMinimaDias: { type: 'integer', minimum: 0 },
        incluirHoras: { type: 'boolean', default: false },
        limite: LIMITE_LISTADO_JSON,
        desplazamiento: DESPLAZAMIENTO_JSON,
      },
      required: ['situacion'],
      additionalProperties: false,
    }),
    outputSchema: conDefs({
      type: 'object',
      properties: {
        total: { type: 'integer' },
        limite: { type: 'integer' },
        desplazamiento: { type: 'integer' },
        hayMas: { type: 'boolean' },
        presupuestos: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              ticket: {
                type: 'object',
                properties: { id: { type: 'integer' }, titulo: { type: 'string' } },
                required: ['id', 'titulo'],
              },
              cliente: ref('refNombre'),
              contacto: { type: ['string', 'null'], description: 'Contacto del ticket; null si no tiene' },
              comprobante: { type: 'string' },
              fecha: ref('fecha'),
              estado: ref('estadoPresupuesto'),
              importe: { type: ['number', 'null'] },
              aprobadoEn: { ...refNullable('fechaHora'), description: 'null si no está aprobado' },
              antiguedadDias: {
                type: 'integer',
                description: 'Días desde la fecha del presupuesto (pendientes) o desde la aprobación (aprobadosSinFactura y excedidos)',
              },
              horas: {
                type: 'object',
                description: 'Solo con incluirHoras o en excedidos. Confiables y dudosas: registros cerrados de las tareas del ticket, con el criterio de listar_horas',
                properties: { presupuestadas: { type: 'number' }, confiables: { type: 'number' }, dudosas: { type: 'number' } },
                required: ['presupuestadas', 'confiables', 'dudosas'],
              },
              exceso: {
                type: 'object',
                description: 'Horas confiables menos presupuestadas, y ese exceso sobre las presupuestadas (porcentaje null si no hay horas presupuestadas)',
                properties: { horas: { type: 'number' }, porcentaje: { type: ['number', 'null'] } },
                required: ['horas', 'porcentaje'],
              },
            },
            required: ['ticket', 'cliente', 'contacto', 'comprobante', 'fecha', 'estado', 'importe', 'aprobadoEn', 'antiguedadDias'],
          },
        },
      },
      required: ['total', 'limite', 'desplazamiento', 'hayMas', 'presupuestos'],
    }),
    annotations: ANOTACIONES_LECTURA,
    entrada,

    async ejecutar(args, ctx) {
      const conHoras = args.incluirHoras || args.situacion === 'excedidos';
      const { filas, total } = await ejecutarLectura(acceso, ctx, async (sp) => {
        const codCliente =
          args.cliente === undefined ? undefined : typeof args.cliente === 'number' ? args.cliente : (await resolver(sp, ctx.sesion, 'cliente', args.cliente)).id;
        const parametros = {
          situacion: args.situacion,
          ...(codCliente !== undefined ? { codCliente } : {}),
          ...(args.ticketId !== undefined ? { codReclamo: args.ticketId } : {}),
          ...(args.antiguedadMinimaDias !== undefined ? { antiguedadMinimaDias: args.antiguedadMinimaDias } : {}),
          incluirHoras: args.incluirHoras,
          umbralHorasMin,
          limite: args.limite,
          desplazamiento: args.desplazamiento,
        };
        const filas = await listarPresupuestos(sp, parametros);
        if (filas.length || args.desplazamiento === 0) return { filas, total: filas[0]?.TOTAL ?? 0 };
        // Desplazamiento más allá del final: no hay filas que traigan TOTAL; se recalcula aparte.
        const primera = await listarPresupuestos(sp, { ...parametros, limite: 1, desplazamiento: 0 });
        return { filas, total: primera[0]?.TOTAL ?? 0 };
      });

      const presupuestos = filas.map((f) => mapearPresupuesto(f, zonaHoraria, conHoras));
      const datos: ListadoPresupuestos = {
        total,
        limite: args.limite,
        desplazamiento: args.desplazamiento,
        hayMas: args.desplazamiento + presupuestos.length < total,
        presupuestos,
      };
      return { datos, resumen: resumirPresupuestos(datos, args.situacion) };
    },
  };
}

export const handler: HandlerCompleja = { crear: ({ deps }) => crearListarPresupuestos(deps) };
