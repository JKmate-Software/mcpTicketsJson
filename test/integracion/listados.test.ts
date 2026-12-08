import { afterAll, describe, expect, it } from 'vitest';
import type { AccesoDatos } from '../../src/db/firebird.js';
import type { ListadoTareas } from '../../src/catalogos/tickets/buscar-tareas.js';
import type { TareaDetalle } from '../../src/catalogos/tickets/obtener-tarea.js';
import type { ListadoTickets } from '../../src/catalogos/tickets/buscar-tickets.js';
import type { ResumenTickets } from '../../src/catalogos/tickets/resumir-tickets.js';
import type { ListadoPresupuestos } from '../../src/catalogos/tickets/listar-presupuestos.js';
import type { ResumenHoras } from '../../src/catalogos/tickets/resumir-horas.js';
import { mapearIndicadores, promedioEquipo, type MetricasTareas } from '../../src/catalogos/tickets/metricas-tareas.js';
import type { MetricasTickets } from '../../src/catalogos/tickets/metricas-tickets.js';
import type { FilaMetricasTareas } from '../../src/catalogos/tickets/comunes/sp-tickets.js';
import { contextoDeSesion } from '../../src/auth/sesion.js';
import { conectarCliente, toolsDe } from '../apoyo.js';
import { accesoDesdeEntorno, consultarDirecto, enEnsayoDirecto, hayProcedimientosMcp } from './base.js';

const hayMcp = await hayProcedimientosMcp();
/** Las lecturas agregadas de la etapa 3 (grupo G2 de tickets-etapa-3-facturacion-metricas). */
const hayMetricas =
  hayMcp &&
  Number(
    (
      await consultarDirecto<{ N: number }>(
        "SELECT COUNT(*) AS N FROM RDB$PROCEDURES WHERE RDB$PROCEDURE_NAME IN ('PROC_MCP_RES_HORAS', 'PROC_MCP_MET_TAREAS', 'PROC_MCP_MET_TICKETS')",
      )
    )[0]?.N,
  ) === 3;
/** El equipo de prueba se inserta y se deshace en una transacción: opt-in como los demás ensayos. */
const ensayar = process.env.MCP_PROBAR_ENSAYO === '1';

describe.skipIf(!hayMcp)('listados contra la base de desarrollo', { timeout: 120_000 }, () => {
  let acceso: AccesoDatos;
  afterAll(async () => acceso?.cerrar());

  async function llamar<T>(tool: string, args: Record<string, unknown>) {
    acceso ??= accesoDesdeEntorno();
    const { cliente, eventos } = await conectarCliente(await toolsDe('tickets', { acceso, zonaHoraria: 'America/Argentina/Buenos_Aires' }));
    await cliente.listTools();
    const resultado = await cliente.callTool({ name: tool, arguments: args });
    const detalle = eventos.find((e) => e.msg === 'Error inesperado en una tool') as { err?: { message?: string } } | undefined;
    expect(resultado.isError, `${JSON.stringify(resultado.structuredContent)} ${detalle?.err?.message ?? ''}`).toBeFalsy();
    const evento = eventos.find((e) => e.evento === 'invocacion_tool') as { duracionMs: number };
    return { datos: resultado.structuredContent as T, duracionMs: evento.duracionMs };
  }

  it('buscar_tickets sin filtros: solo abiertos, ordenados por actualización, con total', async () => {
    const { datos, duracionMs } = await llamar<ListadoTickets>('buscar_tickets', {});
    expect(datos.total).toBeGreaterThan(0);
    expect(datos.tickets.some((t) => ['FINALIZADO', 'CANCELADO'].includes(t.estado))).toBe(false);
    const fechas = datos.tickets.map((t) => Date.parse(t.actualizadoEn));
    expect([...fechas].sort((a, b) => b - a)).toEqual(fechas);
    console.info(`buscar_tickets sin filtros: ${datos.total} abiertos en ${duracionMs} ms`);
  });

  it('mis tickets en septiembre incluyen el #74836, con su agenda y sin presupuesto', async () => {
    const { datos } = await llamar<ListadoTickets>('buscar_tickets', {
      asignadoA: 15169,
      creadoDesde: '2026-09-01',
      creadoHasta: '2026-09-30',
      soloAbiertos: false,
      limite: 100,
    });
    const t = datos.tickets.find((x) => x.id === 74836);
    expect(t).toBeDefined();
    expect(t?.proximaAgenda).toEqual({ inicio: '2026-10-06T09:00:00-03:00', usuario: { id: 15169, nombre: 'Andres Pelaez' } });
    expect(t?.presupuesto).toBeNull();
    expect(datos.tickets.every((x) => x.asignadoA?.id === 15169 && x.creadoEn.startsWith('2026-09'))).toBe(true);
  });

  it('búsqueda por texto en título, sin acentos', async () => {
    const { datos, duracionMs } = await llamar<ListadoTickets>('buscar_tickets', { texto: 'asiento', soloAbiertos: false, limite: 100 });
    expect(datos.tickets.map((t) => t.id)).toContain(74836);
    console.info(`buscar_tickets texto=asiento: ${datos.total} en ${duracionMs} ms`);
  });

  it('búsqueda en mensajes (más lenta)', async () => {
    const { datos, duracionMs } = await llamar<ListadoTickets>('buscar_tickets', {
      texto: 'adjujnto imagen',
      buscarEnMensajes: true,
      asignadoA: 15169,
      soloAbiertos: false,
    });
    expect(datos.tickets.map((t) => t.id)).toContain(74836);
    console.info(`buscar_tickets buscarEnMensajes (asignado): ${duracionMs} ms`);
  });

  it('buscar_tareas del #74703: 4 tareas de varios desarrolladores, también las terminadas', async () => {
    const { datos } = await llamar<ListadoTareas>('buscar_tareas', { ticketId: 74703 });
    expect(datos.total).toBe(4);
    expect(datos.tareas.every((t) => t.ticketId === 74703)).toBe(true);
    expect(datos.tareas.find((t) => t.id === 6248)?.desarrollador).toEqual({ id: 100936, nombre: 'Andres Pelaez' });
  });

  it('buscar_tareas y obtener_tarea de un desarrollador que el usuario no administra en JK3', async () => {
    const [otro] = await consultarDirecto<{ COD: number }>(
      `SELECT FIRST 1 A.COD_DESARROLLADOR AS COD FROM ASIGNACION_JK3 A
       WHERE A.ESTADO_ASIGNACION NOT IN ('FINALIZADA', 'ARCHIVADO') AND A.COD_DESARROLLADOR <> 100936
         AND NOT EXISTS (SELECT 1 FROM ADMIN_DESARROLLADORES AD
                         WHERE AD.COD_DESARROLLADOR_ADMIN = 100936 AND AD.COD_DESARROLLADOR = A.COD_DESARROLLADOR)
       GROUP BY A.COD_DESARROLLADOR ORDER BY COUNT(*) DESC`,
    );
    expect(otro).toBeDefined();
    const { datos } = await llamar<ListadoTareas>('buscar_tareas', { desarrollador: otro!.COD, incluirDescansos: true });
    expect(datos.total).toBeGreaterThan(0);
    expect(datos.tareas.every((t) => t.desarrollador?.id === otro!.COD && !['FINALIZADA', 'ARCHIVADO'].includes(t.estado))).toBe(true);

    const tareaId = datos.tareas[0]!.id;
    const { datos: tarea } = await llamar<TareaDetalle>('obtener_tarea', { tareaId });
    expect(tarea).toMatchObject({ id: tareaId, desarrollador: { id: otro!.COD } });
    expect(tarea.comentarios.length).toBeLessThanOrEqual(Math.min(50, tarea.totalComentarios));
  });

  it('resumir_tickets: la suma de cada dimensión es igual al total', async () => {
    const { datos, duracionMs } = await llamar<ResumenTickets>('resumir_tickets', {
      agruparPor: ['estado', 'prioridad', 'sistema', 'cliente', 'asignado'],
    });
    const suma = (c: { cantidad: number }[] = []) => c.reduce((s, x) => s + x.cantidad, 0);
    for (const dim of [datos.porEstado, datos.porPrioridad, datos.porSistema, datos.porCliente, datos.porAsignado]) {
      expect(suma(dim)).toBe(datos.total);
    }
    expect(datos.porCliente!.length).toBeLessThanOrEqual(21);
    console.info(`resumir_tickets 5 dimensiones: ${datos.total} tickets en ${duracionMs} ms`);
  });

  // ---------------------------------------------------------------- etapa 2: colas, próxima acción y presupuestos

  it('colas: cancelados sin indicar soloAbiertos', async () => {
    const { datos, duracionMs } = await llamar<ListadoTickets>('buscar_tickets', { colas: ['cancelados'], limite: 10 });
    expect(datos.total).toBeGreaterThan(0);
    expect(datos.tickets.every((t) => t.estado === 'CANCELADO' && t.cola === 'cancelados' && t.proximaAccionDe === null)).toBe(true);
    console.info(`buscar_tickets colas=cancelados: ${datos.total} en ${duracionMs} ms`);
  });

  it('colas: dos a la vez, con OR', async () => {
    const { datos } = await llamar<ListadoTickets>('buscar_tickets', { colas: ['paraRevisar', 'paraAgendar'], limite: 100 });
    expect(datos.tickets.every((t) => t.cola === 'paraRevisar' || t.cola === 'paraAgendar')).toBe(true);
  });

  it('frenados por nosotros: proximaAccionDe equipo con días sin movimiento', async () => {
    const { datos, duracionMs } = await llamar<ListadoTickets>('buscar_tickets', { proximaAccionDe: 'equipo', diasSinMovimiento: 7, limite: 100 });
    expect(datos.tickets.every((t) => t.proximaAccionDe === 'equipo' && t.diasSinMovimiento >= 7)).toBe(true);
    console.info(`buscar_tickets proximaAccionDe=equipo, 7 días: ${datos.total} en ${duracionMs} ms`);
  });

  it('ticket cerrado sin próxima acción', async () => {
    const { datos } = await llamar<ListadoTickets>('buscar_tickets', { estados: ['FINALIZADO'], limite: 10 });
    expect(datos.tickets.length).toBeGreaterThan(0);
    expect(datos.tickets.every((t) => t.proximaAccionDe === null)).toBe(true);
  });

  it('resumir_tickets por cola y próxima acción: 8 colas, sumas iguales al total y masAntiguos ordenados', async () => {
    const { datos, duracionMs } = await llamar<ResumenTickets>('resumir_tickets', { agruparPor: ['cola', 'proximaAccionDe'] });
    const suma = (c: { cantidad: number }[] = []) => c.reduce((s, x) => s + x.cantidad, 0);
    expect(datos.porCola).toHaveLength(8);
    expect(suma(datos.porCola)).toBe(datos.total);
    expect(suma(datos.porProximaAccionDe)).toBe(datos.total);
    for (const c of datos.porCola!) {
      if (c.clave === null) {
        expect(c).not.toHaveProperty('masAntiguos');
        continue;
      }
      const dias = c.masAntiguos!.map((t) => t.antiguedadDias);
      expect(dias.length).toBe(Math.min(3, c.cantidad));
      expect([...dias].sort((a, b) => b - a)).toEqual(dias);
      if (c.cantidad === 0) expect(c.antiguedadPromedioDias).toBeNull();
    }
    console.info(`resumir_tickets cola + proximaAccionDe: ${datos.total} tickets en ${duracionMs} ms`);
  });

  it('listar_presupuestos pendientes: los más viejos primero, todos pendientes', async () => {
    const { datos, duracionMs } = await llamar<ListadoPresupuestos>('listar_presupuestos', { situacion: 'pendientes', limite: 100 });
    expect(datos.presupuestos.every((p) => p.estado === 'PENDIENTE' && p.aprobadoEn === null)).toBe(true);
    const dias = datos.presupuestos.map((p) => p.antiguedadDias);
    expect([...dias].sort((a, b) => b - a)).toEqual(dias);
    console.info(`listar_presupuestos pendientes: ${datos.total} en ${duracionMs} ms`);
  });

  it('listar_presupuestos aprobados sin factura y excedidos', async () => {
    const sinFactura = await llamar<ListadoPresupuestos>('listar_presupuestos', { situacion: 'aprobadosSinFactura', incluirHoras: true, limite: 100 });
    expect(sinFactura.datos.presupuestos.every((p) => p.estado === 'APROBADO' && p.horas !== undefined)).toBe(true);
    const excedidos = await llamar<ListadoPresupuestos>('listar_presupuestos', { situacion: 'excedidos', limite: 100 });
    expect(excedidos.datos.presupuestos.every((p) => p.estado === 'APROBADO' && (p.exceso?.horas ?? 0) > 0)).toBe(true);
    console.info(
      `listar_presupuestos aprobadosSinFactura+horas: ${sinFactura.datos.total} en ${sinFactura.duracionMs} ms; excedidos: ${excedidos.datos.total} en ${excedidos.duracionMs} ms`,
    );
  });
  // ---------------------------------------------------------------- etapa 3: horas y métricas

  const suma = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((s, x) => s + f(x), 0);

  it.skipIf(!hayMetricas)('resumir_horas: ranking de clientes con límite, grupos + fuera = total y facturables + no facturables = confiables', async () => {
    const { datos, duracionMs } = await llamar<ResumenHoras>('resumir_horas', { desde: '2026-09-01', hasta: '2026-11-30', agruparPor: ['cliente'], limite: 5 });
    const t = datos.totales;
    expect(datos.grupos.length).toBeLessThanOrEqual(5);
    const confiables = [...datos.grupos.map((g) => g.horasConfiables)];
    expect([...confiables].sort((a, b) => b - a)).toEqual(confiables);
    // Cada valor viene redondeado a dos decimales: la suma puede diferir en centésimos.
    expect(Math.abs(suma(datos.grupos, (g) => g.horasConfiables) + datos.fueraDelLimite!.horasConfiables - t.horasConfiables)).toBeLessThan(0.1);
    expect(Math.abs(suma(datos.grupos, (g) => g.horasDudosas) + datos.fueraDelLimite!.horasDudosas - t.horasDudosas)).toBeLessThan(0.1);
    expect(Math.abs(t.facturables.horasConfiables + t.noFacturables.horasConfiables - t.horasConfiables)).toBeLessThan(0.05);
    const m = t.noFacturables.porMotivo;
    expect(Math.abs(m.sinArticulo + m.sinCliente + m.sinTarea - t.noFacturables.horasConfiables)).toBeLessThan(0.05);
    console.info(`resumir_horas sep-nov por cliente (5): ${t.horasConfiables} h confiables, ${t.horasDudosas} h dudosas en ${duracionMs} ms`);
  });

  it.skipIf(!hayMetricas)('resumir_horas por facturable y sin período: mes en curso, grupos que suman las confiables', async () => {
    const { datos, duracionMs } = await llamar<ResumenHoras>('resumir_horas', { agruparPor: ['facturable'] });
    expect(datos.periodoPorDefecto).toBe(true);
    expect(datos.periodo.desde.endsWith('-01')).toBe(true);
    expect(Math.abs(suma(datos.grupos, (g) => g.horasConfiables) - datos.totales.horasConfiables)).toBeLessThan(0.1);
    for (const g of datos.grupos) expect(g.facturable ? g.motivoNoFacturable === null : g.motivoNoFacturable !== null).toBe(true);
    console.info(`resumir_horas mes en curso por facturable: ${datos.grupos.length} grupos en ${duracionMs} ms`);
  });

  it.skipIf(!hayMetricas)('metricas_tareas sep-nov por mes: los grupos suman las terminadas y no traen en curso ni vencidas', async () => {
    const { datos, duracionMs } = await llamar<MetricasTareas>('metricas_tareas', { desde: '2026-09-01', hasta: '2026-11-30', agruparPor: ['mes'] });
    expect(datos.alcance).toBe('todos'); // el usuario de prueba es administrador
    expect(datos.total.terminadas).toBeGreaterThan(0);
    expect(suma(datos.grupos, (g) => g.terminadas)).toBe(datos.total.terminadas);
    expect(datos.grupos.every((g) => g.enCurso === undefined && g.vencidas === undefined)).toBe(true);
    expect(datos.total.enCurso).toBeDefined();
    expect(datos.total.desvio.consideradas + datos.total.desvio.sinEstimacion).toBe(datos.total.terminadas);
    expect(datos.total.cumplimiento.consideradas + datos.total.cumplimiento.sinCompromiso).toBe(datos.total.terminadas);
    console.info(`metricas_tareas sep-nov por mes: ${datos.total.terminadas} terminadas en ${duracionMs} ms`);
  });

  it.skipIf(!hayMetricas)('metricas_tareas de "yo": comparación con el equipo o el motivo por el que no hay', async () => {
    const { datos } = await llamar<MetricasTareas>('metricas_tareas', { desarrollador: 'yo', desde: '2026-11-01', hasta: '2026-11-30', incluirReabiertas: true });
    if (datos.comparacion === null) expect(datos.motivoSinComparacion).toBeDefined();
    else expect(datos.comparacion?.integrantes).toBeGreaterThan(0);
    expect(datos.reabiertas!.length).toBeLessThanOrEqual(50);
    expect(datos.reabiertas!.every((r) => r.reabiertaEl >= '2026-11-01' && r.reabiertaEl <= '2026-11-30')).toBe(true);
  });

  it.skipIf(!hayMetricas)('metricas_tickets sep-nov por mes: abiertos del mes N = abiertos de N-1 + entrantes - cerrados de N', async () => {
    const { datos, duracionMs } = await llamar<MetricasTickets>('metricas_tickets', { desde: '2026-09-01', hasta: '2026-11-30', agruparPor: ['mes'] });
    expect(datos.grupos.map((g) => g.mes)).toEqual(['2026-09', '2026-10', '2026-11']);
    for (let i = 1; i < datos.grupos.length; i++) {
      const [antes, mes] = [datos.grupos[i - 1]!, datos.grupos[i]!];
      expect(mes.abiertos).toBe(antes.abiertos + mes.entrantes - mes.cerrados);
    }
    expect(datos.total.abiertos).toBe(datos.grupos.at(-1)!.abiertos);
    expect(datos.total.entrantes).toBe(suma(datos.grupos, (g) => g.entrantes));
    expect(datos.total.cerrados).toBe(suma(datos.grupos, (g) => g.cerrados));
    for (const g of datos.grupos) {
      expect(g.primeraRespuesta.consideradas + g.primeraRespuesta.sinRespuesta).toBe(g.entrantes);
      expect(g.resolucion.consideradas).toBe(g.cerrados - g.cancelados);
    }
    console.info(`metricas_tickets sep-nov por mes: abiertos ${datos.grupos.map((g) => g.abiertos).join('/')} en ${duracionMs} ms`);
  });

  it.skipIf(!hayMetricas)('metricas_tickets de noviembre por cliente: cada cliente con sus tiempos y sobre cuántos tickets', async () => {
    const { datos, duracionMs } = await llamar<MetricasTickets>('metricas_tickets', { desde: '2026-11-01', hasta: '2026-11-30', agruparPor: ['cliente'] });
    expect(datos.grupos.length).toBeGreaterThan(0);
    expect(suma(datos.grupos, (g) => g.entrantes)).toBe(datos.total.entrantes);
    for (const g of datos.grupos) {
      // Por cliente vienen también los que solo tienen abiertos de antes (su backlog); el filtro de movimiento es solo por mes.
      expect(g.entrantes + g.cerrados + g.abiertos).toBeGreaterThan(0);
      if (g.primeraRespuesta.consideradas === 0) expect(g.primeraRespuesta.horasPromedio).toBeNull();
    }
    console.info(`metricas_tickets noviembre por cliente: ${datos.grupos.length} clientes en ${duracionMs} ms`);
  });

  it.skipIf(!hayMetricas || !ensayar)('metricas_tareas de un líder con un equipo interno de prueba (insertado y deshecho en la misma transacción)', async () => {
    // Desarrolladores con horas en noviembre cuyo usuario no es administrador: el primero lidera el equipo.
    const devs = await consultarDirecto<{ COD_USUARIO: number; COD_DESARROLLADOR: number }>(
      `SELECT FIRST 4 MIN(U.COD_USUARIO) AS COD_USUARIO, U.COD_DESARROLLADOR
       FROM USUARIOS U JOIN HORARIOS_DESARROLLADORES H ON H.COD_DESARROLLADOR = U.COD_DESARROLLADOR
       WHERE COALESCE(U.ES_ADMIN, 0) = 0 AND H.HORARIO_INICIO >= '2026-11-01' AND H.HORARIO_INICIO < '2026-12-01'
       GROUP BY U.COD_DESARROLLADOR ORDER BY COUNT(*) DESC`,
    );
    expect(devs.length, 'hacen falta 4 desarrolladores no administradores con horas en noviembre').toBe(4);
    const [lider, ...resto] = devs as [(typeof devs)[number], ...typeof devs];
    const integrantes = [lider, ...resto.slice(0, 2)].map((d) => d.COD_DESARROLLADOR);
    const ajeno = resto[2]!.COD_DESARROLLADOR;
    const [{ ID }] = (await consultarDirecto<{ ID: number }>('SELECT COALESCE(MAX(COD_EQUIPO_DES), 0) + 1000 AS ID FROM EQUIPOS_DESARROLLADORES')) as [{ ID: number }];
    const contexto = contextoDeSesion({ codUsuario: lider.COD_USUARIO, codDesarrollador: lider.COD_DESARROLLADOR, codVendedor: null, transporte: 'stdio' });
    const met = 'SELECT * FROM PROC_MCP_MET_TAREAS(?, ?, ?, NULL, ?, 600, 0)';

    const { total, grupos, comparacion, fueraDeAlcance } = await enEnsayoDirecto(contexto, async (sql) => {
      // Id explícito: no consume generadores; las dos tablas no tienen triggers.
      await sql("INSERT INTO EQUIPOS_DESARROLLADORES (COD_EQUIPO_DES, DESCRIPCION, COD_CLIENTE, COD_DESARROLLADOR_LIDER) VALUES (?, 'TEST MCP interno', NULL, ?)", [ID, lider.COD_DESARROLLADOR]);
      for (const d of integrantes) await sql('INSERT INTO EQUIPOS_DES_INTEGRANTES (COD_EQUIPO_DES, COD_DESARROLLADOR) VALUES (?, ?)', [ID, d]);
      const porDev = await sql<FilaMetricasTareas>(met, ['2026-11-01', '2026-11-30', null, 'desarrollador']);
      const persona = await sql<FilaMetricasTareas>(met, ['2026-11-01', '2026-11-30', integrantes[1], null]);
      const ajena = await sql<{ RESULTADO: number; COD_ERROR: string | null }>(met, ['2026-11-01', '2026-11-30', ajeno, null]);
      return {
        total: porDev.find((f) => f.FILA.trim() === 'TOTAL'),
        grupos: porDev.filter((f) => f.FILA.trim() === 'GRUPO'),
        comparacion: persona.find((f) => f.FILA.trim() === 'EQUIPO'),
        fueraDeAlcance: ajena[0],
      };
    });

    expect(total?.ALCANCE?.trim()).toBe('equipo');
    const vistos = grupos.map((g) => g.COD_DESARROLLADOR);
    expect(vistos.every((d) => d !== null && integrantes.includes(d))).toBe(true);
    expect(vistos).toContain(lider.COD_DESARROLLADOR);
    expect(mapearIndicadores(total).terminadas).toBe(suma(grupos, (g) => g.TERMINADAS ?? 0));
    expect(comparacion, 'la persona integra el equipo de prueba: tiene que venir la fila EQUIPO').toBeDefined();
    expect(promedioEquipo(comparacion!)?.integrantes).toBe(integrantes.length);
    expect(fueraDeAlcance).toMatchObject({ RESULTADO: 0 });
    expect(fueraDeAlcance?.COD_ERROR?.trim()).toBe('SIN_ACCESO');
    // Después del rollback, el equipo de prueba no existe.
    const quedo = await consultarDirecto<{ N: number }>(`SELECT COUNT(*) AS N FROM EQUIPOS_DESARROLLADORES WHERE COD_EQUIPO_DES = ${ID}`);
    expect(Number(quedo[0]?.N)).toBe(0);
  });
});
