import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Etiquetas.jsx importa CSS y React: se prueban las dos funciones puras copiándolas del archivo (mismo código).
const src = readFileSync(new URL('../src/logistica/Etiquetas.jsx', import.meta.url), 'utf8');
const bloque = src.slice(src.indexOf('export const BUSCAR_MAX'), src.indexOf('function Historial({'));
const mod = await import('data:text/javascript,' + encodeURIComponent(bloque));
const { coincideEscaneo, buscarEscaneos, BUSCAR_MAX } = mod;

const esc = { envio: '46012345678', por: 'Marcos', creado: '2026-12-04T12:00:00Z', lineas: [{ sku: 'PS-PU46-1', qty: 2 }] };

test('coincideEscaneo: etiqueta, preparador o SKU', () => {
  assert.ok(coincideEscaneo(esc, '12345'));
  assert.ok(coincideEscaneo(esc, 'marc'));
  assert.ok(coincideEscaneo(esc, 'pu46'));
  assert.ok(!coincideEscaneo(esc, 'neyen'));
  assert.ok(coincideEscaneo(esc, ''));
});

function dbFalsa(respuestas) {
  const pedidos = [];
  const db = { from(tabla) {
    const q = { tabla, filtros: [] };
    pedidos.push(q);
    const cadena = {
      select(c) { q.cols = c; return cadena; },
      or(f) { q.filtros.push(['or', f]); return cadena; },
      contains(col, v) { q.filtros.push(['contains', col, v]); return cadena; },
      order() { return cadena; },
      limit(n) { q.limit = n; return Promise.resolve(respuestas.shift()); },
    };
    return cadena;
  } };
  return { db, pedidos };
}

test('buscarEscaneos: busca en todo el historial por etiqueta/preparador y por SKU exacto, sin repetir', async () => {
  const a = { envio: '1', creado: '2026-12-01T10:00:00Z' };
  const b = { envio: '2', creado: '2026-12-03T10:00:00Z' };
  const { db, pedidos } = dbFalsa([{ data: [a] }, { data: [a, b] }]);
  const filas = await buscarEscaneos(db, 'ps-pu46-1');
  assert.deepEqual(filas.map((e) => e.envio), ['2', '1']);
  assert.equal(pedidos[0].tabla, 'etq_escaneos');
  assert.deepEqual(pedidos[0].filtros[0], ['or', 'envio.ilike.%ps-pu46-1%,por.ilike.%ps-pu46-1%']);
  assert.deepEqual(pedidos[1].filtros[0], ['contains', 'lineas', [{ sku: 'PS-PU46-1' }]]);
  assert.equal(pedidos[0].limit, BUSCAR_MAX);
});

test('buscarEscaneos: menos de 3 letras no consulta; caracteres que rompen el filtro se sacan; nombre con espacio no busca SKU', async () => {
  const { db, pedidos } = dbFalsa([{ data: [] }]);
  assert.deepEqual(await buscarEscaneos(db, 'ab'), []);
  assert.equal(pedidos.length, 0);
  await buscarEscaneos(db, 'Juan M,(x)');
  assert.equal(pedidos.length, 1);
  assert.deepEqual(pedidos[0].filtros[0], ['or', 'envio.ilike.%Juan Mx%,por.ilike.%Juan Mx%']);
});

test('buscarEscaneos: si una consulta falla usa la otra; si fallan todas, avisa', async () => {
  const ok = dbFalsa([{ error: { message: 'x' } }, { data: [{ envio: '9', creado: '2026-12-02' }] }]);
  assert.deepEqual((await buscarEscaneos(ok.db, 'ABC123')).map((e) => e.envio), ['9']);
  const mal = dbFalsa([{ error: { message: 'caída' } }, { error: { message: 'caída' } }]);
  await assert.rejects(buscarEscaneos(mal.db, 'ABC123'));
});
