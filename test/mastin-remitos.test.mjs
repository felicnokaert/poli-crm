import test from 'node:test';
import assert from 'node:assert/strict';
import { cambioNuevo, estadoTexto, linkMastin, ordenar, rutaArchivo, validarCarga } from '../src/mastin-remitos.mjs';
import { claveValida, hashClave, limpiarCambio, nuevaClave, paraMastin, mastinPublicHandler } from '../lib/mastin-remitos.mjs';

test('estado y fecha se leen claro', () => {
  assert.equal(estadoTexto({ estado: 'sale', fecha_estimada: '2026-12-09' }), 'Sale el 09/12/2026');
  assert.equal(estadoTexto({ estado: 'pendiente' }), 'Pendiente');
  assert.equal(estadoTexto({ estado: 'preparacion', fecha_estimada: '2026-12-10' }), 'En preparación · estimado 10/12/2026');
});

test('«Nuevo» solo si Abigail cambió después de que lo miramos', () => {
  assert.equal(cambioNuevo({}), false);
  assert.equal(cambioNuevo({ mastin_at: '2026-12-07T15:00:00Z' }), true);
  assert.equal(cambioNuevo({ mastin_at: '2026-12-07T15:00:00Z', visto_at: '2026-12-07T16:00:00Z' }), false);
  assert.equal(ordenar([{ id: 'a', created_at: '2' }, { id: 'b', created_at: '1', mastin_at: '2026-12-07T15:00:00Z' }])[0].id, 'b');
});

test('el link lleva la clave en el #', () => {
  assert.equal(linkMastin('https://poli-crm.vercel.app/', 'abc_DEF-123'), 'https://poli-crm.vercel.app/mastin/#k=abc_DEF-123');
});

test('cargar remito: cliente obligatorio, archivo PDF o foto', () => {
  assert.ok(validarCarga({}).error);
  assert.ok(validarCarga({ cliente: 'GAGLIO' }, { type: 'text/html', size: 10 }).error);
  const { row } = validarCarga({ cliente: ' GAGLIO MARCELO L. ', numero: '0002-00001458', sistemas: '250 ISO PM\n220 SP-618' }, { type: 'application/pdf', size: 1000 });
  assert.equal(row.cliente, 'GAGLIO MARCELO L.');
  assert.match(rutaArchivo('Remito Gaglio ñ.pdf', new Date('2026-12-07T12:00:00Z'), () => 0.5), /^2026-12\/2026-12-07-[a-z0-9]+-Remito_Gaglio_n\.pdf$/);
});

test('la clave se valida contra el hash y un link cortado no anda', () => {
  const clave = nuevaClave();
  assert.ok(/^[A-Za-z0-9_-]{40}$/.test(clave));
  assert.equal(claveValida(clave, { hash: hashClave(clave), activo: true }), true);
  assert.equal(claveValida(clave, { hash: hashClave(clave), activo: false }), false);
  assert.equal(claveValida(clave + 'x', { hash: hashClave(clave), activo: true }), false);
  assert.equal(claveValida('', { hash: hashClave(clave) }), false);
});

test('Abigail solo cambia estado, fecha y nota', () => {
  const id = '11111111-2222-4333-8444-555555555555';
  assert.ok(limpiarCambio({ id, estado: 'borrado' }).error);
  assert.ok(limpiarCambio({ id, estado: 'sale' }).error, 'sale pide el día');
  const ok = limpiarCambio({ id, estado: 'sale', fecha_estimada: '2026-12-09', nota: 'con TNG', cliente: 'otro', archivado: true });
  assert.deepEqual(Object.keys(ok.cambios).sort(), ['estado', 'fecha_estimada', 'mastin_at', 'nota_mastin', 'updated_at']);
  const visto = paraMastin({ id, cliente: 'X', estado: 'salio', created_by: 'secreto', pdf_path: 'a/b.pdf' });
  assert.equal('created_by' in visto, false);
  assert.equal('pdf_path' in visto, false);
});

test('sin clave válida el link no devuelve nada', async () => {
  const clave = nuevaClave();
  const http = async (url) => ({ ok: true, json: async () => (String(url).includes('crm_system_status') ? [{ detail: { hash: hashClave(clave), activo: true } }] : [{ id: '1', cliente: 'GAGLIO', estado: 'pendiente' }]) });
  const env = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' };
  const respuesta = () => { const r = { headers: {}, setHeader(k, v) { r.headers[k] = v; }, status(s) { r.code = s; return r; }, json(b) { r.body = b; return r; } }; return r; };
  const mal = respuesta();
  await mastinPublicHandler({ method: 'GET', query: { mastin: 'lista' }, headers: { 'x-mastin-key': 'otra-clave-que-no-es-la-correcta-xxxxxxxx' } }, mal, env, http, () => 1);
  assert.equal(mal.code, 401);
  const bien = respuesta();
  await mastinPublicHandler({ method: 'GET', query: { mastin: 'lista' }, headers: { 'x-mastin-key': clave } }, bien, env, http, () => 2);
  assert.equal(bien.code, 200);
  assert.equal(bien.body.remitos[0].cliente, 'GAGLIO');
});
