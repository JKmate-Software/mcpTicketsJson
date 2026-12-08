import { describe, expect, it } from 'vitest';
import { ErrorTool } from '../../../errores.js';
import { fechaEnZona, resolverPeriodo } from './periodo.js';

const ZONA = 'America/Argentina/Buenos_Aires';
/** 7/12/2026 a las 10 de la mañana en Buenos Aires. */
const HOY = new Date('2026-12-07T13:00:00Z');

describe('período de las lecturas agregadas (design D12)', () => {
  it('sin extremos: el mes en curso, marcado como por defecto', () => {
    expect(resolverPeriodo({}, ZONA, { ahora: HOY })).toEqual({ desde: '2026-12-01', hasta: '2026-12-31', porDefecto: true });
  });

  it('metricas_tickets por mes: el mes en curso y los dos anteriores', () => {
    expect(resolverPeriodo({}, ZONA, { ahora: HOY, mesesAtras: 2 })).toEqual({ desde: '2026-10-01', hasta: '2026-12-31', porDefecto: true });
  });

  it('1 de enero: los meses anteriores son del año anterior', () => {
    const primeroDeEnero = new Date('2027-01-01T12:00:00Z');
    expect(resolverPeriodo({}, ZONA, { ahora: primeroDeEnero })).toMatchObject({ desde: '2027-01-01', hasta: '2027-01-31' });
    expect(resolverPeriodo({}, ZONA, { ahora: primeroDeEnero, mesesAtras: 2 })).toMatchObject({ desde: '2026-11-01', hasta: '2027-01-31' });
  });

  it('usa la fecha de la zona del MCP, no la de UTC', () => {
    // 1/12 a las 01:00 UTC todavía es 30/11 en Buenos Aires.
    const instante = new Date('2026-12-01T01:00:00Z');
    expect(fechaEnZona(instante, ZONA)).toBe('2026-11-30');
    expect(resolverPeriodo({}, ZONA, { ahora: instante })).toMatchObject({ desde: '2026-11-01', hasta: '2026-11-30' });
  });

  it('febrero de un año bisiesto', () => {
    expect(resolverPeriodo({}, ZONA, { ahora: new Date('2028-02-10T12:00:00Z') })).toMatchObject({ hasta: '2028-02-29' });
  });

  it('con los dos extremos: tal cual', () => {
    expect(resolverPeriodo({ desde: '2026-09-01', hasta: '2026-11-30' }, ZONA, { ahora: HOY })).toEqual({ desde: '2026-09-01', hasta: '2026-11-30', porDefecto: false });
  });

  it('solo desde: hasta fin del mes en curso', () => {
    expect(resolverPeriodo({ desde: '2026-11-15' }, ZONA, { ahora: HOY })).toEqual({ desde: '2026-11-15', hasta: '2026-12-31', porDefecto: false });
  });

  it('solo hasta: desde el primer día de ese mes', () => {
    expect(resolverPeriodo({ hasta: '2026-11-20' }, ZONA, { ahora: HOY })).toEqual({ desde: '2026-11-01', hasta: '2026-11-20', porDefecto: false });
  });

  it('desde posterior a hasta → PARAMETRO_INVALIDO', () => {
    expect(() => resolverPeriodo({ desde: '2026-12-10', hasta: '2026-12-01' }, ZONA, { ahora: HOY })).toThrow(ErrorTool);
    try {
      resolverPeriodo({ desde: '2026-12-10', hasta: '2026-12-01' }, ZONA, { ahora: HOY });
    } catch (e) {
      expect((e as ErrorTool).codigo).toBe('PARAMETRO_INVALIDO');
    }
  });
});
