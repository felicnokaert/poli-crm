import test from 'node:test';
import assert from 'node:assert/strict';
import { conFamilia, familiasDeProductos, familiasGuardadas } from '../src/logistica/ubicaciones-sku.mjs';
import { ubicacionDe, ubicacionesDe, ubicDeposito } from '../src/logistica/preparar.mjs';
import { confirmUser } from '../lib/admin-users.mjs';

test('familias por zona: se suman, se mueven y se sacan sin tocar las otras ni los productos sueltos', () => {
  const fams = familiasDeProductos([{ sku: 'PG-30GR-NE', name: 'Pigmento' }, { sku: 'PG-100' }, { sku: 'BL-20L' }, { sku: 'SINGUION' }]);
  assert.deepEqual(fams.map((f) => [f.prefijo, f.productos]), [['PG-', 2], ['BL-', 1]]);
  let v = { skus: { 'PG-100': { zona: 'B', pasillo: '1' } }, familias: [{ prefijo: 'BL-', zona: 'C', pasillo: '2' }] };
  v = conFamilia(v, { prefijo: 'PG-', zona: 'A', pasillo: '3', prep: '' });
  assert.equal(familiasGuardadas(v).length, 2);
  assert.deepEqual(ubicacionDe('PG-30GR-NE', ubicacionesDe(ubicDeposito(v))), { prep: '', zona: 'A', pasillo: '3' });
  assert.equal(ubicacionDe('PG-100', ubicacionesDe(ubicDeposito(v))).zona, 'B');
  v = conFamilia(v, { prefijo: 'PG-', zona: '', pasillo: '' });
  assert.deepEqual(familiasGuardadas(v).map((f) => f.prefijo), ['BL-']);
  const mdq = conFamilia(v, { prefijo: 'PG-', zona: 'A' }, 'mdq');
  assert.deepEqual(familiasGuardadas(mdq).map((f) => f.prefijo), ['BL-']);
  assert.deepEqual(familiasGuardadas(mdq, 'mdq').map((f) => f.prefijo), ['PG-']);
});

test('confirmar mail: solo mails de la empresa y sin tocar otra cosa', async () => {
  const id = '11111111-2222-3333-4444-555555555555';
  const llamadas = [];
  const http = (user) => async (url, opts = {}) => { llamadas.push([opts.method || 'GET', opts.body || '']); return new Response(JSON.stringify(user), { status: 200 }); };
  const env = { SUPABASE_URL: 'https://x', SUPABASE_SERVICE_ROLE_KEY: 'k' };
  assert.equal((await confirmUser(id, env, http({ email: 'otro@gmail.com' }))).status, 400);
  llamadas.length = 0;
  const ok = await confirmUser(id, env, http({ email: 'marcos@grupopoliplast.com.ar', email_confirmed_at: null }));
  assert.equal(ok.body.ok, true);
  assert.deepEqual(llamadas[1], ['PUT', JSON.stringify({ email_confirm: true })]);
  assert.equal((await confirmUser('nada', env, http({}))).status, 400);
});
