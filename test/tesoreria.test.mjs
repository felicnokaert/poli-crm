import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CAJAS_FIJAS, GRUPOS, TERCEROS_CUENTAS, cuentaMastin, esPromo, promoDentroDeMastin, cuentaSercob, grupoDe, imputacionSercob, paraRevisar, pendientePromo, tesoreriaHoy } from '../src/tesoreria.mjs';
import { comisionVigente, estadoSercob, repartirEntregaSercob } from '../src/cobros-logic.mjs';
import { CAJAS_MOSTRADOR } from '../src/mostrador.mjs';

const today = '2026-12-07';

test('tesorería: las cajas de Mostrador se llaman igual que en Mostrador; SERCOB y MAS TIN no son cajas fijas', () => {
  const mdp = CAJAS_FIJAS.filter((f) => f.grupo === 'mostrador');
  assert.deepEqual(mdp.map((f) => [f.moneda, f.nombre]), [['ARS', CAJAS_MOSTRADOR.ARS], ['USD', CAJAS_MOSTRADOR.USD]]);
  assert.ok(!CAJAS_FIJAS.some((f) => /sercob|mas tin/i.test(f.nombre)));
  assert.deepEqual(TERCEROS_CUENTAS.map((t) => t.id), ['sercob', 'mastin']);
});

test('tesorería: grupo de cada caja', () => {
  assert.equal(grupoDe({ nombre: 'MAS TIN', moneda: 'ARS' }), 'mastin');
  assert.equal(grupoDe({ nombre: 'Galicia', empresa: 'MASTIN', tipo: 'banco' }), 'mastin');
  assert.equal(grupoDe({ nombre: 'Sercob', moneda: 'ARS' }), 'sercob');
  assert.equal(grupoDe({ nombre: 'Cuenta promo', empresa: 'POLIOCHO' }), 'mastin', 'la promo va dentro de MAS TIN');
  assert.equal(grupoDe({ nombre: 'Caja Resinplast MdP (dólares)', moneda: 'USD' }), 'mostrador');
  assert.equal(grupoDe({ nombre: 'Santander', empresa: 'POLIPLAST', tipo: 'banco' }), 'bancos');
  assert.equal(grupoDe({ nombre: 'Caja chica VD', empresa: 'POLIPLAST', tipo: 'caja' }), 'empresas');
});

test('tesorería sin cajas: las 3 fijas por crear, bancos visibles y SERCOB/MAS TIN como cuentas de terceros', () => {
  const t = tesoreriaHoy({ today });
  assert.equal(t.hayCajas, false);
  assert.deepEqual([t.disponible.ARS, t.disponible.USD, t.disponible.usdEq], [0, 0, null]);
  const faltan = [...t.grupos, ...t.terceros].flatMap((g) => g.cajas).filter((c) => c.falta).map((c) => `${c.nombre}|${c.moneda}`);
  assert.deepEqual(faltan.sort(), ['Caja Resinplast MdP (dólares)|USD', 'Caja Resinplast MdP (pesos)|ARS', 'Cuenta promo|ARS']);
  assert.ok(t.grupos.some((g) => g.id === 'bancos'));
  assert.ok(!t.grupos.some((g) => g.id === 'sercob' || g.id === 'mastin'), 'no son grupos de cajas');
  assert.deepEqual(t.terceros.map((x) => x.id), ['sercob', 'mastin']);
  assert.ok(t.revisar.some((item) => /Falta crear 3 cajas/.test(item.texto)));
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
  // una caja vieja de SERCOB o MAS TIN se muestra dentro de su cuenta de tercero, no entre las cajas
  assert.deepEqual(t.terceros.map((x) => x.cajas.map((c) => c.id)), [['e'], ['d', 'f']], 'la cuenta promo va dentro de MAS TIN, al final');
  assert.ok(!t.grupos.flatMap((x) => x.cajas).some((c) => c.falta), 'no faltan cajas fijas');
});

test('tesorería: últimos 5 movimientos por caja, el más nuevo primero', () => {
  const cajas = [{ id: 'a', nombre: 'Caja chica', moneda: 'ARS', empresa: 'POLIPLAST', tipo: 'caja', saldo: 10 }];
  const movimientos = Array.from({ length: 7 }, (_, i) => ({ caja_id: 'a', fecha: `2026-12-0${i + 1}`, importe: i + 1, concepto: 'cobro' }));
  const caja = tesoreriaHoy({ cajas, movimientos, today }).grupos.find((g) => g.id === 'empresas').cajas[0];
  assert.equal(caja.ultimos.length, 5);
  assert.equal(caja.ultimos[0].fecha, '2026-12-07');
});

test('comisión vigente: la última con «desde» ≤ fecha', () => {
  const h = [{ pct: 3, desde: '2026-01-01' }, { pct: 4.5, desde: '2026-11-15' }];
  assert.equal(comisionVigente(h, '2026-11-10'), 3);
  assert.equal(comisionVigente(h, '2026-11-15'), 4.5);
  assert.equal(comisionVigente(h, '2025-12-31'), null);
  assert.equal(comisionVigente([], '2026-12-01'), null);
});

test('SERCOB: el cliente paga 1.000.000, el recibo va por el bruto, SERCOB trae el neto (menos comisión)', () => {
  const e = estadoSercob({ importe: 1000000, sercob_pagado: 0 }, 5);
  assert.deepEqual(e, { importe: 1000000, comision: 50000, neto: 950000, pagado: 0, falta: 950000, estado: 'pendiente' });
  assert.equal(estadoSercob({ importe: 1000000, sercob_pagado: 950000 }, 5).estado, 'pagado', 'traer el neto lo cancela');
  // reparto del efectivo: del cobro más viejo al más nuevo, sobre el neto de cada uno con su comisión vigente
  const h = [{ pct: 10, desde: '2026-01-01' }, { pct: 5, desde: '2026-12-01' }];
  const pagos = [{ id: 'n', fecha_operacion: '2026-12-02', importe: 100 }, { id: 'v', fecha_operacion: '2026-11-01', importe: 100 }];
  const r = repartirEntregaSercob(pagos, '120', h);
  assert.deepEqual(r.cambios, [{ id: 'v', sercob_pagado: 90, aplica: 90 }, { id: 'n', sercob_pagado: 30, aplica: 30 }]);
  assert.equal(r.sobra, 0);
});

test('SERCOB como cuenta: cobrado − comisión = neto, − recibido = nos debe, por antigüedad, con imputación', () => {
  const h = [{ pct: 5, desde: '2026-01-01' }];
  const pagos = [
    { id: 1, fecha_operacion: '2026-08-01', importe: 1000000, moneda: 'ARS', sercob_estado: 'imputado', sercob_pagado: 950000 },
    { id: 2, fecha_operacion: '2026-09-01', importe: 200000, moneda: 'ARS', sercob_estado: 'no_imputado', sercob_pagado: 0 },
    { id: 3, fecha_operacion: '2026-12-01', importe: 100000, moneda: 'ARS', sercob_estado: null, sercob_pagado: 45000 },
  ];
  const c = cuentaSercob(pagos, h, today);
  assert.equal(c.bruto, 1300000);
  assert.equal(c.comision, 65000);
  assert.equal(c.neto, 1235000);
  assert.equal(c.recibido, 995000);
  assert.equal(c.nosDebe, 240000);
  assert.deepEqual(c.aging, { d30: 50000, d60: 0, d90: 0, mas: 190000 });
  assert.equal(c.pctHoy, 5);
  assert.equal(c.esperando, 1);
  assert.equal(c.noImputado, 1);
  assert.equal(c.sinComision, 0);
  const sin = cuentaSercob(pagos, [], today);
  assert.equal(sin.sinComision, 3);
  assert.equal(sin.comision, 0);
  assert.deepEqual(imputacionSercob(pagos, today).esperandoDias, 6);
});

test('MAS TIN y cuenta promo: entró, liquidado, falta liquidar y COT cobradas', () => {
  const m = cuentaMastin([{ importe: 100, moneda: 'ARS' }, { importe: 5, moneda: 'USD', importe_ars: 7500 }, { importe: 50, moneda: 'ARS', tercero_liquidacion_id: 'x' }]);
  assert.deepEqual(m, { cobros: 3, cobrado: 7650, liquidado: 50, sinLiquidar: 2, sinLiquidarMonto: 7600, sinMigracion: false });
  assert.equal(cuentaMastin([{ importe: 1 }], { sinMigracion: true }).liquidado, null);
  assert.deepEqual(pendientePromo({ cantidad: 3, total: 1000, saldo: 400 }), { cantidad: 3, total: 1000, cobradas: 600, sinCobrar: 400, aMastin: null });
  assert.equal(pendientePromo(null), null);
});

test('Para revisar hoy: cheques, SERCOB (no imputó, deuda vieja, sin comisión), cierres y negativos; lo grave primero', () => {
  const cajas = [{ id: 'a', nombre: 'Caja chica', moneda: 'ARS', saldo: -20 }];
  const sercob = cuentaSercob([
    { id: 1, fecha_operacion: '2026-08-01', importe: 1000, sercob_estado: 'no_imputado' },
    { id: 2, fecha_operacion: '2026-12-05', importe: 50, sercob_estado: null },
  ], [], today);
  const items = paraRevisar({
    cajas,
    cheques: [
      { estado: 'en_cartera', fecha_pago: '2026-12-01', importe: 100 },
      { estado: 'en_cartera', fecha_pago: '2026-12-09', importe: 200 },
      { estado: 'en_cartera', fecha_pago: '2026-12-30', importe: 300 },
      { estado: 'depositado', fecha_pago: '2026-12-01', importe: 400 },
    ],
    sercob,
    cierres: [{ caja_id: 'a', fecha: '2026-12-04', diferencia: -15 }, { caja_id: 'a', fecha: '2026-12-03', diferencia: 0 }],
    today,
  });
  const tonos = items.map((i) => i.tono);
  assert.deepEqual(tonos, [...tonos].sort((a, b) => ({ bad: 0, warn: 1, info: 2 })[a] - ({ bad: 0, warn: 1, info: 2 })[b]));
  assert.match(items[0].texto, /ya venció/);
  assert.ok(items.some((i) => /vence en los próximos 7 días/.test(i.texto) && i.monto === 200));
  assert.ok(items.some((i) => /no imputó 1 cobro/.test(i.texto)));
  assert.ok(items.some((i) => /más de 60 días/.test(i.texto) && i.monto === 1000));
  assert.ok(items.some((i) => /Falta cargar la comisión/.test(i.texto)));
  assert.ok(items.some((i) => /Diferencia en el cierre de Caja chica del 04\/12/.test(i.texto)));
});

test('Gerencia → Tesorería ya no le habla de PoliRecibos al usuario', () => {
  const src = readFileSync(new URL('../src/GerenciaAdmin.jsx', import.meta.url), 'utf8');
  const visibles = src.split('\n').filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line));
  assert.ok(!visibles.some((line) => /PoliRecibos/.test(line)), 'sin «PoliRecibos» en textos');
  assert.ok(src.includes('Bancos: próximamente en modo lectura (extracto).'));
  assert.ok(src.includes('Cuentas de terceros'));
});

test('migración de cajas de Tesorería: idempotente por nombre y moneda, sin SERCOB ni MAS TIN', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261205_tesoreria_cajas.sql', import.meta.url), 'utf8');
  const code = sql.replace(/--.*$/gm, '');
  for (const f of CAJAS_FIJAS) assert.ok(code.includes(`('${f.nombre}', '${f.moneda}'`), f.nombre);
  assert.ok(!/'SERCOB'|'MAS TIN'/.test(code), 'no crea cajas de terceros');
  assert.match(code, /where not exists[\s\S]*lower\(c\.nombre\) = lower\(t\.nombre\) and c\.moneda = t\.moneda/);
  assert.ok(!/\b(delete|drop|truncate|update)\b/i.test(code));
});

test('migración de comisión de terceros: repetible, solo lectura e inserción, carga restringida', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261207_terceros_comision.sql', import.meta.url), 'utf8');
  const code = sql.replace(/--.*$/gm, '');
  assert.match(code, /create table if not exists recibos\.terceros_comisiones/);
  assert.match(code, /for insert to authenticated with check \(\(select public\.recibos_puede_comision\(\)\)\)/);
  assert.match(code, /role in \('admin', 'administrativo'\)/);
  assert.ok(!/for (update|delete|all)/i.test(code), 'sin editar ni borrar');
  assert.ok(!/\b(drop|truncate|delete from)\b/i.test(code));
});

test('QA 7/12: un cobro de MAS TIN sin importe no borra lo sumado antes', () => {
  const m = cuentaMastin([{ importe: 100, moneda: 'ARS' }, { moneda: 'USD', importe_ars: null }, { importe: 50, moneda: 'ARS' }]);
  assert.equal(m.sinLiquidar, 3);
  assert.equal(m.sinLiquidarMonto, 150);
});

test('05/12 MAS TIN incluye la promo: una sola cuenta, la promo como línea adentro y fuera de lo disponible', () => {
  assert.ok(!GRUPOS.some((g) => g.id === 'promo'), 'la cuenta promo ya no es un grupo de cajas aparte');
  assert.equal(TERCEROS_CUENTAS.find((x) => x.id === 'mastin').label, 'MAS TIN (incluye promo)');
  assert.equal(CAJAS_FIJAS.find((f) => f.key === 'promo').grupo, 'mastin');
  assert.ok(esPromo({ nombre: 'Cuenta Promo' }) && !esPromo({ nombre: 'Promocion Galicia' }) && !esPromo({ nombre: 'MAS TIN' }));
  const cajas = [
    { id: 'g', nombre: 'Galicia', moneda: 'ARS', empresa: 'POLIPLAST', tipo: 'banco', saldo: 1000 },
    { id: 'm', nombre: 'MAS TIN Galicia', moneda: 'ARS', empresa: 'MASTIN', tipo: 'banco', saldo: 500 },
    { id: 'p', nombre: 'Cuenta promo', moneda: 'ARS', empresa: 'POLIOCHO', tipo: 'caja', saldo: 300 },
    { id: 'pu', nombre: 'Cuenta promo USD', moneda: 'USD', empresa: 'POLIOCHO', tipo: 'caja', saldo: 20 },
  ];
  const t = tesoreriaHoy({ cajas, promo: { cantidad: 2, total: 900, saldo: 100 }, today });
  assert.deepEqual([t.disponible.ARS, t.disponible.USD], [1000, 0], 'ni MAS TIN ni la promo suman en lo disponible');
  const m = t.terceros.find((x) => x.id === 'mastin');
  assert.deepEqual(m.cajas.map((c) => c.id), ['m', 'p', 'pu']);
  assert.deepEqual(m.total, { ARS: 800, USD: 20 }, 'pesos y dólares nunca se suman');
  assert.equal(m.promo.creada, true);
  assert.deepEqual(m.promo.total, { ARS: 300, USD: 20 });
  assert.deepEqual(m.promo.cot, { cantidad: 2, total: 900, cobradas: 800, sinCobrar: 100, aMastin: null });
  assert.equal(t.terceros.find((x) => x.id === 'sercob').promo, null);
  assert.ok(!m.cajas.some((c) => c.falta), 'la promo ya existe: no falta crearla');
});

test('05/12 promo sin crear: aparece por crear dentro de MAS TIN y no como saldo', () => {
  const t = tesoreriaHoy({ cajas: [{ id: 'm', nombre: 'MAS TIN', moneda: 'ARS', empresa: 'MASTIN', tipo: 'caja', saldo: 50 }], today });
  const m = t.terceros.find((x) => x.id === 'mastin');
  assert.deepEqual(m.cajas.map((c) => [c.nombre, c.falta]), [['MAS TIN', false], ['Cuenta promo', true]], 'una caja de MAS TIN no reemplaza a la promo');
  assert.equal(m.promo.creada, false);
  assert.deepEqual(m.promo.total, { ARS: 0, USD: 0 });
  assert.deepEqual(promoDentroDeMastin([{ nombre: 'Cuenta promo', moneda: 'ARS', saldo: 10 }]).total, { ARS: 10, USD: 0 });
});
