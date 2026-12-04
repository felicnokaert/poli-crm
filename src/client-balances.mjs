// Saldos por cliente (02/12, Felipe: «los saldos están mal»; MAS TIN figuraba con USD 311.879,92 y en Contabilium debe
// U$S 156.219,10). Una sola cuenta para Facturación → Saldos y Gerencia → Saldos. Lógica pura.
//
// Cómo viene el dato (medido en la copia, 02/12):
// - Cada comprobante trae `saldo` = lo que le falta cancelar. En las NOTAS DE CRÉDITO (NC*, NCT) el saldo viene en
//   POSITIVO aunque el total sea negativo: es crédito SIN aplicar, RESTA de lo que el cliente debe.
// - Las notas de crédito viejas (hasta nov-2024) quedaron con saldo NEGATIVO igual a su total y su factura asociada en 0
//   (127 de 127): ya están aplicadas, no cuentan.
// - `asociado` (raw.IdComprobanteAsociado) dice qué factura anula la nota de crédito: esa factura deja de contarse.
// - Factura, débito o COT con saldo negativo = el cliente pagó de más (a favor).
// - Pesos y dólares no se suman en una misma columna; lo que sobra de un crédito en una moneda compensa deudas de la otra
//   al dólar de cada comprobante (03/12). El «equivalente en dólares» pasa cada comprobante en pesos al dólar de ESE comprobante
//   (TipoDeCambio), que es como arma Contabilium su cuenta corriente en U$S.
// - El saldo de un comprobante se lee cuando se copia: `synced_at` dice de cuándo es. Si es viejo puede estar ya cobrado.
import { isDraftComprobante } from './contabilium-draft.mjs';
import { currencyOf, kindOf } from './billing-view.mjs';
import { ajusteNota, antesDelCorte } from './saldos-corte.mjs';

const MIN = 0.5;
// 03/12 (Saldos por comercial): cada comprobante guarda su vendedor (IDVendedor de Contabilium) y si vino de Mercado Libre,
// para que Ventas → Deudores reparta lo pendiente sin otra cuenta (src/seller-balances.mjs).
const ML_ORIGIN = /mercado\s*(libre|pago)/i;
/** Número de vendedor de Contabilium de un comprobante ('' si no tiene). */
export const sellerIdOf = (row = {}) => { const id = String(row.vendedor ?? '').trim(); return id && id !== '0' ? id : ''; };
/** Días que un saldo puede pasar sin volver a leerse antes de avisar «puede estar cobrado». */
export const STALE_DAYS = 3;
const dayOf = (iso) => String(iso || '').slice(0, 10);
const daysBetween = (iso, today) => (iso && today ? Math.max(0, Math.round((Date.parse(`${dayOf(today)}T12:00:00Z`) - Date.parse(`${dayOf(iso)}T12:00:00Z`)) / 86400000)) : 0);
const round2 = (n) => Math.round(n * 100) / 100;
const zero = () => ({ ARS: 0, USD: 0 });
export const BALANCE_BUCKETS = [['b30', '0 a 30 días'], ['b60', '31 a 60 días'], ['mas', 'Más de 60 días']];
const bucketOf = (days) => (days <= 30 ? 'b30' : days <= 60 ? 'b60' : 'mas');
const label = (item) => `${item.tipo} ${item.numero}`.trim();
const assocId = (value) => { const id = String(value ?? '').trim(); return id && id !== '0' ? id : ''; };
/** Importe llevado a dólares con el dólar del propio comprobante (null si está en pesos y no trae tipo de cambio). */
export function toUsd(amount, currency, tc) {
  if (currency === 'USD') return amount;
  const rate = Number(tc);
  return rate > 1 ? amount / rate : null;
}

/**
 * rows: contabilium_comprobantes con saldo distinto de 0 (company, id, numero, cliente_id, cliente, tipo, fecha, total,
 * saldo, moneda, tc, asociado, synced_at; opcionales vendedor y origen). today = 'AAAA-MM-DD'. corte = aplicar el corte
 * de saldos al 01/01/2026 (por defecto sí; false solo para comparar).
 * Devuelve { clients, totals }: un cliente por empresa, con lo que debe y lo que tiene a favor por moneda y el desglose.
 */
export function clientBalances(rows = [], { today = '', corte = true } = {}) {
  const clients = new Map();
  let legacy = 0;
  for (const row of rows) {
    if (isDraftComprobante(row)) continue;
    const saldo = Number(row.saldo) || 0;
    if (Math.abs(saldo) <= MIN) continue;
    const kind = kindOf(row.tipo);
    if (kind === 'otros') continue;
    if (kind === 'creditos' && saldo < 0) { legacy += 1; continue; } // nota de crédito vieja, ya aplicada
    const key = `${row.company}|${row.cliente_id || row.cliente || ''}`;
    let client = clients.get(key);
    if (!client) { client = { key, company: row.company, clienteId: String(row.cliente_id || ''), cliente: row.cliente || 'Sin nombre', debts: [], credits: [] }; clients.set(key, client); }
    const currency = currencyOf(row.moneda);
    const base = { id: String(row.id ?? ''), tipo: row.tipo || '', numero: row.numero || '', fecha: dayOf(row.fecha), kind, currency, tc: row.tc ?? null, total: Number(row.total) || 0, saldo: Math.abs(saldo), syncedAt: dayOf(row.synced_at), vendedor: sellerIdOf(row), ml: ML_ORIGIN.test(String(row.origen || '')), notes: [] };
    base.days = daysBetween(base.fecha, today);
    // 04/12: corte:false = la cuenta SIN el corte (para comparar con el reporte de Contabilium y explicar diferencias).
    base.old = corte && antesDelCorte(base.fecha); // anterior al 01/01/2026: se da por compensado (src/saldos-corte.mjs)
    base.stale = Boolean(today && base.syncedAt && daysBetween(base.syncedAt, today) > STALE_DAYS);
    if (kind === 'creditos' || saldo < 0) client.credits.push({ ...base, credit: true, why: kind === 'creditos' ? 'nc' : 'pago', asociado: assocId(row.asociado), left: Math.abs(saldo) });
    else client.debts.push({ ...base, credit: false, left: saldo });
  }

  const empty = () => ({ total: 0, b30: 0, b60: 0, mas: 0, clientes: 0, comprobantes: 0 });
  const totals = { deben: { ARS: empty(), USD: empty() }, favor: { ARS: { total: 0, clientes: 0 }, USD: { total: 0, clientes: 0 } }, usdEq: 0, usdEqPartial: false, empresas: new Map(), stale: 0, legacy,
    // 04/12 (Gerencia en dólares): lo que nos deben, al dólar de cada comprobante, sin descontar saldos a favor sueltos.
    debenUsd: { total: 0, b30: 0, b60: 0, mas: 0, partial: false }, compensados: { comprobantes: 0, clientes: 0, deuda: zero(), favor: zero() } };
  const out = [];
  for (const client of clients.values()) {
    const byDate = (a, b) => a.fecha.localeCompare(b.fecha) || a.numero.localeCompare(b.numero);
    client.debts.sort(byDate); client.credits.sort(byDate);
    const apply = (credit, debt) => {
      const amount = Math.min(credit.left, debt.left);
      if (amount <= 0) return;
      credit.left = round2(credit.left - amount); debt.left = round2(debt.left - amount);
      const whole = debt.left <= MIN;
      debt.notes.push(`${whole ? (amount >= debt.saldo - MIN ? 'Anulada' : 'Cancelada') : 'Descontado'} por ${label(credit)}`);
      credit.notes.push(`Aplicada a ${label(debt)}`);
    };
    const backTo = (usd, item) => (item.currency === 'USD' ? usd : usd * Number(item.tc));
    const applyCross = (credit, debt) => {
      const creditUsd = toUsd(credit.left, credit.currency, credit.tc);
      const debtUsd = toUsd(debt.left, debt.currency, debt.tc);
      if (creditUsd === null || debtUsd === null) return; // sin dólar del comprobante no se puede convertir
      const usd = Math.min(creditUsd, debtUsd);
      if (usd <= 0) return;
      // Tolerancia de medio dólar: al convertir con dos tipos de cambio quedan centavos sueltos.
      debt.left = debtUsd - usd <= MIN ? 0 : round2(debt.left - backTo(usd, debt));
      credit.left = creditUsd - usd <= MIN ? 0 : round2(credit.left - backTo(usd, credit));
      debt.notes.push(`${debt.left <= MIN ? 'Compensada' : 'Descontado'} con ${label(credit)} (otra moneda, al dólar de cada comprobante)`);
      credit.notes.push(`Aplicada a ${label(debt)} (otra moneda)`);
    };
    // 1) la nota de crédito anula SU factura; 2) lo que sobra (y los pagos de más) descuenta de lo más viejo, misma moneda.
    for (const credit of client.credits) {
      if (!credit.asociado) continue;
      const debt = client.debts.find((item) => item.id === credit.asociado && item.currency === credit.currency);
      if (debt) apply(credit, debt);
    }
    // (03/12) Corte: lo anterior al 01/01/2026 que sigue con saldo después de su nota de crédito se da por compensado.
    //    Se ve como un AJUSTE DE CUENTA por el importe que le quedaba (− baja una deuda, + baja un saldo a favor).
    let compensated = 0;
    const ajuste = zero();
    for (const item of [...client.debts, ...client.credits]) {
      if (!item.old || item.left <= MIN) continue;
      const bucket = item.credit ? totals.compensados.favor : totals.compensados.deuda;
      bucket[item.currency] += item.left;
      item.ajuste = round2(item.credit ? item.left : -item.left);
      ajuste[item.currency] += item.ajuste;
      item.notes.push(ajusteNota(item.left, item.currency, item.credit));
      item.left = 0; item.compensado = true;
      compensated += 1;
    }
    if (compensated) { totals.compensados.comprobantes += compensated; totals.compensados.clientes += 1; }
    for (const credit of client.credits) {
      for (const debt of client.debts) {
        if (credit.left <= MIN) break;
        if (debt.currency === credit.currency && debt.left > MIN) apply(credit, debt);
      }
    }
    // 3) (03/12) Lo que sigue sobrando compensa deudas de la OTRA moneda, al dólar de cada comprobante (como arma
    //    Contabilium la cuenta corriente en U$S). Ej.: una NCT en dólares que anuló una factura vieja en pesos, o una NCT
    //    en pesos contra facturas en dólares: antes quedaban «debe $X» y «a favor U$S X» a la vez, sin compensar.
    for (const credit of client.credits) {
      for (const debt of client.debts) {
        if (credit.left <= MIN) break;
        if (debt.currency !== credit.currency && debt.left > MIN) applyCross(credit, debt);
      }
    }
    const debe = zero(); const favor = zero(); const cot = zero();
    let usdEq = 0; let debeUsd = 0; let partial = false; let days = 0; let count = 0; let stale = 0; let oldest = '';
    const items = [];
    for (const debt of client.debts) {
      const pending = debt.left > MIN ? debt.left : 0;
      if (pending) {
        debe[debt.currency] += pending; count += 1;
        if (debt.kind === 'cotizaciones') cot[debt.currency] += pending;
        if (debt.days >= days) { days = debt.days; oldest = debt.fecha; }
        if (debt.stale) stale += 1;
        const usd = toUsd(pending, debt.currency, debt.tc);
        if (usd === null) { partial = true; totals.debenUsd.partial = true; } else { usdEq += usd; debeUsd += usd; totals.debenUsd.total += usd; totals.debenUsd[bucketOf(debt.days)] += usd; }
        const bucket = totals.deben[debt.currency];
        bucket.total += pending; bucket[bucketOf(debt.days)] += pending; bucket.comprobantes += 1;
      }
      items.push({ ...debt, pendiente: round2(pending), sign: 1 });
    }
    for (const credit of client.credits) {
      const pending = credit.left > MIN ? credit.left : 0;
      if (pending) {
        favor[credit.currency] += pending;
        if (credit.stale) stale += 1;
        const usd = toUsd(pending, credit.currency, credit.tc);
        if (usd === null) partial = true; else usdEq -= usd;
      }
      items.push({ ...credit, pendiente: round2(pending), sign: -1 });
    }
    for (const cur of ['ARS', 'USD']) { debe[cur] = round2(debe[cur]); favor[cur] = round2(favor[cur]); cot[cur] = round2(cot[cur]); }
    if (!(debe.ARS || debe.USD || favor.ARS || favor.USD)) continue; // todo se compensó: no debe ni tiene a favor
    for (const cur of ['ARS', 'USD']) {
      if (debe[cur]) totals.deben[cur].clientes += 1;
      if (favor[cur]) { totals.favor[cur].clientes += 1; totals.favor[cur].total += favor[cur]; }
    }
    totals.usdEq += usdEq; totals.usdEqPartial = totals.usdEqPartial || partial; totals.stale += stale;
    const emp = totals.empresas.get(client.company) || { company: client.company, ARS: 0, USD: 0, cotARS: 0, cotUSD: 0, clientes: 0, usd: 0 };
    emp.usd += debeUsd;
    emp.ARS += debe.ARS; emp.USD += debe.USD; emp.cotARS += cot.ARS; emp.cotUSD += cot.USD; if (debe.ARS || debe.USD) emp.clientes += 1;
    totals.empresas.set(client.company, emp);
    items.sort((a, b) => (b.pendiente > 0) - (a.pendiente > 0) || a.fecha.localeCompare(b.fecha));
    out.push({ ajuste: { ARS: round2(ajuste.ARS), USD: round2(ajuste.USD) }, key: client.key, company: client.company, clienteId: client.clienteId, cliente: client.cliente, debe, favor, cot, usdEq: round2(usdEq), debeUsd: round2(debeUsd), usdEqPartial: partial, days, oldest, count, stale, owes: Boolean(debe.ARS || debe.USD), hasFavor: Boolean(favor.ARS || favor.USD), items });
  }
  for (const cur of ['ARS', 'USD']) {
    for (const field of ['total', 'b30', 'b60', 'mas']) totals.deben[cur][field] = round2(totals.deben[cur][field]);
    totals.favor[cur].total = round2(totals.favor[cur].total);
  }
  totals.usdEq = round2(totals.usdEq);
  for (const field of ['total', 'b30', 'b60', 'mas']) totals.debenUsd[field] = round2(totals.debenUsd[field]);
  for (const side of ['deuda', 'favor']) for (const cur of ['ARS', 'USD']) totals.compensados[side][cur] = round2(totals.compensados[side][cur]);
  totals.empresas = [...totals.empresas.values()].map((emp) => ({ ...emp, usd: round2(emp.usd) })).sort((a, b) => (b.USD + b.ARS / 1500) - (a.USD + a.ARS / 1500));
  totals.clientesDeben = out.filter((client) => client.owes).length;
  totals.clientesFavor = out.filter((client) => client.hasFavor).length;
  return { clients: out.sort((a, b) => balanceWeight(b) - balanceWeight(a)), totals };
}

/** Peso para ordenar «mayor saldo primero» sin mezclar monedas a ojo: el equivalente en dólares. */
export function balanceWeight(client) { return Number(client?.usdEq) || 0; }

/** Suma lo que se ve en pantalla (después de filtrar): totales por moneda y cantidad de clientes DISTINTOS. */
export function sumBalances(list = []) {
  const sum = { debe: zero(), favor: zero(), usdEq: 0, usdEqPartial: false, deben: 0, conFavor: 0, enPesos: 0, enDolares: 0, stale: 0 };
  for (const client of list) {
    for (const cur of ['ARS', 'USD']) { sum.debe[cur] += client.debe[cur]; sum.favor[cur] += client.favor[cur]; }
    sum.usdEq += client.usdEq; sum.usdEqPartial = sum.usdEqPartial || client.usdEqPartial; sum.stale += client.stale;
    if (client.owes) sum.deben += 1;
    if (client.hasFavor) sum.conFavor += 1;
    if (client.debe.ARS) sum.enPesos += 1;
    if (client.debe.USD) sum.enDolares += 1;
  }
  return sum;
}

export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
/** CUIT con guiones (30-71576484-5); lo que no tiene 11 números queda como vino. */
export function formatCuit(cuit = '') {
  const digits = String(cuit || '').replace(/\D/g, '');
  return digits.length === 11 ? `${digits.slice(0, 2)}-${digits.slice(2, 10)}-${digits.slice(10)}` : String(cuit || '').trim();
}
/** Busca por nombre o por CUIT (con o sin guiones). */
export function balanceMatches(client, text = '', cuit = '') {
  const words = String(text).trim().toLowerCase();
  if (!words) return true;
  if (String(client.cliente || '').toLowerCase().includes(words)) return true;
  const digits = words.replace(/\D/g, '');
  return digits.length >= 4 && String(cuit || '').replace(/\D/g, '').includes(digits);
}
