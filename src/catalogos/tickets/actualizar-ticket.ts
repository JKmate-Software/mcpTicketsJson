import { z } from 'zod';
import type { DefinicionSinTextos } from '../../nucleo/definicion.js';
import type { DependenciasFunciones, HandlerCompleja } from '../../funciones/tipos.js';
import { ErrorTool } from '../../errores.js';
import { aPersona, aTextoONull, type Persona, type RefNombre } from '../../mapeo/valores.js';
import {
  ANOTACIONES_CAMBIO,
  conDefs,
  PERSONA_NOMBRE_O_YO_JSON,
  personaNombreOYoZod,
  ref,
  refNullable,
  type ColaTicket,
  type ProximaAccionDe,
} from './comunes/esquemas-tickets.js';
import { campoPrevisualizar, ejecutarEscritura, ESQUEMA_PREVISUALIZAR, MENSAJE_TICKET_JSON, validarCaracteres, validarMensajesTicket } from './comunes/escritura.js';
import { ejecutarLectura } from './comunes/lectura.js';
import { resolverOpcional } from './comunes/resolver.js';
import { actualizarTicket } from './comunes/sp-tickets.js';
import { UMBRAL_PRESUP_DIAS_DEFECTO } from './buscar-tickets.js';

/*
 * actualizar_ticket: mensaje visible para el cliente y nota interna (etapa 1, design D9), y desde la
 * etapa 2 también próxima acción, asignación y cierre (design D3 de tickets-etapa-2-administradora).
 * Los nombres se resuelven en una transacción de lectura ANTES de la escritura: un AMBIGUO o un
 * NO_ENCONTRADO no graba nada, tampoco el mensaje ni la nota de la misma llamada. Las reglas de
 * negocio (capacidad gestionarTicket, solo operadores, próximas acciones válidas, ticket ya
 * cerrado) las valida PROC_MCP_UPD_TICKET.
 */

const entrada = z
  .object({
    ticketId: z.number().int().min(1),
    // Vacíos, largo y "al menos uno" se validan en `ejecutar`, para que el error lo diga en el mensaje.
    mensajeAlCliente: z.string().optional(),
    notaInterna: z.string().optional(),
    proximaAccion: z.union([z.number().int().positive(), z.string().trim().min(2, 'La próxima acción debe tener al menos 2 caracteres')]).optional(),
    asignarA: personaNombreOYoZod.optional(),
    cerrar: z.object({ motivo: z.string(), cancelado: z.boolean().default(false) }).strict().optional(),
    previsualizar: campoPrevisualizar,
  })
  .strict();

type Entrada = z.infer<typeof entrada>;

export interface ResultadoActualizarTicket {
  previsualizacion: boolean;
  ticket: {
    id: number;
    estado: string;
    resultado: string | null;
    asignadoA: Persona | null;
    /** Etapa 2: cola de trabajo y quién tiene la próxima acción después de grabar. */
    cola: ColaTicket | null;
    proximaAccionDe: ProximaAccionDe | null;
  };
  /** null si no se pidió, o en una previsualización (el ensayo se descarta). */
  mensajeAlClienteId: number | null;
  notaInternaId: number | null;
  /** Texto exacto que recibe (o recibiría) el ticket; null si no se pidió (spec contrato-tools, previsualización). */
  mensajeAlCliente: string | null;
  notaInterna: string | null;
  /** Próxima acción pedida, ya resuelta; null si no se pidió. */
  proximaAccion: RefNombre | null;
  /** Persona a la que se pidió asignar, ya resuelta; null si no se pidió. */
  asignarA: RefNombre | null;
  /** Cierre pedido; null si no se pidió. */
  cierre: { motivo: string; cancelado: boolean } | null;
}

/** Cómo quedó un ticket cerrado: cancelado, para facturar o finalizado. */
function comoQuedo(t: ResultadoActualizarTicket['ticket']): string {
  if (t.cola === 'cancelados') return 'cancelado';
  if (t.cola === 'paraFacturar') return 'cerrado y para facturar';
  return 'finalizado';
}

function cambiosPedidos(r: ResultadoActualizarTicket): string[] {
  return [
    r.proximaAccion ? `la próxima acción ${r.proximaAccion.nombre}` : '',
    r.asignarA ? `la asignación a ${r.asignarA.nombre}` : '',
    r.mensajeAlCliente !== null ? 'un mensaje visible para el cliente' : '',
    r.notaInterna !== null ? 'una nota interna' : '',
    r.cierre ? (r.cierre.cancelado ? 'la cancelación' : 'el cierre') : '',
  ].filter(Boolean);
}

const enumerar = (partes: string[]) => (partes.length <= 1 ? partes.join('') : `${partes.slice(0, -1).join(', ')} y ${partes.at(-1)}`);

export function resumirActualizacion(r: ResultadoActualizarTicket): string {
  const t = r.ticket;
  const que = enumerar(cambiosPedidos(r));
  const estado = `${t.estado}${t.resultado ? ` / ${t.resultado}` : ''}`;
  const extras = [t.cola ? `cola ${t.cola}` : '', t.proximaAccionDe ? `próxima acción de ${t.proximaAccionDe}` : '', t.asignadoA ? `asignado a ${t.asignadoA.nombre}` : '']
    .filter(Boolean)
    .join(', ');
  const situacion = `${estado}${extras ? ` (${extras})` : ''}`;
  if (r.previsualizacion) {
    const textos = [
      r.mensajeAlCliente !== null ? `mensaje al cliente: "${r.mensajeAlCliente}"` : '',
      r.notaInterna !== null ? `nota interna: "${r.notaInterna}"` : '',
      r.cierre ? `motivo de ${r.cierre.cancelado ? 'cancelación' : 'cierre'}: "${r.cierre.motivo}"` : '',
    ].filter(Boolean);
    const cierre = r.cierre ? ` y quedaría ${comoQuedo(t)}` : '';
    const detalle = textos.length ? ` ${textos.join('; ')}.` : '';
    return `Previsualización: el ticket #${t.id} recibiría ${que}${cierre}. Quedaría ${situacion}.${detalle} No se grabó nada.`;
  }
  const ids = [r.mensajeAlClienteId !== null ? `mensaje #${r.mensajeAlClienteId}` : '', r.notaInternaId !== null ? `nota #${r.notaInternaId}` : ''].filter(Boolean).join(', ');
  const cierre = r.cierre ? ` El ticket quedó ${comoQuedo(t)}.` : '';
  return `Ticket #${t.id}: se grabó ${que}${ids ? ` (${ids})` : ''}.${cierre} Estado: ${situacion}.`;
}

export function crearActualizarTicket({ acceso, presupSinRespuestaDias }: DependenciasFunciones): DefinicionSinTextos<Entrada, ResultadoActualizarTicket> {
  const umbralPresupDias = presupSinRespuestaDias ?? UMBRAL_PRESUP_DIAS_DEFECTO;
  return {
    inputSchema: {
      type: 'object',
      properties: {
        ticketId: { type: 'integer', minimum: 1 },
        mensajeAlCliente: MENSAJE_TICKET_JSON,
        notaInterna: MENSAJE_TICKET_JSON,
        proximaAccion: { anyOf: [{ type: 'integer', minimum: 1 }, { type: 'string', minLength: 2 }] },
        asignarA: PERSONA_NOMBRE_O_YO_JSON,
        cerrar: {
          type: 'object',
          properties: {
            motivo: MENSAJE_TICKET_JSON,
            cancelado: { type: 'boolean', default: false },
          },
          required: ['motivo'],
          additionalProperties: false,
        },
        previsualizar: ESQUEMA_PREVISUALIZAR,
      },
      required: ['ticketId'],
      additionalProperties: false,
    },
    outputSchema: conDefs({
      type: 'object',
      properties: {
        previsualizacion: { type: 'boolean' },
        ticket: {
          type: 'object',
          properties: {
            id: { type: 'integer' },
            estado: ref('estadoTicket'),
            resultado: { type: ['string', 'null'], description: 'Próxima acción (resultado) del ticket después de grabar' },
            asignadoA: refNullable('persona'),
            cola: { ...refNullable('cola'), description: 'Cola de trabajo después de grabar; null si no está en ninguna' },
            proximaAccionDe: { ...refNullable('proximaAccionDe'), description: 'null si el ticket quedó cerrado' },
          },
          required: ['id', 'estado', 'resultado', 'asignadoA', 'cola', 'proximaAccionDe'],
        },
        mensajeAlClienteId: { type: ['integer', 'null'] },
        notaInternaId: { type: ['integer', 'null'] },
        mensajeAlCliente: { type: ['string', 'null'] },
        notaInterna: { type: ['string', 'null'] },
        proximaAccion: { ...refNullable('refNombre'), description: 'Próxima acción pedida, resuelta por nombre; null si no se pidió' },
        asignarA: { ...refNullable('refNombre'), description: 'Persona a la que se pidió asignar, resuelta por nombre; null si no se pidió' },
        cierre: {
          anyOf: [
            {
              type: 'object',
              properties: { motivo: { type: 'string' }, cancelado: { type: 'boolean' } },
              required: ['motivo', 'cancelado'],
            },
            { type: 'null' },
          ],
          description: 'Cierre pedido, con su motivo; null si no se pidió',
        },
      },
      required: [
        'previsualizacion',
        'ticket',
        'mensajeAlClienteId',
        'notaInternaId',
        'mensajeAlCliente',
        'notaInterna',
        'proximaAccion',
        'asignarA',
        'cierre',
      ],
    }),
    annotations: ANOTACIONES_CAMBIO,
    entrada,

    async ejecutar(args, ctx) {
      const motivo = args.cerrar?.motivo;
      if (args.mensajeAlCliente === undefined && args.notaInterna === undefined && args.proximaAccion === undefined && args.asignarA === undefined && !args.cerrar) {
        throw new ErrorTool('PARAMETRO_INVALIDO', 'No hay nada para grabar: indicá mensajeAlCliente, notaInterna, proximaAccion, asignarA o cerrar.');
      }
      if (args.cerrar && args.proximaAccion !== undefined) {
        throw new ErrorTool('PARAMETRO_INVALIDO', 'No se puede cambiar la próxima acción y cerrar en la misma llamada: cerrar ya decide el resultado del ticket.');
      }
      const textos = { mensajeAlCliente: args.mensajeAlCliente, notaInterna: args.notaInterna, 'cerrar.motivo': motivo };
      validarMensajesTicket(textos);
      validarCaracteres(textos);

      const nombres =
        args.proximaAccion === undefined && args.asignarA === undefined
          ? { proximaAccion: undefined, asignarA: undefined }
          : await ejecutarLectura(acceso, ctx, async (sp) => ({
              proximaAccion: await resolverOpcional(sp, ctx.sesion, 'proximaAccion', args.proximaAccion),
              asignarA: await resolverOpcional(sp, ctx.sesion, 'persona', args.asignarA),
            }));

      const { previsualizacion, fila } = await ejecutarEscritura(acceso, ctx, args.previsualizar, async (sp) => {
        const actualizado = await actualizarTicket(sp, {
          codReclamo: args.ticketId,
          mensajeCliente: args.mensajeAlCliente,
          notaInterna: args.notaInterna,
          codResultadoNuevo: nombres.proximaAccion?.id,
          codUsuarioAsignar: nombres.asignarA?.id,
          motivoCierre: motivo,
          cancelar: args.cerrar?.cancelado,
          umbralPresupDias,
        });
        if (!actualizado) throw new ErrorTool('ERROR_INTERNO', 'PROC_MCP_UPD_TICKET no devolvió el ticket.');
        return { fila: actualizado };
      });

      const datos: ResultadoActualizarTicket = {
        previsualizacion,
        ticket: {
          id: fila.COD_RECLAMO,
          estado: fila.ESTADO.trim(),
          resultado: aTextoONull(fila.RESULTADO_RECLAMO),
          asignadoA: aPersona(fila.COD_USUARIO_ASIG, fila.USUARIO_ASIG),
          cola: aTextoONull(fila.COLA ?? null) as ColaTicket | null,
          proximaAccionDe: aTextoONull(fila.PROXIMA_ACCION_DE ?? null) as ProximaAccionDe | null,
        },
        mensajeAlClienteId: previsualizacion ? null : fila.COD_MENSAJE_CLIENTE,
        notaInternaId: previsualizacion ? null : fila.COD_NOTA_INTERNA,
        mensajeAlCliente: args.mensajeAlCliente ?? null,
        notaInterna: args.notaInterna ?? null,
        proximaAccion: nombres.proximaAccion ?? null,
        asignarA: nombres.asignarA ?? null,
        cierre: args.cerrar ? { motivo: args.cerrar.motivo, cancelado: args.cerrar.cancelado } : null,
      };
      return { datos, resumen: resumirActualizacion(datos) };
    },
  };
}

export const handler: HandlerCompleja = { crear: ({ deps }) => crearActualizarTicket(deps) };
