// 07/12: impuestos de cada costo (costo real vs crédito fiscal) y costo de importación.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  costSummary, docKindFor, docTaxesFromReading, gastoImpuestos, gastoTaxes, hasTaxInfo, ivaFromTotal, ivaKey, ivaRate,
  lineSnapshots, looksImported, netFromTotal, normalizeDocTaxes, normalizeLineTaxes, prorate, toDocCurrency, totalFromNet,
} from '../src/cost-taxes.mjs';

const close = (a, b, eps = 0.01) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

test('alícuotas: lee 21, 10,5, 27, 0,21, exento y sin IVA', () => {
  assert.equal(ivaKey('21 %'), '21');
  assert.equal(ivaKey('10,5'), '10.5');
  assert.equal(ivaKey(0.105), '10.5');
  assert.equal(ivaKey(27), '27');
  assert.equal(ivaKey('Exento'), 'exento');
  assert.equal(ivaKey('sin IVA'), '0');
  assert.equal(ivaKey('19'), '', 'una alícuota rara no se inventa');
  assert.equal(ivaRate(''), 0.21, 'sin dato se asume 21 %');
  assert.equal(ivaRate('exento'), 0);
});

test('neto ↔ total en los dos sentidos (con impuesto interno)', () => {
  assert.equal(totalFromNet(100, '21'), 121);
  assert.equal(netFromTotal(121, '21'), 100);
  assert.equal(netFromTotal('1.105,00', '10.5'), 1000);
  assert.equal(totalFromNet(100, '21', 8), 129);
  assert.equal(netFromTotal(129, '21', 8), 100);
  assert.equal(netFromTotal('', '21'), null);
});

test('renglón local con factura A: el IVA es crédito, el impuesto interno es costo', () => {
  const s = costSummary([{ id: 'a', quantity: 10, unit_cost: 100, taxes: { iva: '21', imp_interno: 5 } }], { letra: 'A' }, { currency: 'ARS' });
  const line = s.lines[0];
  assert.equal(line.costoRealUnit, 105);
  assert.equal(line.creditoUnit, 21);
  assert.equal(line.totalUnit, 126);
  assert.equal(s.totals.costoReal, 1050);
  assert.equal(s.totals.creditoFiscal, 210);
  assert.equal(s.totals.totalDocumento, 1260);
});

test('factura B/C o sin crédito fiscal: el IVA pasa a ser costo', () => {
  const s = costSummary([{ id: 'a', quantity: 1, unit_cost: 100, taxes: { iva: '21' } }], { letra: 'B' }, { currency: 'ARS' });
  assert.equal(s.creditoFiscal, false);
  assert.equal(s.lines[0].costoRealUnit, 121);
  assert.equal(s.lines[0].creditoUnit, 0);
  const forced = costSummary([{ id: 'a', quantity: 1, unit_cost: 100 }], { letra: 'B', credito_fiscal: true }, { currency: 'ARS' });
  assert.ok(forced.warnings.some((w) => /Factura B/.test(w)), 'avisa para confirmar con el contador');
});

test('percepciones son crédito, retenciones no cambian el costo y bajan lo que se le paga al proveedor', () => {
  const items = [{ id: 'a', quantity: 2, unit_cost: 100 }, { id: 'b', quantity: 1, unit_cost: 200 }];
  const s = costSummary(items, { letra: 'A', extras: [{ kind: 'percepcion_iibb', amount: 12 }, { kind: 'percepcion_iva', amount: 12 }, { kind: 'retencion', amount: 30 }] }, { currency: 'ARS' });
  assert.equal(s.totals.percepciones, 24);
  assert.equal(s.totals.retenciones, 30);
  assert.equal(s.totals.costoReal, 400);
  assert.equal(s.totals.creditoFiscal, 84 + 24);
  assert.equal(s.totals.totalDocumento, 400 + 84 + 24);
  assert.equal(s.totals.aPagarProveedor, 400 + 84 + 24 - 30);
  close(s.lines[0].creditoUnit, 21 + 6); // 12 de percepciones repartidas por valor: 6 por unidad
});

test('flete del proveedor: costo repartido por valor', () => {
  const s = costSummary([{ id: 'a', quantity: 1, unit_cost: 300 }, { id: 'b', quantity: 1, unit_cost: 100 }], { letra: 'A', extras: [{ kind: 'flete', amount: 40 }] }, { currency: 'ARS' });
  assert.equal(s.lines[0].costoRealUnit, 330);
  assert.equal(s.lines[1].costoRealUnit, 110);
  assert.equal(s.totals.otrosCostos, 40);
});

test('importación: landed cost por valor y por peso, IVA de aduana como crédito, sin mezclar monedas sin TC', () => {
  const items = [
    { id: 'p', sku: 'POL-220KG', name: 'Poliol 220 KG', quantity: 2, unit_cost: 1000 },
    { id: 'i', sku: 'ISO-250KG', name: 'Iso 250 KG', quantity: 2, unit_cost: 1500 },
  ];
  const doc = { importacion: { activo: true, tc: 1000, prorrateo: 'valor', conceptos: [
    { kind: 'flete_internacional', amount: 500, currency: 'USD' },
    { kind: 'derechos', amount: 500000, currency: 'ARS' },
    { kind: 'iva_aduana', amount: 1100, currency: 'USD' },
  ] } };
  const s = costSummary(items, doc, { currency: 'USD' });
  assert.equal(s.imported, true);
  assert.equal(s.totals.fob, 5000);
  assert.equal(s.totals.importCost, 1000); // 500 USD + 500.000 ARS / 1000
  assert.equal(s.totals.importCredit, 1100);
  assert.equal(s.totals.costoReal, 6000);
  close(s.lines[0].importCost, 200); // 2000 de 5000 = 40 % → 400 / 2 unidades
  close(s.lines[1].importCost, 300);
  assert.equal(s.lines[0].ivaUnit, 0, 'en importación el IVA va en aduana, no en el renglón');

  const byWeight = costSummary(items, { importacion: { ...doc.importacion, prorrateo: 'peso' } }, { currency: 'USD' });
  // 440 kg contra 500 kg: 1000 × 440/940 = 468,09 → 234,04 por tambor
  close(byWeight.lines[0].importCost, 234.04);
  assert.equal(byWeight.prorrateo, 'peso');

  const noTc = costSummary(items, { importacion: { activo: true, conceptos: [{ kind: 'derechos', amount: 1000, currency: 'ARS' }] } }, { currency: 'USD' });
  assert.equal(noTc.totals.importCost, 0, 'pesos sin TC no se suman a una orden en dólares');
  assert.ok(noTc.warnings.some((w) => /tipo de cambio/.test(w)));
});

test('prorrateo por peso sin peso conocido: cae a valor y avisa', () => {
  const r = prorate(100, [{ quantity: 1, unit_cost: 10, name: 'Algo' }, { quantity: 1, unit_cost: 30, name: 'Otro' }], 'peso');
  assert.equal(r.used, 'valor');
  assert.equal(r.fallback, true);
  assert.deepEqual(r.shares, [25, 75]);
  const s = costSummary([{ id: 'x', quantity: 1, unit_cost: 10 }], { importacion: { activo: true, prorrateo: 'peso', conceptos: [{ kind: 'seguro', amount: 5 }] } }, { currency: 'USD' });
  assert.ok(s.warnings.some((w) => /peso/.test(w)));
});

test('conversión de monedas', () => {
  assert.equal(toDocCurrency(1000, 'ARS', 'ARS', 0), 1000);
  assert.equal(toDocCurrency(1000, 'ARS', 'USD', 1000), 1);
  assert.equal(toDocCurrency(2, 'USD', 'ARS', 1000), 2000);
  assert.equal(toDocCurrency(2, 'USD', 'ARS', 0), null);
});

test('normalizar: limpia vacíos, tipos desconocidos y montos en formato argentino', () => {
  assert.deepEqual(normalizeLineTaxes({ iva: '10,5', imp_interno: '', peso_kg: '20' }), { iva: '10.5', peso_kg: 20 });
  const d = normalizeDocTaxes({ letra: 'a', extras: [{ kind: 'percepcion_iibb', amount: '1.234,50' }, { kind: 'cualquiera', amount: 5 }, { kind: 'flete', amount: 0 }] });
  assert.equal(d.letra, 'A');
  assert.equal(d.credito_fiscal, true);
  assert.deepEqual(d.extras, [{ kind: 'percepcion_iibb', amount: 1234.5 }]);
  assert.equal(normalizeDocTaxes({ letra: 'C' }).credito_fiscal, false);
});

test('snapshots para la base y si hay algo cargado', () => {
  const items = [{ id: 'a', quantity: 1, unit_cost: 100, taxes: { imp_interno: 10 } }, { id: 'b', quantity: 1, unit_cost: null }];
  const snaps = lineSnapshots(items, { letra: 'A' }, { currency: 'ARS' });
  assert.deepEqual(snaps.get('a'), { costo_real_unit: 110, neto_ref: 100 });
  assert.deepEqual(snaps.get('b'), {});
  assert.equal(hasTaxInfo([{ taxes: {} }], null), false);
  assert.equal(hasTaxInfo([{ taxes: { iva: '21' } }], null), true);
  assert.equal(hasTaxInfo([], { importacion: { activo: true } }), true);
});

test('¿parece importación?', () => {
  assert.equal(looksImported({ currency: 'USD' }), true);
  assert.equal(looksImported({ currency: 'ARS', origin: 'Ningbo, China' }), true);
  assert.equal(looksImported({ currency: 'ARS', origin: 'Avellaneda' }), false);
});

test('lo que leyó la IA → impuestos del comprobante', () => {
  assert.equal(docKindFor('Percepción IIBB ARBA'), 'percepcion_iibb');
  assert.equal(docKindFor('Percepción IVA RG 2408'), 'percepcion_iva');
  assert.equal(docKindFor('Impuestos internos'), 'impuesto_interno');
  assert.equal(docKindFor('Retención Ganancias'), 'retencion');
  const d = docTaxesFromReading({ letter: 'A', taxes: { percepciones: [{ tipo: 'IIBB CABA', importe: 50 }], retenciones: [], otros: [{ concepto: 'Flete', importe: 100 }] }, import: { flete: 300, derechos: '1.000,00', tipo_cambio: 1000 } });
  assert.equal(d.letra, 'A');
  assert.deepEqual(d.extras.map((row) => row.kind), ['percepcion_iibb', 'flete']);
  assert.equal(d.importacion.activo, true);
  assert.equal(d.importacion.tc, 1000);
  assert.deepEqual(d.importacion.conceptos.map((row) => row.kind), ['flete_internacional', 'derechos']);
  assert.equal(docTaxesFromReading({}).importacion.activo, false);
});

test('gastos: sin impuestos se comporta como antes; con impuestos separa costo real y crédito', () => {
  const old = gastoTaxes({ total: 121, iva: 21 });
  assert.equal(old.costoReal, 100);
  assert.equal(old.conImpuestos, false);
  const withPerc = gastoTaxes({ total: 130, iva: 21, impuestos: { iva: '21', credito_fiscal: true, percepciones: [{ kind: 'percepcion_iibb', amount: 9 }] } });
  assert.equal(withPerc.credito, 30);
  assert.equal(withPerc.costoReal, 100);
  const ticket = gastoTaxes({ total: 121, iva: 21, impuestos: { credito_fiscal: false } });
  assert.equal(ticket.costoReal, 121, 'ticket o factura B: el IVA es costo');
  assert.equal(ivaFromTotal(121, '21'), 21);
  assert.equal(ivaFromTotal('110,50', '10.5'), 10.5);
  assert.equal(gastoImpuestos({}), null, 'sin nada propio no se guarda');
  assert.deepEqual(gastoImpuestos({ iva_alicuota: '10.5', percepcion_iibb: '5', credito_fiscal: false }), { iva: '10.5', credito_fiscal: false, percepciones: [{ kind: 'percepcion_iibb', amount: 5 }] });
});
