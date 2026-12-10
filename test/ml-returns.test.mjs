import test from 'node:test';
import assert from 'node:assert/strict';
import { carrierOf, returnIdOf, returnLookup } from '../lib/ml-returns.mjs';

const json = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body });
const accounts = [{ seller_id: 1, nickname: 'COMARG' }, { seller_id: 2, nickname: 'POLIPLAST SRL' }];
const store = { select: async () => [{ id: 'MLA1', sku: 'BL-10-1', title: 'Balde 10 L', variation_skus: [] }] };

test('returnIdOf lee el número de la etiqueta o del QR', () => {
  assert.equal(returnIdOf('{"id":"48485907441","t":"lm"}'), '48485907441');
  assert.equal(returnIdOf(' 4123456789 '), '4123456789');
  assert.equal(returnIdOf('hola'), '');
});

test('carrierOf traduce el transporte', () => {
  assert.equal(carrierOf({ tracking_method: 'Correo Argentino Clasico' }), 'Correo Argentino');
  assert.equal(carrierOf({ tracking_method: 'OCA' }), 'OCA');
});

test('busca como envío en cada cuenta, encuentra el reclamo y arma la devolución sin datos personales', async () => {
  const calls = [];
  const http = async (url, { headers }) => {
    const path = url.replace('https://api.mercadolibre.com', '');
    const token = headers.Authorization;
    calls.push(`${token} ${path}`);
    if (token === 'Bearer t1') return json(404, {});
    if (path === '/post-purchase/v2/claims/5550001/returns') return json(404, {});
    if (path === '/shipments/5550001') return json(200, { id: 5550001, order_id: 2000, tracking_method: 'Correo Argentino' });
    if (path.startsWith('/post-purchase/v1/claims/search')) return json(200, { data: [{ id: 777, type: 'returns' }] });
    if (path === '/post-purchase/v1/claims/777') return json(200, { id: 777, reason_id: 'PDD9939', status: 'opened', players: [{ role: 'complainant', user_id: 33 }] });
    if (path === '/post-purchase/v2/claims/777/returns') return json(200, { id: 88, status: 'shipped', resource_id: 2000, shipments: [{ shipment_id: 5550001, type: 'return' }], orders: [{ item_id: 'MLA1', quantity: 2 }] });
    if (path === '/users/33') return json(200, { nickname: 'COMPRADOR1', first_name: 'NO' });
    return json(404, {});
  };
  const result = await returnLookup('5550001', { http, store, tokenFor: async (a) => `t${a.seller_id}`, accounts, withDebug: true });
  assert.equal(result.found, true);
  assert.equal(result.return.account, 'POLIPLAST SRL');
  assert.equal(result.return.claim_id, '777');
  assert.equal(result.return.shipment_id_devolucion, '5550001');
  assert.equal(result.return.carrier, 'Correo Argentino');
  assert.equal(result.return.buyer, 'COMPRADOR1');
  assert.deepEqual(result.return.lines, [{ sku: 'BL-10-1', description: 'Balde 10 L', qty: 2, item_id: 'MLA1' }]);
  assert.ok(!JSON.stringify(result.return).includes('NO"'));
  assert.ok(Array.isArray(result.debug) && result.debug.length > 0);
});

test('si no está en ninguna cuenta devuelve found false', async () => {
  const http = async () => json(404, {});
  const result = await returnLookup('123456789', { http, store, tokenFor: async (a) => `t${a.seller_id}`, accounts });
  assert.equal(result.found, false);
  assert.equal(result.debug, undefined);
});

test('3/12 Felipe: una etiqueta de envío Full sin reclamo se avisa como devolución de Full', async () => {
  const http = async (url) => {
    if (url.includes('/shipments/')) return json(200, { id: 48703405011, order_id: 9, logistic_type: 'fulfillment' });
    if (url.includes('claims/search')) return json(200, { data: [] });
    return json(404, {});
  };
  const r = await returnLookup('48703405011', { http, store, tokenFor: async () => 't', accounts: [accounts[0]] });
  assert.equal(r.found, false);
  assert.equal(r.reason, 'envio_full');
  assert.equal(r.account, 'COMARG');
});

test('9/12 Felipe: un Flex que vuelve sin entregar (misma etiqueta, sin reclamo) se encuentra con x-format-new y trae los productos', async () => {
  const pedidos = [];
  const http = async (url, { headers }) => {
    const path = url.replace('https://api.mercadolibre.com', '');
    pedidos.push(`${headers.Authorization} ${headers['x-format-new'] || ''} ${path}`);
    if (headers.Authorization !== 'Bearer t2') return json(403, {});
    if (path === '/shipments/48703405011' && headers['x-format-new'] === 'true') return json(200, { id: 48703405011, status: 'not_delivered', substatus: 'returning_to_sender', logistic_type: 'self_service' });
    if (path === '/shipments/48703405011/items') return json(200, [{ item_id: 'MLA1', quantity: 3, order_id: 2000 }]);
    if (path.startsWith('/post-purchase/v1/claims/search')) return json(200, { data: [] });
    return json(404, {});
  };
  const r = await returnLookup('48703405011', { http, store, tokenFor: async (a) => `t${a.seller_id}`, accounts });
  assert.equal(r.found, true);
  assert.equal(r.matched_as, 'flex');
  assert.equal(r.return.account, 'POLIPLAST SRL');
  assert.equal(r.return.carrier, 'Flex');
  assert.equal(r.return.order_id, '2000');
  assert.equal(r.return.claim_id, null);
  assert.deepEqual(r.return.lines, [{ sku: 'BL-10-1', description: 'Balde 10 L', qty: 3, item_id: 'MLA1' }]);
  assert.ok(pedidos.some((p) => p.includes('resource_id=2000')), 'busca reclamos con el pedido que sale de los productos del envío');
});

test('9/12: si el envío ya está en Reclamos, va directo a ese reclamo y esa cuenta', async () => {
  const conReclamo = { select: async (q) => (q.startsWith('ml_reclamos') ? [{ claim_id: '777', cuenta: 'POLIPLAST SRL', order_id: '2000', shipment_id: '5550001' }] : [{ id: 'MLA1', sku: 'BL-10-1', title: 'Balde 10 L', variation_skus: [] }]) };
  const http = async (url, { headers }) => {
    const path = url.replace('https://api.mercadolibre.com', '');
    if (headers.Authorization !== 'Bearer t2') return json(403, {});
    if (path === '/post-purchase/v1/claims/777') return json(200, { id: 777, reason_id: 'PDD1', status: 'opened' });
    if (path === '/post-purchase/v2/claims/777/returns') return json(200, { id: 88, resource_id: 2000, shipments: [], orders: [{ item_id: 'MLA1', quantity: 1 }] });
    return json(404, {});
  };
  const r = await returnLookup('5550001', { http, store: conReclamo, tokenFor: async (a) => `t${a.seller_id}`, accounts });
  assert.equal(r.found, true);
  assert.equal(r.matched_as, 'reclamo guardado');
  assert.equal(r.return.claim_id, '777');
});

test('10/12 Felipe: un envío de Full que no es venta nuestra (timbres 48756535170) se encuentra en las operaciones de stock de Full', async () => {
  const fullStore = { select: async (q) => q.includes('logistic_type=eq.fulfillment')
    ? [{ id: 'MLA3636840580', seller_id: 1, inventory_id: 'INV1', sku: 'tim-w-mini-ng', title: 'Timbre Inalambrico Con Camara', variation_skus: [] }]
    : [] };
  const seen = [];
  const http = async (url) => {
    seen.push(url);
    if (url.includes('/stock/fulfillment/operations/search')) {
      assert.ok(url.includes('seller_id=1') && url.includes('inventory_id=INV1'));
      return json(200, { results: [
        { id: 1, type: 'WITHDRAWAL_DELIVERY', inventory_id: 'INV1', detail: { available_quantity: -2 }, external_references: [{ type: 'shipment_id', value: '48756535170' }] },
        { id: 2, type: 'SALE_CONFIRMATION', inventory_id: 'INV1', detail: { available_quantity: -1 }, external_references: [{ type: 'shipment_id', value: '48700000000' }] },
      ] });
    }
    return json(403, {});
  };
  const r = await returnLookup('{"id":"48756535170","t":"lm"}', { http, store: fullStore, tokenFor: async () => 't', accounts, withDebug: true });
  assert.equal(r.found, false);
  assert.equal(r.reason, 'envio_full');
  assert.equal(r.account, 'COMARG');
  assert.equal(r.operacion_full, 'WITHDRAWAL_DELIVERY');
  assert.deepEqual(r.lines, [{ sku: 'TIM-W-MINI-NG', description: 'Timbre Inalambrico Con Camara', qty: 2, item_id: 'MLA3636840580' }]);
  assert.ok(!seen.some((u) => u.includes('seller_id=2&inventory')), 'la cuenta sin Full no se consulta');
});

test('10/12: si ninguna operación de Full lo menciona, sigue sin encontrarse', async () => {
  const fullStore = { select: async (q) => q.includes('logistic_type') ? [{ id: 'MLA1', seller_id: 1, inventory_id: 'INV1', sku: 'X' }] : [] };
  const http = async (url) => url.includes('/stock/fulfillment') ? json(200, { results: [{ id: 9, inventory_id: 'INV1', external_references: [{ value: '1' }] }] }) : json(404, {});
  const r = await returnLookup('48756535170', { http, store: fullStore, tokenFor: async () => 't', accounts });
  assert.equal(r.found, false);
  assert.equal(r.reason, undefined);
});
