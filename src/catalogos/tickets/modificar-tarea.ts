import { z } from 'zod';
import type { DefinicionSinTextos } from '../../nucleo/definicion.js';
import type { DependenciasFunciones, HandlerCompleja } from '../../funciones/tipos.js';
import { ErrorTool } from '../../errores.js';
import { ANOTACIONES_CAMBIO, conDefs, ESTADOS_TAREA, TAREA_ESCRITA } from './comunes/esquemas-tickets.js';
import { campoPrevisualizar, ejecutarEscritura, ESQUEMA_PREVISUALIZAR, validarCaracteres } from './comunes/escritura.js';
import { ejecutarLectura } from './comunes/lectura.js';
import { mapearTareaEscrita, type TareaEscrita } from './comunes/mapeo-tickets.js';
import { resolver } from './comunes/resolver.js';
import { modificarTarea } from './comunes/sp-tickets.js';
import { CAMPOS_TAREA_JSON, camposTarea, resolverNombresTarea } from './crear-tarea.js';

/** Campos que cambian algo: hace falta al menos uno (design D14). */
const CAMBIABLES = ['nombre', 'descripcion', 'desarrollador', 'tipo', 'horasEstimadas', 'fechaCompromiso', 'prioridad', 'estado', 'columnaTablero', 'posicion'] as const;

const LISTA_ESTADOS = ESTADOS_TAREA.join(', ');

const entrada = z
  .object({
    tareaId: z.number().int().min(1),
    nombre: z.string().trim().min(1, 'El nombre de la tarea no puede quedar vacío').max(200).optional(),
    descripcion: z.string().optional(),
    ...camposTarea,
    // El estado se valida en `ejecutar`, para que el mensaje del error liste los estados válidos (spec escritura-tareas).
    estado: z.string().trim().optional(),
    columnaTablero: z.string().trim().min(2, 'El nombre de la columna debe tener al menos 2 caracteres').optional(),
    posicion: z.number().int().min(0).optional(),
    previsualizar: campoPrevisualizar,
  })
  .strict()
  .refine((a) => CAMBIABLES.some((c) => a[c] !== undefined), {
    message: `No hay nada para modificar: indicá al menos uno de ${CAMBIABLES.join(', ')}.`,
    path: ['tareaId'],
  })
  .refine((a) => a.estado === undefined || a.columnaTablero === undefined, {
    message: 'Indicá estado o columnaTablero, no los dos: la columna del tablero es el estado.',
    path: ['columnaTablero'],
  });

type Entrada = z.infer<typeof entrada>;

export interface ResultadoModificarTarea {
  previsualizacion: boolean;
  tarea: TareaEscrita;
  /** Lo que cambió respecto de la tarea actual: nombre, descripcion, desarrollador, tipo, horasEstimadas, fechaCompromiso, prioridad, estado, posicion. */
  cambios: string[];
}

/** Estado pedido, en mayúsculas; fuera de la lista, PARAMETRO_INVALIDO con los válidos (también lo usa registrar_avance_tarea). */
export function validarEstado(estado: string | undefined): string | undefined {
  if (estado === undefined) return undefined;
  const normalizado = estado.toUpperCase();
  if (!(ESTADOS_TAREA as readonly string[]).includes(normalizado)) {
    throw new ErrorTool('PARAMETRO_INVALIDO', `Estado de tarea inválido: "${estado}". Valores: ${LISTA_ESTADOS}.`);
  }
  return normalizado;
}

export function resumirModificacion({ previsualizacion, tarea, cambios }: ResultadoModificarTarea, estadoPedido: string | undefined): string {
  const nombre = 'nombre' in tarea ? ` "${tarea.nombre}"` : '';
  const forzado = estadoPedido && estadoPedido !== tarea.estado ? ` (se pidió ${estadoPedido}; JK3 la dejó en ${tarea.estado})` : '';
  const que = cambios.length === 0 ? 'sin cambios: los valores ya eran esos' : `cambia ${cambios.join(', ')}`;
  const fueraDeAlcance = 'nombre' in tarea ? '' : ' Ya no está a tu alcance para leerla completa.';
  if (previsualizacion) return `Previsualización de la tarea #${tarea.id}${nombre}: ${que}; quedaría en ${tarea.estado}${forzado}. No se grabó nada.`;
  return `Tarea #${tarea.id}${nombre}: ${que}. Estado: ${tarea.estado}${forzado}.${fueraDeAlcance}`;
}

export function crearModificarTarea({ acceso, zonaHoraria }: DependenciasFunciones): DefinicionSinTextos<Entrada, ResultadoModificarTarea> {
  return {
    inputSchema: {
      type: 'object',
      properties: {
        tareaId: { type: 'integer', minimum: 1 },
        nombre: { type: 'string', minLength: 1, maxLength: 200 },
        descripcion: { type: 'string' },
        ...CAMPOS_TAREA_JSON,
        estado: { enum: [...ESTADOS_TAREA] },
        columnaTablero: { type: 'string', minLength: 2 },
        posicion: { type: 'integer', minimum: 0 },
        previsualizar: ESQUEMA_PREVISUALIZAR,
      },
      required: ['tareaId'],
      additionalProperties: false,
    },
    outputSchema: conDefs({
      type: 'object',
      properties: {
        previsualizacion: { type: 'boolean' },
        tarea: TAREA_ESCRITA,
        cambios: { type: 'array', items: { type: 'string' } },
      },
      required: ['previsualizacion', 'tarea', 'cambios'],
    }),
    annotations: ANOTACIONES_CAMBIO,
    entrada,

    async ejecutar(args, ctx) {
      validarCaracteres({ nombre: args.nombre, descripcion: args.descripcion });
      const estadoPedido = validarEstado(args.estado);
      const nombres = await resolverNombresTarea(acceso, ctx, { desarrollador: args.desarrollador, tipo: args.tipo });
      // La columna del tablero es el estado (design D6): se resuelve a ESTADO_ASIGNACION antes de escribir.
      const columna =
        args.columnaTablero === undefined ? undefined : await ejecutarLectura(acceso, ctx, (sp) => resolver(sp, ctx.sesion, 'columnaTablero', args.columnaTablero!));
      const estado = estadoPedido ?? columna?.nombre;

      const { previsualizacion, fila } = await ejecutarEscritura(acceso, ctx, args.previsualizar, async (sp) => {
        const modificada = await modificarTarea(sp, {
          codAsignacion: args.tareaId,
          nombre: args.nombre,
          descripcion: args.descripcion,
          ...nombres,
          horasEstimadas: args.horasEstimadas,
          fechaCompromiso: args.fechaCompromiso,
          prioridad: args.prioridad,
          estado,
          posicion: args.posicion,
        });
        if (!modificada) throw new ErrorTool('ERROR_INTERNO', 'PROC_MCP_UPD_TAREA no devolvió la tarea.');
        return { fila: modificada };
      });

      const cambios = (fila.CAMBIOS ?? '').split(',').map((c) => c.trim()).filter(Boolean);
      const datos: ResultadoModificarTarea = { previsualizacion, tarea: mapearTareaEscrita(fila, zonaHoraria), cambios };
      return { datos, resumen: resumirModificacion(datos, estado) };
    },
  };
}

export const handler: HandlerCompleja = { crear: ({ deps }) => crearModificarTarea(deps) };
