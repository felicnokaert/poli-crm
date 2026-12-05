import test from 'node:test';
import assert from 'node:assert/strict';
import {
  agruparCobranzas, ajusteCambiario, armarBorrador, arqueo, diferenciaCambio, estadoSercob, imputar, mailRecibo, movimientoAcreditacion, movimientoManual,
  ordenMastin, paseEntreCajas, puedeUnificar, repartirEntregaSercob, resumenSalidas, sugerirFacturas, tcEnFecha, textoContabilium, textoOrdenMastin,
  transicionCheque, validarMails, whatsappRecibo, cajaDesde, borrable, alertaCheque, COBROS_TABS,
} from '../src/cobros-logic.mjs';
import { conciliar, cruzarDiario, fechaBanco, filasATexto, importeDiario, leerDiario, leerExtracto, numeroBanco } from '../src/cobros-conciliacion.mjs';
import { cerrarCaja, entregaSercob, guardarLiquidacionMastin, marcarReciboEmitido, moverCheque, pagosDeTercero } from '../src/cobros-data.mjs';
import { leerRespuestaImputacion, mensajeConAdjuntos, pedidoImputacion } from '../lib/cobros-server.mjs';
import { senderFor } from '../lib/company-mailbox.mjs';
import { SUBMODULES } from '../src/poliplast-app-plan.mjs';


// Cliente falso de Supabase (igual que en recibos-bandeja.test.mjs).
function fakeDb(responder) {
  const calls = [];
  const builder = (table) => {
    const q = { table, ops: [] };
    const chain = new Proxy({}, {
      get(_, prop) {
        if (prop === 'then') {
          const result = responder(q) || { data: null, error: null };
          calls.push(q);
          return (resolve, reject) => Promise.resolve(result).then(resolve, reject);
        }
        return (...args) => { q.ops.push([prop, ...args]); return chain; };
      },
    });
    return chain;
  };
  return { calls, from: builder, rpc: (name, args) => builder(`rpc:${name}`).select(args) };
}
const op = (q, name) => q.ops.find(([n]) => n === name);

test('cobros: imputación igual que PoliRecibos (recibo real verificado)', () => {
  const r = imputar(4429780, 1535, [{ id: 'f1', moneda: 'USD', saldo: 2864.48 }]);
  assert.equal(r.items[0].importe, 2864.48);
  assert.equal(r.aCuentaArs, 32803.2);
  const parcial = imputar(1000, 1000, [{ id: 'a', moneda: 'ARS', saldo: 600 }, { id: 'b', moneda: 'USD', saldo: 5 }]);
  assert.equal(parcial.items[1].parcial, true);
  assert.equal(parcial.items[1].importe, 0.4);
  const aj = ajusteCambiario([{ factura: { moneda: 'USD', tipo_cambio: 1000 }, importe: 100 }], 1100);
  assert.equal(aj.tipo, 'ND');
  assert.equal(aj.corresponde, true);
});

test('cobros: borrador para Contabilium va por el bruto y lista los cheques', () => {
  const b = armarBorrador({
    empresa: 'POLIPLAST', cliente: { razonSocial: 'CLIENTE SA', cuit: '30-1', idContabilium: 9 }, hoy: '2026-12-03',
    pagos: [{ tipo: 'echeq', fecha_operacion: '2026-12-01', importe: 90000, moneda: 'ARS', referencia: 'E123' }],
    cheques: [{ nro: 'E123', banco: 'Galicia', importe: 90000, fecha_emision: '2026-12-01', fecha_pago: '2026-12-20', es_electronico: true }],
    retenciones: [{ tipo: 'iibb', nro_certificado: 'C1', importe: 10000 }],
    facturas: [{ id: 'f1', tipo: 'FCA', numero: '0006-00000010', moneda: 'ARS', saldo: 100000 }],
  });
  assert.equal(b.totales.totalCobranza, 100000);
  assert.equal(b.totales.aCuenta, 0);
  assert.equal(b.formasDeCobro.length, 1);
  assert.equal(b.formasDeCobro[0].cheque.electronico, true);
  const texto = textoContabilium(b);
  assert.match(texto, /TOTAL RECIBO \(bruto\): \$ 100\.000,00/);
  assert.match(texto, /IIBB cert\. C1/);
});

test('cobros: sugerir facturas sin IA (cita, saldo exacto, suma)', () => {
  const facturas = [
    { id: 'a', tipo: 'FCA', numero: '0006-00011425', fecha: '2026-10-01', saldo: 5000, moneda: 'ARS' },
    { id: 'b', tipo: 'FCA', numero: '0006-00011500', fecha: '2026-10-05', saldo: 3000, moneda: 'ARS' },
    { id: 'c', tipo: 'FCA', numero: '0006-00011600', fecha: '2026-10-09', saldo: 1200, moneda: 'ARS' },
  ];
  assert.deepEqual(sugerirFacturas({ texto: 'pago fc 11425', facturas, importeArs: 99 }).ids, ['a']);
  assert.deepEqual(sugerirFacturas({ facturas, importeArs: 3000 }).ids, ['b']);
  assert.deepEqual(sugerirFacturas({ facturas, importeArs: 6200 }).ids, ['a', 'c']);
  assert.equal(sugerirFacturas({ facturas, importeArs: 7 }), null);
});

test('cobros: agrupar y unificar', () => {
  const g = agruparCobranzas([
    { id: '1', cobranza_id: 'c1', cliente_id: 'x', unidad_id: 'u', importe: 10, moneda: 'ARS', fecha_operacion: '2026-12-02' },
    { id: '2', cobranza_id: 'c1', cliente_id: 'x', unidad_id: 'u', importe: 5, moneda: 'ARS', fecha_operacion: '2026-12-01' },
    { id: '3', cliente_id: null, unidad_id: 'u', importe: 7, moneda: 'ARS', fecha_operacion: '2026-11-30' },
  ]);
  assert.equal(g.length, 2);
  assert.equal(g[1].totalArs, 15);
  assert.equal(g[0].sinDatos, true);
  assert.match(puedeUnificar([{ estado: 'confirmado', cliente_id: 'a' }, { estado: 'confirmado', cliente_id: 'b' }]), /clientes distintos/);
  assert.equal(puedeUnificar([{ estado: 'confirmado', cliente_id: 'a', unidad_id: 'u' }, { estado: 'confirmado', cliente_id: 'a', unidad_id: 'u' }]), '');
});

test('cobros: recibo emitido a mano frena el doble recibo', async () => {
  const pagos = [{ id: 'p1', unidad_id: 'u', cliente_id: 'c' }];
  const ya = fakeDb((q) => (q.table === 'recibos' && op(q, 'select') ? { data: [{ id: 'r', nro_recibo: '0006-1' }], error: null } : null));
  const r = await marcarReciboEmitido(ya, { pagos, nro: '0006-2', importe: 10 });
  assert.equal(r.ok, false);
  assert.match(r.aviso, /0006-1/);
  const libre = fakeDb((q) => {
    if (q.table === 'recibos' && op(q, 'insert')) return { data: { id: 'nuevo' }, error: null };
    if (q.table === 'recibos') return { data: [], error: null };
    return { data: null, error: null };
  });
  const ok = await marcarReciboEmitido(libre, { pagos, nro: ' 0006-3 ', importe: 10 });
  assert.equal(ok.ok, true);
  const ins = libre.calls.find((q) => q.table === 'recibos' && op(q, 'insert'));
  assert.equal(op(ins, 'insert')[1].nro_recibo, '0006-3');
  const upd = libre.calls.find((q) => q.table === 'pagos' && op(q, 'update'));
  assert.equal(op(upd, 'update')[1].estado, 'recibo_emitido');
  assert.deepEqual(op(upd, 'eq'), ['eq', 'estado', 'confirmado']);
  assert.equal((await marcarReciboEmitido(libre, { pagos, nro: '' })).ok, false);
});

test('cobros: mail y WhatsApp del recibo', () => {
  assert.deepEqual(validarMails('A@x.com; b@y.com.ar, malo, a@x.com'), ['a@x.com', 'b@y.com.ar']);
  const m = mailRecibo({ cliente: 'Juan', empresa: 'Poliplast', nro: '0006-9', conCuentaCorriente: true });
  assert.equal(m.asunto, 'Recibo 0006-9 · Poliplast');
  assert.match(m.cuerpo, /cuenta corriente/);
  assert.match(whatsappRecibo({ cliente: 'Juan', nro: '0006-9', importe: 1500, fecha: '2026-12-03' }), /\$ 1\.500,00 \(pago del 03\/12\/2026\)/);
});

test('cobros: cheques (transiciones, acreditar entra a la caja, alertas)', async () => {
  assert.equal(transicionCheque('endosar', { fecha: '2026-12-03' }).error, 'Indicá a quién se endosó.');
  assert.equal(transicionCheque('cartera', { fecha: '2026-12-03' }).cambios.estado, 'en_cartera');
  assert.ok(transicionCheque('volar', { fecha: '2026-12-03' }).error);
  const mov = movimientoAcreditacion({ cheque: { id: 'ch', nro: '9', importe: 500 }, caja: { id: 'k', moneda: 'ARS' }, fecha: '2026-12-03' });
  assert.equal(mov.mov.importe, 500);
  assert.ok(movimientoAcreditacion({ cheque: { id: 'ch', importe: 500 }, caja: { id: 'k', moneda: 'USD', nombre: 'Dólares' }, fecha: '2026-12-03' }).aviso);
  assert.equal(alertaCheque({ estado: 'en_cartera', fecha_pago: '2026-12-01' }, '2026-12-03').tipo, 'vencido');
  assert.equal(alertaCheque({ estado: 'acreditado', fecha_pago: '2026-12-01' }, '2026-12-03'), null);
  const db = fakeDb(() => ({ data: null, error: null }));
  const r = await moverCheque(db, { cheque: { id: 'ch', nro: '9', importe: 500, pago: { cliente: { razon_social: 'X' } } }, accion: 'acreditar', fecha: '2026-12-03', cajaId: 'k', cajas: [{ id: 'k', moneda: 'ARS' }] });
  assert.equal(r.ok, true);
  const tablas = db.calls.map((q) => `${q.table}:${q.ops[0][0]}`);
  assert.deepEqual(tablas.slice(0, 3), ['cheques:update', 'movimientos_caja:delete', 'movimientos_caja:insert']);
});

test('cobros: cajas, movimientos, pases y arqueo', async () => {
  assert.equal(cajaDesde({ nombre: '' }).error, 'Falta el nombre de la caja.');
  assert.equal(cajaDesde({ nombre: 'Mostrador VD', saldo_inicial: '' }).row.saldo_inicial, 0);
  assert.equal(movimientoManual({ cajaId: 'k', fecha: '2026-12-03', importe: '1.500', sentido: 'sale', concepto: 'gasto' }).row.importe, -1500);
  assert.ok(movimientoManual({ cajaId: 'k', fecha: '2026-12-03', importe: '10', concepto: 'pago_proveedor' }).error);
  const pase = paseEntreCajas({ origen: { id: 'a', moneda: 'ARS', nombre: 'A' }, destino: { id: 'b', moneda: 'USD', nombre: 'B' }, fecha: '2026-12-03', importe: '145.000', tc: '1.450', grupo: 'g' });
  assert.equal(pase.rows[1].importe, 100);
  assert.equal(pase.rows[0].concepto, 'cambio_moneda');
  assert.ok(paseEntreCajas({ origen: { id: 'a', moneda: 'ARS' }, destino: { id: 'b', moneda: 'USD' }, fecha: '2026-12-03', importe: '1' }).error);
  assert.match(borrable({ pago_id: 'p' }), /cobro/);
  assert.equal(borrable({ id: 'm' }), '');
  const res = resumenSalidas([{ caja_id: 'a', importe: -100, concepto: 'gasto' }, { caja_id: 'b', importe: -5, concepto: 'gasto' }, { caja_id: 'a', importe: 50, concepto: 'aporte' }], new Map([['b', { moneda: 'USD' }]]));
  assert.deepEqual([res.ars, res.usd, res.conceptos[0].cantidad], [100, 5, 2]);
  assert.equal(arqueo(1000, '1.000').coincide, true);
  assert.equal(arqueo(1000, '950').diferencia, -50);
  // El cierre recalcula el sistema en la base y ajusta la diferencia si se pide.
  const db = fakeDb((q) => {
    if (q.table === 'rpc:saldos_cajas_al') return { data: [{ caja_id: 'k', cierre: 1000 }], error: null };
    if (q.table === 'cierres_caja' && op(q, 'select')) return { data: [], error: null };
    if (q.table === 'movimientos_caja' && op(q, 'insert')) return { data: { id: 'aj' }, error: null };
    return { data: null, error: null };
  });
  const c = await cerrarCaja(db, { cajaId: 'k', fecha: '2026-12-03', contado: '950', ajustar: true });
  assert.equal(c.diferencia, -50);
  const up = db.calls.find((q) => q.table === 'cierres_caja' && op(q, 'upsert'));
  assert.equal(op(up, 'upsert')[1].ajuste_id, 'aj');
});

test('cobros: MASTIN (orden de pago) y SERCOB (entregas de a poco)', async () => {
  const pagos = [
    { id: '1', fecha_operacion: '2026-12-02', importe: 100, moneda: 'ARS', cliente: { razon_social: 'A' }, cuenta: { banco: 'Galicia' }, referencia: '123456' },
    { id: '2', fecha_operacion: '2026-11-01', importe: 50, moneda: 'ARS', cliente_texto: 'B' },
  ];
  const o = ordenMastin(pagos, { desde: '2026-11-15', hasta: '2026-12-31' });
  assert.deepEqual([o.cantidad, o.total], [1, 100]);
  assert.match(textoOrdenMastin(o, { numero: '7' }), /Nº 7[\s\S]*Total: \$ 100,00 \(1 comprobante\)/);
  assert.deepEqual(estadoSercob({ importe: 100, sercob_pagado: 40 }), { importe: 100, comision: 0, neto: 100, pagado: 40, falta: 60, estado: 'parcial' });
  const rep = repartirEntregaSercob([{ id: 'n', fecha_operacion: '2026-12-02', importe: 100 }, { id: 'v', fecha_operacion: '2026-11-01', importe: 30, sercob_pagado: 10 }], '50');
  assert.deepEqual(rep.cambios, [{ id: 'v', sercob_pagado: 30, aplica: 20 }, { id: 'n', sercob_pagado: 30, aplica: 30 }]);
  assert.ok(repartirEntregaSercob([], '').error);
  const db = fakeDb(() => ({ data: null, error: null }));
  // 07/12: el efectivo de SERCOB entra a una caja en pesos (movimiento «cobro», contraparte SERCOB) y se aplica al neto.
  assert.match((await entregaSercob(db, { pagos: [{ id: 'v', importe: 30 }], monto: '100', fecha: '2026-12-03' })).aviso, /caja/);
  assert.match((await entregaSercob(db, { pagos: [{ id: 'v', importe: 30 }], monto: '100', caja: { id: 'u', moneda: 'USD' } })).aviso, /pesos/);
  const e = await entregaSercob(db, { pagos: [{ id: 'v', importe: 30 }], monto: '100', fecha: '2026-12-03', caja: { id: 'cj', moneda: 'ARS' }, historial: [{ pct: 10, desde: '2026-01-01' }] });
  assert.deepEqual([e.ok, e.sobra], [true, 73]);
  const mov = db.calls.find((q) => q.table === 'movimientos_caja');
  assert.deepEqual(op(mov, 'insert')[1], { caja_id: 'cj', fecha: '2026-12-03', importe: 100, concepto: 'cobro', contraparte: 'SERCOB', descripcion: 'SERCOB trajo efectivo', referencia: 'sercob', creado_por: null });
  const upd = db.calls.find((q) => q.table === 'pagos' && op(q, 'update'));
  assert.deepEqual(op(upd, 'update')[1], { sercob_pagado: 27, sercob_liquidacion_fecha: '2026-12-03' });
  // Sin la migración, la orden no se guarda pero avisa.
  const sinMig = fakeDb((q) => (q.table === 'liquidaciones_terceros' ? { data: null, error: { code: 'PGRST205', message: 'Could not find the table' } } : { data: null, error: null }));
  const g = await guardarLiquidacionMastin(sinMig, { items: [{ id: '1', importe: 100 }] });
  assert.match(g.aviso, /migración/);
  const lect = fakeDb((q) => (op(q, 'select')?.[1]?.includes('tercero_liquidacion_id') ? { data: null, error: { code: '42703', message: 'column does not exist' } } : { data: [{ id: 'x', cliente: [{ razon_social: 'A' }] }], error: null }));
  const t = await pagosDeTercero(lect, 'MASTIN', { desde: '2026-11-01', hasta: '2026-12-03' });
  assert.equal(t.sinMigracion, true);
  assert.equal(t.pagos[0].cliente.razon_social, 'A');
});

test('cobros: diferencia de cambio según el criterio del cliente', () => {
  const base = { importeArs: 1450000, tcRecibo: 1450 }; // = USD 1000
  const nd = diferenciaCambio({ ...base, tcAcreditacion: 1480 });
  assert.deepEqual([nd.usd, nd.diferenciaArs, nd.tipo, nd.corresponde], [1000, 30000, 'ND', true]);
  assert.equal(nd.neto, 24793.39);
  const chica = diferenciaCambio({ ...base, tcAcreditacion: 1454 }); // USD 2,75
  assert.deepEqual([chica.tipo, chica.perdonada, chica.corresponde], ['ND', true, false]);
  assert.equal(diferenciaCambio({ ...base, tcFactura: 1400, criterio: 'factura' }).tipo, 'NC');
  assert.equal(diferenciaCambio({ ...base, criterio: 'pago' }).tipo, null);
  assert.ok(diferenciaCambio({ ...base }).error);
  assert.deepEqual(tcEnFecha([{ fecha: '2026-12-01', venta: 1400 }, { fecha: '2026-12-03', venta: 1450 }], '2026-12-02'), { fecha: '2026-12-01', venta: 1400 });
});

test('cobros: conciliación bancaria y cruce con el diario', () => {
  assert.equal(numeroBanco('(1.234,56)'), -1234.56);
  assert.equal(numeroBanco('1,234.56'), 1234.56);
  assert.equal(fechaBanco('26/11/26'), '2026-11-26');
  assert.equal(importeDiario('1.907.202.00'), 1907202);
  const texto = filasATexto([['Banco Galicia'], ['Fecha', 'Concepto', 'Débito', 'Crédito', 'Saldo'], [new Date(Date.UTC(2026, 10, 26)), 'Transf CLIENTE', '', 1500.5, 9000], ['27/11/2026', 'Comisión', '120', '', 8880]]);
  const l = leerExtracto(texto);
  assert.deepEqual(l.filas.map((f) => f.importe), [1500.5, -120]);
  const r = conciliar(l.filas, [{ clave: 'pago:1', fecha: '2026-11-25', importe: 1500.5, descripcion: 'Cobro' }, { clave: 'mov:2', fecha: '2026-11-20', importe: 99, descripcion: 'x' }], { ignoradas: new Set(['1']) });
  assert.equal(r.coinciden.length, 1);
  assert.equal(r.soloSistema[0].clave, 'mov:2');
  assert.equal(r.ignoradas.length, 1);
  const d = leerDiario([['FECHA', 'CLIENTE', 'REF.', 'importe'], ['02/12/2026', 'A', '1', '1.000,00'], ['29 noviembre, 2026', 'B', '2', 500]]);
  assert.equal(d.filas.length, 2);
  const c = cruzarDiario(d.filas, [{ id: 'p', fecha: '2026-12-03', importe: 1000, cliente: 'A' }, { id: 'q', fecha: '2026-12-01', importe: 77, cliente: 'Z' }], '2026-11-01', '2026-12-31');
  assert.deepEqual([c.coinciden.length, c.faltaEnDiario[0].id, c.faltaEnApp[0].cliente], [1, 'q', 'B']);
});

test('cobros: IA de imputación solo devuelve facturas de la lista', () => {
  const facturas = [{ id: 'f1', tipo: 'FCA', numero: '1', saldo: 10, moneda: 'USD' }];
  assert.match(pedidoImputacion({ texto: 'pago', importeArs: 100, tc: 1450, facturas }), /f1 \| FCA 1 .* USD 10/);
  assert.deepEqual(leerRespuestaImputacion('ok {"ids":["f1","inventada"],"motivo":"cita"}', facturas), { ids: ['f1'], motivo: 'cita' });
  assert.deepEqual(leerRespuestaImputacion('nada', facturas).ids, []);
});

test('cobros: mail con el PDF adjunto', () => {
  const raw = mensajeConAdjuntos({ from: 'info@grupopoliplast.com.ar', to: ['a@b.com'], subject: 'Recibo Ñ', body: 'Hola', adjuntos: [{ nombre: 'Recibo 1.pdf', bytes: Buffer.from('%PDF') }], boundary: 'B' });
  const texto = Buffer.from(raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
  assert.match(texto, /From: info@grupopoliplast\.com\.ar/);
  assert.match(texto, /multipart\/mixed; boundary="B"/);
  assert.match(texto, /filename="Recibo 1\.pdf"/);
  assert.match(texto, /Subject: =\?UTF-8\?B\?/);
});

test('casilla de la empresa: solo info@; respaldo solo con COMPANY_MAIL_FALLBACK=1', async () => {
  const store = (rows) => ({ select: async (path) => rows.filter((r) => path.includes(encodeURIComponent(r.email))) });
  const ambas = await senderFor(store([{ email: 'info@grupopoliplast.com.ar', refresh_token: 't' }, { email: 'nahuel@grupopoliplast.com.ar', refresh_token: 'u' }]), { fallback: 'nahuel@grupopoliplast.com.ar', environment: {} });
  assert.deepEqual([ambas.from, ambas.empresa, ambas.aviso], ['info@grupopoliplast.com.ar', true, '']);
  const sinInfo = await senderFor(store([{ email: 'nahuel@grupopoliplast.com.ar', refresh_token: 'u' }]), { fallback: 'nahuel@grupopoliplast.com.ar', environment: {} });
  assert.equal(sinInfo.account, null);
  assert.match(sinInfo.aviso, /todavía no está conectada/);
  const respaldo = await senderFor(store([{ email: 'nahuel@grupopoliplast.com.ar', refresh_token: 'u' }]), { fallback: 'Nahuel@grupopoliplast.com.ar', environment: { COMPANY_MAIL_FALLBACK: '1' } });
  assert.equal(respaldo.from, 'nahuel@grupopoliplast.com.ar');
  assert.match(respaldo.aviso, /info@grupopoliplast\.com\.ar todavía no está conectada/);
  const pausa = await senderFor(store([{ email: 'info@grupopoliplast.com.ar', refresh_token: 't', paused: true }]), { fallback: '', environment: {} });
  assert.equal(pausa.account, null);
  assert.match(pausa.aviso, /en pausa/);
});

test('cobros: las pestañas son los submódulos y ya no hay links a PoliRecibos', () => {
  assert.deepEqual(COBROS_TABS.map(([, t]) => t), SUBMODULES.recibos);
  assert.ok(!SUBMODULES.recibos.includes('Accesos a PoliRecibos'));
});

test('cobros (05/12): recibo guardado a medias (el pago siguió «confirmado") se completa al reintentar', async () => {
  const pagos = [{ id: 'p1', unidad_id: 'u', cliente_id: 'c' }];
  const db = fakeDb((q) => {
    if (q.table === 'recibos' && op(q, 'select')) return { data: [{ id: 'r9', nro_recibo: '0006-9' }], error: null };
    if (q.table === 'pagos' && op(q, 'select')) return { data: [{ id: 'p1', estado: 'confirmado' }], error: null };
    return { data: null, error: null };
  });
  const r = await marcarReciboEmitido(db, { pagos, nro: '0006-9', importe: 10 });
  assert.equal(r.ok, true);
  assert.equal(r.completado, true);
  assert.equal(r.reciboId, 'r9');
  const upd = db.calls.find((q) => q.table === 'pagos' && op(q, 'update'));
  assert.equal(op(upd, 'update')[1].estado, 'recibo_emitido');
  assert.equal(db.calls.some((q) => q.table === 'recibos' && op(q, 'insert')), false, 'no crea un segundo recibo');
  // Con otro número escrito, avisa cuál quedó.
  const otro = await marcarReciboEmitido(db, { pagos, nro: '0006-10', importe: 10 });
  assert.match(otro.aviso, /0006-9/);
});
