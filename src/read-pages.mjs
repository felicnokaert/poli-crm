// Lectura de una tabla entera de a páginas (la base entrega como máximo 1000 filas por pedido).
// 02/12 (Felipe: «que cada módulo abra en 1 o 2 segundos»): antes cada pantalla pedía las páginas EN FILA
// (6 páginas = 6 viajes de ida y vuelta, uno atrás del otro). Ahora, si la primera página viene llena, las
// siguientes se piden de a varias a la vez. El resultado es el mismo y en el mismo orden.
// `query` es una función que arma el pedido cada vez (con su .order(), para que las páginas no se pisen).
export async function readPages(query, { size = 1000, parallel = 4, max = 100000 } = {}) {
  const page = async (from) => {
    const { data, error } = await query().range(from, from + size - 1);
    if (error) throw error;
    return data || [];
  };
  const rows = await page(0);
  if (rows.length < size) return rows;
  // La segunda tanda pide 2 páginas (la mayoría de las tablas tiene 2 o 3) y las siguientes de a `parallel`:
  // así casi no se piden páginas de más.
  let batch = Math.min(2, parallel);
  for (let from = size; from < max; from += size * batch, batch = parallel) {
    const starts = [];
    for (let index = 0; index < batch && from + index * size < max; index += 1) starts.push(from + index * size);
    const pages = await Promise.all(starts.map(page));
    for (const data of pages) {
      rows.push(...data);
      if (data.length < size) return rows;
    }
  }
  return rows;
}

// Pedidos «de a tandas» (por ejemplo .in() con 150 ids): todas las tandas a la vez, de a `parallel`.
export async function inChunks(list, size, run, { parallel = 4 } = {}) {
  const chunks = [];
  for (let index = 0; index < list.length; index += size) chunks.push(list.slice(index, index + size));
  const out = [];
  for (let index = 0; index < chunks.length; index += parallel) {
    const results = await Promise.all(chunks.slice(index, index + parallel).map(run));
    for (const rows of results) out.push(...(rows || []));
  }
  return out;
}

// Guarda en memoria lo que tarda en leerse y casi no cambia (dura lo que dura la pestaña o `ttlMs`).
// Varias pantallas que piden lo mismo comparten UNA lectura. Si falla, no queda guardado el error.
const memory = new Map();
export function remember(key, load, { ttlMs = 10 * 60 * 1000, now = Date.now } = {}) {
  const hit = memory.get(key);
  if (hit && now() - hit.at < ttlMs) return hit.promise;
  const promise = Promise.resolve().then(load);
  memory.set(key, { at: now(), promise });
  promise.catch(() => { if (memory.get(key)?.promise === promise) memory.delete(key); });
  return promise;
}
export function forget(prefix = "") {
  for (const key of [...memory.keys()]) if (!prefix || String(key).startsWith(prefix)) memory.delete(key);
}
