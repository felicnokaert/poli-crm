import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CAJAS_FIJAS, grupoDe, paraRevisar, pendienteMastin, pendientePromo, pendienteSercob, tesoreriaHoy } from '../src/tesoreria.mjs';
import { CAJAS_MOSTRADOR } from '../src/mostrador.mjs';

const today = '2026-12-05';

test('tesorería: las cajas de Mostrador se llaman igual que en Mostrador', () => {
  const mdp = CAJAS_FIJAS.filter((f) => f.grupo === 'mostrador');
  assert.deepEqual(mdp.map((f) => [f.moneda, f.nombre]), [['ARS', CAJAS_MOSTRADOR.ARS], ['USD', CAJAS_MOSTRADOR.USD]]);
});

test('tesorería: grupo de cada caja', () => {
  assert.equal(grupoDe({ nombre: 'MAS TIN', moneda: 'ARS' }), 'mastin');
  assert.equal(grupoDe({ nombre: 'Galicia', empresa: 'MASTIN', tipo: 'banco' }), 'mastin');
  assert.equal(grupoDe({ nombre: 'Sercob', moneda: 'ARS' }), 'sercob');
  assert.equal(grupoDe({ nombre: 'Cuenta promo', empresa: 'POLIOCHO' }), 'promo');
  assert.equal(grupoDe({ nombre: 'Caja Resinplast MdP (dólares)', moneda: 'USD' }), 'mostrador');
  assert.equal(grupoDe({ nombre: 'Santander', empresa: 'POLIPLAST', tipo: 'banco' }), 'bancos');
  assert.equal(grupoDe({ nombre: 'Caja chica VD', empresa: 'POLIPLAST', tipo: 'caja' }), 'empresas');
});

test('tesorería sin cajas: todas las fijas aparecen como «falta crear», disponible en cero y bancos visibles', () => {
  const t = tesoreriaHoy({ today });
  assert.equal(t.hayCajas, false);
  assert.deepEqual([t.disponible.ARS, t.disponible.USD, t.disponible.usdEq], [0, 0, null]);
  const faltan = t.grupos.flatMap((g) => g.cajas).filter((c) => c.falta).map((c) => `${c.nombre}|${c.moneda}`);
  assert.equal(faltan.length, CAJAS_FIJAS.length);
  assert.ok(faltan.includes('Caja Resinplast MdP (dólares)|USD'));
  assert.ok(t.grupos.some((g) => g.id === 'bancos'));
  assert.ok(t.revisar.some((item) => /Falta crear 5 cajas/.test(item.texto)));
});

test('tesorería: pesos y dólares separados, disponible sin terceros ni promo, todo en dólares aparte al BNA', () => {
  const cajas = [
    { id: 'a', nombre: 'Caja Resinplast MdP (pesos)', moneda: 'ARS', empresa: 'POLIPLAST', tipo: 'caja', saldo: 100000 },
    { id: 'b', nombre: 'Caja Resinplast MdP (dólares)', moneda: 'USD', empresa: 'POLIPLAST', tipo: 'caja', saldo: 50 },
    { id: 'c', nombre: 'Galicia', moneda: 'ARS', empresa: 'POLIPLAST', tipo: 'banco', saldo: 200000 },
    { id: 'd', nombre: 'MAS TIN', moneda: 'ARS', empresa: 'MASTIN', tipo: 'caja', saldo: 999999 },
    { id: 'e', nombre: 'SERCOB', moneda: 'ARS', empresa: 'SERCOB', tipo: 'caja', saldo: 888 },
    { id: 'f', nombre: 'Cuenta promo', moneda: 'ARS', empresa: 'POLIOCHO', tipo: 'caja', saldo: 777 },
  ];
  const t = tesoreriaHoy({ cajas, bna: 1500, today });
  assert.equal(t.disponible.ARS, 300000);
  assert.equal(t.disponible.USD, 50);
  assert.equal(t.disponible.usdEq, 250);
  const g = Object.fromEntries(t.grupos.map((x) => [x.id, x]));
  assert.deepEqual(g.mostrador.total, { ARS: 100000, USD: 50 });
  assert.equal(g.mastin.total.ARS, 999999);
  assert.ok(!t.grupos.flatMap((x) => x.cajas).some((c) => c.falta), 'no faltan cajas fijas');
});

test('tesorería: últimos 5 movimientos por caja, el más nuevo primero', () => {
  const cajas = [{ id: 'a', nombre: 'Caja chica', moneda: 'ARS', empresa: 'POLIPLAST', tipo: 'caja', saldo: 10 }];
  const movimientos = Array.from({ length: 7 }, (_, i) => ({ caja_id: 'a', fecha: `2026-12-0${i + 1}`, importe: i + 1, concepto: 'cobro' }));
  const caja = tesoreriaHoy({ cajas, movimientos, today }).grupos.find((g) => g.id === 'empresas').cajas[0];
  assert.equal(caja.ultimos.length, 5);
  assert.equal(caja.ultimos[0].fecha, '2026-12-07');
});

test('SERCOB: espera aviso, no imputado y efectivo que falta traer', () => {
  const pagos = [
    { id: 1, fecha_operacion: '2026-11-20', importe: 1000, moneda: 'ARS', sercob_estado: null, sercob_pagado: 0 },
    { id: 2, fecha_operacion: '2026-12-01', importe: 500, moneda: 'ARS', sercob_estado: 'esperando', sercob_pagado: 500 },
    { id: 3, fecha_operacion: '2026-12-02', importe: 300, moneda: 'ARS', sercob_estado: 'no_imputado', sercob_pagado: 100 },
    { id: 4, fecha_operacion: '2026-12-03', importe: 700, moneda: 'ARS', sercob_estado: 'imputado', sercob_pagado: 700 },
  ];
  const s = pendienteSercob(pagos, today);
  assert.equal(s.esperando, 2);
  assert.equal(s.esperandoMonto, 1500);
  assert.equal(s.masViejoDias, 15);
  assert.equal(s.noImputado, 1);
  assert.equal(s.faltaTraer, 1200);
});

test('MAS TIN y cuenta promo: sin liquidar y COT cobradas', () => {
  const m = pendienteMastin([{ importe: 100, moneda: 'ARS' }, { importe: 5, moneda: 'USD', importe_ars: 7500 }, { importe: 50, moneda: 'ARS', tercero_liquidacion_id: 'x' }]);
  assert.deepEqual(m, { sinLiquidar: 2, sinLiquidarMonto: 7600, sinMigracion: false });
  assert.equal(pendienteMastin([{ importe: 1 }], { sinMigracion: true }).sinLiquidar, 0);
  assert.deepEqual(pendientePromo({ cantidad: 3, total: 1000, saldo: 400 }), { cantidad: 3, total: 1000, cobradas: 600, sinCobrar: 400, aMastin: null });
  assert.equal(pendientePromo(null), null);
});

test('Para revisar hoy: cheques vencidos y por vencer, SERCOB, diferencias de cierre y caja en negativo, lo grave primero', () => {
  const cajas = [{ id: 'a', nombre: 'Caja chica', moneda: 'ARS', saldo: -20 }];
  const items = paraRevisar({
    cajas,
    cheques: [
      { estado: 'en_cartera', fecha_pago: '2026-12-01', importe: 100 },
      { estado: 'en_cartera', fecha_pago: '2026-12-09', importe: 200 },
      { estado: 'en_cartera', fecha_pago: '2026-12-30', importe: 300 },
      { estado: 'depositado', fecha_pago: '2026-12-01', importe: 400 },
    ],
    pend: { sercob: { esperando: 1, esperandoMonto: 50, masViejoDias: 10, noImputado: 0 } },
    cierres: [{ caja_id: 'a', fecha: '2026-12-04', diferencia: -15 }, { caja_id: 'a', fecha: '2026-12-03', diferencia: 0 }],
    today,
  });
  assert.deepEqual(items.map((i) => i.tono), ['bad', 'bad', 'warn', 'warn', 'warn']);
  assert.match(items[0].texto, /ya venció/);
  assert.equal(items[0].monto, 100);
  assert.ok(items.some((i) => /vence en los próximos 7 días/.test(i.texto) && i.monto === 200));
  assert.ok(items.some((i) => /Diferencia en el cierre de Caja chica del 04\/12/.test(i.texto)));
  assert.ok(items.some((i) => /SERCOB espera/.test(i.texto) && i.tab === 'terceros'));
});

test('Gerencia → Tesorería ya no le habla de PoliRecibos al usuario', () => {
  const src = readFileSync(new URL('../src/GerenciaAdmin.jsx', import.meta.url), 'utf8');
  const visibles = src.split('\n').filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line));
  assert.ok(!visibles.some((line) => /PoliRecibos/.test(line)), 'sin «PoliRecibos» en textos');
  assert.ok(!src.includes('todavía no tiene cuentas ni cajas cargadas'));
  assert.ok(src.includes('Bancos: próximamente en modo lectura (extracto).'));
});

test('migración de cajas de Tesorería: idempotente por nombre y moneda', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261205_tesoreria_cajas.sql', import.meta.url), 'utf8');
  for (const f of CAJAS_FIJAS) assert.ok(sql.includes(`('${f.nombre}', '${f.moneda}'`), f.nombre);
  assert.match(sql, /where not exists[\s\S]*lower\(c\.nombre\) = lower\(t\.nombre\) and c\.moneda = t\.moneda/);
  assert.ok(!/\b(delete|drop|truncate|update)\b/i.test(sql.replace(/--.*$/gm, '')));
});

test('QA 7/12: un cobro de MAS TIN sin importe no borra lo sumado antes', () => {
  const m = pendienteMastin([{ importe: 100, moneda: 'ARS' }, { moneda: 'USD', importe_ars: null }, { importe: 50, moneda: 'ARS' }]);
  assert.equal(m.sinLiquidar, 3);
  assert.equal(m.sinLiquidarMonto, 150);
});
