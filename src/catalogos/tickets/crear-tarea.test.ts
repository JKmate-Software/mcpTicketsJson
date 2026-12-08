import { describe, expect, it } from 'vitest';
import { accesoSimulado, conectarCliente, type ManejadorSp } from '../../../test/apoyo.js';
import { tareaSimulada } from '../../../test/datos/ticket-74836.js';
import { NOMBRES, resolverSimulado } from '../../../test/datos/tickets-simulados.js';
import { CacheCatalogos } from '../../busqueda/catalogo.js';
import type { Fila, ValorParametro } from '../../db/firebird.js';
import { crearCrearTarea, type ResultadoCrearTarea } from './crear-tarea.js';

const ZONA = 'America/Argentina/Buenos_Aires';

NOMBRES.desarrollador = [
  [100936, 'Andres Pelaez'],
  [1117419, 'Gustavo Oviedo'],
  [1117420, 'Gustavo Oviedo Ruiz'],
  [1117502, 'Gustavo Ríos'],
];
NOMBRES.tipoTarea = [
  [1, 'DESARROLLO'],
  [3, 'CONSULTORIA'],
];

/** Posición de cada parámetro de PROC_MCP_INS_TAREA. */
const P = { NOMBRE: 0, DESCRIPCION: 1, DESARROLLADOR: 2, RECLAMO: 3, TIPO: 4, HORAS: 5, COMPROMISO: 6, PRIORIDAD: 7 } as const;

const nombreDe = (tipo: string, id: unknown) => NOMBRES[tipo]?.find(([cod]) => cod === id)?.[1] ?? null;

/** PROC_MCP_INS_TAREA que "crea" la 6990 con lo recibido (sin desarrollador: el de la sesión, 100936). */
const insertarSimulado: ManejadorSp = (p: ValorParametro[]) => {
  const dev = p[P.DESARROLLADOR] ?? 100936;
  return [
    tareaSimulada({
      COD_ASIGNACION_JK3: 6990,
      NOMBRE: p[P.NOMBRE],
      DESCRIPCION: p[P.DESCRIPCION],
      ESTADO_ASIGNACION: 'POR INICIAR',
      COD_RECLAMO: p[P.RECLAMO],
      COD_DESARROLLADOR: dev,
      DESARROLLADOR: nombreDe('desarrollador', dev),
      COD_DESARROLLADOR_RESP: null,
      DESARROLLADOR_RESP: null,
      COD_TIPO_ASIGNACION_JK3: p[P.TIPO],
      TIPO_ASIGNACION: nombreDe('tipoTarea', p[P.TIPO]),
      HORAS_ESTIMADAS: p[P.HORAS],
      PRIORIDAD: p[P.PRIORIDAD],
      DIAS_SIN_MOVIMIENTO: 0,
    }),
  ];
};

const errorSp = (cod: string, mensaje: string, entidad: string | null = null): ManejadorSp => () => [{ RESULTADO: 0, MENSAJE_ERROR: mensaje, COD_ERROR: cod, ENTIDAD: entidad }];

async function crear(args: Record<string, unknown>, insertar: ManejadorSp = insertarSimulado) {
  const { acceso, llamadas, transacciones, contextos } = accesoSimulado({ PROC_MCP_INS_TAREA: insertar, PROC_MCP_RESOLVER_NOMBRE: resolverSimulado });
  const definicion = crearCrearTarea({ acceso, zonaHoraria: ZONA, cache: new CacheCatalogos() });
  const { cliente, eventos } = await conectarCliente([{ nombre: 'crear_tarea', titulo: 'Crear una tarea', descripcion: 'Crea una tarea', ...definicion }]);
  await cliente.listTools(); // el cliente valida structuredContent contra el outputSchema publicado
  const resultado = await cliente.callTool({ name: 'crear_tarea', arguments: args });
  const datos = resultado.structuredContent as unknown as ResultadoCrearTarea & { error?: { codigo: string; mensaje: string; detalle?: unknown } };
  const texto = (resultado.content as { text: string }[])[0]?.text ?? '';
  const insercion = llamadas.find((l) => l.nombre === 'PROC_MCP_INS_TAREA');
  return { resultado, datos, llamadas, insercion, transacciones, contextos, eventos, texto };
}

const BASE = { nombre: 'Revisar error', descripcion: 'Detalle del error' };

describe('crear_tarea', () => {
  it('vinculada a un ticket, para un desarrollador por nombre: resuelve antes, graba y devuelve la tarea', async () => {
    const { datos, insercion, transacciones, contextos, texto } = await crear({ ...BASE, desarrollador: 'Gustavo Oviedo', ticketId: 74836 });
    expect(datos.error).toBeUndefined();
    expect(datos.previsualizacion).toBe(false);
    expect(datos.tarea).toMatchObject({
      id: 6990,
      nombre: 'Revisar error',
      descripcion: 'Detalle del error',
      estado: 'POR INICIAR',
      ticketId: 74836,
      desarrollador: { id: 1117419, nombre: 'Gustavo Oviedo' },
    });
    expect(insercion?.escritura).toBe(true);
    expect(insercion?.parametros).toEqual(['Revisar error', 'Detalle del error', 1117419, 74836, null, null, null, null]);
    expect(transacciones).toEqual({ confirmadas: 1, deshechas: 0 });
    // Primero la lectura (nombres) y después la escritura, las dos con la identidad de la sesión.
    expect(contextos).toHaveLength(2);
    expect(contextos.every((c) => c.valores.COD_USUARIO === '15169')).toBe(true);
    expect(texto).toBe('Tarea #6990 "Revisar error" creada para Gustavo Oviedo, vinculada al ticket #74836, en POR INICIAR.');
  });

  it('sin desarrollador: "yo" por defecto, lo decide el SP con la sesión y no resuelve nada', async () => {
    const { datos, llamadas, insercion } = await crear(BASE);
    expect(llamadas.map((l) => l.nombre)).toEqual(['PROC_MCP_INS_TAREA']);
    expect(insercion?.parametros[P.DESARROLLADOR]).toBeNull();
    expect(datos.tarea).toMatchObject({ desarrollador: { id: 100936, nombre: 'Andres Pelaez' }, ticketId: null });
  });

  it('"yo" explícito o el id: se valida contra el alcance y se pasa el código', async () => {
    const yo = await crear({ ...BASE, desarrollador: 'yo' });
    const porId = await crear({ ...BASE, desarrollador: 100936 });
    expect(yo.insercion?.parametros[P.DESARROLLADOR]).toBe(100936);
    expect(porId.insercion?.parametros[P.DESARROLLADOR]).toBe(100936);
    expect(yo.datos.tarea).toMatchObject({ desarrollador: { id: 100936, nombre: 'Andres Pelaez' } });
  });

  it('nombre ambiguo: AMBIGUO con los candidatos y no se crea nada', async () => {
    const { datos, insercion, transacciones } = await crear({ ...BASE, desarrollador: 'Gustavo' });
    expect(datos.error?.codigo).toBe('AMBIGUO');
    expect((datos.error?.detalle as { candidatos: { nombre: string }[] }).candidatos.map((c) => c.nombre)).toEqual([
      'Gustavo Oviedo',
      'Gustavo Oviedo Ruiz',
      'Gustavo Ríos',
    ]);
    expect(insercion).toBeUndefined();
    expect(transacciones).toEqual({ confirmadas: 0, deshechas: 0 });
  });

  it('nombre completo entre parecidos: usa el exacto sin responder AMBIGUO', async () => {
    const { datos, insercion } = await crear({ ...BASE, desarrollador: 'gustavo oviedo' });
    expect(datos.error).toBeUndefined();
    expect(insercion?.parametros[P.DESARROLLADOR]).toBe(1117419);
  });

  it('tipo de tarea por nombre; uno que no existe responde NO_ENCONTRADO y no crea nada', async () => {
    const ok = await crear({ ...BASE, tipo: 'consultoria' });
    expect(ok.insercion?.parametros[P.TIPO]).toBe(3);
    expect(ok.datos.tarea).toMatchObject({ tipo: { id: 3, nombre: 'CONSULTORIA' } });

    const { datos, insercion } = await crear({ ...BASE, tipo: 'no existe' });
    expect(datos.error).toMatchObject({ codigo: 'NO_ENCONTRADO', detalle: { entidad: 'tipoTarea' } });
    expect(insercion).toBeUndefined();
  });

  it('ticket inexistente: NO_ENCONTRADO con entidad ticket y rollback', async () => {
    const { datos, transacciones } = await crear({ ...BASE, ticketId: 99999999 }, errorSp('NO_ENCONTRADO', 'El ticket 99999999 no existe', 'ticket'));
    expect(datos.error).toEqual({ codigo: 'NO_ENCONTRADO', mensaje: 'El ticket 99999999 no existe', detalle: { entidad: 'ticket' } });
    expect(transacciones).toEqual({ confirmadas: 0, deshechas: 1 });
  });

  it('externo con un ticket de otro cliente: SIN_ACCESO y rollback', async () => {
    const { datos, transacciones } = await crear({ ...BASE, ticketId: 74790 }, errorSp('SIN_ACCESO', 'No tenés acceso al ticket 74790'));
    expect(datos.error?.codigo).toBe('SIN_ACCESO');
    expect(transacciones).toEqual({ confirmadas: 0, deshechas: 1 });
  });

  it('caracteres fuera de ISO 8859-1: PARAMETRO_INVALIDO que los nombra, sin tocar la base', async () => {
    const { datos, llamadas } = await crear({ nombre: 'Pasar estado', descripcion: 'estado A → estado B, “con comillas”' });
    expect(datos.error?.codigo).toBe('PARAMETRO_INVALIDO');
    expect(datos.error?.mensaje).toContain('descripcion: "→" "“" "”"');
    expect(datos.error?.detalle).toEqual([{ campo: 'descripcion', caracteres: ['→', '“', '”'] }]);
    expect(llamadas).toHaveLength(0);
  });

  it('caracteres de ISO 8859-1 (acentos, ñ, «», °): llegan tal cual al SP', async () => {
    const descripcion = 'Pérez & Hijos: año 2026, «urgente», 90° y "comillas rectas" -> listo';
    const { datos, insercion } = await crear({ nombre: 'Corrección ñandú', descripcion });
    expect(datos.error).toBeUndefined();
    expect(insercion?.parametros.slice(0, 2)).toEqual(['Corrección ñandú', descripcion]);
    expect(datos.tarea).toMatchObject({ descripcion });
  });

  it('previsualizar: corre el alta real, la deshace y responde con id null', async () => {
    const { datos, insercion, transacciones, texto, eventos } = await crear({ ...BASE, ticketId: 74836, previsualizar: true });
    expect(insercion).toBeDefined();
    expect(transacciones).toEqual({ confirmadas: 0, deshechas: 1 });
    expect(datos.previsualizacion).toBe(true);
    expect(datos.tarea).toMatchObject({ id: null, nombre: 'Revisar error', estado: 'POR INICIAR' });
    expect(texto).toContain('Previsualización');
    expect(texto).toContain('No se grabó nada');
    expect(eventos.find((e) => e.evento === 'invocacion_tool')?.previsualizacion).toBe(true);
  });

  it('creada pero fuera del alcance de lectura: informa número y estado', async () => {
    const fuera: ManejadorSp = () => [{ RESULTADO: 1, COD_ASIGNACION_JK3: 6991, NOMBRE: null, ESTADO_ASIGNACION: 'POR INICIAR' } as Fila];
    const { datos, texto } = await crear(BASE, fuera);
    expect(datos.tarea).toEqual({ id: 6991, estado: 'POR INICIAR' });
    expect(texto).toBe('Tarea #6991 creada en POR INICIAR.');
  });

  it('valida la entrada: sin nombre o con horas negativas, PARAMETRO_INVALIDO sin llamar a la base', async () => {
    for (const args of [{ descripcion: 'x' }, { ...BASE, nombre: '  ' }, { ...BASE, horasEstimadas: -1 }, { ...BASE, otro: 1 }]) {
      const { datos, llamadas } = await crear(args);
      expect(datos.error?.codigo).toBe('PARAMETRO_INVALIDO');
      expect(llamadas).toHaveLength(0);
    }
  });
});
