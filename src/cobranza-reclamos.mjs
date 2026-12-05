// Cobranzas con tono que sube (04/12, Felipe): «tono ameno; contar cuántas veces se reclamó y qué respondió el cliente;
// si sigue aplazando, más serio; la factura se abona entre 15 y 30 días (cheque a 30 días de la emisión); si no, la
// mercadería no sale salvo autorización del comercial, gerencia o David; prórroga a clientes fidelizados con OK de su
// comercial». Lógica pura: nivel de reclamo y mensaje sugerido. Usa los saldos reales de clientShare (seller-balances.mjs);
// nunca inventa montos. Nada se envía solo: el mensaje se copia y el reclamo se registra (tabla cobranza_gestiones).
import { money } from './billing-view.mjs';

/** Plazo de pago: la factura se abona entre 15 y 30 días; el cheque tiene que ser a 30 días de la emisión de la factura. */
export const PLAZO_MIN = 15;
export const PLAZO_DIAS = 30;
export const CHEQUE_DIAS = 30;
/** Un reclamo nivel 4 frena la mercadería 30 días (después se vuelve a reclamar). */
export const FRENO_DIAS = 30;

export const NIVELES = {
  1: { label: 'Ameno', short: 'Nivel 1 · ameno', tone: 'calm' },
  2: { label: 'Recordatorio firme', short: 'Nivel 2 · firme', tone: 'firm' },
  3: { label: 'Serio', short: 'Nivel 3 · serio', tone: 'serious' },
  4: { label: 'Mercadería frenada hasta pagar', short: 'Nivel 4 · frenada', tone: 'stop' },
};

export const CANALES = [['whatsapp', 'WhatsApp'], ['llamada', 'Llamada'], ['mail', 'Mail'], ['otro', 'Otro']];
export const RESPUESTAS = [
  ['sin_respuesta', 'Todavía no respondió'],
  ['promete_fecha', 'Promete pagar en una fecha'],
  ['pide_prorroga', 'Pide más plazo'],
  ['no_responde', 'No responde'],
  ['disputa', 'No está de acuerdo con lo que debe'],
  ['pago', 'Dice que ya pagó'],
];
export const FORMAS_PAGO = [['transferencia', 'Transferencia'], ['cheque', 'Cheque / e-cheq'], ['efectivo', 'Efectivo'], ['otro', 'Otra']];
export const respuestaLabel = (tipo) => RESPUESTAS.find(([id]) => id === tipo)?.[1] || '';
export const canalLabel = (id) => CANALES.find(([key]) => key === id)?.[1] || '';

const DAY = 86400000;
const toDate = (iso) => new Date(`${String(iso).slice(0, 10)}T12:00:00Z`);
export const daysBetween = (from, to) => Math.round((toDate(to) - toDate(from)) / DAY);
export const addDays = (iso, days) => new Date(toDate(iso).getTime() + days * DAY).toISOString().slice(0, 10);
const shortDate = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '');
const day = (value) => String(value || '').slice(0, 10);
const firstName = (text) => String(text || '').trim().split(/\s+/)[0] || '';

/** Clave de un cliente en el registro: empresa + ficha de Contabilium (igual que clientBalances). */
export const gestionKey = (company, clienteId) => `${company}:${clienteId}`;

/** Agrupa las filas de cobranza_gestiones por cliente (más nueva primero). */
export function groupGestiones(rows = []) {
  const map = new Map();
  for (const row of rows) {
    const key = gestionKey(row.company, row.cliente_id);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(row);
  }
  for (const list of map.values()) list.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  return map;
}

/** Nivel por atraso (días desde la factura más vieja que sigue pendiente). Hasta 30 días está en plazo. */
export function nivelPorAtraso(days) {
  if (days <= PLAZO_DIAS) return 1;
  if (days <= 45) return 2;
  if (days <= 60) return 3;
  return 4;
}

/** ¿El cheque prometido respeta los 30 días desde la emisión de la factura más vieja? */
export function chequeFueraDePlazo(oldestFecha, chequeFecha) {
  if (!oldestFecha || !chequeFecha) return false;
  return daysBetween(oldestFecha, chequeFecha) > CHEQUE_DIAS;
}

/** Estado de cobranza de un cliente: row = clientShare (seller-balances.mjs), gestiones = sus filas (más nueva primero).
 *  Devuelve { nivel, nivelAtraso, reclamos, incumplidas, ultima, promesa, prorroga, autorizacion, frenada, motivos, atraso, vence }. */
export function cobranzaState(row, gestiones = [], today) {
  const items = (row?.items || []).filter((item) => item.pendiente > 0);
  const oldest = items.map((item) => item.fecha).filter(Boolean).sort()[0] || '';
  const days = oldest && today ? Math.max(0, daysBetween(oldest, today)) : Number(row?.days) || 0;
  const vence = oldest ? addDays(oldest, PLAZO_DIAS) : '';
  const atraso = Math.max(0, days - PLAZO_DIAS);
  // Solo cuentan los reclamos por la deuda de ahora (hechos desde la factura pendiente más vieja).
  const relevant = gestiones.filter((g) => !oldest || day(g.created_at) >= oldest);
  const reclamos = relevant.filter((g) => g.tipo === 'reclamo');
  const ultima = reclamos[0] || null;
  const vigentes = (tipo) => relevant.filter((g) => g.tipo === tipo && g.hasta && g.hasta >= today).sort((a, b) => b.hasta.localeCompare(a.hasta))[0] || null;
  const prorroga = vigentes('prorroga');
  const autorizacion = vigentes('autoriza_salida');
  // Promesas incumplidas: fecha prometida vencida (y prórrogas vencidas) sin que el cliente haya salido de la lista.
  const promesas = reclamos.filter((g) => g.fecha_prometida);
  const incumplidas = promesas.filter((g) => g.fecha_prometida < today).length
    + relevant.filter((g) => g.tipo === 'prorroga' && g.hasta && g.hasta < today).length;
  const promesa = promesas.filter((g) => g.fecha_prometida >= today).sort((a, b) => a.fecha_prometida.localeCompare(b.fecha_prometida))[0] || null;
  const dijoQuePago = ultima?.respuesta_tipo === 'pago' && daysBetween(day(ultima.updated_at || ultima.created_at), today) <= 7;
  const nivelAtraso = nivelPorAtraso(days);
  const nivelReclamos = Math.min(4, 1 + reclamos.length + incumplidas);
  let nivel = Math.max(nivelAtraso, nivelReclamos);
  // Antes del vencimiento (30 días) nunca pasa de firme aunque haya varios recordatorios.
  if (days <= PLAZO_DIAS && !incumplidas) nivel = Math.min(nivel, 2);
  const motivos = [];
  if (atraso > 0) motivos.push(`vencida hace ${atraso} ${atraso === 1 ? 'día' : 'días'} (plazo ${PLAZO_DIAS} días)`);
  else if (days >= PLAZO_MIN) motivos.push(`vence el ${shortDate(vence)}`);
  if (reclamos.length) motivos.push(`${reclamos.length} ${reclamos.length === 1 ? 'reclamo' : 'reclamos'}`);
  if (incumplidas) motivos.push(`${incumplidas} ${incumplidas === 1 ? 'promesa incumplida' : 'promesas incumplidas'}`);
  if (prorroga) {
    nivel = 1;
    motivos.push(`prórroga de ${prorroga.created_by_name || prorroga.created_by} hasta el ${shortDate(prorroga.hasta)}`);
  } else if (dijoQuePago) {
    nivel = 1;
    motivos.push('dice que pagó: verificalo en Cobros');
  } else if (promesa) {
    motivos.push(`prometió pagar el ${shortDate(promesa.fecha_prometida)}`);
  }
  if (ultima?.respuesta_tipo === 'disputa') motivos.push('no está de acuerdo: revisalo con su comercial antes de seguir');
  const frenada = nivel === 4 && !autorizacion;
  // 05/12 (Felipe): pasados los 30 días de la factura la mercadería no sale, salvo autorización del comercial, gerencia
  // o David (o prórroga a un cliente fidelizado). Solo avisa: nada se bloquea solo.
  const bloqueo = atraso > 0 && !autorizacion && !prorroga && !dijoQuePago;
  if ((nivel === 4 || atraso > 0) && autorizacion) motivos.push(`salida autorizada por ${autorizacion.created_by_name || autorizacion.created_by} hasta el ${shortDate(autorizacion.hasta)}`);
  return { nivel, nivelAtraso, reclamos: reclamos.length, incumplidas, ultima, promesa, prorroga, autorizacion, frenada, bloqueo, dijoQuePago, motivos, atraso, days, oldest, vence };
}

/** Advertencia si la fecha prometida (o el cheque) pasa el plazo de 30 días. */
export function promesaAviso({ oldest, fechaPrometida, formaPago, chequeFecha } = {}) {
  if (formaPago === 'cheque' && chequeFueraDePlazo(oldest, chequeFecha || fechaPrometida)) {
    return `El cheque tiene que ser a ${CHEQUE_DIAS} días de la emisión de la factura (a más tardar el ${shortDate(addDays(oldest, CHEQUE_DIAS))}). Si lo acepta igual, que lo autorice su comercial con una prórroga.`;
  }
  return '';
}

const MAX_LINES = 8;
function detalle(row) {
  const items = [...(row.items || [])].filter((item) => item.pendiente > 0).sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
  const lines = items.slice(0, MAX_LINES).map((item) => `• ${item.tipo} ${item.numero}${item.fecha ? ` del ${shortDate(item.fecha)}` : ''}: ${money(item.pendiente, item.currency)}`);
  if (items.length > MAX_LINES) lines.push(`• y ${items.length - MAX_LINES} comprobantes más`);
  const total = [row.debe?.USD ? money(row.debe.USD, 'USD') : '', row.debe?.ARS ? money(row.debe.ARS, 'ARS') : ''].filter(Boolean).join(' y ');
  return { items, lines, total };
}

/** Mensaje sugerido según el nivel (plantillas sin IA, tono rioplatense; nunca amenazante). */
export function cobranzaMessage(row, state, { contact = '', sender = '' } = {}) {
  const nivel = state?.nivel || 1;
  const name = firstName(contact);
  const { items, lines, total } = detalle(row);
  const uno = items.length === 1;
  const soy = sender ? `, soy ${firstName(sender)}` : '';
  const promesaRota = state?.incumplidas > 0;
  if (nivel === 1) {
    return [
      name ? `Hola ${name}, ¿cómo estás?` : '¡Hola! ¿Cómo estás?',
      `Te escribo${soy}, de Grupo Poliplast, para recordarte ${uno ? 'un comprobante que figura pendiente' : 'unos comprobantes que figuran pendientes'} en nuestra cuenta:`,
      ...lines,
      `Total pendiente: ${total}.`,
      'Si ya lo abonaste, avisame y lo verifico, así no te volvemos a escribir. ¡Gracias!',
    ].join('\n');
  }
  if (nivel === 2) {
    return [
      name ? `Hola ${name}, ¿cómo va?` : 'Hola, ¿cómo va?',
      `Te vuelvo a escribir${soy}, de Grupo Poliplast, por ${uno ? 'este comprobante que sigue pendiente' : 'estos comprobantes que siguen pendientes'}:`,
      ...lines,
      `Total pendiente: ${total}.`,
      `Nuestras facturas se abonan dentro de los ${PLAZO_DIAS} días. ¿Me confirmás qué día lo vas a poder pagar, así lo dejo anotado?`,
    ].join('\n');
  }
  if (nivel === 3) {
    return [
      name ? `Hola ${name}.` : 'Hola.',
      `Te escribo${soy}, de Grupo Poliplast, porque ${uno ? 'este comprobante sigue' : 'estos comprobantes siguen'} sin abonar${promesaRota ? ' y la fecha que habíamos quedado ya pasó' : ''}:`,
      ...lines,
      `Total pendiente: ${total}.`,
      'Necesito que lo regularicemos esta semana: no puedo permitir que se prolongue más. Si hay algún problema con la factura o con el pago, contame y lo vemos juntos.',
    ].join('\n');
  }
  return [
    name ? `Hola ${name}.` : 'Hola.',
    `Te escribo${soy}, de Grupo Poliplast. Lamentablemente ${uno ? 'este comprobante sigue pendiente' : 'estos comprobantes siguen pendientes'} hace más de lo acordado:`,
    ...lines,
    `Total pendiente: ${total}.`,
    'Hasta que se regularice la cuenta, no podemos despachar mercadería nueva. Apenas lo abones (o si ya lo hiciste, mandame el comprobante), lo verifico y seguimos como siempre.',
  ].join('\n');
}

/** Comprobantes que se guardan con el reclamo (lo reclamado, sin datos del comprador). */
export function reclamoComprobantes(row) {
  return (row?.items || []).filter((item) => item.pendiente > 0).slice(0, 30)
    .map((item) => ({ tipo: item.tipo, numero: item.numero, fecha: item.fecha, pendiente: item.pendiente, moneda: item.currency }));
}

/** ¿Este cliente (por CUIT o nombre) tiene la mercadería frenada? frenos = filas de la vista cobranza_frenos. */
const plain = (text) => String(text || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\b(s\.?a\.?|s\.?r\.?l\.?|sas)\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
export function frenoFor(frenos = [], { cuit = '', cliente = '' } = {}) {
  const digits = String(cuit || '').replace(/\D/g, '');
  const name = plain(cliente);
  return frenos.find((row) => (digits.length === 11 && String(row.cuit || '').replace(/\D/g, '') === digits)
    || (name.length >= 4 && plain(row.cliente) === name)) || null;
}

// --- 05/12 (Felipe, «lunes cobranzas»): resumen corto, lectura de la respuesta y bloqueo de despacho ---

/** «Reclamos: N · última respuesta: … · próximo tono: …» para la fila del deudor (Deudores y Facturación → Saldos). */
export function resumenReclamos(state) {
  if (!state) return '';
  const partes = [`Reclamos: ${state.reclamos || 0}`];
  const ultima = state.ultima;
  if (ultima?.respuesta_tipo && ultima.respuesta_tipo !== 'sin_respuesta') {
    const fecha = ultima.fecha_prometida ? ` (${shortDate(ultima.fecha_prometida)})` : '';
    partes.push(`última respuesta: ${respuestaLabel(ultima.respuesta_tipo).toLowerCase()}${fecha}`);
  } else if (ultima) {
    partes.push('última respuesta: sin anotar');
  }
  partes.push(`próximo tono: ${NIVELES[state.nivel]?.label.toLowerCase() || 'ameno'}`);
  return partes.join(' · ');
}

const DIAS_SEMANA = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
const weekday = (iso) => toDate(iso).getUTCDay();
const lastOfMonth = (iso) => { const d = toDate(iso); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0, 12)).toISOString().slice(0, 10); };
const plainText = (text) => String(text || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Lee lo que dijo el cliente («te pago mañana», «la semana que viene», «el viernes», «a fin de mes», «el 15», «ya te
 * transferí»…) y propone el tipo de respuesta y la fecha. Solo sugiere: la persona la confirma antes de guardar.
 * Devuelve { tipo, fecha } o null si no entiende nada. today = 'AAAA-MM-DD' (día argentino).
 */
export function leerRespuesta(text, today) {
  const t = plainText(text);
  if (!t || !today) return null;
  if (/\b(ya (te |les )?(pague|pagamos|transferi|transferimos|deposite|depositamos|mande el comprobante)|esta pago|esta pagad[ao]|te pase el comprobante)\b/.test(t)) return { tipo: 'pago', fecha: '' };
  if (/\b(no (estoy|estamos) de acuerdo|no (te |les )?debo|no corresponde|esta mal facturad|reclamo|devolucion)\b/.test(t)) return { tipo: 'disputa', fecha: '' };
  if (/\b(mas plazo|mas tiempo|prorroga|esperame|esperanos|aguantame|banca(me|nos))\b/.test(t) && !/\b(manana|semana|lunes|martes|miercoles|jueves|viernes|fin de mes|el \d)/.test(t)) return { tipo: 'pide_prorroga', fecha: '' };
  let fecha = '';
  let m;
  if (/\bpasado manana\b/.test(t)) fecha = addDays(today, 2);
  else if (/\bmanana\b/.test(t)) fecha = addDays(today, 1);
  else if (/\bhoy\b/.test(t)) fecha = today;
  else if (/\b(la semana que viene|la proxima semana|la semana proxima)\b/.test(t)) {
    // El viernes de la semana que viene (el último día hábil de esa semana).
    const toMonday = (8 - weekday(today)) % 7 || 7;
    fecha = addDays(today, toMonday + 4);
  } else if (/\b(fin de mes|a fin de mes|fines de mes|ultimo del mes)\b/.test(t)) fecha = lastOfMonth(today);
  else if ((m = t.match(/\ben (\d{1,2}) dias\b/))) fecha = addDays(today, Number(m[1]));
  else if ((m = t.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/))) {
    const day = Number(m[1]); const month = Number(m[2]);
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      let year = Number(today.slice(0, 4));
      if (m[3]) year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
      let iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      if (!m[3] && iso < today) iso = `${year + 1}${iso.slice(4)}`;
      fecha = iso;
    }
  } else if ((m = t.match(/\b(?:el )?(lunes|martes|miercoles|jueves|viernes|sabado)\b/))) {
    const target = DIAS_SEMANA.indexOf(m[1]);
    const ahead = ((target - weekday(today)) + 7) % 7 || 7;
    fecha = addDays(today, ahead);
  } else if ((m = t.match(/\bel (\d{1,2})\b/))) {
    const day = Number(m[1]);
    if (day >= 1 && day <= 31) {
      const [y, mo] = today.split('-').map(Number);
      let iso = `${y}-${String(mo).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      if (iso < today) iso = mo === 12 ? `${y + 1}-01-${String(day).padStart(2, '0')}` : `${y}-${String(mo + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      fecha = iso;
    }
  }
  if (!fecha) return null;
  return { tipo: 'promete_fecha', fecha };
}

/**
 * Clientes con facturas de MÁS de 30 días (bloqueo de despacho). clients = clientBalances(...).clients (ya con el corte
 * al 01/01/2026 y las notas de crédito aplicadas). Solo lo pendiente, sin Mercado Libre ni saldos a favor.
 * cuits = Map clave → CUIT. Devuelve [{ company, cliente_id, cliente, cuit, dias, oldest, vencido_usd, vencido_ars, comprobantes }].
 */
export function vencidosDespacho(clients = [], { cuits = new Map(), plazo = PLAZO_DIAS } = {}) {
  const out = [];
  for (const client of clients) {
    const items = (client.items || []).filter((item) => !item.credit && item.pendiente > 0 && !item.ml && Number(item.days) > plazo);
    if (!items.length) continue;
    let usd = 0; let ars = 0; let dias = 0; let oldest = '';
    for (const item of items) {
      if (item.currency === 'USD') usd += item.pendiente;
      else { ars += item.pendiente; const rate = Number(item.tc); if (rate > 1) usd += item.pendiente / rate; }
      if (item.days >= dias) { dias = item.days; oldest = item.fecha; }
    }
    out.push({
      company: client.company, cliente_id: String(client.clienteId || ''), cliente: client.cliente,
      cuit: String(cuits?.get?.(client.key) || '').replace(/\D/g, '') || null,
      dias, oldest, vencido_usd: Math.round(usd * 100) / 100, vencido_ars: Math.round(ars * 100) / 100,
      comprobantes: items.slice(0, 10).map((item) => ({ tipo: item.tipo, numero: item.numero, fecha: item.fecha, pendiente: item.pendiente, moneda: item.currency })),
    });
  }
  return out.sort((a, b) => b.dias - a.dias);
}

/** Texto del aviso de despacho (Entregas, Mostrador, presupuestos). freno = fila de la vista cobranza_frenos. */
export function textoFreno(freno) {
  if (!freno) return '';
  const quien = 'No debería salir sin autorización del comercial, gerencia o David (se carga en Ventas → Deudores y queda anotado quién autorizó).';
  if (freno.motivo === 'vencida') {
    return `${freno.cliente} tiene facturas de más de ${PLAZO_DIAS} días sin pagar (la más vieja, de hace ${freno.dias} días). ${quien}`;
  }
  return `${freno.cliente} tiene la mercadería frenada por deuda (reclamo del ${shortDate(day(freno.frenado_at))}${freno.frenado_por ? `, ${freno.frenado_por}` : ''}). ${quien}`;
}
