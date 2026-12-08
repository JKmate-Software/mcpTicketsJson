import { describe, expect, it } from 'vitest';
import { cargarCasos, CASOS_MANUALES, esCasoManual } from './casos.js';

const criterio = 'criterio';
const casosCompletos = () => [
  { id: 'estado-ticket', tipo: 'lectura', ticketId: 74836, pedido: '¿Cómo está el 74836?', criterio },
  { id: 'mis-tickets-agendados', tipo: 'lectura', pedido: '¿Qué tickets tengo agendados?', criterio },
  { id: 'mis-tareas-pendientes', tipo: 'lectura', pedido: '¿Qué tareas tengo pendientes?', criterio },
  { id: 'crear-tarea', tipo: 'escritura', ticketId: 74836, desarrollador: { id: 1, nombre: 'Ana' }, pedido: 'Creale una tarea a Ana', criterio },
  { id: 'prioridad-mensaje', tipo: 'escritura', ticketId: 74000, prioridad: 'ALTA', pedido: 'Subí la prioridad', criterio },
];

describe('casos.json', () => {
  it('un conjunto completo carga con 5 repeticiones y 25 turnos por defecto', () => {
    const c = cargarCasos({ casos: casosCompletos() });
    expect(c.repeticiones).toBe(5);
    expect(c.maxTurnos).toBe(25);
    expect(c.casos).toHaveLength(5);
  });

  it.each(['estado-ticket', 'mis-tickets-agendados', 'mis-tareas-pendientes', 'crear-tarea', 'prioridad-mensaje'])(
    'falla si falta el caso obligatorio %s',
    (id) => {
      expect(() => cargarCasos({ casos: casosCompletos().filter((c) => c.id !== id) })).toThrow(new RegExp(`Faltan casos obligatorios: ${id}`));
    },
  );

  it('un caso de la etapa 2 necesita tool y actor', () => {
    const etapa = { id: 'adm-derivar-y-asignar', tipo: 'escritura', actor: 'administradora', tool: 'actualizar_ticket', ticketId: 75496, pedido: 'Pasá el 75496', criterio };
    expect(cargarCasos({ casos: [...casosCompletos(), etapa] }).casos).toHaveLength(6);
    expect(() => cargarCasos({ casos: [...casosCompletos(), { ...etapa, tool: undefined }] })).toThrow();
    expect(() => cargarCasos({ casos: [...casosCompletos(), { ...etapa, actor: undefined }] })).toThrow();
  });

  it('rechaza casos repetidos, un tipo equivocado y un caso 4 sin desarrollador', () => {
    expect(() => cargarCasos({ casos: [...casosCompletos(), casosCompletos()[0]] })).toThrow(/repetidos/);
    expect(() => cargarCasos({ casos: casosCompletos().map((c) => (c.id === 'crear-tarea' ? { ...c, tipo: 'lectura' } : c)) })).toThrow();
    expect(() => cargarCasos({ casos: casosCompletos().map((c) => (c.id === 'crear-tarea' ? { ...c, desarrollador: undefined } : c)) })).toThrow();
  });
});

describe('casos.json versionado', () => {
  it('pasa la validación', async () => {
    const { leerJson } = await import('./configuracion.js');
    const c = cargarCasos(await leerJson('casos.json'));
    expect(c.casos.map((x) => x.id)).toHaveLength(5 + CASOS_MANUALES.length);
  });

  it('cada caso de las etapas 2 y 3 nombra tools que la v2 publica (snapshot de tools/list)', async () => {
    const { leerJson } = await import('./configuracion.js');
    const c = cargarCasos(await leerJson('casos.json'));
    // tools.json describe la v2 simulada de la medición original; las tools reales salen del snapshot.
    const { default: publicadas } = await import('../../test/datos/tools-list-tickets.json', { with: { type: 'json' } });
    const v2 = new Set((publicadas as { name: string }[]).map((t) => t.name));
    const etapa = c.casos.filter(esCasoManual);
    expect(etapa.map((x) => x.id).sort()).toEqual([...CASOS_MANUALES].sort());
    for (const caso of etapa) for (const tool of [caso.tool].flat()) expect(v2.has(tool), `${caso.id}: ${tool}`).toBe(true);
  });
});
