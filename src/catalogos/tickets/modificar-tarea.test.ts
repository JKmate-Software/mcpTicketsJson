import { describe, expect, it } from 'vitest';
import { accesoSimulado, conectarCliente, type ManejadorSp } from '../../../test/apoyo.js';
import { tareaSimulada } from '../../../test/datos/ticket-74836.js';
import { NOMBRES, resolverSimulado } from '../../../test/datos/tickets-simulados.js';
import { CacheCatalogos } from '../../busqueda/catalogo.js';
import type { Fila, ValorParametro } from '../../db/firebird.js';
import { ESTADOS_TAREA } from './comunes/esquemas-tickets.js';
import { crearModificarTarea, type ResultadoModificarTarea } from './modificar-tarea.js';

const ZONA = 'America/Argentina/Buenos_Aires';

NOMBRES.desarrollador = [
  [100936, 'Andres Pelaez'],
  [1117419, 'Gustavo Oviedo'],
  [1117502, 'Gustavo Ríos'],
];

/** Posición de cada parámetro de PROC_MCP_UPD_TAREA. */
const P = { TAREA: 0, NOMBRE: 1, DESCRIPCION: 2, DESARROLLADOR: 3, TIPO: 4, HORAS: 5, COMPROMISO: 6, PRIORIDAD: 7, ESTADO: 8, POSICION: 9 } as const;

/** Alias fijos de columnaTablero (design D6), como los resuelve PROC_MCP_RESOLVER_NOMBRE. */
const COLUMNAS: [string, string][] = [
  ['por iniciar', 'POR INICIAR'],
  ['en curso', 'INICIADA'],
  ['reabierta', 'REABIERTO'],
  ['en revision', 'FINALIZA DESARROLLO'],
  ['terminada', 'FINALIZADA'],
  ['archivada', 'ARCHIVADO'],
];

const resolverConColumnas: ManejadorSp = (p: ValorParametro[]) => {
  if (p[0] !== 'columnaTablero') return resolverSimulado(p);
  const texto = String(p[1]).toLowerCase();
  const hallados = COLUMNAS.map(([alias, estado], i) => ({ id: i + 1, alias, estado })).filter((c) => c.alias.includes(texto) || c.estado.toLowerCase().includes(texto));
  return hallados.map((c) => ({ ID: c.id, NOMBRE: c.estado, PUNTAJE: c.alias === texto || c.estado.toLowerCase() === texto ? 1 : 0.8, TOTAL: hallados.length }));
};

/** Tarea 6892 en POR INICIAR, de Andres Pelaez, vinculada al 74836. */
const ACTUAL = { COD_ASIGNACION_JK3: 6892, NOMBRE: 'Agregar X', ESTADO_ASIGNACION: 'POR INICIAR', COD_RECLAMO: 74836 };

/**
 * PROC_MCP_UPD_TAREA: aplica lo recibido sobre la tarea actual y arma CAMBIOS como el SP (solo lo que
 * difiere). `forzar`: el estado efectivo que deja JK3, sin importar el pedido.
 */
function modificarSimulado(forzar?: string): ManejadorSp {
  return (p: ValorParametro[]) => {
    const cambios: string[] = [];
    if (p[P.NOMBRE] !== null && p[P.NOMBRE] !== ACTUAL.NOMBRE) cambios.push('nombre');
    if (p[P.DESARROLLADOR] !== null && p[P.DESARROLLADOR] !== 100936) cambios.push('desarrollador');
    if (p[P.HORAS] !== null) cambios.push('horasEstimadas');
    if (p[P.ESTADO] !== null && p[P.ESTADO] !== ACTUAL.ESTADO_ASIGNACION) cambios.push('estado');
    if (p[P.POSICION] !== null) cambios.push('posicion');
    const dev = (p[P.DESARROLLADOR] as number | null) ?? 100936;
    return [
      tareaSimulada({
        ...ACTUAL,
        NOMBRE: p[P.NOMBRE] ?? ACTUAL.NOMBRE,
        ESTADO_ASIGNACION: forzar ?? p[P.ESTADO] ?? ACTUAL.ESTADO_ASIGNACION,
        COD_DESARROLLADOR: dev,
        DESARROLLADOR: NOMBRES.desarrollador!.find(([cod]) => cod === dev)?.[1] ?? null,
        HORAS_ESTIMADAS: p[P.HORAS] ?? 2,
        CAMBIOS: cambios.join(','),
      }),
    ];
  };
}

async function modificar(args: Record<string, unknown>, actualizar: ManejadorSp = modificarSimulado()) {
  const { acceso, llamadas, transacciones, contextos } = accesoSimulado({ PROC_MCP_UPD_TAREA: actualizar, PROC_MCP_RESOLVER_NOMBRE: resolverConColumnas });
  const definicion = crearModificarTarea({ acceso, zonaHoraria: ZONA, cache: new CacheCatalogos() });
  const { cliente } = await conectarCliente([{ nombre: 'modificar_tarea', titulo: 'Modificar una tarea', descripcion: 'Modifica una tarea', ...definicion }]);
  const { tools } = await cliente.listTools(); // el cliente valida structuredContent contra el outputSchema publicado
  const resultado = await cliente.callTool({ name: 'modificar_tarea', arguments: args });
  const datos = resultado.structuredContent as unknown as ResultadoModificarTarea & { error?: { codigo: string; mensaje: string; detalle?: unknown } };
  const texto = (resultado.content as { text: string }[])[0]?.text ?? '';
  const cambio = llamadas.find((l) => l.nombre === 'PROC_MCP_UPD_TAREA');
  return { tools, datos, llamadas, cambio, transacciones, contextos, texto };
}

describe('modificar_tarea', () => {
  it('columnaTablero "en curso": resuelve la columna al estado INICIADA y la tarea queda en INICIADA', async () => {
    const { datos, cambio, transacciones, texto } = await modificar({ tareaId: 6892, columnaTablero: 'en curso' });
    expect(datos.error).toBeUndefined();
    expect(cambio?.escritura).toBe(true);
    expect(cambio?.parametros).toEqual([6892, null, null, null, null, null, null, null, 'INICIADA', null]);
    expect(datos).toMatchObject({ previsualizacion: false, tarea: { id: 6892, estado: 'INICIADA' }, cambios: ['estado'] });
    expect(transacciones).toEqual({ confirmadas: 1, deshechas: 0 });
    expect(texto).toBe('Tarea #6892 "Agregar X": cambia estado. Estado: INICIADA.');
  });

  it('columna "archivada" y posición dentro de la columna', async () => {
    const { cambio, datos } = await modificar({ tareaId: 6892, columnaTablero: 'archivada', posicion: 3 });
    expect(cambio?.parametros.slice(P.ESTADO)).toEqual(['ARCHIVADO', 3]);
    expect(datos.cambios).toEqual(['estado', 'posicion']);
  });

  it('estado forzado por JK3: informa el estado efectivo, no el pedido', async () => {
    const { datos, texto } = await modificar({ tareaId: 6892, columnaTablero: 'en curso' }, modificarSimulado('FINALIZADA'));
    expect(datos.tarea).toMatchObject({ estado: 'FINALIZADA' });
    expect(texto).toContain('se pidió INICIADA; JK3 la dejó en FINALIZADA');
  });

  it('estado inexistente: PARAMETRO_INVALIDO con la lista de estados válidos y sin tocar la base', async () => {
    const { datos, llamadas } = await modificar({ tareaId: 6892, estado: 'TERMINADA' });
    expect(datos.error?.codigo).toBe('PARAMETRO_INVALIDO');
    expect(datos.error?.mensaje).toContain(ESTADOS_TAREA.join(', '));
    expect(llamadas).toHaveLength(0);
  });

  it('estado válido en minúsculas: se normaliza', async () => {
    const { cambio } = await modificar({ tareaId: 6892, estado: 'finaliza desarrollo' });
    expect(cambio?.parametros[P.ESTADO]).toBe('FINALIZA DESARROLLO');
  });

  it('sin ningún cambio, o con estado y columnaTablero a la vez: PARAMETRO_INVALIDO', async () => {
    for (const args of [{ tareaId: 6892 }, { tareaId: 6892, previsualizar: true }, { tareaId: 6892, estado: 'INICIADA', columnaTablero: 'en curso' }]) {
      const { datos, llamadas } = await modificar(args);
      expect(datos.error?.codigo).toBe('PARAMETRO_INVALIDO');
      expect(llamadas).toHaveLength(0);
    }
  });

  it('reasignar por nombre: ambiguo responde AMBIGUO sin modificar; el exacto se usa', async () => {
    const ambiguo = await modificar({ tareaId: 6892, desarrollador: 'Gustavo' });
    expect(ambiguo.datos.error?.codigo).toBe('AMBIGUO');
    expect(ambiguo.cambio).toBeUndefined();

    const { datos, cambio } = await modificar({ tareaId: 6892, desarrollador: 'Gustavo Oviedo', horasEstimadas: 6 });
    expect(cambio?.parametros[P.DESARROLLADOR]).toBe(1117419);
    expect(cambio?.parametros[P.HORAS]).toBe(6);
    expect(datos).toMatchObject({ tarea: { desarrollador: { id: 1117419, nombre: 'Gustavo Oviedo' }, horasEstimadas: 6 }, cambios: ['desarrollador', 'horasEstimadas'] });
  });

  it('columna inexistente: NO_ENCONTRADO con entidad columnaTablero', async () => {
    const { datos, cambio } = await modificar({ tareaId: 6892, columnaTablero: 'inexistente' });
    expect(datos.error).toMatchObject({ codigo: 'NO_ENCONTRADO', detalle: { entidad: 'columnaTablero' } });
    expect(cambio).toBeUndefined();
  });

  it('valores iguales a los actuales: cambios vacío', async () => {
    const { datos, texto } = await modificar({ tareaId: 6892, nombre: 'Agregar X' });
    expect(datos.cambios).toEqual([]);
    expect(texto).toContain('sin cambios');
  });

  it('previsualizar: corre la modificación real, la deshace y conserva el número', async () => {
    const { datos, transacciones, texto } = await modificar({ tareaId: 6892, columnaTablero: 'terminada', previsualizar: true });
    expect(transacciones).toEqual({ confirmadas: 0, deshechas: 1 });
    expect(datos).toMatchObject({ previsualizacion: true, tarea: { id: 6892, estado: 'FINALIZADA' }, cambios: ['estado'] });
    expect(texto).toContain('No se grabó nada');
  });

  it('error del SP (tarea de otro alcance): SIN_ACCESO y rollback', async () => {
    const sinAcceso: ManejadorSp = () => [{ RESULTADO: 0, MENSAJE_ERROR: 'No tenés acceso a la tarea 6892', COD_ERROR: 'SIN_ACCESO', ENTIDAD: null }];
    const { datos, transacciones } = await modificar({ tareaId: 6892, nombre: 'Otro' }, sinAcceso);
    expect(datos.error).toEqual({ codigo: 'SIN_ACCESO', mensaje: 'No tenés acceso a la tarea 6892' });
    expect(transacciones).toEqual({ confirmadas: 0, deshechas: 1 });
  });

  it('reasignada a un desarrollador que la sesión ya no lee: informa número y estado', async () => {
    const fuera: ManejadorSp = () => [{ RESULTADO: 1, COD_ASIGNACION_JK3: 6892, NOMBRE: null, ESTADO_ASIGNACION: 'POR INICIAR', CAMBIOS: 'desarrollador' } as Fila];
    const { datos, texto } = await modificar({ tareaId: 6892, desarrollador: 1117419 }, fuera);
    expect(datos).toMatchObject({ tarea: { id: 6892, estado: 'POR INICIAR' }, cambios: ['desarrollador'] });
    expect(texto).toContain('Ya no está a tu alcance');
  });

  it('caracteres fuera de ISO 8859-1 en el nombre: PARAMETRO_INVALIDO sin tocar la base', async () => {
    const { datos, llamadas } = await modificar({ tareaId: 6892, nombre: 'Paso A → B' });
    expect(datos.error?.detalle).toEqual([{ campo: 'nombre', caracteres: ['→'] }]);
    expect(llamadas).toHaveLength(0);
  });

  it('annotations: escritura destructiva y no idempotente', async () => {
    const { tools } = await modificar({ tareaId: 6892, nombre: 'Agregar X' });
    expect(tools[0]?.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true, idempotentHint: false });
  });
});
