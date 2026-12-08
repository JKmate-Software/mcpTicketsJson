import { describe, expect, it } from 'vitest';
import { accesoSimulado, conectarCliente, toolDe } from '../../../test/apoyo.js';
import type { ValorParametro } from '../../db/firebird.js';
import type { Candidatos } from './comunes/resolver.js';

const MARIAS = Array.from({ length: 14 }, (_, i) => ({ ID: 200 + i, NOMBRE: `Mar ${String(i).padStart(2, '0')}` }));

/** 14 personas que contienen "mar"; el SP corta en el límite y trae TOTAL. */
function resolverSimulado(p: ValorParametro[]) {
  const [tipo, , limite] = p as [string, string, number];
  if (tipo !== 'persona') return [{ RESULTADO: 0, MENSAJE_ERROR: 'Tipo inválido', COD_ERROR: 'INVALIDO', ENTIDAD: null }];
  return MARIAS.slice(0, limite).map((m) => ({ ...m, PUNTAJE: 0.5, TOTAL: MARIAS.length }));
}

async function invocar(args: Record<string, unknown>) {
  const { acceso, llamadas, contextos } = accesoSimulado({ PROC_MCP_RESOLVER_NOMBRE: resolverSimulado });
  const { cliente } = await conectarCliente([await toolDe('tickets', 'resolver_nombre', { acceso, zonaHoraria: 'UTC' })]);
  const resultado = await cliente.callTool({ name: 'resolver_nombre', arguments: args });
  const error = (resultado.structuredContent as { error?: { codigo: string } } | undefined)?.error;
  return { resultado, datos: resultado.structuredContent as unknown as Candidatos, error, llamadas, contextos };
}

describe('resolver_nombre', () => {
  it('muchas coincidencias: 10 candidatos por defecto y el total', async () => {
    const { datos, llamadas } = await invocar({ tipo: 'persona', texto: 'mar' });
    expect(datos.candidatos).toHaveLength(10);
    expect(datos.total).toBe(14);
    expect(datos.candidatos[0]).toEqual({ id: 200, nombre: 'Mar 00', puntaje: 0.5 });
    expect(llamadas[0]?.parametros).toEqual(['persona', 'mar', 10, null]);
  });

  it('límite explícito', async () => {
    const { datos } = await invocar({ tipo: 'persona', texto: 'mar', limite: 3 });
    expect(datos.candidatos).toHaveLength(3);
    expect(datos.total).toBe(14);
  });

  it('corre con la identidad de la sesión en el contexto (el SP filtra por alcance)', async () => {
    const { contextos } = await invocar({ tipo: 'persona', texto: 'mar' });
    expect(contextos[0]?.valores).toMatchObject({ COD_USUARIO: '15169', COD_DESARROLLADOR: '100936' });
  });

  it('tipo desconocido → PARAMETRO_INVALIDO sin ir a la base', async () => {
    const { error, llamadas } = await invocar({ tipo: 'proyecto', texto: 'mar' });
    expect(error?.codigo).toBe('PARAMETRO_INVALIDO');
    expect(llamadas).toHaveLength(0);
  });

  it('tipo equipo: lo pasa al SP (etapa 3, D9)', async () => {
    const { llamadas } = await invocar({ tipo: 'equipo', texto: 'futuro' });
    expect(llamadas[0]?.parametros).toEqual(['equipo', 'futuro', 10, null]);
  });

  it('texto de menos de 2 caracteres o límite fuera de rango → PARAMETRO_INVALIDO', async () => {
    expect((await invocar({ tipo: 'persona', texto: 'm' })).error?.codigo).toBe('PARAMETRO_INVALIDO');
    expect((await invocar({ tipo: 'persona', texto: 'mar', limite: 51 })).error?.codigo).toBe('PARAMETRO_INVALIDO');
  });
});
