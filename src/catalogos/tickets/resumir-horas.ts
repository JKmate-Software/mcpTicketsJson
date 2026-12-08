import { z } from 'zod';
import {
  aNumero,
  resumirHorasSp,
  type DimensionHoras,
  type FilaResumenHoras,
  type MotivoNoFacturable,
} from './comunes/sp-tickets.js';
import { aPersona, aRefNombre, aTextoONull, type Persona, type RefNombre } from '../../mapeo/valores.js';
import type { DefinicionSinTextos } from '../../nucleo/definicion.js';
import { ANOTACIONES_LECTURA, conDefs, fechaZod, PERSONA_NOMBRE_O_YO_JSON, personaNombreOYoZod, ref, refNullable } from './comunes/esquemas-tickets.js';
import { ejecutarLectura } from './comunes/lectura.js';
import { resolverOpcional } from './comunes/resolver.js';
import { resolverPeriodo, type Periodo } from './comunes/periodo.js';
import type { DependenciasFunciones, HandlerCompleja } from '../../funciones/tipos.js';
import { aHoras, plural, porcentaje } from './comunes/mapeo-tickets.js';
import { UMBRAL_HORAS_POR_DEFECTO } from './listar-horas.js';

/*
 * resumir_horas (design D3 y D11 de tickets-etapa-3-facturacion-metricas) sobre 44-PROC_MCP_RES_HORAS:
 * horas confiables y dudosas por las dimensiones pedidas, con el desglose facturable / no facturable
 * de D2. Las dudosas nunca se suman a las confiables y los descansos no cuentan (lo hace la base).
 */

export const DIMENSIONES_HORAS = ['cliente', 'desarrollador', 'tipo', 'articulo', 'facturable', 'conTicket', 'mes'] as const satisfies readonly DimensionHoras[];
const MOTIVOS: readonly MotivoNoFacturable[] = ['sinArticulo', 'sinCliente', 'sinTarea'];

const nombreOCodigo = (mensaje: string) => z.union([z.number().int().positive(), z.string().trim().min(2, mensaje)]);
const NOMBRE_O_CODIGO_JSON = { anyOf: [{ type: 'integer', minimum: 1 }, { type: 'string', minLength: 2 }] };

const entrada = z
  .object({
    desde: fechaZod.optional(),
    hasta: fechaZod.optional(),
    cliente: nombreOCodigo('El nombre del cliente debe tener al menos 2 caracteres').optional(),
    desarrollador: personaNombreOYoZod.optional(),
    equipo: nombreOCodigo('El nombre del equipo debe tener al menos 2 caracteres').optional(),
    ticketId: z.number().int().positive().optional(),
    agruparPor: z
      .array(z.enum(DIMENSIONES_HORAS))
      .refine((v) => new Set(v).size === v.length, 'Hay dimensiones repetidas en agruparPor')
      .default([]),
    limite: z.number().int().min(1).optional(),
  })
  .strict()
  .refine((a) => !a.desde || !a.hasta || a.desde <= a.hasta, { message: 'desde es posterior a hasta', path: ['desde'] });

type Entrada = z.infer<typeof entrada>;

interface HorasNoFacturables {
  horasConfiables: number;
  porcentaje: number | null;
  porMotivo: Record<MotivoNoFacturable, number>;
}

interface GrupoHoras {
  cliente?: RefNombre | null;
  desarrollador?: Persona | null;
  tipo?: RefNombre | null;
  articulo?: string | null;
  facturable?: boolean;
  motivoNoFacturable?: MotivoNoFacturable | null;
  conTicket?: boolean;
  mes?: string;
  horasConfiables: number;
  horasDudosas: number;
  registrosDudosos: number;
}

export interface ResumenHoras {
  periodo: Periodo;
  periodoPorDefecto: boolean;
  totales: {
    horasConfiables: number;
    horasDudosas: number;
    registrosDudosos: number;
    facturables: { horasConfiables: number; porcentaje: number | null };
    noFacturables: HorasNoFacturables;
  };
  grupos: GrupoHoras[];
  fueraDelLimite?: { grupos: number; horasConfiables: number; horasDudosas: number };
}

export function mapearTotales(f: FilaResumenHoras | undefined): ResumenHoras['totales'] {
  const confiables = aNumero(f?.MIN_CONFIABLES);
  const facturables = aNumero(f?.MIN_FACTURABLES);
  const noFacturables = confiables - facturables;
  return {
    horasConfiables: aHoras(confiables),
    horasDudosas: aHoras(aNumero(f?.MIN_DUDOSOS)),
    registrosDudosos: f?.REGISTROS_DUDOSOS ?? 0,
    facturables: { horasConfiables: aHoras(facturables), porcentaje: porcentaje(facturables, confiables) },
    noFacturables: {
      horasConfiables: aHoras(noFacturables),
      porcentaje: porcentaje(noFacturables, confiables),
      porMotivo: {
        sinArticulo: aHoras(aNumero(f?.MIN_SIN_ARTICULO)),
        sinCliente: aHoras(aNumero(f?.MIN_SIN_CLIENTE)),
        sinTarea: aHoras(aNumero(f?.MIN_SIN_TAREA)),
      },
    },
  };
}

/** Un grupo con solo las claves de las dimensiones pedidas (las no pedidas no parten el grupo). */
export function mapearGrupo(f: FilaResumenHoras, dimensiones: readonly DimensionHoras[]): GrupoHoras {
  const g: GrupoHoras = { horasConfiables: aHoras(aNumero(f.MIN_CONFIABLES)), horasDudosas: aHoras(aNumero(f.MIN_DUDOSOS)), registrosDudosos: f.REGISTROS_DUDOSOS ?? 0 };
  const claves: Partial<GrupoHoras> = {};
  for (const d of dimensiones) {
    if (d === 'cliente') claves.cliente = aRefNombre(f.COD_CLIENTE, f.CLIENTE);
    else if (d === 'desarrollador') claves.desarrollador = aPersona(f.COD_DESARROLLADOR, f.DESARROLLADOR);
    else if (d === 'tipo') claves.tipo = aRefNombre(f.COD_TIPO, f.TIPO);
    else if (d === 'articulo') claves.articulo = aTextoONull(f.COD_ARTICULO);
    else if (d === 'facturable') {
      claves.facturable = f.FACTURABLE === 1;
      claves.motivoNoFacturable = f.FACTURABLE === 1 ? null : (MOTIVOS.find((m) => m === aTextoONull(f.MOTIVO_NO_FACTURABLE)) ?? null);
    } else if (d === 'conTicket') claves.conTicket = f.CON_TICKET === 1;
    else claves.mes = (f.MES ?? '').trim();
  }
  return { ...claves, ...g };
}

const TEXTO_MOTIVO: Record<MotivoNoFacturable, string> = { sinArticulo: 'sin artículo', sinCliente: 'sin cliente', sinTarea: 'sin tarea' };

function claveGrupo(g: GrupoHoras): string {
  const partes: string[] = [];
  if ('cliente' in g) partes.push(g.cliente?.nombre ?? 'sin cliente');
  if ('desarrollador' in g) partes.push(g.desarrollador?.nombre ?? 'sin desarrollador');
  if ('tipo' in g) partes.push(g.tipo?.nombre ?? 'sin tipo');
  if ('articulo' in g) partes.push(g.articulo ?? 'sin artículo');
  if ('facturable' in g) partes.push(g.facturable ? 'facturable' : `no facturable (${g.motivoNoFacturable ? TEXTO_MOTIVO[g.motivoNoFacturable] : 'sin motivo'})`);
  if ('conTicket' in g) partes.push(g.conTicket ? 'con ticket' : 'sin ticket');
  if ('mes' in g) partes.push(g.mes ?? '');
  return partes.join(' / ');
}

const pct = (valor: number | null) => (valor === null ? '' : `, ${valor} %`);

export function resumirResumenHoras(r: ResumenHoras): string {
  const t = r.totales;
  const periodo = `Horas del ${r.periodo.desde} al ${r.periodo.hasta}${r.periodoPorDefecto ? ' (mes en curso, por defecto)' : ''}`;
  const motivos = MOTIVOS.filter((m) => t.noFacturables.porMotivo[m] > 0).map((m) => `${TEXTO_MOTIVO[m]} ${t.noFacturables.porMotivo[m]} h`);
  const partes = [
    `${periodo}: ${t.horasConfiables} h confiables (facturables ${t.facturables.horasConfiables} h${pct(t.facturables.porcentaje)}; no facturables ${t.noFacturables.horasConfiables} h${pct(t.noFacturables.porcentaje)}${motivos.length ? `: ${motivos.join(', ')}` : ''}).`,
    `Dudosas aparte, sin sumar: ${t.horasDudosas} h en ${plural(t.registrosDudosos, 'registro dudoso', 'registros dudosos')}.`,
  ];
  if (r.grupos.length) partes.push(`Grupos: ${r.grupos.map((g) => `${claveGrupo(g)} ${g.horasConfiables} h${g.horasDudosas || g.registrosDudosos ? ` (+${g.horasDudosas} h dudosas)` : ''}`).join('; ')}.`);
  if (r.fueraDelLimite?.grupos) {
    const f = r.fueraDelLimite;
    partes.push(`Fuera del límite: ${plural(f.grupos, 'grupo')} con ${f.horasConfiables} h confiables y ${f.horasDudosas} h dudosas.`);
  }
  return partes.join(' ');
}

const HORAS = { type: 'number', description: 'Horas con dos decimales' };
const PORCENTAJE = { type: ['number', 'null'], description: 'Porcentaje sobre el total de horas confiables, con un decimal; null si no hay horas confiables' };

export function crearResumirHoras({ acceso, zonaHoraria, horasDudosasMaxHoras }: DependenciasFunciones): DefinicionSinTextos<Entrada, ResumenHoras> {
  const umbralMin = Math.round((horasDudosasMaxHoras ?? UMBRAL_HORAS_POR_DEFECTO) * 60);
  return {
    inputSchema: conDefs({
      type: 'object',
      properties: {
        desde: ref('fecha'),
        hasta: ref('fecha'),
        cliente: NOMBRE_O_CODIGO_JSON,
        desarrollador: PERSONA_NOMBRE_O_YO_JSON,
        equipo: NOMBRE_O_CODIGO_JSON,
        ticketId: { type: 'integer', minimum: 1 },
        agruparPor: { type: 'array', items: { enum: [...DIMENSIONES_HORAS] }, uniqueItems: true, default: [] },
        limite: { type: 'integer', minimum: 1 },
      },
      additionalProperties: false,
    }),
    outputSchema: conDefs({
      type: 'object',
      properties: {
        periodo: {
          type: 'object',
          properties: { desde: ref('fecha'), hasta: ref('fecha') },
          required: ['desde', 'hasta'],
        },
        periodoPorDefecto: { type: 'boolean', description: 'true si no se indicó desde ni hasta y se usó el mes en curso' },
        totales: {
          type: 'object',
          properties: {
            horasConfiables: HORAS,
            horasDudosas: { ...HORAS, description: 'Horas de los registros dudosos cerrados; nunca se suman a las confiables' },
            registrosDudosos: { type: 'integer', description: 'Registros dudosos, relojes sin detener incluidos (suman 0 horas)' },
            facturables: {
              type: 'object',
              properties: { horasConfiables: HORAS, porcentaje: PORCENTAJE },
              required: ['horasConfiables', 'porcentaje'],
            },
            noFacturables: {
              type: 'object',
              properties: {
                horasConfiables: HORAS,
                porcentaje: PORCENTAJE,
                porMotivo: {
                  type: 'object',
                  description: 'Horas confiables no facturables por motivo',
                  properties: { sinArticulo: HORAS, sinCliente: HORAS, sinTarea: HORAS },
                  required: ['sinArticulo', 'sinCliente', 'sinTarea'],
                },
              },
              required: ['horasConfiables', 'porcentaje', 'porMotivo'],
            },
          },
          required: ['horasConfiables', 'horasDudosas', 'registrosDudosos', 'facturables', 'noFacturables'],
        },
        grupos: {
          type: 'array',
          description: 'Un elemento por combinación de las dimensiones de agruparPor, ordenados por horas confiables; cada uno trae solo las claves de las dimensiones pedidas',
          items: {
            type: 'object',
            properties: {
              cliente: refNullable('refNombre'),
              desarrollador: refNullable('persona'),
              tipo: { ...refNullable('refNombre'), description: 'Tipo de la tarea (o del registro sin tarea)' },
              articulo: { type: ['string', 'null'], description: 'Artículo facturable del tipo; null si el tipo no tiene' },
              facturable: { type: 'boolean' },
              motivoNoFacturable: { enum: [...MOTIVOS, null] },
              conTicket: { type: 'boolean' },
              mes: { type: 'string', pattern: '^\\d{4}-\\d{2}$' },
              horasConfiables: HORAS,
              horasDudosas: HORAS,
              registrosDudosos: { type: 'integer' },
            },
            required: ['horasConfiables', 'horasDudosas', 'registrosDudosos'],
          },
        },
        fueraDelLimite: {
          type: 'object',
          description: 'Solo con limite: lo que quedó afuera de los primeros grupos',
          properties: { grupos: { type: 'integer' }, horasConfiables: HORAS, horasDudosas: HORAS },
          required: ['grupos', 'horasConfiables', 'horasDudosas'],
        },
      },
      required: ['periodo', 'periodoPorDefecto', 'totales', 'grupos'],
    }),
    annotations: ANOTACIONES_LECTURA,
    entrada,

    async ejecutar(args, ctx) {
      const { porDefecto, ...periodo } = resolverPeriodo(args, zonaHoraria);
      const filas = await ejecutarLectura(acceso, ctx, async (sp) => {
        const cliente = await resolverOpcional(sp, ctx.sesion, 'cliente', args.cliente);
        const desarrollador = await resolverOpcional(sp, ctx.sesion, 'desarrollador', args.desarrollador);
        const equipo = await resolverOpcional(sp, ctx.sesion, 'equipo', args.equipo);
        return resumirHorasSp(sp, {
          ...periodo,
          ...(cliente ? { codCliente: cliente.id } : {}),
          ...(desarrollador ? { codDesarrollador: desarrollador.id } : {}),
          ...(equipo ? { codEquipo: equipo.id } : {}),
          ...(args.ticketId !== undefined ? { codReclamo: args.ticketId } : {}),
          dimensiones: args.agruparPor,
          umbralMin,
          ...(args.limite !== undefined ? { limite: args.limite } : {}),
        });
      });

      const fuera = filas.find((f) => f.FILA === 'FUERA');
      const datos: ResumenHoras = {
        periodo,
        periodoPorDefecto: porDefecto,
        totales: mapearTotales(filas.find((f) => f.FILA === 'TOTAL')),
        grupos: filas.filter((f) => f.FILA === 'GRUPO').map((f) => mapearGrupo(f, args.agruparPor)),
        ...(args.limite !== undefined
          ? {
              fueraDelLimite: {
                grupos: fuera?.GRUPOS_FUERA ?? 0,
                horasConfiables: aHoras(aNumero(fuera?.MIN_CONFIABLES)),
                horasDudosas: aHoras(aNumero(fuera?.MIN_DUDOSOS)),
              },
            }
          : {}),
      };
      return { datos, resumen: resumirResumenHoras(datos) };
    },
  };
}

export const handler: HandlerCompleja = { crear: ({ deps }) => crearResumirHoras(deps) };
