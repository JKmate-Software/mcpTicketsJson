import { ErrorTool } from '../../../errores.js';

/*
 * Período de las lecturas agregadas de la etapa 3 (design D12 de tickets-etapa-3-facturacion-metricas):
 * resumir_horas, metricas_tareas y metricas_tickets. Sin `desde` ni `hasta` se usa el mes en curso
 * en la zona horaria del MCP (o el mes en curso y los dos anteriores en metricas_tickets por mes), y
 * la respuesta lo informa en `periodo`.
 */

export interface Periodo {
  desde: string;
  hasta: string;
}

export interface PeriodoResuelto extends Periodo {
  /** true si no se indicó ningún extremo y se usó el período por defecto. */
  porDefecto: boolean;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Fecha `AAAA-MM-DD` de un instante en una zona horaria IANA. */
export function fechaEnZona(instante: Date, zona: string): string {
  const partes = new Intl.DateTimeFormat('en-CA', { timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(instante);
  const valor = (tipo: string) => partes.find((p) => p.type === tipo)?.value ?? '';
  return `${valor('year')}-${valor('month')}-${valor('day')}`;
}

/** Último día del mes (`mes` 1..12). */
function ultimoDia(anio: number, mes: number): number {
  return new Date(Date.UTC(anio, mes, 0)).getUTCDate();
}

/** El mes que contiene `hoy` (`AAAA-MM-DD`), corrido `mesesAtras` meses hacia atrás. */
function mes(hoy: string, mesesAtras: number): { anio: number; mes: number } {
  const [a, m] = hoy.split('-').map(Number) as [number, number];
  const indice = a * 12 + (m - 1) - mesesAtras;
  return { anio: Math.floor(indice / 12), mes: (indice % 12) + 1 };
}

/** Del primer día de hace `mesesAtras` meses al último día del mes en curso. */
export function mesesHastaHoy(hoy: string, mesesAtras = 0): Periodo {
  const inicio = mes(hoy, mesesAtras);
  const fin = mes(hoy, 0);
  return {
    desde: `${inicio.anio}-${pad(inicio.mes)}-01`,
    hasta: `${fin.anio}-${pad(fin.mes)}-${pad(ultimoDia(fin.anio, fin.mes))}`,
  };
}

/**
 * Resuelve el período pedido. Sin extremos: el mes en curso (más `mesesAtras` meses anteriores).
 * Con un solo extremo, el otro queda abierto hacia ese lado del mes en curso: sin `hasta`, hasta
 * fin del mes en curso; sin `desde`, desde el primer día del mes de `hasta`. `desde` posterior a
 * `hasta` responde PARAMETRO_INVALIDO.
 */
export function resolverPeriodo(
  pedido: { desde?: string | undefined; hasta?: string | undefined },
  zona: string,
  opciones: { mesesAtras?: number; ahora?: Date } = {},
): PeriodoResuelto {
  const hoy = fechaEnZona(opciones.ahora ?? new Date(), zona);
  const porDefecto = mesesHastaHoy(hoy, opciones.mesesAtras ?? 0);
  if (!pedido.desde && !pedido.hasta) return { ...porDefecto, porDefecto: true };
  const hasta = pedido.hasta ?? porDefecto.hasta;
  const desde = pedido.desde ?? `${hasta.slice(0, 7)}-01`;
  if (desde > hasta) {
    throw new ErrorTool('PARAMETRO_INVALIDO', `El período es inválido: desde (${desde}) es posterior a hasta (${hasta}).`);
  }
  return { desde, hasta, porDefecto: false };
}
