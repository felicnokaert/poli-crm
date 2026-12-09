// Histórico MAS TIN (9/12, David y Felipe): cuánto poliuretano a granel de MAS TIN se vendió por año y por mes,
// facturado y por la cuenta promo (COT = venta sin factura). Para la reunión de David con MAS TIN.
// Hasta feb-2024 los tambores se facturaban en POLIPLAST; desde ahí en POLIOCHO: se suman las dos.
// Familias (David: «poliol, isocianato, visco, 770»): por código de Contabilium, revisado con los datos el 9/12.
export const FAMILIES = [
  { id: 'iso', label: 'Isocianato' },
  { id: 'spray', label: 'Poliol spray (618, 619, 660…)' },
  { id: 'visco', label: 'Visco (poliol + iso de molde)' },
  { id: 'rigido', label: '770 y rígidos de inyección' },
];
const VISCO = new Set(['IF-1517', 'NOVA', 'PF-426', '423POLIOL', '423W', '423PR', 'FP420', 'FF420', 'VP420']);
const ISO = new Set(['R3150', '18210T', '00106-ISO-BLOQUE']);
const SPRAY = new Set(['SP-618', 'SP-618-1', '619SP', '660SP', '661MP', '608T', '608L', '610T', '616SPB', '609SPR1', '627SPTAM', 'RS2780', '6222-33', '776SP', '629FF']);
const RIGIDO = new Set(['770IR', '740T', '746T', '748IR', '745IR', '760IR', '773IR', '775IR', '741IR', 'V.O740', 'V.O710', 'PP780']);
// Códigos que hay que pedir a la base (los ISO* van aparte con un «like»).
export const CODES = [...VISCO, ...ISO, ...SPRAY, ...RIGIDO];
export const COMPANIES = ['POLIPLAST', 'POLIOCHO'];

export function familyOf(codigo, nombre = '') {
  const code = String(codigo || '').trim().toUpperCase();
  if (!code) return /^VISCOPLAST/i.test(String(nombre || '').trim()) ? 'visco' : '';
  if (VISCO.has(code)) return 'visco';
  if (code.startsWith('ISO') || ISO.has(code)) return 'iso';
  if (SPRAY.has(code)) return 'spray';
  if (RIGIDO.has(code)) return 'rigido';
  return '';
}

// COT = venta sin factura (cuenta promo); NCT = su nota de crédito.
export const isPromo = (tipo) => ['COT', 'NCT'].includes(String(tipo || '').toUpperCase());
// Bonificado: tambor entregado sin cargo (promo «10 sistemas + 1»): renglón de 200 kg o más con importe 0.
export const isBonus = (row) => Number(row?.cantidad) >= 200 && !Number(row?.neto_usd) && !Number(row?.neto) && Number(row?.signo ?? 1) > 0;

const blank = () => ({ kg: 0, usd: 0, kgFc: 0, kgCot: 0, usdFc: 0, usdCot: 0, bonusKg: 0, bonusIso: 0 });
function add(acc, row, fam) {
  const sign = Number(row.signo ?? 1) || 1;
  const kg = (Number(row.cantidad) || 0) * sign;
  const usd = (Number(row.neto_usd) || 0) * sign;
  const promo = isPromo(row.tipo);
  acc.kg += kg; acc.usd += usd;
  if (promo) { acc.kgCot += kg; acc.usdCot += usd; } else { acc.kgFc += kg; acc.usdFc += usd; }
  if (isBonus(row)) { acc.bonusKg += kg; if (fam === 'iso') acc.bonusIso += 1; }
  return acc;
}

// rows: renglones de contabilium_items (fecha, tipo, signo, codigo, nombre, cantidad, neto, neto_usd).
export function buildHistory(rows = [], { today = '' } = {}) {
  const years = new Map();
  const months = new Map();
  const total = blank();
  for (const row of rows) {
    const fam = familyOf(row.codigo, row.nombre);
    if (!fam || !row.fecha) continue;
    const y = String(row.fecha).slice(0, 4);
    const m = String(row.fecha).slice(0, 7);
    if (!years.has(y)) years.set(y, { year: y, ...blank(), fam: Object.fromEntries(FAMILIES.map((f) => [f.id, blank()])) });
    if (!months.has(m)) months.set(m, { month: m, ...blank() });
    const yr = years.get(y);
    add(yr, row, fam); add(yr.fam[fam], row, fam); add(months.get(m), row, fam); add(total, row, fam);
  }
  const yearList = [...years.values()].sort((a, b) => a.year.localeCompare(b.year)).map((yr) => ({ ...yr, usdKg: yr.kg ? yr.usd / yr.kg : 0, promoShare: yr.kg ? yr.kgCot / yr.kg : 0 }));
  const monthList = fillMonths([...months.values()].sort((a, b) => a.month.localeCompare(b.month)));
  return { years: yearList, months: monthList, total, dips: findDips(monthList, today), promoStop: promoStop(monthList), bonus: bonusSummary(monthList) };
}

function fillMonths(list) {
  if (!list.length) return [];
  const out = [];
  const byMonth = new Map(list.map((row) => [row.month, row]));
  let [y, m] = list[0].month.split('-').map(Number);
  const last = list[list.length - 1].month;
  for (;;) {
    const key = `${y}-${String(m).padStart(2, '0')}`;
    out.push(byMonth.get(key) || { month: key, ...blank() });
    if (key === last) break;
    m += 1; if (m > 12) { m = 1; y += 1; }
  }
  return out.map((row) => ({ ...row, usdKg: row.kg ? row.usd / row.kg : 0 }));
}

// Meses que cayeron fuerte contra el promedio de los 6 anteriores (menos de la mitad): posible falta de mercadería
// (o un mes flojo). Es una pista para confirmar con David, no una certeza. El mes en curso no cuenta.
export function findDips(months = [], today = '') {
  const current = String(today || '').slice(0, 7);
  const out = [];
  months.forEach((row, index) => {
    if (index < 6 || row.month === current) return;
    const prev = months.slice(index - 6, index);
    const avg = prev.reduce((sum, item) => sum + item.kg, 0) / prev.length;
    if (avg > 0 && row.kg < avg * 0.5) out.push({ month: row.month, kg: row.kg, avg, drop: 1 - row.kg / avg });
  });
  return out;
}

// Desde cuándo no hay promo: el último mes con COT de peso (5 t o más) seguido de meses casi sin COT.
export function promoStop(months = []) {
  let lastStrong = -1;
  months.forEach((row, index) => { if (row.kgCot >= 5000) lastStrong = index; });
  if (lastStrong < 0 || lastStrong === months.length - 1) return null;
  const after = months.slice(lastStrong + 1);
  if (!after.every((row) => row.kgCot < 2000)) return null;
  const before = months.slice(Math.max(0, lastStrong - 2), lastStrong + 1);
  const avgBefore = before.reduce((sum, row) => sum + row.kg, 0) / before.length;
  const avgAfter = after.reduce((sum, row) => sum + row.kg, 0) / after.length;
  return { lastMonth: months[lastStrong].month, monthsSince: after.length, avgBefore, avgAfter, avgCotBefore: before.reduce((sum, row) => sum + row.kgCot, 0) / before.length };
}

// Sistemas bonificados (tambores sin cargo): se cuentan por tambor de isocianato (uno por sistema).
export function bonusSummary(months = []) {
  const withBonus = months.filter((row) => row.bonusIso > 0);
  return { sistemas: withBonus.reduce((sum, row) => sum + row.bonusIso, 0), kg: withBonus.reduce((sum, row) => sum + row.bonusKg, 0), first: withBonus[0]?.month || '', last: withBonus[withBonus.length - 1]?.month || '' };
}

export const tons = (kg) => `${(Math.round(kg / 100) / 10).toLocaleString('es-AR')} t`;
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export const monthLabel = (key) => { const [y, m] = String(key).split('-'); return `${MONTHS[Number(m) - 1] || m} ${String(y).slice(2)}`; };
