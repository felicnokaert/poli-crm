import test from 'node:test';
import assert from 'node:assert/strict';
import { armarBorradorMastin, limpiarPrecios, pedidoBorrador, preciosDeLista, tipoFcPara } from '../lib/mastin-borrador.mjs';

const pedido = {
  numero: 7, estado: 'para-facturar', cliente_nombre: 'MATCH POINT', cliente_ficha: 'POLIOCHO:63015436', cliente_cuit: '30712342567',
  vendedor_id: '19719', vendedor_nombre: 'Felipe', descuento: '3',
  renglones: [{ codigo: 'SP-618', nombre: 'Poliol 618 SP', kg: 220, tambores: 1 }, { codigo: 'ISOPMTAM', nombre: 'ISO PM', kg: 250, tambores: 1 }],
};

test('precio de lista = el precio por kilo que más se repite', () => {
  const filas = [
    { codigo: 'SP-618', cantidad: 220, neto_usd: 1144 }, { codigo: 'SP-618', cantidad: 440, neto_usd: 2288 },
    { codigo: 'SP-618', cantidad: 220, neto_usd: 1108.8 }, { codigo: 'ISOPMTAM', cantidad: 250, neto_usd: 1175 },
    { codigo: 'X', cantidad: 0, neto_usd: 10 },
  ];
  assert.deepEqual(preciosDeLista(filas), { 'SP-618': { precio: 5.2, veces: 2 }, ISOPMTAM: { precio: 4.7, veces: 1 } });
});

test('FCA solo para Responsable Inscripto', () => {
  assert.equal(tipoFcPara('RI'), 'FCA');
  assert.equal(tipoFcPara('Responsable Inscripto'), 'FCA');
  assert.equal(tipoFcPara('MO'), 'FCB');
  assert.equal(tipoFcPara(''), 'FCB');
});

test('precios corregidos: solo números positivos', () => {
  assert.deepEqual(limpiarPrecios({ 'sp-618': '5,1', ISOPMTAM: 0, 'mal codigo!': 3 }), { 'SP-618': 5.1 });
});

test('armado: bonificación del pedido, vendedor, totales y errores', () => {
  const lista = { 'SP-618': { precio: 5.2 }, ISOPMTAM: { precio: 4.7 } };
  const a = armarBorradorMastin(pedido, { lista, cliente: { id: 63015436, razon_social: 'MATCH POINT', condicionIva: 'RI' }, tc: 1625 });
  assert.deepEqual(a.errores, []);
  assert.equal(a.tipoFc, 'FCA');
  assert.equal(a.vendedor, 19719);
  assert.equal(a.renglones[0].bonificacion, 3);
  assert.equal(a.neto, Math.round((220 * 5.2 + 250 * 4.7) * 0.97 * 100) / 100);
  const sinNada = armarBorradorMastin({ ...pedido, vendedor_id: '999' }, { lista: {}, cliente: null, tc: null });
  assert.equal(sinNada.errores.length, 4); // 2 sin precio, sin cliente, sin dólar
  assert.match(sinNada.avisos[0], /sin vendedor/);
  const corregido = armarBorradorMastin(pedido, { lista: {}, precios: { 'SP-618': 5, ISOPMTAM: 4.5 }, cliente: { id: 1 }, tc: 1600 });
  assert.equal(corregido.renglones[0].origen, 'corregido');
  assert.equal(corregido.tipoFc, 'FCB');
});

function fakeStore({ previo = null, estado = 'para-facturar' } = {}) {
  return {
    async select(q) {
      if (q.startsWith('mastin_pedidos')) return [{ ...pedido, estado }];
      if (q.startsWith('crm_system_status')) return previo ? [{ detail: previo }] : [];
      if (q.startsWith('contabilium_comprobantes')) return [{ id: 'c1' }];
      if (q.startsWith('contabilium_items')) return [{ comprobante_id: 'c1', codigo: 'SP-618', cantidad: 220, neto_usd: 1144 }, { comprobante_id: 'c1', codigo: 'ISOPMTAM', cantidad: 250, neto_usd: 1175 }, { comprobante_id: 'otro', codigo: 'SP-618', cantidad: 1, neto_usd: 99 }];
      if (q.startsWith('contabilium_clientes')) return [{ id: '63015436', razon_social: 'MATCH POINT', cuit: '30712342567', raw: { CondicionIva: 'RI' } }];
      return [];
    },
    async upsert() {},
  };
}

test('vista previa: no llama a Contabilium', async () => {
  let llamado = false;
  const out = await pedidoBorrador({ numero: 7 }, { store: fakeStore(), deps: { tcHoy: async () => 1625, crear: async () => { llamado = true; } } });
  assert.equal(out.status, 200);
  assert.equal(llamado, false);
  assert.equal(out.body.vista.renglones[0].precio, 5.2);
  assert.equal(out.body.vista.cliente.id, 63015436);
});

test('crear: POLIOCHO 0003, USD, cuenta corriente, vendedor, candado por pedido', async () => {
  let args = null;
  const out = await pedidoBorrador({ numero: 7, confirmar: true }, { store: fakeStore(), deps: { tcHoy: async () => 1625, credentials: { id: 'a', secret: 'b' }, crear: async (x) => { args = x; return { id: 99, numero: '0003-00000000', estado: 'borrador' }; } } });
  assert.equal(out.status, 200);
  assert.equal(out.body.creado.id, 99);
  assert.equal(args.empresa, 'POLIOCHO');
  assert.equal(args.puntoVenta, '0003');
  assert.equal(args.moneda, 'USD');
  assert.equal(args.tipoDeCambio, 1625);
  assert.equal(args.idVendedor, 19719);
  assert.equal(args.clave, 'mastin:7');
  assert.equal(args.condicionVenta, undefined); // por defecto Cuenta corriente en crearBorradorContabilium
  assert.deepEqual(args.renglones[1], { codigo: 'ISOPMTAM', cantidad: 250, precio: 4.7, iva: 21, bonificacion: 3 });
});

test('no crea dos veces ni si ya no está para facturar', async () => {
  let llamado = false;
  const crear = async () => { llamado = true; return { id: 1 }; };
  const ya = await pedidoBorrador({ numero: 7, confirmar: true }, { store: fakeStore({ previo: { attempted: true, id: 55, at: '2026-12-10T01:00:00Z' } }), deps: { tcHoy: async () => 1625, crear } });
  assert.equal(ya.body.creado.yaCreado, true);
  assert.equal(ya.body.creado.id, 55);
  const facturado = await pedidoBorrador({ numero: 7, confirmar: true }, { store: fakeStore({ estado: 'facturado' }), deps: { tcHoy: async () => 1625, crear } });
  assert.equal(facturado.status, 409);
  assert.equal(llamado, false);
});
