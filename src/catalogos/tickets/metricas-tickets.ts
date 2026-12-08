import { z } from 'zod';
import { metricasTicketsSp, type DimensionMetricasTickets, type FilaMetricasTickets } from './comunes/sp-tickets.js';
import { aRefNombre, type RefNombre } from '../../mapeo/valores.js';
import type { DefinicionSinTextos } from '../../nucleo/definicion.js';
import { ANOTACIONES_LECTURA, conDefs, fechaZod, ref, refNullable } from './comunes/esquemas-tickets.js';
import { ejecutarLectura } from './comunes/lectura.js';
import { resolverOpcional } from './comunes/resolver.js';
import { resolverPeriodo, type Periodo } from './comunes/periodo.js';
import type { DependenciasFunciones, HandlerCompleja } from '../../funciones/tipos.js';
import { aDecimal1, plural } from './comunes/mapeo-tickets.js';

/*
 * metricas_tickets (design D7 y D11 de tickets-etapa-3-facturacion-metricas) sobre
 * 46-PROC_MCP_MET_TICKETS: entrantes, cerrados (con los cancelados aparte), abiertos al cierre y
 * tiempos promedio en horas corridas. Sin período: el mes en curso, o el mes en curso y los dos
 * anteriores si se agrupa por mes.
 */

export const DIMENSIONES_TICKETS = ['cliente', 'mes'] as const satisfies readonly DimensionMetricasTickets[];

const entrada = z
  .object({
    desde: fechaZod.optional(),
    hasta: fechaZod.optional(),
    cliente: z.union([z.number().int().positive(), z.string().trim().min(2, 'El nombre del cliente debe tener al menos 2 caracteres')]).optional(),
    agruparPor: z
      .array(z.enum(DIMENSIONES_TICKETS))
      .refine((v) => new Set(v).size === v.length, 'Hay dimensiones repetidas en agruparPor')
      .default([]),
  })
  .strict()
  .refine((a) => !a.desde || !a.hasta || a.desde <= a.hasta, { message: 'desde es posterior a hasta', path: ['desde'] });

type Entrada = z.infer<typeof entrada>;

export interface IndicadoresTickets {
  entrantes: number;
  cerrados: number;
  cancelados: number;
  abiertos: number;
  primeraRespuesta: { horasPromedio: number | null; consideradas: number; sinRespuesta: number };
  resolucion: { horasPromedio: number | null; consideradas: number };
}

type GrupoTickets = { cliente?: RefNombre | null; mes?: string } & IndicadoresTickets;

export interface MetricasTickets {
  periodo: Periodo;
  periodoPorDefecto: boolean;
  total: IndicadoresTickets;
  grupos: GrupoTickets[];
}

export function mapearIndicadoresTickets(f: FilaMetricasTickets | undefined): IndicadoresTickets {
  return {
    entrantes: f?.ENTRANTES ?? 0,
    cerrados: f?.CERRADOS ?? 0,
    cancelados: f?.CANCELADOS ?? 0,
    abiertos: f?.ABIERTOS ?? 0,
    primeraRespuesta: { horasPromedio: aDecimal1(f?.PR_HORAS_PROM), consideradas: f?.PR_CONSIDERADAS ?? 0, sinRespuesta: f?.SIN_RESPUESTA ?? 0 },
    resolucion: { horasPromedio: aDecimal1(f?.RES_HORAS_PROM), consideradas: f?.RES_CONSIDERADAS ?? 0 },
  };
}

export function mapearGrupoTickets(f: FilaMetricasTickets, dimensiones: readonly DimensionMetricasTickets[]): GrupoTickets {
  const claves: { cliente?: RefNombre | null; mes?: string } = {};
  for (const d of dimensiones) {
    if (d === 'cliente') claves.cliente = aRefNombre(f.COD_CLIENTE, f.CLIENTE);
    else claves.mes = (f.MES ?? '').trim();
  }
  return { ...claves, ...mapearIndicadoresTickets(f) };
}

const horas = (valor: number | null) => (valor === null ? 'sin datos' : `${valor} h`);

function textoIndicadores(i: IndicadoresTickets): string {
  return [
    `${i.entrantes} entrantes`,
    `${i.cerrados} cerrados (${i.cancelados} cancelados)`,
    `${i.abiertos} abiertos al cierre`,
    `primera respuesta ${horas(i.primeraRespuesta.horasPromedio)} promedio sobre ${plural(i.primeraRespuesta.consideradas, 'ticket')} (${i.primeraRespuesta.sinRespuesta} sin respuesta)`,
    `resolución ${horas(i.resolucion.horasPromedio)} promedio sobre ${plural(i.resolucion.consideradas, 'ticket')}`,
  ].join(', ');
}

function claveGrupo(g: GrupoTickets): string {
  const partes: string[] = [];
  if ('cliente' in g) partes.push(g.cliente?.nombre ?? 'sin cliente');
  if ('mes' in g) partes.push(g.mes ?? '');
  return partes.join(' / ');
}

export function resumirMetricasTickets(m: MetricasTickets, cliente: string | null): string {
  const defecto = m.periodoPorDefecto ? (m.periodo.desde.slice(0, 7) === m.periodo.hasta.slice(0, 7) ? ' (mes en curso, por defecto)' : ' (mes en curso y los dos anteriores, por defecto)') : '';
  const partes = [`Tickets${cliente ? ` de ${cliente}` : ''} del ${m.periodo.desde} al ${m.periodo.hasta}${defecto}: ${textoIndicadores(m.total)}.`];
  if (m.grupos.length) partes.push(`Por grupo: ${m.grupos.map((g) => `${claveGrupo(g)}: ${textoIndicadores(g)}`).join('; ')}.`);
  partes.push('Tiempos en horas corridas.');
  return partes.join(' ');
}

const HORAS_PROMEDIO = { type: ['number', 'null'], description: 'Horas corridas promedio con un decimal; null si no hay tickets considerados' };
const INDICADORES = {
  type: 'object',
  properties: {
    entrantes: { type: 'integer', description: 'Tickets creados en el período' },
    cerrados: { type: 'integer', description: 'Tickets con su primer cierre (finalizado, a facturar o esperando confirmación de cierre) en el período; incluye los cancelados' },
    cancelados: { type: 'integer', description: 'Parte de cerrados cuyo primer cierre fue una cancelación' },
    abiertos: { type: 'integer', description: 'Creados hasta el fin del período (o del mes) y no cerrados a esa fecha' },
    primeraRespuesta: {
      type: 'object',
      description: 'Desde la creación hasta el primer mensaje visible de un operador, sobre los entrantes; no cuentan los cambios de estado automáticos ni las notas internas',
      properties: { horasPromedio: HORAS_PROMEDIO, consideradas: { type: 'integer' }, sinRespuesta: { type: 'integer' } },
      required: ['horasPromedio', 'consideradas', 'sinRespuesta'],
    },
    resolucion: {
      type: 'object',
      description: 'Desde la creación hasta el primer cierre, sobre los cerrados sin contar los cancelados',
      properties: { horasPromedio: HORAS_PROMEDIO, consideradas: { type: 'integer' } },
      required: ['horasPromedio', 'consideradas'],
    },
  },
  required: ['entrantes', 'cerrados', 'cancelados', 'abiertos', 'primeraRespuesta', 'resolucion'],
};

export function crearMetricasTickets({ acceso, zonaHoraria }: DependenciasFunciones): DefinicionSinTextos<Entrada, MetricasTickets> {
  return {
    inputSchema: conDefs({
      type: 'object',
      properties: {
        desde: ref('fecha'),
        hasta: ref('fecha'),
        cliente: { anyOf: [{ type: 'integer', minimum: 1 }, { type: 'string', minLength: 2 }] },
        agruparPor: { type: 'array', items: { enum: [...DIMENSIONES_TICKETS] }, uniqueItems: true, default: [] },
      },
      additionalProperties: false,
    }),
    outputSchema: conDefs({
      type: 'object',
      properties: {
        periodo: { type: 'object', properties: { desde: ref('fecha'), hasta: ref('fecha') }, required: ['desde', 'hasta'] },
        periodoPorDefecto: { type: 'boolean', description: 'true si no se indicó desde ni hasta: el mes en curso, o con mes los tres últimos meses' },
        total: INDICADORES,
        grupos: {
          type: 'array',
          description: 'Un elemento por cliente y/o mes con algún entrante o cerrado; cada uno trae solo las claves de las dimensiones pedidas',
          items: {
            type: 'object',
            properties: {
              cliente: refNullable('refNombre'),
              mes: { type: 'string', pattern: '^\\d{4}-\\d{2}$' },
              ...INDICADORES.properties,
            },
            required: INDICADORES.required,
          },
        },
      },
      required: ['periodo', 'periodoPorDefecto', 'total', 'grupos'],
    }),
    annotations: ANOTACIONES_LECTURA,
    entrada,

    async ejecutar(args, ctx) {
      const { porDefecto, ...periodo } = resolverPeriodo(args, zonaHoraria, { mesesAtras: args.agruparPor.includes('mes') ? 2 : 0 });
      const { filas, cliente } = await ejecutarLectura(acceso, ctx, async (sp) => {
        const cliente = await resolverOpcional(sp, ctx.sesion, 'cliente', args.cliente);
        const filas = await metricasTicketsSp(sp, { ...periodo, ...(cliente ? { codCliente: cliente.id } : {}), dimensiones: args.agruparPor });
        return { filas, cliente };
      });
      const datos: MetricasTickets = {
        periodo,
        periodoPorDefecto: porDefecto,
        total: mapearIndicadoresTickets(filas.find((f) => f.FILA === 'TOTAL')),
        grupos: filas.filter((f) => f.FILA === 'GRUPO').map((f) => mapearGrupoTickets(f, args.agruparPor)),
      };
      return { datos, resumen: resumirMetricasTickets(datos, cliente?.nombre ?? null) };
    },
  };
}

export const handler: HandlerCompleja = { crear: ({ deps }) => crearMetricasTickets(deps) };
