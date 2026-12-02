import test from 'node:test';
import assert from 'node:assert/strict';
import { reclamosNews, applyPrefs, cleanPrefs, NOTIFY_GROUPS } from '../src/notification-prefs.mjs';
import { puedeReclamos } from '../lib/ml-reclamos.mjs';
import { accessAllows } from '../src/team-access.mjs';

test('avisos de reclamos: cada caso nuevo avisa (y se puede apagar en «Qué quiero recibir»)', () => {
  assert.ok(NOTIFY_GROUPS.some(([k]) => k === 'Reclamos'));
  const items = reclamosNews([
    { claim_id: 'msg-1', tipo: 'mensaje', cuenta: 'POLIPLAST SRL', motivo_cliente: 'Le llegó otro producto', categoria: 'preparacion', lineas: [{ qty: 1, sku: 'KT-PS-3EASY+LIMPIADOR' }], preparo: 'Juan M.', fecha: '2026-12-02T16:24:00Z', estado: 'nuevo' },
    { claim_id: '2', cuenta: 'COMARG', motivo_cliente: 'No llegó en la fecha acordada', categoria: 'envio', lineas: [], fecha: '2026-12-02T10:00:00Z', estado: 'nuevo' },
    { claim_id: '3', cuenta: 'X', motivo_cliente: 'ya visto', categoria: 'preparacion', estado: 'investigando' },
  ]);
  assert.equal(items.length, 2, 'lo ya revisado no avisa');
  assert.equal(items[0].title, 'Queja por mensaje · POLIPLAST SRL: Le llegó otro producto');
  assert.equal(items[0].detail, '1 × KT-PS-3EASY+LIMPIADOR · preparó Juan M.');
  assert.deepEqual([items[0].kind, items[0].view, items[0].etqTab, items[1].kind], ['action', 'etiquetas', 'reclamos', 'info']);
  assert.equal(applyPrefs(items, cleanPrefs({ off: ['Reclamos'] })).length, 0);
});

test('quién recibe y quién puede cargar: admin, depósito, gerencia y quien tenga Reclamos habilitado; Expedición nunca', async () => {
  // pantalla / campanita (App.jsx usa accessAllows + no expedición)
  assert.ok(accessAllows({ role: 'admin' }, 'etiquetas', 'Reclamos'));
  assert.ok(accessAllows({ role: 'gerencia' }, 'etiquetas', 'Reclamos'));
  assert.ok(!accessAllows({ role: 'expedicion' }, 'etiquetas', 'Reclamos'));
  assert.ok(!accessAllows({ role: 'comercial' }, 'etiquetas', 'Reclamos'), 'comercial: no, salvo que Felipe la habilite');
  assert.ok(accessAllows({ role: 'comercial', overrides: { etiquetas: true, 'etiquetas.reclamos': true } }, 'etiquetas', 'Reclamos'), 'Brenda habilitada');
  // servidor
  const store = (allowed) => ({ select: async () => (allowed == null ? [] : [{ allowed }]) });
  const isAdmin = (e) => e === 'felipe@grupopoliplast.com.ar';
  assert.equal(await puedeReclamos({ email: 'felipe@grupopoliplast.com.ar' }, { isAdmin }), true);
  assert.equal(await puedeReclamos({ email: 'x@grupopoliplast.com.ar', crmRole: 'gerencia' }, { isAdmin }), true);
  assert.equal(await puedeReclamos({ email: 'brenda@grupopoliplast.com.ar', crmRole: 'comercial' }, { isAdmin, store: store(true) }), true);
  assert.equal(await puedeReclamos({ email: 'otro@grupopoliplast.com.ar', crmRole: 'comercial' }, { isAdmin, store: store(null) }), false);
  assert.equal(await puedeReclamos({ email: 'expedicion@grupopoliplast.com.ar', crmRole: 'admin' }, { isAdmin, store: store(true) }), false);
  assert.equal(await puedeReclamos({ email: 'alguien@gmail.com' }, { isAdmin, store: store(true) }), false);
});
