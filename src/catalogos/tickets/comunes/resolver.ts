import type { Sesion } from '../../../auth/sesion.js';
import type { EjecutarSp } from '../../../db/firebird.js';
import { ErrorTool } from '../../../errores.js';
import type { RefNombre } from '../../../mapeo/valores.js';
import { llamar } from './sp-tickets.js';

/*
 * Resolución de nombres (design D4, spec resolucion-nombres) sobre PROC_MCP_RESOLVER_NOMBRE, que ya
 * filtra por el alcance de la sesión. Corre en una transacción de lectura, ANTES de abrir la
 * transacción de escritura: un AMBIGUO o un NO_ENCONTRADO no graba nada.
 */

export const TIPOS_NOMBRE = ['persona', 'desarrollador', 'cliente', 'proximaAccion', 'tipoTarea', 'columnaTablero', 'equipo'] as const;
export type TipoNombre = (typeof TIPOS_NOMBRE)[number];

export const LIMITE_CANDIDATOS = { porDefecto: 10, maximo: 50 } as const;

export interface Candidato {
  id: number;
  nombre: string;
  puntaje: number;
}

export interface Candidatos {
  candidatos: Candidato[];
  total: number;
}

/** Valor que una tool recibe en lugar de un código: el id entero, `"yo"` o un nombre. */
export type ValorNombre = number | string;

interface FilaResolver {
  ID: number;
  NOMBRE: string | null;
  PUNTAJE: number | string | null;
  TOTAL: number;
}

/** Cómo se nombra cada tipo en los mensajes y en `detalle.entidad` de NO_ENCONTRADO. */
const ENTIDAD: Record<TipoNombre, string> = {
  persona: 'persona',
  desarrollador: 'desarrollador',
  cliente: 'cliente',
  proximaAccion: 'proximaAccion',
  tipoTarea: 'tipoTarea',
  columnaTablero: 'columnaTablero',
  equipo: 'equipo',
};

const TEXTO_TIPO: Record<TipoNombre, string> = {
  persona: 'ninguna persona',
  desarrollador: 'ningún desarrollador',
  cliente: 'ningún cliente',
  proximaAccion: 'ninguna próxima acción',
  tipoTarea: 'ningún tipo de tarea',
  columnaTablero: 'ninguna columna del tablero',
  equipo: 'ningún equipo',
};

function aCandidato(f: FilaResolver): Candidato {
  return { id: f.ID, nombre: (f.NOMBRE ?? '').trim(), puntaje: Number(f.PUNTAJE ?? 0) };
}

/** Candidatos para un texto, ordenados por puntaje (1 completo, 0,8 empieza, 0,5 contiene). */
export async function buscarCandidatos(sp: EjecutarSp, tipo: TipoNombre, texto: string, limite: number = LIMITE_CANDIDATOS.porDefecto): Promise<Candidatos> {
  const filas = await llamar<FilaResolver>(sp, 'PROC_MCP_RESOLVER_NOMBRE', [tipo, texto, limite, null]);
  return { candidatos: filas.map(aCandidato), total: filas[0]?.TOTAL ?? 0 };
}

/** Valida que un id exista y esté en el alcance; devuelve su nombre. */
async function porId(sp: EjecutarSp, tipo: TipoNombre, id: number): Promise<RefNombre> {
  const filas = await llamar<FilaResolver>(sp, 'PROC_MCP_RESOLVER_NOMBRE', [tipo, null, 1, id]);
  const fila = filas[0];
  if (!fila) throw new ErrorTool('NO_ENCONTRADO', `No existe ${TEXTO_TIPO[tipo]} con el código ${id} a tu alcance.`, { entidad: ENTIDAD[tipo] });
  return { id: fila.ID, nombre: (fila.NOMBRE ?? '').trim() };
}

/** `"yo"`: el usuario (persona) o el desarrollador (desarrollador) de la sesión. */
function idDeYo(sesion: Sesion, tipo: TipoNombre): number {
  if (tipo === 'persona') {
    if (sesion.codUsuario === null) throw new ErrorTool('PARAMETRO_INVALIDO', 'La sesión no tiene un usuario asociado: no se puede usar "yo".');
    return sesion.codUsuario;
  }
  if (tipo === 'desarrollador') {
    if (sesion.codDesarrollador === null) {
      throw new ErrorTool('PARAMETRO_INVALIDO', 'La sesión no tiene un desarrollador asociado: indicá el desarrollador por nombre o código en lugar de "yo".');
    }
    return sesion.codDesarrollador;
  }
  throw new ErrorTool('PARAMETRO_INVALIDO', `"yo" solo vale para una persona o un desarrollador, no para ${ENTIDAD[tipo]}.`);
}

/**
 * Elige el candidato de un nombre (spec resolucion-nombres): uno solo, o exactamente uno con
 * puntaje 1 entre varios; con varios sin uno exacto, AMBIGUO con `detalle.candidatos`; sin
 * ninguno, NO_ENCONTRADO.
 */
export function elegirCandidato(tipo: TipoNombre, texto: string, { candidatos, total }: Candidatos): RefNombre {
  const exactos = candidatos.filter((c) => c.puntaje >= 1);
  const elegido = total === 1 && candidatos.length === 1 ? candidatos[0] : exactos.length === 1 ? exactos[0] : undefined;
  if (elegido) return { id: elegido.id, nombre: elegido.nombre };
  if (total === 0 || candidatos.length === 0) {
    throw new ErrorTool('NO_ENCONTRADO', `No encontré ${TEXTO_TIPO[tipo]} que coincida con "${texto}".`, { entidad: ENTIDAD[tipo] });
  }
  const mas = total > candidatos.length ? ` (se muestran ${candidatos.length} de ${total})` : '';
  throw new ErrorTool('AMBIGUO', `"${texto}" coincide con más de un ${ENTIDAD[tipo]}${mas}: indicá cuál con su código o el nombre completo.`, {
    candidatos: candidatos.map(({ id, nombre }) => ({ id, nombre })),
    total,
  });
}

/**
 * Resuelve el valor que recibió una tool a `{ id, nombre }`: un entero se valida contra el alcance,
 * `"yo"` sale de la sesión y un texto se busca por nombre.
 */
export async function resolver(sp: EjecutarSp, sesion: Sesion, tipo: TipoNombre, valor: ValorNombre): Promise<RefNombre> {
  if (typeof valor === 'number') return porId(sp, tipo, valor);
  const texto = valor.trim();
  if (texto.toLowerCase() === 'yo') return porId(sp, tipo, idDeYo(sesion, tipo));
  return elegirCandidato(tipo, texto, await buscarCandidatos(sp, tipo, texto));
}

/** Igual que `resolver`, pero `undefined` sigue `undefined` (parámetro opcional no indicado). */
export async function resolverOpcional(sp: EjecutarSp, sesion: Sesion, tipo: TipoNombre, valor: ValorNombre | undefined): Promise<RefNombre | undefined> {
  return valor === undefined ? undefined : resolver(sp, sesion, tipo, valor);
}
