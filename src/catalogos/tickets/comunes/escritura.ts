import { z } from 'zod';
import { contextoDeSesion } from '../../../auth/sesion.js';
import type { AccesoDatos, EjecutarSp } from '../../../db/firebird.js';
import type { ContextoTool } from '../../../nucleo/definicion.js';
import { ErrorTool } from '../../../errores.js';
import { traducirExcepcion } from './sp-tickets.js';

/*
 * Mecanismo común de las escrituras de tickets (design D3 de tickets-etapa-1-desarrollador-cliente):
 *
 *   1. la tool resuelve los nombres ANTES (resolver.ts), sin abrir la escritura;
 *   2. se abre una transacción de escritura con la identidad de la sesión en el contexto;
 *   3. un solo PROC_MCP_* orquesta todos los pasos;
 *   4. RESULTADO = 0 o una excepción → rollback de TODO y error uniforme (los SP de negocio de JK3
 *      responden RESULTADO = 0 sin lanzar, así que un paso ya grabado no se deshace solo);
 *      previsualizar → la escritura real corre y se deshace siempre (ensayo);
 *      si no → commit.
 *
 * Así una previsualización da exactamente los errores y el estado efectivo de la escritura real.
 */

/** Campo `previsualizar` que suma toda tool de escritura (spec contrato-tools). */
export const campoPrevisualizar = z.boolean().default(false);

/** JSON Schema publicado de `previsualizar`. Sin descripción: los textos van en `parametros` del archivo de funciones. */
export const ESQUEMA_PREVISUALIZAR = { type: 'boolean', default: false } as const;

export type ConPrevisualizacion<T> = { previsualizacion: boolean } & T;

/** Último carácter que entra en ISO 8859-1, el juego de caracteres de los textos de la base. */
const MAX_LATIN1 = 0xff;

/**
 * Los textos de tickets y tareas se guardan en ISO 8859-1: un carácter fuera de ese juego ("→",
 * comillas tipográficas, emojis) hace fallar la escritura con "Cannot transliterate". Se valida antes
 * de abrir la transacción y el error dice qué caracteres no se admiten y en qué campo (spec
 * casos-de-uso-agente, "Caracteres especiales"). Los textos que sí entran se graban tal cual.
 */
export function validarCaracteres(campos: Record<string, string | undefined>): void {
  const problemas = Object.entries(campos)
    .map(([campo, texto]) => ({ campo, caracteres: [...new Set([...(texto ?? '')].filter((c) => c.codePointAt(0)! > MAX_LATIN1))] }))
    .filter((p) => p.caracteres.length > 0);
  if (problemas.length === 0) return;
  const lista = problemas.map((p) => `${p.campo}: ${p.caracteres.map((c) => `"${c}"`).join(' ')}`).join('; ');
  throw new ErrorTool(
    'PARAMETRO_INVALIDO',
    `JKMate no admite estos caracteres (${lista}). Reemplazalos, por ejemplo "->" en lugar de "→" y comillas rectas en lugar de tipográficas, y volvé a intentar.`,
    problemas,
  );
}

/** Tope de PROC_INS_MEN_TICKET_PORTAL para un mensaje de ticket y para el pedido de un alta (spec escritura-tickets). */
export const MAX_MENSAJE_TICKET = 3000;

/** JSON Schema publicado de un mensaje de ticket. */
export const MENSAJE_TICKET_JSON = { type: 'string', minLength: 1, maxLength: MAX_MENSAJE_TICKET } as const;

/**
 * Valida los textos de mensajes de ticket ANTES de abrir la escritura: vacíos o de más de 3000
 * caracteres responden PARAMETRO_INVALIDO con el máximo en el mensaje, y no se graba ninguno
 * (spec escritura-tickets, "Largo máximo de los mensajes"). Los `undefined` no se validan.
 */
export function validarMensajesTicket(campos: Record<string, string | undefined>): void {
  const vacios = Object.entries(campos).filter(([, t]) => t !== undefined && t.trim() === '').map(([c]) => c);
  if (vacios.length) throw new ErrorTool('PARAMETRO_INVALIDO', `${vacios.join(' y ')} no puede estar vacío.`, { campos: vacios });
  const largos = Object.entries(campos)
    .filter(([, t]) => t !== undefined && [...t].length > MAX_MENSAJE_TICKET)
    .map(([campo, t]) => ({ campo, caracteres: [...t!].length }));
  if (largos.length) {
    const lista = largos.map((l) => `${l.campo} tiene ${l.caracteres}`).join('; ');
    throw new ErrorTool('PARAMETRO_INVALIDO', `El máximo es de ${MAX_MENSAJE_TICKET} caracteres (${lista}): acortalo y volvé a intentar. No se grabó nada.`, largos);
  }
}

/**
 * Ejecuta `trabajo` en una transacción de escritura de tickets: commit si termina bien, rollback
 * ante un error (incluido el RESULTADO = 0 que `llamar` convierte en ErrorTool) y, con
 * `previsualizar`, rollback siempre. Agrega `previsualizacion` a la respuesta y lo deja en el medidor
 * para el evento de log.
 */
export async function ejecutarEscritura<T extends object>(
  acceso: AccesoDatos,
  ctx: ContextoTool,
  previsualizar: boolean | undefined,
  trabajo: (sp: EjecutarSp, previsualizacion: boolean) => Promise<T>,
): Promise<ConPrevisualizacion<T>> {
  const previsualizacion = previsualizar ?? false;
  ctx.medidor.previsualizacion = previsualizacion;
  try {
    const datos = await acceso.enTransaccionEscritura((sp) => trabajo(sp, previsualizacion), ctx.medidor, {
      ensayo: previsualizacion,
      contexto: contextoDeSesion(ctx.sesion),
    });
    return { previsualizacion, ...datos };
  } catch (error) {
    throw traducirExcepcion(error);
  }
}
