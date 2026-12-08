import { z } from 'zod';
import type { ToolAnnotations } from '@modelcontextprotocol/sdk/types.js';
import type { EsquemaJson } from '../../../nucleo/definicion.js';

/** Valores de dominio (design D4). Los tests de integración los comparan contra la base. */
export const ESTADOS_TICKET = [
  'NUEVO',
  'INICIADO Y EN TRÁMITE',
  'EN TRÁMITE',
  'AGENDADO',
  'A PRESUPUESTAR',
  'ESPERANDO SU RESPUESTA',
  'PRESUPUESTO APROBADO',
  'RESUELTO',
  'FINALIZADO',
  'CANCELADO',
] as const;
export const PRIORIDADES_TICKET = ['SIN ASIGNAR', 'BAJA', 'MEDIA', 'ALTA', 'URGENTE', 'CRITICA'] as const;
export const SISTEMAS = ['JK3', 'JK2', 'DESKTOP', 'CRM'] as const;
export const ESTADOS_TAREA = ['POR INICIAR', 'INICIADA', 'REABIERTO', 'FINALIZA DESARROLLO', 'FINALIZADA', 'ARCHIVADO'] as const;
export const ESTADOS_PRESUPUESTO = ['PENDIENTE', 'APROBADO', 'RECHAZADO'] as const;
export const TIPOS_HITO = ['MENSAJE', 'ASIGNACION', 'CAMBIO_ESTADO', 'CAMBIO_PRIORIDAD', 'CAMBIO_TIPO_SISTEMA'] as const;
/**
 * Las 7 colas de trabajo del dashboard interno de JK3 (spec listado-tickets; design D1 de
 * tickets-etapa-2-administradora). La definición vive en la base (FN_MCP_COLA_TICKET); este orden
 * es el de `porCola` en resumir_tickets.
 */
export const COLAS_TICKET = [
  'paraRevisar',
  'paraAgendar',
  'paraEnviarPresupuesto',
  'presupuestoSinRespuesta',
  'esperandoConfirmacion',
  'paraFacturar',
  'cancelados',
] as const;
export type ColaTicket = (typeof COLAS_TICKET)[number];
/** Quién tiene la próxima acción de un ticket abierto (FN_MCP_PROX_ACCION_DE). */
export const PROXIMAS_ACCION_DE = ['equipo', 'cliente'] as const;
export type ProximaAccionDe = (typeof PROXIMAS_ACCION_DE)[number];

/** Annotations de las tools de lectura (spec contrato-tools). */
export const ANOTACIONES_LECTURA: ToolAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

/** Escrituras que crean (crear_tarea, crear_ticket): no cambian nada existente (design D14). */
export const ANOTACIONES_ALTA: ToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
};

/** Escrituras que cambian algo existente (modificar_tarea, registrar_avance_tarea, actualizar_ticket, guardar_evento). */
export const ANOTACIONES_CAMBIO: ToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: false,
  openWorldHint: false,
};

const nullable = (esquema: EsquemaJson): EsquemaJson => ({ anyOf: [esquema, { type: 'null' }] });
export const ref = (nombre: string): EsquemaJson => ({ $ref: `#/$defs/${nombre}` });
export const refNullable = (nombre: string): EsquemaJson => nullable(ref(nombre));

/** `$defs` compartidas por todas las tools (design D4). */
export const DEFS: Record<string, EsquemaJson> = {
  persona: {
    type: 'object',
    properties: { id: { type: 'integer' }, nombre: { type: 'string' } },
    required: ['id', 'nombre'],
  },
  refNombre: {
    type: 'object',
    properties: { id: { type: 'integer' }, nombre: { type: 'string' } },
    required: ['id', 'nombre'],
  },
  fechaHora: { type: 'string', format: 'date-time' },
  fecha: { type: 'string', format: 'date' },
  estadoTicket: { enum: [...ESTADOS_TICKET] },
  prioridadTicket: { enum: [...PRIORIDADES_TICKET] },
  sistema: { enum: [...SISTEMAS, null] },
  estadoTarea: { enum: [...ESTADOS_TAREA] },
  estadoPresupuesto: { enum: [...ESTADOS_PRESUPUESTO] },
  cola: {
    enum: [...COLAS_TICKET],
    description:
      'Cola de trabajo: paraRevisar (PARA REVISAR), paraAgendar, paraEnviarPresupuesto, presupuestoSinRespuesta (presupuesto pendiente de aprobación con más días sin movimiento que el umbral), esperandoConfirmacion (ESPERANDO CONFIRMACIÓN DE CIERRE), paraFacturar y cancelados (estado CANCELADO)',
  },
  proximaAccionDe: {
    enum: [...PROXIMAS_ACCION_DE],
    description: 'Quién tiene la próxima acción de un ticket abierto: cliente (esperando su respuesta o su confirmación de cierre) o equipo (cualquier otro caso)',
  },
  tarea: {
    type: 'object',
    properties: {
      id: { type: 'integer' },
      nombre: { type: 'string' },
      estado: ref('estadoTarea'),
      prioridad: { type: ['integer', 'null'] },
      tipo: refNullable('refNombre'),
      ticketId: { type: ['integer', 'null'] },
      desarrollador: refNullable('persona'),
      responsable: refNullable('persona'),
      horasEstimadas: { type: ['integer', 'null'] },
      fechaCompromiso: refNullable('fecha'),
      fechaFin: refNullable('fechaHora'),
      vencida: { type: 'boolean' },
      diasSinMovimiento: { type: 'integer' },
      creadaEn: ref('fechaHora'),
      descripcion: { type: ['string', 'null'] },
    },
    required: [
      'id',
      'nombre',
      'estado',
      'prioridad',
      'tipo',
      'ticketId',
      'desarrollador',
      'responsable',
      'horasEstimadas',
      'fechaCompromiso',
      'fechaFin',
      'vencida',
      'diasSinMovimiento',
      'creadaEn',
    ],
  },
};

/**
 * Tarea que devuelve una escritura: la forma de `buscar_tareas` con `id` null en una previsualización
 * de alta (el número del ensayo se descarta), o solo `{ id, estado }` si la tarea quedó fuera del
 * alcance de lectura de la sesión (por ejemplo, reasignada a otro desarrollador).
 */
export const TAREA_ESCRITA: EsquemaJson = (() => {
  const tarea = DEFS.tarea as { properties: Record<string, unknown>; required: string[] };
  const id = { type: ['integer', 'null'], description: 'Número de la tarea; null en la previsualización de un alta' };
  return {
    anyOf: [
      { type: 'object', properties: { ...tarea.properties, id }, required: tarea.required },
      { type: 'object', properties: { id, estado: ref('estadoTarea') }, required: ['id', 'estado'] },
    ],
  };
})();

/** Agrega las `$defs` compartidas en la raíz de un schema. */
export function conDefs(esquema: EsquemaJson): EsquemaJson {
  return { ...esquema, $defs: { ...DEFS, ...((esquema.$defs as Record<string, EsquemaJson> | undefined) ?? {}) } };
}

// ---------------------------------------------------------------- piezas de input (JSON + zod)

export const LIMITE_LISTADO_JSON = { type: 'integer', minimum: 1, maximum: 100, default: 20 };
export const DESPLAZAMIENTO_JSON = { type: 'integer', minimum: 0, default: 0 };
export const limiteZod = z.number().int().min(1).max(100).default(20);
export const desplazamientoZod = z.number().int().min(0).default(0);

/** Un id de persona o "yo" (se resuelve desde la sesión). */
export const PERSONA_O_YO_JSON: EsquemaJson = { anyOf: [{ type: 'integer' }, { const: 'yo' }] };
export const personaOYoZod = z.union([z.number().int().positive(), z.literal('yo')]);

/** Una persona por id, por nombre (spec resolucion-nombres) o "yo". */
export const PERSONA_NOMBRE_O_YO_JSON: EsquemaJson = {
  anyOf: [{ type: 'integer', minimum: 1 }, { type: 'string', minLength: 2 }],
};
export const personaNombreOYoZod = z.union([z.number().int().positive(), z.string().trim().min(2, 'El nombre debe tener al menos 2 caracteres')]);

export const fechaZod = z.iso.date();
