// Turnos de Imperpur (11/12, Felipe: «que Ezequiel tenga el calendario de turnos: desde el día que recibe la camioneta o
// arranca la aplicación hasta que termina; que sincronice con Producción y que Producción marque cómo avanza»).
// Lógica pura. NO hay datos propios: un turno ES un trabajo de Producción (produccion_ordenes). fecha_ingreso = recibe la
// camioneta / arranca la aplicación; fecha_prometida = termina. Producción mueve las etapas; acá solo se lee el estado.
// También: qué trabajos viejos de Imperpur tiene un cliente en la facturación (para usarlos de referencia).
import { addDays, dmy, dueTone, ordenRow, presetById, stageName } from './produccion.mjs';

export const TURNO_ESTADOS = {
  atrasado: { label: 'Atrasado', tone: 'red' },
  justo: { label: 'Justo de fecha', tone: 'amber' },
  enFecha: { label: 'En fecha', tone: 'green' },
  sinFecha: { label: 'Sin fecha de fin', tone: 'neutral' },
  terminado: { label: 'Terminado', tone: 'done' },
  cancelado: { label: 'Cancelado', tone: 'muted' },
};
export const TURNO_FILTROS = [['activos', 'En curso y por venir'], ['atrasado', 'Atrasados'], ['terminado', 'Terminados'], ['todos', 'Todos']];
const TONE_ESTADO = { red: 'atrasado', amber: 'justo', green: 'enFecha', neutral: 'sinFecha' };

const day10 = (value) => String(value || '').slice(0, 10);
const plain = (value) => String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Un trabajo de Producción visto como turno: desde cuándo hasta cuándo ocupa el calendario y en qué está.
 * planRow = la fila de planSchedule (fin calculado por capacidad), si existe.
 */
export function turnoOf(orden = {}, planRow = null, config, today) {
  const start = day10(orden.fecha_ingreso) || day10(planRow?.inicio) || day10(orden.created_at) || day10(today);
  let end;
  if (orden.estado === 'terminado') end = day10(orden.entregado_at) || day10(orden.fecha_prometida) || start;
  else end = day10(orden.fecha_prometida) || day10(planRow?.fin) || day10(orden.fecha_calculada) || start;
  if (end < start) end = start;
  let estado;
  if (orden.estado === 'cancelado') estado = 'cancelado';
  else if (orden.estado === 'terminado') estado = 'terminado';
  else estado = TONE_ESTADO[dueTone(orden, today, planRow?.fin || '', config)] || 'sinFecha';
  const aplicacion = orden.tipo === 'aplicacion';
  let paso;
  if (orden.estado === 'terminado') paso = `Terminado${orden.entregado_at ? ` el ${dmy(orden.entregado_at)}` : ''}`;
  else if (orden.estado === 'cancelado') paso = 'Cancelado';
  else if (orden.estado === 'en_curso') paso = `En producción · ${stageName(config, orden.etapa) || 'en curso'}`;
  else if (start > day10(today)) paso = aplicacion ? `Arranca la aplicación el ${dmy(start)}` : `Recibe la camioneta el ${dmy(start)}`;
  else paso = aplicacion ? 'Esperando para arrancar la aplicación' : 'Camioneta recibida, esperando turno de taller';
  const que = aplicacion ? `Aplicación${Number(orden.m2) > 0 ? ` ${Math.round(Number(orden.m2))} m²` : ''}` : orden.vehiculo || 'Carrozado';
  return {
    id: orden.id, orden, start, end, estado, paso, que,
    titulo: [orden.numero ? `#${orden.numero}` : '', orden.cliente || ''].filter(Boolean).join(' · '),
    calculada: day10(planRow?.fin) || '',
    atrasoPlan: Boolean(orden.fecha_prometida && planRow?.fin && planRow.fin > day10(orden.fecha_prometida)),
  };
}

export function turnosFrom(ordenes = [], plan = [], config, today) {
  const byId = new Map(plan.map((row) => [row.id, row]));
  return ordenes.map((orden) => turnoOf(orden, byId.get(orden.id) || null, config, today))
    .sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end) || String(a.id).localeCompare(String(b.id)));
}

/** Filtro de la lista: por estado (TURNO_FILTROS), tipo ('carrozado'|'aplicacion'|'') y texto (cliente, vehículo, número). */
export function filterTurnos(turnos = [], { estado = 'activos', tipo = '', texto = '' } = {}) {
  const words = plain(texto).split(/\s+/).filter(Boolean);
  return turnos.filter((turno) => {
    if (estado === 'activos' && (turno.estado === 'terminado' || turno.estado === 'cancelado')) return false;
    if (estado === 'atrasado' && turno.estado !== 'atrasado') return false;
    if (estado === 'terminado' && turno.estado !== 'terminado') return false;
    if (estado !== 'todos' && estado !== 'terminado' && turno.estado === 'cancelado') return false;
    if (tipo && (turno.orden.tipo === 'aplicacion' ? 'aplicacion' : 'carrozado') !== tipo) return false;
    if (!words.length) return true;
    const hay = plain(`${turno.orden.numero || ''} ${turno.orden.cliente || ''} ${turno.orden.vehiculo || ''} ${turno.que}`);
    return words.every((word) => hay.includes(word));
  });
}

export const turnosOn = (turnos = [], day) => turnos.filter((turno) => turno.start <= day && turno.end >= day);

// ---- Calendario ----------------------------------------------------------------------------------------------------
const weekday = (day) => (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7; // lunes = 0
export const mondayOf = (day) => addDays(day10(day), -weekday(day10(day)));
export const weekOf = (day) => Array.from({ length: 7 }, (_, i) => addDays(mondayOf(day), i));
/** Semanas (de lunes a domingo) que muestran el mes 'AAAA-MM'. */
export function monthWeeks(ym) {
  const first = `${String(ym).slice(0, 7)}-01`;
  const weeks = [];
  let monday = mondayOf(first);
  for (let guard = 0; guard < 7; guard += 1) {
    weeks.push(weekOf(monday));
    monday = addDays(monday, 7);
    if (monday.slice(0, 7) > first.slice(0, 7)) break;
  }
  return weeks;
}
export function shiftMonth(ym, n) {
  const [y, m] = String(ym).slice(0, 7).split('-').map(Number);
  const index = y * 12 + (m - 1) + n;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const monthLabel = (ym) => `${MESES[Number(String(ym).slice(5, 7)) - 1] || ''} ${String(ym).slice(0, 4)}`;
const DIAS = ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'];
export const dayLabel = (day) => `${DIAS[weekday(day)]} ${Number(day.slice(8, 10))}/${Number(day.slice(5, 7))}`;

// ---- Cargar / editar un turno ---------------------------------------------------------------------------------------
/** Fechas del turno: fin no puede ser antes del inicio. Devuelve { patch } o { error }. */
export function turnoDates({ inicio = '', fin = '' } = {}) {
  const a = day10(inicio);
  const b = day10(fin);
  if (!a) return { error: 'Falta el día que recibe la camioneta o arranca la aplicación.' };
  if (b && b < a) return { error: 'El día que termina no puede ser antes del día que arranca.' };
  return { patch: { fecha_ingreso: a, fecha_prometida: b || null } };
}

/**
 * Formulario de turno nuevo (vista de vendedor: lo mínimo) → fila de produccion_ordenes con las mismas reglas de
 * Producción (ordenRow). El kit, la receta y las etapas los completa Producción.
 */
export function turnoRow(form = {}, config, { email = '', now } = {}) {
  const tipo = form.tipo === 'aplicacion' ? 'aplicacion' : 'carrozado';
  const fechas = turnoDates({ inicio: form.fecha_ingreso, fin: form.fecha_prometida });
  if (fechas.error) return fechas;
  const preset = presetById(form.preset, config)
    || (config?.vehiculos || []).find((item) => plain(item.label) === plain(form.vehiculo)) || null;
  const vehiculo = String(form.vehiculo || preset?.label || '').trim();
  const base = {
    ...form, tipo, vehiculo,
    preset: preset?.id || null,
    tamano: form.tamano || preset?.tamano || undefined,
    largo: form.largo || preset?.largo || '', ancho: form.ancho || preset?.ancho || '', alto: form.alto || preset?.alto || '',
    frio: form.frio || 'fresco',
    espesorMm: form.espesorMm || (tipo === 'aplicacion' ? '' : undefined),
    // Ezequiel promete la fecha con el cliente: no se frena por la fecha realista (se ve el aviso en pantalla).
    fecha_calculada: '', motivoPromesa: '',
  };
  const result = ordenRow(base, config, { email, ...(now ? { now } : {}) });
  if (result.error) return result;
  const origen = String(form.origen || '').trim();
  const notas = [result.row.notas, origen].filter(Boolean).join('\n') || null;
  return { row: { ...result.row, ...fechas.patch, fecha_calculada: form.fecha_calculada || null, notas } };
}

/** Lo que se le pasa al turno desde un presupuesto de obra (espuma → aplicación, carrozado → carrozado). */
export function turnoFromObra({ tipo = '', client = '', cuit = '', input = {}, vehiculoLabel = '', net = 0, number = '' } = {}) {
  if (tipo !== 'carrozado' && tipo !== 'espuma') return null;
  const esCarrozado = tipo === 'carrozado';
  return {
    tipo: esCarrozado ? 'carrozado' : 'aplicacion',
    cliente: client, cliente_cuit: String(cuit || '').replace(/\D/g, ''),
    vehiculo: esCarrozado ? vehiculoLabel || '' : '',
    frio: input.frio || 'fresco',
    m2: esCarrozado ? '' : String(input.m2 || ''),
    espesorMm: esCarrozado ? '' : String(input.espesorMm || ''),
    monto: Number(net) > 0 ? String(Math.round(Number(net) * 100) / 100) : '',
    origen: number ? `Presupuesto de obra ${number}` : '',
  };
}

// ---- Trabajos viejos (facturación) --------------------------------------------------------------------------------
// Imperpur factura en FOAMFACTORY (Benosilio) punto de venta 0010. Además cuenta cualquier renglón que nombre un
// carrozado, caja isotérmica, poliurea, espuma proyectada o aplicación, aunque se haya facturado por otro punto de venta.
const OBRA_WORDS = /carroz|caja\s+(isot|term|frigo)|isot[eé]rm|furg[oó]n|poliurea|proyectad|aplicaci[oó]n|imperpur|frigor[ií]f|c[aá]mara\s+(de\s+)?fr[ií]o|impermeabiliz/i;
export const IMPERPUR_COMPANY = 'FOAMFACTORY';
export const IMPERPUR_PV = '0010';

/** De lastInvoices (quote-client.mjs) se quedan las de Imperpur o con renglones de obra, de la más nueva a la más vieja. */
export function imperpurJobs(invoices = []) {
  return invoices.filter((invoice) => (invoice.company === IMPERPUR_COMPANY && invoice.pv === IMPERPUR_PV)
    || (invoice.lines || []).some((line) => OBRA_WORDS.test(line.name || '')))
    .map((invoice) => ({ ...invoice, obra: (invoice.lines || []).filter((line) => OBRA_WORDS.test(line.name || '') || invoice.pv === IMPERPUR_PV) }))
    .sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
}

/** Texto para copiar de un trabajo viejo (para usarlo de referencia en el presupuesto nuevo). */
export function jobText(job = {}) {
  const lines = (job.obra?.length ? job.obra : job.lines || []).map((line) => `• ${String(line.qty).replace('.', ',')} × ${line.name}: USD ${line.unitUsd.toLocaleString('es-AR', { maximumFractionDigits: 2 })} c/u sin IVA`);
  return [`${job.tipo || ''} ${job.numero || ''} del ${dmy(job.fecha)}`.trim(), ...lines].join('\n');
}

/** «Repetir»: los renglones del trabajo viejo como renglones del presupuesto de obra (precio de entonces, sin IVA, a revisar). */
export function jobLines(job = {}, makeLine) {
  const source = job.obra?.length ? job.obra : job.lines || [];
  return source.filter((line) => Number(line.qty) > 0).map((line) => makeLine('servicio', {
    name: line.name, sku: line.code || '', quantity: Number(line.qty) || 1, unit: 'u', base: Math.round((Number(line.unitUsd) || 0) * 100) / 100,
    baseSource: 'a mano', currency: 'USD', margen: false, iva: 0.21, note: `precio de ${job.tipo || 'la factura'} del ${dmy(job.fecha)}: revisalo`,
  }));
}
