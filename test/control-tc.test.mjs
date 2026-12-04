// 04/12 · Control de tipo de cambio (LP 1209 y 1210 con TC 1615 en vez de 1618). Datos inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkExchangeRates, copyForContabilium, isLiquidoProducto, rateMap, referenceFor, tcDiffers } from '../src/control-tc.mjs';

const USD = '12756';
const rates = [
  { fecha: '2026-12-01', compra: 1568, venta: 1618 },
  { fecha: '2026-12-02', compra: 1580, venta: 1630 },
  { fecha: '2026-12-03', compra: 1595, venta: 1645 },
];
const row = (over) => ({ company: 'POLIPLAST', id: '1', tipo: 'FCA', numero: '0006-00000001', fecha: '2026-12-01', cliente: 'CLIENTE X', total: 1000, moneda: USD, tc: '1618', ...over });

test('tolerancia: 1615 contra 1618 se marca; 1618,5 no', () => {
  assert.equal(tcDiffers(1615, 1618), true);
  assert.equal(tcDiffers(1618.5, 1618), false);
  assert.equal(tcDiffers(1617.2, 1618), false); // menos de $1
});

test('reconoce el líquido producto', () => {
  assert.equal(isLiquidoProducto('LP'), true);
  assert.equal(isLiquidoProducto('LPA'), true);
  assert.equal(isLiquidoProducto('Líquido Producto'), true);
  assert.equal(isLiquidoProducto('FCA'), false);
});

test('LP 1209 y 1210 con 1615 en vez de 1618: marcados con el impacto en pesos', () => {
  const rows = [
    row({ id: '10', tipo: 'LP', numero: '0001-00001209', tc: '1615', total: 2000 }),
    row({ id: '11', tipo: 'LP', numero: '0001-00001210', tc: '1615', total: 500 }),
    row({ id: '12', tc: '1618' }),
  ];
  const result = checkExchangeRates(rows, { rates });
  assert.equal(result.flagged.length, 2);
  assert.equal(result.lp, 2);
  const first = result.flagged[0];
  assert.equal(first.numero, '0001-00001209');
  assert.equal(first.expected, 1618);
  assert.equal(first.used, 1615);
  assert.equal(first.impactArs, -6000); // U$S 2.000 × (1615 − 1618)
  assert.equal(result.summary.impactArs, -7500);
  assert.equal(result.summary.lpFlagged, 2);
  const text = copyForContabilium(result.flagged);
  assert.match(text, /LP 0001-00001209 del 01\/12\/2026/);
  assert.match(text, /TC usado 1\.615,00, correcto 1\.618,00/);
  assert.match(text, /de menos \$ 6\.000,00/);
});

test('el TC del día hábil anterior se acepta', () => {
  const result = checkExchangeRates([row({ fecha: '2026-12-03', tc: '1630' })], { rates });
  assert.equal(result.flagged.length, 0);
});

test('sin el dólar de ese día no se marca', () => {
  const result = checkExchangeRates([row({ fecha: '2026-11-29', tc: '1500' })], { rates });
  assert.equal(result.flagged.length, 0);
  assert.equal(result.withoutReference, 1);
});

test('pesos sin LP no entran; LP en pesos sí, con los pesos de diferencia', () => {
  const pesos = checkExchangeRates([row({ moneda: '12661', tc: '1500' })], { rates });
  assert.equal(pesos.checked, 0);
  const lpPesos = checkExchangeRates([row({ tipo: 'LP', moneda: '12661', tc: '1615', total: 1615000 })], { rates });
  assert.equal(lpPesos.flagged.length, 1);
  assert.equal(lpPesos.flagged[0].impactArs, -3000); // U$S 1.000 × −3
});

test('con factura citada manda el TC de la factura', () => {
  const factura = { company: 'POLIPLAST', id: '500', tipo: 'FCA', numero: '0006-00000500', fecha: '2026-11-20', tc: '1590', moneda: USD, total: 100 };
  const ok = checkExchangeRates([row({ id: '20', tipo: 'NCA', total: -100, tc: '1590', asociado: '500' })], { rates, related: [factura] });
  assert.equal(ok.flagged.length, 0);
  const mal = checkExchangeRates([row({ id: '21', tipo: 'LP', total: 100, tc: '1618', raw: { IdComprobanteAsociado: 500 } })], { rates, related: [factura] });
  assert.equal(mal.flagged.length, 1);
  assert.equal(mal.flagged[0].reason, 'factura');
  assert.equal(mal.flagged[0].expected, 1590);
  assert.equal(mal.flagged[0].impactArs, 2800);
});

test('si casi todo el día usó el mismo TC distinto del guardado, va aparte (cambio del BNA en el día)', () => {
  const rows = [1, 2, 3, 4].map((n) => row({ id: String(n), fecha: '2026-12-03', tc: '1640' }));
  const result = checkExchangeRates(rows, { rates });
  assert.equal(result.flagged.length, 0);
  assert.equal(result.sameDay.length, 4);
});

test('avisa si se usó el comprador', () => {
  const result = checkExchangeRates([row({ tc: '1568' })], { rates });
  assert.match(result.flagged[0].note, /COMPRADOR/);
});

test('referenceFor busca el último día anterior guardado', () => {
  const map = rateMap(rates);
  assert.equal(referenceFor(map, '2026-12-03').previous.venta, 1630);
  assert.equal(referenceFor(map, '2026-12-04').same, null);
});

test('alerta tc-distinto: media, con cuántos y link a la pestaña', async () => {
  const { tcAlerts } = await import('../src/control-tc.mjs');
  assert.deepEqual(tcAlerts(checkExchangeRates([row({})], { rates })), []);
  const [alert] = tcAlerts(checkExchangeRates([row({ tipo: 'LP', numero: '0001-00001209', tc: '1615' })], { rates }));
  assert.equal(alert.type, 'tc-distinto');
  assert.equal(alert.severity, 'media');
  assert.match(alert.title, /1 comprobante con tipo de cambio distinto \(1 LP\)/);
  assert.deepEqual(alert.link, { view: 'facturacion', tab: 'Control de tipo de cambio' });
});

test('dollarRange: valida el rango y lee recibos.tipo_cambio', async () => {
  const { dollarRange } = await import('../lib/bna-dollar.mjs');
  assert.equal((await dollarRange('2026-12-05', '2026-12-01', {})).status, 400);
  assert.equal((await dollarRange('2026-01-01', '2026-12-01', {})).status, 400);
  let asked = '';
  const http = async (url) => { asked = url; return { ok: true, json: async () => [{ fecha: '2026-12-01', compra: '1568.0000', venta: '1618.0000' }] }; };
  const out = await dollarRange('2026-11-01', '2026-12-01', { SUPABASE_URL: 'https://x', SUPABASE_SERVICE_ROLE_KEY: 'k' }, http);
  assert.equal(out.status, 200);
  assert.deepEqual(out.body.rates, [{ fecha: '2026-12-01', compra: 1568, venta: 1618 }]);
  assert.match(asked, /fuente=eq\.BNA_BILLETE&fecha=gte\.2026-11-01&fecha=lte\.2026-12-01/);
});
