// Acciones de un toque y datos resumidos de la ficha del cliente (4/12, QA por rol comercial).
import { possibleWhatsAppLink } from './prospect-model.mjs';
import { formatDate, formatDateAr } from './utils.mjs';

const digitsOf = (value) => String(value || '').replace(/\D/g, '');

// Celular argentino a 549 + 10 dígitos: acepta «+54 9 11 …», «54 11 15 …», «011 15 …», «11 15 …» y «9 11 …».
export function argentineMobile(phone = '') {
  let d = digitsOf(phone);
  if (!d) return '';
  if (d.startsWith('00')) d = d.slice(2);
  if (/^549\d{10}$/.test(d)) return d;
  if (d.startsWith('54')) d = d.slice(2);
  if (d.startsWith('9') && d.length === 11) d = d.slice(1);
  if (d.startsWith('0')) d = d.slice(1);
  // 11 15 xxxx xxxx → 11 xxxx xxxx (el 15 va después de la característica, de 2 a 4 dígitos).
  if (d.length === 12) {
    for (const size of [2, 3, 4]) {
      if (d.slice(size, size + 2) === '15') { d = d.slice(0, size) + d.slice(size + 2); break; }
    }
  }
  return d.length === 10 ? `549${d}` : '';
}

// Teléfonos de la ficha en orden: el de la ficha, después el contacto principal y el resto.
export function clientPhones(client = {}, contacts = []) {
  const sorted = [...contacts].sort((a, b) => Number(Boolean(b.primary)) - Number(Boolean(a.primary)));
  const list = [client.phone, ...sorted.flatMap((c) => [c.phone, c.whatsappId])].map((p) => String(p || '').trim()).filter(Boolean);
  return [...new Set(list)];
}

// Llamar: el primer teléfono con al menos 8 dígitos. WhatsApp: solo si hay un celular argentino válido.
export function quickContactLinks(client = {}, contacts = []) {
  const phones = clientPhones(client, contacts);
  const callable = phones.find((p) => digitsOf(p).length >= 8) || '';
  const callDigits = digitsOf(callable);
  const call = callable ? `tel:${String(callable).trim().startsWith('+') ? '+' : ''}${callDigits}` : '';
  let whatsapp = '';
  for (const phone of phones) {
    const mobile = argentineMobile(phone);
    if (mobile) { whatsapp = possibleWhatsAppLink(mobile); break; }
  }
  return { call, callLabel: callable, whatsapp };
}

// Una sola «Última compra»: la más nueva según facturas (ventas cargadas o Contabilium); la cargada a mano solo si no hay facturas.
export function lastPurchaseFact({ detected = null, contabiliumDate = '', manual = '' } = {}) {
  const fromSales = detected?.date ? String(detected.date).slice(0, 10) : '';
  const fromCtb = contabiliumDate ? String(contabiliumDate).slice(0, 10) : '';
  if (fromSales || fromCtb) {
    if (fromSales && fromSales >= fromCtb) {
      const extra = [(detected.products || []).filter(Boolean).join(', '), detected.unit].filter(Boolean).join(' · ');
      return { value: `${formatDate(fromSales)}${extra ? ` · ${extra}` : ''}`, source: 'facturas' };
    }
    return { value: `${formatDate(fromCtb)} · según Contabilium`, source: 'contabilium' };
  }
  if (String(manual || '').trim()) return { value: `${formatDateAr(manual)} (cargada a mano)`, source: 'manual' };
  return { value: '', source: '' };
}

// Separa los datos con valor de los que faltan («A confirmar»), para plegar los vacíos.
export function splitFacts(facts = []) {
  const filled = []; const missing = [];
  for (const fact of facts) (String(fact.value ?? '').trim() ? filled : missing).push(fact);
  return { filled, missing };
}
