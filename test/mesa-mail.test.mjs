import test from 'node:test';
import assert from 'node:assert/strict';
import { mesaMail } from '../src/mesa-mail.mjs';
import { parseMinutes } from '../src/mesa-chica.mjs';
import { mandarActaMesa } from '../lib/mesa-chica.mjs';
import { fixedCalendar } from '../lib/working-day.mjs';

const ACTA = parseMinutes(JSON.stringify({
  resumen: 'Ventas bien, cobros atrasados.',
  top5: [{ id: 'p1', titulo: 'Cobrar a los 3 que deben más de 60 días', area: 'cobranzas', quien: 'Guadalupe' }],
  decisiones: [{ titulo: 'Subir precio del R-29', areas: ['ventas'], porque: 'costo nuevo' }],
  automatizaciones: [{ nombre: 'Envío automático de Gmail', uso: 'usar', porque: 'está hecho y nadie lo usa', quien: 'Yuliani' }, { nombre: 'x', uso: 'cualquiera' }],
}));

test('acta del CEO por mail: prioridades, preguntas, decisiones, automatizaciones e ideas, en texto simple', () => {
  assert.equal(ACTA.automatizaciones[1].uso, 'probar', 'un uso desconocido queda en «probar»');
  const { subject, body } = mesaMail(ACTA, { dia: '2026-12-11', preguntas: ['¿Cuánto saldo mínimo?'], ideas: ['Kits armados los viernes'] });
  assert.match(subject, /^Mesa del CEO 11\/12\/2026 · 1\) Cobrar/);
  assert.match(body, /1\. Cobrar a los 3 .*responsable: Guadalupe/);
  assert.match(body, /PREGUNTAS PARA VOS[\s\S]*¿Cuánto saldo mínimo\?/);
  assert.match(body, /Usarla ya: Envío automático de Gmail .*\(la usaría Yuliani\)/);
  assert.match(body, /IDEAS NUEVAS EN ESTUDIO\n- Kits armados/);
  assert.match(body, /app\.grupopoliplast\.com\.ar/);
});

const fakeStore = (status = []) => ({
  writes: [],
  async select(path) { if (path.includes('mail-alerts')) return []; if (path.includes('mesa-ceo-mail')) return status; if (path.startsWith('gmail_accounts')) return [{ email: 'info@grupopoliplast.com.ar', refresh_token: 'r' }]; return []; },
  async upsert(table, rows) { this.writes.push({ table, rows }); },
});
const ENV = { GOOGLE_CLIENT_ID: 'c', GOOGLE_CLIENT_SECRET: 's' };

test('acta por mail: a felipe@ desde info@, una vez por día y nunca en día no hábil', async () => {
  const sent = [];
  const http = async (url, options = {}) => { sent.push({ url: String(url), body: options.body }); return new Response(JSON.stringify(String(url).includes('token') ? { access_token: 't' } : { id: '1' }), { status: 200 }); };
  const store = fakeStore();
  const ok = await mandarActaMesa(ENV, http, store, { acta: ACTA, dia: '2026-12-11', calendar: fixedCalendar() });
  assert.equal(ok.ok, true);
  assert.equal(ok.para, 'felipe@grupopoliplast.com.ar');
  assert.equal(store.writes[0].rows[0].detail.dia, '2026-12-11');
  const again = await mandarActaMesa(ENV, http, fakeStore([{ detail: { dia: '2026-12-11' } }]), { acta: ACTA, dia: '2026-12-11', calendar: fixedCalendar() });
  assert.equal(again.skipped, 'ya salió');
  const sabado = await mandarActaMesa(ENV, http, fakeStore(), { acta: ACTA, dia: '2026-12-12', calendar: fixedCalendar({ '2026-12-12': 'sábado' }) });
  assert.match(sabado.skipped, /no hábil/);
});
