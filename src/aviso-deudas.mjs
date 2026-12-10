// Aviso quincenal a comerciales (04/12, Felipe: «cada 15 días cada comercial recibe UN mail con TODOS sus clientes con
// saldo pendiente, sin monto mínimo, por razón social y comprobante; elige por qué no pagó y administración lo ve»).
// Lógica pura: a quién le toca cada deuda, el mail (HTML) y las respuestas. Nunca se manda a clientes, nunca lleva
// productos y nunca escribe en Contabilium. El servidor está en lib/aviso-deudas.mjs.
//
// De quién es cada deuda (misma regla que Gerencia → Ventas → Por vendedor):
//  1) el vendedor del comprobante (IDVendedor de Contabilium), si es vendedor y tiene mail;
//  2) si lo facturó alguien que no es vendedor (Nicolás/Francisco 18003 en POLIOCHO 0003, Nahuel) o salió sin vendedor,
//     el/los vendedor/es del cliente cargados en su ficha (tabla cliente_vendedores, clave 'cuit:<11>' o 'ficha:EMP:id');
//  3) si nada de eso da un comercial, queda «sin comercial» (lo ve administración en la vista previa; no se manda).
// Lo de Mercado Libre no cuenta (lo cobra Mercado Libre) y los saldos a favor no se listan.
import { companyLabel, money } from './billing-view.mjs';
import { toUsd } from './client-balances.mjs';
import { NO_COMERCIALES } from './commissions.mjs';
import { PLAZO_DIAS } from './cobranza-reclamos.mjs';
import { SALDOS_DESDE_TEXTO } from './saldos-corte.mjs';

export const AVISO_KEY = 'aviso-deudas';
export const AVISO_APP_URL = 'https://app.grupopoliplast.com.ar/';
/** Días de los meses en que sale solo (cron «30 12 1,16 * *», 09:30 hora argentina). */
export const AVISO_DIAS = [1, 16];

export const MOTIVOS = [
  ['sin_fondos', 'Sin fondos'],
  ['pago_sin_comprobante', 'Pagó y falta el comprobante'],
  ['espera_nc', 'Espera una nota de crédito'],
  ['disputa', 'Disputa o reclamo'],
  ['promesa', 'Promesa de pago'],
  ['otro', 'Otro'],
];
export const motivoLabel = (id) => MOTIVOS.find(([key]) => key === id)?.[1] || '';

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const digits = (text) => String(text || '').replace(/\D/g, '');
const clip = (text, max) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const fechaCorta = (iso) => (iso ? `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}/${String(iso).slice(0, 4)}` : '');
const firstName = (text) => String(text || '').trim().split(/\s+/)[0] || '';

/** Claves de cliente_vendedores de un cliente de saldos: su CUIT y su ficha de Contabilium. */
export function clientSellerKeys(client = {}, cuit = '') {
  const keys = [];
  const c = digits(cuit);
  if (c.length === 11) keys.push(`cuit:${c}`);
  if (client.company && client.clienteId) keys.push(`ficha:${String(client.company).toUpperCase()}:${client.clienteId}`);
  return keys;
}

/** Mail del comercial de un número de vendedor (solo si cuenta como vendedor). directory = sellerDirectory (gerencia-model).
 *  5/12: exportada para que Ventas → Deudores reparta con la MISMA regla (src/seller-balances.mjs withOwners). */
export function sellerOf(id, directory) {
  if (!id || NO_COMERCIALES.has(String(id))) return null;
  const entry = directory?.get?.(String(id));
  return entry && entry.isSeller !== false && entry.email ? { email: entry.email.toLowerCase(), name: entry.name || entry.email.split('@')[0] } : null;
}

/** Comercial(es) de un comprobante: el suyo o, si no es de un vendedor, los de la ficha del cliente. */
export function itemOwners(item = {}, { directory = new Map(), fichaOwners = [] } = {}) {
  const own = sellerOf(item.vendedor, directory);
  if (own) return [{ ...own, via: 'comprobante' }];
  return fichaOwners.map((owner) => ({ ...owner, via: 'ficha' }));
}

/**
 * Arma un aviso por comercial.
 *  clients: clientBalances(...).clients · directory: sellerDirectory → Map IDVendedor → { email, name, isSeller }
 *  assignments: Map cliente_key → [{ vendedor }] (cliente_vendedores) · cuits: Map «EMPRESA|id» → CUIT
 *  answers: respuestas guardadas { [clientKey]: { reason, date, note, at } } (se muestran en el mail)
 * Devuelve { sellers: [{ email, name, clients, totals }], unassigned: { clients, usd } }.
 */
export function buildAvisos({ clients = [], directory = new Map(), assignments = new Map(), cuits = new Map(), answers = {} } = {}) {
  const bySeller = new Map();
  const unassigned = { clients: [], usd: 0 };
  for (const client of clients) {
    const items = (client.items || []).filter((item) => !item.credit && item.pendiente > 0 && !item.ml);
    if (!items.length) continue;
    const cuit = cuits?.get?.(client.key) || '';
    const fichaOwners = [];
    for (const key of clientSellerKeys(client, cuit)) {
      for (const row of assignments?.get?.(key) || []) {
        const owner = sellerOf(row.vendedor, directory);
        if (owner && !fichaOwners.some((other) => other.email === owner.email)) fichaOwners.push(owner);
      }
    }
    const perOwner = new Map();
    const loose = [];
    for (const item of items) {
      const owners = itemOwners(item, { directory, fichaOwners });
      if (!owners.length) { loose.push(item); continue; }
      for (const owner of owners) {
        const entry = perOwner.get(owner.email) || { owner, items: [], via: new Set() };
        entry.items.push(item); entry.via.add(owner.via);
        perOwner.set(owner.email, entry);
      }
    }
    const shared = perOwner.size > 1;
    for (const { owner, items: own, via } of perOwner.values()) {
      const seller = bySeller.get(owner.email) || { email: owner.email, name: owner.name, clients: [] };
      seller.clients.push(clientRow(client, own, { cuit, answer: answers?.[client.key], shared, viaFicha: via.has('ficha') }));
      bySeller.set(owner.email, seller);
    }
    if (loose.length) {
      const row = clientRow(client, loose, { cuit });
      unassigned.clients.push(row); unassigned.usd = round2(unassigned.usd + row.usd);
    }
  }
  const sellers = [...bySeller.values()].map((seller) => {
    seller.clients.sort((a, b) => a.companyLabel.localeCompare(b.companyLabel, 'es') || b.usd - a.usd);
    const totals = { clients: seller.clients.length, items: 0, usd: 0, partial: false, answered: 0 };
    for (const row of seller.clients) {
      totals.items += row.items.length; totals.usd += row.usd; totals.partial = totals.partial || row.partial;
      if (row.answer) totals.answered += 1;
    }
    totals.usd = round2(totals.usd);
    return { ...seller, totals };
  }).sort((a, b) => b.totals.usd - a.totals.usd);
  unassigned.clients.sort((a, b) => b.usd - a.usd);
  return { sellers, unassigned };
}

function clientRow(client, items, { cuit = '', answer = null, shared = false, viaFicha = false } = {}) {
  const list = [...items].sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)) || String(a.numero).localeCompare(String(b.numero)))
    .map((item) => {
      const usd = toUsd(item.pendiente, item.currency, item.tc);
      return { tipo: item.tipo, numero: item.numero, fecha: item.fecha, currency: item.currency, pendiente: round2(item.pendiente), usd: usd === null ? null : round2(usd), days: Number(item.days) || 0, atraso: Math.max(0, (Number(item.days) || 0) - PLAZO_DIAS) };
    });
  let usd = 0; let partial = false;
  for (const item of list) { if (item.usd === null) partial = true; else usd += item.usd; }
  return {
    key: client.key, company: client.company, companyLabel: companyLabel(client.company), clienteId: client.clienteId, cliente: client.cliente, cuit: digits(cuit),
    usd: round2(usd), partial, days: Math.max(0, ...list.map((item) => item.days)), items: list, shared, viaFicha,
    answer: answer?.reason ? { reason: answer.reason, label: motivoLabel(answer.reason), date: answer.date || '', note: answer.note || '', at: answer.at || '' } : null,
  };
}

/** Clientes agrupados por razón social (empresa), en el orden de la lista. */
export function byCompany(clients = []) {
  const map = new Map();
  for (const row of clients) {
    const entry = map.get(row.company) || { company: row.company, label: row.companyLabel || companyLabel(row.company), clients: [], usd: 0 };
    entry.clients.push(row); entry.usd = round2(entry.usd + row.usd);
    map.set(row.company, entry);
  }
  return [...map.values()];
}

const atrasoTexto = (item) => (item.atraso > 0 ? `${item.days} días · vencida hace ${item.atraso}` : `${item.days} días · en plazo`);

/** El mail de un comercial: { subject, html }. today = 'AAAA-MM-DD'. prueba = va a otra casilla (asunto «[PRUEBA]»). */
export function avisoMail(seller, { today = '', appUrl = AVISO_APP_URL, prueba = false } = {}) {
  const name = firstName(seller.name);
  const t = seller.totals || { clients: 0, usd: 0 };
  const cliente = t.clients === 1 ? 'cliente' : 'clientes';
  const subject = `${prueba ? `[PRUEBA] (para ${seller.name || seller.email}) ` : ''}Tus clientes con saldo pendiente al ${fechaCorta(today)}: ${t.clients} ${cliente}, ${money(t.usd, 'USD')}`;
  const td = 'padding:5px 8px;border-bottom:1px solid #eee;font-size:13px';
  const th = 'padding:5px 8px;text-align:left;font-size:12px;color:#666;border-bottom:1px solid #ddd';
  const sections = byCompany(seller.clients).map((group) => {
    const rows = group.clients.map((row) => {
      const answer = row.answer ? `<div style="font-size:12px;color:#555;margin:2px 0 0">Tu último motivo: <b>${esc(row.answer.label)}</b>${row.answer.date ? ` (${esc(fechaCorta(row.answer.date))})` : ''}${row.answer.note ? ` · ${esc(row.answer.note)}` : ''}</div>` : '';
      const notes = [row.shared ? 'compartido con otro comercial' : '', row.viaFicha ? 'asignado en la ficha del cliente' : ''].filter(Boolean).join(' · ');
      const lines = row.items.map((item) => `<tr><td style="${td}">${esc(item.tipo)} ${esc(item.numero)}</td><td style="${td};white-space:nowrap">${esc(fechaCorta(item.fecha))}</td><td style="${td};text-align:right;white-space:nowrap">${esc(money(item.pendiente, item.currency))}</td><td style="${td};white-space:nowrap;${item.atraso > 0 ? 'color:#b91c1c' : 'color:#555'}">${esc(atrasoTexto(item))}</td></tr>`).join('');
      return `<div style="margin:12px 0 16px">`
        + `<div style="font-size:14px"><b>${esc(row.cliente)}</b> · ${esc(money(row.usd, 'USD'))}${row.partial ? ' + pesos sin dólar' : ''}</div>`
        + (notes ? `<div style="font-size:12px;color:#888">${esc(notes)}</div>` : '')
        + answer
        + `<table style="border-collapse:collapse;width:100%;margin-top:4px"><tr><th style="${th}">Comprobante</th><th style="${th}">Fecha</th><th style="${th};text-align:right">Pendiente</th><th style="${th}">Días</th></tr>${lines}</table>`
        + '</div>';
    }).join('');
    return `<h3 style="margin:20px 0 4px;font-size:15px;border-bottom:2px solid #242424;padding-bottom:3px">${esc(group.label)} · ${group.clients.length} ${group.clients.length === 1 ? 'cliente' : 'clientes'} · ${esc(money(group.usd, 'USD'))}</h3>${rows}`;
  }).join('');
  const motivos = MOTIVOS.map(([, label]) => label.toLowerCase()).join(', ');
  const html = '<div style="font-family:Arial,sans-serif;font-size:14px;color:#242424;max-width:720px">'
    + `<p>Hola${name ? ` ${esc(name)}` : ''}:</p>`
    + `<p>Este es el resumen quincenal de <b>tus clientes con saldo pendiente</b> en Contabilium al ${esc(fechaCorta(today))}: <b>${t.clients} ${cliente}</b> por <b>${esc(money(t.usd, 'USD'))}</b>${t.partial ? ' (más algún importe en pesos sin dólar)' : ''}.</p>`
    + `<p>Te pedimos una sola cosa: <b>para cada cliente, contanos por qué no pagó</b>. Entrá a la app → <b>Ventas → Deudores</b>, tocá el cliente y elegí el motivo (${esc(motivos)}). Administración ve tus respuestas.</p>`
    + `<p style="margin:16px 0"><a href="${esc(appUrl)}" style="background:#ed1c24;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none;font-weight:bold">Responder en la app</a></p>`
    + sections
    + `<p style="font-size:12px;color:#777;margin-top:20px">Cada importe va en la moneda del comprobante; el total de cada cliente, en dólares al dólar de cada comprobante. «Días» = días desde la fecha del comprobante (plazo de pago: ${PLAZO_DIAS} días). Saldos desde el ${esc(SALDOS_DESDE_TEXTO)}. Si algo no coincide, avisale a Administración.</p>`
    + '<p style="font-size:12px;color:#999">Aviso automático de Grupo Poliplast, solo para el comercial: no se manda a clientes.</p></div>';
  return { subject, html };
}

/** Valida una respuesta del comercial. Devuelve { answer } o { error }. */
export function cleanAvisoAnswer(input = {}, caller = {}, now = new Date()) {
  const reason = String(input.reason || '');
  if (!MOTIVOS.some(([id]) => id === reason)) return { error: 'Elegí por qué no pagó.' };
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(input.date || '')) ? String(input.date) : '';
  const note = clip(input.note, 400);
  if (reason === 'promesa' && !date) return { error: 'Poné la fecha en que prometió pagar.' };
  if (reason === 'otro' && note.length < 3) return { error: 'Contá en pocas palabras cuál es el motivo.' };
  const key = clip(input.key, 80);
  if (!/^[A-Z0-9_]+\|.+$/.test(key)) return { error: 'Cliente no válido.' };
  return {
    answer: {
      reason, date: reason === 'promesa' ? date : '', note, cliente: clip(input.cliente, 160), company: clip(input.company, 30),
      by: String(caller.email || '').toLowerCase(), byName: clip(caller.user_metadata?.full_name || caller.name || '', 80), at: now.toISOString(),
    },
  };
}

const MAX_ANSWERS = 3000;
const KEEP_DAYS = 180;
/** Guarda (o reemplaza) la respuesta de un cliente; la anterior queda como `prev`. Poda lo viejo. */
export function withAvisoAnswer(detail = {}, key, answer, now = new Date()) {
  const answers = { ...(detail.answers || {}) };
  const before = answers[key];
  answers[key] = { ...answer, prev: before ? { reason: before.reason, date: before.date, note: before.note, by: before.by, at: before.at } : null };
  const limit = now.getTime() - KEEP_DAYS * 86400000;
  const kept = Object.entries(answers).filter(([, value]) => Date.parse(value?.at || 0) >= limit)
    .sort((a, b) => String(b[1].at).localeCompare(String(a[1].at))).slice(0, MAX_ANSWERS);
  return { ...detail, answers: Object.fromEntries(kept) };
}

/** Respuestas para administración: la más nueva primero, con su etiqueta. */
export function answersList(detail = {}) {
  return Object.entries(detail.answers || {}).map(([key, value]) => ({ key, ...value, label: motivoLabel(value.reason) }))
    .sort((a, b) => String(b.at).localeCompare(String(a.at)));
}

/** ¿Le toca salir solo hoy? enabled = interruptor de administración; una vez por día. */
export function avisoToca(detail = {}, today = '', { periodo = '', diaEnvio = '' } = {}) {
  if (detail.enabled !== true) return { toca: false, motivo: 'El envío automático está apagado.' };
  if (detail.lastAuto?.day === today) return { toca: false, motivo: 'Ya salió hoy.' };
  // 5/12 (Felipe): si el 1 o el 16 cae sábado, domingo o feriado, sale el próximo día hábil (una sola vez por quincena).
  if (periodo) {
    if (detail.lastAuto?.periodo === periodo || (!detail.lastAuto?.periodo && detail.lastAuto?.day && detail.lastAuto.day >= periodo)) return { toca: false, motivo: 'Ya salió en esta quincena.' };
    if (diaEnvio && today !== diaEnvio) return { toca: false, motivo: today < diaEnvio ? `Sale el ${diaEnvio} (próximo día hábil).` : `Le tocaba el ${diaEnvio}; la próxima quincena.` };
  }
  return { toca: true, motivo: '' };
}

/** La quincena de una fecha: el 1 o el 16 del mes (AAAA-MM-01 / AAAA-MM-16). */
export const quincenaDe = (today = '') => `${String(today).slice(0, 8)}${Number(String(today).slice(8, 10)) >= 16 ? '16' : '01'}`;

/** Resumen corto de lo que mandaría (vista previa, sin HTML). */
export function previewSummary({ sellers = [], unassigned = { clients: [], usd: 0 } } = {}) {
  return {
    sellers: sellers.map((seller) => ({ email: seller.email, name: seller.name, ...seller.totals, companies: byCompany(seller.clients).map((group) => ({ company: group.company, label: group.label, clients: group.clients.length, usd: group.usd })) })),
    unassigned: { clients: unassigned.clients.length, usd: unassigned.usd, list: unassigned.clients.slice(0, 300).map((row) => ({ key: row.key, keys: clientSellerKeys({ company: row.company, clienteId: row.clienteId }, row.cuit), cliente: row.cliente, company: row.companyLabel, usd: row.usd, partial: row.partial, days: row.days })) },
  };
}
