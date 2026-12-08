import { z } from 'zod';
import type { DefinicionSinTextos } from '../../nucleo/definicion.js';
import type { DependenciasFunciones, HandlerCompleja } from '../../funciones/tipos.js';
import { ErrorTool } from '../../errores.js';
import { aTextoONull, type RefNombre } from '../../mapeo/valores.js';
import { ANOTACIONES_ALTA, conDefs, ref, SISTEMAS } from './comunes/esquemas-tickets.js';
import { campoPrevisualizar, ejecutarEscritura, ESQUEMA_PREVISUALIZAR, MENSAJE_TICKET_JSON, validarCaracteres, validarMensajesTicket } from './comunes/escritura.js';
import { ejecutarLectura } from './comunes/lectura.js';
import { resolver } from './comunes/resolver.js';
import { insertarTicket } from './comunes/sp-tickets.js';

/*
 * crear_ticket (design D9): delega en PROC_MCP_INS_TICKET con los valores de la página de tickets.
 * El cliente por nombre se resuelve antes de abrir la escritura (design D4). Sin cliente, el SP usa
 * la empresa del usuario de cliente y rechaza a internos y desarrolladores de cliente.
 */

const MAX_TITULO = 100;

const entrada = z
  .object({
    titulo: z.string().trim().min(1, 'Falta el título del ticket').max(MAX_TITULO, `El título tiene un máximo de ${MAX_TITULO} caracteres`),
    // Vacío y largo se validan en `ejecutar`, para que el error diga el máximo en el mensaje.
    pedido: z.string(),
    cliente: z.union([z.number().int().positive(), z.string().trim().min(2, 'El nombre del cliente debe tener al menos 2 caracteres')]).optional(),
    sistema: z.enum(SISTEMAS).optional(),
    previsualizar: campoPrevisualizar,
  })
  .strict();

type Entrada = z.infer<typeof entrada>;

export interface ResultadoCrearTicket {
  previsualizacion: boolean;
  /** `id` null en una previsualización: el número del ensayo se descarta (design D14). */
  ticket: { id: number | null; titulo: string; estado: string; resultado: string | null; cliente: RefNombre };
}

export function resumirAltaTicket({ previsualizacion, ticket }: ResultadoCrearTicket): string {
  const estado = `${ticket.estado}${ticket.resultado ? ` / ${ticket.resultado}` : ''}`;
  if (previsualizacion) return `Previsualización: se crearía el ticket "${ticket.titulo}" para ${ticket.cliente.nombre}, en ${estado}. No se grabó nada.`;
  return `Ticket #${ticket.id} "${ticket.titulo}" creado para ${ticket.cliente.nombre}, en ${estado}.`;
}

export function crearCrearTicket({ acceso }: DependenciasFunciones): DefinicionSinTextos<Entrada, ResultadoCrearTicket> {
  return {
    inputSchema: {
      type: 'object',
      properties: {
        titulo: { type: 'string', minLength: 1, maxLength: MAX_TITULO },
        pedido: MENSAJE_TICKET_JSON,
        cliente: { anyOf: [{ type: 'integer', minimum: 1 }, { type: 'string', minLength: 2 }] },
        sistema: { enum: [...SISTEMAS] },
        previsualizar: ESQUEMA_PREVISUALIZAR,
      },
      required: ['titulo', 'pedido'],
      additionalProperties: false,
    },
    outputSchema: conDefs({
      type: 'object',
      properties: {
        previsualizacion: { type: 'boolean' },
        ticket: {
          type: 'object',
          properties: {
            id: { type: ['integer', 'null'], description: 'Número del ticket; null en la previsualización' },
            titulo: { type: 'string' },
            estado: ref('estadoTicket'),
            resultado: { type: ['string', 'null'] },
            cliente: ref('refNombre'),
          },
          required: ['id', 'titulo', 'estado', 'resultado', 'cliente'],
        },
      },
      required: ['previsualizacion', 'ticket'],
    }),
    annotations: ANOTACIONES_ALTA,
    entrada,

    async ejecutar(args, ctx) {
      validarMensajesTicket({ pedido: args.pedido });
      validarCaracteres({ titulo: args.titulo, pedido: args.pedido });
      // Un cliente fuera del alcance no aparece al resolver: NO_ENCONTRADO sin abrir la escritura.
      const cliente = args.cliente === undefined ? undefined : await ejecutarLectura(acceso, ctx, (sp) => resolver(sp, ctx.sesion, 'cliente', args.cliente!));

      const { previsualizacion, fila } = await ejecutarEscritura(acceso, ctx, args.previsualizar, async (sp) => {
        const creado = await insertarTicket(sp, { codCliente: cliente?.id, titulo: args.titulo, pedido: args.pedido, sistema: args.sistema });
        // Sin fila, rollback: no se deja un ticket sin poder informar su número.
        if (!creado) throw new ErrorTool('ERROR_INTERNO', 'PROC_MCP_INS_TICKET no devolvió el ticket creado.');
        return { fila: creado };
      });

      const datos: ResultadoCrearTicket = {
        previsualizacion,
        ticket: {
          id: previsualizacion ? null : fila.COD_RECLAMO,
          titulo: aTextoONull(fila.TITULO) ?? args.titulo,
          estado: fila.ESTADO.trim(),
          resultado: aTextoONull(fila.RESULTADO_RECLAMO),
          cliente: { id: fila.COD_CLIENTE, nombre: aTextoONull(fila.CLIENTE) ?? cliente?.nombre ?? String(fila.COD_CLIENTE) },
        },
      };
      return { datos, resumen: resumirAltaTicket(datos) };
    },
  };
}

export const handler: HandlerCompleja = { crear: ({ deps }) => crearCrearTicket(deps) };
