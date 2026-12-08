import { z } from 'zod';
import type { DefinicionSinTextos } from '../../nucleo/definicion.js';
import type { DependenciasFunciones, HandlerCompleja } from '../../funciones/tipos.js';
import { ErrorTool } from '../../errores.js';
import type { EjecutarSp } from '../../db/firebird.js';
import type { Sesion } from '../../auth/sesion.js';
import { ANOTACIONES_ALTA, conDefs, fechaZod, PERSONA_NOMBRE_O_YO_JSON, personaNombreOYoZod, TAREA_ESCRITA } from './comunes/esquemas-tickets.js';
import { campoPrevisualizar, ejecutarEscritura, ESQUEMA_PREVISUALIZAR, validarCaracteres } from './comunes/escritura.js';
import { ejecutarLectura } from './comunes/lectura.js';
import { mapearTareaEscrita, type TareaEscrita } from './comunes/mapeo-tickets.js';
import { resolverOpcional, type ValorNombre } from './comunes/resolver.js';
import { insertarTarea, type DatosTarea } from './comunes/sp-tickets.js';

/** Un tipo de tarea por código o por nombre (spec resolucion-nombres). */
export const tipoTareaZod = z.union([z.number().int().positive(), z.string().trim().min(2, 'El nombre debe tener al menos 2 caracteres')]);
export const TIPO_TAREA_JSON = { anyOf: [{ type: 'integer', minimum: 1 }, { type: 'string', minLength: 2 }] };

/** Campos de datos de una tarea que comparten crear_tarea y modificar_tarea (design D14). */
export const camposTarea = {
  desarrollador: personaNombreOYoZod.optional(),
  tipo: tipoTareaZod.optional(),
  horasEstimadas: z.number().int().min(0).optional(),
  fechaCompromiso: fechaZod.optional(),
  prioridad: z.number().int().min(0).optional(),
};

/** Sin descripciones: van en `parametros` de funciones/tickets-functions.json. */
export const CAMPOS_TAREA_JSON = {
  desarrollador: PERSONA_NOMBRE_O_YO_JSON,
  tipo: TIPO_TAREA_JSON,
  horasEstimadas: { type: 'integer', minimum: 0 },
  fechaCompromiso: { type: 'string', format: 'date' },
  prioridad: { type: 'integer', minimum: 0 },
};

/**
 * Resuelve los nombres de una escritura de tareas (desarrollador, tipo) en una transacción de lectura,
 * ANTES de abrir la escritura (design D3/D4): un AMBIGUO o un NO_ENCONTRADO no graba nada. Sin nombres
 * que resolver, no abre ninguna transacción.
 */
export async function resolverNombresTarea(
  acceso: DependenciasFunciones['acceso'],
  ctx: Parameters<typeof ejecutarLectura>[1],
  valores: { desarrollador?: ValorNombre; tipo?: ValorNombre },
): Promise<Pick<DatosTarea, 'codDesarrollador' | 'codTipo'>> {
  if (valores.desarrollador === undefined && valores.tipo === undefined) return {};
  const resolverTodo = async (sp: EjecutarSp, sesion: Sesion) => ({
    desarrollador: await resolverOpcional(sp, sesion, 'desarrollador', valores.desarrollador),
    tipo: await resolverOpcional(sp, sesion, 'tipoTarea', valores.tipo),
  });
  const { desarrollador, tipo } = await ejecutarLectura(acceso, ctx, (sp) => resolverTodo(sp, ctx.sesion));
  return { codDesarrollador: desarrollador?.id, codTipo: tipo?.id };
}

const entrada = z
  .object({
    nombre: z.string().trim().min(1, 'Falta el nombre de la tarea').max(200),
    descripcion: z.string(),
    ...camposTarea,
    ticketId: z.number().int().min(1).optional(),
    previsualizar: campoPrevisualizar,
  })
  .strict();

type Entrada = z.infer<typeof entrada>;

export interface ResultadoCrearTarea {
  previsualizacion: boolean;
  tarea: TareaEscrita;
}

export function resumirAlta({ previsualizacion, tarea }: ResultadoCrearTarea): string {
  if (!('nombre' in tarea)) return `Tarea #${tarea.id} creada en ${tarea.estado}.`;
  const quien = tarea.desarrollador ? ` para ${tarea.desarrollador.nombre}` : '';
  const ticket = tarea.ticketId !== null ? `, vinculada al ticket #${tarea.ticketId}` : ', sin ticket';
  if (previsualizacion) return `Previsualización: se crearía la tarea "${tarea.nombre}"${quien}${ticket}, en ${tarea.estado}. No se grabó nada.`;
  return `Tarea #${tarea.id} "${tarea.nombre}" creada${quien}${ticket}, en ${tarea.estado}.`;
}

export function crearCrearTarea({ acceso, zonaHoraria }: DependenciasFunciones): DefinicionSinTextos<Entrada, ResultadoCrearTarea> {
  return {
    inputSchema: {
      type: 'object',
      properties: {
        nombre: { type: 'string', minLength: 1, maxLength: 200 },
        descripcion: { type: 'string' },
        ...CAMPOS_TAREA_JSON,
        ticketId: { type: 'integer', minimum: 1 },
        previsualizar: ESQUEMA_PREVISUALIZAR,
      },
      required: ['nombre', 'descripcion'],
      additionalProperties: false,
    },
    outputSchema: conDefs({
      type: 'object',
      properties: { previsualizacion: { type: 'boolean' }, tarea: TAREA_ESCRITA },
      required: ['previsualizacion', 'tarea'],
    }),
    annotations: ANOTACIONES_ALTA,
    entrada,

    async ejecutar(args, ctx) {
      validarCaracteres({ nombre: args.nombre, descripcion: args.descripcion });
      // Sin desarrollador, el SP usa el de la sesión ("yo" por defecto).
      const nombres = await resolverNombresTarea(acceso, ctx, { desarrollador: args.desarrollador, tipo: args.tipo });
      const { previsualizacion, fila } = await ejecutarEscritura(acceso, ctx, args.previsualizar, async (sp) => {
        const creada = await insertarTarea(sp, {
          nombre: args.nombre,
          descripcion: args.descripcion,
          ...nombres,
          codReclamo: args.ticketId,
          horasEstimadas: args.horasEstimadas,
          fechaCompromiso: args.fechaCompromiso,
          prioridad: args.prioridad,
        });
        // Sin fila, rollback: no se deja una tarea sin poder informar su número.
        if (!creada) throw new ErrorTool('ERROR_INTERNO', 'PROC_MCP_INS_TAREA no devolvió la tarea creada.');
        return { fila: creada };
      });
      const datos: ResultadoCrearTarea = { previsualizacion, tarea: mapearTareaEscrita(fila, zonaHoraria, previsualizacion) };
      return { datos, resumen: resumirAlta(datos) };
    },
  };
}

export const handler: HandlerCompleja = { crear: ({ deps }) => crearCrearTarea(deps) };
