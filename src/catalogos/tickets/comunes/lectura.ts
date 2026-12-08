import { contextoDeSesion } from '../../../auth/sesion.js';
import type { AccesoDatos, EjecutarSp } from '../../../db/firebird.js';
import type { ContextoTool } from '../../../nucleo/definicion.js';
import { traducirExcepcion } from './sp-tickets.js';

/**
 * Transacción de lectura de los `PROC_MCP_*` de tickets: carga la identidad de la sesión en el
 * contexto USER_SESSION (los SP la leen con PRV_MCP_SESION, design D1) y traduce la excepción
 * EXC_MCP_SIN_ACCESO a SIN_ACCESO.
 */
export async function ejecutarLectura<T>(acceso: AccesoDatos, ctx: ContextoTool, trabajo: (sp: EjecutarSp) => Promise<T>): Promise<T> {
  try {
    return await acceso.enTransaccion(trabajo, ctx.medidor, { contexto: contextoDeSesion(ctx.sesion) });
  } catch (error) {
    throw traducirExcepcion(error);
  }
}
