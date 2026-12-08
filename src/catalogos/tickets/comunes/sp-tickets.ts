import { ErrorTool, type CodigoError } from '../../../errores.js';
import type { EjecutarSp, Fila, ValorParametro } from '../../../db/firebird.js';
import { aFechaONull } from '../../../mapeo/fecha.js';

/*
 * Wrappers tipados de los SP públicos de tickets. Cada uno arma los parámetros en el orden de la
 * firma, aplica el contrato RESULTADO/MENSAJE_ERROR/COD_ERROR/ENTIDAD (design D2 de
 * tickets-etapa-1-desarrollador-cliente) y devuelve filas tipadas sin esas columnas. Fechas de
 * parámetro: 'AAAA-MM-DD'. Fechas de resultado: "reloj" (Date).
 */

/**
 * Códigos estables que devuelve un `PROC_MCP_*` en `COD_ERROR` (design D2). NO_AUTORIZADO: la sesión
 * no tiene un usuario válido (PRV_MCP_SESION sin fila: usuario inexistente o dado de baja, D1).
 */
export const CODIGOS_ERROR_BASE = ['NO_ENCONTRADO', 'SIN_ACCESO', 'SOLO_LECTURA', 'INVALIDO', 'AMBIGUO', 'NO_AUTORIZADO'] as const;
type CodigoErrorBase = (typeof CODIGOS_ERROR_BASE)[number];

const CODIGO_TOOL: Record<CodigoErrorBase, CodigoError> = {
  NO_ENCONTRADO: 'NO_ENCONTRADO',
  SIN_ACCESO: 'SIN_ACCESO',
  SOLO_LECTURA: 'SOLO_LECTURA',
  INVALIDO: 'PARAMETRO_INVALIDO',
  AMBIGUO: 'AMBIGUO',
  NO_AUTORIZADO: 'NO_AUTORIZADO',
};

const esCodigoBase = (valor: string): valor is CodigoErrorBase => (CODIGOS_ERROR_BASE as readonly string[]).includes(valor);

/**
 * Contrato de los selectables (design D2): 1 fila con RESULTADO = 0 es un error, con su código
 * estable en COD_ERROR (y ENTIDAD si es NO_ENCONTRADO); si no, cada fila trae RESULTADO = 1. Cero
 * filas = sin datos. El código sale siempre de COD_ERROR, nunca del texto del mensaje; un
 * RESULTADO = 0 sin código reconocible es un PARAMETRO_INVALIDO.
 */
export function aplicarContrato<T>(nombreSp: string, filas: Fila[]): T[] {
  const primera = filas[0];
  if (primera && primera.RESULTADO === 0) {
    const mensaje = String(primera.MENSAJE_ERROR ?? '').trim() || `Parámetros inválidos para ${nombreSp}`;
    const codBase = String(primera.COD_ERROR ?? '').trim().toUpperCase();
    const codigo = esCodigoBase(codBase) ? CODIGO_TOOL[codBase] : 'PARAMETRO_INVALIDO';
    const entidad = String(primera.ENTIDAD ?? '').trim().toLowerCase();
    throw new ErrorTool(codigo, mensaje, codigo === 'NO_ENCONTRADO' && entidad ? { entidad } : undefined);
  }
  return filas.map((fila) => {
    const { RESULTADO: _r, MENSAJE_ERROR: _m, COD_ERROR: _c, ENTIDAD: _e, ...resto } = fila;
    return resto as T;
  });
}

/** Excepción de la barrera MCP de los SP de negocio de JK3 (`PROC_VALIDA_ACCESO_MCP`, `FN_MCP_ACCESO_*`). */
const EXCEPCION_SIN_ACCESO = 'EXC_MCP_SIN_ACCESO';
/** gdscode de una excepción de usuario (`exception N`): el nombre llega en el vector de estado. */
const GDS_EXCEPCION = 335544517;

/**
 * Traduce un error de la base: la excepción `EXC_MCP_SIN_ACCESO` (reconocida por su NOMBRE, que
 * node-firebird incluye en el mensaje junto al número, nunca por su texto libre) pasa a SIN_ACCESO.
 * El texto de la excepción se usa como mensaje sin el número ni la línea del procedure. El resto
 * sigue igual.
 */
export function traducirExcepcion(error: unknown): unknown {
  if (error instanceof ErrorTool || !(error instanceof Error)) return error;
  const e = error as Error & { gdscode?: unknown; gdsparams?: unknown };
  const partes = e.message.split(/,\s*/);
  const indice = partes.findIndex((p) => p.trim().toUpperCase() === EXCEPCION_SIN_ACCESO);
  const enParametros = Array.isArray(e.gdsparams) && e.gdsparams.some((p) => String(p).trim().toUpperCase() === EXCEPCION_SIN_ACCESO);
  if (indice < 0 && !(e.gdscode === GDS_EXCEPCION && enParametros)) return error;
  const texto = indice >= 0 ? partes.slice(indice + 1).filter((p) => !/^At (procedure|function|trigger|block)\b|^(line|col):/i.test(p.trim())).join(', ').trim() : '';
  return new ErrorTool('SIN_ACCESO', texto || 'No tenés acceso a ese dato o a esa acción.');
}

const bandera = (valor: boolean | undefined, porDefecto: boolean): number => ((valor ?? porDefecto) ? 1 : 0);
const csv = (valores: readonly string[] | undefined): string | null => (valores?.length ? valores.join(',') : null);
const opcional = <T extends ValorParametro>(valor: T | undefined): T | null => valor ?? null;

export async function llamar<T>(sp: EjecutarSp, nombre: string, parametros: ValorParametro[]): Promise<T[]> {
  let filas: Fila[];
  try {
    filas = await sp(nombre, parametros);
  } catch (error) {
    throw traducirExcepcion(error);
  }
  return aplicarContrato<T>(nombre, filas);
}

// ---------------------------------------------------------------- tickets

export interface FilaTicket {
  COD_RECLAMO: number;
  TITULO: string;
  ESTADO: string;
  COD_RESULTADO_RECLAMO: number | null;
  RESULTADO_RECLAMO: string | null;
  PRIORIDAD: string;
  TIPO_SISTEMA: string | null;
  COD_PROCESO_SISTEMA: number | null;
  PROCESO_SISTEMA: string | null;
  COD_CLIENTE: number;
  CLIENTE: string | null;
  CONTACTO: string | null;
  COD_USUARIO_ASIG: number | null;
  USUARIO_ASIG: string | null;
  FECHA_CREACION: Date;
  FECHA_ULTIMO_CAMBIO: Date;
  DIAS_SIN_MOVIMIENTO: number | null;
  PEDIDO_NORMALIZADO: string | null;
}

/** 06-PROC_MCP_GET_TICKET: NO_ENCONTRADO / SIN_ACCESO llegan como error del contrato. */
export async function obtenerTicket(sp: EjecutarSp, codReclamo: number): Promise<FilaTicket | null> {
  const filas = await llamar<FilaTicket>(sp, 'PROC_MCP_GET_TICKET', [codReclamo]);
  return filas[0] ?? null;
}

export interface FilaHistorial {
  TOTAL: number;
  COD_MENSAJE_CLIENTE: number;
  FECHA_HORA: Date;
  TIPO_HITO: string;
  TEXTO_HITO: string | null;
  RESULTADO_RECLAMO: string | null;
  COD_USUARIO: number | null;
  USUARIO: string | null;
  COD_USUARIO_DESTINO: number | null;
  USUARIO_DESTINO: string | null;
  MENSAJE: string | null;
  ES_MENSAJE_CLIENTE: number | null;
  VISIBLE_CLIENTE: number | null;
  ADJUNTOS: number | null;
  COD_MENSAJE_RESPUESTA: number | null;
}

/** 07-PROC_MCP_LIST_HIST_TICKET: la visibilidad la decide el SP según el perfil de la sesión. */
export async function listarHistorial(sp: EjecutarSp, p: { codReclamo: number; limite: number }): Promise<FilaHistorial[]> {
  return llamar<FilaHistorial>(sp, 'PROC_MCP_LIST_HIST_TICKET', [p.codReclamo, p.limite]);
}

/** Filtros compartidos por 10-PROC_MCP_LIST_TICKETS y 11-PROC_MCP_RES_TICKETS (personas y cliente ya resueltos a código). */
export interface FiltrosTickets {
  estados?: readonly string[];
  soloAbiertos?: boolean;
  prioridades?: readonly string[];
  sistema?: string;
  codUsuarioAsignado?: number;
  agendadoA?: number;
  codCliente?: number;
  diasSinMovimiento?: number;
  creadoDesde?: string;
  creadoHasta?: string;
  texto?: string;
  buscarEnMensajes?: boolean;
  /** Claves de cola (etapa 2): con colas, el SP ignora soloAbiertos. */
  colas?: readonly string[];
  proximaAccionDe?: 'equipo' | 'cliente';
  /** Días del umbral de presupuestoSinRespuesta (MCP_PRESUP_SIN_RESPUESTA_DIAS). */
  umbralPresupDias?: number;
}

function parametrosFiltros(f: FiltrosTickets): ValorParametro[] {
  return [
    csv(f.estados),
    bandera(f.soloAbiertos, true),
    csv(f.prioridades),
    opcional(f.sistema),
    opcional(f.codUsuarioAsignado),
    opcional(f.agendadoA),
    opcional(f.codCliente),
    opcional(f.diasSinMovimiento),
    opcional(f.creadoDesde),
    opcional(f.creadoHasta),
    opcional(f.texto),
    bandera(f.buscarEnMensajes, false),
  ];
}

/** Parámetros de la etapa 2, al final de la firma de PROC_MCP_LIST_TICKETS y PROC_MCP_RES_TICKETS (P_COLAS, P_PROXIMA_ACCION_DE, P_UMBRAL_PRESUP_DIAS). */
function parametrosColas(f: FiltrosTickets): ValorParametro[] {
  return [csv(f.colas), opcional(f.proximaAccionDe), opcional(f.umbralPresupDias)];
}

export interface FilaListadoTicket {
  TOTAL: number;
  COD_RECLAMO: number;
  TITULO: string;
  ESTADO: string;
  COD_RESULTADO_RECLAMO: number | null;
  RESULTADO_RECLAMO: string | null;
  PRIORIDAD: string;
  TIPO_SISTEMA: string | null;
  COD_CLIENTE: number;
  CLIENTE: string | null;
  COD_USUARIO_ASIG: number | null;
  USUARIO_ASIG: string | null;
  FECHA_CREACION: Date;
  FECHA_ULTIMO_CAMBIO: Date;
  DIAS_SIN_MOVIMIENTO: number | null;
  AGENDA_FECHA: Date | null;
  AGENDA_COD_USUARIO: number | null;
  AGENDA_USUARIO: string | null;
  ESTADO_PRESUPUESTO: 'PENDIENTE' | 'APROBADO' | 'RECHAZADO' | null;
  COLA: string | null;
  PROXIMA_ACCION_DE: string | null;
}

export type OrdenTickets = 'actualizacion' | 'creacion' | 'agenda';

export async function listarTickets(
  sp: EjecutarSp,
  p: FiltrosTickets & { orden: OrdenTickets; limite: number; desplazamiento: number },
): Promise<FilaListadoTicket[]> {
  return llamar<FilaListadoTicket>(sp, 'PROC_MCP_LIST_TICKETS', [
    ...parametrosFiltros(p),
    p.orden,
    p.limite,
    p.desplazamiento,
    ...parametrosColas(p),
  ]);
}

export type DimensionResumen = 'ESTADO' | 'PRIORIDAD' | 'SISTEMA' | 'CLIENTE' | 'ASIGNADO' | 'COLA' | 'PROXIMA_ACCION_DE';

/**
 * Fila de PROC_MCP_RES_TICKETS (db/procedimientos/30). FILA = 'GRUPO': un valor de la dimensión con su CANTIDAD (y
 * ANTIGUEDAD_PROMEDIO para COLA y PROXIMA_ACCION_DE). FILA = 'ANTIGUO' (solo COLA): uno de los 3
 * tickets más antiguos de la cola CLAVE, a continuación de su grupo, con CANTIDAD null.
 */
export interface FilaResumen {
  TOTAL: number;
  CLAVE_ID: number | null;
  CLAVE: string | null;
  CANTIDAD: number | null;
  FILA?: string | null;
  ANTIGUEDAD_PROMEDIO?: number | null;
  COD_RECLAMO?: number | null;
  TITULO?: string | null;
  COD_CLIENTE?: number | null;
  CLIENTE?: string | null;
  COD_USUARIO_ASIG?: number | null;
  USUARIO_ASIG?: string | null;
  ANTIGUEDAD?: number | null;
}

export async function resumirTickets(
  sp: EjecutarSp,
  dimension: DimensionResumen,
  filtros: FiltrosTickets,
): Promise<FilaResumen[]> {
  return llamar<FilaResumen>(sp, 'PROC_MCP_RES_TICKETS', [dimension, ...parametrosFiltros(filtros), ...parametrosColas(filtros)]);
}

/** Separa las filas GRUPO de las ANTIGUO (las de la etapa 1 no traen FILA: son todas grupos). */
export function separarFilasResumen(filas: FilaResumen[]): { grupos: FilaResumen[]; antiguos: FilaResumen[] } {
  return {
    grupos: filas.filter((f) => (f.FILA ?? 'GRUPO').trim() === 'GRUPO'),
    antiguos: filas.filter((f) => (f.FILA ?? '').trim() === 'ANTIGUO'),
  };
}

// ---------------------------------------------------------------- presupuestos

export type SituacionPresupuesto = 'pendientes' | 'aprobadosSinFactura' | 'excedidos';

export interface FilaListadoPresupuesto {
  TOTAL: number;
  COD_RECLAMO: number;
  TITULO: string;
  COD_CLIENTE: number;
  CLIENTE: string | null;
  CONTACTO: string | null;
  NRO_COMPROBANTE: string;
  FECHA: Date;
  ESTADO: 'PENDIENTE' | 'APROBADO' | 'RECHAZADO';
  IMPORTE: number | null;
  FECHA_HORA_APROBO: Date | null;
  ANTIGUEDAD_DIAS: number;
  HORAS_PRESUPUESTADAS: number | null;
  MIN_CONFIABLES: number | null;
  MIN_DUDOSOS: number | null;
  EXCESO_HORAS: number | null;
  EXCESO_PORCENTAJE: number | null;
}

/** 42-PROC_MCP_LIST_PRESUPUESTOS (script 07 de la etapa 2): perfil 2 → SIN_ACCESO como error del contrato. */
export async function listarPresupuestos(
  sp: EjecutarSp,
  p: {
    situacion: SituacionPresupuesto;
    codCliente?: number;
    codReclamo?: number;
    antiguedadMinimaDias?: number;
    incluirHoras: boolean;
    umbralHorasMin: number;
    limite: number;
    desplazamiento: number;
  },
): Promise<FilaListadoPresupuesto[]> {
  return llamar<FilaListadoPresupuesto>(sp, 'PROC_MCP_LIST_PRESUPUESTOS', [
    p.situacion,
    opcional(p.codCliente),
    opcional(p.codReclamo),
    opcional(p.antiguedadMinimaDias),
    bandera(p.incluirHoras, false),
    p.umbralHorasMin,
    p.limite,
    p.desplazamiento,
  ]);
}

// ---------------------------------------------------------------- tareas

export interface FilaTarea {
  TOTAL: number;
  COD_ASIGNACION_JK3: number;
  NOMBRE: string;
  DESCRIPCION: string | null;
  ESTADO_ASIGNACION: string;
  PRIORIDAD: number | null;
  COD_TIPO_ASIGNACION_JK3: number | null;
  TIPO_ASIGNACION: string | null;
  COD_RECLAMO: number | null;
  COD_DESARROLLADOR: number | null;
  DESARROLLADOR: string | null;
  COD_DESARROLLADOR_RESP: number | null;
  DESARROLLADOR_RESP: string | null;
  HORAS_ESTIMADAS: number | null;
  FECHA_COMPROMISO: Date | null;
  FECHA_HORA_CREA: Date;
  COD_CLIENTE: number | null;
  CLIENTE: string | null;
  FECHA_FIN: Date | null;
  VENCIDA: number | null;
  DIAS_SIN_MOVIMIENTO: number | null;
}

/** Filtros de 14-PROC_MCP_LIST_TAREAS (personas ya resueltas a código de desarrollador). */
export interface FiltrosTareas {
  codDesarrollador?: number;
  codDesarrolladorResponsable?: number;
  equipo?: string;
  codReclamo?: number;
  estados?: readonly string[];
  soloPendientes?: boolean;
  enCurso?: boolean;
  vencidas?: boolean;
  estancadas?: number;
  sinEstimar?: boolean;
  prioridad?: number;
  creadaDesde?: string;
  creadaHasta?: string;
  incluirDescansos?: boolean;
  limite: number;
  desplazamiento: number;
}

/** 14-PROC_MCP_LIST_TAREAS. Con ticket, el SP ignora soloPendientes (trae todas). */
export async function buscarTareas(sp: EjecutarSp, p: FiltrosTareas): Promise<FilaTarea[]> {
  return llamar<FilaTarea>(sp, 'PROC_MCP_LIST_TAREAS', [
    opcional(p.codDesarrollador),
    opcional(p.codDesarrolladorResponsable),
    opcional(p.equipo),
    opcional(p.codReclamo),
    csv(p.estados),
    bandera(p.soloPendientes, true),
    bandera(p.enCurso, false),
    bandera(p.vencidas, false),
    opcional(p.estancadas),
    bandera(p.sinEstimar, false),
    opcional(p.prioridad),
    opcional(p.creadaDesde),
    opcional(p.creadaHasta),
    bandera(p.incluirDescansos, false),
    p.limite,
    p.desplazamiento,
  ]);
}

/** 12-PROC_MCP_GET_TAREA: una tarea en el alcance de la sesión (NO_ENCONTRADO / SIN_ACCESO como error). */
export async function obtenerTarea(sp: EjecutarSp, codAsignacion: number): Promise<FilaTarea | null> {
  const filas = await llamar<FilaTarea>(sp, 'PROC_MCP_GET_TAREA', [codAsignacion]);
  return filas[0] ?? null;
}

export interface FilaComentarioTarea {
  TOTAL: number;
  COD_MENSAJES_ASIGNACION: number;
  FECHA_HORA: Date;
  COD_USUARIO: number | null;
  USUARIO: string | null;
  MENSAJE: string | null;
}

/** 13-PROC_MCP_LIST_COMENT_TAREA: los últimos `limite` comentarios en orden ascendente, con TOTAL. */
export async function listarComentariosTarea(sp: EjecutarSp, p: { codAsignacion: number; limite: number }): Promise<FilaComentarioTarea[]> {
  return llamar<FilaComentarioTarea>(sp, 'PROC_MCP_LIST_COMENT_TAREA', [p.codAsignacion, p.limite]);
}

// ---------------------------------------------------------------- escrituras de tareas

/**
 * Tarea que devuelven las escrituras: la forma de PRV_MCP_TAREAS_BASE, o solo el número y el estado
 * (NOMBRE NULL) cuando la tarea quedó fuera del alcance de lectura de la sesión.
 */
export type FilaTareaEscrita = Omit<FilaTarea, 'TOTAL' | 'NOMBRE'> & { NOMBRE: string | null };

/** Datos de una tarea con nombres ya resueltos a código (design D4). */
export interface DatosTarea {
  nombre?: string;
  descripcion?: string;
  codDesarrollador?: number;
  codTipo?: number;
  horasEstimadas?: number;
  /** 'AAAA-MM-DD'. */
  fechaCompromiso?: string;
  prioridad?: number;
}

/**
 * 18-PROC_MCP_INS_TAREA: alta sobre SET_ASIGNACION_JK3. Sin desarrollador = el de la sesión; el
 * creador sale siempre de la sesión. No hace commit (lo hace `ejecutarEscritura`).
 */
export async function insertarTarea(sp: EjecutarSp, p: DatosTarea & { nombre: string; descripcion: string; codReclamo?: number }): Promise<FilaTareaEscrita | null> {
  const filas = await llamar<FilaTareaEscrita>(sp, 'PROC_MCP_INS_TAREA', [
    p.nombre,
    p.descripcion,
    opcional(p.codDesarrollador),
    opcional(p.codReclamo),
    opcional(p.codTipo),
    opcional(p.horasEstimadas),
    opcional(p.fechaCompromiso),
    opcional(p.prioridad),
  ]);
  return filas[0] ?? null;
}

/**
 * 19-PROC_MCP_UPD_TAREA: modificación parcial (undefined = no cambia, design D7). `estado` es el
 * estado pedido (o la columna del tablero ya resuelta, D6); ESTADO_ASIGNACION de la respuesta es el
 * efectivo. CAMBIOS: lo que difería de la fila actual, separado por comas.
 */
export async function modificarTarea(
  sp: EjecutarSp,
  p: DatosTarea & { codAsignacion: number; estado?: string; posicion?: number },
): Promise<(FilaTareaEscrita & { CAMBIOS: string | null }) | null> {
  const filas = await llamar<FilaTareaEscrita & { CAMBIOS: string | null }>(sp, 'PROC_MCP_UPD_TAREA', [
    p.codAsignacion,
    opcional(p.nombre),
    opcional(p.descripcion),
    opcional(p.codDesarrollador),
    opcional(p.codTipo),
    opcional(p.horasEstimadas),
    opcional(p.fechaCompromiso),
    opcional(p.prioridad),
    opcional(p.estado),
    opcional(p.posicion),
  ]);
  return filas[0] ?? null;
}

export interface FilaAvanceTarea {
  COD_MENSAJES_ASIGNACION: number | null;
  YA_EXISTIA: number;
  /** Estado efectivo (el actual si no se pidió cambio). */
  ESTADO_ASIGNACION: string;
  /** Ticket de la tarea; NULL si no tiene. */
  COD_RECLAMO: number | null;
  /** NULL si no se pidió mensaje al cliente. */
  COD_MENSAJE_CLIENTE: number | null;
}

/**
 * 20-PROC_MCP_INS_AVANCE_TAREA: comentario sin duplicar, estado y mensaje al cliente opcional en una
 * llamada (design D8). Valida el ticket y la capacidad del mensaje antes de grabar; un error
 * posterior lo deshace `ejecutarEscritura`.
 */
export async function registrarAvanceTarea(
  sp: EjecutarSp,
  p: { codAsignacion: number; comentario: string; estado?: string; mensajeCliente?: string },
): Promise<FilaAvanceTarea | null> {
  const filas = await llamar<FilaAvanceTarea>(sp, 'PROC_MCP_INS_AVANCE_TAREA', [
    p.codAsignacion,
    p.comentario,
    opcional(p.estado),
    opcional(p.mensajeCliente),
  ]);
  return filas[0] ?? null;
}

// ---------------------------------------------------------------- escrituras de tickets

export interface FilaActualizacionTicket {
  /** NULL el que no se pidió. */
  COD_MENSAJE_CLIENTE: number | null;
  COD_NOTA_INTERNA: number | null;
  COD_RECLAMO: number;
  ESTADO: string;
  COD_RESULTADO_RECLAMO: number | null;
  RESULTADO_RECLAMO: string | null;
  COD_USUARIO_ASIG: number | null;
  USUARIO_ASIG: string | null;
  /** Etapa 2: cola y próxima acción del ticket después de grabar (FN_MCP_COLA_TICKET y FN_MCP_PROX_ACCION_DE). */
  COLA?: string | null;
  PROXIMA_ACCION_DE?: string | null;
}

export interface ParametrosActualizarTicket {
  codReclamo: number;
  mensajeCliente?: string;
  notaInterna?: string;
  /** Etapa 2 (design D3 de tickets-etapa-2-administradora): ya resueltos por nombre. */
  codResultadoNuevo?: number;
  codUsuarioAsignar?: number;
  motivoCierre?: string;
  cancelar?: boolean;
  umbralPresupDias: number;
}

/**
 * 39-PROC_MCP_UPD_TICKET: mensaje visible, nota interna, próxima acción, asignación y cierre, en la
 * transacción de la tool (design D3 de tickets-etapa-2-administradora). Devuelve los códigos
 * grabados y el ticket después de grabar, con su cola y quién tiene la próxima acción.
 */
export async function actualizarTicket(sp: EjecutarSp, p: ParametrosActualizarTicket): Promise<FilaActualizacionTicket | null> {
  const filas = await llamar<FilaActualizacionTicket>(sp, 'PROC_MCP_UPD_TICKET', [
    p.codReclamo,
    opcional(p.mensajeCliente),
    opcional(p.notaInterna),
    opcional(p.codResultadoNuevo),
    opcional(p.codUsuarioAsignar),
    opcional(p.motivoCierre),
    p.cancelar ? 1 : null,
    p.umbralPresupDias,
  ]);
  return filas[0] ?? null;
}

export interface FilaTicketCreado {
  COD_RECLAMO: number;
  TITULO: string | null;
  ESTADO: string;
  COD_RESULTADO_RECLAMO: number | null;
  RESULTADO_RECLAMO: string | null;
  COD_CLIENTE: number;
  CLIENTE: string | null;
}

/**
 * 22-PROC_MCP_INS_TICKET: alta sobre PROC_INSERT_MENSAJE_RECLAMO_JK3 (design D9). Un usuario de
 * cliente sin `codCliente` y con varias empresas recibe AMBIGUO en UNA FILA POR EMPRESA: se
 * devuelven todas en `detalle.candidatos` (el contrato común solo mira la primera fila).
 */
export async function insertarTicket(
  sp: EjecutarSp,
  p: { codCliente?: number; titulo: string; pedido: string; sistema?: string },
): Promise<FilaTicketCreado | null> {
  const nombre = 'PROC_MCP_INS_TICKET';
  let filas: Fila[];
  try {
    filas = await sp(nombre, [opcional(p.codCliente), p.titulo, p.pedido, opcional(p.sistema)]);
  } catch (error) {
    throw traducirExcepcion(error);
  }
  const primera = filas[0];
  if (primera && primera.RESULTADO === 0 && String(primera.COD_ERROR ?? '').trim().toUpperCase() === 'AMBIGUO') {
    const candidatos = filas
      .filter((f) => f.COD_CLIENTE !== null && f.COD_CLIENTE !== undefined)
      .map((f) => ({ id: Number(f.COD_CLIENTE), nombre: String(f.CLIENTE ?? '').trim() }));
    const mensaje = String(primera.MENSAJE_ERROR ?? '').trim() || 'Hay más de un cliente posible: indicá cuál.';
    throw new ErrorTool('AMBIGUO', mensaje, { candidatos, total: candidatos.length });
  }
  return aplicarContrato<FilaTicketCreado>(nombre, filas)[0] ?? null;
}

// ---------------------------------------------------------------- escritura de agenda

export interface FilaEventoGrabado {
  /** 1 si fue una baja: solo trae COD_EVENTO. */
  BAJA: number;
  COD_EVENTO: number;
  FECHA_EVENTO: Date | null;
  FECHA_HASTA: Date | null;
  TODO_DIA: number | null;
  TITULO: string | null;
  COD_RECLAMO: number | null;
  COD_ASIGNACION_JK3: number | null;
  VISIBLE_CLIENTE: number | null;
  /** "codUsuario|nombre;..." como PROC_MCP_LIST_AGENDA. */
  ASISTENTES: string | null;
  /** Estado público del ticket después de grabar; NULL para una tarea. */
  ESTADO_TICKET: string | null;
}

export interface DatosEvento {
  codEvento?: number;
  codReclamo?: number;
  codAsignacion?: number;
  /** 'AAAA-MM-DD HH:mm:ss' (hora de la base). */
  inicio?: string;
  fin?: string;
  todoElDia?: boolean;
  titulo?: string;
  /** COD_USUARIO ya resueltos; el primero es el dueño del evento. */
  codUsuarios?: readonly number[];
  interno?: boolean;
  baja?: boolean;
}

const banderaOpcional = (valor: boolean | undefined): number | null => (valor === undefined ? null : valor ? 1 : 0);

/**
 * 23-PROC_MCP_GRABAR_EVENTO: alta, cambio (undefined = no cambia) o baja de un evento de ticket o
 * de tarea (design D10). El creador sale de la sesión. Los superpuestos los calcula el caller con
 * `listarOcupados` en la misma transacción.
 */
export async function grabarEvento(sp: EjecutarSp, p: DatosEvento): Promise<FilaEventoGrabado | null> {
  const filas = await llamar<FilaEventoGrabado>(sp, 'PROC_MCP_GRABAR_EVENTO', [
    opcional(p.codEvento),
    opcional(p.codReclamo),
    opcional(p.codAsignacion),
    opcional(p.inicio),
    opcional(p.fin),
    banderaOpcional(p.todoElDia),
    opcional(p.titulo),
    p.codUsuarios?.length ? p.codUsuarios.join(',') : null,
    banderaOpcional(p.interno),
    bandera(p.baja, false),
  ]);
  return filas[0] ?? null;
}

// ---------------------------------------------------------------- agenda, presupuestos y adjuntos

export interface FilaEvento {
  TOTAL: number;
  COD_EVENTO: number;
  FECHA_EVENTO: Date;
  FECHA_HASTA: Date | null;
  TODO_DIA: number | null;
  REALIZADO: number | null;
  TITULO: string | null;
  COD_RECLAMO: number | null;
  COD_ASIGNACION_JK3: number | null;
  COD_CLIENTE: number | null;
  CLIENTE: string | null;
  VISIBLE_CLIENTE: number | null;
  /** "codUsuario|nombre;..." sin repetidos. */
  ASISTENTES: string | null;
}

export interface FiltrosAgenda {
  /** 'AAAA-MM-DD HH:MM:SS' (hora de la base). Rango [desde, hasta). */
  desde: string;
  hasta: string;
  codUsuario?: number;
  codCliente?: number;
  codReclamo?: number;
  codAsignacion?: number;
  excluirEvento?: number;
  limite: number;
  desplazamiento: number;
}

/** 15-PROC_MCP_LIST_AGENDA en modo EVENTOS: un evento principal por fila; el SP aplica el alcance. */
export async function listarEventos(sp: EjecutarSp, p: FiltrosAgenda): Promise<FilaEvento[]> {
  return llamar<FilaEvento>(sp, 'PROC_MCP_LIST_AGENDA', [
    'EVENTOS',
    p.desde,
    p.hasta,
    opcional(p.codUsuario),
    opcional(p.codCliente),
    opcional(p.codReclamo),
    opcional(p.codAsignacion),
    null,
    opcional(p.excluirEvento),
    p.limite,
    p.desplazamiento,
  ]);
}

export interface FilaOcupado {
  COD_USUARIO_OCUPADO: number;
  COD_EVENTO: number;
  FECHA_EVENTO: Date;
  FECHA_HASTA: Date | null;
  TODO_DIA: number | null;
}

/** 15-PROC_MCP_LIST_AGENDA en modo OCUPADOS: eventos que se superponen con el rango, por persona. */
export async function listarOcupados(
  sp: EjecutarSp,
  p: { desde: string; hasta: string; codUsuarios: readonly number[]; excluirEvento?: number },
): Promise<FilaOcupado[]> {
  return llamar<FilaOcupado>(sp, 'PROC_MCP_LIST_AGENDA', [
    'OCUPADOS',
    p.desde,
    p.hasta,
    null,
    null,
    null,
    null,
    p.codUsuarios.join(','),
    opcional(p.excluirEvento),
    null,
    null,
  ]);
}

/** Asistentes de PROC_MCP_LIST_AGENDA ("cod|nombre;cod|nombre") → `{ id, nombre }[]`. */
export function parsearAsistentes(texto: string | null | undefined): { id: number; nombre: string }[] {
  if (!texto?.trim()) return [];
  return texto
    .split(';')
    .map((parte) => {
      const corte = parte.indexOf('|');
      const id = Number(corte < 0 ? parte : parte.slice(0, corte));
      const nombre = corte < 0 ? '' : parte.slice(corte + 1).trim();
      return { id, nombre: nombre || String(id) };
    })
    .filter((a) => Number.isInteger(a.id) && a.id > 0);
}

export interface FilaPresupuesto {
  NRO_COMPROBANTE: string;
  FECHA: Date;
  ESTADO: 'PENDIENTE' | 'APROBADO' | 'RECHAZADO';
  IMPORTE: number;
  FECHA_HORA_APROBO: Date | null;
}

/** 08-PROC_MCP_LIST_PRESUP_TICKET. */
export async function listarPresupuestosTicket(sp: EjecutarSp, codReclamo: number): Promise<FilaPresupuesto[]> {
  return llamar<FilaPresupuesto>(sp, 'PROC_MCP_LIST_PRESUP_TICKET', [codReclamo]);
}

export interface FilaAdjunto {
  COD_ARCHIVO: number;
  RUTA: string;
  RUTA_REAL: string | null;
  OBSERVACION: string | null;
  COD_MENSAJE_CLIENTE: number;
  FECHA: Date;
}

/** 09-PROC_MCP_LIST_ADJ_TICKET (sin los adjuntos de notas internas para el perfil 2). */
export async function listarAdjuntosTicket(sp: EjecutarSp, codReclamo: number): Promise<FilaAdjunto[]> {
  return llamar<FilaAdjunto>(sp, 'PROC_MCP_LIST_ADJ_TICKET', [codReclamo]);
}

export interface FilaHora {
  TOTAL: number;
  MIN_CONFIABLES: number;
  MIN_DUDOSOS: number;
  CANT_DUDOSOS: number;
  COD_HORARIOS_DESARROLLADORES: number;
  COD_DESARROLLADOR: number;
  DESARROLLADOR: string | null;
  COD_ASIGNACION_JK3: number | null;
  TAREA: string | null;
  COD_RECLAMO: number | null;
  COD_CLIENTE: number | null;
  CLIENTE: string | null;
  HORARIO_INICIO: Date;
  HORARIO_FIN: Date | null;
  DURACION_MIN: number | null;
  ES_DUDOSA: number;
  MOTIVO_DUDA: 'SIN_DETENER' | 'DURACION_EXCESIVA' | null;
}

export interface FiltrosHoras {
  /** 'AAAA-MM-DD', inclusivo sobre HORARIO_INICIO. */
  desde?: string;
  hasta?: string;
  codDesarrollador?: number;
  codCliente?: number;
  codAsignacion?: number;
  soloDudosas: boolean;
  soloAbiertos: boolean;
  /** Minutos a partir de los cuales un registro cerrado es DURACION_EXCESIVA. */
  umbralMin: number;
  limite: number;
  desplazamiento: number;
}

/** 16-PROC_MCP_LIST_HORAS: registros con la clasificación de PRV_MCP_HORAS_BASE y los totales del filtro. */
export async function listarHoras(sp: EjecutarSp, p: FiltrosHoras): Promise<FilaHora[]> {
  return llamar<FilaHora>(sp, 'PROC_MCP_LIST_HORAS', [
    opcional(p.desde),
    opcional(p.hasta),
    opcional(p.codDesarrollador),
    opcional(p.codCliente),
    opcional(p.codAsignacion),
    bandera(p.soloDudosas, false),
    bandera(p.soloAbiertos, false),
    p.umbralMin,
    p.limite,
    p.desplazamiento,
  ]);
}

// ---------------------------------------------------------------- lecturas agregadas (etapa 3)

/** Cantidad que puede llegar como BIGINT (número o texto según el driver); NULL → 0. */
export const aNumero = (valor: number | string | null | undefined): number => (valor === null || valor === undefined ? 0 : Number(valor));

export type DimensionHoras = 'cliente' | 'desarrollador' | 'tipo' | 'articulo' | 'facturable' | 'conTicket' | 'mes';
export type MotivoNoFacturable = 'sinArticulo' | 'sinCliente' | 'sinTarea';

export interface FilaResumenHoras {
  FILA: 'TOTAL' | 'GRUPO' | 'FUERA';
  COD_CLIENTE: number | null;
  CLIENTE: string | null;
  COD_DESARROLLADOR: number | null;
  DESARROLLADOR: string | null;
  COD_TIPO: number | null;
  TIPO: string | null;
  COD_ARTICULO: string | null;
  FACTURABLE: number | null;
  MOTIVO_NO_FACTURABLE: MotivoNoFacturable | null;
  CON_TICKET: number | null;
  MES: string | null;
  MIN_CONFIABLES: number | string | null;
  MIN_DUDOSOS: number | string | null;
  REGISTROS: number | null;
  REGISTROS_DUDOSOS: number | null;
  MIN_FACTURABLES: number | string | null;
  MIN_SIN_ARTICULO: number | string | null;
  MIN_SIN_CLIENTE: number | string | null;
  MIN_SIN_TAREA: number | string | null;
  GRUPOS_FUERA: number | null;
}

export interface FiltrosResumenHoras {
  desde: string;
  hasta: string;
  codCliente?: number;
  codDesarrollador?: number;
  codEquipo?: number;
  codReclamo?: number;
  dimensiones: readonly DimensionHoras[];
  umbralMin: number;
  limite?: number;
}

/** 44-PROC_MCP_RES_HORAS: fila TOTAL (siempre, primero), GRUPO por combinación de dimensiones y FUERA con límite. */
export async function resumirHorasSp(sp: EjecutarSp, p: FiltrosResumenHoras): Promise<FilaResumenHoras[]> {
  return llamar<FilaResumenHoras>(sp, 'PROC_MCP_RES_HORAS', [
    p.desde,
    p.hasta,
    opcional(p.codCliente),
    opcional(p.codDesarrollador),
    opcional(p.codEquipo),
    opcional(p.codReclamo),
    csv(p.dimensiones),
    p.umbralMin,
    opcional(p.limite),
  ]);
}

export type DimensionMetricasTareas = 'desarrollador' | 'tipo' | 'mes';

export interface FilaMetricasTareas {
  FILA: 'TOTAL' | 'GRUPO' | 'EQUIPO' | 'REABIERTA';
  ALCANCE: 'todos' | 'equipo' | 'propias' | null;
  SIN_COMPARACION: 'SIN_EQUIPO' | 'SIN_PERMISO' | null;
  INTEGRANTES: number | null;
  COD_DESARROLLADOR: number | null;
  DESARROLLADOR: string | null;
  COD_TIPO: number | null;
  TIPO: string | null;
  MES: string | null;
  TERMINADAS: number | null;
  EN_CURSO: number | null;
  VENCIDAS: number | null;
  MIN_CONFIABLES: number | string | null;
  MIN_DUDOSOS: number | string | null;
  REGISTROS_DUDOSOS: number | null;
  DESVIO_PCT: number | string | null;
  DESVIO_CONSIDERADAS: number | null;
  SIN_ESTIMACION: number | null;
  CUMPL_PCT: number | string | null;
  CUMPL_CONSIDERADAS: number | null;
  SIN_COMPROMISO: number | null;
  REAPERTURAS: number | null;
  COD_TAREA: number | null;
  TAREA: string | null;
  COD_RECLAMO: number | null;
  REABIERTA_EL: Date | null;
}

export interface FiltrosMetricasTareas {
  desde: string;
  hasta: string;
  codDesarrollador?: number;
  codEquipo?: number;
  dimensiones: readonly DimensionMetricasTareas[];
  umbralMin: number;
  incluirReabiertas: boolean;
}

/** 45-PROC_MCP_MET_TAREAS: TOTAL (siempre, primero), GRUPO, EQUIPO (sumas, con INTEGRANTES) y REABIERTA (hasta 50). */
export async function metricasTareasSp(sp: EjecutarSp, p: FiltrosMetricasTareas): Promise<FilaMetricasTareas[]> {
  return llamar<FilaMetricasTareas>(sp, 'PROC_MCP_MET_TAREAS', [
    p.desde,
    p.hasta,
    opcional(p.codDesarrollador),
    opcional(p.codEquipo),
    csv(p.dimensiones),
    p.umbralMin,
    bandera(p.incluirReabiertas, false),
  ]);
}

export type DimensionMetricasTickets = 'cliente' | 'mes';

export interface FilaMetricasTickets {
  FILA: 'TOTAL' | 'GRUPO';
  COD_CLIENTE: number | null;
  CLIENTE: string | null;
  MES: string | null;
  ENTRANTES: number | null;
  CERRADOS: number | null;
  CANCELADOS: number | null;
  ABIERTOS: number | null;
  PR_HORAS_PROM: number | string | null;
  PR_CONSIDERADAS: number | null;
  SIN_RESPUESTA: number | null;
  RES_HORAS_PROM: number | string | null;
  RES_CONSIDERADAS: number | null;
}

export interface FiltrosMetricasTickets {
  desde: string;
  hasta: string;
  codCliente?: number;
  dimensiones: readonly DimensionMetricasTickets[];
}

/** 46-PROC_MCP_MET_TICKETS: GRUPO por cliente y/o mes (solo meses con movimiento) y TOTAL al final. */
export async function metricasTicketsSp(sp: EjecutarSp, p: FiltrosMetricasTickets): Promise<FilaMetricasTickets[]> {
  return llamar<FilaMetricasTickets>(sp, 'PROC_MCP_MET_TICKETS', [p.desde, p.hasta, opcional(p.codCliente), csv(p.dimensiones)]);
}

// ---------------------------------------------------------------- facturación (etapa 3)

/** Fila de 47-PROC_MCP_INS_FACTURA_TICKET: la factura vinculada y cómo quedó el ticket. */
export interface FilaFacturaTicket {
  COD_TALONARIO: number;
  COMPROBANTE: string;
  FECHA_FACTURA: Date | null;
  IMPORTE: number | string | null;
  COD_CLIENTE_FACTURA: number | null;
  CLIENTE_FACTURA: string | null;
  COD_RECLAMO: number;
  COD_CLIENTE_TICKET: number | null;
  CLIENTE_TICKET: string | null;
  OTRO_CLIENTE: number;
  ESTADO: string;
  COD_RESULTADO_RECLAMO: number | null;
  RESULTADO_RECLAMO: string | null;
  COD_RESULTADO_ANTERIOR: number | null;
  RESULTADO_ANTERIOR: string | null;
  COLA: string | null;
  PROXIMA_ACCION_DE: string | null;
  COD_MENSAJE_CLIENTE: number | null;
}

/** Candidato de un AMBIGUO de PROC_MCP_INS_FACTURA_TICKET: una fila por factura con ese número. */
export interface CandidatoFactura {
  comprobante: string;
  cliente: { id: number; nombre: string } | null;
  fecha: string | null;
  importe: number | null;
}

/**
 * PROC_MCP_INS_FACTURA_TICKET (design D11 de tickets-etapa-3-facturacion-metricas). Un AMBIGUO
 * llega como una fila por factura candidata, todas con RESULTADO = 0: se juntan en
 * `detalle.candidatos` (aplicarContrato solo mira la primera fila). El resto de los errores sigue el
 * contrato común.
 */
export async function vincularFacturaSp(sp: EjecutarSp, p: { codReclamo: number; factura: string }): Promise<FilaFacturaTicket | null> {
  let filas: Fila[];
  try {
    filas = await sp('PROC_MCP_INS_FACTURA_TICKET', [p.codReclamo, p.factura]);
  } catch (error) {
    throw traducirExcepcion(error);
  }
  const primera = filas[0];
  if (primera && primera.RESULTADO === 0 && String(primera.COD_ERROR ?? '').trim().toUpperCase() === 'AMBIGUO') {
    const candidatos: CandidatoFactura[] = filas.map((f) => {
      const id = f.COD_CLIENTE_FACTURA === null || f.COD_CLIENTE_FACTURA === undefined ? null : Number(f.COD_CLIENTE_FACTURA);
      return {
        comprobante: String(f.COMPROBANTE ?? '').trim(),
        cliente: id === null ? null : { id, nombre: String(f.CLIENTE_FACTURA ?? '').trim() },
        fecha: f.FECHA_FACTURA instanceof Date ? aFechaONull(f.FECHA_FACTURA) : null,
        importe: f.IMPORTE === null || f.IMPORTE === undefined ? null : Number(f.IMPORTE),
      };
    });
    const mensaje = String(primera.MENSAJE_ERROR ?? '').trim() || `Hay ${candidatos.length} facturas con el número ${p.factura}: indicá el comprobante completo.`;
    throw new ErrorTool('AMBIGUO', mensaje, { candidatos });
  }
  return aplicarContrato<FilaFacturaTicket>('PROC_MCP_INS_FACTURA_TICKET', filas)[0] ?? null;
}
