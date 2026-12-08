import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { serializeMessage } from '@modelcontextprotocol/sdk/shared/stdio.js';
import { hayProcedimientosMcp } from './integracion/base.js';

const RAIZ = resolve(import.meta.dirname, '..');
const TSX = resolve(RAIZ, 'node_modules/tsx/dist/cli.mjs');
const ENTRADA = resolve(RAIZ, 'src/index.ts');

/** Entorno mínimo para el proceso hijo: sin heredar FIREBIRD_* ni MCP_* del entorno del test. */
function entornoBase(): Record<string, string> {
  const { PATH, Path, SystemRoot, TEMP, TMP } = process.env;
  return Object.fromEntries(Object.entries({ PATH, Path, SystemRoot, TEMP, TMP }).filter(([, v]) => v !== undefined)) as Record<string, string>;
}

describe('transporte stdio', () => {
  it('el JSON del wire no escapa caracteres no ASCII', () => {
    const linea = serializeMessage({
      jsonrpc: '2.0',
      id: 1,
      result: { content: [{ type: 'text', text: 'configuración' }], structuredContent: { texto: 'configuración' } },
    });
    expect(linea).toContain('configuración');
    expect(linea).not.toMatch(/\\u00[0-9a-f]{2}/i);
  });

  it('sin configuración falla con un mensaje claro en stderr y no escribe en stdout', () => {
    const r = spawnSync(process.execPath, [TSX, ENTRADA], { env: entornoBase(), encoding: 'utf8', timeout: 30_000 });
    expect(r.status).toBe(1);
    expect(r.stdout).toBe('');
    expect(r.stderr).toContain('MCP_COD_USUARIO');
    expect(r.stderr).toContain('FIREBIRD_DATABASE');
  });
});

const hayMcp = await hayProcedimientosMcp();

describe.skipIf(!hayMcp)('sesión real por stdio (como la lanza Claude Desktop)', () => {
  it('lista las 19 tools y resuelve el contexto del #74836 con la identidad del entorno', { timeout: 60_000 }, async () => {
    const env = process.env;
    const transporte = new StdioClientTransport({
      command: process.execPath,
      args: [TSX, ENTRADA],
      env: {
        ...entornoBase(),
        MCP_COD_USUARIO: '15169',
        FIREBIRD_HOST: env.FIREBIRD_HOST ?? '127.0.0.1',
        FIREBIRD_PORT: env.FIREBIRD_PORT ?? '3050',
        FIREBIRD_DATABASE: env.FIREBIRD_DATABASE ?? '',
        FIREBIRD_USER: env.FIREBIRD_USER ?? 'SYSDBA',
        FIREBIRD_PASSWORD: env.FIREBIRD_PASSWORD ?? '',
        LOG_LEVEL: 'info',
      },
      stderr: 'pipe',
    });
    const cliente = new Client({ name: 'test-stdio', version: '0.0.0' });
    await cliente.connect(transporte);
    try {
      const { tools } = await cliente.listTools();
      expect(tools.map((t) => t.name).sort()).toEqual([
        'actualizar_ticket',
        'buscar_tareas',
        'buscar_tickets',
        'crear_tarea',
        'crear_ticket',
        'guardar_evento',
        'listar_agenda',
        'listar_horas',
        'listar_presupuestos',
        'metricas_tareas',
        'metricas_tickets',
        'modificar_tarea',
        'obtener_contexto_ticket',
        'obtener_tarea',
        'registrar_avance_tarea',
        'resolver_nombre',
        'resumir_horas',
        'resumir_tickets',
        'vincular_factura',
      ]);

      const contexto = await cliente.callTool({ name: 'obtener_contexto_ticket', arguments: { ticketId: 74836 } });
      expect(contexto.isError).toBeFalsy();
      expect(contexto.structuredContent).toMatchObject({ ticket: { id: 74836, asignadoA: { id: 15169 } } });

      // "yo" en tareas usa el desarrollador resuelto al arrancar (15169 → 100936)
      const tareas = await cliente.callTool({ name: 'buscar_tareas', arguments: { soloPendientes: false, limite: 5 } });
      expect(tareas.isError).toBeFalsy();
      const lista = (tareas.structuredContent as { tareas: { desarrollador: { id: number } | null }[] }).tareas;
      expect(lista.every((t) => t.desarrollador?.id === 100936)).toBe(true);
    } finally {
      await cliente.close();
    }
  });
});
