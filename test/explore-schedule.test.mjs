// Gerencia → Explorar → «Mandame esto cada lunes» (lib/explore-schedule.mjs): permisos, guardado por persona y envío.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exploreAdmin, sendDueSchedules } from '../lib/explore-schedule.mjs';
import { fixedCalendar } from '../lib/working-day.mjs';

const env = { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'k' };
function fakeHttp(store) {
  return async (url, options = {}) => {
    const u = String(url);
    if (u.includes('/rpc/gerencia_explorar')) {
      store.rpc += 1;
      return { ok: true, json: async () => [{ nivel: 0, k1: '', k2: '', usd: 100 }, { nivel: 1, k1: 'POLIPLAST', k2: '', usd: 100 }] };
    }
    if (u.includes('crm_system_status') && (!options.method || options.method === 'GET')) {
      const key = decodeURIComponent(u.split('key=eq.')[1] || '');
      return { ok: true, json: async () => (store.status[key] ? [{ detail: store.status[key] }] : []) };
    }
    if (u.endsWith('/crm_system_status') && options.method === 'POST') {
      for (const row of JSON.parse(options.body)) store.status[row.key] = row.detail;
      return { ok: true, json: async () => ({}) };
    }
    return { ok: true, json: async () => [] };
  };
}
const auth = (email) => async () => ({ id: 'u', email });

test('solo administradores y Gerencia; cada uno ve y borra solo lo suyo', async () => {
  const store = { status: {}, rpc: 0 };
  const http = fakeHttp(store);
  const denied = await exploreAdmin({ body: { op: 'list' } }, env, http, { authenticate: auth('x@grupopoliplast.com.ar'), isAdmin: () => false, scope: async () => ({ role: 'comercial' }) });
  assert.equal(denied.status, 403);
  const asGerencia = { authenticate: auth('juan@grupopoliplast.com.ar'), isAdmin: () => false, scope: async () => ({ role: 'gerencia' }) };
  const saved = await exploreAdmin({ body: { op: 'save', spec: { measure: 'usd', dim: 'razon' }, name: 'Por empresa' } }, env, http, asGerencia);
  assert.equal(saved.status, 200);
  assert.equal(saved.body.items.length, 1);
  assert.equal(saved.body.items[0].email, undefined); // la lista no devuelve mails
  assert.equal(store.status['explorar-envios'].items[0].email, 'juan@grupopoliplast.com.ar');
  const deuda = await exploreAdmin({ body: { op: 'save', spec: { measure: 'deuda', dim: 'cliente' } } }, env, http, asGerencia);
  assert.equal(deuda.status, 400);
  const other = await exploreAdmin({ body: { op: 'delete', id: saved.body.items[0].id } }, env, http, { authenticate: auth('david@grupopoliplast.com.ar'), isAdmin: () => true });
  assert.equal(other.body.items.length, 0);
  assert.equal(store.status['explorar-envios'].items.length, 1); // el de Juan sigue
});

test('el envío respeta la pausa, la hora y el día hábil', async () => {
  const store = { status: { 'explorar-envios': { items: [{ id: 'a', email: 'juan@grupopoliplast.com.ar', spec: { measure: 'usd', dim: 'razon' }, lastWeek: '' }] } }, rpc: 0 };
  const http = fakeHttp(store);
  const monday9 = Date.parse('2026-12-07T12:00:00Z'); // 9 argentinas
  const early = await sendDueSchedules({ environment: env, http, now: Date.parse('2026-12-07T10:00:00Z'), calendar: fixedCalendar() });
  assert.equal(early.skipped, 'antes de las 8');
  const holiday = await sendDueSchedules({ environment: env, http, now: monday9, calendar: fixedCalendar({ '2026-12-07': 'feriado' }) });
  assert.equal(holiday.enviadas, 0);
  // Día hábil: arma el mail con la base y, sin Gmail configurado, lo anota como error (no lo da por enviado).
  const result = await sendDueSchedules({ environment: env, http, now: monday9, calendar: fixedCalendar() });
  assert.equal(result.ok, false);
  assert.equal(store.rpc, 1);
  assert.match(store.status['explorar-envios'].items[0].lastError, /Gmail/);
  assert.equal(store.status['explorar-envios'].items[0].lastWeek, '');
  store.status['automations-pause'] = { paused: true };
  const paused = await sendDueSchedules({ environment: env, http, now: monday9, calendar: fixedCalendar() });
  assert.match(paused.skipped, /pausa/);
});
