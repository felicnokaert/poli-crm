import test from 'node:test';
import assert from 'node:assert/strict';
import { enHorario, cambiaron, contabiliumRecentCron } from '../lib/contabilium-recent.mjs';

test('Contabilium cada 5 min: horario de trabajo (lun a sáb, 7 a 21 hora argentina)', () => {
  assert.equal(enHorario(Date.parse('2026-11-30T13:00:00Z')), true); // lunes 10:00 ART
  assert.equal(enHorario(Date.parse('2026-11-30T03:00:00Z')), false); // lunes 00:00 ART
  assert.equal(enHorario(Date.parse('2026-11-29T15:00:00Z')), false); // domingo
});

test('Contabilium cada 5 min: solo se relee el detalle de lo nuevo o cambiado (p. ej. COT con otra fecha)', () => {
  const nuevos = [{ company: 'A', id: '1', fecha: '2026-11-30', tipo: 'COT', numero: '0009-77', total: 10 }, { company: 'A', id: '2', fecha: '2026-11-30', tipo: 'FCA', numero: 'x', total: 5 }, { company: 'A', id: '3', fecha: '2026-11-30', tipo: 'FCA', numero: 'y', total: 7 }];
  const guardados = [{ company: 'A', id: '1', fecha: '2026-10-30', tipo: 'COT', numero: '0009-77', total: 10 }, { company: 'A', id: '2', fecha: '2026-11-30', tipo: 'FCA', numero: 'x', total: 5 }];
  assert.deepEqual(cambiaron(nuevos, guardados).map((r) => r.id), ['1', '3']);
});

test('Contabilium cada 5 min: sin token correcto no corre', async () => {
  const http = async () => ({ ok: true, json: async () => [{ token: 'abc' }] });
  const r = await contabiliumRecentCron({ headers: { 'x-cron-token': 'otro' } }, { SUPABASE_URL: 'https://x', SUPABASE_SERVICE_ROLE_KEY: 'k' }, http);
  assert.equal(r.status, 401);
  const ok = await contabiliumRecentCron({ headers: { 'x-cron-token': 'abc' } }, { SUPABASE_URL: 'https://x', SUPABASE_SERVICE_ROLE_KEY: 'k' }, http, { now: () => Date.parse('2026-11-29T15:00:00Z') });
  assert.equal(ok.body.skipped, 'fuera de horario');
});
