import test from 'node:test';
import assert from 'node:assert/strict';
import { armarSalidas, productosTexto, entregaDe, limpiarSalida, guardarSalida, leerSalidas } from '../lib/mastin-salidas.mjs';

test('productos sin precios, sin impuesto y agrupados', () => {
  const t = productosTexto([
    { codigo: 'SP-618', nombre: 'Poliol', cantidad: 220 },
    { codigo: 'SP-618', nombre: 'Poliol', cantidad: 220 },
    { codigo: 'IMP', nombre: 'IMPUESTO INTERNO', cantidad: 1 },
    { codigo: 'ISO', nombre: 'Iso', cantidad: 250 },
  ]);
  assert.equal(t, '440 kg SP-618 · 250 kg ISO');
  assert.ok(!/\$/.test(t));
});

test('entrega: retira, expreso del pedido, memoria del cliente o a confirmar', () => {
  assert.equal(entregaDe({ pedido: { entrega: 'retira', expreso: 'TNG' } }).tipo, 'retira');
  assert.equal(entregaDe({ pedido: { entrega: 'expreso', expreso: 'TNG' } }).texto, 'Expreso TNG');
  assert.equal(entregaDe({ expreso: 'Cruz del Sur' }).texto, 'Expreso Cruz del Sur');
  assert.equal(entregaDe({}).tipo, 'confirmar');
});

test('arma la lista con localidad, entrega y estado; esconde los que salieron hace mucho', () => {
  const s = armarSalidas({
    facturas: [
      { id: 1, numero: '0003-1', fecha: '2026-12-09', cliente: 'DIPOLVERE SA', cliente_id: 10 },
      { id: 2, numero: '0003-2', fecha: '2026-12-01', cliente: 'OTRO', cliente_id: 11 },
      { id: 3, numero: '0003-3', fecha: '2026-11-15', cliente: 'VIEJO', cliente_id: 11 },
    ],
    items: new Map([['1', [{ codigo: 'SP-618', cantidad: 440 }]]]),
    clientes: new Map([['10', { cuit: '30-11111111-1', ciudad: 'Mar del Plata', provincia: 'Buenos Aires' }], ['11', { cuit: '30222222222' }]]),
    pedidos: [{ factura_id: '1', entrega: 'retira' }],
    memoria: new Map([['30222222222', 'Expreso Sur']]),
    estados: { 2: { estado: 'sale', fecha: '2026-12-12', at: '2026-12-10T10:00:00Z' }, 3: { estado: 'salio', at: '2026-11-20T10:00:00Z' } },
    hoy: '2026-12-10',
  });
  assert.deepEqual(s.map((x) => x.id), ['2', '1']);
  const dip = s.find((x) => x.id === '1');
  assert.equal(dip.localidad, 'Mar del Plata, Buenos Aires');
  assert.equal(dip.entrega.tipo, 'retira');
  assert.equal(dip.productos, '440 kg SP-618');
  assert.equal(dip.estado, 'pendiente');
  const otro = s.find((x) => x.id === '2');
  assert.equal(otro.entrega.tipo, 'expreso');
  assert.equal(otro.fecha_salida, '2026-12-12');
});

test('validación de lo que marca Abigail', () => {
  assert.ok(limpiarSalida({ id: '5', estado: 'sale' }, '2026-12-10').error);
  assert.ok(limpiarSalida({ id: '5', estado: 'sale', fecha: '2026-12-09' }, '2026-12-10').error);
  assert.ok(limpiarSalida({ id: 'x;drop', estado: 'sale' }).error);
  assert.ok(limpiarSalida({ id: '5', estado: 'raro' }).error);
  assert.deepEqual(limpiarSalida({ id: '5', estado: 'no-sale', fecha: '2026-12-20', nota: 'falta iso' }, '2026-12-10').cambio, { estado: 'no-sale', fecha: null, nota: 'falta iso' });
  assert.equal(limpiarSalida({ id: '5', estado: 'salio' }, '2026-12-10').cambio.fecha, '2026-12-10');
});

function fakeStore(tablas) {
  const guardado = [];
  return {
    guardado,
    async select(q) {
      for (const [pref, filas] of tablas) if (q.startsWith(pref) && (!filas.when || filas.when(q))) return filas.rows;
      return [];
    },
    async upsert(t, rows) { guardado.push({ t, rows }); },
  };
}

test('leerSalidas: saca las facturas anuladas por nota de crédito', async () => {
  const now = () => Date.parse('2026-12-10T15:00:00Z');
  const store = fakeStore([
    ['contabilium_comprobantes?select=id,tipo,numero,fecha,cliente,cliente_id,neto&company=eq.POLIOCHO&numero=like.0003-*&tipo=like.FC*', { rows: [
      { id: 100, tipo: 'FCA', numero: '0003-100', fecha: '2026-12-10', cliente: 'SE QUEDA', cliente_id: 1, neto: 1000 },
      { id: 101, tipo: 'FCA', numero: '0003-101', fecha: '2026-12-10', cliente: 'SE ANULA', cliente_id: 2, neto: 500 },
    ] }],
    ['contabilium_comprobantes?select=id,neto,asoc', { rows: [{ id: 900, neto: -500, asoc: '101' }] }],
  ]);
  const lista = await leerSalidas(store, now);
  assert.deepEqual(lista.map((x) => x.cliente), ['SE QUEDA']);
});

test('guardarSalida guarda en crm_system_status', async () => {
  const store = fakeStore([]);
  const r = await guardarSalida(store, { id: '100', estado: 'sale', fecha: '2026-12-11' }, () => Date.parse('2026-12-10T15:00:00Z'));
  assert.equal(r.status, 200);
  assert.equal(store.guardado[0].rows[0].key, 'mastin-salidas');
  assert.equal(store.guardado[0].rows[0].detail.estados['100'].fecha, '2026-12-11');
});
