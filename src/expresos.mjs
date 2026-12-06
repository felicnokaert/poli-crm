// Expresos en Logística (6/12, Felipe: «la info de los expresos tiene que estar a mano en Depósito, no solo en
// Entregas → Ajustes»). Lógica pura de Depósito → Stock → pestaña «Expresos» (src/Expresos.jsx). Una sola fuente:
// las tablas de Entregas (entregas_expresos = la lista, expreso_fichas = la ficha, entregas_pedidos = lo que salió).
// No hay columna de zona: la provincia o zona sale del texto de las direcciones y nombres de las sucursales.
import { possibleWhatsAppLink } from './prospect-model.mjs';

const plain = (text = '') => String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Zonas que se reconocen en el texto (el orden importa: CABA antes que «Buenos Aires»).
const ZONAS = [
  ['CABA', /\b(caba|capital federal|ciudad autonoma|c\.a\.b\.a)\b/],
  ['GBA', /\b(gba|gran buenos aires|conurbano|avellaneda|quilmes|lanus|lomas de zamora|la matanza|moron|san martin|tigre|pilar|berazategui|florencio varela|villa dominico|wilde|bernal|san isidro|vicente lopez|tres de febrero|merlo|moreno|ezeiza|esteban echeverria|almirante brown|escobar)\b/],
  ['Buenos Aires', /\b(buenos aires|pba|mar del plata|bahia blanca|la plata|tandil|necochea|olavarria|azul|junin|pergamino|tres arroyos|zarate|campana|lujan|chivilcoy)\b/],
  ['Córdoba', /\bcordoba\b|\brio cuarto\b|\bvilla maria\b/],
  ['Santa Fe', /\bsanta fe\b|\brosario\b|\brafaela\b|\bvenado tuerto\b/],
  ['Entre Ríos', /\bentre rios\b|\bparana\b|\bconcordia\b|\bgualeguaychu\b/],
  ['Mendoza', /\bmendoza\b|\bsan rafael\b/],
  ['San Juan', /\bsan juan\b/],
  ['San Luis', /\bsan luis\b|\bvilla mercedes\b/],
  ['La Rioja', /\bla rioja\b/],
  ['Catamarca', /\bcatamarca\b/],
  ['Tucumán', /\btucuman\b/],
  ['Salta', /\bsalta\b/],
  ['Jujuy', /\bjujuy\b/],
  ['Santiago del Estero', /\bsantiago del estero\b/],
  ['Chaco', /\bchaco\b|\bresistencia\b/],
  ['Corrientes', /\bcorrientes\b/],
  ['Misiones', /\bmisiones\b|\bposadas\b|\bobera\b/],
  ['Formosa', /\bformosa\b/],
  ['La Pampa', /\bla pampa\b|\bsanta rosa\b/],
  ['Neuquén', /\bneuquen\b/],
  ['Río Negro', /\brio negro\b|\bbariloche\b|\bviedma\b|\bgeneral roca\b|\bcipolletti\b/],
  ['Chubut', /\bchubut\b|\bcomodoro\b|\btrelew\b|\bpuerto madryn\b/],
  ['Santa Cruz', /\bsanta cruz\b|\brio gallegos\b/],
  ['Tierra del Fuego', /\btierra del fuego\b|\bushuaia\b|\brio grande\b/],
];

/** Zonas (provincias, CABA o GBA) que se leen en un texto. */
export function zonasDeTexto(text = '') {
  const t = plain(text).replace(/[.,;()]/g, ' ');
  if (!t.trim()) return [];
  return ZONAS.filter(([, re]) => re.test(t)).map(([name]) => name);
}

/** Zonas de un expreso, leídas de sus sucursales (nombre y dirección) y de las notas. */
export function zonasDeFicha(ficha = null) {
  if (!ficha) return [];
  // De la dirección se mira lo que va después de la primera coma (localidad, provincia): «Av. Corrientes 1000, CABA»
  // no es Corrientes ni «Bv. San Juan 50, Córdoba» es San Juan.
  const lugar = (direccion = '') => { const partes = String(direccion || '').split(','); return partes.length > 1 ? partes.slice(1).join(',') : partes[0]; };
  const textos = [...(Array.isArray(ficha.sucursales) ? ficha.sucursales : []).flatMap((s) => [s?.nombre, lugar(s?.direccion)]), ficha.notas];
  return [...new Set(textos.flatMap((t) => zonasDeTexto(t)))];
}

/** Link tel: con solo los dígitos (y el + si lo tenía). Vacío si no parece un teléfono. */
export function telLink(phone = '') {
  const raw = String(phone || '').trim();
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 6) return '';
  return `tel:${raw.startsWith('+') ? '+' : ''}${digits}`;
}

/** WhatsApp solo si es celular argentino: +54 9 …, o 10 dígitos marcados como celular / WhatsApp. */
export function whatsappDe(phone = '') {
  const raw = String(phone || '');
  const direct = possibleWhatsAppLink(raw);
  if (direct) return direct;
  let digits = raw.replace(/\D/g, '').replace(/^00/, '');
  if (digits.startsWith('54')) digits = digits.slice(2);
  if (digits.startsWith('9')) digits = digits.slice(1);
  if (digits.startsWith('0')) digits = digits.slice(1);
  if (digits.length === 10 && /\b(cel|celular|movil|whats?app|wsp|wa)\b/.test(plain(raw))) return possibleWhatsAppLink(`549${digits}`);
  return '';
}

/** Link al mapa (Google Maps, búsqueda) con la dirección de la sucursal. */
export function mapaLink(direccion = '', expreso = '') {
  const d = String(direccion || '').trim();
  if (!d) return '';
  const q = /argentina/i.test(d) ? d : `${d}, Argentina`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([expreso, q].filter(Boolean).join(' '))}`;
}

/** Web con https:// (la ficha puede guardarla sin). */
export function webLink(web = '') {
  const w = String(web || '').trim();
  if (!w) return '';
  return /^https?:\/\//i.test(w) ? w : `https://${w}`;
}

const SALIO = new Set(['despachado', 'entregado']);
const dayIso = (date) => new Date(date).toISOString().slice(0, 10);

/**
 * Por expreso: cuántos pedidos salieron (despachados o entregados) en los últimos `dias` días y el último despacho.
 * pedidos = [{ expreso_id, estado, fecha_despacho }]. Devuelve Map expreso_id → { ultimos30, ultimo }.
 */
export function resumenDespachos(pedidos = [], { hoy = new Date(), dias = 30 } = {}) {
  const desde = dayIso(new Date(new Date(hoy).getTime() - dias * 86400000));
  const out = new Map();
  for (const p of pedidos || []) {
    if (!p?.expreso_id || !p.fecha_despacho || !SALIO.has(String(p.estado || ''))) continue;
    const fecha = String(p.fecha_despacho).slice(0, 10);
    const row = out.get(p.expreso_id) || { ultimos30: 0, ultimo: '' };
    if (fecha >= desde) row.ultimos30 += 1;
    if (fecha > row.ultimo) row.ultimo = fecha;
    out.set(p.expreso_id, row);
  }
  return out;
}

/** «12/11/2026» desde «2026-11-12». */
export function fechaCorta(iso = '') {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

const NO_ES_EXPRESO = new Set(['otro', 'retira el cliente']);

/** Une la lista de Entregas con su ficha y lo que salió. «Otro» y «Retira el cliente» no son expresos: se dejan afuera. */
export function armarExpresos(expresos = [], fichas = new Map(), despachos = new Map()) {
  return (expresos || [])
    .filter((e) => e?.id && !NO_ES_EXPRESO.has(plain(e.nombre).trim()))
    .map((e) => {
      const ficha = fichas.get(e.id) || null;
      const d = despachos.get(e.id) || { ultimos30: 0, ultimo: '' };
      return { ...e, ficha, zonas: zonasDeFicha(ficha), ultimos30: d.ultimos30, ultimo: d.ultimo, conDatos: tieneDatos(ficha) };
    });
}

export function tieneDatos(ficha = null) {
  if (!ficha) return false;
  return Boolean(ficha.telefono || ficha.contacto || ficha.mail || ficha.web || ficha.horario || ficha.notas || (ficha.sucursales || []).length);
}

/** Zonas que aparecen en la lista (para el filtro), en el orden de ZONAS. */
export function zonasDisponibles(lista = []) {
  const set = new Set(lista.flatMap((e) => e.zonas || []));
  return ZONAS.map(([name]) => name).filter((name) => set.has(name));
}

/**
 * Filtra y ordena: texto (nombre, contacto, teléfono, sucursales, notas), zona, solo activos.
 * Orden: activos primero, después los que más salieron en 30 días, después por el orden de Entregas.
 */
export function filtrarExpresos(lista = [], { texto = '', zona = '', soloActivos = true } = {}) {
  const words = plain(texto).split(/\s+/).filter(Boolean);
  return lista
    .filter((e) => !soloActivos || e.activo !== false)
    .filter((e) => !zona || (e.zonas || []).includes(zona))
    .filter((e) => {
      if (!words.length) return true;
      const f = e.ficha || {};
      const hay = plain([e.nombre, f.contacto, f.telefono, f.mail, f.web, f.horario, f.notas, ...(f.sucursales || []).flatMap((s) => [s.nombre, s.direccion, s.horario, s.telefono]), ...(e.zonas || [])].join(' '));
      return words.every((w) => hay.includes(w));
    })
    .sort((a, b) => (a.activo === false) - (b.activo === false) || b.ultimos30 - a.ultimos30 || (a.orden ?? 0) - (b.orden ?? 0) || String(a.nombre).localeCompare(String(b.nombre)));
}

/** ¿Puede editar la ficha? La base deja escribir a la oficina (todo el equipo menos expedicion@). */
export function puedeEditarExpresos({ role = '', email = '' } = {}) {
  if (String(email || '').trim().toLowerCase().startsWith('expedicion@')) return false;
  return role !== 'expedicion';
}
