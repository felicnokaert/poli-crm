import test from 'node:test';
import assert from 'node:assert/strict';
import { crearBorradorContabilium, borradorBody, puntoVentaId, monedaId, validarBorrador, VENDEDORES } from '../lib/contabilium-borrador.mjs';

const fakeStore = () => {
  const rows = new Map();
  return {
    rows,
    async select(path) { const key = decodeURIComponent(path.match(/key=eq\.([^&]+)/)[1]); return rows.has(key) ? [{ detail: rows.get(key) }] : []; },
    async upsert(_table, list) { for (const row of list) rows.set(row.key, row.detail); },
  };
};

function fakeHttp({ cae = null } = {}) {
  const calls = [];
  const http = async (url, init = {}) => {
    calls.push({ url, method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : null });
    let json;
    if (url.includes('/conceptos/search')) {
      const code = decodeURIComponent(url.match(/filtro=([^&]+)/)[1]);
      json = { Items: [{ Id: 7, Codigo: code, Nombre: `Producto ${code}` }] };
    } else if (url.endsWith('/comprobantes/crear')) json = 555;
    else if (url.endsWith('/comprobantes/555')) json = { Numero: cae ? '0003-00000123' : '0003-00000000', Cae: cae };
    return { ok: true, status: 200, text: async () => JSON.stringify(json) };
  };
  return { http, calls };
}
const base = { credentials: { id: 'x' }, token: async () => 't', empresa: 'POLIOCHO', puntoVenta: '0003', idCliente: 99, moneda: 'USD', tipoDeCambio: 1450, renglones: [{ codigo: 'SP-618', cantidad: 220, precio: 3.1, iva: 21 }], now: () => Date.parse('2026-12-10T15:00:00Z') };

test('ids por empresa: punto de venta y moneda', () => {
  assert.equal(puntoVentaId('POLIOCHO', '0003'), 76501);
  assert.equal(puntoVentaId('POLIPLAST', 11), 112391);
  assert.equal(puntoVentaId('FOAMFACTORY', '0010'), 128299);
  assert.equal(puntoVentaId('POLIPLAST', 112391), 112391);
  assert.equal(puntoVentaId('POLIPLAST', '0099'), null);
  assert.equal(monedaId('POLIOCHO', 'USD'), 57213);
  assert.equal(monedaId('FOAMFACTORY', 'USD'), null);
});

test('el cuerpo lleva cuenta corriente y el vendedor por defecto pedido', () => {
  const body = borradorBody({ idCliente: 1, puntoVenta: 76501, fecha: '2026-12-10', idMoneda: 57213, tipoDeCambio: 1450, idVendedor: VENDEDORES.felipe, items: [{ concepto: { Id: 1, Codigo: 'A', Nombre: 'A' }, cantidad: 2, precio: 10, iva: 21 }] });
  assert.equal(body.CondicionVenta, 'Cuenta corriente');
  assert.equal(body.IDVendedor, 19719);
  assert.equal(body.Items[0].Cantidad, 2);
});

test('valida antes de llamar: dólares sin TC, IVA raro, sin código', () => {
  const errores = validarBorrador({ empresa: 'POLIOCHO', puntoVenta: '0003', idCliente: 1, moneda: 'USD', tipoDeCambio: 1, renglones: [{ codigo: '', cantidad: 1, precio: 1, iva: 15 }] });
  assert.ok(errores.some((e) => /tipo de cambio/.test(e)));
  assert.ok(errores.some((e) => /falta el código/.test(e)));
  assert.ok(errores.some((e) => /IVA 15/.test(e)));
  assert.ok(validarBorrador({ empresa: 'FOAMFACTORY', puntoVenta: '0010', idCliente: 1, renglones: [{ codigo: 'X', cantidad: 1, precio: 1, iva: 21 }] }).some((e) => /idMoneda/.test(e)));
});

test('crea el borrador, lo relee y nunca emite; el segundo toque no crea otro', async () => {
  const { http, calls } = fakeHttp();
  const store = fakeStore();
  const first = await crearBorradorContabilium({ ...base, http, store, clave: 'mastin:P-1', idVendedor: VENDEDORES.felipe });
  assert.equal(first.estado, 'borrador');
  assert.equal(first.numero, '0003-00000000');
  const post = calls.find((c) => c.method === 'POST');
  assert.equal(post.body.CondicionVenta, 'Cuenta corriente');
  assert.equal(post.body.IDVendedor, 19719);
  assert.equal(post.body.PuntoVenta, 76501);
  assert.equal(post.body.IDMoneda, 57213);
  assert.equal(post.body.TipoDeCambio, 1450);
  assert.ok(calls.every((c) => !/emitir|autorizar|obtenerCAE/i.test(c.url)));
  const again = await crearBorradorContabilium({ ...base, http, store, clave: 'mastin:P-1' });
  assert.equal(again.yaCreado, true);
  assert.equal(calls.filter((c) => c.method === 'POST').length, 1);
});

test('si Contabilium lo emitió, lo dice', async () => {
  const { http } = fakeHttp({ cae: '7612345' });
  const out = await crearBorradorContabilium({ ...base, http });
  assert.equal(out.estado, 'EMITIDO');
  assert.match(out.aviso, /nota de crédito/);
});
