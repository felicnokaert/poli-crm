// 9/12 (Felipe): espuma como servicio, por volumen, y carrozados con la lista de precios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG, mergeConfig } from '../src/produccion.mjs';
import { carrozadoPrecio, espumaVolumen, mergeObraPrecios } from '../src/obra-precios.mjs';
import { obraLines, obraMaterials, obraScope, obraTotals, obraWhatsapp } from '../src/obra-quote.mjs';

test('carrozado: lista de Felipe (finales con IVA) y Sprinter por largo', () => {
  assert.equal(carrozadoPrecio({ vehiculo: 'kangoo' }).precio, 2989);
  assert.equal(carrozadoPrecio({ vehiculo: 'berlingo-nueva' }).precio, 3580);
  assert.equal(carrozadoPrecio({ vehiculo: 'jumper' }).precio, 4089);
  assert.equal(carrozadoPrecio({ vehiculo: 'vito' }).precio, 4719);
  assert.equal(carrozadoPrecio({ vehiculo: 'hiace' }).precio, 5840);
  assert.equal(carrozadoPrecio({ vehiculo: 'largo', largo: 2.5 }).precio, 5349);
  assert.equal(carrozadoPrecio({ vehiculo: 'largo', largo: 2.6 }).precio, 6769);
  assert.equal(carrozadoPrecio({ vehiculo: 'largo', largo: '4,2' }).precio, 8509);
  assert.equal(carrozadoPrecio({ vehiculo: 'largo', largo: 4.7 }).estimado, false);
  // Más largo que la lista: regla de tres con el último tramo (9545 × 5 / 4,7), estimado.
  const largo = carrozadoPrecio({ vehiculo: 'largo', largo: 5 });
  assert.equal(largo.precio, 10154);
  assert.equal(largo.estimado, true);
  assert.ok(carrozadoPrecio({ vehiculo: 'largo' }).error);
  // Otra caja: regla de tres con el tramo que la contiene (5349 × 2 / 2,5) o, con precio por m², por m² de caja.
  assert.equal(carrozadoPrecio({ vehiculo: 'otro', largo: 2 }).precio, 4279);
  const m2 = carrozadoPrecio({ vehiculo: 'otro', largo: 2, ancho: 1, alto: 1 }, { cajaPrecioM2: 100 });
  assert.equal(m2.precio, 1000); // 2 × (2 + 2 + 1) = 10 m²
});

test('carrozado de lista: total con IVA = lista; puertas y congelado aparte', () => {
  const config = mergeConfig(null);
  const calc = obraMaterials('carrozado', { modoCarrozado: 'lista', vehiculoLista: 'kangoo', frio: 'congelado', puertasGalvanizado: 1 }, { config });
  const lines = obraLines(calc);
  assert.equal(lines.length, 2); // 10/12: congelado = carrozado + puerta hermética, sin adicional aparte
  assert.match(lines[1].name, /herraje galvanizado y módulo de cierre hermético/);
  const totals = obraTotals(lines, { margenPct: 30 });
  assert.equal(Math.round(totals.gross), 2989 + 770);
  assert.equal(totals.sinPrecio, 0);
  // Sin puertas avisa que en congelado se cobra la puerta.
  const sinPuerta = obraMaterials('carrozado', { modoCarrozado: 'lista', vehiculoLista: 'kangoo', frio: 'congelado' }, { config });
  assert.equal(obraLines(sinPuerta).length, 1);
  assert.ok(sinPuerta.warnings.some((text) => /cierre hermético/.test(text)));
  assert.ok(!calc.warnings.some((text) => /hasta que Felipe confirme/.test(text))); // 11/12: la hermética = herraje de la hoja
  assert.equal(calc.plan.tamano, 'chico');
  // Si se carga otro adicional en Producción, se suma.
  const withExtra = mergeConfig({ obra: { congeladoAdicional: 500 } });
  const calc2 = obraMaterials('carrozado', { modoCarrozado: 'lista', vehiculoLista: 'hiace', frio: 'congelado', puertasInoxidable: 2 }, { config: withExtra });
  assert.equal(Math.round(obraTotals(obraLines(calc2)).gross), 5840 + 2400 + 500);
});

test('espuma como servicio: m² × USD 13 + desarrollo + grupo electrógeno + traslado, sin códigos', () => {
  const calc = obraMaterials('espuma', { m2: 80, desarrolloPct: 10, trifasica: 'no', grupoMonto: 150, trasladoMonto: 80, trasladoMoneda: 'USD' }, { config: DEFAULT_CONFIG });
  const lines = obraLines(calc);
  assert.deepEqual(lines.map((line) => [line.kind, line.quantity, line.base]), [['servicio', 80, 13], ['servicio', 8, 13], ['otros', 1, 150], ['traslado', 1, 80]]);
  const totals = obraTotals(lines);
  assert.equal(totals.net, 1040 + 104 + 150 + 80);
  const text = obraWhatsapp({ client: 'X', tipo: 'espuma', lines, totals, scope: obraScope({ tipo: 'espuma', input: { m2: 80 } }) });
  assert.ok(!/618|SP-618|poliol|isocianato/i.test(text));
  assert.match(text, /Espuma de poliuretano proyectada/);
});

test('espuma por volumen: m³ directo o m² × espesor; servicio por m³ y material por densidad', () => {
  assert.equal(espumaVolumen({ m3: 12 }), 12);
  assert.equal(espumaVolumen({ m2: 100, espesorMm: 50 }), 5);
  const config = mergeConfig({ obra: { espumaPrecioM3: 300 } });
  const servicio = obraMaterials('espuma', { medida: 'volumen', m2: 100, espesorMm: 50 }, { config });
  assert.deepEqual(obraLines(servicio).slice(0, 1).map((line) => [line.unit, line.quantity, line.base]), [['m³', 5, 300]]);
  const material = obraMaterials('espuma', { modoEspuma: 'material', medida: 'volumen', m3: 10, densidad: 40, desperdicioPct: 0 }, { config });
  // 10 m³ × 40 kg/m³ = 400 kg → 1 sistema cerrado de 470 kg.
  assert.equal(material.materials[0].quantity, 470);
  assert.ok(!/618/.test(material.materials[0].name));
});

test('precios de obra: lo guardado se mezcla con los de fábrica', () => {
  const merged = mergeObraPrecios({ espumaPrecioM2: '14,5', carrozadoLargos: [{ hasta: 3, precio: 7000 }, { hasta: 2.5, precio: 5500 }] });
  assert.equal(merged.espumaPrecioM2, 14.5);
  assert.deepEqual(merged.carrozadoLargos.map((tier) => tier.hasta), [2.5, 3]);
  assert.equal(merged.puertaGalvanizado, 770);
  assert.equal(mergeConfig(null).obra.espumaPrecioM2, 13);
});

test('espuma por m²: USD 13 en 25 mm; con umbral cargado, más m² = USD 12', async () => {
  const { espumaPrecioM2, mergeObraPrecios } = await import('../src/obra-precios.mjs');
  const base = mergeObraPrecios(null);
  assert.equal(base.espumaEspesorBaseMm, 25);
  assert.equal(base.espumaUmbralM2, 100); // Felipe 10/12: más de 100 m²
  assert.equal(espumaPrecioM2(100, base).precio, 13);
  assert.equal(espumaPrecioM2(101, base).precio, 12);
  assert.equal(espumaPrecioM2(500, mergeObraPrecios({ espumaUmbralM2: 0 })).precio, 13); // 0 = no baja
  const conUmbral = mergeObraPrecios({ espumaUmbralM2: 300 });
  assert.equal(espumaPrecioM2(300, conUmbral).precio, 13);
  assert.equal(espumaPrecioM2(301, conUmbral).precio, 12);
  const config = mergeConfig({ obra: { espumaUmbralM2: 300 } });
  const calc = obraMaterials('espuma', { m2: 400, trifasica: 'si' }, { config });
  assert.equal(obraLines(calc)[0].base, 12);
  const sinUmbral = obraMaterials('espuma', { m2: 400, trifasica: 'si' }, { config: mergeConfig({ obra: { espumaUmbralM2: 0 } }) });
  assert.ok(sinUmbral.warnings.some((text) => /a confirmar/.test(text)));
});

test('grupo electrógeno: USD 200 por obra de fábrica y el combustible va aparte (Felipe 11/12)', () => {
  const calc = obraMaterials('espuma', { m2: 50, trifasica: 'no' }, { config: DEFAULT_CONFIG });
  const grupo = obraLines(calc).find((line) => /Grupo electrógeno/.test(line.name));
  assert.equal(grupo.base, 200);
  assert.equal(grupo.currency, 'USD');
  assert.match(grupo.name, /combustible aparte/);
  assert.ok(calc.warnings.some((text) => /combustible/.test(text)));
  assert.ok(obraScope({ tipo: 'espuma', input: { m2: 50, trifasica: 'no' } }).some((text) => /combustible se cobra aparte/.test(text)));
});
