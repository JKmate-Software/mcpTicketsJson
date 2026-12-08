import { z } from 'zod';
import { aNumero, metricasTareasSp, type DimensionMetricasTareas, type FilaMetricasTareas } from './comunes/sp-tickets.js';
import { aFecha } from '../../mapeo/fecha.js';
import { aPersona, aRefNombre, type Persona, type RefNombre } from '../../mapeo/valores.js';
import type { DefinicionSinTextos } from '../../nucleo/definicion.js';
import { ANOTACIONES_LECTURA, conDefs, fechaZod, PERSONA_NOMBRE_O_YO_JSON, personaNombreOYoZod, ref, refNullable } from './comunes/esquemas-tickets.js';
import { ejecutarLectura } from './comunes/lectura.js';
import { resolverOpcional } from './comunes/resolver.js';
import { resolverPeriodo, type Periodo } from './comunes/periodo.js';
import type { DependenciasFunciones, HandlerCompleja } from '../../funciones/tipos.js';
import { aDecimal1, aHoras, plural } from './comunes/mapeo-tickets.js';
import { UMBRAL_HORAS_POR_DEFECTO } from './listar-horas.js';

/*
 * metricas_tareas (design D4, D5 y D11 de tickets-etapa-3-facturacion-metricas) sobre
 * 45-PROC_MCP_MET_TAREAS. El alcance (quién ve métricas de quién) lo decide la base; el handler
 * resuelve nombres y el período, y arma el promedio del equipo dividiendo la fila EQUIPO por sus
 * integrantes (el desvío y el cumplimiento salen del agregado del equipo, sin dividir).
 */

export const DIMENSIONES_TAREAS = ['desarrollador', 'tipo', 'mes'] as const satisfies readonly DimensionMetricasTareas[];
const ALCANCES = ['propias', 'equipo', 'todos'] as const;
type Alcance = (typeof ALCANCES)[number];
const MOTIVOS_SIN_COMPARACION = ['SIN_EQUIPO', 'SIN_PERMISO'] as const;
type MotivoSinComparacion = (typeof MOTIVOS_SIN_COMPARACION)[number];

const entrada = z
  .object({
    desde: fechaZod.optional(),
    hasta: fechaZod.optional(),
    desarrollador: personaNombreOYoZod.optional(),
    equipo: z.union([z.number().int().positive(), z.string().trim().min(2, 'El nombre del equipo debe tener al menos 2 caracteres')]).optional(),
    agruparPor: z
      .array(z.enum(DIMENSIONES_TAREAS))
      .refine((v) => new Set(v).size === v.length, 'Hay dimensiones repetidas en agruparPor')
      .default([]),
    incluirReabiertas: z.boolean().default(false),
  })
  .strict()
  .refine((a) => !a.desde || !a.hasta || a.desde <= a.hasta, { message: 'desde es posterior a hasta', path: ['desde'] })
  .refine((a) => a.desarrollador === undefined || a.equipo === undefined, {
    message: 'Indicá un desarrollador o un equipo, no los dos',
    path: ['equipo'],
  });

type Entrada = z.infer<typeof entrada>;

export interface Indicadores {
  terminadas: number;
  enCurso?: number;
  vencidas?: number;
  horasConfiables: number;
  horasDudosas: number;
  registrosDudosos: number;
  desvio: { porcentaje: number | null; consideradas: number; sinEstimacion: number };
  cumplimiento: { porcentaje: number | null; consideradas: number; sinCompromiso: number };
  reaperturas: number;
}

type GrupoTareas = { desarrollador?: Persona | null; tipo?: RefNombre | null; mes?: string } & Indicadores;

interface Reabierta {
  tarea: RefNombre;
  desarrollador: Persona | null;
  ticketId: number | null;
  reabiertaEl: string;
}

export interface MetricasTareas {
  periodo: Periodo;
  periodoPorDefecto: boolean;
  alcance: Alcance;
  total: Indicadores;
  grupos: GrupoTareas[];
  comparacion?: { base: 'equipo'; integrantes: number; promedio: Indicadores } | null;
  motivoSinComparacion?: MotivoSinComparacion;
  reabiertas?: Reabierta[];
}

export function mapearIndicadores(f: FilaMetricasTareas | undefined): Indicadores {
  return {
    terminadas: f?.TERMINADAS ?? 0,
    ...(f && f.EN_CURSO !== null && f.EN_CURSO !== undefined ? { enCurso: f.EN_CURSO } : {}),
    ...(f && f.VENCIDAS !== null && f.VENCIDAS !== undefined ? { vencidas: f.VENCIDAS } : {}),
    horasConfiables: aHoras(aNumero(f?.MIN_CONFIABLES)),
    horasDudosas: aHoras(aNumero(f?.MIN_DUDOSOS)),
    registrosDudosos: f?.REGISTROS_DUDOSOS ?? 0,
    desvio: { porcentaje: aDecimal1(f?.DESVIO_PCT), consideradas: f?.DESVIO_CONSIDERADAS ?? 0, sinEstimacion: f?.SIN_ESTIMACION ?? 0 },
    cumplimiento: { porcentaje: aDecimal1(f?.CUMPL_PCT), consideradas: f?.CUMPL_CONSIDERADAS ?? 0, sinCompromiso: f?.SIN_COMPROMISO ?? 0 },
    reaperturas: f?.REAPERTURAS ?? 0,
  };
}

const porIntegrante = (valor: number, integrantes: number, decimales: number) => {
  const factor = 10 ** decimales;
  return Math.round((valor / integrantes) * factor) / factor;
};

/**
 * Promedio por integrante de la fila EQUIPO: cantidades (con un decimal) y horas (con dos) divididas
 * por INTEGRANTES; el desvío y el cumplimiento son los del agregado del equipo, con sus totales.
 */
export function promedioEquipo(f: FilaMetricasTareas): { base: 'equipo'; integrantes: number; promedio: Indicadores } | null {
  const integrantes = f.INTEGRANTES ?? 0;
  if (integrantes <= 0) return null;
  const suma = mapearIndicadores(f);
  return {
    base: 'equipo',
    integrantes,
    promedio: {
      ...suma,
      terminadas: porIntegrante(suma.terminadas, integrantes, 1),
      ...(suma.enCurso !== undefined ? { enCurso: porIntegrante(suma.enCurso, integrantes, 1) } : {}),
      ...(suma.vencidas !== undefined ? { vencidas: porIntegrante(suma.vencidas, integrantes, 1) } : {}),
      horasConfiables: porIntegrante(suma.horasConfiables, integrantes, 2),
      horasDudosas: porIntegrante(suma.horasDudosas, integrantes, 2),
      registrosDudosos: porIntegrante(suma.registrosDudosos, integrantes, 1),
      reaperturas: porIntegrante(suma.reaperturas, integrantes, 1),
    },
  };
}

export function mapearGrupoTareas(f: FilaMetricasTareas, dimensiones: readonly DimensionMetricasTareas[]): GrupoTareas {
  const claves: { desarrollador?: Persona | null; tipo?: RefNombre | null; mes?: string } = {};
  for (const d of dimensiones) {
    if (d === 'desarrollador') claves.desarrollador = aPersona(f.COD_DESARROLLADOR, f.DESARROLLADOR);
    else if (d === 'tipo') claves.tipo = aRefNombre(f.COD_TIPO, f.TIPO);
    else claves.mes = (f.MES ?? '').trim();
  }
  return { ...claves, ...mapearIndicadores(f) };
}

export const TEXTO_SIN_COMPARACION: Record<MotivoSinComparacion, string> = {
  SIN_EQUIPO: 'no integra ningún equipo activo, así que no hay promedio de equipo para comparar',
  SIN_PERMISO: 'la sesión no ve métricas de otros desarrolladores, y el promedio del equipo también lo es',
};

const TEXTO_ALCANCE: Record<Alcance, string> = { propias: 'tus tareas', equipo: 'las tareas de tu equipo', todos: 'todas las tareas' };

function textoIndicadores(i: Indicadores): string {
  const partes = [`${plural(i.terminadas, 'terminada')}`];
  if (i.enCurso !== undefined) partes.push(`${i.enCurso} en curso`);
  if (i.vencidas !== undefined) partes.push(`${plural(i.vencidas, 'vencida')}`);
  partes.push(`${i.horasConfiables} h confiables (${i.horasDudosas} h dudosas aparte)`);
  partes.push(
    i.desvio.porcentaje === null
      ? 'desvío sin datos'
      : `desvío ${i.desvio.porcentaje > 0 ? '+' : ''}${i.desvio.porcentaje} % sobre ${plural(i.desvio.consideradas, 'tarea')} (${i.desvio.sinEstimacion} sin estimación)`,
  );
  partes.push(
    i.cumplimiento.porcentaje === null
      ? 'cumplimiento sin datos'
      : `cumplimiento ${i.cumplimiento.porcentaje} % sobre ${plural(i.cumplimiento.consideradas, 'tarea')} (${i.cumplimiento.sinCompromiso} sin compromiso)`,
  );
  partes.push(plural(i.reaperturas, 'reapertura'));
  return partes.join(', ');
}

function claveGrupo(g: GrupoTareas): string {
  const partes: string[] = [];
  if ('desarrollador' in g) partes.push(g.desarrollador?.nombre ?? 'sin desarrollador');
  if ('tipo' in g) partes.push(g.tipo?.nombre ?? 'sin tipo');
  if ('mes' in g) partes.push(g.mes ?? '');
  return partes.join(' / ');
}

export function resumirMetricasTareas(m: MetricasTareas, persona: string | null): string {
  const periodo = `del ${m.periodo.desde} al ${m.periodo.hasta}${m.periodoPorDefecto ? ' (mes en curso, por defecto)' : ''}`;
  const quien = persona ?? TEXTO_ALCANCE[m.alcance];
  const partes = [`Métricas de ${quien} ${periodo}: ${textoIndicadores(m.total)}.`];
  if (m.grupos.length) partes.push(`Por grupo: ${m.grupos.map((g) => `${claveGrupo(g)}: ${textoIndicadores(g)}`).join('; ')}.`);
  if (m.comparacion) partes.push(`Promedio por integrante del equipo (${plural(m.comparacion.integrantes, 'integrante')}): ${textoIndicadores(m.comparacion.promedio)}.`);
  else if (m.motivoSinComparacion) partes.push(`Sin comparación con el equipo: ${TEXTO_SIN_COMPARACION[m.motivoSinComparacion]}.`);
  if (m.reabiertas) partes.push(m.reabiertas.length ? `Reabiertas: ${m.reabiertas.map((r) => `#${r.tarea.id} (${r.reabiertaEl})`).join(', ')}.` : 'Sin tareas reabiertas en el período.');
  return partes.join(' ');
}

const RESULTADO_PCT = (sobre: string) => ({ type: ['number', 'null'], description: `Porcentaje con un decimal sobre ${sobre}; null si no hay ninguna` });
const INDICADORES = {
  type: 'object',
  properties: {
    terminadas: { type: 'number', description: 'Tareas con fecha de fin (último registro cerrado al 100 %) en el período' },
    enCurso: { type: 'number', description: 'Iniciadas o reabiertas al momento de la consulta; no viene en los grupos por mes' },
    vencidas: { type: 'number', description: 'Pendientes con compromiso anterior a hoy, al momento de la consulta; no viene en los grupos por mes' },
    horasConfiables: { type: 'number' },
    horasDudosas: { type: 'number', description: 'Horas de registros dudosos; nunca se suman a las confiables' },
    registrosDudosos: { type: 'number', description: 'Registros dudosos, relojes sin detener incluidos (suman 0 horas)' },
    desvio: {
      type: 'object',
      description: 'Horas confiables contra estimadas de las terminadas con estimación, ponderado por las estimadas',
      properties: { porcentaje: RESULTADO_PCT('las consideradas'), consideradas: { type: 'integer' }, sinEstimacion: { type: 'integer' } },
      required: ['porcentaje', 'consideradas', 'sinEstimacion'],
    },
    cumplimiento: {
      type: 'object',
      description: 'Terminadas en o antes de su fecha de compromiso, sobre las que tienen compromiso',
      properties: { porcentaje: RESULTADO_PCT('las consideradas'), consideradas: { type: 'integer' }, sinCompromiso: { type: 'integer' } },
      required: ['porcentaje', 'consideradas', 'sinCompromiso'],
    },
    reaperturas: { type: 'number', description: 'Tareas con horas registradas en el período en estado reabierta, una vez por tarea' },
  },
  required: ['terminadas', 'horasConfiables', 'horasDudosas', 'registrosDudosos', 'desvio', 'cumplimiento', 'reaperturas'],
};

export function crearMetricasTareas({ acceso, zonaHoraria, horasDudosasMaxHoras }: DependenciasFunciones): DefinicionSinTextos<Entrada, MetricasTareas> {
  const umbralMin = Math.round((horasDudosasMaxHoras ?? UMBRAL_HORAS_POR_DEFECTO) * 60);
  return {
    inputSchema: conDefs({
      type: 'object',
      properties: {
        desde: ref('fecha'),
        hasta: ref('fecha'),
        desarrollador: PERSONA_NOMBRE_O_YO_JSON,
        equipo: { anyOf: [{ type: 'integer', minimum: 1 }, { type: 'string', minLength: 2 }] },
        agruparPor: { type: 'array', items: { enum: [...DIMENSIONES_TAREAS] }, uniqueItems: true, default: [] },
        incluirReabiertas: { type: 'boolean', default: false },
      },
      additionalProperties: false,
    }),
    outputSchema: conDefs({
      type: 'object',
      properties: {
        periodo: { type: 'object', properties: { desde: ref('fecha'), hasta: ref('fecha') }, required: ['desde', 'hasta'] },
        periodoPorDefecto: { type: 'boolean', description: 'true si no se indicó desde ni hasta y se usó el mes en curso' },
        alcance: { enum: [...ALCANCES], description: 'De quién son las métricas que la sesión puede ver: propias, las de su equipo (líder) o todas (administrador)' },
        total: INDICADORES,
        grupos: {
          type: 'array',
          description: 'Un elemento por combinación de las dimensiones de agruparPor; cada uno trae solo las claves de las dimensiones pedidas',
          items: {
            type: 'object',
            properties: {
              desarrollador: refNullable('persona'),
              tipo: refNullable('refNombre'),
              mes: { type: 'string', pattern: '^\\d{4}-\\d{2}$' },
              ...INDICADORES.properties,
            },
            required: INDICADORES.required,
          },
        },
        comparacion: {
          description: 'Solo con desarrollador: el promedio por integrante de sus equipos en el mismo período; null si no hay (ver motivoSinComparacion)',
          anyOf: [
            {
              type: 'object',
              properties: { base: { const: 'equipo' }, integrantes: { type: 'integer' }, promedio: INDICADORES },
              required: ['base', 'integrantes', 'promedio'],
            },
            { type: 'null' },
          ],
        },
        motivoSinComparacion: {
          enum: [...MOTIVOS_SIN_COMPARACION],
          description: 'Por qué comparacion es null: SIN_EQUIPO (la persona no integra ningún equipo activo) o SIN_PERMISO (la sesión no ve métricas de otros)',
        },
        reabiertas: {
          type: 'array',
          description: 'Solo con incluirReabiertas: hasta 50 tareas reabiertas en el período',
          items: {
            type: 'object',
            properties: {
              tarea: ref('refNombre'),
              desarrollador: refNullable('persona'),
              ticketId: { type: ['integer', 'null'] },
              reabiertaEl: { ...ref('fecha'), description: 'Primer registro de horas en estado reabierta dentro del período' },
            },
            required: ['tarea', 'desarrollador', 'ticketId', 'reabiertaEl'],
          },
        },
      },
      required: ['periodo', 'periodoPorDefecto', 'alcance', 'total', 'grupos'],
    }),
    annotations: ANOTACIONES_LECTURA,
    entrada,

    async ejecutar(args, ctx) {
      const { porDefecto, ...periodo } = resolverPeriodo(args, zonaHoraria);
      const { filas, persona } = await ejecutarLectura(acceso, ctx, async (sp) => {
        const desarrollador = await resolverOpcional(sp, ctx.sesion, 'desarrollador', args.desarrollador);
        const equipo = await resolverOpcional(sp, ctx.sesion, 'equipo', args.equipo);
        const filas = await metricasTareasSp(sp, {
          ...periodo,
          ...(desarrollador ? { codDesarrollador: desarrollador.id } : {}),
          ...(equipo ? { codEquipo: equipo.id } : {}),
          dimensiones: args.agruparPor,
          umbralMin,
          incluirReabiertas: args.incluirReabiertas,
        });
        return { filas, persona: desarrollador?.nombre ?? (equipo ? `el equipo ${equipo.nombre}` : null) };
      });

      const total = filas.find((f) => f.FILA === 'TOTAL');
      const alcance = ALCANCES.find((a) => a === total?.ALCANCE?.trim()) ?? 'propias';
      const datos: MetricasTareas = {
        periodo,
        periodoPorDefecto: porDefecto,
        alcance,
        total: mapearIndicadores(total),
        grupos: filas.filter((f) => f.FILA === 'GRUPO').map((f) => mapearGrupoTareas(f, args.agruparPor)),
      };
      if (args.desarrollador !== undefined) {
        const equipoFila = filas.find((f) => f.FILA === 'EQUIPO');
        const motivo = MOTIVOS_SIN_COMPARACION.find((m) => m === total?.SIN_COMPARACION?.trim());
        datos.comparacion = equipoFila ? promedioEquipo(equipoFila) : null;
        if (!datos.comparacion) datos.motivoSinComparacion = motivo ?? 'SIN_EQUIPO';
      }
      if (args.incluirReabiertas) {
        datos.reabiertas = filas
          .filter((f) => f.FILA === 'REABIERTA' && f.COD_TAREA !== null)
          .map((f) => ({
            tarea: aRefNombre(f.COD_TAREA, f.TAREA) ?? { id: f.COD_TAREA ?? 0, nombre: '' },
            desarrollador: aPersona(f.COD_DESARROLLADOR, f.DESARROLLADOR),
            ticketId: f.COD_RECLAMO,
            reabiertaEl: f.REABIERTA_EL ? aFecha(f.REABIERTA_EL) : periodo.desde,
          }));
      }
      return { datos, resumen: resumirMetricasTareas(datos, persona) };
    },
  };
}

export const handler: HandlerCompleja = { crear: ({ deps }) => crearMetricasTareas(deps) };
