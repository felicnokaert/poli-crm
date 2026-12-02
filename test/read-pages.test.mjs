import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadJsxModule } from './helpers/load-jsx.mjs';
import { readPages, inChunks, remember, forget } from '../src/read-pages.mjs';

// Base de mentira: `total` filas, anota cuántos pedidos hay en vuelo a la vez.
function fakeTable(total, { failAt = -1 } = {}) {
  const stats = { calls: 0, flying: 0, peak: 0 };
  const query = () => ({
    range: async (from, to) => {
      stats.calls += 1; stats.flying += 1; stats.peak = Math.max(stats.peak, stats.flying);
      await new Promise((resolve) => setTimeout(resolve, 5));
      stats.flying -= 1;
      if (from === failAt) return { data: null, error: new Error('falló la página') };
      const data = [];
      for (let index = from; index <= to && index < total; index += 1) data.push({ id: index });
      return { data, error: null };
    },
  });
  return { query, stats };
}

test('una tabla chica se lee con un solo pedido', async () => {
  const { query, stats } = fakeTable(420);
  const rows = await readPages(query);
  assert.equal(rows.length, 420);
  assert.equal(stats.calls, 1);
});

test('una tabla grande llega completa, en orden y con las páginas siguientes a la vez', async () => {
  const { query, stats } = fakeTable(5974);
  const rows = await readPages(query);
  assert.equal(rows.length, 5974);
  assert.deepEqual(rows.map((row) => row.id), Array.from({ length: 5974 }, (_, index) => index));
  assert.ok(stats.peak > 1, 'las páginas siguientes van en paralelo');
  assert.ok(stats.peak <= 4);
});

test('un total justo de 1000 filas no pierde ni repite nada', async () => {
  const { query } = fakeTable(1000);
  assert.equal((await readPages(query)).length, 1000);
  const two = fakeTable(2000);
  assert.equal((await readPages(two.query)).length, 2000);
});

test('si una página falla, avisa (no devuelve la tabla por la mitad)', async () => {
  const { query } = fakeTable(5000, { failAt: 2000 });
  await assert.rejects(() => readPages(query), /falló la página/);
});

test('respeta el tope de filas', async () => {
  const { query } = fakeTable(50000);
  assert.equal((await readPages(query, { max: 3000 })).length, 3000);
});

test('inChunks junta todas las tandas en orden', async () => {
  const ids = Array.from({ length: 430 }, (_, index) => index);
  const seen = [];
  const rows = await inChunks(ids, 150, async (chunk) => { seen.push(chunk.length); return chunk.map((id) => ({ id })); });
  assert.deepEqual(seen, [150, 150, 130]);
  assert.deepEqual(rows.map((row) => row.id), ids);
  assert.deepEqual(await inChunks([], 150, async () => [1]), []);
});

test('remember comparte una sola lectura, vence y no guarda errores', async () => {
  forget();
  let calls = 0; let clock = 0;
  const load = async () => { calls += 1; return calls; };
  const options = { ttlMs: 1000, now: () => clock };
  assert.equal(await remember('a', load, options), 1);
  assert.equal(await remember('a', load, options), 1);
  clock = 2000;
  assert.equal(await remember('a', load, options), 2);
  await assert.rejects(() => remember('b', async () => { throw new Error('sin señal'); }, options));
  assert.equal(await remember('b', async () => 'ok', options), 'ok');
  forget('a');
  assert.equal(await remember('a', load, options), 3);
});

// Tendencias de Mercado Libre: solo la foto más nueva de cada categoría, sin bajar el historial entero.
test('latestTrends trae solo la foto más nueva de cada categoría', async () => {
  const { latestTrends } = await loadJsxModule('src/product-hub-data.js');
  const table = [
    { category_id: 'A', taken_on: '2026-12-02', keywords: ['a-nueva'] },
    { category_id: 'A', taken_on: '2026-12-01', keywords: ['a-vieja'] },
    { category_id: 'B', taken_on: '2026-11-20', keywords: ['b-unica'] },
    { category_id: 'C', taken_on: '2026-12-02', keywords: ['c-nueva'] },
    { category_id: 'C', taken_on: '2026-11-20', keywords: ['c-vieja'] },
  ];
  const asked = [];
  const supabase = { from: () => { let rows = [...table]; const chain = { select: (cols) => { asked.push(cols); return chain; }, in: (col, list) => { rows = rows.filter((row) => list.includes(row[col])); return chain; }, order: () => chain, range: async () => ({ data: rows, error: null }) }; return chain; } };
  const rows = await latestTrends(supabase);
  assert.deepEqual(rows.map((row) => row.keywords[0]).sort(), ['a-nueva', 'b-unica', 'c-nueva']);
  assert.equal(asked[0], 'category_id,taken_on', 'primero el índice liviano, sin las palabras');
});
