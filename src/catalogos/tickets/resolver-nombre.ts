import { z } from 'zod';
import type { DefinicionSinTextos } from '../../nucleo/definicion.js';
import type { DependenciasFunciones, HandlerCompleja } from '../../funciones/tipos.js';
import { ANOTACIONES_LECTURA } from './comunes/esquemas-tickets.js';
import { ejecutarLectura } from './comunes/lectura.js';
import { buscarCandidatos, LIMITE_CANDIDATOS, TIPOS_NOMBRE, type Candidatos } from './comunes/resolver.js';

const entrada = z
  .object({
    tipo: z.enum(TIPOS_NOMBRE),
    texto: z.string().trim().min(2, 'El texto debe tener al menos 2 caracteres'),
    limite: z.number().int().min(1).max(LIMITE_CANDIDATOS.maximo).default(LIMITE_CANDIDATOS.porDefecto),
  })
  .strict();

type Entrada = z.infer<typeof entrada>;

export function resumirCandidatos({ candidatos, total }: Candidatos, texto: string): string {
  if (total === 0) return `Sin coincidencias para "${texto}".`;
  const lista = candidatos.map((c) => `${c.nombre} (${c.id}${c.puntaje >= 1 ? ', exacto' : ''})`).join(', ');
  const mas = total > candidatos.length ? ` Se muestran ${candidatos.length} de ${total}.` : '';
  return `${total} coincidencia${total === 1 ? '' : 's'} para "${texto}": ${lista}.${mas}`;
}

export function crearResolverNombre({ acceso }: DependenciasFunciones): DefinicionSinTextos<Entrada, Candidatos> {
  return {
    inputSchema: {
      type: 'object',
      properties: {
        tipo: { enum: [...TIPOS_NOMBRE] },
        texto: { type: 'string', minLength: 2 },
        limite: { type: 'integer', minimum: 1, maximum: LIMITE_CANDIDATOS.maximo, default: LIMITE_CANDIDATOS.porDefecto },
      },
      required: ['tipo', 'texto'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        candidatos: {
          type: 'array',
          items: {
            type: 'object',
            properties: { id: { type: 'integer' }, nombre: { type: 'string' }, puntaje: { type: 'number', minimum: 0, maximum: 1 } },
            required: ['id', 'nombre', 'puntaje'],
          },
        },
        total: { type: 'integer' },
      },
      required: ['candidatos', 'total'],
    },
    annotations: ANOTACIONES_LECTURA,
    entrada,

    async ejecutar(args, ctx) {
      const datos = await ejecutarLectura(acceso, ctx, (sp) => buscarCandidatos(sp, args.tipo, args.texto, args.limite));
      return { datos, resumen: resumirCandidatos(datos, args.texto) };
    },
  };
}

export const handler: HandlerCompleja = { crear: ({ deps }) => crearResolverNombre(deps) };
