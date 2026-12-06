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

/** Foto (clave -> JSON) de un estado. Si ya se sacó para ese objeto, la reusa. */
export function snapshotWorkspace(data) {
  if (!data || typeof data !== 'object') return new Map();
  let snap = snapshots.get(data);
  if (!snap) {
    snap = new Map();
    for (const key of Object.keys(data)) {
      const json = keyJson(data[key]);
      if (json !== undefined) snap.set(key, json);
    }
    snapshots.set(data, snap);
  }
  return snap;
}

/**
 * Claves de primer nivel que cambiaron de `base` a `next`.
 * changes = { clave: valor nuevo } (solo las distintas), removed = claves que estaban y ya no.
 * Comparación por JSON (no por referencia). La foto de `next` queda guardada: si el parche se aplica,
 * `next` pasa a ser la base y no hace falta volver a serializarlo.
 */
export function workspaceDiff(base, next) {
  const before = snapshotWorkspace(base || {});
  const nextObj = next || {};
  const after = new Map();
  const changes = {};
  for (const key of Object.keys(nextObj)) {
    const now = keyJson(nextObj[key]);
    if (now === undefined) continue;
    after.set(key, now);
    if (now !== before.get(key)) changes[key] = nextObj[key];
  }
  const removed = [...before.keys()].filter((key) => !after.has(key));
  if (next && typeof next === 'object' && !snapshots.has(next)) snapshots.set(next, after);
  return { changes, removed };
}

/** Aplica un parche como lo hace la base (data - removed || changes). Sirve para pruebas y para comprobar. */
export function applyWorkspacePatch(base, { changes, removed }) {
  const out = { ...(base || {}) };
  for (const key of removed || []) delete out[key];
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
        result = await tryPatch(workspaceDiff(currentBase, current), currentVersion);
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
