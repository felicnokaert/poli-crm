// 6/12 (Felipe, repuestos Graco/Purmac): «📷 Foto» desde Stock y «Contar con foto». Sin la base real ni la IA real:
// la IA y Supabase son respuestas simuladas.
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';
import { COUNT_PROMPT, VISION_MODEL, canCountWithPhoto, countAsk, parseCount, stockVisionAdmin } from '../lib/stock-vision.mjs';
import { NO_PERMISSION_TEXT, NO_ROLE_TEXT, canUploadStockPhoto, checkReadyPhoto, countRangeText, isPermissionError, isUnreviewedPhoto, photosForSku, stockPhotoLabel, stockPhotoPath, uploadErrorText } from '../src/stock-photos.mjs';
import { fitSize, shrinkImage } from '../src/image-shrink.mjs';
import { photoState } from '../src/photo-match.mjs';
import { uploadStockPhoto, countWithPhoto } from '../src/stock-photo-data.js';

const { StockPhotoButton, CountPhotoButton } = await loadJsxModule('src/StockPhotoTools.jsx');

// ---------- lectura del JSON de la IA ----------

test('parseCount: número, rango y códigos', () => {
  const c = parseCount('Listo:\n{"objeto":"o-ring negro","cantidad":48,"minimo":46,"maximo":50,"encimados":false,"aviso":"","codigos":[{"texto":"15K538","tipo":"pieza"},"lote 22"]}');
  assert.equal(c.cantidad, 48);
  assert.equal(c.minimo, 46);
  assert.equal(c.maximo, 50);
  assert.equal(c.objeto, 'o-ring negro');
  assert.deepEqual(c.codigos.map((item) => item.texto), ['15K538', 'lote 22']);
  assert.equal(c.codigos[0].tipo, 'pieza');
  assert.equal(countRangeText(c), 'Entre 46 y 50, más probable 48');
});

test('parseCount: encimados no estima y avisa que los separe', () => {
  const c = parseCount('{"cantidad":30,"minimo":20,"maximo":40,"encimados":true,"aviso":""}');
  assert.equal(c.cantidad, null);
  assert.equal(c.minimo, null);
  assert.equal(c.encimados, true);
  assert.match(c.aviso, /separalos/);
  assert.equal(countRangeText(c), '');
});

test('parseCount: respuesta rota o sin JSON → null; rango inconsistente se corrige', () => {
  assert.equal(parseCount('no pude contar'), null);
  assert.equal(parseCount('{"cantidad": 12,'), null);
  assert.equal(parseCount('[1,2,3]'), null);
  assert.equal(parseCount(''), null);
  const c = parseCount('{"cantidad":"12","minimo":15,"maximo":3}');
  assert.equal(c.cantidad, 12);
  assert.equal(c.minimo, 12);
  assert.equal(c.maximo, 12);
  assert.equal(countRangeText(c), 'Cuenta 12');
  const neg = parseCount('{"cantidad":-4}');
  assert.equal(neg.cantidad, null);
  const soloRango = parseCount('{"minimo":10,"maximo":14}');
  assert.equal(soloRango.cantidad, 12);
});

// ---------- servidor: permisos, tope y armado del pedido ----------

const auth = async () => ({ id: 'u', email: 'diego@grupopoliplast.com.ar' });
const roleScope = (role, extra = {}) => async () => ({ admin: role === 'admin', role, known: true, denied: new Set(), granted: new Set(), ...extra });
const memoryStore = (detail = null) => {
  const writes = [];
  return {
    writes,
    async select() { return detail ? [{ detail }] : []; },
    async upsert(table, rows) { writes.push({ table, rows }); },
  };
};
const aiReply = (text) => {
  const sent = [];
  const http = async (url, options) => { sent.push({ url, body: JSON.parse(options.body), headers: options.headers }); return { ok: true, status: 200, json: async () => ({ stop_reason: 'end_turn', usage: { input_tokens: 2500, output_tokens: 400 }, content: [{ type: 'text', text }] }) }; };
  return { http, sent };
};

test('canCountWithPhoto: Stock o Conteo; comercial no', () => {
  assert.equal(canCountWithPhoto({ admin: true }), true);
  assert.equal(canCountWithPhoto({ known: true, role: 'deposito', denied: new Set(), granted: new Set() }), true);
  assert.equal(canCountWithPhoto({ known: true, role: 'expedicion', denied: new Set(), granted: new Set() }), true);
  assert.equal(canCountWithPhoto({ known: true, role: 'gerencia', denied: new Set(), granted: new Set() }), true);
  assert.equal(canCountWithPhoto({ known: true, role: 'comercial', denied: new Set(), granted: new Set() }), false);
  assert.equal(canCountWithPhoto({ known: true, role: 'deposito', denied: new Set(['stock', 'conteo', 'dosificado']), granted: new Set() }), false);
  assert.equal(canCountWithPhoto(null), false);
});

test('stockVisionAdmin: sesión, permiso y archivo', async () => {
  const env = { ANTHROPIC_API_KEY: 'k' };
  const body = { mime: 'image/jpeg', file: 'eA==' };
  assert.equal((await stockVisionAdmin({ body }, env, fetch, { authenticate: async () => null, scope: roleScope('deposito'), store: memoryStore() })).status, 401);
  const denied = await stockVisionAdmin({ body }, env, fetch, { authenticate: auth, scope: roleScope('comercial'), store: memoryStore() });
  assert.equal(denied.status, 403);
  assert.match(denied.body.error, /Stock ni Conteo/);
  assert.equal((await stockVisionAdmin({ body: { mime: 'application/pdf', file: 'eA==' } }, env, fetch, { authenticate: auth, scope: roleScope('deposito'), store: memoryStore() })).status, 400);
  assert.equal((await stockVisionAdmin({ body: { mime: 'image/jpeg', file: '' } }, env, fetch, { authenticate: auth, scope: roleScope('deposito'), store: memoryStore() })).status, 400);
});

test('stockVisionAdmin: arma el pedido con la foto, cuenta y anota el gasto del día', async () => {
  const { http, sent } = aiReply('{"objeto":"pico","cantidad":48,"minimo":46,"maximo":50,"encimados":false,"aviso":"","codigos":[{"texto":"248130","tipo":"pieza"}]}');
  const store = memoryStore();
  const now = Date.parse('2026-12-06T15:00:00Z');
  const result = await stockVisionAdmin({ body: { mime: 'image/jpeg', file: 'data:image/jpeg;base64,eA==', sku: 'GR-248130', nombre: 'Pico Graco' } }, { ANTHROPIC_API_KEY: 'k' }, http, { authenticate: auth, scope: roleScope('expedicion'), store, now });
  assert.equal(result.status, 200);
  assert.equal(result.body.conteo.cantidad, 48);
  assert.equal(result.body.conteo.codigos[0].texto, '248130');
  assert.ok(result.body.usd > 0);
  const payload = sent[0].body;
  assert.equal(payload.model, VISION_MODEL);
  assert.equal(payload.system, COUNT_PROMPT);
  assert.equal(payload.messages[0].content[0].type, 'image');
  assert.equal(payload.messages[0].content[0].source.media_type, 'image/jpeg');
  assert.equal(payload.messages[0].content[0].source.data, 'eA==');
  assert.match(payload.messages[0].content[1].text, /GR-248130/);
  assert.match(COUNT_PROMPT, /encimados/);
  assert.match(COUNT_PROMPT, /JSON/);
  assert.equal(store.writes[0].rows[0].key, 'stock-vision-uso');
  assert.equal(store.writes[0].rows[0].detail.dia, '2026-12-06');
  assert.equal(store.writes[0].rows[0].detail.n, 1);
});

test('stockVisionAdmin: modelo por variable, tope diario y respuesta rota', async () => {
  const now = Date.parse('2026-12-06T15:00:00Z');
  const body = { mime: 'image/png', file: 'eA==' };
  const topeado = await stockVisionAdmin({ body }, { ANTHROPIC_API_KEY: 'k' }, async () => { throw new Error('no debería llamar a la IA'); }, { authenticate: auth, scope: roleScope('deposito'), store: memoryStore({ dia: '2026-12-06', usd: 3.2, n: 200 }), now });
  assert.equal(topeado.status, 429);
  assert.match(topeado.body.error, /tope diario/);
  // el gasto de AYER no cuenta
  const ayer = aiReply('{"cantidad":5}');
  const ok = await stockVisionAdmin({ body }, { ANTHROPIC_API_KEY: 'k', STOCK_VISION_MODEL: 'claude-haiku-5-5' }, ayer.http, { authenticate: auth, scope: roleScope('deposito'), store: memoryStore({ dia: '2026-12-05', usd: 99 }), now });
  assert.equal(ok.status, 200);
  assert.equal(ayer.sent[0].body.model, 'claude-haiku-5-5');
  const rota = aiReply('No sé contar esto.');
  const bad = await stockVisionAdmin({ body }, { ANTHROPIC_API_KEY: 'k' }, rota.http, { authenticate: auth, scope: roleScope('deposito'), store: memoryStore(), now });
  assert.equal(bad.status, 422);
  const sinClave = await stockVisionAdmin({ body }, {}, rota.http, { authenticate: auth, scope: roleScope('deposito'), store: memoryStore(), now });
  assert.equal(sinClave.status, 503);
});

test('countAsk incluye la pista del producto solo si la hay', () => {
  assert.doesNotMatch(countAsk(), /SKU/);
  assert.match(countAsk({ sku: 'OR-12', nombre: 'O-ring' }), /SKU OR-12/);
});

// ---------- quién sube y cómo se marca ----------

test('canUploadStockPhoto: admin, Gerencia, depósito y expedición', () => {
  assert.equal(canUploadStockPhoto({ isAdmin: true }), true);
  assert.equal(canUploadStockPhoto({ role: 'gerencia' }), true);
  assert.equal(canUploadStockPhoto({ role: 'deposito' }), true);
  assert.equal(canUploadStockPhoto({ role: 'expedicion' }), true);
  assert.equal(canUploadStockPhoto({ isExpedition: true }), true);
  assert.equal(canUploadStockPhoto({ role: 'comercial' }), false);
  assert.equal(canUploadStockPhoto({ role: 'administrativo' }), false);
  assert.equal(canUploadStockPhoto({}), false);
});

test('la foto de Stock queda sin revisar (también en Productos y en la carga masiva)', () => {
  assert.equal(stockPhotoLabel('Diego'), 'subida desde Stock por Diego');
  assert.equal(stockPhotoLabel(''), 'subida desde Stock por alguien del equipo');
  assert.equal(isUnreviewedPhoto('subida desde Stock por Diego'), true);
  assert.equal(isUnreviewedPhoto('claude - falta revisar'), true);
  assert.equal(isUnreviewedPhoto('felipe@grupopoliplast.com.ar'), false);
  assert.equal(photoState({ photo_path: '' }, { approved_by: 'subida desde Stock por Braian' }), 'sin-revisar');
  assert.equal(photoState({ photo_path: '' }, { approved_by: 'felipe@grupopoliplast.com.ar' }), 'aprobada');
  assert.match(stockPhotoPath('GR 248/130', 1000, () => 0.5), /^stock\/gr-248-130-1000-[a-z0-9]+\.jpg$/);
  const photos = photosForSku({ principal: { url: 'https://x/a.jpg', approved_by: 'subida desde Stock por Diego' }, extras: [{ url: 'https://x/a.jpg' }, { url: 'https://x/b.jpg', subida_por_nombre: 'Braian', revisada: false }] });
  assert.equal(photos.length, 2);
  assert.equal(photos[0].principal, true);
  assert.equal(photos[0].porRevisar, true);
  assert.equal(photos[1].by, 'subida desde Stock por Braian');
});

test('errores de permiso se explican claro', () => {
  assert.equal(isPermissionError({ message: 'new row violates row-level security policy' }), true);
  assert.equal(isPermissionError({ statusCode: '403', message: 'Unauthorized' }), true);
  assert.equal(isPermissionError({ code: '23505', message: 'duplicate key' }), false);
  assert.equal(uploadErrorText({ statusCode: '403', message: 'new row violates row-level security policy' }), NO_PERMISSION_TEXT);
  assert.match(uploadErrorText({ message: 'mime type image/heic is not supported' }), /formato/);
  assert.equal(checkReadyPhoto({ type: 'image/heic', size: 10 }).includes('HEIC'), true);
  assert.equal(checkReadyPhoto({ type: 'image/jpeg', size: 10 }), '');
  assert.match(checkReadyPhoto({ type: 'image/jpeg', size: 6 * 1024 * 1024 }), /5 MB/);
});

// ---------- achicar la foto ----------

test('fitSize nunca pasa de 2000 px ni agranda', () => {
  assert.deepEqual(fitSize(4000, 3000), { width: 2000, height: 1500 });
  assert.deepEqual(fitSize(3000, 4000), { width: 1500, height: 2000 });
  assert.deepEqual(fitSize(800, 600), { width: 800, height: 600 });
});

test('shrinkImage achica a 2000 px JPEG 0,85', async () => {
  const saved = { createImageBitmap: globalThis.createImageBitmap, createElement: document.createElement };
  const drawn = {};
  globalThis.createImageBitmap = async () => ({ width: 4032, height: 3024 });
  document.createElement = function (tag) {
    if (tag !== 'canvas') return saved.createElement.call(document, tag);
    const canvas = { width: 0, height: 0, getContext: () => ({ drawImage: (_b, x, y, w, h) => Object.assign(drawn, { w, h }) }), toBlob: (cb, type, quality) => { drawn.type = type; drawn.quality = quality; cb(new Blob(['x'], { type })); } };
    return canvas;
  };
  try {
    const out = await shrinkImage(new File(['grande'], 'IMG_1.HEIC.png', { type: 'image/png' }));
    assert.equal(out.type, 'image/jpeg');
    assert.match(out.name, /\.jpg$/);
    assert.equal(drawn.w, 2000);
    assert.equal(drawn.h, 1500);
    assert.equal(drawn.type, 'image/jpeg');
    assert.equal(drawn.quality, 0.85);
  } finally {
    globalThis.createImageBitmap = saved.createImageBitmap;
    document.createElement = saved.createElement;
  }
  const pdf = new File(['x'], 'a.pdf', { type: 'application/pdf' });
  assert.equal(await shrinkImage(pdf), pdf);
});

// ---------- subir (Supabase simulado) ----------

function fakeSupabase({ uploadError = null, insertErrors = {} } = {}) {
  const calls = { uploads: [], inserts: [] };
  return {
    calls,
    storage: {
      from: (bucket) => ({
        upload: async (path, file, options) => { calls.uploads.push({ bucket, path, options, type: file.type }); return { error: uploadError }; },
        getPublicUrl: (path) => ({ data: { publicUrl: `https://nghwmtccpovrdtzvllwe.supabase.co/storage/v1/object/public/${bucket}/${path}` } }),
      }),
    },
    from: (table) => ({
      insert: async (rows) => { calls.inserts.push({ table, rows }); return { error: insertErrors[table] || null }; },
    }),
  };
}
const jpeg = () => new File(['x'], 'foto.jpg', { type: 'image/jpeg' });
const noShrink = async (file) => file;

test('uploadStockPhoto: sin foto principal queda como foto del producto, marcada para revisar', async () => {
  const supabase = fakeSupabase();
  const result = await uploadStockPhoto(supabase, { sku: 'OR-12', file: jpeg(), name: 'Diego', email: 'Diego@grupopoliplast.com.ar', productId: 'p1', hasPrincipal: false, shrink: noShrink });
  assert.equal(result.principal, true);
  assert.equal(result.extra, true);
  assert.equal(supabase.calls.uploads[0].bucket, 'product-photos');
  assert.equal(supabase.calls.uploads[0].options.upsert, false);
  assert.match(supabase.calls.uploads[0].path, /^stock\//);
  const principal = supabase.calls.inserts.find((call) => call.table === 'catalog_product_photos').rows[0];
  assert.equal(principal.approved_by, 'subida desde Stock por Diego');
  assert.equal(principal.source, 'stock');
  const extra = supabase.calls.inserts.find((call) => call.table === 'stock_fotos').rows[0];
  assert.equal(extra.subida_por, 'diego@grupopoliplast.com.ar');
  assert.equal(extra.principal, true);
});

test('uploadStockPhoto: con foto principal suma otra y nunca la pisa', async () => {
  const supabase = fakeSupabase();
  const result = await uploadStockPhoto(supabase, { sku: 'OR-12', file: jpeg(), name: 'Braian', productId: 'p1', hasPrincipal: true, shrink: noShrink });
  assert.equal(result.principal, false);
  assert.equal(result.extra, true);
  assert.equal(supabase.calls.inserts.some((call) => call.table === 'catalog_product_photos'), false);
  assert.equal('subida_por' in supabase.calls.inserts[0].rows[0], false); // la base pone el mail de la sesión
});

test('uploadStockPhoto: sin permiso avisa claro; sin la tabla nueva también', async () => {
  const denied = fakeSupabase({ uploadError: { statusCode: '403', message: 'new row violates row-level security policy' } });
  await assert.rejects(uploadStockPhoto(denied, { sku: 'OR-12', file: jpeg(), name: 'Neyen', shrink: noShrink }), (error) => error.message === NO_PERMISSION_TEXT);
  const rls = fakeSupabase({ insertErrors: { stock_fotos: { code: '42501', message: 'permission denied' }, catalog_product_photos: { code: '42501', message: 'row-level security' } } });
  await assert.rejects(uploadStockPhoto(rls, { sku: 'OR-12', file: jpeg(), productId: 'p1', shrink: noShrink }), (error) => error.message === NO_PERMISSION_TEXT);
  const sinTabla = fakeSupabase({ insertErrors: { stock_fotos: { code: 'PGRST205', message: 'Could not find the table public.stock_fotos' } } });
  await assert.rejects(uploadStockPhoto(sinTabla, { sku: 'GR-1', file: jpeg(), shrink: noShrink }), /falta aplicar/);
  const heic = fakeSupabase();
  await assert.rejects(uploadStockPhoto(heic, { sku: 'GR-1', file: new File(['x'], 'a.heic', { type: 'image/heic' }), shrink: noShrink }), /HEIC/);
  assert.equal(heic.calls.uploads.length, 0);
});

test('countWithPhoto manda la foto achicada a la acción stock-foto', async () => {
  let sent = null;
  const fetcher = async (body) => { sent = body; return { ok: true, status: 200, json: async () => ({ ok: true, conteo: { cantidad: 7 }, usd: 0.01 }) }; };
  const DomFile = globalThis.window?.File || File; // FileReader de jsdom solo acepta su propio Blob
  const out = await countWithPhoto(new DomFile(['x'], 'foto.jpg', { type: 'image/jpeg' }), { sku: 'OR-12', nombre: 'O-ring', fetcher, shrink: noShrink });
  assert.equal(out.conteo.cantidad, 7);
  assert.equal(sent.action, 'stock-foto');
  assert.equal(sent.mime, 'image/jpeg');
  assert.equal(sent.sku, 'OR-12');
  const failing = async () => ({ ok: false, status: 403, json: async () => ({ error: 'Tu usuario no tiene Stock ni Conteo' }) });
  await assert.rejects(countWithPhoto(new DomFile(['x'], 'b.jpg', { type: 'image/jpeg' }), { fetcher: failing, shrink: noShrink }), /Stock ni Conteo/);
});

// ---------- pantalla ----------

function readOnlySupabase() {
  const chain = new Proxy({}, {
    get(_target, prop) {
      if (prop === 'then') return (resolve) => Promise.resolve({ data: [], error: null }).then(resolve);
      return () => chain;
    },
  });
  return { from: () => chain, storage: { from: () => ({}) } };
}

test('«📷 Foto»: botón de 44 px, elegir archivo SIN capture y aviso si no puede subir', async () => {
  const view = render(React.createElement(StockPhotoButton, { supabase: readOnlySupabase(), sku: 'OR-12', name: 'O-ring', who: 'Diego', canUpload: true }));
  const button = view.getByRole('button', { name: /Foto de O-ring/ });
  assert.ok(button.className.includes('stock-foto-btn'));
  fireEvent.click(button);
  await waitFor(() => assert.ok(document.querySelector('.stock-foto-dialog')));
  const input = document.querySelector('.stock-foto-dialog input[type=file]');
  assert.ok(input);
  assert.equal(input.getAttribute('accept'), 'image/*');
  assert.equal(input.hasAttribute('capture'), false);
  await waitFor(() => assert.ok(document.body.textContent.includes('Todavía no tiene foto')));
  cleanup();
  const noPuede = render(React.createElement(StockPhotoButton, { supabase: readOnlySupabase(), sku: 'OR-12', name: 'O-ring', canUpload: false }));
  fireEvent.click(noPuede.getByRole('button', { name: /Foto de O-ring/ }));
  await waitFor(() => assert.ok(document.body.textContent.includes(NO_ROLE_TEXT)));
  assert.equal(document.querySelector('.stock-foto-dialog input[type=file]'), null);
  cleanup();
});

test('«Contar con foto»: muestra el número, el rango y «Usar este número» lo pasa al conteo', async () => {
  const used = [];
  const counter = async () => ({ conteo: { cantidad: 48, minimo: 46, maximo: 50, encimados: false, aviso: '', objeto: 'o-ring', codigos: [{ texto: '15K538', tipo: 'pieza' }] }, usd: 0.01 });
  const view = render(React.createElement(CountPhotoButton, { sku: 'OR-12', name: 'O-ring', onUse: (n) => used.push(n), counter }));
  fireEvent.click(view.getByRole('button', { name: /Contar con foto/ }));
  const input = document.querySelector('.stock-foto-dialog input[type=file]');
  assert.equal(input.hasAttribute('capture'), false);
  fireEvent.change(input, { target: { files: [jpeg()] } });
  await waitFor(() => assert.ok(document.querySelector('.stock-conteo-numero')));
  assert.equal(document.querySelector('.stock-conteo-numero').textContent, '48');
  assert.ok(document.body.textContent.includes('Entre 46 y 50, más probable 48'));
  assert.ok(document.body.textContent.includes('15K538'));
  const usar = [...document.querySelectorAll('.stock-foto-dialog button')].find((b) => b.textContent === 'Usar este número');
  fireEvent.click(usar);
  assert.deepEqual(used, [48]);
  assert.equal(document.querySelector('.stock-foto-dialog'), null);
  cleanup();
});

test('«Contar con foto» sin campo de conteo: solo muestra; encimados avisa', async () => {
  const counter = async () => ({ conteo: parseCount('{"encimados":true}') });
  const view = render(React.createElement(CountPhotoButton, { counter }));
  fireEvent.click(view.getByRole('button', { name: /Contar con foto/ }));
  fireEvent.change(document.querySelector('.stock-foto-dialog input[type=file]'), { target: { files: [jpeg()] } });
  await waitFor(() => assert.ok(document.body.textContent.includes('separalos')));
  assert.equal([...document.querySelectorAll('.stock-foto-dialog button')].some((b) => b.textContent === 'Usar este número'), false);
  cleanup();
  const ok = render(React.createElement(CountPhotoButton, { counter: async () => ({ conteo: { cantidad: 3, minimo: 3, maximo: 3, codigos: [] } }) }));
  fireEvent.click(ok.getByRole('button', { name: /Contar con foto/ }));
  fireEvent.change(document.querySelector('.stock-foto-dialog input[type=file]'), { target: { files: [jpeg()] } });
  await waitFor(() => assert.ok(document.body.textContent.includes('el stock no se cambia')));
  cleanup();
});
