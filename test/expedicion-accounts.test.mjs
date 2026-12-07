// 7/12: dos cuentas compartidas de Expedición (Villa Domínico y Mar del Plata) con los mismos recortes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { defaultExpeditionWho, isExpedicionEmail } from '../src/expedicion-accounts.mjs';
import { FIXED_ROLES } from '../lib/assistant-scope.mjs';
import { noteRole, isRoleAdmin } from '../lib/role-admins.mjs';

test('las dos cuentas son Expedición; el resto no', () => {
  assert.ok(isExpedicionEmail('expedicion@grupopoliplast.com.ar'));
  assert.ok(isExpedicionEmail(' Expedicion2@grupopoliplast.com.ar '));
  assert.ok(!isExpedicionEmail('diegoraul@grupopoliplast.com.ar'));
  assert.equal(FIXED_ROLES['expedicion2@grupopoliplast.com.ar'], 'expedicion');
});

test('Mar del Plata arranca como Braian en Mar del Plata; Villa Domínico pregunta quién sos', () => {
  assert.deepEqual(defaultExpeditionWho('expedicion2@grupopoliplast.com.ar'), { who: 'Braian', deposit: 'Mar del Plata' });
  assert.equal(defaultExpeditionWho('expedicion@grupopoliplast.com.ar'), null);
});

test('ninguna cuenta de Expedición puede ser administradora ni el código compara con un solo mail fijo', () => {
  noteRole('expedicion2@grupopoliplast.com.ar', 'admin');
  assert.equal(isRoleAdmin('expedicion2@grupopoliplast.com.ar'), false);
  for (const file of ['src/App.jsx', 'src/cajas-acceso.mjs', 'lib/bcra.mjs', 'lib/purchase-import.mjs', 'lib/stock-conciliar.mjs', 'lib/pricing-engine.mjs', 'lib/ml-reclamos.mjs', 'src/user-channels.mjs']) {
    assert.ok(!/["']expedicion@grupopoliplast\.com\.ar["']/.test(readFileSync(file, 'utf8')), file);
  }
});
