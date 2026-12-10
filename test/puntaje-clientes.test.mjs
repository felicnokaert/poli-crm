import test from 'node:test';
import assert from 'node:assert/strict';
import { puntajeOp } from '../lib/puntaje-clientes.mjs';

function fakeStore() {
  let detail = null;
  return {
    select: async () => (detail ? [{ detail }] : []),
    upsert: async (_t, rows) => { detail = rows[0].detail; },
    get detail() { return detail; },
  };
}

test('ajuste del puntaje por el trato: guarda, limita a ±20, lista y se borra en 0', async () => {
  const store = fakeStore();
  const caller = { email: 'nahuel@grupopoliplast.com.ar' };
  const now = () => new Date('2026-12-10T21:00:00Z');
  let r = await puntajeOp({ body: { op: 'puntaje-ajuste', key: 'POLIOCHO|123', puntos: 35, nota: 'fidelizado' } }, {}, fetch, { caller, store, now });
  assert.equal(r.status, 200);
  assert.deepEqual(store.detail.ajustes['POLIOCHO|123'], { puntos: 20, nota: 'fidelizado', por: caller.email, at: '2026-12-10T21:00:00.000Z' });
  r = await puntajeOp({ body: { op: 'puntaje-ajustes' } }, {}, fetch, { caller, store });
  assert.equal(r.body.ajustes['POLIOCHO|123'].puntos, 20);
  r = await puntajeOp({ body: { op: 'puntaje-ajuste', key: 'POLIOCHO|123', puntos: 0, nota: '' } }, {}, fetch, { caller, store, now });
  assert.deepEqual(store.detail.ajustes, {});
  r = await puntajeOp({ body: { op: 'puntaje-ajuste', key: 'sin-barra', puntos: 5 } }, {}, fetch, { caller, store, now });
  assert.equal(r.status, 400);
});
