import test from 'node:test';
import assert from 'node:assert/strict';
import { withContabiliumRubros, catalogIndex, classify } from '../src/product-ranking.mjs';
import { rubroOfConcept, costFromConcept } from '../lib/contabilium.mjs';
import { tablaStock } from '../src/gerencia-model.mjs';

test('rubro de la ficha de Contabilium: se guarda y el ranking lo usa si la factura no lo trae', () => {
  assert.deepEqual(rubroOfConcept({ IdRubro: 'Isocianatos', IdSubrubro: 'Tambores' }), { rubro: 'Isocianatos', subrubro: 'Tambores' });
  assert.deepEqual(rubroOfConcept({}), {});
  const cost = costFromConcept({ Codigo: 'isopmtam', CostoInterno: 3.4, IDMoneda: 12756, IdRubro: 'Isocianatos' }, 'POLIPLAST');
  assert.equal(cost.detail.rubro, 'Isocianatos');
  const catalog = withContabiliumRubros([{ sku: 'KT-1', family: 'Kits' }], [
    { sku: 'ISOPMTAM', detail: { rubro: 'Isocianatos', subrubro: 'Tambores' } },
    { sku: '770IR', detail: { rubro: '12345' } }, // un id numérico no se muestra
    { sku: 'KT-1', detail: { rubro: 'Otro' } }, // el catálogo del cotizador manda
  ]);
  const index = catalogIndex(catalog);
  assert.equal(classify({ codigo: 'ISOPMTAM' }, index).rubro, 'Isocianatos');
  assert.equal(classify({ codigo: '770IR' }, index).rubro, 'Sin rubro');
  assert.equal(classify({ codigo: 'KT-1' }, index).rubro, 'Kits');
});

test('Stock de Gerencia: quién contó y cuándo (lo más nuevo del depósito)', () => {
  const [row] = tablaStock({ tambores: [{ sku: 'ISOPMTAM', nombre: 'Iso', depositos: [
    { deposito: 'Villa Domínico', cantidad: 2, unidad: 'tambores', at: '2026-12-01T10:00:00Z', por: 'Juan M.' },
    { deposito: 'Villa Domínico', cantidad: 1, unidad: 'tambores', at: '2026-12-03T10:00:00Z', por: 'Neyen' },
  ] }] });
  assert.equal(row.vd.cantidad, 3);
  assert.equal(row.vd.por, 'Neyen');
  assert.equal(row.vd.at, '2026-12-03T10:00:00Z');
});
