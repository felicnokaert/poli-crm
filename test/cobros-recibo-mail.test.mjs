import test from 'node:test';
import assert from 'node:assert/strict';
import { mailsNuevos, registrarEnvio } from '../src/cobros-data.mjs';

test('mailsNuevos: suma solo mails válidos que el cliente no tenía', () => {
  assert.deepEqual(mailsNuevos(['A@x.com'], 'a@x.com, b@y.com; malo, c@z.ar'), ['b@y.com', 'c@z.ar']);
  assert.deepEqual(mailsNuevos([], ''), []);
});

test('registrarEnvio por mail deja el mail en la ficha del cliente (sin borrar los que tenía)', async () => {
  const updates = [];
  const db = { from: (t) => ({
    insert: async () => ({}),
    update: (row) => ({ eq: (k, v) => { updates.push({ t, row, v }); const r = Promise.resolve({}); r.eq = () => Promise.resolve({}); return r; } }),
  }) };
  await registrarEnvio(db, { recibo: { id: 'r1', cliente: { id: 'c1', emails: ['viejo@x.com'] } }, canal: 'email', destino: 'nuevo@x.com', ok: true, user: null }).catch(() => {});
  const cli = updates.find((u) => u.t === 'clientes');
  assert.ok(cli, 'actualiza clientes');
  assert.deepEqual(cli.row.emails, ['viejo@x.com', 'nuevo@x.com']);
});
