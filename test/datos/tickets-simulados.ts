import type { Fila, ValorParametro } from '../../src/db/firebird.js';
import { aFecha } from '../../src/mapeo/fecha.js';
import { r, type ManejadorSp } from '../apoyo.js';

/** Ticket de la tabla simulada: lo que PRV_MCP_TICKETS_BASE sabe de cada uno. */
export interface TicketSimulado {
  id: number;
  titulo: string;
  estado: string;
  /** Subestado (RESULTADO_RECLAMO); por defecto, igual al estado. */
  resultado?: string | null;
  abierto: boolean;
  prioridad: string;
  sistema: string | null;
  cliente: [number, string];
  asignado: [number, string] | null;
  creado: string;
  actualizado: string;
  pedido?: string;
  mensajes?: string[];
  /** Agendas [fecha, codUsuario, nombre]; la "próxima" es la de fecha más reciente (criterio v1). */
  agendas?: [string, number, string][];
  presupuesto?: 'PENDIENTE' | 'APROBADO' | 'RECHAZADO';
  /** DIAS_SIN_MOVIMIENTO; por defecto 0. */
  dias?: number;
}

const ANDRES: [number, string] = [15169, 'Andres Pelaez'];
const CAROLINA: [number, string] = [15200, 'Carolina Guerra'];

export const TICKETS: TicketSimulado[] = [
  {
    id: 74836,
    titulo: 'error al cargar asiento',
    estado: 'AGENDADO',
    abierto: true,
    prioridad: 'CRITICA',
    sistema: 'JK3',
    cliente: [502312, 'Suscripciones del Cielo SA'],
    asignado: ANDRES,
    creado: '2026-09-28 15:44:11.925',
    actualizado: '2026-10-05 13:09:35.383',
    mensajes: ['no puedo cargar e3l asiento por un error adjujnto imagen'],
    agendas: [['2026-10-06 09:00:00', 15169, 'Andres Pelaez']],
    dias: 62,
  },
  {
    id: 74790,
    titulo: 'no imprime factura B',
    estado: 'AGENDADO',
    abierto: true,
    prioridad: 'ALTA',
    sistema: 'JK3',
    cliente: [501877, 'OTRO CLIENTE SRL'],
    asignado: ANDRES,
    creado: '2026-09-25 10:02:00',
    actualizado: '2026-10-02 16:40:12.004',
    presupuesto: 'PENDIENTE',
  },
  {
    id: 74111,
    titulo: 'Configuración de alertas',
    estado: 'ESPERANDO SU RESPUESTA',
    abierto: true,
    prioridad: 'MEDIA',
    sistema: null,
    cliente: [501877, 'OTRO CLIENTE SRL'],
    asignado: CAROLINA,
    creado: '2026-08-10 09:00:00',
    actualizado: '2026-10-07 10:00:00',
    pedido: 'Necesitan una alerta por mail',
    presupuesto: 'PENDIENTE',
    resultado: 'PRESUPUESTO PENDIENTE APROBACIÓN',
    dias: 8,
  },
  {
    id: 74500,
    titulo: 'consulta stock',
    estado: 'NUEVO',
    abierto: true,
    prioridad: 'BAJA',
    sistema: 'JK2',
    cliente: [500001, 'Cliente Uno'],
    asignado: null,
    creado: '2026-09-15 08:00:00',
    actualizado: '2026-09-15 08:00:00',
    mensajes: ['adjunto una imagen del error'],
    agendas: [['2026-10-20 10:00:00', 15200, 'Carolina Guerra']],
  },
  {
    id: 73000,
    titulo: 'listado de cobranzas',
    estado: 'FINALIZADO',
    abierto: false,
    prioridad: 'BAJA',
    sistema: 'JK3',
    cliente: [500001, 'Cliente Uno'],
    asignado: ANDRES,
    creado: '2026-06-01 08:00:00',
    actualizado: '2026-06-10 08:00:00',
  },
  {
    id: 72000,
    titulo: 'pedido anulado',
    estado: 'CANCELADO',
    abierto: false,
    prioridad: 'SIN ASIGNAR',
    sistema: null,
    cliente: [500002, 'Cliente Dos'],
    asignado: null,
    creado: '2026-05-01 08:00:00',
    actualizado: '2026-05-02 08:00:00',
  },
];

const CLI_A: [number, string] = [503001, 'Cliente Colas SA'];
const tc = (id: number, titulo: string, estado: string, resultado: string, dias: number, abierto = true): TicketSimulado => ({
  id,
  titulo,
  estado,
  resultado,
  abierto,
  prioridad: 'MEDIA',
  sistema: 'JK3',
  cliente: CLI_A,
  asignado: id % 2 ? ANDRES : null,
  creado: `2026-11-${String(id - 74990).padStart(2, '0')} 08:00:00`,
  actualizado: `2026-11-${String(id - 74990).padStart(2, '0')} 09:00:00`,
  dias,
});

/** Tickets de la etapa 2: uno o más por cola de trabajo y por próxima acción (umbral por defecto: 10). */
export const TICKETS_COLAS: TicketSimulado[] = [
  tc(75001, 'pedido nuevo uno', 'NUEVO', 'PARA REVISAR', 12),
  tc(75002, 'pedido nuevo dos', 'NUEVO', 'PARA REVISAR', 3),
  tc(75010, 'pedido nuevo tres', 'NUEVO', 'PARA REVISAR', 8),
  tc(75011, 'pedido nuevo cuatro', 'NUEVO', 'PARA REVISAR', 1),
  tc(75003, 'presupuesto reciente', 'ESPERANDO SU RESPUESTA', 'PRESUPUESTO PENDIENTE APROBACIÓN', 4),
  tc(75004, 'presupuesto viejo', 'ESPERANDO SU RESPUESTA', 'PRESUPUESTO PENDIENTE APROBACIÓN', 11),
  tc(75005, 'esperando cierre', 'RESUELTO', 'ESPERANDO CONFIRMACIÓN DE CIERRE', 6),
  tc(75006, 'listo para facturar', 'RESUELTO', 'PARA FACTURAR', 20),
  tc(75007, 'ya facturado', 'FINALIZADO', 'FACTURADO', 30, false),
  tc(75008, 'en gestión', 'EN TRÁMITE', 'EN GESTIÓN', 2),
  tc(75009, 'anulado', 'CANCELADO', 'CANCELADO', 40, false),
];

/** Emula FN_MCP_COLA_TICKET (por el texto del resultado, en lugar de las macros). */
export function colaDe(t: TicketSimulado, umbral: ValorParametro | undefined): string | null {
  const resultado = t.resultado === undefined ? t.estado : t.resultado;
  switch (resultado) {
    case 'PARA REVISAR':
      return 'paraRevisar';
    case 'PARA AGENDAR':
      return 'paraAgendar';
    case 'PARA ENVIAR PRESUPUESTO':
      return 'paraEnviarPresupuesto';
    case 'PRESUPUESTO PENDIENTE APROBACIÓN':
      return umbral !== null && umbral !== undefined && (t.dias ?? 0) > Number(umbral) ? 'presupuestoSinRespuesta' : null;
    case 'ESPERANDO CONFIRMACIÓN DE CIERRE':
      return 'esperandoConfirmacion';
    case 'PARA FACTURAR':
      return 'paraFacturar';
  }
  return t.estado === 'CANCELADO' ? 'cancelados' : null;
}

/** Emula FN_MCP_PROX_ACCION_DE. */
export function proximaAccionDe(t: TicketSimulado): string | null {
  if (!t.abierto) return null;
  return t.estado === 'ESPERANDO SU RESPUESTA' || t.resultado === 'ESPERANDO CONFIRMACIÓN DE CIERRE' ? 'cliente' : 'equipo';
}

/** Normaliza como ES_ES_CI_AI: sin mayúsculas ni acentos. */
const plano = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const enCsv = (csv: ValorParametro | undefined, valor: string | null) => valor !== null && String(csv).split(',').includes(valor);

function agendaMasReciente(t: TicketSimulado) {
  return [...(t.agendas ?? [])].sort((a, b) => b[0].localeCompare(a[0]))[0];
}

/** Parámetros de la etapa 2 (al final de los SP 29 y 30): colas CSV, próxima acción y umbral. */
type ParametrosColas = [ValorParametro?, ValorParametro?, ValorParametro?];

/**
 * Aplica los filtros con la semántica de PRV_MCP_TICKETS_BASE + el filtro de texto de los SP 29 y 30
 * + colas y próxima acción (con colas se ignora soloAbiertos).
 */
function filtrar(tickets: TicketSimulado[], p: ValorParametro[], [colas = null, prox = null, umbral = null]: ParametrosColas = []): TicketSimulado[] {
  const [estados, soloAbiertos, prioridades, sistema, asig, agendadoA, cliente, dias, desde, hasta, texto, enMensajes] = p;
  return tickets.filter((t) => {
    if (colas !== null && !enCsv(colas, colaDe(t, umbral))) return false;
    if (prox !== null && proximaAccionDe(t) !== prox) return false;
    if (estados !== null && !enCsv(estados, t.estado)) return false;
    if (estados === null && colas === null && soloAbiertos === 1 && !t.abierto) return false;
    if (prioridades !== null && !enCsv(prioridades, t.prioridad)) return false;
    if (sistema !== null && t.sistema !== sistema) return false;
    if (asig !== null && t.asignado?.[0] !== asig) return false;
    if (agendadoA !== null && !(t.agendas ?? []).some((a) => a[1] === agendadoA)) return false;
    if (cliente !== null && t.cliente[0] !== cliente) return false;
    if (dias !== null && (t.dias ?? 0) < Number(dias)) return false;
    const creado = aFecha(r(t.creado));
    if (desde !== null && creado < String(desde)) return false;
    if (hasta !== null && creado > String(hasta)) return false;
    if (texto !== null) {
      const q = plano(String(texto));
      const enTitulo = plano(t.titulo).includes(q) || plano(t.pedido ?? '').includes(q);
      const enMsj = enMensajes === 1 && (t.mensajes ?? []).some((m) => plano(m).includes(q));
      if (!enTitulo && !enMsj) return false;
    }
    return true;
  });
}

function aFila(t: TicketSimulado, total: number, umbral: ValorParametro | undefined): Fila {
  const agenda = agendaMasReciente(t);
  return {
    TOTAL: total,
    COD_RECLAMO: t.id,
    TITULO: t.titulo,
    ESTADO: t.estado,
    COD_RESULTADO_RECLAMO: 1,
    RESULTADO_RECLAMO: t.resultado === undefined ? t.estado : t.resultado,
    PRIORIDAD: t.prioridad,
    TIPO_SISTEMA: t.sistema,
    COD_CLIENTE: t.cliente[0],
    CLIENTE: t.cliente[1],
    COD_USUARIO_ASIG: t.asignado?.[0] ?? null,
    USUARIO_ASIG: t.asignado?.[1] ?? null,
    FECHA_CREACION: r(t.creado),
    FECHA_ULTIMO_CAMBIO: r(t.actualizado),
    DIAS_SIN_MOVIMIENTO: t.dias ?? 0,
    AGENDA_FECHA: agenda ? r(agenda[0]) : null,
    AGENDA_COD_USUARIO: agenda?.[1] ?? null,
    AGENDA_USUARIO: agenda?.[2] ?? null,
    ESTADO_PRESUPUESTO: t.presupuesto ?? null,
    COLA: colaDe(t, umbral),
    PROXIMA_ACCION_DE: proximaAccionDe(t),
  };
}

const COLAS_VALIDAS = ['paraRevisar', 'paraAgendar', 'paraEnviarPresupuesto', 'presupuestoSinRespuesta', 'esperandoConfirmacion', 'paraFacturar', 'cancelados'];
const colaInvalida = (colas: ValorParametro | undefined) =>
  colas !== null && colas !== undefined && String(colas).split(',').find((c) => !COLAS_VALIDAS.includes(c));

/** Emula PROC_MCP_LIST_TICKETS (incluido el error de validación del SP para límites fuera de rango). */
export function listarTicketsSimulado(tickets: TicketSimulado[] = TICKETS): ManejadorSp {
  return (p) => {
    const [orden, limite, desplazamiento] = p.slice(12, 15) as [string, number, number];
    const colas = p.slice(15) as ParametrosColas;
    if (limite < 1 || limite > 100) return [{ RESULTADO: 0, MENSAJE_ERROR: 'Límite entre 1 y 100 y desplazamiento >= 0', COD_ERROR: 'INVALIDO' }];
    const invalida = colaInvalida(colas[0]);
    if (invalida) return [{ RESULTADO: 0, MENSAJE_ERROR: `Cola inválida: ${invalida}`, COD_ERROR: 'INVALIDO' }];
    const filtrados = filtrar(tickets, p, colas);
    const clave = (t: TicketSimulado) =>
      orden === 'creacion' ? t.creado : orden === 'agenda' ? (agendaMasReciente(t)?.[0] ?? null) : t.actualizado;
    const ordenados = [...filtrados].sort((a, b) => {
      const ka = clave(a);
      const kb = clave(b);
      if (orden === 'agenda') {
        if (ka === null) return kb === null ? b.id - a.id : 1;
        if (kb === null) return -1;
        return ka.localeCompare(kb);
      }
      return (kb ?? '').localeCompare(ka ?? '') || b.id - a.id;
    });
    return ordenados.slice(desplazamiento, desplazamiento + limite).map((t) => aFila(t, filtrados.length, colas[2]));
  };
}

/**
 * Emula PROC_MCP_RES_TICKETS: GROUP BY de la dimensión, ordenado por cantidad. Con COLA y
 * PROXIMA_ACCION_DE agrega la antigüedad promedio, y con COLA hasta 3 filas ANTIGUO por cola.
 */
export function resumenSimulado(tickets: TicketSimulado[] = TICKETS): ManejadorSp {
  return ([dimension, ...resto]) => {
    const filtros = resto.slice(0, 12);
    const colas = resto.slice(12) as ParametrosColas;
    const invalida = colaInvalida(colas[0]);
    if (invalida) return [{ RESULTADO: 0, MENSAJE_ERROR: `Cola inválida: ${invalida}`, COD_ERROR: 'INVALIDO' }];
    const filtrados = filtrar(tickets, filtros, colas);
    const grupos = new Map<string, { id: number | null; clave: string | null; tickets: TicketSimulado[] }>();
    for (const t of filtrados) {
      const [id, clave] =
        dimension === 'ESTADO'
          ? [null, t.estado]
          : dimension === 'PRIORIDAD'
            ? [null, t.prioridad]
            : dimension === 'SISTEMA'
              ? [null, t.sistema]
              : dimension === 'COLA'
                ? [null, colaDe(t, colas[2])]
                : dimension === 'PROXIMA_ACCION_DE'
                  ? [null, proximaAccionDe(t)]
                  : dimension === 'CLIENTE'
                    ? t.cliente
                    : (t.asignado ?? [null, null]);
      const k = `${id}|${clave}`;
      const g = grupos.get(k) ?? { id, clave, tickets: [] };
      g.tickets.push(t);
      grupos.set(k, g);
    }
    const conAntiguedad = dimension === 'COLA' || dimension === 'PROXIMA_ACCION_DE';
    return [...grupos.values()]
      .sort((a, b) => b.tickets.length - a.tickets.length || String(a.clave).localeCompare(String(b.clave)))
      .flatMap((g) => {
        const grupo: Fila = {
          TOTAL: filtrados.length,
          CLAVE_ID: g.id,
          CLAVE: g.clave,
          CANTIDAD: g.tickets.length,
          ...(conAntiguedad
            ? { FILA: 'GRUPO  ', ANTIGUEDAD_PROMEDIO: Math.round((g.tickets.reduce((s, t) => s + (t.dias ?? 0), 0) / g.tickets.length) * 10) / 10 }
            : {}),
        };
        if (dimension !== 'COLA' || g.clave === null) return [grupo];
        const antiguos = [...g.tickets]
          .sort((a, b) => (b.dias ?? 0) - (a.dias ?? 0) || a.id - b.id)
          .slice(0, 3)
          .map((t) => ({
            TOTAL: filtrados.length,
            CLAVE_ID: null,
            CLAVE: g.clave,
            CANTIDAD: null,
            FILA: 'ANTIGUO',
            ANTIGUEDAD_PROMEDIO: null,
            COD_RECLAMO: t.id,
            TITULO: t.titulo,
            COD_CLIENTE: t.cliente[0],
            CLIENTE: t.cliente[1],
            COD_USUARIO_ASIG: t.asignado?.[0] ?? null,
            USUARIO_ASIG: t.asignado?.[1] ?? null,
            ANTIGUEDAD: t.dias ?? 0,
          }));
        return [grupo, ...antiguos];
      });
  };
}

/** Nombres a resolver (PROC_MCP_RESOLVER_NOMBRE): "andres" es ambiguo, "carolina" no. */
export const NOMBRES: Record<string, [number, string][]> = {
  persona: [
    [15169, 'Andres Pelaez'],
    [15300, 'Andres Gomez'],
    [15200, 'Carolina Guerra'],
  ],
  cliente: [
    [501877, 'OTRO CLIENTE SRL'],
    [500001, 'Cliente Uno'],
    [500002, 'Cliente Dos'],
  ],
};

/** Emula PROC_MCP_RESOLVER_NOMBRE(tipo, texto, límite, id) sobre NOMBRES. */
export function resolverSimulado([tipo, texto, limite, id]: ValorParametro[]): Fila[] {
  const fuente = NOMBRES[String(tipo)] ?? [];
  const plano = (v: string) => v.toLowerCase();
  const hallados =
    id !== null
      ? fuente.filter(([cod]) => cod === id).map(([cod, nombre]) => ({ cod, nombre, puntaje: 1 }))
      : fuente
          .filter(([, nombre]) => plano(nombre).includes(plano(String(texto))))
          .map(([cod, nombre]) => ({ cod, nombre, puntaje: plano(nombre) === plano(String(texto)) ? 1 : plano(nombre).startsWith(plano(String(texto))) ? 0.8 : 0.5 }));
  return hallados.slice(0, Number(limite)).map((h) => ({ ID: h.cod, NOMBRE: h.nombre, PUNTAJE: h.puntaje, TOTAL: hallados.length }));
}
