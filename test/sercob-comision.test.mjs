// 07/12 · Comisión de SERCOB (cuenta de tercero): validación, sin migración, sin permiso e historial.
import test from 'node:test';
import assert from 'node:assert/strict';
import { comisionesTercero, guardarComisionTercero } from '../src/cobros-data.mjs';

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
  return { calls, from: builder };
}
const op = (q, name) => q.ops.find(([n]) => n === name);

test('comisión de SERCOB: valida, guarda, lee el historial y avisa sin migración o sin permiso', async () => {
  const ok = fakeDb(() => ({ data: [{ pct: 5, desde: '2026-12-01' }], error: null }));
  assert.match((await guardarComisionTercero(ok, { pct: '150', desde: '2026-12-01' })).aviso, /porcentaje/);
  assert.match((await guardarComisionTercero(ok, { pct: '5', desde: '' })).aviso, /fecha/);
  assert.equal((await guardarComisionTercero(ok, { pct: '4,5', desde: '2026-12-01' }, { id: 'u', email: 'juanmanuel@grupopoliplast.com.ar' })).ok, true);
  const ins = ok.calls.find((q) => q.table === 'terceros_comisiones' && op(q, 'insert'));
  assert.deepEqual(op(ins, 'insert')[1], { tercero: 'SERCOB', pct: 4.5, desde: '2026-12-01', nota: null, creado_por: 'u', creado_email: 'juanmanuel@grupopoliplast.com.ar' });
  assert.deepEqual((await comisionesTercero(ok)).historial, [{ pct: 5, desde: '2026-12-01' }]);
  const sinMig = fakeDb(() => ({ data: null, error: { code: 'PGRST205', message: 'Could not find the table' } }));
  assert.equal((await comisionesTercero(sinMig)).sinMigracion, true);
  assert.match((await guardarComisionTercero(sinMig, { pct: '5', desde: '2026-12-01' })).aviso, /migración/);
  const sinPermiso = fakeDb(() => ({ data: null, error: { code: '42501', message: 'new row violates row-level security policy' } }));
  assert.match((await guardarComisionTercero(sinPermiso, { pct: '5', desde: '2026-12-01' })).aviso, /administradores o Administrativo/);
});
