// Reporte de saldos de Contabilium (04/12, Felipe: «tiene que coincidir TODO»; «proveedores en pesos → pasarlos a USD»).
// Lógica pura: leer el Excel «Saldos_Clientes_<n>_<AAAAMMDD>» / «Saldos_Proveedores_<n>_<AAAAMMDD>» que baja Contabilium,
// compararlo con la cuenta de la app (src/client-balances.mjs) y explicar cada diferencia.
//
// Qué se midió el 04/12 con los reportes de POLIPLAST y FOAMFACTORY (en dólares):
// - La app NO ignora los pesos: los comprobantes en pesos se pasan a dólares con el dólar de CADA comprobante, igual que el
//   reporte (15 de 22 clientes solo en pesos coinciden al centavo). Los que no coinciden tienen otra causa.
// - La API de Contabilium no da el saldo por cliente ni los recibos (rutas probadas el 03/12: la ficha del cliente no trae
//   saldo; cuenta corriente, recibos y reportes dan 404; cobranzas no contestó en 8 s). El saldo de cada comprobante ya se
//   relee todos los días (lib/contabilium-saldos.mjs) y no cambia: un cobro a cuenta que no se imputó a la factura en
//   Contabilium no baja el saldo de la factura, solo el del cliente. Por eso la única fuente del saldo real es este reporte.
// - Causas: comprobantes del mismo día del reporte; el corte al 01/01/2026; notas de crédito de «ajuste» con un dólar
//   viejo (Gaglio, Rizzo, Bircher) que Contabilium da por aplicadas; cobros a cuenta o parciales sin imputar.
import { clientBalances, toUsd } from './client-balances.mjs';
import { currencyOf, kindOf } from './billing-view.mjs';
import { nameKey, parseArNumber } from './customer-base.mjs';
import { SALDOS_DESDE } from './saldos-corte.mjs';

/** Número de empresa de Contabilium (en el nombre del archivo) → empresa de la app. */
export const REPORT_COMPANIES = { 13619: 'POLIPLAST', 15080: 'FOAMFACTORY', 86486: 'COMARG', 57900: 'POLIOCHO' };
export const TOLERANCIA_USD = 1;
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const digits = (value) => String(value ?? '').replace(/\D/g, '');
const fold = (text) => String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** «_tmp_Saldos_Clientes_13619_20261204.xlsx» → { tipo: 'clientes', company: 'POLIPLAST', fecha: '2026-12-04' } (campos vacíos si no se reconoce). */
export function reportMeta(fileName = '') {
  const match = String(fileName).match(/saldos?[_\s-]*(clientes|proveedores)[_\s-]*(\d+)[_\s-]*(\d{8})?/i);
  if (!match) return { tipo: '', company: '', fecha: '' };
  const fecha = match[3] ? `${match[3].slice(0, 4)}-${match[3].slice(4, 6)}-${match[3].slice(6, 8)}` : '';
  return { tipo: match[1].toLowerCase(), company: REPORT_COMPANIES[Number(match[2])] || '', fecha };
}

const HEADERS = { razonSocial: ['razon social'], tags: ['tags'], tipoDoc: ['tipo documento', 'tipo doc'], nroDoc: ['nro documento', 'numero documento', 'nro doc', 'cuit'], condIva: ['condicion iva', 'condicion'], saldo: ['saldo'], moneda: ['moneda'] };

/** Filas de una hoja (lista de listas, como las da Excel o un CSV) → [{ razonSocial, tags, tipoDoc, nroDoc, condIva, saldo, moneda }]. */
export function parseReportRows(table = []) {
  const rows = Array.isArray(table) ? table : [];
  const headerAt = rows.findIndex((row) => Array.isArray(row) && row.some((cell) => fold(cell) === 'razon social') && row.some((cell) => fold(cell) === 'saldo'));
  if (headerAt < 0) return { rows: [], error: 'No encontré las columnas «Razón Social» y «Saldo». ¿Es el reporte de saldos de Contabilium?' };
  const header = rows[headerAt].map(fold);
  const column = Object.fromEntries(Object.entries(HEADERS).map(([key, names]) => [key, header.findIndex((cell) => names.includes(cell))]));
  const out = [];
  for (const row of rows.slice(headerAt + 1)) {
    if (!Array.isArray(row)) continue;
    const cell = (key) => (column[key] >= 0 ? row[column[key]] : '');
    const razonSocial = String(cell('razonSocial') ?? '').replace(/\s+/g, ' ').trim();
    const saldo = parseArNumber(cell('saldo'));
    if (!razonSocial || saldo === null) continue;
    out.push({
      razonSocial,
      tags: String(cell('tags') ?? '').trim(),
      tipoDoc: String(cell('tipoDoc') ?? '').trim(),
      nroDoc: digits(cell('nroDoc')),
      condIva: String(cell('condIva') ?? '').trim(),
      saldo: round2(saldo),
      moneda: /u\$?s|usd|dol/i.test(String(cell('moneda') ?? '')) ? 'USD' : (String(cell('moneda') ?? '').trim() ? 'ARS' : 'USD'),
    });
  }
  return { rows: out, error: out.length ? '' : 'El archivo no tiene filas con saldo.' };
}

/** CSV de Contabilium (coma, punto y coma o tabulador) → lista de listas para parseReportRows. */
export function csvTable(text = '') {
  const lines = String(text).replace(/^﻿/, '').split(/\r?\n/).filter((line) => line.trim());
  const sep = [';', '\t', ','].map((s) => [s, (lines[0] || '').split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  return lines.map((line) => {
    const cells = []; let cur = ''; let quoted = false;
    for (const ch of line) {
      if (ch === '"') quoted = !quoted;
      else if (ch === sep && !quoted) { cells.push(cur); cur = ''; }
      else cur += ch;
    }
    cells.push(cur);
    return cells.map((cell) => cell.trim());
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Proveedores: el reporte dice «U$S» en todas las filas, pero muchas son pesos (bancos con 440.000, Mercado Libre…).
const PESOS_CONOCIDOS = /mercado\s*libre|mercadolibre|meli\s*log|\bbanco\b|\bbco\b|mas\s*-?\s*tin|\bmastin\b/i;
export const LIMITE_PESOS_USD = 50000;
const CUIT_LOCAL = /^(20|23|24|27|30|33|34)\d{9}$/;

/** ¿Este saldo «en dólares» de un proveedor parece estar en pesos? Devuelve el motivo o ''. */
export function pareceEnPesos(row = {}) {
  if (row.moneda === 'ARS') return '';
  if (PESOS_CONOCIDOS.test(row.razonSocial || '')) return 'proveedor que cobra en pesos (banco, Mercado Libre o MAS TIN)';
  const local = CUIT_LOCAL.test(digits(row.nroDoc)) || /cuit/i.test(row.tipoDoc || '');
  if (local && Math.abs(Number(row.saldo) || 0) > LIMITE_PESOS_USD) return `proveedor local con más de USD ${LIMITE_PESOS_USD.toLocaleString('es-AR')}`;
  return '';
}

/**
 * Proveedores en dólares. Lo que parece pesos se pasa a dólares con el dólar BNA del día del reporte (ESTIMADO): el
 * reporte no trae la fecha de cada comprobante, así que no se puede usar el dólar del día del gasto.
 */
export function proveedoresView(rows = [], { dolar = 0 } = {}) {
  const list = rows.map((row) => {
    const motivo = row.moneda === 'ARS' ? 'el reporte lo da en pesos' : pareceEnPesos(row);
    const enPesos = Boolean(motivo);
    const usd = enPesos ? (dolar > 1 ? round2(row.saldo / dolar) : null) : row.saldo;
    return { ...row, enPesos, motivo, usd, estimado: enPesos };
  }).sort((a, b) => Math.abs(b.usd ?? b.saldo / 1500) - Math.abs(a.usd ?? a.saldo / 1500));
  const sum = (filter) => round2(list.filter(filter).reduce((acc, row) => acc + (row.usd || 0), 0));
  return {
    list,
    totals: {
      proveedores: list.length,
      debemos: sum((row) => (row.usd || 0) > 0),
      aFavor: sum((row) => (row.usd || 0) < 0),
      neto: sum(() => true),
      estimados: list.filter((row) => row.estimado).length,
      sinDolar: list.filter((row) => row.usd === null).length,
      comoDiceElReporte: round2(list.reduce((acc, row) => acc + row.saldo, 0)),
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Clientes: Contabilium vs app.
/** Notas de crédito de «ajuste de cuenta corriente»: en pesos, del 2025 en adelante y con un dólar viejo (menos de 500). */
export function esNotaDeAjuste(item = {}) {
  const tc = Number(item.tc);
  return item.kind === 'creditos' && item.currency === 'ARS' && tc > 1 && tc < 500 && String(item.fecha || '') >= '2025-01-01';
}

export const CAUSAS = {
  coincide: { label: 'Coincide', tone: 'ok', texto: 'Mismo saldo en la app y en Contabilium.' },
  'del-dia': { label: 'Comprobantes del día', tone: 'info', texto: 'La app ya tiene comprobantes del día del reporte (o posteriores) que el reporte no traía.' },
  corte: { label: 'Corte al 01/01/2026', tone: 'info', texto: 'Contabilium todavía muestra saldo de comprobantes de antes del 01/01/2026, que la app da por compensados.' },
  'nota-ajuste': { label: 'Nota de crédito de ajuste', tone: 'warn', texto: 'Una nota de crédito de «ajuste de cuenta corriente» (en pesos, con un dólar viejo) figura sin aplicar, pero Contabilium la da por aplicada.' },
  'a-cuenta': { label: 'Cobro a cuenta sin imputar', tone: 'warn', texto: 'Contabilium tiene menos deuda: hay un cobro parcial o a cuenta que no se imputó a la factura (la factura sigue con todo su saldo).' },
  'a-favor': { label: 'Saldo a favor en Contabilium', tone: 'warn', texto: 'Contabilium le da saldo a favor (anticipo o recibo sin imputar) y la app no lo ve: los recibos no vienen por la API.' },
  'falta-app': { label: 'Contabilium debe más', tone: 'bad', texto: 'Contabilium tiene más deuda que la app: un comprobante que la app no copió o que se leyó antes de cambiar.' },
};

/**
 * Compara el reporte de clientes de UNA empresa con la cuenta de la app.
 * report = filas de parseReportRows (en dólares); appRows = comprobantes con saldo (todas las empresas sirven: se filtra);
 * cuits = Map «EMPRESA|clienteId» → CUIT; fecha = día del reporte (lo de ese día en adelante el reporte no lo trae).
 */
export function compareClientes({ report = [], appRows = [], company = '', fecha = '', cuits = new Map(), today = '' } = {}) {
  const rows = appRows.filter((row) => !company || row.company === company);
  const con = clientBalances(rows, { today });
  const sin = clientBalances(rows, { today, corte: false });
  const groups = new Map();
  const keyOf = (clienteId, nombre) => {
    const cuit = digits(cuits.get?.(`${company}|${clienteId}`));
    return cuit.length === 11 ? `C${cuit}` : `N${nameKey(nombre)}`;
  };
  const group = (key) => {
    if (!groups.has(key)) groups.set(key, { key, nombre: '', nombres: new Set(), clienteIds: new Set(), cuit: key.startsWith('C') ? key.slice(1) : '', app: 0, sinCorte: 0, delDia: 0, ajuste: 0, ajustes: [], xl: 0, enReporte: false, items: [] });
    return groups.get(key);
  };
  for (const client of con.clients) {
    const g = group(keyOf(client.clienteId, client.cliente));
    g.nombres.add(client.cliente); g.clienteIds.add(client.clienteId);
    g.app += client.usdEq;
    for (const item of client.items) {
      if (!(item.pendiente > 0)) continue;
      const usd = toUsd(item.pendiente, item.currency, item.tc) ?? 0;
      const signedUsd = item.sign * usd;
      g.items.push({ tipo: item.tipo, numero: item.numero, fecha: item.fecha, moneda: item.currency, pendiente: item.pendiente, usd: round2(signedUsd) });
      if (fecha && item.fecha >= fecha) g.delDia += signedUsd;
      if (item.credit && esNotaDeAjuste(item)) { g.ajuste += signedUsd; g.ajustes.push(`${item.tipo} ${item.numero}`); }
    }
  }
  for (const client of sin.clients) {
    const g = group(keyOf(client.clienteId, client.cliente));
    g.nombres.add(client.cliente); g.clienteIds.add(client.clienteId);
    g.sinCorte += client.usdEq;
  }
  const byName = new Map();
  for (const g of groups.values()) for (const nombre of g.nombres) byName.set(`N${nameKey(nombre)}`, g);
  for (const row of report) {
    const usd = row.moneda === 'USD' ? row.saldo : null;
    if (usd === null) continue;
    const doc = digits(row.nroDoc);
    const g = (doc.length === 11 && groups.get(`C${doc}`)) || byName.get(`N${nameKey(row.razonSocial)}`) || group(doc.length === 11 ? `C${doc}` : `N${nameKey(row.razonSocial)}`);
    g.xl += usd; g.enReporte = true; g.nombre = row.razonSocial; if (doc.length === 11) g.cuit = doc;
  }
  const near = (a, b) => Math.abs(a - b) <= TOLERANCIA_USD;
  const list = [...groups.values()].map((g) => {
    const app = round2(g.app); const xl = round2(g.xl); const sinCorte = round2(g.sinCorte);
    const delDia = round2(g.delDia); const ajuste = round2(g.ajuste);
    const causas = [];
    let base = app;
    if (near(app, xl)) causas.push('coincide');
    else {
      if (delDia && !near(delDia, 0)) { causas.push('del-dia'); base = round2(app - delDia); }
      if (!near(base, xl)) {
        if (ajuste && near(base - ajuste, xl)) { causas.push('nota-ajuste'); base = round2(base - ajuste); }
        else if (near(round2(sinCorte - delDia), xl)) { causas.push('corte'); base = xl; }
        else if (ajuste && !near(ajuste, 0)) { causas.push('nota-ajuste'); base = round2(base - ajuste); }
      }
      if (!near(base, xl)) causas.push(xl < base ? (base > TOLERANCIA_USD ? 'a-cuenta' : 'a-favor') : 'falta-app');
    }
    const resto = near(base, xl) ? 0 : round2(xl - base);
    return { key: g.key, nombre: g.nombre || [...g.nombres][0] || '', cuit: g.cuit, clienteIds: [...g.clienteIds].filter(Boolean), app, xl, sinCorte, delDia, ajuste, ajustes: g.ajustes, diferencia: round2(app - xl), resto, causas, enReporte: g.enReporte, items: g.items };
  }).filter((row) => row.enReporte || Math.abs(row.app) > TOLERANCIA_USD);
  list.sort((a, b) => Math.abs(b.diferencia) - Math.abs(a.diferencia));
  const count = (causa) => list.filter((row) => row.causas.includes(causa)).length;
  const totals = {
    clientes: list.length,
    coinciden: count('coincide'),
    xl: round2(list.reduce((sum, row) => sum + row.xl, 0)),
    app: round2(list.reduce((sum, row) => sum + row.app, 0)),
    porCausa: Object.fromEntries(Object.keys(CAUSAS).map((causa) => [causa, count(causa)])),
  };
  totals.diferencia = round2(totals.app - totals.xl);
  return { list, totals };
}

// ---------------------------------------------------------------------------------------------------------------
// Para «Preguntas para administración».
/** Antes y después del corte, por empresa: cuántos clientes y cuánto cambia (en dólares, al dólar de cada comprobante). */
export function corteResumen(rows = [], { today = '' } = {}) {
  const companies = [...new Set(rows.map((row) => row.company).filter(Boolean))].sort();
  return companies.map((company) => {
    const own = rows.filter((row) => row.company === company);
    const con = clientBalances(own, { today });
    const sin = clientBalances(own, { today, corte: false });
    const viejos = own.filter((row) => String(row.fecha || '') < SALDOS_DESDE && Math.abs(Number(row.saldo) || 0) > 0.5 && !(kindOf(row.tipo) === 'creditos' && Number(row.saldo) < 0));
    return {
      company,
      clientesAjustados: con.totals.compensados.clientes,
      comprobantes: con.totals.compensados.comprobantes,
      deuda: con.totals.compensados.deuda,
      favor: con.totals.compensados.favor,
      conCorteUsd: con.totals.usdEq,
      sinCorteUsd: sin.totals.usdEq,
      efectoUsd: round2(sin.totals.usdEq - con.totals.usdEq),
      masViejo: viejos.map((row) => String(row.fecha || '')).filter(Boolean).sort()[0] || '',
    };
  });
}

/** Notas de crédito de ajuste sin aplicar (para preguntar si están aplicadas). */
export function notasDeAjuste(rows = []) {
  return rows
    .filter((row) => kindOf(row.tipo) === 'creditos' && Number(row.saldo) > 0.5)
    .map((row) => ({ ...row, kind: 'creditos', currency: currencyOf(row.moneda), fecha: String(row.fecha || '').slice(0, 10) }))
    .filter(esNotaDeAjuste)
    .map((row) => ({ company: row.company, cliente: row.cliente, tipo: row.tipo, numero: row.numero, fecha: row.fecha, pesos: round2(Number(row.saldo)), tc: Number(row.tc), usd: round2(Number(row.saldo) / Number(row.tc)), antesDelCorte: row.fecha < SALDOS_DESDE }))
    .filter((row) => row.usd >= 1)
    .sort((a, b) => b.usd - a.usd);
}

// ---------------------------------------------------------------------------------------------------------------
// Lector mínimo de .xlsx (el Excel de Contabilium usa etiquetas con prefijo «x:» que ExcelJS no abre).
const unxml = (text = '') => String(text).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&amp;/g, '&');
const columnIndex = (ref = '') => { const letters = String(ref).match(/^[A-Z]+/i)?.[0]?.toUpperCase() || 'A'; let n = 0; for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };
const textsIn = (xml = '') => [...String(xml).matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map((m) => unxml(m[1])).join('');

/** sheetXml = xl/worksheets/sheetN.xml; sharedXml = xl/sharedStrings.xml → lista de listas (números como número). */
export function xlsxTable(sheetXml = '', sharedXml = '') {
  const shared = [...String(sharedXml).matchAll(/<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>/g)].map((m) => textsIn(m[1]));
  const table = [];
  for (const rowMatch of String(sheetXml).matchAll(/<(?:\w+:)?row\b[^>]*>([\s\S]*?)<\/(?:\w+:)?row>/g)) {
    const row = [];
    for (const cell of rowMatch[1].matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const attrs = cell[1] || ''; const body = cell[2] || '';
      const ref = attrs.match(/\br="([^"]+)"/)?.[1] || '';
      const type = attrs.match(/\bt="([^"]+)"/)?.[1] || '';
      const raw = body.match(/<(?:\w+:)?v>([\s\S]*?)<\/(?:\w+:)?v>/)?.[1];
      let value = '';
      if (type === 's') value = shared[Number(raw)] ?? '';
      else if (type === 'inlineStr') value = textsIn(body);
      else if (type === 'str' || type === 'b') value = unxml(raw ?? '');
      else if (raw !== undefined && raw !== '') value = Number.isFinite(Number(raw)) ? Number(raw) : unxml(raw);
      row[ref ? columnIndex(ref) : row.length] = value;
    }
    table.push(Array.from(row, (value) => value ?? ''));
  }
  return table;
}
