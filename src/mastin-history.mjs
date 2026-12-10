// Histórico MAS TIN (9/12, David y Felipe): cuánto poliuretano a granel se le compró a MAS TIN por año y por mes (lo vendido
// por cuenta y orden más lo que usamos nosotros: bloques de Imperpur y dosificado),
// facturado y por la cuenta promo (COT = venta sin factura). Para la reunión de David con MAS TIN.
// Hasta feb-2024 los tambores se facturaban en POLIPLAST; desde ahí en POLIOCHO: se suman las dos.
// Familias (Felipe, 9/12: «isocianato aparte y los polioles como en las fichas técnicas: rígidos, flexibles, acústicos»).
// Igual que las carpetas de FICHAS TÉCNICAS (technical_documents): POLIURETANOS RIGIDOS (spray 6xx, inyección/colada 7xx,
// bloque 40 BL), POLIURETANOS FLEXIBLES (ViscoPlast 420-1340, FlexiPlast-1500, IntePlast 560 piel integral) y
// POLIURETANOS ACÚSTICOS (608-SP, 610-SP). Códigos revisados con todo lo vendido en POLIPLAST y POLIOCHO desde 2020.
// Los kits fraccionados (KT-…) no cuentan: son nuestros envases chicos, no compras a granel.
export const GROUPS = [
  { id: 'iso', label: 'Isocianato' },
  { id: 'rigido', label: 'Polioles rígidos' },
  { id: 'flexible', label: 'Polioles flexibles' },
  { id: 'acustico', label: 'Polioles acústicos' },
  { id: 'poliurea', label: 'Poliurea' },
  { id: 'aditivo', label: 'Aditivos' },
];
export const FAMILIES = [
  { id: 'iso-pm', group: 'iso', label: 'ISO PM (rígidos, spray y piel integral)' },
  { id: 'iso-flex', group: 'iso', label: 'Isocianato para flexibles y visco (1340, 1500, 1517)' },
  { id: 'iso-otro', group: 'iso', label: 'Otros isocianatos' },
  { id: 'spray', group: 'rigido', label: 'Spray (618, 619, 660, 616…)' },
  { id: 'inyeccion', group: 'rigido', label: 'Inyección y colada (770, 740, 746, 748, 710…)' },
  { id: 'bloque', group: 'rigido', label: 'Bloque (40 BL)' },
  { id: 'rigido-otro', group: 'rigido', label: 'Otros rígidos (sistema 450 kg)' },
  { id: 'visco', group: 'flexible', label: 'Viscoelástico (ViscoPlast 420 / 426)' },
  { id: 'flexiplast', group: 'flexible', label: 'Flexible (FlexiPlast 628, FF-539, FF-629)' },
  { id: 'piel', group: 'flexible', label: 'Piel integral (IntePlast 560)' },
  { id: 'flex-otro', group: 'flexible', label: 'Otros flexibles (filtros FH 6615)' },
  { id: 'acustico', group: 'acustico', label: 'Acústico termoacústico (608-SP, 610-SP)' },
  { id: 'poliurea', group: 'poliurea', label: 'Poliurea (Magic Coat 4035, A y B)' },
  { id: 'poliurea-top', group: 'poliurea', label: 'Top 500 PA (lata 20 kg)' },
  { id: 'poliurea-imp', group: 'poliurea', label: 'Imprimantes (Magic Coat W)' },
  { id: 'aditivo', group: 'aditivo', label: 'Pigmentos y aditivos (ADI-PLUS)' },
];
// Código → [familia, producto]. Felipe (9/12): todo suma; todo lo vendido por POLIOCHO punto de venta 0003 (cuenta y
// orden de MAS TIN) y lo mismo cuando se vendía por POLIPLAST, con poliurea, top, imprimantes y aditivos. Magicc 4035 = Magic Coat 4035-HSR, poliurea de MAS TIN
// (carpeta «Poliurea 4035» de las fichas). El 608-SP es termoacústico (su ficha está en POLIURETANOS ACÚSTICOS).
const PRODUCTS = {
  ISOPMT: ['iso-pm', 'ISO PM tambor'], ISOPMTAM: ['iso-pm', 'ISO PM tambor'], ISOPMC: ['iso-pm', 'ISO PM tambor'], ISOMALCARGADO: ['iso-pm', 'ISO PM tambor'],
  ISOPM: ['iso-pm', 'ISO PM lata'], ISOPML: ['iso-pm', 'ISO PM lata'], '18210T': ['iso-pm', 'ISO PM tambor'], '00106-ISO-BLOQUE': ['iso-pm', 'ISO PM para bloque'],
  'IF-1517': ['iso-flex', 'Isocianato flexible 1517 (ViscoPlast)'], ISO1340: ['iso-flex', 'IsoPlast 1340 (visco)'], VI1340: ['iso-flex', 'IsoPlast 1340 (visco)'],
  NOVA: ['iso-flex', 'ISO visco molde'], ISO1500: ['iso-flex', 'IsoPlast 1500 (FlexiPlast)'], ISO1501: ['iso-flex', 'ISO 1501'], FI1500: ['iso-flex', 'IsoPlast 1500 (FlexiPlast)'], ISO1394: ['iso-flex', 'ISO-PLUS 1394'],
  ISO203: ['iso-otro', 'ISO 203'], ISO5: ['iso-otro', 'ISO 5'],
  'SP-618': ['spray', 'isoBUNKER 618-SP'], 'SP-618-1': ['spray', 'isoBUNKER 618-SP'], '619SP': ['spray', 'isoBUNKER 619-SP'], '660SP': ['spray', 'Poli-Plus 660 SP'],
  '661MP': ['spray', 'Poli-Plus 661 MP'], '616SPB': ['spray', 'isoBUNKER 616-SP'], 'SP-616-SP': ['spray', 'isoBUNKER 616-SP'], '609SPR1': ['spray', 'Poli-Plus 609 SP R1'],
  '612SPTAMBOR': ['spray', 'Poli-Plus 612 SP'], '627SPTAM': ['spray', 'Poli-Plus 627 SP'], '776SP': ['spray', 'Rigid-Plus 776 SP'],
  '770IR': ['inyeccion', 'isoBUNKER 770-IR'], '770IM': ['inyeccion', 'isoBUNKER 770-IM'], '740T': ['inyeccion', 'Poli-Plus 740'], '740L': ['inyeccion', 'Poli-Plus 740'], '740': ['inyeccion', 'Poli-Plus 740'],
  '746T': ['inyeccion', 'Poli-Plus 746'], '746L': ['inyeccion', 'Poli-Plus 746'], '748IR': ['inyeccion', 'isoBUNKER 748-IR'], 'V.O740': ['inyeccion', 'isoBUNKER 748-IR'],
  '745IR': ['inyeccion', 'Poli-Plus 745'], '760IR': ['inyeccion', 'isoBUNKER 760-IR'], '773IR': ['inyeccion', '773 IR panel'], '775IR': ['inyeccion', '775 IR panel'], '741IR': ['inyeccion', '741 IR'],
  VO775: ['inyeccion', 'Rigid-Plus VO-775'], VO710: ['inyeccion', 'Poli-Plus VO-710 (boyas)'], 'V.O710': ['inyeccion', 'Poli-Plus VO-710 (boyas)'], PP780: ['inyeccion', 'Poliol 780'],
  '840T': ['inyeccion', 'Poli-Plus 840'], 'RI-045': ['inyeccion', 'Poliol inyección slow RI-045'], RI045: ['inyeccion', 'Poliol inyección slow RI-045'],
  '000106-POLIOL-BLOQUE': ['bloque', 'Poliol bloque (40 BL)'],
  'PF-426': ['visco', 'ViscoPlast 426'], '423POLIOL': ['visco', 'ViscoPlast 420'], '423W': ['visco', 'ViscoPlast 423 W'], '423PR': ['visco', 'ViscoPlast 423'],
  FP420: ['visco', 'ViscoPlast 420'], FF420: ['visco', 'ViscoPlast 420'], VP420: ['visco', 'ViscoPlast 420'],
  FP628: ['flexiplast', 'FlexiPlast 628'], FF628: ['flexiplast', 'FlexiPlast 628'], FF539: ['flexiplast', 'Poliol FF-539'], '629FF': ['flexiplast', 'Poli-Plus FF-629'],
  PP560: ['piel', 'IntePlast 560'], PF560: ['piel', 'IntePlast 560'], FH6615: ['flex-otro', 'Poliol para filtros FH 6615'],
  '608T': ['acustico', 'isoBUNKER 608-SP'], '608L': ['acustico', 'isoBUNKER 608-SP'], '610T': ['acustico', 'isoBUNKER 610-SP'],
  R3150: ['iso-pm', 'Tambor ISO 250 kg (R3150)'], RS2780: ['spray', 'Poliol spray 220 kg (RS2780)'], '6222-33': ['spray', 'Poliol spray 6222-33'],
  MC4035A: ['poliurea', 'Magic Coat 4035 A (iso)'], MC4035B: ['poliurea', 'Magic Coat 4035 B (poliol)'], '11140T': ['poliurea', 'Magic Coat 4035 A (iso)'],
  '1190004035A': ['poliurea', 'Poliurea pura Puplast'], '1190004035B': ['poliurea', 'Poliurea pura Puplast'],
  '500PAG': ['poliurea-top', '500 PA gris'], '500PAGR': ['poliurea-top', '500 PA gris'], '500PABL': ['poliurea-top', '500 PA blanco'],
  '0187315-IMPA-1': ['poliurea-imp', 'Imprimante W'], '0187415-IMPB-1': ['poliurea-imp', 'Imprimante W'], IMPRIMANTEW: ['poliurea-imp', 'Imprimante W'], IMP: ['poliurea-imp', 'Imprimante W'],
  '40BLBLOQUE': ['bloque', 'Poliol bloque (40 BL)'], RF710: ['inyeccion', 'RF 710'], PIGMEN: ['aditivo', 'Pigmento ADI-PLUS'],
  '1719-00-F': ['inyeccion', 'Elastopor 1719 (colada)'], POLIURETANOEXPANDIDO: ['rigido-otro', 'Sistema poliuretano 450 kg'],
};
// Códigos que hay que pedir a la base (los ISO* sin mapa van aparte con un «like»).
export const CODES = Object.keys(PRODUCTS);
export const COMPANIES = ['POLIPLAST', 'POLIOCHO'];
export const groupOf = (fam) => FAMILIES.find((f) => f.id === fam)?.group || '';

// Renglones cargados sin código: se reconocen por el nombre (Felipe, 9/12: «todo suma»). Los kits fraccionados,
// fletes, traslados, mano de obra y «kilos aplicados» (servicio de aplicación) no son compras a MAS TIN y no cuentan.
const NAMED = [
  [/^VISCOPLAST/i, ['visco', 'ViscoPlast (sin código)']],
  [/^423 VISCO/i, ['visco', 'ViscoPlast 423']],
  [/^ISO-PLUS 1500/i, ['iso-flex', 'IsoPlast 1500 (FlexiPlast)']],
  [/^1517 ISO/i, ['iso-flex', 'Isocianato flexible 1517 (ViscoPlast)']],
  [/^ISO-PLUS 1394/i, ['iso-flex', 'ISO-PLUS 1394']],
  [/^ISO PM$/i, ['iso-pm', 'ISO PM lata']],
  [/^ISO EN LATA/i, ['iso-pm', 'ISO PM lata']],
  [/^LUPRANAT/i, ['iso-otro', 'Lupranat M20 S (MDI)']],
  [/^POLI-?PLUS 608/i, ['acustico', 'isoBUNKER 608-SP']],
  [/^POLI-?PLUS 610/i, ['acustico', 'isoBUNKER 610-SP']],
  [/^POLI-?PLUS 650/i, ['spray', 'Poli-Plus 650 SP']],
  [/^POLI-?PLUS 746/i, ['inyeccion', 'Poli-Plus 746']],
  [/^POLIOL 740$/i, ['inyeccion', 'Poli-Plus 740']],
  [/^POLIOL 710$/i, ['inyeccion', 'Poli-Plus VO-710 (boyas)']],
  [/^ELASTOPOR/i, ['inyeccion', 'Elastopor 1719 (colada)']],
  [/^POLIUREA 40\d\d/i, ['poliurea', 'Poliurea 4038 (lata)']],
];

export function productOf(codigo, nombre = '') {
  const code = String(codigo || '').trim().toUpperCase();
  if (!code) {
    const name = String(nombre || '').trim();
    const hit = NAMED.find(([re]) => re.test(name));
    return hit ? hit[1] : null;
  }
  if (PRODUCTS[code]) return PRODUCTS[code];
  const exact = Object.keys(PRODUCTS).find((key) => key.toUpperCase() === code);
  if (exact) return PRODUCTS[exact];
  if (code.startsWith('ISO')) return ['iso-otro', String(nombre || code).trim() || code];
  return null;
}
export const familyOf = (codigo, nombre = '') => productOf(codigo, nombre)?.[0] || '';

// COT = venta sin factura (cuenta promo); NCT = su nota de crédito.
export const isPromo = (tipo) => ['COT', 'NCT'].includes(String(tipo || '').toUpperCase());
// Bonificado: tambor entregado sin cargo (promo «10 sistemas + 1»): renglón de 200 kg o más con importe 0.
export const isBonus = (row) => Number(row?.cantidad) >= 200 && !Number(row?.neto_usd) && !Number(row?.neto) && Number(row?.signo ?? 1) > 0;

// 10/12 (Felipe: «tendría que ser compras: nosotros mismos hemos comprado para hacer bloques o dosificado»): lo que
// POLIOCHO/POLIPLAST le facturó a una empresa del grupo (Imperpur, Poliplast, Benosilio, Foam Factory) es compra propia.
// Ya suma en el total (todo lo que sale de la cuenta y orden es compra a MAS TIN); acá además se separa como «uso propio».
export const INTERNOS = ['imperpur', 'poliuretano y pl', 'benosilio', 'foam factory', 'comarg'];
export const esInterno = (cliente) => INTERNOS.some((k) => String(cliente || '').toLowerCase().includes(k));

const blank = () => ({ kg: 0, usd: 0, kgFc: 0, kgCot: 0, usdFc: 0, usdCot: 0, bonusKg: 0, bonusIso: 0, kgPropio: 0 });
function add(acc, row, fam) {
  const sign = Number(row.signo ?? 1) || 1;
  const kg = (Number(row.cantidad) || 0) * sign;
  const usd = (Number(row.neto_usd) || 0) * sign;
  const promo = isPromo(row.tipo);
  acc.kg += kg; acc.usd += usd;
  if (row.propio) acc.kgPropio += kg;
  if (promo) { acc.kgCot += kg; acc.usdCot += usd; } else { acc.kgFc += kg; acc.usdFc += usd; }
  if (isBonus(row)) { acc.bonusKg += kg; if (fam === 'iso') acc.bonusIso += Math.max(1, Math.round(kg / 250)); }
  return acc;
}

// rows: renglones de contabilium_items (fecha, tipo, signo, codigo, nombre, cantidad, neto, neto_usd).
export function buildHistory(rows = [], { today = '' } = {}) {
  const years = new Map();
  const months = new Map();
  const total = blank();
  const products = new Map();
  const groupBlank = () => Object.fromEntries(GROUPS.map((g) => [`g:${g.id}`, blank()]));
  const famBlank = () => Object.fromEntries([...FAMILIES.map((f) => f.id), ...GROUPS.map((g) => `g:${g.id}`)].map((id) => [id, blank()]));
  for (const row of rows) {
    const hit = productOf(row.codigo, row.nombre);
    if (!hit || !row.fecha) continue;
    const [fam, name] = hit;
    const y = String(row.fecha).slice(0, 4);
    const day = String(row.fecha).slice(0, 10);
    const bucket = products;
    if (!bucket.has(name)) bucket.set(name, { name, fam, group: groupOf(fam), codes: new Set(), ...blank(), byYear: {}, first: day, last: day });
    const prod = bucket.get(name);
    prod.codes.add(String(row.codigo || '(sin código)'));
    add(prod, row, fam);
    prod.byYear[y] = (prod.byYear[y] || 0) + (Number(row.cantidad) || 0) * (Number(row.signo ?? 1) || 1);
    if (day < prod.first) prod.first = day;
    if (day > prod.last) prod.last = day;
    const m = String(row.fecha).slice(0, 7);
    if (!years.has(y)) years.set(y, { year: y, ...blank(), fam: famBlank() });
    if (!months.has(m)) months.set(m, { month: m, ...blank(), fam: groupBlank() });
    const yr = years.get(y);
    const isoFam = groupOf(fam) === 'iso' ? 'iso' : fam;
    add(yr, row, isoFam); add(yr.fam[fam], row, isoFam); add(yr.fam[`g:${groupOf(fam)}`], row, isoFam); add(months.get(m), row, isoFam); add(months.get(m).fam[`g:${groupOf(fam)}`], row, isoFam); add(total, row, isoFam);
  }
  const yearList = [...years.values()].sort((a, b) => a.year.localeCompare(b.year)).map((yr) => ({ ...yr, usdKg: yr.kg ? yr.usd / yr.kg : 0, promoShare: yr.kg ? yr.kgCot / yr.kg : 0 }));
  const monthList = fillMonths([...months.values()].sort((a, b) => a.month.localeCompare(b.month)));
  const finish = (list) => [...list.values()].map((prod) => ({ ...prod, codes: [...prod.codes], status: productStatus(prod, today) })).sort((a, b) => b.kg - a.kg);
  return { years: yearList, months: monthList, total, products: finish(products), dips: findDips(monthList, today), promoStop: promoStop(monthList), bonus: bonusSummary(monthList), promo: promoDiscounts(rows) };
}

// Estado de cada producto contra hoy: se vende (venta en los últimos 6 meses), nuevo (primera venta hace menos de un
// año), sin ventas hace 6 a 12 meses, o dejó de venderse (más de un año sin ventas).
export function productStatus(prod, today = '') {
  const ref = String(today || '').slice(0, 10);
  if (!ref) return { id: 'vende', label: 'Se vende' };
  const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
  const sinceLast = days(prod.last, ref);
  if (sinceLast > 365) return { id: 'dejo', label: `Dejó de venderse (última: ${prod.last.slice(0, 7).split('-').reverse().join('/')})` };
  if (sinceLast > 182) return { id: 'quieto', label: `Sin ventas hace ${Math.round(sinceLast / 30)} meses` };
  if (days(prod.first, ref) <= 365) return { id: 'nuevo', label: `Nuevo (desde ${prod.first.slice(0, 7).split('-').reverse().join('/')})` };
  return { id: 'vende', label: 'Se vende' };
}

function fillMonths(list) {
  if (!list.length) return [];
  const out = [];
  const byMonth = new Map(list.map((row) => [row.month, row]));
  let [y, m] = list[0].month.split('-').map(Number);
  const last = list[list.length - 1].month;
  for (;;) {
    const key = `${y}-${String(m).padStart(2, '0')}`;
    out.push(byMonth.get(key) || { month: key, ...blank(), fam: Object.fromEntries(GROUPS.map((g) => [`g:${g.id}`, blank()])) });
    if (key === last) break;
    m += 1; if (m > 12) { m = 1; y += 1; }
  }
  return out.map((row) => ({ ...row, usdKg: row.kg ? row.usd / row.kg : 0 }));
}

// Comparación mes a mes (Felipe, 9/12: «este mes hubo este cambio, este porcentaje, esta bajada», en kilos). Para cada
// mes: kilos, contra el mes anterior y contra el mismo mes del año anterior (kilos y %). group: '' = todo o el id de una
// familia de GROUPS; measure: 'kg' (todo), 'kgFc' (facturado) o 'kgCot' (cuenta promo). El mes en curso va marcado:
// todavía no terminó, así que su baja contra un mes completo no es real.
export function monthCompare(months = [], { group = '', measure = 'kg', today = '' } = {}) {
  const valueOf = (row) => {
    if (!row) return null;
    const src = group ? row.fam?.[`g:${group}`] : row;
    return Number(src?.[measure]) || 0;
  };
  const byMonth = new Map(months.map((row) => [row.month, row]));
  const current = String(today || '').slice(0, 7);
  const diff = (now, before) => (before === null ? null : { kg: now - before, pct: before ? (now - before) / before : null });
  return months.map((row, index) => {
    const kg = valueOf(row);
    const prev = index > 0 ? valueOf(months[index - 1]) : null;
    const [y, m] = row.month.split('-');
    const lastYear = byMonth.has(`${Number(y) - 1}-${m}`) ? valueOf(byMonth.get(`${Number(y) - 1}-${m}`)) : null;
    return { month: row.month, kg, prev, lastYear, vsPrev: diff(kg, prev), vsLastYear: diff(kg, lastYear), partial: row.month === current };
  }).reverse();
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

// Sistemas bonificados (tambores sin cargo): se cuentan por tambor de isocianato de 250 kg (uno por sistema). La promo
// «10 + 1» arranca en jul-2025; los 3 tambores sueltos sin cargo de 2020 a 2022 no eran esta promo y no cuentan.
export const BONUS_DESDE = '2025-07';
export function bonusSummary(months = []) {
  const withBonus = months.filter((row) => row.bonusIso > 0 && row.month >= BONUS_DESDE);
  return { sistemas: withBonus.reduce((sum, row) => sum + row.bonusIso, 0), kg: withBonus.reduce((sum, row) => sum + row.bonusKg, 0), first: withBonus[0]?.month || '', last: withBonus[withBonus.length - 1]?.month || '' };
}

// Promo por volumen (Felipe, 9/12: «3 % cada 3 sistemas, 5 % cada 5, uno sin cargo cada 10»). En POLIOCHO el descuento
// va en la «Bonificación» de cada renglón, que la copia de Contabilium no guarda: se ve en el precio por kilo.
// Por mes y moneda, el precio que más se repite en el poliol SP-618 es el de lista; un renglón al 97 % es el 3 % y al
// 95 % el 5 %. Un sistema = 220 kg de poliol + 250 kg de isocianato. Es una estimación (lo dice la pantalla).
export const SISTEMA_KG = 470;
const POLIOL_TAMBOR = 220;
const TIERS = [{ pct: 3, min: 0.965, max: 0.975 }, { pct: 5, min: 0.945, max: 0.955 }];
export function promoDiscounts(rows = []) {
  const lines = rows.filter((row) => row.codigo === 'SP-618' && /^FC/i.test(String(row.tipo || '')) && Number(row.cantidad) >= 200 && Number(row.neto) > 0)
    .map((row) => ({ ...row, price: Math.round((Number(row.neto) / Number(row.cantidad)) * 100) / 100, key: `${String(row.fecha).slice(0, 7)}|${row.moneda || ''}` }));
  const counts = new Map();
  for (const row of lines) {
    const byPrice = counts.get(row.key) || new Map();
    byPrice.set(row.price, (byPrice.get(row.price) || 0) + 1);
    counts.set(row.key, byPrice);
  }
  const listPrice = new Map([...counts].map(([key, byPrice]) => [key, [...byPrice].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0]]));
  const tiers = TIERS.map((tier) => ({ pct: tier.pct, kgPoliol: 0, facturas: new Set(), first: '', last: '' }));
  for (const row of lines) {
    const ratio = row.price / listPrice.get(row.key);
    const index = TIERS.findIndex((tier) => ratio >= tier.min && ratio <= tier.max);
    if (index < 0) continue;
    const acc = tiers[index];
    acc.kgPoliol += Number(row.cantidad);
    acc.facturas.add(`${row.company}|${row.comprobante_id}`);
    const day = String(row.fecha).slice(0, 10);
    if (!acc.first || day < acc.first) acc.first = day;
    if (!acc.last || day > acc.last) acc.last = day;
  }
  return tiers.map((acc) => {
    const sistemas = Math.round(acc.kgPoliol / POLIOL_TAMBOR);
    return { pct: acc.pct, sistemas, kg: sistemas * SISTEMA_KG, facturas: acc.facturas.size, first: acc.first, last: acc.last };
  });
}

export const tons = (kg) => `${(Math.round(kg / 100) / 10).toLocaleString('es-AR')} t`;
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export const monthLabel = (key) => { const [y, m] = String(key).split('-'); return `${MONTHS[Number(m) - 1] || m} ${String(y).slice(2)}`; };
