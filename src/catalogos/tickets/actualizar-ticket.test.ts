import { describe, expect, it } from 'vitest';
import { accesoSimulado, conectarCliente, type ManejadorSp } from '../../../test/apoyo.js';
import { CacheCatalogos } from '../../busqueda/catalogo.js';
import type { ValorParametro } from '../../db/firebird.js';
import type { Fila } from '../../db/firebird.js';
import { crearActualizarTicket, type ResultadoActualizarTicket } from './actualizar-ticket.js';

const ZONA = 'America/Argentina/Buenos_Aires';

/** Posición de cada parámetro de PROC_MCP_UPD_TICKET. */
const P = { RECLAMO: 0, MENSAJE: 1, NOTA: 2, RESULTADO: 3, ASIGNAR: 4, MOTIVO: 5, CANCELAR: 6, UMBRAL: 7 } as const;

/** PROC_MCP_UPD_TICKET simulado sobre el ticket 75496: mensaje #17411, nota #17412. */
const actualizarSimulado: ManejadorSp = (p: ValorParametro[]) => [
  {
    COD_MENSAJE_CLIENTE: p[P.MENSAJE] === null ? null : 17411,
    COD_NOTA_INTERNA: p[P.NOTA] === null ? null : 17412,
    COD_RECLAMO: p[P.RECLAMO],
    ESTADO: 'ESPERANDO SU RESPUESTA',
    COD_RESULTADO_RECLAMO: 3,
    RESULTADO_RECLAMO: 'INICIADO',
    COD_USUARIO_ASIG: 15169,
    USUARIO_ASIG: 'Andres Pelaez',
    COLA: null,
    PROXIMA_ACCION_DE: 'cliente',
  },
];

const errorSp = (cod: string, mensaje: string, entidad: string | null = null): ManejadorSp => () => [{ RESULTADO: 0, MENSAJE_ERROR: mensaje, COD_ERROR: cod, ENTIDAD: entidad }];


/** Personas y próximas acciones que resuelve PROC_MCP_RESOLVER_NOMBRE en estos tests. */
const NOMBRES_GESTION: Record<string, [number, string][]> = {
  persona: [
    [15169, 'Andres Pelaez'],
    [15250, 'Gustavo Ramos'],
    [16001, 'Lorena Diaz'], // usuario de cliente de TEPIC: no es operador
  ],
  proximaAccion: [
    [3, 'INICIADO'],
    [11, 'PARA PRESUPUESTAR'],
    [13, 'PARA AGENDAR'],
    [5, 'FINALIZADO OK'],
    [18, 'PARA FACTURAR'],
    [19, 'FACTURADO'],
    [20, 'ESPERANDO CONFIRMACIÓN DE CIERRE'],
    [15, 'EN GESTIÓN'],
  ],
};

function resolverGestion([tipo, texto, limite, id]: ValorParametro[]): Fila[] {
  const fuente = NOMBRES_GESTION[String(tipo)] ?? [];
  const plano = (v: string) => v.toLowerCase();
  const hallados =
    id !== null
      ? fuente.filter(([cod]) => cod === id).map(([cod, nombre]) => ({ cod, nombre, puntaje: 1 }))
      : fuente
          .filter(([, nombre]) => plano(nombre).includes(plano(String(texto))))
          .map(([cod, nombre]) => ({ cod, nombre, puntaje: plano(nombre) === plano(String(texto)) ? 1 : 0.5 }));
  return hallados.slice(0, Number(limite)).map((h) => ({ ID: h.cod, NOMBRE: h.nombre, PUNTAJE: h.puntaje, TOTAL: hallados.length }));
}

const OPERADORES = new Set([15169, 15250]);
const NOMBRE_USUARIO: Record<number, string> = { 15169: 'Andres Pelaez', 15250: 'Gustavo Ramos' };
/** Resultado → [estado, finalizado, cola, próxima acción de]. */
const RESULTADOS: Record<number, [string, boolean, string | null, string | null]> = {
  3: ['EN TRÁMITE', false, null, 'equipo'],
  11: ['A PRESUPUESTAR', false, null, 'equipo'],
  13: ['EN TRÁMITE', false, 'paraAgendar', 'equipo'],
  5: ['FINALIZADO', true, null, null],
  18: ['RESUELTO', false, 'paraFacturar', 'equipo'],
  19: ['FINALIZADO', true, null, null],
  20: ['RESUELTO', false, 'esperandoConfirmacion', 'cliente'],
  100: ['CANCELADO', true, 'cancelados', null],
};
const NOMBRE_RESULTADO: Record<number, string> = { 3: 'INICIADO', 11: 'PARA PRESUPUESTAR', 13: 'PARA AGENDAR', 5: 'FINALIZADO OK', 18: 'PARA FACTURAR', 19: 'FACTURADO', 20: 'ESPERANDO CONFIRMACIÓN DE CIERRE', 100: 'CANCELADO' };
/** Tickets de prueba: resultado actual y si tienen un presupuesto aprobado sin factura. */
const TICKETS_GESTION: Record<number, { resultado: number; presupuestoSinFactura?: boolean }> = {
  75496: { resultado: 3 },
  75301: { resultado: 3, presupuestoSinFactura: true },
  75310: { resultado: 5 },
  75302: { resultado: 18 },
};

/**
 * PROC_MCP_UPD_TICKET simulado con las reglas de la etapa 2 (design D3): gestionarTicket, solo
 * operadores, próximas acciones válidas, cierre y cancelación.
 */
function gestionSimulada(o: { gestionar?: boolean; soloLectura?: boolean } = {}): ManejadorSp {
  return (p) => {
    const error = (cod: string, mensaje: string, entidad: string | null = null) => [{ RESULTADO: 0, MENSAJE_ERROR: mensaje, COD_ERROR: cod, ENTIDAD: entidad }];
    if (o.soloLectura) return error('SOLO_LECTURA', 'El usuario solo tiene permisos de lectura');
    const id = Number(p[P.RECLAMO]);
    const ticket = TICKETS_GESTION[id];
    if (!ticket) return error('NO_ENCONTRADO', `El ticket ${id} no existe`, 'ticket');
    const gestion = p[P.RESULTADO] !== null || p[P.ASIGNAR] !== null || p[P.MOTIVO] !== null;
    if (gestion && o.gestionar === false) return error('SIN_ACCESO', 'El usuario no puede cambiar la próxima acción, asignar ni cerrar tickets; puede dejar un mensaje');
    const asignar = p[P.ASIGNAR] === null ? null : Number(p[P.ASIGNAR]);
    if (asignar !== null && !OPERADORES.has(asignar)) return error('INVALIDO', 'Solo se puede asignar el ticket a un operador activo');
    const nuevo = p[P.RESULTADO] === null ? null : Number(p[P.RESULTADO]);
    if (nuevo !== null && RESULTADOS[nuevo]![1]) return error('INVALIDO', `${NOMBRE_RESULTADO[nuevo]} cierra el ticket: para cerrarlo usá cerrar`);
    if (nuevo === 18) return error('INVALIDO', 'PARA FACTURAR solo se alcanza al cerrar el ticket (cerrar decide si corresponde facturar)');
    let resultado = nuevo ?? ticket.resultado;
    if (p[P.MOTIVO] !== null) {
      if (RESULTADOS[ticket.resultado]![1]) return error('INVALIDO', `El ticket ${id} ya está cerrado`);
      if (ticket.resultado === 18) return error('INVALIDO', `El ticket ${id} ya está cerrado y pendiente de facturar`);
      resultado = p[P.CANCELAR] === 1 ? 100 : ticket.presupuestoSinFactura ? 18 : 5;
    }
    const [estado, , cola, prox] = RESULTADOS[resultado]!;
    const asignado = asignar ?? 15169;
    return [
      {
        RESULTADO: 1,
        MENSAJE_ERROR: '',
        COD_ERROR: null,
        COD_MENSAJE_CLIENTE: p[P.MENSAJE] === null ? null : 17411,
        COD_NOTA_INTERNA: p[P.NOTA] === null ? null : 17412,
        COD_RECLAMO: id,
        ESTADO: estado,
        COD_RESULTADO_RECLAMO: resultado,
        RESULTADO_RECLAMO: NOMBRE_RESULTADO[resultado],
        COD_USUARIO_ASIG: asignado,
        USUARIO_ASIG: NOMBRE_USUARIO[asignado],
        COLA: cola,
        PROXIMA_ACCION_DE: prox,
      },
    ];
  };
}

async function actualizar(args: Record<string, unknown>, sp: ManejadorSp = actualizarSimulado) {
  const { acceso, llamadas, transacciones } = accesoSimulado({ PROC_MCP_UPD_TICKET: sp, PROC_MCP_RESOLVER_NOMBRE: resolverGestion });
  const definicion = crearActualizarTicket({ acceso, zonaHoraria: ZONA, cache: new CacheCatalogos() });
  const { cliente, eventos } = await conectarCliente([{ nombre: 'actualizar_ticket', titulo: 'Actualizar un ticket', descripcion: 'Actualiza un ticket', ...definicion }]);
  await cliente.listTools(); // el cliente valida structuredContent contra el outputSchema publicado
  const resultado = await cliente.callTool({ name: 'actualizar_ticket', arguments: args });
  const datos = resultado.structuredContent as unknown as ResultadoActualizarTicket & { error?: { codigo: string; mensaje: string; detalle?: unknown } };
  const texto = (resultado.content as { text: string }[])[0]?.text ?? '';
  const llamada = llamadas.find((l) => l.nombre === 'PROC_MCP_UPD_TICKET');
  return { datos, llamadas, llamada, transacciones, eventos, texto };
}

const TICKET = { id: 75496, estado: 'ESPERANDO SU RESPUESTA', resultado: 'INICIADO', asignadoA: { id: 15169, nombre: 'Andres Pelaez' }, cola: null, proximaAccionDe: 'cliente' };
const SIN_GESTION = { proximaAccion: null, asignarA: null, cierre: null };

describe('actualizar_ticket', () => {
  it('mensaje al cliente y nota interna en una transacción: devuelve los dos ids y el estado del ticket', async () => {
    const { datos, llamada, transacciones, texto } = await actualizar({ ticketId: 75496, mensajeAlCliente: 'Empezamos a trabajar en su pedido', notaInterna: 'Revisar con Gustavo' });
    expect(datos).toEqual({
      previsualizacion: false,
      ticket: TICKET,
      mensajeAlClienteId: 17411,
      notaInternaId: 17412,
      mensajeAlCliente: 'Empezamos a trabajar en su pedido',
      notaInterna: 'Revisar con Gustavo',
      ...SIN_GESTION,
    });
    expect(llamada?.escritura).toBe(true);
    expect(llamada?.parametros).toEqual([75496, 'Empezamos a trabajar en su pedido', 'Revisar con Gustavo', null, null, null, null, 10]);
    expect(transacciones).toEqual({ confirmadas: 1, deshechas: 0 });
    expect(texto).toBe('Ticket #75496: se grabó un mensaje visible para el cliente y una nota interna (mensaje #17411, nota #17412). Estado: ESPERANDO SU RESPUESTA / INICIADO (próxima acción de cliente, asignado a Andres Pelaez).');
  });

  it('cliente responde en su ticket: solo mensaje, la nota queda null', async () => {
    const { datos, llamada } = await actualizar({ ticketId: 75496, mensajeAlCliente: 'Ya probé y sigue fallando' });
    expect(llamada?.parametros).toEqual([75496, 'Ya probé y sigue fallando', null, null, null, null, null, 10]);
    expect(datos).toMatchObject({ previsualizacion: false, ticket: TICKET, mensajeAlClienteId: 17411, notaInternaId: null, notaInterna: null });
  });

  it('mensaje previsualizado: trae el texto exacto y el ticket destinatario, sin ids, y deshace todo', async () => {
    const { datos, transacciones, texto, eventos } = await actualizar({ ticketId: 75480, mensajeAlCliente: 'Empezamos a trabajar en su pedido', previsualizar: true });
    expect(datos).toEqual({
      previsualizacion: true,
      ticket: { ...TICKET, id: 75480 },
      mensajeAlClienteId: null,
      notaInternaId: null,
      mensajeAlCliente: 'Empezamos a trabajar en su pedido',
      notaInterna: null,
      ...SIN_GESTION,
    });
    expect(transacciones).toEqual({ confirmadas: 0, deshechas: 1 });
    expect(texto).toBe('Previsualización: el ticket #75480 recibiría un mensaje visible para el cliente. Quedaría ESPERANDO SU RESPUESTA / INICIADO (próxima acción de cliente, asignado a Andres Pelaez). mensaje al cliente: "Empezamos a trabajar en su pedido". No se grabó nada.');
    expect(eventos.find((e) => e.evento === 'invocacion_tool')?.previsualizacion).toBe(true);
  });

  it('nota interna de un usuario de cliente: SIN_ACCESO, también al previsualizar', async () => {
    const sinNota = errorSp('SIN_ACCESO', 'El usuario no puede dejar notas internas');
    for (const previsualizar of [false, true]) {
      const { datos, transacciones } = await actualizar({ ticketId: 75496, notaInterna: 'Interno', previsualizar }, sinNota);
      expect(datos.error).toEqual({ codigo: 'SIN_ACCESO', mensaje: 'El usuario no puede dejar notas internas' });
      expect(transacciones).toEqual({ confirmadas: 0, deshechas: 1 });
    }
  });

  it('mensaje de 3500 caracteres con una nota corta: PARAMETRO_INVALIDO con el máximo, sin tocar la base', async () => {
    const { datos, llamadas } = await actualizar({ ticketId: 75496, mensajeAlCliente: 'x'.repeat(3500), notaInterna: 'corta' });
    expect(datos.error?.codigo).toBe('PARAMETRO_INVALIDO');
    expect(datos.error?.mensaje).toContain('máximo es de 3000 caracteres');
    expect(datos.error?.mensaje).toContain('mensajeAlCliente tiene 3500');
    expect(llamadas).toHaveLength(0);
  });

  it('exactamente 3000 caracteres: se graba', async () => {
    const { datos } = await actualizar({ ticketId: 75496, mensajeAlCliente: 'x'.repeat(3000) });
    expect(datos.error).toBeUndefined();
  });

  it('solo el número de ticket: PARAMETRO_INVALIDO sin tocar la base', async () => {
    const { datos, llamadas } = await actualizar({ ticketId: 75496 });
    expect(datos.error?.codigo).toBe('PARAMETRO_INVALIDO');
    expect(datos.error?.mensaje).toContain('No hay nada para grabar');
    expect(llamadas).toHaveLength(0);
  });

  it('texto vacío: PARAMETRO_INVALIDO sin tocar la base', async () => {
    const { datos, llamadas } = await actualizar({ ticketId: 75496, notaInterna: '   ' });
    expect(datos.error).toMatchObject({ codigo: 'PARAMETRO_INVALIDO', mensaje: 'notaInterna no puede estar vacío.' });
    expect(llamadas).toHaveLength(0);
  });

  it('ticket inexistente: NO_ENCONTRADO con entidad ticket', async () => {
    const { datos, transacciones } = await actualizar({ ticketId: 1, mensajeAlCliente: 'Hola' }, errorSp('NO_ENCONTRADO', 'El ticket 1 no existe', 'ticket'));
    expect(datos.error).toEqual({ codigo: 'NO_ENCONTRADO', mensaje: 'El ticket 1 no existe', detalle: { entidad: 'ticket' } });
    expect(transacciones).toEqual({ confirmadas: 0, deshechas: 1 });
  });

  it('error de JK3 al grabar la nota después del mensaje: rollback de los dos', async () => {
    const { datos, transacciones } = await actualizar({ ticketId: 75496, mensajeAlCliente: 'Hola', notaInterna: 'Nota' }, errorSp('INVALIDO', 'No se pudo grabar la nota interna'));
    expect(datos.error?.codigo).toBe('PARAMETRO_INVALIDO');
    expect(transacciones).toEqual({ confirmadas: 0, deshechas: 1 });
  });

  it('caracteres fuera de Latin-1: PARAMETRO_INVALIDO que los nombra', async () => {
    const { datos, llamadas } = await actualizar({ ticketId: 75496, mensajeAlCliente: 'Listo ✅' });
    expect(datos.error?.mensaje).toContain('mensajeAlCliente: "✅"');
    expect(llamadas).toHaveLength(0);
  });
});

describe('actualizar_ticket: próxima acción, asignación y cierre', () => {
  const gestionar = gestionSimulada();

  it('derivar y asignar: resuelve los nombres y graba los dos en una transacción', async () => {
    const { datos, llamada, llamadas, transacciones, texto } = await actualizar({ ticketId: 75496, proximaAccion: 'para presupuestar', asignarA: 'Gustavo' }, gestionar);
    expect(llamadas.filter((l) => l.nombre === 'PROC_MCP_RESOLVER_NOMBRE').every((l) => !l.escritura)).toBe(true);
    expect(llamada?.parametros).toEqual([75496, null, null, 11, 15250, null, null, 10]);
    expect(datos).toEqual({
      previsualizacion: false,
      ticket: { id: 75496, estado: 'A PRESUPUESTAR', resultado: 'PARA PRESUPUESTAR', asignadoA: { id: 15250, nombre: 'Gustavo Ramos' }, cola: null, proximaAccionDe: 'equipo' },
      mensajeAlClienteId: null,
      notaInternaId: null,
      mensajeAlCliente: null,
      notaInterna: null,
      proximaAccion: { id: 11, nombre: 'PARA PRESUPUESTAR' },
      asignarA: { id: 15250, nombre: 'Gustavo Ramos' },
      cierre: null,
    });
    expect(transacciones).toEqual({ confirmadas: 1, deshechas: 0 });
    expect(texto).toBe(
      'Ticket #75496: se grabó la próxima acción PARA PRESUPUESTAR y la asignación a Gustavo Ramos. Estado: A PRESUPUESTAR / PARA PRESUPUESTAR (próxima acción de equipo, asignado a Gustavo Ramos).',
    );
  });

  it('próxima acción por código y asignar a "yo"', async () => {
    const { llamada } = await actualizar({ ticketId: 75496, proximaAccion: 13, asignarA: 'yo' }, gestionar);
    expect(llamada?.parametros).toEqual([75496, null, null, 13, 15169, null, null, 10]);
  });

  it('pasar a esperar al cliente: proximaAccionDe cliente y cola esperandoConfirmacion', async () => {
    const { datos } = await actualizar({ ticketId: 75496, proximaAccion: 'esperando confirmación de cierre' }, gestionar);
    expect(datos.ticket).toMatchObject({ resultado: 'ESPERANDO CONFIRMACIÓN DE CIERRE', proximaAccionDe: 'cliente', cola: 'esperandoConfirmacion' });
  });

  it('cierre con motivo sin presupuesto: queda finalizado y el resumen lo dice', async () => {
    const { datos, llamada, texto } = await actualizar({ ticketId: 75496, cerrar: { motivo: 'resuelto por teléfono' } }, gestionar);
    expect(llamada?.parametros).toEqual([75496, null, null, null, null, 'resuelto por teléfono', null, 10]);
    expect(datos.ticket).toMatchObject({ estado: 'FINALIZADO', resultado: 'FINALIZADO OK', cola: null, proximaAccionDe: null });
    expect(datos.cierre).toEqual({ motivo: 'resuelto por teléfono', cancelado: false });
    expect(texto).toContain('se grabó el cierre. El ticket quedó finalizado.');
  });

  it('cierre con presupuesto aprobado sin factura: PARA FACTURAR y cola paraFacturar', async () => {
    const { datos, texto } = await actualizar({ ticketId: 75301, cerrar: { motivo: 'lo confirmaron por WhatsApp' } }, gestionar);
    expect(datos.ticket).toMatchObject({ resultado: 'PARA FACTURAR', cola: 'paraFacturar' });
    expect(texto).toContain('El ticket quedó cerrado y para facturar.');
  });

  it('cliente desistió: cancelado, sin próxima acción, y el SP recibe P_CANCELAR = 1', async () => {
    const { datos, llamada, texto } = await actualizar({ ticketId: 75496, cerrar: { motivo: 'el cliente desistió', cancelado: true } }, gestionar);
    expect(llamada?.parametros).toEqual([75496, null, null, null, null, 'el cliente desistió', 1, 10]);
    expect(datos.ticket).toMatchObject({ estado: 'CANCELADO', cola: 'cancelados', proximaAccionDe: null });
    expect(datos.cierre).toEqual({ motivo: 'el cliente desistió', cancelado: true });
    expect(texto).toContain('se grabó la cancelación. El ticket quedó cancelado.');
  });

  it('previsualizar un cierre: trae el resultado con el que quedaría y deshace todo', async () => {
    const { datos, transacciones, texto } = await actualizar({ ticketId: 75301, cerrar: { motivo: 'resuelto' }, previsualizar: true }, gestionar);
    expect(datos.previsualizacion).toBe(true);
    expect(datos.ticket.resultado).toBe('PARA FACTURAR');
    expect(transacciones).toEqual({ confirmadas: 0, deshechas: 1 });
    expect(texto).toBe(
      'Previsualización: el ticket #75301 recibiría el cierre y quedaría cerrado y para facturar. Quedaría RESUELTO / PARA FACTURAR (cola paraFacturar, próxima acción de equipo, asignado a Andres Pelaez). motivo de cierre: "resuelto". No se grabó nada.',
    );
  });

  it('falla parcial: nota interna y asignar a una persona inexistente → NO_ENCONTRADO sin abrir la escritura', async () => {
    const { datos, llamada, transacciones } = await actualizar({ ticketId: 75496, notaInterna: 'Pasa a Pedro', asignarA: 'Pedro' }, gestionar);
    expect(datos.error).toMatchObject({ codigo: 'NO_ENCONTRADO', detalle: { entidad: 'persona' } });
    expect(llamada).toBeUndefined();
    expect(transacciones.confirmadas).toBe(0);
  });

  it('próxima acción ambigua: AMBIGUO con los candidatos', async () => {
    const { datos, llamada } = await actualizar({ ticketId: 75496, proximaAccion: 'para' }, gestionar);
    expect(datos.error?.codigo).toBe('AMBIGUO');
    expect(llamada).toBeUndefined();
  });

  it('sin la capacidad gestionarTicket: SIN_ACCESO', async () => {
    const { datos, transacciones } = await actualizar({ ticketId: 75496, proximaAccion: 'para agendar' }, gestionSimulada({ gestionar: false }));
    expect(datos.error).toMatchObject({ codigo: 'SIN_ACCESO' });
    expect(datos.error?.mensaje).toContain('puede dejar un mensaje');
    expect(transacciones).toEqual({ confirmadas: 0, deshechas: 1 });
  });

  it('gerencia de solo lectura: SOLO_LECTURA', async () => {
    const { datos } = await actualizar({ ticketId: 75496, asignarA: 'Gustavo' }, gestionSimulada({ soloLectura: true }));
    expect(datos.error?.codigo).toBe('SOLO_LECTURA');
  });

  it('asignar a alguien que no es operador: PARAMETRO_INVALIDO', async () => {
    const { datos } = await actualizar({ ticketId: 75496, asignarA: 'Lorena' }, gestionar);
    expect(datos.error).toMatchObject({ codigo: 'PARAMETRO_INVALIDO', mensaje: 'Solo se puede asignar el ticket a un operador activo' });
  });

  it.each([
    ['finalizado ok', 'usá cerrar'],
    ['facturado', 'usá cerrar'],
    ['para facturar', 'solo se alcanza al cerrar'],
  ])('próxima acción "%s": PARAMETRO_INVALIDO', async (proximaAccion, mensaje) => {
    const { datos, transacciones } = await actualizar({ ticketId: 75496, proximaAccion }, gestionar);
    expect(datos.error?.codigo).toBe('PARAMETRO_INVALIDO');
    expect(datos.error?.mensaje).toContain(mensaje);
    expect(transacciones.confirmadas).toBe(0);
  });

  it('cierre sin motivo: PARAMETRO_INVALIDO sin tocar la base', async () => {
    const { datos, llamadas } = await actualizar({ ticketId: 75496, cerrar: { motivo: '  ' } }, gestionar);
    expect(datos.error).toMatchObject({ codigo: 'PARAMETRO_INVALIDO', mensaje: 'cerrar.motivo no puede estar vacío.' });
    expect(llamadas).toHaveLength(0);
  });

  it('cerrar y cambiar la próxima acción a la vez: PARAMETRO_INVALIDO sin tocar la base', async () => {
    const { datos, llamadas } = await actualizar({ ticketId: 75496, cerrar: { motivo: 'listo' }, proximaAccion: 'para agendar' }, gestionar);
    expect(datos.error?.codigo).toBe('PARAMETRO_INVALIDO');
    expect(datos.error?.mensaje).toContain('misma llamada');
    expect(llamadas).toHaveLength(0);
  });

  it('ticket ya cerrado: PARAMETRO_INVALIDO', async () => {
    const { datos } = await actualizar({ ticketId: 75310, cerrar: { motivo: 'duplicado' } }, gestionar);
    expect(datos.error).toMatchObject({ codigo: 'PARAMETRO_INVALIDO', mensaje: 'El ticket 75310 ya está cerrado' });
  });

  it('ticket ya cerrado para facturar: PARAMETRO_INVALIDO que lo dice', async () => {
    const { datos } = await actualizar({ ticketId: 75302, cerrar: { motivo: 'resuelto' } }, gestionar);
    expect(datos.error?.mensaje).toContain('pendiente de facturar');
  });

  it('motivo con caracteres fuera de Latin-1: PARAMETRO_INVALIDO que nombra el campo', async () => {
    const { datos, llamadas } = await actualizar({ ticketId: 75496, cerrar: { motivo: 'Listo ✅' } }, gestionar);
    expect(datos.error?.mensaje).toContain('cerrar.motivo: "✅"');
    expect(llamadas).toHaveLength(0);
  });
});
