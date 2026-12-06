// Compras → Proveedores (4/12): ranking por CANTIDAD de compras, ficha, comparación y contexto de Poli.
import test from 'node:test';
import assert from 'node:assert/strict';
import { asksSuppliers, buildSupplierBook, compareSuppliers, conditionsText, filterSuppliers, isPurchase, loyaltyOf, namedSuppliers, poliSearchPrompt, prospectFromResult, rankSuppliers, recommend, supplierSearchTerms, suppliersContext } from '../src/suppliers.mjs';
import { directoryRow, supplierDirectory } from '../lib/contabilium-proveedores.mjs';

const TODAY = '2026-12-04';
let seq = 0;
function order(supplier, { day = '2026-10-01', status = 'recibida', currency = 'USD', eta = '', is_test = false } = {}) {
  seq += 1;
  return { id: `o${seq}`, supplier, status, currency, ordered_at: day, created_at: `${day}T10:00:00Z`, eta, is_test };
}
const item = (orderId, sku, quantity, unit_cost, name = '') => ({ id: `i${orderId}${sku}`, order_id: orderId, sku, name: name || sku, quantity, unit_cost, unit: 'kg' });

function fixture() {
  const orders = [];
  const items = [];
  const events = [];
  // Poliresinas: 5 compras chicas, entregas a tiempo.
  for (let index = 0; index < 5; index += 1) {
    const row = order('Poliresinas S.A.', { day: `2026-0${index + 4}-10`, eta: `2026-0${index + 4}-20` });
    orders.push(row);
    items.push(item(row.id, 'RE-608', 100, 10 + index));
    events.push({ order_id: row.id, kind: 'recibida', at: `2026-0${index + 4}-18T12:00:00Z` });
  }
  // Plaquimet: 2 compras GRANDES, una tarde.
  const big1 = order('PLAQUIMET SRL', { day: '2026-09-01', eta: '2026-09-10' });
  const big2 = order('Plaquimet', { day: '2026-11-01', eta: '2026-11-10' });
  orders.push(big1, big2);
  items.push(item(big1.id, 'RE-608', 5000, 9.8), item(big2.id, 'RE-608', 5000, 9.7), item(big2.id, 'PIG-1', 10, 3));
  events.push({ order_id: big1.id, kind: 'recibida', at: '2026-09-25T12:00:00Z' }, { order_id: big2.id, kind: 'recibida', at: '2026-11-30T12:00:00Z' });
  // No cuentan: borrador, cancelada y práctica.
  orders.push(order('Borrador SA', { status: 'borrador' }), order('Cancelado SA', { status: 'cancelada' }), order('PROVEEDOR DE PRUEBA', { is_test: true }));
  return { orders, items, events };
}

test('isPurchase: solo órdenes pedidas, sin borradores, cancelaciones ni prácticas', () => {
  assert.equal(isPurchase({ supplier: 'X', status: 'pedida' }), true);
  assert.equal(isPurchase({ supplier: 'X', status: 'borrador' }), false);
  assert.equal(isPurchase({ supplier: 'X', status: 'cancelada' }), false);
  assert.equal(isPurchase({ supplier: 'X', status: 'recibida', is_test: true }), false);
  assert.equal(isPurchase({ supplier: '', status: 'recibida' }), false);
});

test('Libreta: une el mismo proveedor escrito distinto, cuenta compras, plazos reales y cumplimiento', () => {
  const book = buildSupplierBook({ ...fixture(), today: TODAY });
  assert.deepEqual(book.map((supplier) => supplier.key).sort(), ['plaquimet', 'poliresinas']);
  const plaquimet = book.find((supplier) => supplier.key === 'plaquimet');
  assert.equal(plaquimet.orders, 2);
  assert.equal(plaquimet.name, 'Plaquimet', 'el último nombre escrito manda');
  assert.equal(plaquimet.leadDays, 27); // 24 y 29 días → mediana
  assert.equal(plaquimet.onTimePct, 0);
  assert.equal(plaquimet.totals.USD, 5000 * 9.8 + 5000 * 9.7 + 30);
  const poliresinas = book.find((supplier) => supplier.key === 'poliresinas');
  assert.equal(poliresinas.orders, 5);
  assert.equal(poliresinas.onTimePct, 100);
  assert.equal(poliresinas.leadDays, 8);
  const resin = poliresinas.products.find((product) => product.sku === 'RE-608');
  assert.equal(resin.lastCost, 14);
  assert.equal(resin.times, 5);
  assert.equal(poliresinas.everyDays, 31); // 122 días entre la primera y la quinta
});

test('Ranking: primero por CANTIDAD de compras, después por monto; prospectos al final', () => {
  const { orders, items, events } = fixture();
  const book = buildSupplierBook({ orders, items, events, profiles: [{ supplier_key: 'resinas del sur', name: 'Resinas del Sur', estado: 'prospecto', productos: 'resina epoxi' }], today: TODAY });
  const ranked = rankSuppliers(book);
  assert.deepEqual(ranked.map((supplier) => supplier.key), ['poliresinas', 'plaquimet', 'resinas del sur'], 'Poliresinas (5 compras chicas) antes que Plaquimet (2 grandes)');
  // A igual cantidad, gana el monto.
  const tie = rankSuppliers([
    { key: 'a', name: 'A', estado: 'activo', orders12: 3, orders: 3, totals: { USD: 100, ARS: 0 }, lastDay: '2026-11-01' },
    { key: 'b', name: 'B', estado: 'activo', orders12: 3, orders: 3, totals: { USD: 900, ARS: 0 }, lastDay: '2026-10-01' },
  ]);
  assert.deepEqual(tie.map((supplier) => supplier.key), ['b', 'a']);
  // Los pesos se pasan con el dólar si viene.
  const withDollar = rankSuppliers([
    { key: 'a', name: 'A', estado: 'activo', orders12: 3, orders: 3, totals: { USD: 100, ARS: 0 }, lastDay: '' },
    { key: 'b', name: 'B', estado: 'activo', orders12: 3, orders: 3, totals: { USD: 0, ARS: 1600000 }, lastDay: '' },
  ], { dollar: 1600 });
  assert.deepEqual(withDollar.map((supplier) => supplier.key), ['b', 'a']);
});

test('Fidelización por compras en 12 meses', () => {
  assert.equal(loyaltyOf(12, 30).id, 'clave');
  assert.equal(loyaltyOf(6, 6).id, 'frecuente');
  assert.equal(loyaltyOf(2, 4).id, 'ocasional');
  assert.equal(loyaltyOf(0, 3).id, 'esporadico');
  assert.equal(loyaltyOf(0, 0).id, 'nuevo');
});

test('Ficha: condiciones cargadas por Compras y datos de Contabilium', () => {
  const book = buildSupplierBook({
    ...fixture(), today: TODAY,
    profiles: [{ supplier_key: 'poliresinas', pago_forma: 'Transferencia', pago_dias: 30, minimo: 'USD 1.000', flete: 'a cargo de ellos' }],
    directory: [directoryRow({ Id: 7, RazonSocial: 'POLIRESINAS SA', NroDoc: '30-71234567-8', Ciudad: 'Avellaneda', Provincia: 'Buenos Aires' }, 'POLIPLAST')],
  });
  const poliresinas = book.find((supplier) => supplier.key === 'poliresinas');
  assert.equal(poliresinas.cuit, '30712345678');
  assert.equal(poliresinas.inContabilium, true);
  assert.equal(conditionsText(poliresinas.profile), 'Pago: Transferencia a 30 días · Mínimo: USD 1.000 · Flete: a cargo de ellos');
  assert.equal(conditionsText({ pago_dias: 0 }), 'Pago: contado');
  assert.equal(filterSuppliers(book, { withConditions: 'sin' }).map((supplier) => supplier.key).join(), 'plaquimet');
  assert.equal(filterSuppliers(book, { text: 'pig-1' }).map((supplier) => supplier.key).join(), 'plaquimet');
});

test('Comparar: el más barato, salvo que entregue mal y otro cueste hasta 5 % más', () => {
  const book = buildSupplierBook({ ...fixture(), today: TODAY });
  const result = compareSuppliers(book, 're-608');
  assert.deepEqual(result.rows.map((row) => row.key), ['plaquimet', 'poliresinas']);
  // Plaquimet 9,7 vs Poliresinas 14: más de 10 % → gana el barato aunque llegue tarde (con «Ojo»).
  assert.equal(result.recommendation.key, 'plaquimet');
  assert.ok(result.recommendation.reasons.some((reason) => /más barato: \d+ % menos que Poliresinas S\.A\.$/.test(reason)), 'sin «S.A..»');
  assert.ok(result.recommendation.reasons.some((reason) => /^Ojo: entregó a tiempo el 0 %/.test(reason)));
  // Cumple mal y el otro cuesta 8 % más pero cumple: conviene el cumplidor.
  assert.equal(recommend([{ key: 'a', name: 'A', costUsd: 100, onTimePct: 0, measured: 2, orders12: 2 }, { key: 'b', name: 'B', costUsd: 108, onTimePct: 100, measured: 9, orders12: 9 }]).key, 'b');
  // Más lento pero 8 % más caro: no alcanza (tope 5 % por plazo).
  assert.equal(recommend([{ key: 'a', name: 'A', costUsd: 100, leadDays: 40, orders12: 1, measured: 0 }, { key: 'b', name: 'B', costUsd: 108, leadDays: 10, orders12: 1, measured: 0 }]).key, 'a');
  const rows = [
    { key: 'a', name: 'Barato', costUsd: 100, onTimePct: 40, measured: 3, leadDays: 10, orders12: 1 },
    { key: 'b', name: 'Cumplidor', costUsd: 104, onTimePct: 95, measured: 4, leadDays: 9, orders12: 1 },
  ];
  const pick = recommend(rows);
  assert.equal(pick.key, 'b');
  assert.match(pick.reasons[0], /a tiempo solo el 40 %/);
  // Mismo costo: gana el que más le compramos.
  assert.equal(recommend([{ key: 'a', name: 'A', costUsd: 100, orders12: 1, measured: 0 }, { key: 'b', name: 'B', costUsd: 101, orders12: 8, measured: 0 }]).key, 'b');
  // Mucho más lento.
  assert.equal(recommend([{ key: 'a', name: 'A', costUsd: 100, leadDays: 40, orders12: 1, measured: 0 }, { key: 'b', name: 'B', costUsd: 103, leadDays: 10, orders12: 1, measured: 0 }]).key, 'b');
  // Sin costos (sin permiso): el que más le compramos.
  assert.equal(recommend([{ key: 'a', name: 'A', costUsd: null, orders12: 1, orders: 1 }, { key: 'b', name: 'B', costUsd: null, orders12: 4, orders: 4 }]).key, 'b');
  assert.equal(recommend([]), null);
});

test('Comparar: pesos a dólares con el BNA y prospectos que lo tienen en la ficha', () => {
  const ars = order('Química Local', { day: '2026-11-15', currency: 'ARS' });
  const base = fixture();
  const book = buildSupplierBook({
    orders: [...base.orders, ars], items: [...base.items, item(ars.id, 'RE-608', 100, 14000)], events: base.events, today: TODAY,
    profiles: [{ supplier_key: 'resinas del sur', name: 'Resinas del Sur', estado: 'prospecto', productos: 'RE-608 resina' }],
  });
  const result = compareSuppliers(book, 'RE-608', { dollar: 1600 });
  const local = result.rows.find((row) => row.key === 'quimica local');
  assert.equal(local.costUsd, 8.75);
  assert.equal(result.recommendation.key, 'quimica local');
  assert.ok(result.rows.some((row) => row.key === 'resinas del sur' && !row.history));
  assert.equal(compareSuppliers(book, '').rows.length, 0);
});

test('Poli: arma el contexto solo si la pregunta es de proveedores o nombra a uno', () => {
  const book = buildSupplierBook({ ...fixture(), today: TODAY, profiles: [{ supplier_key: 'plaquimet', notas: 'Buena calidad, a veces tarda.', pago_dias: 60 }] });
  assert.equal(asksSuppliers('¿cómo va Poliresinas?', book), true);
  assert.equal(asksSuppliers('qué condiciones tenemos con Plaquimet', book), true);
  assert.equal(asksSuppliers('cuánto vendimos ayer', book), false);
  assert.deepEqual(namedSuppliers(book, 'contame de plaquimet').map((supplier) => supplier.key), ['plaquimet']);
  assert.equal(suppliersContext(book, 'cuánto vendimos ayer'), '');
  const text = suppliersContext(book, '¿qué condiciones tenemos con Plaquimet?');
  assert.match(text, /Plaquimet: 2 compras/);
  assert.match(text, /Pago: a 60 días/);
  assert.match(text, /Buena calidad/);
  assert.match(text, /Poliresinas S\.A\.: 5 compras/);
  assert.match(text, /nunca contactes/);
  // Palabras comunes de razón social no alcanzan para nombrar a un proveedor.
  const generic = buildSupplierBook({ orders: [order('Química Industrial SA')], items: [], today: TODAY });
  assert.deepEqual(namedSuppliers(generic, 'qué química usamos'), []);
});

test('Buscar nuevos: términos para el mapa, pregunta para Poli y prospecto', () => {
  assert.deepEqual(supplierSearchTerms('Resina poliéster!'), ['proveedor Resina poliéster', 'distribuidor Resina poliéster', 'fabricante Resina poliéster']);
  assert.deepEqual(supplierSearchTerms('  '), []);
  assert.match(poliSearchPrompt('isocianato', 'Rosario'), /Argentina \(cerca de Rosario\) de isocianato.*No los contactes/);
  assert.equal(poliSearchPrompt(''), '');
  const prospect = prospectFromResult({ company: 'Resinas del Sur S.R.L.', phone: '+54 11 1234', website: 'https://rds.com.ar', address: 'Av. X 123', rubro: 'Mayorista' }, 'resina epoxi');
  assert.deepEqual(prospect, { supplier_key: 'resinas del sur', name: 'Resinas del Sur S.R.L.', estado: 'prospecto', origen: 'busqueda', telefono: '+54 11 1234', web: 'https://rds.com.ar', ciudad: 'Av. X 123', rubro: 'Mayorista', productos: 'resina epoxi' });
});

test('Contabilium: lista de proveedores de las 4 empresas, une por CUIT y una empresa caída no frena', async () => {
  const environment = Object.fromEntries(['POLIPLAST', 'POLIOCHO', 'FOAMFACTORY', 'COMARG'].flatMap((key) => [[`CONTABILIUM_${key}_CLIENT_ID`, 'id'], [`CONTABILIUM_${key}_CLIENT_SECRET`, key === 'COMARG' ? '' : 's']]));
  const calls = [];
  const http = async (url, options = {}) => {
    calls.push(url);
    if (url.endsWith('/token')) return { ok: true, json: async () => ({ access_token: 'tok' }) };
    assert.equal(options.method, 'GET');
    const page = Number(new URL(url).searchParams.get('page'));
    const items = page === 1 ? [{ Id: 1, RazonSocial: 'Plaquimet SRL', NroDoc: '30-1', Telefono: '' }, { Id: 2, RazonSocial: 'Poliresinas SA', NroDoc: '30-2' }] : [];
    return { ok: true, json: async () => ({ Items: items, TotalItems: 2 }) };
  };
  const result = await supplierDirectory(environment, http, { budgetMs: 5000 });
  assert.equal(result.rows.length, 2, 'mismo CUIT en 3 empresas = un proveedor');
  assert.deepEqual(result.rows[0].companies, ['POLIPLAST', 'POLIOCHO', 'FOAMFACTORY']);
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0], /COMARG/);
  assert.ok(calls.every((url) => !/proveedores\/(?!search)/.test(url)), 'solo la búsqueda (lectura)');
  assert.equal(directoryRow({}), null);
});

test('Ranking por período (3/6/12 meses): cantidad primero, montos por moneda sin sumar, más comprado y atrasadas', async () => {
  const { periodView, currencyLabel } = await import('../src/suppliers.mjs');
  const { orders, items, events } = fixture();
  const ars = order('Plaquimet', { day: '2026-11-20', currency: 'ARS', status: 'pedida', eta: '2026-11-25' });
  const book = buildSupplierBook({ orders: [...orders, ars], items: [...items, item(ars.id, 'PIG-1', 4, 15000)], events, today: TODAY });
  // 3 meses: Poliresinas no compró desde agosto → Plaquimet arriba.
  assert.deepEqual(rankSuppliers(book, { months: 3 }).map((supplier) => supplier.key).slice(0, 2), ['plaquimet', 'poliresinas']);
  // 6 meses: Poliresinas 3 (jun, jul, ago) contra Plaquimet 3 → desempata el monto.
  const six = rankSuppliers(book, { months: 6 });
  assert.equal(six.find((supplier) => supplier.key === 'poliresinas').period.orders, 3);
  // Todo: Poliresinas 5 compras.
  assert.equal(rankSuppliers(book, { months: 0 })[0].key, 'poliresinas');
  const plaquimet = book.find((supplier) => supplier.key === 'plaquimet');
  const view = periodView(plaquimet, 3);
  assert.equal(view.orders, 2);
  assert.equal(view.totals.ARS, 60000, 'los pesos van aparte');
  assert.equal(view.totals.USD, 5000 * 9.7 + 30);
  assert.equal(view.top[0].sku, 'PIG-1', 'el más comprado (2 veces) primero');
  assert.equal(currencyLabel(plaquimet.currencies), 'USD y pesos');
  assert.equal(plaquimet.overdue.length, 1, 'la orden en pesos pasó su fecha estimada sin recibirse');
  assert.equal(plaquimet.overdue[0].days, 9);
  // Ficha sin detalle por compra: 12 meses = orders12.
  assert.equal(periodView({ orders12: 4, orders: 9, totals: { USD: 1, ARS: 0 } }, 12).orders, 4);
});
