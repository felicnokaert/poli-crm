import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { render, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { loadJsxModule } from './helpers/load-jsx.mjs';
import {
  addressKey, dedupeEntries, entityKey, entriesFromClient, entriesFromNote, entriesFromPedido, extractFromText, groupMemory,
  latestOf, mailKey, memoryFilter, memoryLabel, memorySourceLabel, nameKey, phoneKey, valueKey,
} from '../src/contact-memory.mjs';

afterEach(cleanup);

// Mismos ejemplos que se probaron contra memoria_nombre/memoria_tel/memoria_mail/memoria_dir en la base (4/12).
test('normalizar: igual que la base', () => {
  assert.deepEqual(['ACME S.R.L.', 'Arraras Alba Fernanda S.A.', 'MAS TIN S.A.C.I.F.', 'Pérez y Hnos. de la Ñandú', 'Distribuidora El Sol  S.A.S'].map(nameKey),
    ['acme', 'alba arraras fernanda', 'mas tin', 'nandu perez', 'distribuidora sol']);
  assert.deepEqual(['+54 9 11 5262-7555', '011 5262-7555', '00 54 11 4444 5555', '1234', '(0223) 15-555-1234'].map(phoneKey),
    ['1152627555', '1152627555', '1144445555', '', '3155551234']);
  assert.deepEqual([' Compras@Acme.com.ar ', 'sin arroba', 'a@b'].map(mailKey), ['compras@acme.com.ar', '', '']);
  assert.equal(addressKey('Av. Mitre 1.234', 'Quilmes'), 'av mitre 1234|quilmes');
  assert.equal(addressKey('Avenida Mitre 1234', 'QUILMES'), 'av mitre 1234|quilmes');
  assert.equal(addressKey('Calle 12 N° 345 e/ 5 y 6', 'La Plata'), '12 345 5 6|la plata');
  assert.equal(addressKey('', 'x'), '');
});

test('la ficha se busca por CUIT y si no, por nombre', () => {
  assert.equal(entityKey({ cuit: '30-71234567-8', name: 'Acme' }), 'cuit:30712345678');
  assert.equal(entityKey({ cuit: '123', name: 'Acme S.A.' }), 'nombre:acme');
  assert.equal(memoryFilter({ cuit: '30712345678', name: 'ACME SRL', names: ['Acme'] }), 'entity_key.eq.cuit:30712345678,name_key.eq."acme"');
  assert.equal(memoryFilter({ name: 'Acme', names: ['Taller Gómez'] }), 'name_key.in.("acme","gomez taller")');
  assert.equal(memoryFilter({}), '');
});

test('notas: saca mails y teléfonos, no CUIT ni números de remito', () => {
  const found = extractFromText('Llamar a Juan al +54 9 11 5262-7555 o a compras@acme.com.ar. CUIT 30-71234567-8, remito 0006-00012345, tel fijo (011) 4222-1234.');
  assert.deepEqual(found.mails, ['compras@acme.com.ar']);
  assert.deepEqual(found.phones.map(phoneKey), ['1152627555', '1142221234']);
  const entries = entriesFromNote({ contact: 'Juan', clientPhone: '11 5262 7555', clientEmail: 'COMPRAS@acme.com.ar', summary: 'Pasó el mail compras@acme.com.ar y el 011 5262-7555' });
  // sin duplicar: el teléfono y el mail del formulario y del texto son los mismos
  assert.deepEqual(entries.map((e) => e.kind), ['contacto', 'telefono', 'mail']);
});

test('pedido de Entregas: dirección, teléfono, quien recibe y expreso (sin «Otro»)', () => {
  const pedido = { direccion: 'Av. Mitre 1234', localidad: 'Quilmes', telefono: '1152627555', contacto: 'Ana', expreso_id: 'x1' };
  assert.deepEqual(entriesFromPedido(pedido, { nombre: 'OCA' }).map((e) => e.kind), ['direccion', 'telefono', 'contacto', 'expreso']);
  assert.deepEqual(entriesFromPedido(pedido, { nombre: 'Otro' }).map((e) => e.kind), ['direccion', 'telefono', 'contacto']);
  assert.equal(valueKey('expreso', { expreso_id: 'x1' }), 'id:x1');
  assert.equal(valueKey('expreso', { nombre: 'Vía Cargo S.A.' }), 'nombre:cargo via');
});

test('lo de la ficha entra sin repetir', () => {
  const entries = entriesFromClient({ phone: '011 5262-7555', email: 'a@acme.com', contacts: [{ name: 'Ana', role: 'Compras', phone: '+54 9 11 5262 7555', email: 'A@acme.com' }] });
  assert.deepEqual(entries.map((e) => `${e.kind}:${valueKey(e.kind, e.value)}`), ['telefono:1152627555', 'mail:a@acme.com', 'contacto:ana']);
  assert.equal(dedupeEntries([...entries, ...entries]).length, 3);
});

const row = (over = {}) => ({ id: Math.random().toString(36).slice(2), kind: 'telefono', value_key: '1152627555', value: { telefono: '11 5262-7555' }, uses: 1, first_seen: '2026-11-01T10:00:00Z', last_used: '2026-11-01T10:00:00Z', source: 'entregas #1', last_source: 'entregas #1', removed_at: null, ...over });

test('agrupar: une copias por CUIT y por nombre, lo último primero, borrado aparte', () => {
  const groups = groupMemory([
    row({ last_used: '2026-11-01T10:00:00Z' }),
    row({ last_used: '2026-12-02T10:00:00Z', last_source: 'mostrador N° 4', value: { telefono: '+54 9 11 5262-7555', nombre: 'Ana' } }),
    row({ value_key: '1144445555', value: { telefono: '11 4444 5555' }, last_used: '2026-11-20T10:00:00Z' }),
    row({ value_key: '1199999999', value: { telefono: '11 9999 9999' }, removed_at: '2026-12-03T10:00:00Z' }),
  ]);
  assert.equal(groups.telefono.active.length, 2);
  const first = groups.telefono.active[0];
  assert.equal(first.uses, 2);
  assert.equal(first.ids.length, 2);
  assert.equal(memoryLabel(first), '+54 9 11 5262-7555 (Ana)');
  assert.equal(memorySourceLabel(first), 'Mostrador · 2 veces · último 02/12/26');
  assert.equal(groups.telefono.removed.length, 1);
  assert.equal(latestOf(groups).telefono.valueKey, '1152627555');
  // si una sola copia sigue viva, el dato no está borrado
  const mixed = groupMemory([row({ removed_at: '2026-12-03T10:00:00Z' }), row()]);
  assert.equal(mixed.telefono.active.length, 1);
});

// Supabase de mentira: lo justo para la ficha (lectura, borrar/deshacer, sumar a mano).
function fakeSupabase(rows, { missing = false } = {}) {
  const calls = [];
  const result = (data, error = null) => Promise.resolve({ data, error });
  function builder(table) {
    const state = { table, op: 'select', patch: null, ids: null };
    const chain = {
      select() { return chain; }, eq() { return chain; }, or() { return chain; }, order() { return chain; }, limit() { return chain; },
      update(patch) { state.op = 'update'; state.patch = patch; return chain; },
      in(_col, ids) { state.ids = ids; return chain; },
      then(resolve, reject) {
        if (missing && table === 'contact_memory') return result(null, { code: 'PGRST205', message: 'Could not find the table public.contact_memory' }).then(resolve, reject);
        if (table === 'contact_memory' && state.op === 'update') {
          for (const r of rows) if (state.ids.includes(r.id)) Object.assign(r, state.patch);
          calls.push(['update', state.patch]);
          return result(null).then(resolve, reject);
        }
        if (table === 'contact_memory') return result(rows.map((r) => ({ ...r }))).then(resolve, reject);
        if (table === 'entregas_expresos') return result([{ id: 'oca', nombre: 'OCA', activo: true, orden: 1 }]).then(resolve, reject);
        return result([]).then(resolve, reject);
      },
    };
    return chain;
  }
  return {
    calls,
    from: builder,
    auth: { getSession: async () => ({ data: { session: { user: { email: 'felipe@grupopoliplast.com.ar' } } } }) },
    rpc: async (name, args) => {
      calls.push(['rpc', args]);
      if (missing) return { data: null, error: { code: 'PGRST202', message: 'contact_memory_sumar' } };
      if (args.p_manual) rows.push(row({ id: 'nuevo', kind: args.p_entries[0].kind, value_key: valueKey(args.p_entries[0].kind, args.p_entries[0].value), value: args.p_entries[0].value, last_used: '2026-12-04T10:00:00Z', source: 'manual', last_source: 'manual' }));
      return { data: args.p_entries.length, error: null };
    },
  };
}

test('ficha: borrar con deshacer y sumar a mano', async () => {
  const { ClientMemory } = await loadJsxModule('src/ClientMemory.jsx');
  const rows = [
    row({ id: 'a' }),
    row({ id: 'b', kind: 'direccion', value_key: 'av mitre 1234|quilmes', value: { direccion: 'Av. Mitre 1234', localidad: 'Quilmes' } }),
    row({ id: 'c', kind: 'expreso', value_key: 'id:oca', value: { expreso_id: 'oca', nombre: 'OCA', sucursal: 'Barracas' } }),
  ];
  const supabase = fakeSupabase(rows);
  const { container } = render(React.createElement(ClientMemory, { supabase, cuit: '30712345678', name: 'ACME SRL' }));
  await waitFor(() => assert.ok(container.textContent.includes('3 datos guardados')));
  assert.ok(container.textContent.includes('OCA · sucursal Barracas'));
  // borrar el teléfono
  const borrar = [...container.querySelectorAll('button')].filter((b) => b.textContent === 'Borrar');
  const telItem = [...container.querySelectorAll('.client-memory-list > li')].find((li) => li.textContent.includes('5262'));
  fireEvent.click(telItem.querySelector('.danger-link'));
  await waitFor(() => assert.ok(container.querySelector('.client-memory-undo')));
  assert.equal(rows[0].removed_by, 'felipe@grupopoliplast.com.ar');
  assert.ok(container.textContent.includes('Borrados (1)'));
  assert.equal(borrar.length, 3);
  // deshacer
  fireEvent.click(container.querySelector('.client-memory-undo button'));
  await waitFor(() => assert.ok(!container.querySelector('.client-memory-undo')));
  assert.equal(rows[0].removed_at, null);
  // sumar un mail a mano: un mail inválido no se manda
  const sumarMail = [...container.querySelectorAll('button')].find((b) => b.textContent === '+ Sumar mail');
  fireEvent.click(sumarMail);
  const form = container.querySelector('.client-memory-form');
  const mailInput = form.querySelector('input[type="email"]');
  fireEvent.change(mailInput, { target: { value: 'no-es-mail' } });
  fireEvent.submit(form);
  await waitFor(() => assert.ok(form.textContent.includes('no parece válido')));
  fireEvent.change(mailInput, { target: { value: 'pagos@acme.com' } });
  fireEvent.submit(form);
  await waitFor(() => assert.ok(container.textContent.includes('pagos@acme.com')));
  const manual = supabase.calls.find(([kind, args]) => kind === 'rpc' && args.p_manual);
  assert.equal(manual[1].p_source, 'manual');
});

test('ficha: sin la tabla avisa y no rompe', async () => {
  const { ClientMemory } = await loadJsxModule('src/ClientMemory.jsx');
  const { container } = render(React.createElement(ClientMemory, { supabase: fakeSupabase([], { missing: true }), cuit: '', name: 'Acme' }));
  await waitFor(() => assert.ok(container.textContent.includes('se activa cuando se aplique en la base')));
});
