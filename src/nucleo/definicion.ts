import type { Logger } from 'pino';
import type { ToolAnnotations } from '@modelcontextprotocol/sdk/types.js';
import type { z } from 'zod';
import type { Sesion } from '../auth/sesion.js';
import { ESQUEMA_ERROR } from '../errores.js';

export type EsquemaJson = Record<string, unknown>;

/** Cuenta las llamadas a la base que hace una invocación (va al evento de log). */
export interface Medidor {
  llamadasBase: number;
  /** Lo fija una tool de escritura: si la invocación fue una previsualización (va al evento de log). */
  previsualizacion?: boolean;
}

export interface ContextoTool {
  sesion: Sesion;
  logger: Logger;
  medidor: Medidor;
}

export interface RespuestaTool<O> {
  datos: O;
  /** Resumen en texto para clientes que no leen structuredContent. */
  resumen: string;
}

export interface DefinicionTool<I = unknown, O = unknown> {
  nombre: string;
  titulo: string;
  descripcion: string;
  /** JSON Schema publicado en tools/list, tal cual el design. */
  inputSchema: EsquemaJson;
  /** JSON Schema de éxito; al publicarse se le agrega la forma de error con `conError`. */
  outputSchema: EsquemaJson;
  annotations: ToolAnnotations;
  /** Validador real del input (aplica defaults). Un fallo es PARAMETRO_INVALIDO. */
  entrada: z.ZodType<I>;
  /** Propiedades de la entrada (ruta con punto) que no se sanitizan (`sanitizar: false` en el archivo). */
  noSanitizar?: readonly string[];
  /** La tool sanitiza por su cuenta (webservice: depende de la categoría del método). */
  sanitizacionPropia?: boolean;
  ejecutar(args: I, ctx: ContextoTool): Promise<RespuestaTool<O>>;
}

/**
 * Agrega a un outputSchema de éxito la forma `{ error }`: el cliente del SDK TS valida
 * structuredContent contra el outputSchema aunque isError sea true.
 */
export function conError(esquema: EsquemaJson): EsquemaJson {
  const { required, properties, ...resto } = esquema as {
    required?: string[];
    properties?: Record<string, unknown>;
  } & EsquemaJson;
  return {
    ...resto,
    type: 'object',
    properties: { ...(properties ?? {}), error: ESQUEMA_ERROR },
    anyOf: [{ required: required ?? [] }, { required: ['error'] }],
  };
}

/** Una tool sin sus textos (nombre, título, descripción): esos salen del archivo de funciones. */
export type DefinicionSinTextos<I = unknown, O = unknown> = Omit<DefinicionTool<I, O>, 'nombre' | 'titulo' | 'descripcion'>;
