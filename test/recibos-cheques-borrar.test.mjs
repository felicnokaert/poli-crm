import test from 'node:test';
import assert from 'node:assert/strict';
import { cambiosDe, faltantes } from '../src/recibos-bandeja.mjs';
import { borrarDescartados } from '../lib/recibos-borrar.mjs';

test('Cheques: la referencia son los números de los cheques y cada uno pide número e importe', () => {
  const borrador = { fecha: '2026-12-10', importe: '300', cliente_id: 'c', unidad_id: 'u', tipo: 'cheque', moneda: 'ARS', referencia: '' };
  const c = cambiosDe({}, borrador, [{ nro: '111' }, { nro: '222' }]);
  assert.equal(c.referencia, '111, 222');
  const ok = { fecha_pago: '2026-12-20', fecha_emision: '2026-12-01' };
  assert.ok(faltantes(borrador, [{ ...ok, nro: '' }]).some((f) => /número del cheque/.test(f)));
  assert.ok(faltantes(borrador, [{ ...ok, nro: '1', importe: 100 }, { ...ok, nro: '2' }]).some((f) => /importe de cada cheque/.test(f)));
  assert.deepEqual(faltantes(borrador, [{ ...ok, nro: '1', importe: 100 }, { ...ok, nro: '2', importe: '200' }]), []);
  assert.equal(cambiosDe({}, { ...borrador, tipo: 'transferencia', referencia: 'OP9' }, [{ nro: '1' }]).referencia, 'OP9');
});

test('Borrar descartados: solo descartados, sin recibo ni caja, y borra el archivo', async () => {
  const llamadas = [];
  const http = async (url, init = {}) => {
    const u = String(url); const m = init.method || 'GET';
    llamadas.push(`${m} ${decodeURIComponent(u)}`);
    const j = (x) => new Response(JSON.stringify(x), { status: 200 });
    if (m === 'GET' && u.includes('/pagos?select=id,orden_pago_id')) return j([{ id: '11111111-1111-1111-1111-111111111111', archivo_path: '2026-12/a.pdf' }, { id: '22222222-2222-2222-2222-222222222222' }]);
    if (m === 'GET' && u.includes('/recibos?')) return j([{ pago_id: '22222222-2222-2222-2222-222222222222' }]);
    if (m === 'GET') return j([]);
    if (m === 'DELETE') return new Response(null, { status: 204 });
    return j([]);
  };
  const r = await borrarDescartados({ body: { todos: true } }, { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' }, http);
  assert.deepEqual([r.body.borrados, r.body.salteados], [1, 1]);
  assert.ok(llamadas.some((l) => l.startsWith('DELETE') && l.includes('/pagos?id=in.(11111111')));
  assert.ok(!llamadas.some((l) => l.startsWith('DELETE') && l.includes('22222222')));
  assert.ok(llamadas.some((l) => l.startsWith('DELETE') && l.includes('/storage/v1/object/recibos-comprobantes')));
  assert.ok(llamadas.some((l) => l.includes('estado=eq.descartado')));
});
