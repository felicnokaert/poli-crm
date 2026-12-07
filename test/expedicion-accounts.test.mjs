// 7/12: dos cuentas compartidas de Expedición (Villa Domínico y Mar del Plata) con los mismos recortes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { defaultExpeditionWho, isExpedicionEmail } from '../src/expedicion-accounts.mjs';
import { FIXED_ROLES } from '../lib/assistant-scope.mjs';
import { noteRole, isRoleAdmin } from '../lib/role-admins.mjs';

test('las dos cuentas son Expedición; el resto no', () => {
  assert.ok(isExpedicionEmail('expedicion@grupopoliplast.com.ar'));
  assert.ok(isExpedicionEmail(' Braian@grupopoliplast.com.ar '));
  assert.ok(!isExpedicionEmail('diegoraul@grupopoliplast.com.ar'));
  assert.equal(FIXED_ROLES['braian@grupopoliplast.com.ar'], 'expedicion');
});

test('Mar del Plata arranca como Braian en Mar del Plata; Villa Domínico pregunta quién sos', () => {
  assert.deepEqual(defaultExpeditionWho('braian@grupopoliplast.com.ar'), { who: 'Braian', deposit: 'Mar del Plata' });
  assert.equal(defaultExpeditionWho('expedicion@grupopoliplast.com.ar'), null);
});

test('ninguna cuenta de Expedición puede ser administradora ni el código compara con un solo mail fijo', () => {
  noteRole('braian@grupopoliplast.com.ar', 'admin');
  assert.equal(isRoleAdmin('braian@grupopoliplast.com.ar'), false);
  for (const file of ['src/App.jsx', 'src/cajas-acceso.mjs', 'lib/bcra.mjs', 'lib/purchase-import.mjs', 'lib/stock-conciliar.mjs', 'lib/pricing-engine.mjs', 'lib/ml-reclamos.mjs', 'src/user-channels.mjs']) {
    assert.ok(!/["']expedicion@grupopoliplast\.com\.ar["']/.test(readFileSync(file, 'utf8')), file);
  }
});

test('cuenta nueva sin perfil: en la app solo ve su Perfil y en el servidor no usa ningún módulo', async () => {
  const { accessAllows, PENDING_ROLE } = await import('../src/team-access.mjs');
  const { scopeAllows } = await import('../lib/assistant-scope.mjs');
  const pending = { role: PENDING_ROLE, email: 'nuevo@grupopoliplast.com.ar' };
  assert.equal(accessAllows(pending, 'profile'), true);
  for (const module of ['dashboard', 'clients', 'facturacion', 'recibos', 'settings', 'gerencia', 'entregas', 'fichar']) assert.equal(accessAllows(pending, module), false, module);
  assert.equal(scopeAllows({ admin: false, role: null, denied: new Set(), granted: new Set(), known: true }, 'clients'), false);
  assert.equal(scopeAllows({ admin: false, role: 'comercial', denied: new Set(), granted: new Set(), known: true }, 'clients'), true);
});
