import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { crearLogger } from './logger.js';
import { ejecutarTool } from './nucleo/ejecutar.js';
import type { DefinicionTool } from './nucleo/definicion.js';

function capturar() {
  const lineas: string[] = [];
  const stream = new Writable({
    write(chunk, _enc, cb) {
      lineas.push(chunk.toString());
      cb();
    },
  });
  return { lineas, stream };
}

const TOKEN = 'eyJhbGciOiJSUzI1NiJ9.secreto.firma';

describe('logger', () => {
  it('no serializa el bearer token en ninguna de sus formas', () => {
    const { lineas, stream } = capturar();
    const logger = crearLogger({ LOG_LEVEL: 'info', SEQ_URL: undefined, SEQ_API_KEY: undefined }, stream);

    logger.info({ authorization: `Bearer ${TOKEN}` }, 'directo');
    logger.info({ headers: { authorization: `Bearer ${TOKEN}` } }, 'headers');
    logger.info({ req: { headers: { authorization: `Bearer ${TOKEN}`, host: 'x' } } }, 'req');
    logger.info({ token: TOKEN }, 'token');

    const salida = lineas.join('');
    expect(lineas).toHaveLength(4);
    expect(salida).not.toContain(TOKEN);
    expect(salida).toContain('[REDACTADO]');
    expect(salida).toContain('"host":"x"');
  });

  it('respeta el nivel configurado', () => {
    const { lineas, stream } = capturar();
    const logger = crearLogger({ LOG_LEVEL: 'warn', SEQ_URL: undefined, SEQ_API_KEY: undefined }, stream);
    logger.info('no sale');
    logger.warn('sale');
    expect(lineas).toHaveLength(1);
  });
});

describe('evento de invocación de una escritura', () => {
  const DESCRIPCION = 'Texto privado de la tarea que no va al log';
  const tool: DefinicionTool<{ descripcion: string; previsualizar: boolean }, { previsualizacion: boolean }> = {
    nombre: 'crear_tarea',
    titulo: 'Crear tarea',
    descripcion: 'x',
    inputSchema: {},
    outputSchema: {},
    annotations: {},
    entrada: z.object({ descripcion: z.string(), previsualizar: z.boolean().default(false) }),
    async ejecutar(a, ctx) {
      ctx.medidor.previsualizacion = a.previsualizar;
      return { datos: { previsualizacion: a.previsualizar }, resumen: 'ok' };
    },
  };

  const invocar = async (args: Record<string, unknown>) => {
    const { lineas, stream } = capturar();
    const logger = crearLogger({ LOG_LEVEL: 'info', SEQ_URL: undefined, SEQ_API_KEY: undefined }, stream);
    await ejecutarTool(tool, args, { codUsuario: 15169, codDesarrollador: 100936, codVendedor: null, transporte: 'stdio' }, logger);
    return { evento: JSON.parse(lineas.at(-1)!) as Record<string, unknown>, salida: lineas.join('') };
  };

  it('registra previsualizacion: true sin la descripción de la tarea', async () => {
    const { evento, salida } = await invocar({ descripcion: DESCRIPCION, previsualizar: true });
    expect(evento).toMatchObject({ evento: 'invocacion_tool', tool: 'crear_tarea', codUsuario: 15169, previsualizacion: true });
    expect(salida).not.toContain(DESCRIPCION);
  });

  it('una escritura real registra previsualizacion: false', async () => {
    expect((await invocar({ descripcion: DESCRIPCION })).evento.previsualizacion).toBe(false);
  });
});
