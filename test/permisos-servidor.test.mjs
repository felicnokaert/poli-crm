// QA de permisos (06/12): lo que la pantalla muestra a cada perfil tiene que coincidir con lo que el servidor deja hacer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROLES } from '../src/poliplast-app-plan.mjs';
import { accessAllows } from '../src/team-access.mjs';
import { scopeHasChild, scopeHasModule } from '../lib/assistant-scope.mjs';
import { canReadRecibos } from '../lib/recibos-api.mjs';
import { ADMIN_EMAILS, isAdminEmail } from '../lib/admin-users.mjs';
import { CHANNEL_ADMINS, isChannelAdmin } from '../src/user-channels.mjs';
import { assistantAi } from '../lib/assistant-ai.mjs';

const PERFILES = ['admin', 'gerencia', 'jefe_ventas', 'comercial', 'administrativo', 'deposito', 'expedicion'];
const scopeOf = (role, { denied = [], granted = [] } = {}) => (role === 'admin'
  ? { admin: true, role: 'admin', denied: new Set(), known: true }
  : { admin: false, role, denied: new Set(denied), granted: new Set(granted), roleChanges: {}, known: true });

test('los 7 perfiles existen y cada uno se prueba acá', () => {
  assert.deepEqual(ROLES.map((role) => role.id), PERFILES);
});

test('módulo en pantalla = módulo en el servidor, para los 7 perfiles', () => {
  for (const role of PERFILES) {
    for (const module of ['compras', 'recibos', 'gastos', 'facturacion', 'gerencia', 'stock']) {
      assert.equal(scopeHasModule(scopeOf(role), module), accessAllows({ role, overrides: {} }, module), `${role} · ${module}`);
    }
  }
});

test('pestaña de Gerencia en pantalla = en el servidor', () => {
  for (const role of PERFILES) {
    for (const tab of [['resumen', 'Resumen'], ['administracion', 'Administración'], ['explorar', 'Explorar']]) {
      assert.equal(scopeHasChild(scopeOf(role), `gerencia.${tab[0]}`), accessAllows({ role, overrides: {} }, 'gerencia', tab[1]), `${role} · ${tab[0]}`);
    }
  }
});

test('cajas y resumen de Recibos: Gerencia sí, Jefe de depósito (sin Gerencia desde el 6/12) no', () => {
  assert.equal(canReadRecibos(scopeOf('gerencia'), 'cajas'), true);
  assert.equal(canReadRecibos(scopeOf('gerencia', { denied: ['recibos'] }), 'cajas'), true, 'a David se le sacó Recibos y sigue viendo cajas en Gerencia');
  assert.equal(canReadRecibos(scopeOf('deposito'), 'cajas'), false, 'deposito no tiene Gerencia');
  assert.equal(canReadRecibos(scopeOf('deposito'), 'resumen'), false);
  assert.equal(canReadRecibos(scopeOf('deposito', { granted: ['gerencia', 'gerencia.administracion'] }), 'cajas'), true, 'si se la tildan, la ve');
  assert.equal(canReadRecibos(scopeOf('gerencia', { denied: ['recibos', 'gerencia.resumen', 'gerencia.administracion'] }), 'cajas'), false);
  assert.equal(canReadRecibos(scopeOf('expedicion'), 'cajas'), false);
  assert.equal(canReadRecibos(scopeOf('comercial'), 'resumen'), false);
  assert.equal(canReadRecibos(scopeOf('administrativo'), 'pagos'), true);
});

test('expedición nunca tiene facturación, costos, compras, recibos ni gerencia', () => {
  for (const module of ['facturacion', 'compras', 'recibos', 'gastos', 'gerencia', 'stock', 'sales', 'clients']) {
    assert.equal(scopeHasModule(scopeOf('expedicion'), module), false, module);
    assert.equal(accessAllows({ role: 'expedicion', overrides: {} }, module), false, module);
  }
});

test('Yuliani y marketing@ no son administradores por lista fija', () => {
  for (const mail of ['yuliani@grupopoliplast.com.ar', 'marketing@grupopoliplast.com.ar']) {
    assert.equal(ADMIN_EMAILS.includes(mail), false);
    assert.equal(CHANNEL_ADMINS.includes(mail), false);
    assert.equal(isAdminEmail(mail), false);
    assert.equal(isChannelAdmin(mail), false);
  }
});

const env = { SUPABASE_URL: 'https://db', SUPABASE_SERVICE_ROLE_KEY: 'svc', ANTHROPIC_API_KEY: 'k' };
const json = (body, status = 200) => ({ ok: status < 300, status, json: async () => body });
function httpFor(email) {
  const calls = [];
  const http = async (url) => {
    calls.push(url);
    if (url.endsWith('/auth/v1/user')) return json({ id: 'u1', email, email_confirmed_at: '2026-01-01T00:00:00Z' });
    if (url.includes('app_user_roles')) return json([]);
    if (url === 'https://api.anthropic.com/v1/messages') return json({ content: [{ type: 'text', text: '{"veredicto":"correcta"}' }], usage: { input_tokens: 1, output_tokens: 1 } });
    return json([]);
  };
  return { http, calls };
}
const ask = (mode) => ({ headers: { authorization: 'Bearer t' }, body: { action: 'assistant', mode, question: 'x', realAnswer: 'a', aiAnswer: 'b', product: 'p', topic: 't', pairs: [] } });

test('modos juez y redactar (sin tope diario): solo administradores', async () => {
  for (const mode of ['juez', 'redactar']) {
    const brenda = httpFor('brenda@grupopoliplast.com.ar');
    const result = await assistantAi(ask(mode), env, brenda.http);
    assert.equal(result.status, 403, mode);
    assert.equal(brenda.calls.includes('https://api.anthropic.com/v1/messages'), false, `${mode}: no gasta crédito`);
  }
  const felipe = httpFor('felipe@grupopoliplast.com.ar');
  const ok = await assistantAi(ask('juez'), env, felipe.http);
  assert.notEqual(ok.status, 403);
});
