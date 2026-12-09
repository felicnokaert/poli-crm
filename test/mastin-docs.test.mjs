import test from 'node:test';
import assert from 'node:assert/strict';
import { remitoDesdeFactura, lpDesdeFacturas, caiVigente, renglonesFactura } from '../src/mastin-docs.mjs';
import { remitoPdf, lpPdf } from '../src/mastin-docs-pdf.mjs';

const items = [{ codigo: 'SP-618', nombre: '618 SP', cantidad: 2200, neto: 10296 }, { codigo: 'ISOPM', nombre: 'ISO PM', cantidad: 2500, neto: 10575 }, { codigo: 'IMPINTERNO', nombre: 'IMPUESTO INTERNO', cantidad: 1, neto: 5 }];

test('renglones: sin impuesto interno, ISO PM unificado y precio por kilo', () => {
  const r = renglonesFactura(items);
  assert.equal(r.length, 2);
  assert.deepEqual(r.map((x) => [x.codigo, x.cantidad, x.precio]), [['SP-618', 2200, 4.68], ['ISOPMTAM', 2500, 4.23]]);
});

test('LP como la 1208 (04/12): 618 SP a 4,68 rinde 3,80 → comisión 1.936; ISO a 4,23 rinde 3,40 → 2.075', () => {
  // 9/12: la factura de Contabilium dice 1.630 (billete); la LP va al dólar DIVISA BNA del 02/12 (1.615), como la planilla.
  const divisas = [{ fecha: '2026-12-01', venta: 1612 }, { fecha: '2026-12-02', venta: 1615 }];
  const { doc, avisos } = lpDesdeFacturas([{ numero: '0003-1', fecha: '2026-12-02', cliente: 'INDUSTRIA ALIMENTICIA FR', cuit: '30717167496', tc: 1630, items }], { divisas });
  assert.deepEqual(avisos, []);
  const [a, b] = doc.bloques[0].filas;
  assert.equal(a.comision, 1936); assert.equal(a.neto, 8360);
  assert.equal(b.comision, 2075); assert.equal(b.neto, 8500);
  assert.equal(doc.bloques[0].tc, 1615); assert.equal(doc.bloques[0].tcFuente, 'divisa'); assert.equal(doc.bloques[0].tcFactura, 1630);
  assert.equal(doc.bloques[0].tcDivisaTexto, 'Divisa BNA del 02/12');
  assert.equal(doc.bloques[0].ventaArs, 33706665); // igual que la planilla LP 1208 (20.871 USD × 1.615)
  assert.equal(doc.bloques[0].comisionArs, 6477765); assert.equal(doc.bloques[0].netoArs, 27228900);
});

test('LP: día sin divisa guardada usa el anterior y lo dice; sin ninguno pide escribirlo (no usa el billete de la factura)', () => {
  const f = { numero: '0003-9', fecha: '2026-12-03', cliente: 'X', tc: 1645, items };
  const anterior = lpDesdeFacturas([f], { divisas: [{ fecha: '2026-12-02', venta: 1615 }] });
  assert.equal(anterior.doc.bloques[0].tc, 1615);
  assert.match(anterior.avisos.join(), /Divisa BNA del 02\/12 \(no hay dato del 03\/12/);
  const nada = lpDesdeFacturas([f]);
  assert.equal(nada.doc.bloques[0].tc, 0); assert.equal(nada.doc.bloques[0].ventaArs, null);
  assert.match(nada.avisos.join(), /Falta el dólar divisa BNA del 03\/12\/26/);
  const mano = lpDesdeFacturas([f], { tcs: { '0003-9': 1617 } });
  assert.equal(mano.doc.bloques[0].tc, 1617); assert.equal(mano.doc.bloques[0].tcFuente, 'manual');
});

test('producto sin precio de rendición avisa y no inventa', () => {
  const { avisos, doc } = lpDesdeFacturas([{ numero: '0003-2', tc: 1600, items: [{ codigo: 'POLIOL-NUEVO', nombre: 'Poliol nuevo', cantidad: 400, neto: 2000 }] }]);
  assert.match(avisos.join(' '), /Sin precio de rendición/);
  assert.equal(doc.bloques[0].filas[0].neto, null);
});

test('remito: datos del cliente, VPS en pesos y avisos de lo que falta', () => {
  const { doc, avisos } = remitoDesdeFactura({ numero: '0003-00001873', fecha: '2026-12-04', cliente: 'ARAUJO', neto: 100, tc: 1645 }, items, { cuit: '20177185737', ciudad: 'SIN IDENTIFICAR', provincia: 'San Juan', raw: { Domicilio: 'SANTA FE 772', CondicionIva: 'RI' } });
  assert.equal(doc.cuit, '20-17718573-7');
  assert.equal(doc.ubicacion, 'San Juan');
  assert.equal(doc.vps, 164500);
  assert.equal(doc.cantidadTotal, 4700);
  assert.ok(avisos.some((a) => /número/.test(a)) && avisos.some((a) => /transporte/.test(a)));
});

test('CAI: vencido o por vencer', () => {
  assert.equal(caiVigente(null).ok, false);
  assert.equal(caiVigente({ vence: '2026-01-01' }, '2026-12-09').ok, false);
  assert.match(caiVigente({ vence: '2026-12-20' }, '2026-12-09').motivo, /11 días/);
});

test('los PDF se arman', async () => {
  const { doc } = remitoDesdeFactura({ numero: 'x', total: 1, tc: 1 }, items, {}, { numero: '0002-1', transporte: 'TNG' });
  const a = await remitoPdf(doc);
  const b = await lpPdf(lpDesdeFacturas([{ numero: 'x', tc: 1, items }]).doc);
  assert.equal(String.fromCharCode(...a.slice(0, 4)), '%PDF');
  assert.equal(String.fromCharCode(...b.slice(0, 4)), '%PDF');
});

test('remito de 2 comprobantes del mismo cliente suma kilos y VPS = neto × dólar de cada uno (planilla remito 1459)', async () => {
  const { remitoDesdeFacturas, siguienteNumero } = await import('../src/mastin-docs.mjs');
  const a = { numero: '0003-00001873', cliente: 'ELIO OSVALDO ARAUJO', neto: 2319, tc: 1645, items: [{ codigo: 'SP-618', cantidad: 220, neto: 1144 }, { codigo: 'ISOPM', cantidad: 250, neto: 1175 }] };
  assert.equal(remitoDesdeFacturas([a], {}).doc.vps, 3814755);
  const b = { ...a, numero: 'COT 0005-1', tc: 1600 };
  const { doc } = remitoDesdeFacturas([a, b], {}, { numero: '0002-00001461', transporte: 'Conte' });
  assert.equal(doc.cantidadTotal, 940);
  assert.equal(doc.vps, 3814755 + 2319 * 1600);
  assert.match(remitoDesdeFacturas([a, { ...a, cliente: 'OTRO' }], {}).avisos.join(), /clientes distintos/);
  assert.equal(siguienteNumero('0002-00001460'), '0002-00001461');
  assert.equal(siguienteNumero('1460'), '0002-00001461');
});

test('LP: precios de rendición de la planilla (PF-426 a 3,00; 616 SPB a 4,00) y máximo 5 clientes', async () => {
  const { lpDesdeFacturas } = await import('../src/mastin-docs.mjs');
  const f = (n) => ({ numero: `0003-${n}`, cuit: `2000000000${n}`, tc: 1600, items: [{ codigo: 'PF-426', cantidad: 400, neto: 2000 }] });
  const { doc, avisos } = lpDesdeFacturas([f(1)], { tcs: { '0003-1': 1600 } });
  assert.equal(doc.bloques[0].filas[0].neto, 1200);
  assert.deepEqual(avisos, []);
  assert.match(lpDesdeFacturas([1, 2, 3, 4, 5, 6].map(f)).avisos.join(), /hasta 5/);
});
