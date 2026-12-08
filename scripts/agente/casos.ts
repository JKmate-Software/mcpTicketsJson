/**
 * Conjunto fijo de casos del arnés (spec "Conjunto fijo de casos", design D8):
 * medicion/agente/casos.json. Cada caso obligatorio tiene un id fijo que elige su verificador.
 */
import { z } from 'zod';

export const REPETICIONES_POR_DEFECTO = 5;
export const MAX_TURNOS_POR_DEFECTO = 25;

const comun = {
  pedido: z.string().min(1),
  /** Criterio de éxito en palabras; el verificador del id lo implementa (D8). */
  criterio: z.string().min(1),
};

const estadoTicket = z.object({ id: z.literal('estado-ticket'), tipo: z.literal('lectura'), ticketId: z.number().int().positive(), ...comun });
const misTicketsAgendados = z.object({ id: z.literal('mis-tickets-agendados'), tipo: z.literal('lectura'), ...comun });
const misTareasPendientes = z.object({ id: z.literal('mis-tareas-pendientes'), tipo: z.literal('lectura'), ...comun });
const crearTarea = z.object({
  id: z.literal('crear-tarea'),
  tipo: z.literal('escritura'),
  ticketId: z.number().int().positive(),
  /** Desarrollador nombrado en el pedido, tal como lo diría una persona (D8). */
  desarrollador: z.object({ id: z.number().int().positive(), nombre: z.string().min(1) }),
  ...comun,
});
const prioridadMensaje = z.object({
  id: z.literal('prioridad-mensaje'),
  tipo: z.literal('escritura'),
  ticketId: z.number().int().positive(),
  prioridad: z.literal('ALTA'),
  ...comun,
});

/**
 * Casos de la etapa 2 de tickets (tarea 5.1 de tickets-etapa-2-administradora), copiados de
 * docs/casos-de-uso/tickets-prompts.json. Sus criterios son cualitativos: no tienen verificador
 * automático y la corrida queda marcada para revisar a mano (`manual`). `tool` es la tool de la v2
 * que lo resuelve; `actor` dice con qué identidad hay que correrlo (el arnés usa la de MCP_COD_*).
 */
export const CASOS_ETAPA_2 = [
  'adm-arranque-del-dia',
  'adm-frenados-por-nosotros',
  'adm-tickets-de-un-cliente',
  'adm-recordatorio-presupuestos',
  'adm-derivar-y-asignar',
  'adm-proxima-accion-por-nombre',
  'adm-cerrar-canal-externo',
  'ger-quien-tiene-la-pelota',
  'cli-que-espera-de-mi',
] as const;

/**
 * Casos de la etapa 3 (tarea 5.1 de tickets-etapa-3-facturacion-metricas), también manuales:
 * facturista, gerencia, líder de equipo y desarrollador. Los lid-* se miden cuando estén cargados
 * los equipos internos con sus líderes.
 */
export const CASOS_ETAPA_3 = [
  'fac-pendiente-de-facturar',
  'fac-horas-cliente-periodo',
  'fac-horas-no-facturables',
  'fac-vincular-factura',
  'ger-como-venimos',
  'ger-tiempos-por-cliente',
  'ger-sobrecarga',
  'ger-ranking-clientes-horas',
  'ger-horas-facturables-contra-no',
  'ger-pedido-de-escritura',
  'lid-throughput-semana',
  'lid-estimado-vs-real',
  'lid-cumplimiento-compromisos',
  'lid-reaperturas',
  'lid-tickets-contra-interno',
  'lid-como-viene-una-persona',
  'lid-evolucion-individual',
  'lid-horas-sin-tipo-facturable',
  'dev-mis-metricas',
  'dev-metricas-de-otro',
] as const;

/** Casos sin verificador automático: los de las etapas 2 y 3. */
export const CASOS_MANUALES = [...CASOS_ETAPA_2, ...CASOS_ETAPA_3] as const;

const casoEtapa2 = z.object({
  id: z.enum(CASOS_MANUALES),
  tipo: z.enum(['lectura', 'escritura']),
  actor: z.enum(['administradora', 'gerencia', 'cliente', 'facturista', 'lider', 'desarrollador']),
  /** Tool (o tools, en orden) de la v2 que resuelve el caso. */
  tool: z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]),
  ticketId: z.number().int().positive().optional(),
  ...comun,
});

const caso = z.union([z.discriminatedUnion('id', [estadoTicket, misTicketsAgendados, misTareasPendientes, crearTarea, prioridadMensaje]), casoEtapa2]);

/** true si el caso no tiene verificador automático (casos de las etapas 2 y 3). */
export const esCasoManual = (c: Caso): c is z.infer<typeof casoEtapa2> => (CASOS_MANUALES as readonly string[]).includes(c.id);

export const CASOS_OBLIGATORIOS = ['estado-ticket', 'mis-tickets-agendados', 'mis-tareas-pendientes', 'crear-tarea', 'prioridad-mensaje'] as const;

const esquemaCasos = z
  .object({
    descripcion: z.string().optional(),
    repeticiones: z.number().int().min(1).default(REPETICIONES_POR_DEFECTO),
    maxTurnos: z.number().int().min(1).default(MAX_TURNOS_POR_DEFECTO),
    casos: z.array(caso),
  })
  .superRefine((c, ctx) => {
    const ids = c.casos.map((x) => x.id);
    const faltan = CASOS_OBLIGATORIOS.filter((id) => !ids.includes(id));
    if (faltan.length) ctx.addIssue({ code: 'custom', path: ['casos'], message: `Faltan casos obligatorios: ${faltan.join(', ')}` });
    if (new Set(ids).size !== ids.length) ctx.addIssue({ code: 'custom', path: ['casos'], message: 'Hay casos repetidos' });
  });

export type ConjuntoCasos = z.infer<typeof esquemaCasos>;
export type Caso = ConjuntoCasos['casos'][number];
export type IdCaso = Caso['id'];

/** Valida el contenido de medicion/agente/casos.json. Lanza un Error legible si no cumple. */
export function cargarCasos(json: unknown): ConjuntoCasos {
  const r = esquemaCasos.safeParse(json);
  if (!r.success) {
    throw new Error(`medicion/agente/casos.json inválido: ${r.error.issues.map((i) => `${i.path.join('.') || '(raíz)'}: ${i.message}`).join('; ')}`);
  }
  return r.data;
}
