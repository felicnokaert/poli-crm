// Guardado del workspace con control de concurrencia optimista.
//
// Problema que resuelve (25-26/09/2026): workspace_states guarda TODO el estado
// de un usuario en un solo jsonb, y cada navegador lo escribia entero con un
// upsert sin mirar si alguien mas lo habia tocado. La tabla no esta en Realtime,
// asi que una pestaña abierta nunca se enteraba de lo que escribia el servidor
// (tareas de tasks-intake, marcas del cron) y su siguiente autoguardado lo
// pisaba: se perdian tareas de automatizacion en silencio.
//
// Ahora cada guardado dice "esto es lo que yo vi" (la version = updated_at de
// la fila). Si mientras tanto alguien escribio, la base no aplica el cambio; se
// vuelve a leer lo de afuera, se une con lo local y se reintenta. Solo despues
// de agotar los reintentos se escribe igual (con lo ultimo unido) para que un
// guardado nunca quede trabado.
//
// Todo se inyecta (no toca red), para poder probarlo.
//   tryUpdate(data, version)  -> { ok: true, version } | { ok: false }
//   fetchRemote()             -> { data, version } | null
//   forceWrite(data)          -> { version }   (upsert incondicional)
//   merge(local, remote)      -> estado unido
// Guardado por partes (06/12/2026). El espacio de Felipe pesa ~3,7 MB crudo y
// subirlo entero en cada cambio daba 500 por tiempo agotado. Ahora, si se sabe
// qué hay guardado en la base para la versión que se tiene (`base`), se mandan
// solo las claves de PRIMER nivel de data que cambiaron (y las que se borraron)
// a la función SQL workspace_patch, que hace data = (data - removed) || changes
// solo si updated_at sigue siendo la versión esperada. Si no coincide, es un
// conflicto: se lee lo de afuera, se une igual que siempre y se reintenta.
// Si la función no existe o falla, cae al guardado completo de siempre.
//   tryPatch({ changes, removed }, version) -> { ok: true, version } | { ok: false }
//      (lanza un error con .patchUnavailable = true si la función no existe)

// Texto de una clave para comparar. undefined = la clave no existe (JSON la saca).
function keyJson(value) {
  return value === undefined ? undefined : JSON.stringify(value);
}

// Lo serializado de cada objeto que se mandó o se leyó de la base, tomado EN ESE MOMENTO: si después alguien
// lo modifica «en el lugar», la comparación sigue siendo contra lo que de verdad quedó guardado.
const snapshots = new WeakMap();
// 12/12 (velocidad): para las listas grandes (clientes, prospectos, tareas…) se guarda también la foto de cada
// registro por su id, así un cambio en UN cliente manda ese cliente y no los 1,8 MB de la lista entera.
const recordSnapshots = new WeakMap();
// Desde cuánto una lista se manda por registros (las chicas van enteras, como siempre).
export const RECORDS_MIN_JSON = 20000;

const isPlainRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const recordId = (value) => {
  const id = value?.id;
  return (typeof id === 'string' && id !== '') || (typeof id === 'number' && Number.isFinite(id)) ? String(id) : null;
};

// JSON de una clave y, si es una lista de registros con id único, el JSON de cada registro (mismo texto final:
// JSON.stringify de una lista de objetos = «[» + cada objeto separado por comas + «]»).
function serializeKey(value) {
  if (Array.isArray(value) && value.length && value.every(isPlainRecord)) {
    const ids = value.map(recordId);
    const jsons = value.map((item) => JSON.stringify(item));
    const json = `[${jsons.join(',')}]`;
    const unique = ids.every(Boolean) && new Set(ids).size === ids.length;
    return { json, rec: unique ? { ids, jsons } : null };
  }
  return { json: keyJson(value), rec: null };
}

function takeSnapshot(data) {
  const snap = new Map();
  const recs = new Map();
  for (const key of Object.keys(data)) {
    const { json, rec } = serializeKey(data[key]);
    if (json === undefined) continue;
    snap.set(key, json);
    if (rec) recs.set(key, rec);
  }
  return { snap, recs };
}

/** Foto (clave -> JSON) de un estado. Si ya se sacó para ese objeto, la reusa. */
export function snapshotWorkspace(data) {
  if (!data || typeof data !== 'object') return new Map();
  let snap = snapshots.get(data);
  if (!snap) {
    const taken = takeSnapshot(data);
    snap = taken.snap;
    snapshots.set(data, snap);
    recordSnapshots.set(data, taken.recs);
  }
  return snap;
}

// Cambios de una lista por registro: set = registros nuevos o cambiados, del = ids que ya no están y order = el
// orden completo de ids SOLO si cambió el orden (o lo nuevo no quedó al final). null = conviene mandarla entera.
export function recordsDiff(before, after, afterValue, afterJsonLength) {
  if (!before || !after) return null;
  const beforeJson = new Map(before.ids.map((id, i) => [id, before.jsons[i]]));
  const afterIds = new Set(after.ids);
  const set = [];
  let size = 0;
  after.ids.forEach((id, i) => {
    if (beforeJson.get(id) !== after.jsons[i]) { set.push(afterValue[i]); size += after.jsons[i].length; }
  });
  const del = before.ids.filter((id) => !afterIds.has(id));
  const keptBefore = before.ids.filter((id) => afterIds.has(id));
  const keptAfter = after.ids.filter((id) => beforeJson.has(id));
  let sameOrder = keptBefore.length === keptAfter.length && keptBefore.every((id, i) => id === keptAfter[i]);
  if (sameOrder) {
    // Lo nuevo tiene que estar todo al final (así lo agrega la base); si no, se manda el orden.
    let seenNew = false;
    for (const id of after.ids) {
      if (!beforeJson.has(id)) seenNew = true;
      else if (seenNew) { sameOrder = false; break; }
    }
  }
  const out = { set, del };
  if (!sameOrder) { out.order = after.ids; size += after.ids.reduce((sum, id) => sum + id.length + 3, 0); }
  size += del.reduce((sum, id) => sum + id.length + 3, 0);
  if (size > afterJsonLength * 0.6) return null;
  return out;
}

/**
 * Claves de primer nivel que cambiaron de `base` a `next`.
 * changes = { clave: valor nuevo } (solo las distintas), removed = claves que estaban y ya no.
 * records = { clave: { set, del, order? } } para las listas grandes de registros con id (solo si hay alguna):
 * en vez de la lista entera, los registros que cambiaron.
 * Comparación por JSON (no por referencia). La foto de `next` queda guardada: si el parche se aplica,
 * `next` pasa a ser la base y no hace falta volver a serializarlo.
 */
export function workspaceDiff(base, next) {
  const before = snapshotWorkspace(base || {});
  const beforeRecs = recordSnapshots.get(base || {}) || new Map();
  const nextObj = next || {};
  const cached = snapshots.has(nextObj);
  const taken = takeSnapshot(nextObj); // siempre de nuevo: el objeto pudo cambiar «en el lugar»
  const changes = {};
  const records = {};
  for (const [key, now] of taken.snap) {
    if (now === before.get(key)) continue;
    const diff = now.length >= RECORDS_MIN_JSON ? recordsDiff(beforeRecs.get(key), taken.recs.get(key), nextObj[key], now.length) : null;
    if (diff) records[key] = diff;
    else changes[key] = nextObj[key];
  }
  const removed = [...before.keys()].filter((key) => !taken.snap.has(key));
  if (next && typeof next === 'object' && !cached) {
    snapshots.set(next, taken.snap);
    recordSnapshots.set(next, taken.recs);
  }
  return Object.keys(records).length ? { changes, removed, records } : { changes, removed };
}

/** Lo que hace la base con los registros de una lista (mismo criterio que workspace_patch_records). */
export function applyRecords(list, { set = [], del = [], order } = {}) {
  const arr = Array.isArray(list) ? list : [];
  const byId = new Map(set.map((item) => [recordId(item), item]));
  const gone = new Set(del.map(String));
  if (Array.isArray(order)) {
    const old = new Map(arr.map((item) => [recordId(item), item]));
    return order.map((id) => byId.get(String(id)) ?? old.get(String(id))).filter((item) => item !== undefined);
  }
  const seen = new Set();
  const out = [];
  for (const item of arr) {
    const id = recordId(item);
    if (id !== null) seen.add(id);
    if (id !== null && gone.has(id)) continue;
    out.push(id !== null && byId.has(id) ? byId.get(id) : item);
  }
  for (const item of set) if (!seen.has(recordId(item))) out.push(item);
  return out;
}

/** Aplica un parche como lo hace la base (data - removed || changes). Sirve para pruebas y para comprobar. */
export function applyWorkspacePatch(base, { changes, removed, records }) {
  const out = { ...(base || {}) };
  for (const key of removed || []) delete out[key];
  for (const [key, patch] of Object.entries(records || {})) out[key] = applyRecords(out[key], patch);
  return { ...out, ...(changes || {}) };
}

// La función workspace_patch no está en la base (migración sin aplicar): PostgREST da PGRST202 / 404.
export function isMissingFunctionError(error, status) {
  const code = String(error?.code || '');
  const text = String(error?.message || '');
  return code === 'PGRST202' || code === '42883' || status === 404 || /could not find the function|function .*does not exist/i.test(text);
}

export async function saveWithConcurrency({ data, version, base, tryUpdate, tryPatch, fetchRemote, forceWrite, merge, maxAttempts = 4 }) {
  let current = data;
  let currentVersion = version;
  let currentBase = base;
  let merged = false;
  let patchOk = typeof tryPatch === 'function';
  let patched = false;
  if (!currentVersion) {
    const created = await forceWrite(current);
    return { data: current, version: created.version, merged, patched };
  }
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    let result = null;
    if (patchOk && currentBase && typeof currentBase === 'object') {
      try {
        result = await tryPatch(workspaceDiff(currentBase, current), currentVersion, current);
        if (result.ok) patched = true;
      } catch (error) {
        // Sin la función (o cualquier falla del parche): guardado completo, como siempre.
        if (error?.patchUnavailable) patchOk = false;
        result = null;
      }
    }
    if (!result) result = await tryUpdate(current, currentVersion);
    if (result.ok) return { data: current, version: result.version, merged, patched };
    const remote = await fetchRemote();
    if (!remote) {
      const created = await forceWrite(current);
      return { data: current, version: created.version, merged, patched: false };
    }
    current = merge(current, remote.data);
    currentVersion = remote.version;
    currentBase = remote.data;
    merged = true;
  }
  const forced = await forceWrite(current);
  return { data: current, version: forced.version, merged, patched: false };
}
