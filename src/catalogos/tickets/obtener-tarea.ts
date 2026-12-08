import { z } from 'zod';
import { listarComentariosTarea, obtenerTarea, type FilaComentarioTarea } from './comunes/sp-tickets.js';
import { ErrorTool } from '../../errores.js';
import { aFechaHoraIso } from '../../mapeo/fecha.js';
import { aPersona, htmlATexto, type Persona } from '../../mapeo/valores.js';
import type { DefinicionSinTextos } from '../../nucleo/definicion.js';
import { ANOTACIONES_LECTURA, conDefs, DEFS, ref } from './comunes/esquemas-tickets.js';
import { ejecutarLectura } from './comunes/lectura.js';
import type { DependenciasFunciones, HandlerCompleja } from '../../funciones/tipos.js';
import { mapearTarea, plural, type Tarea } from './comunes/mapeo-tickets.js';

const SIN_PERSONA: Persona = { id: 0, nombre: 'Sin usuario' };

const entrada = z
  .object({
    tareaId: z.number().int().min(1),
    limiteComentarios: z.number().int().min(1).max(200).default(50),
  })
  .strict();

type Entrada = z.infer<typeof entrada>;

interface Comentario {
  id: number;
  fecha: string;
  autor: Persona;
  texto: string;
}

export interface TareaDetalle extends Tarea {
  descripcion: string | null;
  comentarios: Comentario[];
  totalComentarios: number;
}

export function mapearComentario(f: FilaComentarioTarea, zona: string): Comentario {
  return {
    id: f.COD_MENSAJES_ASIGNACION,
    fecha: aFechaHoraIso(f.FECHA_HORA, zona),
    autor: aPersona(f.COD_USUARIO, f.USUARIO) ?? SIN_PERSONA,
    texto: htmlATexto(f.MENSAJE),
  };
}

export function resumirTarea(t: TareaDetalle): string {
  const quien = t.desarrollador ? `, de ${t.desarrollador.nombre}` : ', sin desarrollador';
  const ticket = t.ticketId !== null ? `, ticket #${t.ticketId}` : '';
  const vencida = t.vencida ? ' (vencida)' : '';
  const comentarios =
    t.comentarios.length < t.totalComentarios
      ? `${plural(t.totalComentarios, 'comentario')} (se muestran los últimos ${t.comentarios.length})`
      : plural(t.totalComentarios, 'comentario');
  return `Tarea #${t.id} "${t.nombre}" — ${t.estado}${vencida}${quien}${ticket}. ${comentarios}.`;
}

const TAREA = DEFS.tarea as { properties: Record<string, unknown>; required: string[] };

export function crearObtenerTarea({ acceso, zonaHoraria }: DependenciasFunciones): DefinicionSinTextos<Entrada, TareaDetalle> {
  return {
    inputSchema: {
      type: 'object',
      properties: {
        tareaId: { type: 'integer', minimum: 1 },
        limiteComentarios: { type: 'integer', minimum: 1, maximum: 200, default: 50 },
      },
      required: ['tareaId'],
      additionalProperties: false,
    },
    outputSchema: conDefs({
      type: 'object',
      properties: {
        ...TAREA.properties,
        descripcion: { type: ['string', 'null'] },
        comentarios: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'integer' },
              fecha: ref('fechaHora'),
              autor: ref('persona'),
              texto: { type: 'string', description: 'Texto del comentario, sin HTML' },
            },
            required: ['id', 'fecha', 'autor', 'texto'],
          },
        },
        totalComentarios: { type: 'integer' },
      },
      required: [...TAREA.required, 'descripcion', 'comentarios', 'totalComentarios'],
    }),
    annotations: ANOTACIONES_LECTURA,
    entrada,

    async ejecutar(args, ctx) {
      const id = args.tareaId;
      // Los dos SP validan la tarea y el alcance (NO_ENCONTRADO / SIN_ACCESO), sin depender de
      // quién administra a quién en JK3.
      const [fila, comentarios] = await ejecutarLectura(acceso, ctx, (sp) =>
        Promise.all([obtenerTarea(sp, id), listarComentariosTarea(sp, { codAsignacion: id, limite: args.limiteComentarios })]),
      );
      if (!fila) throw new ErrorTool('NO_ENCONTRADO', `La tarea ${id} no existe`, { entidad: 'tarea' });

      const tarea = mapearTarea(fila, zonaHoraria, true);
      const datos: TareaDetalle = {
        ...tarea,
        descripcion: tarea.descripcion ?? null,
        comentarios: comentarios.map((c) => mapearComentario(c, zonaHoraria)),
        totalComentarios: comentarios[0]?.TOTAL ?? 0,
      };
      return { datos, resumen: resumirTarea(datos) };
    },
  };
}

export const handler: HandlerCompleja = { crear: ({ deps }) => crearObtenerTarea(deps) };
