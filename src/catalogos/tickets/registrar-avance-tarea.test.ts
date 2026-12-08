import { describe, expect, it } from 'vitest';
import { accesoSimulado, conectarCliente, type ManejadorSp } from '../../../test/apoyo.js';
import { CacheCatalogos } from '../../busqueda/catalogo.js';
import type { ValorParametro } from '../../db/firebird.js';
import { crearRegistrarAvanceTarea, type ResultadoAvanceTarea } from './registrar-avance-tarea.js';

const ZONA = 'America/Argentina/Buenos_Aires';

/** Posición de cada parámetro de PROC_MCP_INS_AVANCE_TAREA. */
const P = { TAREA: 0, COMENTARIO: 1, ESTADO: 2, MENSAJE: 3 } as const;

/** Comentario que la tarea 6979 ya tiene (el de inicio de un change). */
const COMENTARIO_INICIO = 'Inicio del change agregar-x';

/**
 * PROC_MCP_INS_AVANCE_TAREA simulado sobre la tarea 6979 (ticket 75480, INICIADA): el comentario de
 * inicio ya existe como #88121; uno nuevo sale #88200 y el mensaje #17411.
 */
const avanceSimulado: ManejadorSp = (p: ValorParametro[]) => {
  const yaExistia = p[P.COMENTARIO] === COMENTARIO_INICIO;
  return [
    {
      COD_MENSAJES_ASIGNACION: yaExistia ? 88121 : 88200,
      YA_EXISTIA: yaExistia ? 1 : 0,
      ESTADO_ASIGNACION: (p[P.ESTADO] as string | null) ?? 'INICIADA',
      COD_RECLAMO: 75480,
      COD_MENSAJE_CLIENTE: p[P.MENSAJE] === null ? null : 17411,
    },
  ];
};

const errorSp = (cod: string, mensaje: string, entidad: string | null = null): ManejadorSp => () => [{ RESULTADO: 0, MENSAJE_ERROR: mensaje, COD_ERROR: cod, ENTIDAD: entidad }];

async function avanzar(args: Record<string, unknown>, sp: ManejadorSp = avanceSimulado) {
  const { acceso, llamadas, transacciones } = accesoSimulado({ PROC_MCP_INS_AVANCE_TAREA: sp });
  const definicion = crearRegistrarAvanceTarea({ acceso, zonaHoraria: ZONA, cache: new CacheCatalogos() });
  const { cliente, eventos } = await conectarCliente([{ nombre: 'registrar_avance_tarea', titulo: 'Registrar avance', descripcion: 'Registra el avance de una tarea', ...definicion }]);
  await cliente.listTools(); // el cliente valida structuredContent contra el outputSchema publicado
  const resultado = await cliente.callTool({ name: 'registrar_avance_tarea', arguments: args });
  const datos = resultado.structuredContent as unknown as ResultadoAvanceTarea & { error?: { codigo: string; mensaje: string; detalle?: unknown } };
  const texto = (resultado.content as { text: string }[])[0]?.text ?? '';
  const llamada = llamadas.find((l) => l.nombre === 'PROC_MCP_INS_AVANCE_TAREA');
  return { datos, llamadas, llamada, transacciones, eventos, texto };
}

const CIERRE = { tareaId: 6979, comentario: 'Cierre: se corrigió el cálculo del asiento', estado: 'FINALIZADA', mensajeAlCliente: 'Ya está resuelto' };

describe('registrar_avance_tarea', () => {
  it('comentario de inicio repetido: no lo duplica e informa yaExistia con el existente', async () => {
    const { datos, transacciones, texto } = await avanzar({ tareaId: 6979, comentario: COMENTARIO_INICIO });
    expect(datos.error).toBeUndefined();
    expect(datos).toEqual({ previsualizacion: false, comentario: { id: 88121, yaExistia: true }, estado: 'INICIADA', mensajeAlCliente: null });
    expect(transacciones).toEqual({ confirmadas: 1, deshechas: 0 });
    expect(texto).toBe('Tarea #6979: el comentario ya existía (#88121), no se duplicó; estado INICIADA.');
  });

  it('cierre del trabajo: comentario, estado y mensaje al cliente en una sola transacción', async () => {
    const { datos, llamada, llamadas, transacciones, texto } = await avanzar(CIERRE);
    expect(datos).toEqual({
      previsualizacion: false,
      comentario: { id: 88200, yaExistia: false },
      estado: 'FINALIZADA',
      mensajeAlCliente: { id: 17411, ticketId: 75480, texto: 'Ya está resuelto' },
    });
    expect(llamadas).toHaveLength(1);
    expect(llamada?.escritura).toBe(true);
    expect(llamada?.parametros).toEqual([6979, CIERRE.comentario, 'FINALIZADA', 'Ya está resuelto']);
    expect(transacciones).toEqual({ confirmadas: 1, deshechas: 0 });
    expect(texto).toBe('Tarea #6979: comentario #88200 agregado; estado FINALIZADA; mensaje #17411 enviado al cliente en el ticket #75480.');
  });

  it('cierre previsualizado: trae el texto exacto del mensaje y su ticket, sin ids nuevos, y deshace todo', async () => {
    const { datos, transacciones, texto, eventos } = await avanzar({ ...CIERRE, previsualizar: true });
    expect(datos).toEqual({
      previsualizacion: true,
      comentario: { id: null, yaExistia: false },
      estado: 'FINALIZADA',
      mensajeAlCliente: { id: null, ticketId: 75480, texto: 'Ya está resuelto' },
    });
    expect(transacciones).toEqual({ confirmadas: 0, deshechas: 1 });
    expect(texto).toContain('el ticket #75480 recibiría el mensaje visible para el cliente: "Ya está resuelto"');
    expect(texto).toContain('No se grabó nada');
    expect(eventos.find((e) => e.evento === 'invocacion_tool')?.previsualizacion).toBe(true);
  });

  it('previsualizar un comentario que ya existía: conserva su número', async () => {
    const { datos } = await avanzar({ tareaId: 6979, comentario: COMENTARIO_INICIO, previsualizar: true });
    expect(datos.comentario).toEqual({ id: 88121, yaExistia: true });
  });

  it('tarea sin ticket con mensaje al cliente: PARAMETRO_INVALIDO y rollback, sin comentario', async () => {
    const { datos, transacciones } = await avanzar(
      { tareaId: 7001, comentario: 'Avance', mensajeAlCliente: 'Hola' },
      errorSp('INVALIDO', 'La tarea 7001 no tiene un ticket vinculado: no se puede enviar un mensaje al cliente'),
    );
    expect(datos.error).toMatchObject({ codigo: 'PARAMETRO_INVALIDO', mensaje: expect.stringContaining('no tiene un ticket') });
    expect(transacciones).toEqual({ confirmadas: 0, deshechas: 1 });
  });

  it('sin la capacidad de mensajes al cliente: SIN_ACCESO y no se graba nada', async () => {
    const { datos, transacciones } = await avanzar(CIERRE, errorSp('SIN_ACCESO', 'El usuario no puede enviar mensajes al cliente'));
    expect(datos.error).toEqual({ codigo: 'SIN_ACCESO', mensaje: 'El usuario no puede enviar mensajes al cliente' });
    expect(transacciones).toEqual({ confirmadas: 0, deshechas: 1 });
  });

  it('estado inválido: PARAMETRO_INVALIDO con los estados válidos, sin tocar la base (no queda el comentario)', async () => {
    const { datos, llamadas, transacciones } = await avanzar({ tareaId: 6979, comentario: 'Avance', estado: 'TERMINADA' });
    expect(datos.error?.codigo).toBe('PARAMETRO_INVALIDO');
    expect(datos.error?.mensaje).toContain('POR INICIAR, INICIADA, REABIERTO, FINALIZA DESARROLLO, FINALIZADA, ARCHIVADO');
    expect(llamadas).toHaveLength(0);
    expect(transacciones).toEqual({ confirmadas: 0, deshechas: 0 });
  });

  it('atomicidad: si un paso posterior al comentario falla, se deshace todo', async () => {
    // El SP grabó el comentario y SET_ORDEN_KANBAN_ASIGNACION respondió error: RESULTADO = 0 → rollback.
    const { datos, transacciones } = await avanzar(CIERRE, errorSp('INVALIDO', 'Solo un operador puede cambiar el estado'));
    expect(datos.error?.codigo).toBe('PARAMETRO_INVALIDO');
    expect(transacciones).toEqual({ confirmadas: 0, deshechas: 1 });
  });

  it('estado en minúsculas: se normaliza al nombre del estado', async () => {
    const { llamada, datos } = await avanzar({ tareaId: 6979, comentario: 'Avance', estado: 'finaliza desarrollo' });
    expect(llamada?.parametros[P.ESTADO]).toBe('FINALIZA DESARROLLO');
    expect(datos.estado).toBe('FINALIZA DESARROLLO');
  });

  it('estado forzado por JK3: informa el efectivo', async () => {
    const forzado: ManejadorSp = (p) => [{ ...avanceSimulado(p)[0], ESTADO_ASIGNACION: 'FINALIZADA' }];
    const { datos, texto } = await avanzar({ tareaId: 6979, comentario: 'Avance', estado: 'INICIADA' }, forzado);
    expect(datos.estado).toBe('FINALIZADA');
    expect(texto).toContain('se pidió INICIADA; JK3 la dejó en FINALIZADA');
  });

  it('tarea inexistente: NO_ENCONTRADO con entidad tarea', async () => {
    const { datos } = await avanzar({ tareaId: 99999, comentario: 'Avance' }, errorSp('NO_ENCONTRADO', 'La tarea 99999 no existe', 'tarea'));
    expect(datos.error).toEqual({ codigo: 'NO_ENCONTRADO', mensaje: 'La tarea 99999 no existe', detalle: { entidad: 'tarea' } });
  });

  it('valida la entrada sin llamar a la base: comentario vacío, mensaje de más de 3000 caracteres, caracteres fuera de Latin-1', async () => {
    const casos: [Record<string, unknown>, string][] = [
      [{ tareaId: 6979, comentario: '   ' }, 'Falta el comentario'],
      [{ tareaId: 6979, comentario: 'Avance', mensajeAlCliente: 'x'.repeat(3001) }, '3000'],
      [{ tareaId: 6979, comentario: 'Avance', mensajeAlCliente: '' }, 'vacío'],
      [{ tareaId: 6979, comentario: 'Paso A → B' }, 'comentario: "→"'],
      [{ tareaId: 6979, comentario: 'Avance', otro: 1 }, ''],
    ];
    for (const [args, texto] of casos) {
      const { datos, llamadas } = await avanzar(args);
      expect(datos.error?.codigo).toBe('PARAMETRO_INVALIDO');
      // Los errores de zod traen el mensaje de cada campo en `detalle`.
      expect(`${datos.error?.mensaje} ${JSON.stringify(datos.error?.detalle ?? '')}`).toContain(texto);
      expect(llamadas).toHaveLength(0);
    }
  });
});
