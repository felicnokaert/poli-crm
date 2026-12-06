import assert from 'node:assert/strict';
import test from 'node:test';
import { applyWorkspacePatch, isMissingFunctionError, saveWithConcurrency, workspaceDiff } from '../src/workspace-save.mjs';
import { mergeWorkspaceState } from '../src/workspace.mjs';

const BASE = {
  clients: [{ id: 'a', company: 'Báltico' }],
  tasks: [{ id: 't1', title: 'Llamar', done: false }],
  prospects: [{ id: 'p1' }],
  planChecks: { x: true },
  profileName: 'Felipe',
};

test('workspaceDiff manda solo las claves de primer nivel que cambiaron', () => {
  const next = { ...BASE, tasks: [...BASE.tasks, { id: 't2', title: 'Nueva' }] };
  const { changes, removed } = workspaceDiff(BASE, next);
  assert.deepEqual(Object.keys(changes), ['tasks']);
  assert.deepEqual(removed, []);
});

test('workspaceDiff compara por contenido, no por referencia', () => {
  const base = JSON.parse(JSON.stringify(BASE));
  workspaceDiff(base, base); // deja la base serializada en caché
  const next = { ...base, clients: base.clients.map((c) => ({ ...c })) };
  next.clients[0].company = 'Otro nombre';
  assert.deepEqual(Object.keys(workspaceDiff(base, next).changes), ['clients']);
  // Misma información en objetos nuevos: no viaja nada.
  assert.deepEqual(workspaceDiff(base, JSON.parse(JSON.stringify(base))), { changes: {}, removed: [] });
});

test('si lo guardado se modifica después «en el lugar», igual se manda (la foto es la del momento del guardado)', () => {
  const saved = JSON.parse(JSON.stringify(BASE));
  workspaceDiff({}, saved); // se mandó: queda su foto
  saved.tasks.push({ id: 't9' }); // mutación en el lugar del mismo objeto
  assert.deepEqual(Object.keys(workspaceDiff(saved, saved).changes), ['tasks']);
});

test('una clave borrada (o puesta en undefined) va en removed', () => {
  const { profileName, ...rest } = BASE;
  assert.equal(profileName, 'Felipe');
  assert.deepEqual(workspaceDiff(BASE, rest).removed, ['profileName']);
  assert.deepEqual(workspaceDiff(BASE, { ...BASE, planChecks: undefined }).removed, ['planChecks']);
  assert.deepEqual(workspaceDiff(BASE, { ...BASE, planChecks: undefined }).changes, {});
});

test('una clave nueva va en changes', () => {
  assert.deepEqual(workspaceDiff(BASE, { ...BASE, outbox: [] }).changes, { outbox: [] });
});

// Generador simple y determinista para objetos de ejemplo.
function rng(seed) {
  let s = seed;
  return () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
}
function randomState(r) {
  const keys = ['clients', 'tasks', 'prospects', 'inbox', 'outbox', 'planChecks', 'profileName', 'dailySignals', 'extra1', 'extra2'];
  const out = {};
  for (const key of keys) {
    const pick = r();
    if (pick < 0.15) continue;
    if (pick < 0.2) out[key] = undefined;
    else if (pick < 0.3) out[key] = `v${Math.floor(r() * 5)}`;
    else if (pick < 0.6) out[key] = Array.from({ length: Math.floor(r() * 4) }, (_, i) => ({ id: `${key}${i}`, n: Math.floor(r() * 3) }));
    else out[key] = { a: Math.floor(r() * 3), b: [Math.floor(r() * 2)] };
  }
  return out;
}
const asStored = (value) => JSON.parse(JSON.stringify(value));

test('nunca se pierde ni sobra una clave: lo guardado + parche = lo nuevo (1000 casos)', () => {
  const r = rng(42);
  for (let i = 0; i < 1000; i += 1) {
    const base = randomState(r);
    const next = randomState(r);
    const patch = workspaceDiff(base, next);
    assert.deepEqual(asStored(applyWorkspacePatch(asStored(base), patch)), asStored(next), `caso ${i}`);
    for (const key of Object.keys(patch.changes)) assert.notEqual(JSON.stringify(base[key]), JSON.stringify(next[key]));
    for (const key of patch.removed) assert.equal(asStored(next)[key], undefined);
  }
});

// Base de datos de mentira que imita la función SQL (control por versión) y el guardado completo.
function fakeDb(initial, { withPatch = true } = {}) {
  const db = { data: initial, version: 'v1', n: 1, calls: [] };
  const bump = () => { db.n += 1; db.version = `v${db.n}`; return db.version; };
  db.tryPatch = withPatch
    ? async (patch, version) => {
      db.calls.push(['patch', patch]);
      if (version !== db.version) return { ok: false };
      db.data = asStored(applyWorkspacePatch(db.data, patch));
      return { ok: true, version: bump() };
    }
    : async () => {
      db.calls.push(['patch-missing']);
      throw Object.assign(new Error('Could not find the function public.workspace_patch'), { code: 'PGRST202', patchUnavailable: true });
    };
  db.tryUpdate = async (data, version) => {
    db.calls.push(['full']);
    if (version !== db.version) return { ok: false };
    db.data = asStored(data);
    return { ok: true, version: bump() };
  };
  db.fetchRemote = async () => ({ data: db.data, version: db.version });
  db.forceWrite = async (data) => { db.calls.push(['force']); db.data = asStored(data); return { version: bump() }; };
  db.args = (data, version, base) => ({ data, version, base, tryPatch: db.tryPatch, tryUpdate: db.tryUpdate, fetchRemote: db.fetchRemote, forceWrite: db.forceWrite, merge: mergeWorkspaceState });
  return db;
}

test('con la función: manda solo lo que cambió y no hace el guardado completo', async () => {
  const db = fakeDb(asStored(BASE));
  const next = { ...BASE, tasks: [...BASE.tasks, { id: 't2' }] };
  const saved = await saveWithConcurrency(db.args(next, 'v1', BASE));
  assert.equal(saved.patched, true);
  assert.equal(saved.version, 'v2');
  assert.deepEqual(db.calls.map((c) => c[0]), ['patch']);
  assert.deepEqual(Object.keys(db.calls[0][1].changes), ['tasks']);
  assert.deepEqual(db.data, asStored(next));
});

test('sin la función (migración sin aplicar) cae al guardado completo de siempre', async () => {
  const db = fakeDb(asStored(BASE), { withPatch: false });
  const next = { ...BASE, profileName: 'F' };
  const saved = await saveWithConcurrency(db.args(next, 'v1', BASE));
  assert.equal(saved.patched, false);
  assert.deepEqual(db.calls.map((c) => c[0]), ['patch-missing', 'full']);
  assert.deepEqual(db.data, asStored(next));
});

test('si el parche falla por otra cosa, ese intento va completo', async () => {
  const db = fakeDb(asStored(BASE));
  const args = db.args({ ...BASE, profileName: 'F' }, 'v1', BASE);
  args.tryPatch = async () => { throw Object.assign(new Error('timeout'), { httpStatus: 500 }); };
  const saved = await saveWithConcurrency(args);
  assert.deepEqual(db.calls.map((c) => c[0]), ['full']);
  assert.equal(saved.version, 'v2');
  assert.equal(db.data.profileName, 'F');
});

test('sin base conocida para esa versión usa el guardado completo', async () => {
  const db = fakeDb(asStored(BASE));
  await saveWithConcurrency(db.args({ ...BASE, profileName: 'F' }, 'v1', undefined));
  assert.deepEqual(db.calls.map((c) => c[0]), ['full']);
});

test('sin versión (primer guardado) hace el alta completa, nunca un parche', async () => {
  const db = fakeDb(null);
  await saveWithConcurrency(db.args(BASE, undefined, BASE));
  assert.deepEqual(db.calls.map((c) => c[0]), ['force']);
});

test('conflicto: une con lo del servidor como siempre y el reintento parcha sobre lo de afuera sin perder nada', async () => {
  const db = fakeDb(asStored(BASE));
  // Mientras tanto el servidor (tasks-intake) sumó una tarea.
  db.data = asStored({ ...BASE, tasks: [...BASE.tasks, { id: 'srv', title: 'Del servidor', done: false }] });
  db.version = 'v2'; db.n = 2;
  const local = { ...BASE, clients: [...BASE.clients, { id: 'b', company: 'Nueva' }] };
  const saved = await saveWithConcurrency(db.args(local, 'v1', BASE));
  assert.equal(saved.merged, true);
  assert.equal(saved.patched, true);
  assert.deepEqual(db.calls.map((c) => c[0]), ['patch', 'patch']);
  assert.ok(db.data.tasks.some((t) => t.id === 'srv'), 'la tarea del servidor sigue');
  assert.ok(db.data.clients.some((c) => c.id === 'b'), 'el cliente local llegó');
  assert.deepEqual(db.data, asStored(saved.data));
  assert.ok('clients' in db.calls[1][1].changes);
});

test('isMissingFunctionError reconoce cuando la función no existe y no confunde un tiempo agotado', () => {
  assert.equal(isMissingFunctionError({ code: 'PGRST202' }), true);
  assert.equal(isMissingFunctionError({ code: '42883' }), true);
  assert.equal(isMissingFunctionError({}, 404), true);
  assert.equal(isMissingFunctionError({ code: '57014', message: 'canceling statement due to statement timeout' }, 500), false);
  assert.equal(isMissingFunctionError({ code: '42501' }, 403), false);
});
