// 03/12 · Cuentas corrientes de clientes y proveedores: prueba de SOLO LECTURA de rutas de Contabilium (respuestas simuladas).
import test from 'node:test';
import assert from 'node:assert/strict';
import { amountOf, companiesToProbe, contabiliumCuentasCron, cuentasPaths, probeCompany, saldoRow, summarizeBody, CUENTAS_KEY } from '../lib/contabilium-cuentas.mjs';
import { PG_CRON_ALLOWED } from '../lib/pg-cron-auth.mjs';

const ENV = { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'k', CRON_SECRET: 'secreto-de-prueba',
  CONTABILIUM_POLIPLAST_CLIENT_ID: 'a', CONTABILIUM_POLIPLAST_CLIENT_SECRET: 'b', CONTABILIUM_COMARG_CLIENT_ID: 'a', CONTABILIUM_COMARG_CLIENT_SECRET: 'b' };
const res = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)), headers: { get: () => '' } });

test('importes y saldos: texto de Contabilium, moneda por nombre de campo o por IDMoneda, sin datos personales', () => {
  assert.equal(amountOf('1.066.400,50'), 1066400.5);
  assert.equal(amountOf(12.5), 12.5);
  assert.equal(amountOf(''), null);
  assert.equal(saldoRow({ Id: 1, RazonSocial: 'X', Email: 'a@b' }), null, 'sin campo de saldo no hay fila');
  const row = saldoRow({ Id: 7, RazonSocial: 'MAS TIN', NroDoc: '30-1', Email: 'x@y', SaldoPesos: '441.045,00', SaldoDolares: 155939.96 });
  assert.deepEqual({ ...row, campos: undefined }, { id: '7', nombre: 'MAS TIN', ARS: 441045, USD: 155939.96, campos: undefined });
  assert.equal(saldoRow({ ID: 3, Nombre: 'P', Saldo: 10, IDMoneda: 12756 }).USD, 10);
  const summary = summarizeBody({ Items: [{ Id: 1, RazonSocial: 'A', Saldo: '5,00' }], TotalItems: 120, TotalPage: 3 });
  assert.equal(summary.filas, 120);
  assert.equal(summary.paginas, 3);
  assert.deepEqual(summary.campos, ['Id', 'RazonSocial', 'Saldo']);
  assert.equal(summary.saldos[0].ARS, 5);
});

test('rutas: ids escondidos en lo que se guarda, nunca dentro de una fecha; solo GET', () => {
  const routes = cuentasPaths({ cliente: '2025', proveedor: '01', desde: '2025-01-01', hasta: '2026-12-01' });
  assert.ok(routes.some((row) => row.shown === '/api/clientes/{cliente}'));
  assert.ok(routes.some((row) => row.shown === '/api/proveedores/obtener?id={proveedor}'));
  assert.ok(routes.some((row) => row.shown.includes('fechaDesde=2025-01-01&fechaHasta=2026-12-01')), 'la fecha queda intacta');
  assert.ok(routes.filter((row) => row.confirmada).length >= 2);
  assert.equal(cuentasPaths({}).some((row) => row.path.includes('{')), false, 'sin ids no se prueban rutas por id');
});

test('empresas: la pedida o las que hace más que no se prueban', () => {
  assert.deepEqual(companiesToProbe({}, 'comarg'), ['COMARG']);
  assert.deepEqual(companiesToProbe({}, 'OTRA'), []);
  const order = companiesToProbe({ POLIPLAST: { at: '2026-12-03' }, COMARG: { at: '2026-12-01' } });
  assert.deepEqual(order.slice(-2), ['COMARG', 'POLIPLAST']);
  assert.ok(PG_CRON_ALLOWED.has('contabilium-cuentas'), 'pg_cron lo puede llamar');
});

function fakeContabilium({ calls }) {
  return async (url, options = {}) => {
    calls.push({ url: String(url), method: options.method || 'GET' });
    if (String(url).endsWith('/token')) return res({ access_token: 't' });
    if (String(url).startsWith('https://db.test')) {
      if (String(url).includes('contabilium_comprobantes')) return res([{ cliente_id: '4282668' }]);
      if (options.method === 'POST') return res(null, 201);
      return res([]);
    }
    const path = String(url).replace('https://rest.contabilium.com', '');
    if (path.startsWith('/api/proveedores/search')) {
      const page = Number(/page=(\d+)/.exec(path)?.[1] || 1);
      return res({ Items: [{ Id: 500 + page, RazonSocial: `PROV ${page}`, NroDoc: '30-9', Email: 'p@q', Saldo: page === 1 ? '1.000,00' : 0 }], TotalItems: 2, TotalPage: 2 });
    }
    if (path.startsWith('/api/proveedores/obtener')) return res({ Id: 501, RazonSocial: 'PROV 1', Telefono: '11' });
    if (path.startsWith('/api/clientes/search')) return res({ Items: [{ Id: 1, RazonSocial: 'C' }], TotalItems: 1, TotalPage: 1 });
    if (path.startsWith('/api/compras/search')) return res('<html>404</html>', 404);
    return res({ Message: 'No HTTP resource was found' }, 404);
  };
}

test('una empresa: solo GET a Contabilium, junta saldos por proveedor siguiendo páginas, y lo que no existe da 404', async () => {
  const calls = [];
  const db = { select: async (path) => (path.includes('contabilium_comprobantes') ? [{ cliente_id: '4282668' }] : []), upsert: async () => {} };
  const result = await probeCompany('POLIPLAST', ENV, fakeContabilium({ calls }), db, { now: () => 1_700_000_000_000 });
  const toApi = calls.filter((call) => call.url.startsWith('https://rest.contabilium.com') && !call.url.endsWith('/token'));
  assert.ok(toApi.length > 20);
  assert.ok(toApi.every((call) => call.method === 'GET'), 'la prueba nunca escribe en Contabilium');
  assert.ok(result.responden.includes('/api/proveedores/search?filtro=&page=1&pageSize=50'));
  assert.ok(result.responden.includes('/api/proveedores/obtener?id={proveedor}'));
  const prov = result.results.find((row) => row.path.startsWith('/api/proveedores/search'));
  assert.deepEqual(prov.saldos, [{ id: '501', nombre: 'PROV 1', ARS: 1000, USD: 0 }], 'la página 2 se leyó y su saldo 0 no se guarda');
  assert.equal(prov.filasConCampoSaldo, 2);
  assert.equal(JSON.stringify(result).includes('p@q') || JSON.stringify(result).includes('30-9'), false, 'sin mail ni CUIT');
  const compras = result.results.find((row) => row.path.startsWith('/api/compras/search'));
  assert.deepEqual([compras.status, compras.error], [404, 'html']);
  assert.ok(result.conSaldos.length >= 1);
});

test('cron: pide CRON_SECRET, prueba la empresa pedida y guarda en crm_system_status', async () => {
  const calls = [];
  const saved = [];
  const db = { select: async (path) => (path.includes('contabilium_comprobantes') ? [{ cliente_id: '1' }] : [{ detail: { empresas: { POLIOCHO: { at: 'x' } } } }]), upsert: async (table, rows) => saved.push({ table, rows }) };
  const denied = await contabiliumCuentasCron({ headers: {}, query: {} }, ENV, fakeContabilium({ calls }), { db });
  assert.equal(denied.status, 401);
  const bad = await contabiliumCuentasCron({ headers: { authorization: `Bearer ${ENV.CRON_SECRET}` }, query: { empresa: 'NADA' } }, ENV, fakeContabilium({ calls }), { db });
  assert.equal(bad.status, 400);
  const ok = await contabiliumCuentasCron({ headers: { authorization: `Bearer ${ENV.CRON_SECRET}` }, query: { empresa: 'COMARG' } }, ENV, fakeContabilium({ calls }), { db });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.resumen[0].company, 'COMARG');
  const last = saved.at(-1);
  assert.equal(last.table, 'crm_system_status');
  assert.equal(last.rows[0].key, CUENTAS_KEY);
  assert.ok(last.rows[0].detail.empresas.COMARG.responden.length > 0);
  assert.ok(last.rows[0].detail.empresas.POLIOCHO, 'lo ya probado de otras empresas se conserva');
});
