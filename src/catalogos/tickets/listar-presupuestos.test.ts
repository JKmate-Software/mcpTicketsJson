import { describe, expect, it } from 'vitest';
import { accesoSimulado, conectarCliente, r, toolDe } from '../../../test/apoyo.js';
import { resolverSimulado } from '../../../test/datos/tickets-simulados.js';
import type { Fila, ValorParametro } from '../../db/firebird.js';
import type { ListadoPresupuestos } from './listar-presupuestos.js';

const ZONA = 'America/Argentina/Buenos_Aires';

/** Presupuesto simulado: lo que PROC_MCP_LIST_PRESUPUESTOS sabe de cada uno. */
interface Presup {
  ticket: [number, string];
  cliente: [number, string];
  contacto: string;
  nro: string;
  fecha: string;
  estado: 'PENDIENTE' | 'APROBADO' | 'RECHAZADO';
  importe: number;
  aprobo: string | null;
  antiguedad: number;
  facturado?: boolean;
  /** [horas presupuestadas, minutos confiables, minutos dudosos] */
  horas?: [number, number, number];
}

const OTRO: [number, string] = [501877, 'OTRO CLIENTE SRL'];
const UNO: [number, string] = [500001, 'Cliente Uno'];

const BASE: Presup[] = [
  { ticket: [74111, 'Configuración de alertas'], cliente: OTRO, contacto: 'María', nro: 'P-0001-00000067', fecha: '2026-11-20', estado: 'PENDIENTE', importe: 150000, aprobo: null, antiguedad: 17 },
  { ticket: [74790, 'no imprime factura B'], cliente: OTRO, contacto: '', nro: 'P-0001-00000070', fecha: '2026-12-03', estado: 'PENDIENTE', importe: 30000, aprobo: null, antiguedad: 4 },
  { ticket: [74500, 'consulta stock'], cliente: UNO, contacto: 'Juan', nro: 'P-0001-00000050', fecha: '2026-10-01', estado: 'RECHAZADO', importe: 10000, aprobo: null, antiguedad: 67 },
  {
    ticket: [74836, 'error al cargar asiento'],
    cliente: UNO,
    contacto: 'Juan',
    nro: 'P-0001-00000060',
    fecha: '2026-11-01',
    estado: 'APROBADO',
    importe: 80000,
    aprobo: '2026-11-05 10:30:00',
    antiguedad: 32,
    horas: [10, 900, 120],
  },
  {
    ticket: [73000, 'listado de cobranzas'],
    cliente: UNO,
    contacto: 'Juan',
    nro: 'P-0001-00000040',
    fecha: '2026-06-01',
    estado: 'APROBADO',
    importe: 50000,
    aprobo: '2026-06-02 09:00:00',
    antiguedad: 188,
    facturado: true,
    horas: [5, 600, 0],
  },
];

/** Emula PROC_MCP_LIST_PRESUPUESTOS (42): perfil 2 → SIN_ACCESO; situaciones, orden y horas. */
function presupuestosSimulados(presupuestos: Presup[], perfil: 0 | 2 = 0) {
  return (p: ValorParametro[]): Fila[] => {
    const [situacion, cliente, ticket, antiguedadMin, incluirHoras, umbral, limite, desplazamiento] = p as [
      string, number | null, number | null, number | null, number, number, number, number,
    ];
    if (perfil === 2) return [{ RESULTADO: 0, MENSAJE_ERROR: 'Un usuario de cliente no puede consultar presupuestos', COD_ERROR: 'SIN_ACCESO', ENTIDAD: null }];
    if (!(umbral > 0)) return [{ RESULTADO: 0, MENSAJE_ERROR: 'Falta el umbral', COD_ERROR: 'INVALIDO' }];
    const conHoras = situacion === 'excedidos' || incluirHoras === 1;
    const exceso = (x: Presup) => (x.horas ? x.horas[1] / 60 - x.horas[0] : null);
    const filtrados = presupuestos
      .filter((x) =>
        situacion === 'pendientes'
          ? x.estado === 'PENDIENTE'
          : situacion === 'aprobadosSinFactura'
            ? x.estado === 'APROBADO' && !x.facturado
            : x.estado === 'APROBADO' && (exceso(x) ?? 0) > 0,
      )
      .filter((x) => (cliente === null || x.cliente[0] === cliente) && (ticket === null || x.ticket[0] === ticket))
      .filter((x) => antiguedadMin === null || x.antiguedad >= antiguedadMin)
      .sort((a, b) =>
        situacion === 'excedidos' ? (exceso(b) ?? 0) / (b.horas?.[0] ?? 1) - (exceso(a) ?? 0) / (a.horas?.[0] ?? 1) : b.antiguedad - a.antiguedad,
      );
    return filtrados.slice(desplazamiento, desplazamiento + limite).map((x) => {
      const e = exceso(x);
      return {
        RESULTADO: 1,
        MENSAJE_ERROR: '',
        COD_ERROR: null,
        ENTIDAD: null,
        TOTAL: filtrados.length,
        COD_RECLAMO: x.ticket[0],
        TITULO: x.ticket[1],
        COD_CLIENTE: x.cliente[0],
        CLIENTE: x.cliente[1],
        CONTACTO: x.contacto,
        NRO_COMPROBANTE: x.nro.padEnd(15, ' '),
        FECHA: r(`${x.fecha} 00:00:00`),
        ESTADO: x.estado,
        IMPORTE: x.importe,
        FECHA_HORA_APROBO: x.aprobo ? r(x.aprobo) : null,
        ANTIGUEDAD_DIAS: x.antiguedad,
        HORAS_PRESUPUESTADAS: conHoras ? (x.horas?.[0] ?? null) : null,
        MIN_CONFIABLES: conHoras ? (x.horas?.[1] ?? 0) : null,
        MIN_DUDOSOS: conHoras ? (x.horas?.[2] ?? 0) : null,
        EXCESO_HORAS: conHoras && e !== null ? Math.round(e * 100) / 100 : null,
        EXCESO_PORCENTAJE: conHoras && e !== null && x.horas?.[0] ? Math.round((e / x.horas[0]) * 1000) / 10 : null,
      };
    });
  };
}

async function listar(args: Record<string, unknown>, opciones: { perfil?: 0 | 2; presupuestos?: Presup[]; horasDudosasMaxHoras?: number } = {}) {
  const { acceso, llamadas } = accesoSimulado({
    PROC_MCP_LIST_PRESUPUESTOS: presupuestosSimulados(opciones.presupuestos ?? BASE, opciones.perfil ?? 0),
    PROC_MCP_RESOLVER_NOMBRE: resolverSimulado,
  });
  const deps = { acceso, zonaHoraria: ZONA, ...(opciones.horasDudosasMaxHoras ? { horasDudosasMaxHoras: opciones.horasDudosasMaxHoras } : {}) };
  const { cliente } = await conectarCliente([await toolDe('tickets', 'listar_presupuestos', deps)]);
  const resultado = await cliente.callTool({ name: 'listar_presupuestos', arguments: args });
  const texto = (resultado.content as { text: string }[])[0]?.text ?? '';
  const listado = llamadas.filter((l) => l.nombre === 'PROC_MCP_LIST_PRESUPUESTOS');
  return { resultado, datos: resultado.structuredContent as unknown as ListadoPresupuestos, llamadas, listado, texto };
}

const codigoError = (r: unknown) => (r as { structuredContent?: { error?: { codigo: string } } }).structuredContent?.error?.codigo;

describe('listar_presupuestos', () => {
  it('pendientes hace más de 10 días: con cliente, ticket, importe y fecha, sin horas', async () => {
    const { datos, listado } = await listar({ situacion: 'pendientes', antiguedadMinimaDias: 10 });
    expect(listado[0]?.parametros).toEqual(['pendientes', null, null, 10, 0, 600, 20, 0]);
    expect(datos).toEqual({
      total: 1,
      limite: 20,
      desplazamiento: 0,
      hayMas: false,
      presupuestos: [
        {
          ticket: { id: 74111, titulo: 'Configuración de alertas' },
          cliente: { id: 501877, nombre: 'OTRO CLIENTE SRL' },
          contacto: 'María',
          comprobante: 'P-0001-00000067',
          fecha: '2026-11-20',
          estado: 'PENDIENTE',
          importe: 150000,
          aprobadoEn: null,
          antiguedadDias: 17,
        },
      ],
    });
  });

  it('los más viejos primero; el rechazado no aparece; contacto vacío → null', async () => {
    const { datos, texto } = await listar({ situacion: 'pendientes' });
    expect(datos.presupuestos.map((p) => p.ticket.id)).toEqual([74111, 74790]);
    expect(datos.presupuestos[1]?.contacto).toBeNull();
    expect(texto).toBe(
      '2 presupuestos pendientes de aprobación (mostrando 1–2). P-0001-00000067 ticket #74111 OTRO CLIENTE SRL $150000, 17 días; P-0001-00000070 ticket #74790 OTRO CLIENTE SRL $30000, 4 días.',
    );
  });

  it('aprobados sin factura: con fecha de aprobación; el ticket facturado no aparece', async () => {
    const { datos } = await listar({ situacion: 'aprobadosSinFactura' });
    expect(datos.presupuestos).toHaveLength(1);
    expect(datos.presupuestos[0]).toMatchObject({ ticket: { id: 74836 }, importe: 80000, aprobadoEn: '2026-11-05T10:30:00-03:00', antiguedadDias: 32 });
    expect(datos.presupuestos[0]).not.toHaveProperty('horas');
  });

  it('incluirHoras: horas presupuestadas, confiables y dudosas, y el exceso', async () => {
    const { datos, listado } = await listar({ situacion: 'aprobadosSinFactura', incluirHoras: true });
    expect(listado[0]?.parametros[4]).toBe(1);
    expect(datos.presupuestos[0]).toMatchObject({ horas: { presupuestadas: 10, confiables: 15, dudosas: 2 }, exceso: { horas: 5, porcentaje: 50 } });
  });

  it('excedidos: trae las horas sin pedirlas; el umbral de horas dudosas sale de la configuración', async () => {
    const { datos, listado, texto } = await listar({ situacion: 'excedidos' }, { horasDudosasMaxHoras: 8 });
    expect(listado[0]?.parametros[5]).toBe(480);
    expect(datos.presupuestos.map((p) => p.ticket.id)).toEqual([73000, 74836]);
    expect(datos.presupuestos[0]?.horas).toEqual({ presupuestadas: 5, confiables: 10, dudosas: 0 });
    expect(texto).toContain('excedidos en horas');
    expect(texto).toContain('exceso 5 h (100%)');
  });

  it('cliente por nombre y por código, y ticket', async () => {
    const porNombre = await listar({ situacion: 'pendientes', cliente: 'otro cliente' });
    expect(porNombre.listado[0]?.parametros[1]).toBe(501877);
    expect(porNombre.datos.presupuestos.every((p) => p.cliente.id === 501877)).toBe(true);
    expect((await listar({ situacion: 'pendientes', cliente: 500001 })).datos.total).toBe(0);
    expect((await listar({ situacion: 'pendientes', ticketId: 74790 })).datos.presupuestos.map((p) => p.ticket.id)).toEqual([74790]);
    expect(codigoError((await listar({ situacion: 'pendientes', cliente: 'inexistente' })).resultado)).toBe('NO_ENCONTRADO');
  });

  it('situación obligatoria y válida; antigüedad no negativa → PARAMETRO_INVALIDO sin ir a la base', async () => {
    for (const args of [{}, { situacion: 'vencidos' }, { situacion: 'pendientes', antiguedadMinimaDias: -1 }, { situacion: 'pendientes', otro: 1 }]) {
      const { resultado, listado } = await listar(args);
      expect(codigoError(resultado)).toBe('PARAMETRO_INVALIDO');
      expect(listado).toHaveLength(0);
    }
  });

  it('usuario de cliente → SIN_ACCESO', async () => {
    expect(codigoError((await listar({ situacion: 'pendientes' }, { perfil: 2 })).resultado)).toBe('SIN_ACCESO');
  });

  it('paginación: desplazamiento más allá del final informa el total', async () => {
    const muchos: Presup[] = Array.from({ length: 25 }, (_, i) => ({ ...BASE[0]!, nro: `P-0001-${String(i).padStart(8, '0')}`, antiguedad: 100 - i }));
    const segunda = await listar({ situacion: 'pendientes', limite: 20, desplazamiento: 20 }, { presupuestos: muchos });
    expect(segunda.datos).toMatchObject({ total: 25, hayMas: false });
    expect(segunda.datos.presupuestos).toHaveLength(5);
    const fuera = await listar({ situacion: 'pendientes', desplazamiento: 100 }, { presupuestos: muchos });
    expect(fuera.datos).toMatchObject({ total: 25, hayMas: false, presupuestos: [] });
    expect(fuera.listado).toHaveLength(2);
  });

  it('solo lectura', async () => {
    const { acceso } = accesoSimulado({});
    const { cliente } = await conectarCliente([await toolDe('tickets', 'listar_presupuestos', { acceso, zonaHoraria: ZONA })]);
    const tool = (await cliente.listTools()).tools.find((t) => t.name === 'listar_presupuestos');
    expect(tool?.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
  });
});
