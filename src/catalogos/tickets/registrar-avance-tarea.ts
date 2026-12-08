import { z } from 'zod';
import type { DefinicionSinTextos } from '../../nucleo/definicion.js';
import type { DependenciasFunciones, HandlerCompleja } from '../../funciones/tipos.js';
import { ErrorTool } from '../../errores.js';
import { ANOTACIONES_CAMBIO, conDefs, ESTADOS_TAREA, ref } from './comunes/esquemas-tickets.js';
import { campoPrevisualizar, ejecutarEscritura, ESQUEMA_PREVISUALIZAR, MENSAJE_TICKET_JSON, validarCaracteres, validarMensajesTicket } from './comunes/escritura.js';
import { registrarAvanceTarea } from './comunes/sp-tickets.js';
import { validarEstado } from './modificar-tarea.js';

const entrada = z
  .object({
    tareaId: z.number().int().min(1),
    comentario: z.string().refine((t) => t.trim().length > 0, 'Falta el comentario del avance'),
    // El estado se valida en `ejecutar`, para que el mensaje del error liste los estados válidos (spec escritura-tareas).
    estado: z.string().trim().optional(),
    // El largo se valida en `ejecutar`, para que el error diga el máximo (spec escritura-tickets).
    mensajeAlCliente: z.string().optional(),
    previsualizar: campoPrevisualizar,
  })
  .strict();

type Entrada = z.infer<typeof entrada>;

export interface ResultadoAvanceTarea {
  previsualizacion: boolean;
  /** `id` null: comentario nuevo en una previsualización (el ensayo se descarta). */
  comentario: { id: number | null; yaExistia: boolean };
  /** Estado efectivo de la tarea después del avance. */
  estado: string;
  mensajeAlCliente: { id: number | null; ticketId: number; texto: string } | null;
}

export function resumirAvance(r: ResultadoAvanceTarea, tareaId: number, estadoPedido: string | undefined): string {
  const comentario = r.comentario.yaExistia
    ? `el comentario ya existía (#${r.comentario.id}), no se duplicó`
    : r.previsualizacion
      ? 'se agregaría el comentario'
      : `comentario #${r.comentario.id} agregado`;
  const forzado = estadoPedido && estadoPedido !== r.estado ? ` (se pidió ${estadoPedido}; JK3 la dejó en ${r.estado})` : '';
  const estado = `estado ${r.estado}${forzado}`;
  const mensaje = r.mensajeAlCliente
    ? r.previsualizacion
      ? `; el ticket #${r.mensajeAlCliente.ticketId} recibiría el mensaje visible para el cliente: "${r.mensajeAlCliente.texto}"`
      : `; mensaje #${r.mensajeAlCliente.id} enviado al cliente en el ticket #${r.mensajeAlCliente.ticketId}`
    : '';
  if (r.previsualizacion) return `Previsualización del avance de la tarea #${tareaId}: ${comentario}; ${estado}${mensaje}. No se grabó nada.`;
  return `Tarea #${tareaId}: ${comentario}; ${estado}${mensaje}.`;
}

export function crearRegistrarAvanceTarea({ acceso }: DependenciasFunciones): DefinicionSinTextos<Entrada, ResultadoAvanceTarea> {
  return {
    inputSchema: {
      type: 'object',
      properties: {
        tareaId: { type: 'integer', minimum: 1 },
        comentario: { type: 'string', minLength: 1 },
        estado: { enum: [...ESTADOS_TAREA] },
        mensajeAlCliente: MENSAJE_TICKET_JSON,
        previsualizar: ESQUEMA_PREVISUALIZAR,
      },
      required: ['tareaId', 'comentario'],
      additionalProperties: false,
    },
    outputSchema: conDefs({
      type: 'object',
      properties: {
        previsualizacion: { type: 'boolean' },
        comentario: {
          type: 'object',
          properties: { id: { type: ['integer', 'null'] }, yaExistia: { type: 'boolean' } },
          required: ['id', 'yaExistia'],
        },
        estado: ref('estadoTarea'),
        mensajeAlCliente: {
          anyOf: [
            {
              type: 'object',
              properties: { id: { type: ['integer', 'null'] }, ticketId: { type: 'integer' }, texto: { type: 'string' } },
              required: ['id', 'ticketId', 'texto'],
            },
            { type: 'null' },
          ],
        },
      },
      required: ['previsualizacion', 'comentario', 'estado', 'mensajeAlCliente'],
    }),
    annotations: ANOTACIONES_CAMBIO,
    entrada,

    async ejecutar(args, ctx) {
      // Todo lo que se puede validar sin la base corre antes de abrir la escritura: un estado
      // inválido no deja el comentario grabado (spec escritura-tareas).
      const estadoPedido = validarEstado(args.estado);
      validarMensajesTicket({ mensajeAlCliente: args.mensajeAlCliente });
      validarCaracteres({ comentario: args.comentario, mensajeAlCliente: args.mensajeAlCliente });

      const { previsualizacion, fila } = await ejecutarEscritura(acceso, ctx, args.previsualizar, async (sp) => {
        const avance = await registrarAvanceTarea(sp, {
          codAsignacion: args.tareaId,
          comentario: args.comentario,
          estado: estadoPedido,
          mensajeCliente: args.mensajeAlCliente,
        });
        if (!avance) throw new ErrorTool('ERROR_INTERNO', 'PROC_MCP_INS_AVANCE_TAREA no devolvió el resultado del avance.');
        return { fila: avance };
      });

      const yaExistia = fila.YA_EXISTIA === 1;
      const mensajeAlCliente =
        args.mensajeAlCliente === undefined || fila.COD_RECLAMO === null
          ? null
          : { id: previsualizacion ? null : fila.COD_MENSAJE_CLIENTE, ticketId: fila.COD_RECLAMO, texto: args.mensajeAlCliente };
      const datos: ResultadoAvanceTarea = {
        previsualizacion,
        // Un comentario que ya existía conserva su número aunque sea una previsualización: no lo creó el ensayo.
        comentario: { id: previsualizacion && !yaExistia ? null : fila.COD_MENSAJES_ASIGNACION, yaExistia },
        estado: fila.ESTADO_ASIGNACION.trim(),
        mensajeAlCliente,
      };
      return { datos, resumen: resumirAvance(datos, args.tareaId, estadoPedido) };
    },
  };
}

export const handler: HandlerCompleja = { crear: ({ deps }) => crearRegistrarAvanceTarea(deps) };
