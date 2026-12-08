import type { FilaTarea, FilaTareaEscrita } from './sp-tickets.js';
import { aFechaHoraIso, aFechaHoraIsoONull, aFechaONull } from '../../../mapeo/fecha.js';
import { aBooleano, aPersona, aRefNombre, type Persona, type RefNombre } from '../../../mapeo/valores.js';

export interface Tarea {
  id: number;
  nombre: string;
  estado: string;
  prioridad: number | null;
  tipo: RefNombre | null;
  ticketId: number | null;
  desarrollador: Persona | null;
  responsable: Persona | null;
  horasEstimadas: number | null;
  fechaCompromiso: string | null;
  fechaFin: string | null;
  vencida: boolean;
  diasSinMovimiento: number;
  creadaEn: string;
  descripcion?: string | null;
}

/** Fila de PRV_MCP_TAREAS_BASE (12 y 14) → tarea del contrato: misma forma en buscar_tareas, obtener_tarea y el contexto. */
export function mapearTarea(fila: FilaTarea, zona: string, incluirDescripcion: boolean): Tarea {
  const tarea: Tarea = {
    id: fila.COD_ASIGNACION_JK3,
    nombre: fila.NOMBRE.trim(),
    estado: fila.ESTADO_ASIGNACION.trim(),
    prioridad: fila.PRIORIDAD,
    tipo: aRefNombre(fila.COD_TIPO_ASIGNACION_JK3, fila.TIPO_ASIGNACION),
    ticketId: fila.COD_RECLAMO,
    desarrollador: aPersona(fila.COD_DESARROLLADOR, fila.DESARROLLADOR),
    responsable: aPersona(fila.COD_DESARROLLADOR_RESP, fila.DESARROLLADOR_RESP),
    horasEstimadas: fila.HORAS_ESTIMADAS,
    fechaCompromiso: aFechaONull(fila.FECHA_COMPROMISO),
    fechaFin: aFechaHoraIsoONull(fila.FECHA_FIN, zona),
    vencida: aBooleano(fila.VENCIDA),
    diasSinMovimiento: fila.DIAS_SIN_MOVIMIENTO ?? 0,
    creadaEn: aFechaHoraIso(fila.FECHA_HORA_CREA, zona),
  };
  if (incluirDescripcion) tarea.descripcion = fila.DESCRIPCION?.trim() || null;
  return tarea;
}

/** Tarea de una escritura: completa, o solo número y estado si quedó fuera del alcance de lectura. */
export type TareaEscrita = (Omit<Tarea, 'id'> & { id: number | null }) | { id: number | null; estado: string };

/**
 * Fila de PROC_MCP_INS_TAREA / PROC_MCP_UPD_TAREA → tarea de la respuesta, con la descripción.
 * `sinId`: previsualización de un alta, el número del ensayo se descarta (design D14).
 */
export function mapearTareaEscrita(fila: FilaTareaEscrita, zona: string, sinId = false): TareaEscrita {
  const id = sinId ? null : fila.COD_ASIGNACION_JK3;
  if (fila.NOMBRE === null) return { id, estado: fila.ESTADO_ASIGNACION.trim() };
  return { ...mapearTarea({ ...fila, NOMBRE: fila.NOMBRE, TOTAL: 1 }, zona, true), id };
}

/** "1 agenda" / "3 agendas". */
export function plural(cantidad: number, singular: string, pluralTexto = `${singular}s`): string {
  return `${cantidad} ${cantidad === 1 ? singular : pluralTexto}`;
}

/** "mostrando 21–40" para resúmenes de listados. */
export function rango(desplazamiento: number, cantidad: number): string {
  return cantidad === 0 ? 'ninguno en esta página' : `mostrando ${desplazamiento + 1}–${desplazamiento + cantidad}`;
}

/** Minutos → horas con dos decimales. */
export const aHoras = (minutos: number): number => Math.round((minutos / 60) * 100) / 100;

/** Porcentaje con un decimal; null si la base es 0. */
export const porcentaje = (parte: number, total: number): number | null => (total > 0 ? Math.round((parte / total) * 1000) / 10 : null);

/** Valor decimal que llega de la base (NUMERIC como número o texto) con un decimal; NULL → null. */
export const aDecimal1 = (valor: number | string | null | undefined): number | null =>
  valor === null || valor === undefined ? null : Math.round(Number(valor) * 10) / 10;
