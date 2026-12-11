import test from 'node:test';
import assert from 'node:assert/strict';
import { leerToken, linkExpreso, seguimientoHandler, tokenPara, urlSeguimiento, vistaPublica } from '../lib/seguimiento.mjs';

const S = 'secreto-de-prueba';

function res() {
  const r = { code: 0, body: null, headers: {} };
  r.setHeader = (k, v) => { r.headers[k] = v; };
  r.status = (c) => { r.code = c; return r; };
  r.json = (b) => { r.body = b; return r; };
  r.end = () => r;
  return r;
}

test('el token se valida con la firma y no sirve para otro pedido', () => {
  const t = tokenPara(123, S);
  assert.match(t, /^123-[A-Za-z0-9_-]{16}$/);
  assert.equal(leerToken(t, S), 123);
  assert.equal(leerToken(t.replace('123-', '124-'), S), null);
  assert.equal(leerToken(t, 'otra'), null);
  assert.equal(leerToken('basura', S), null);
  assert.equal(tokenPara(5, ''), '');
  assert.equal(urlSeguimiento('1-x'), 'https://app.grupopoliplast.com.ar/seguimiento/#1-x');
});

test('la vista pública no muestra datos sensibles ni estados internos', () => {
  const v = vistaPublica({ codigo: 7, cliente: 'ACME', estado: 'bloqueado', telefono: '11', direccion: 'X', cuit: '30', items: [1], bloqueo_motivo: 'deuda' }, 'OCA');
  assert.equal(v.titulo, 'En preparación');
  assert.match(v.detalle, /revisando/);
  const texto = JSON.stringify(v);
  for (const dato of ['deuda', 'telefono', 'direccion', 'cuit', 'items']) assert.ok(!texto.includes(dato), dato);
  const salio = vistaPublica({ codigo: 7, estado: 'despachado', n_guia: 'AB 1', fecha_despacho: '2026-12-10' }, 'Via Cargo');
  assert.equal(salio.titulo, 'Despachado');
  assert.equal(salio.guia, 'AB 1');
  assert.deepEqual(salio.pasos.map((p) => p.hecho), [true, true, true, false]);
  const retiro = vistaPublica({ codigo: 8, estado: 'despachado', deposito_salida: 'Mar del Plata' }, 'Retira el cliente');
  assert.equal(retiro.titulo, 'Listo para retirar');
  assert.equal(retiro.expreso, null);
  assert.equal(vistaPublica({ estado: 'cancelado' }).cancelado, true);
});

test('link del expreso solo https y con la guía', () => {
  assert.equal(linkExpreso('https://x.com/?g={guia}', 'AB 12'), 'https://x.com/?g=AB12');
  assert.equal(linkExpreso('https://x.com/?g={guia}', ''), null);
  assert.equal(linkExpreso('javascript:alert(1)', 'A'), null);
});

test('ver: token inválido da 404 y válido devuelve el pedido', async () => {
  const env = { SEGUIMIENTO_SECRET: S, SUPABASE_URL: 'https://db', SUPABASE_SERVICE_ROLE_KEY: 'k' };
  const http = async (url) => ({ ok: true, json: async () => (url.includes('entregas_pedidos') ? [{ codigo: 9, cliente: 'ACME', estado: 'impreso', expreso_id: 'e1' }] : [{ nombre: 'OCA', tracking_url: '' }]) });
  const malo = res();
  await seguimientoHandler({ method: 'GET', query: { seguimiento: 'ver', t: '9-aaaaaaaaaaaaaaaa' }, headers: {} }, malo, env, http);
  assert.equal(malo.code, 404);
  const bueno = res();
  await seguimientoHandler({ method: 'GET', query: { seguimiento: 'ver', t: tokenPara(9, S) }, headers: { 'x-forwarded-for': '1.1.1.1' } }, bueno, env, http);
  assert.equal(bueno.code, 200);
  assert.equal(bueno.body.titulo, 'En preparación');
  assert.equal(bueno.body.expreso, 'OCA');
});

test('link: pide sesión y lee el pedido con la sesión de la persona', async () => {
  const env = { SEGUIMIENTO_SECRET: S, SUPABASE_URL: 'https://db', SUPABASE_SERVICE_ROLE_KEY: 'k' };
  const sin = res();
  await seguimientoHandler({ method: 'GET', query: { seguimiento: 'link', pedido: '00000000-0000-0000-0000-000000000000' }, headers: {} }, sin, env, async () => ({}), { authenticate: async () => null });
  assert.equal(sin.code, 401);
  let usado = '';
  const http = async (url, opts) => { usado = opts.headers.Authorization; return { ok: true, json: async () => [{ codigo: 9 }] }; };
  const con = res();
  await seguimientoHandler({ method: 'GET', query: { seguimiento: 'link', pedido: '00000000-0000-0000-0000-000000000000' }, headers: { authorization: 'Bearer u' } }, con, env, http, { authenticate: async () => ({ email: 'a@b' }) });
  assert.equal(con.code, 200);
  assert.equal(usado, 'Bearer u');
  assert.equal(con.body.url, urlSeguimiento(tokenPara(9, S)));
});
