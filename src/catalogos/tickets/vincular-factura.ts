import { z } from 'zod';
import type { DefinicionSinTextos } from '../../nucleo/definicion.js';
import type { DependenciasFunciones, HandlerCompleja } from '../../funciones/tipos.js';
import { ErrorTool } from '../../errores.js';
import { aFechaONull } from '../../mapeo/fecha.js';
import { aRefNombre, aTextoONull, type RefNombre } from '../../mapeo/valores.js';
import { ANOTACIONES_ALTA, conDefs, ref, refNullable, type ColaTicket, type ProximaAccionDe } from './comunes/esquemas-tickets.js';
import { campoPrevisualizar, ejecutarEscritura, ESQUEMA_PREVISUALIZAR } from './comunes/escritura.js';
import { vincularFacturaSp, type FilaFacturaTicket } from './comunes/sp-tickets.js';

/*
 * vincular_factura (design D11 de tickets-etapa-3-facturacion-metricas) sobre
 * 47-PROC_MCP_INS_FACTURA_TICKET, que valida la capacidad facturar, identifica la factura (con o sin
 * letra, solo facturas no anuladas) y delega en PROC_ASOCIAR_FACTURA_TICKET de JK3. Una factura de
 * otro cliente se vincula igual y la respuesta trae el aviso FACTURA_DE_OTRO_CLIENTE, también al
 * previsualizar. Si el número coincide con varias facturas: AMBIGUO con `detalle.candidatos`.
 */

const LARGO_FACTURA = { min: 5, max: 30 } as const;

const entrada = z
  .object({
    ticketId: z.number().int().min(1),
    factura: z
      .string()
      .trim()
      .min(LARGO_FACTURA.min, `El número de factura debe tener al menos ${LARGO_FACTURA.min} caracteres`)
      .max(LARGO_FACTURA.max, `El número de factura puede tener hasta ${LARGO_FACTURA.max} caracteres`),
    previsualizar: campoPrevisualizar,
  })
  .strict();

type Entrada = z.infer<typeof entrada>;

export const AVISO_OTRO_CLIENTE = 'FACTURA_DE_OTRO_CLIENTE';

export interface ResultadoVincularFactura {
  previsualizacion: boolean;
  ticket: {
    id: number;
    estado: string;
    resultado: string | null;
    resultadoAnterior: string | null;
    cola: ColaTicket | null;
    proximaAccionDe: ProximaAccionDe | null;
  };
  factura: { comprobante: string; cliente: RefNombre | null; fecha: string | null; importe: number | null };
  aviso: { codigo: typeof AVISO_OTRO_CLIENTE; clienteFactura: RefNombre | null; clienteTicket: RefNombre | null } | null;
}

export function mapearVinculo(f: FilaFacturaTicket, previsualizacion: boolean): ResultadoVincularFactura {
  const clienteFactura = aRefNombre(f.COD_CLIENTE_FACTURA, f.CLIENTE_FACTURA);
  return {
    previsualizacion,
    ticket: {
      id: f.COD_RECLAMO,
      estado: f.ESTADO.trim(),
      resultado: aTextoONull(f.RESULTADO_RECLAMO),
      resultadoAnterior: aTextoONull(f.RESULTADO_ANTERIOR),
      cola: aTextoONull(f.COLA) as ColaTicket | null,
      proximaAccionDe: aTextoONull(f.PROXIMA_ACCION_DE) as ProximaAccionDe | null,
    },
    factura: {
      comprobante: f.COMPROBANTE.trim(),
      cliente: clienteFactura,
      fecha: aFechaONull(f.FECHA_FACTURA),
      importe: f.IMPORTE === null ? null : Number(f.IMPORTE),
    },
    aviso: f.OTRO_CLIENTE === 1 ? { codigo: AVISO_OTRO_CLIENTE, clienteFactura, clienteTicket: aRefNombre(f.COD_CLIENTE_TICKET, f.CLIENTE_TICKET) } : null,
  };
}

const importeTexto = (importe: number | null) => (importe === null ? 'sin importe' : `importe ${importe.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);

export function resumirVinculo(r: ResultadoVincularFactura): string {
  const { ticket: t, factura: f } = r;
  const factura = `la factura ${f.comprobante} (${f.cliente?.nombre ?? 'sin cliente'}, ${f.fecha ?? 'sin fecha'}, ${importeTexto(f.importe)})`;
  const estado = `${t.estado}${t.resultado ? ` / ${t.resultado}` : ''}${t.cola ? ` (cola ${t.cola})` : ''}`;
  const aviso = r.aviso
    ? ` Atención: la factura es de ${r.aviso.clienteFactura?.nombre ?? 'otro cliente'} y el ticket de ${r.aviso.clienteTicket?.nombre ?? 'otro cliente'}; se vincula igual.`
    : '';
  if (r.previsualizacion) {
    return `Previsualización: al ticket #${t.id} se le vincularía ${factura} y quedaría ${estado}.${aviso} No se grabó nada: confirmá con la facturista antes de vincular.`;
  }
  return `Ticket #${t.id}: se vinculó ${factura}. Quedó ${estado}${t.resultadoAnterior ? `, antes ${t.resultadoAnterior}` : ''}.${aviso}`;
}

export function crearVincularFactura({ acceso }: DependenciasFunciones): DefinicionSinTextos<Entrada, ResultadoVincularFactura> {
  return {
    inputSchema: {
      type: 'object',
      properties: {
        ticketId: { type: 'integer', minimum: 1 },
        factura: { type: 'string', minLength: LARGO_FACTURA.min, maxLength: LARGO_FACTURA.max },
        previsualizar: ESQUEMA_PREVISUALIZAR,
      },
      required: ['ticketId', 'factura'],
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
            resultado: { type: ['string', 'null'], description: 'Resultado del ticket después de vincular (FACTURADO)' },
            resultadoAnterior: { type: ['string', 'null'], description: 'Resultado antes de vincular, por ejemplo PARA FACTURAR' },
            cola: { ...refNullable('cola'), description: 'Cola de trabajo después de vincular; null si no está en ninguna' },
            proximaAccionDe: { ...refNullable('proximaAccionDe'), description: 'null si el ticket quedó cerrado' },
          },
          required: ['id', 'estado', 'resultado', 'resultadoAnterior', 'cola', 'proximaAccionDe'],
        },
        factura: {
          type: 'object',
          properties: {
            comprobante: { type: 'string', description: 'Comprobante completo, con letra' },
            cliente: refNullable('refNombre'),
            fecha: refNullable('fecha'),
            importe: { type: ['number', 'null'] },
          },
          required: ['comprobante', 'cliente', 'fecha', 'importe'],
        },
        aviso: {
          anyOf: [
            {
              type: 'object',
              properties: {
                codigo: { const: AVISO_OTRO_CLIENTE },
                clienteFactura: refNullable('refNombre'),
                clienteTicket: refNullable('refNombre'),
              },
              required: ['codigo', 'clienteFactura', 'clienteTicket'],
            },
            { type: 'null' },
          ],
          description: 'Aviso si la factura es de otro cliente que el ticket: no bloquea la vinculación',
        },
      },
      required: ['previsualizacion', 'ticket', 'factura', 'aviso'],
    }),
    annotations: ANOTACIONES_ALTA,
    entrada,

    async ejecutar(args, ctx) {
      const { previsualizacion, fila } = await ejecutarEscritura(acceso, ctx, args.previsualizar, async (sp) => {
        const vinculo = await vincularFacturaSp(sp, { codReclamo: args.ticketId, factura: args.factura });
        if (!vinculo) throw new ErrorTool('ERROR_INTERNO', 'PROC_MCP_INS_FACTURA_TICKET no devolvió el ticket.');
        return { fila: vinculo };
      });
      const datos = mapearVinculo(fila, previsualizacion);
      return { datos, resumen: resumirVinculo(datos) };
    },
  };
}

export const handler: HandlerCompleja = { crear: ({ deps }) => crearVincularFactura(deps) };
