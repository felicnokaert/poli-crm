// Compras → Proveedores → «Cómo le pagamos» (11/12, Felipe: «que las condiciones de pago del proveedor se detecten
// solas»). Lógica pura: junta lo que ya hay y PROPONE la forma de pago más frecuente y el plazo promedio, con el origen
// de cada dato. Nunca guarda nada: Diego confirma o corrige en la ficha (supplier_profiles.pago_forma / pago_dias).
// Fuentes:
//  - Contabilium (espejo contabilium_compras, si la API lo da): condición de venta del comprobante de compra y la fecha
//    de vencimiento contra la de emisión.
//  - Pagos a proveedores de la app (recibos.pagos_proveedor): forma (transferencia, cheque o e-cheq propio, efectivo),
//    cheque diferido (fecha de cobro − fecha del pago) y, con las órdenes que cancela, días desde el pedido o la
//    recepción hasta el pago (pagado antes de recibir = anticipado).
//  - Lo leído de sus facturas/presupuestos (la nota «Condiciones: …» que deja la lectura con IA en la orden).

const DAY = 86400000;
const plain = (value) => String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const dayOf = (value) => { const text = String(value || '').slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : ''; };
const daysBetween = (from, to) => Math.round((Date.parse(`${dayOf(to)}T12:00:00Z`) - Date.parse(`${dayOf(from)}T12:00:00Z`)) / DAY);

export const PAY_FORMS = {
  anticipado: 'Anticipado',
  transferencia: 'Transferencia',
  cheque: 'Cheque',
  echeq: 'E-cheq',
  efectivo: 'Efectivo',
  cuenta_corriente: 'Cuenta corriente',
  tarjeta: 'Tarjeta',
};
const FORM_FROM_PAYMENT = { transferencia: 'transferencia', cheque_propio: 'cheque', echeq_propio: 'echeq', efectivo: 'efectivo' };

/**
 * Lee un texto de condiciones («Condiciones de venta: ANTICIPADO», «cheque a 30 días», «Cta. Cte. 15 días»…).
 * Devuelve { forma, dias } (cada uno puede faltar) o null si no dice nada útil.
 */
export function parseTermsText(text = '') {
  const value = plain(text);
  if (!value.trim()) return null;
  let forma = '';
  let dias = null;
  if (/anticipad|adelantad|pago previo|antes de (la )?entrega|contra (orden|pedido)/.test(value)) { forma = 'anticipado'; dias = 0; }
  else if (/e-?cheq/.test(value)) forma = 'echeq';
  else if (/cheque/.test(value)) forma = 'cheque';
  else if (/transferencia|transf\b|deposito bancario/.test(value)) forma = 'transferencia';
  else if (/cuenta corriente|cta\.? ?cte/.test(value)) forma = 'cuenta_corriente';
  else if (/tarjeta/.test(value)) forma = 'tarjeta';
  else if (/efectivo/.test(value)) forma = 'efectivo';
  const match = value.match(/(\d{1,3})\s*(?:dias|d\b|ds\b|dd\b)/);
  if (match && dias == null) dias = Math.min(365, Number(match[1]));
  if (dias == null && /contado|contra entrega|contrareembolso|contra reembolso/.test(value)) dias = 0;
  if (dias == null && /\b(un|1) mes\b/.test(value)) dias = 30;
  if (!forma && dias == null) return null;
  return { forma, dias };
}

/** «Condiciones: …» de las notas de una orden (las deja la lectura con IA de la factura o el presupuesto). */
export function termsFromNotes(notes = '') {
  const match = String(notes || '').match(/condiciones(?: de (?:venta|pago))?\s*:\s*([^.\n]{2,200})/i);
  return match ? match[1].trim() : '';
}

/** Lo que trae un comprobante de compra de Contabilium (condición de venta y vencimiento). */
export function evidenceFromMirror(row = {}) {
  const parsed = parseTermsText(row.condicion || '') || {};
  let dias = parsed.dias;
  if (dias == null && dayOf(row.vence) && dayOf(row.fecha)) {
    const gap = daysBetween(row.fecha, row.vence);
    if (gap >= 0 && gap <= 365) dias = gap;
  }
  if (!parsed.forma && dias == null) return null;
  return { source: 'contabilium', forma: parsed.forma || '', dias: dias ?? null, day: dayOf(row.fecha), text: row.condicion || '' };
}

/**
 * Un pago a proveedor de la app. orders: Map id → orden; received: Map id → día de la primera recepción.
 * Plazo = cheque diferido (fecha de cobro − pago) o días desde que llegó la mercadería (o se pidió) hasta el pago.
 */
export function evidenceFromPayment(payment = {}, { orders = new Map(), received = new Map() } = {}) {
  if (!payment || payment.anulada) return null;
  const paid = dayOf(payment.fecha);
  let forma = FORM_FROM_PAYMENT[payment.forma] || '';
  let dias = null;
  const cobro = dayOf(payment.cheque_fecha_cobro);
  if ((forma === 'cheque' || forma === 'echeq') && cobro && paid) {
    const gap = daysBetween(paid, cobro);
    if (gap >= 0 && gap <= 365) dias = gap;
  }
  const linked = (payment.ordenes || []).map((id) => orders.get(id)).filter(Boolean);
  if (linked.length && paid) {
    const arrivals = linked.map((order) => received.get(order.id)).filter(Boolean).sort();
    const asked = linked.map((order) => dayOf(order.ordered_at || order.created_at)).filter(Boolean).sort();
    if (asked.length && paid >= asked[0] && (!arrivals.length || paid < arrivals[0])) {
      // Pagado después de pedir y antes de recibir: anticipado.
      return { source: 'pagos', forma: 'anticipado', dias: 0, via: forma, day: paid };
    }
    if (arrivals.length && dias == null) {
      const gap = daysBetween(arrivals[0], paid);
      if (gap >= 0 && gap <= 365) dias = gap;
    }
  }
  if (!forma && dias == null) return null;
  return { source: 'pagos', forma, dias, day: paid };
}

/** Una orden con «Condiciones: …» en las notas (factura o presupuesto leído con IA). */
export function evidenceFromOrder(order = {}) {
  const text = termsFromNotes(order.notes);
  const parsed = text ? parseTermsText(text) : null;
  if (!parsed) return null;
  return { source: 'lectura', forma: parsed.forma, dias: parsed.dias, day: dayOf(order.ordered_at || order.created_at), text };
}

const SOURCE_LABEL = { contabilium: ['comprobante de Contabilium', 'comprobantes de Contabilium'], pagos: ['pago cargado en la app', 'pagos cargados en la app'], lectura: ['factura o presupuesto leído', 'facturas o presupuestos leídos'] };

/**
 * La propuesta: forma más frecuente (empate → la más reciente) y plazo promedio (redondeado), con de dónde sale.
 * Devuelve null si no hay ningún dato.
 */
export function payTermsGuess(evidence = []) {
  const rows = evidence.filter(Boolean);
  if (!rows.length) return null;
  const forms = new Map();
  for (const row of rows) {
    if (!row.forma) continue;
    const prev = forms.get(row.forma) || { count: 0, last: '' };
    forms.set(row.forma, { count: prev.count + 1, last: row.day > prev.last ? row.day : prev.last });
  }
  const ranked = [...forms.entries()].sort((a, b) => b[1].count - a[1].count || String(b[1].last).localeCompare(String(a[1].last)));
  const forma = ranked[0]?.[0] || '';
  const withDays = rows.filter((row) => row.dias != null && Number.isFinite(Number(row.dias)));
  const dias = withDays.length ? Math.round(withDays.reduce((sum, row) => sum + Number(row.dias), 0) / withDays.length) : null;
  const bySource = {};
  for (const row of rows) bySource[row.source] = (bySource[row.source] || 0) + 1;
  const origin = Object.entries(bySource).map(([source, count]) => `${count} ${SOURCE_LABEL[source]?.[count === 1 ? 0 : 1] || source}`);
  const formCount = forma ? forms.get(forma).count : 0;
  const formsWithData = rows.filter((row) => row.forma).length;
  return {
    forma, formaLabel: PAY_FORMS[forma] || '', formCount, formsWithData,
    dias, daysSamples: withDays.length,
    samples: rows.length, origin, bySource,
    others: ranked.slice(1).map(([key, info]) => `${PAY_FORMS[key] || key} (${info.count})`),
    texts: [...new Set(rows.map((row) => row.text).filter(Boolean))].slice(0, 3),
    text: guessText({ forma, dias }),
  };
}

/** «Transferencia a 30 días», «Anticipado», «Cheque al contado». */
export function guessText({ forma = '', dias = null } = {}) {
  const label = PAY_FORMS[forma] || '';
  if (forma === 'anticipado') return 'Anticipado';
  const when = dias == null ? '' : dias === 0 ? 'contado' : `a ${dias} días`;
  return [label, when].filter(Boolean).join(' ') || '';
}

/**
 * Cómo está la ficha frente a lo detectado: 'sin-dato' (no hay nada que proponer), 'proponer' (la ficha está vacía),
 * 'coincide' (lo cargado ya es lo detectado), 'difiere' (cargado distinto: no se pisa, se muestra la diferencia).
 */
export function payTermsStatus(profile = {}, guess = null) {
  if (!guess) return 'sin-dato';
  const loadedForma = plain(profile?.pago_forma || '');
  const loadedDias = profile?.pago_dias == null || profile.pago_dias === '' ? null : Number(profile.pago_dias);
  if (!loadedForma && loadedDias == null) return 'proponer';
  const sameForma = !guess.forma || plain(PAY_FORMS[guess.forma]) === loadedForma || (parseTermsText(loadedForma)?.forma || '') === guess.forma;
  const sameDias = guess.dias == null || loadedDias == null || Math.abs(loadedDias - guess.dias) <= 5;
  return sameForma && sameDias ? 'coincide' : 'difiere';
}

/** Lo que se guarda al confirmar (solo forma y plazo; nada más de la ficha). */
export function payTermsFields(guess = null) {
  if (!guess) return {};
  const out = {};
  if (guess.forma) out.pago_forma = PAY_FORMS[guess.forma];
  if (guess.dias != null) out.pago_dias = guess.dias;
  return out;
}
