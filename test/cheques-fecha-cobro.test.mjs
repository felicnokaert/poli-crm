// 06/12 (Felipe): de cada cheque o e-cheq se guardan dos fechas; la PRINCIPAL es la de cobro (cuándo vence) y la de
// emisión es secundaria («emitido el …»). Nunca se ordena ni se agrupa un vencimiento por la emisión.
import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import test from 'node:test';
import assert from 'node:assert/strict';
import { cobroDelPago, porFechaDeCobro } from '../src/cheque-format.mjs';
import { faltantes } from '../src/recibos-bandeja.mjs';
import { textoContabilium } from '../src/cobros-logic.mjs';
import { informeTenencias } from '../src/tesoreria-informes.mjs';
import { paraRevisar } from '../src/tesoreria.mjs';

function fakeDb(responder) {
  const calls = [];
  const builder = (table) => {
    const q = { table, ops: [] };
    const chain = new Proxy({}, {
      get(_, prop) {
        if (prop === 'then') {
          const result = responder(q) || { data: null, error: null };
          calls.push(q);
          return (resolve, reject) => Promise.resolve(result).then(resolve, reject);
        }
        return (...args) => { q.ops.push([prop, ...args]); return chain; };
      },
    });
    return chain;
  };
  return { calls, from: builder, rpc: (name, args) => builder(`rpc:${name}`).select(args) };
}
const op = (q, name) => q.ops.find(([n]) => n === name);

test('cheques: sin fecha de cobro no se confirma; el aviso lo dice con esas palabras', () => {
  const ok = { fecha: '2026-12-02', importe: '1000', cliente_id: 'c', unidad_id: 'u', tipo: 'echeq' };
  assert.deepEqual(faltantes(ok, [{ nro: '1', fecha_emision: '2026-12-01', fecha_pago: '' }]), ['la fecha de cobro del e-cheq']);
  assert.deepEqual(faltantes({ ...ok, tipo: 'cheque' }, [{ nro: '1', fecha_emision: '', fecha_pago: '' }]), ['la fecha de cobro del cheque']);
  assert.deepEqual(faltantes({ ...ok, tipo: 'cheque' }, [{ nro: '1', fecha_emision: '', fecha_pago: '2026-12-30' }]), ['la fecha de emisión del cheque']);
  assert.deepEqual(faltantes(ok, [{ nro: '1', fecha_emision: '2026-12-01', fecha_pago: '2027-01-15' }]), []);
});

test('cheques: el orden de vencimientos es por fecha de cobro, nunca por emisión (sin cobro al final)', () => {
  const lista = [
    { id: 'a', fecha_emision: '2026-11-01', fecha_pago: '2027-02-01' },
    { id: 'b', fecha_emision: '2026-12-05', fecha_pago: '2026-12-20' },
    { id: 'c', fecha_emision: '2026-10-01', fecha_pago: null },
    { id: 'd', fecha_emision: '2026-12-06', fecha_pago: '2027-01-10' },
  ];
  assert.deepEqual([...lista].sort(porFechaDeCobro).map((c) => c.id), ['b', 'd', 'a', 'c']);
  assert.equal(cobroDelPago({ cheques: lista }), '2026-12-20');
  assert.equal(cobroDelPago({ cheques: [{ fecha_emision: '2026-12-01' }] }), '');
});

test('cheques: el texto para Contabilium pone primero el cobro y la emisión como «emitido el»', () => {
  const texto = textoContabilium({
    empresa: 'POLIPLAST', fecha: '2026-12-02', cliente: { razonSocial: 'X' }, comprobantes: [], cobranzaACuentaArs: 0,
    formasDeCobro: [{ forma: 'Cheque', importe: 1000, cheque: { numero: '12', fechaEmision: '2026-12-01', fechaCobro: '2027-01-15' } }],
    retenciones: [], totales: { totalCobranza: 1000 }, observaciones: '',
  });
  assert.match(texto, /cobro 15\/01\/2027 · emitido el 01\/12\/2026/);
});

test('tesorería e informes: vencimientos por fecha de cobro aunque la emisión sea vieja', () => {
  const today = '2026-12-06';
  const cheques = [
    // Emitido hace meses pero cobra en 3 días: vence esta semana.
    { id: '1', estado: 'en_cartera', importe: 100, fecha_emision: '2026-08-01', fecha_pago: '2026-12-09' },
    // Emitido hoy pero ya cobrable ayer: vencido.
    { id: '2', estado: 'en_cartera', importe: 50, fecha_emision: '2026-12-06', fecha_pago: '2026-12-05' },
  ];
  const r = paraRevisar({ cheques, today });
  assert.ok(r.some((x) => /ya venció/.test(x.texto) && x.monto === 50));
  assert.ok(r.some((x) => /vence en los próximos 7 días/.test(x.texto) && x.monto === 100));
  const inf = informeTenencias({ cheques: cheques.map((c) => ({ ...c, pago: { moneda: 'ARS', estado: 'confirmado', unidad: { codigo: 'POLIPLAST' } } })), today });
  const porId = Object.fromEntries(inf.rangos.map((x) => [x.id, x.cantidad]));
  assert.equal(porId.vencidos, 1);
  assert.equal(porId.semana, 1);
});

test('Por revisar: el cheque muestra la fecha de cobro como principal, «emitido el» aparte, y sin cobro no deja confirmar', async () => {
  const React = (await import('react')).default;
  const { render, waitFor, cleanup, fireEvent } = await import('@testing-library/react');
  const { loadJsxModule } = await import('./helpers/load-jsx.mjs');
  const { default: RecibosBandeja } = await loadJsxModule('src/RecibosBandeja.jsx');
  const pago = {
    id: 'p1', estado: 'extraido', tipo: 'echeq', importe: 5000, fecha_operacion: '2026-12-01', moneda: 'ARS', cliente_id: 'c1',
    cliente: { id: 'c1', razon_social: 'PEREZ JUAN', cuit: '20123456786' }, unidad_id: 'u1', unidad_sugerida_id: 'u1', cliente_texto: 'JUAN PEREZ',
    extraccion_json: { documento: 'comprobante_pago' }, archivo_path: 'api/x.pdf', cheques: [{ nro: '77', es_electronico: true, fecha_emision: '2026-12-01', fecha_pago: null }], duplicados: [],
  };
  const cheque = { id: 'ch1', nro: '77', es_electronico: true, importe: 5000, fecha_emision: '2026-12-01', fecha_pago: null, estado: 'en_cartera' };
  const db = fakeDb((q) => {
    if (q.table === 'pagos' && op(q, 'range')) return { data: [pago], count: 1 };
    if (q.table === 'cheques') return { data: [cheque] };
    if (q.table === 'unidades_negocio') return { data: [{ id: 'u1', codigo: 'POLIPLAST', nombre: 'Poliplast', activa: true }] };
    return { data: [] };
  });
  const client = { schema: () => db, auth: { getUser: async () => ({ data: { user: { id: 'u', email: 'felipe@grupopoliplast.com.ar' } } }) }, storage: null };
  try {
    render(React.createElement(RecibosBandeja, { client }));
    await waitFor(() => assert.ok(document.querySelector('.recibos-pago')));
    const head = document.querySelector('.recibos-pago-head').textContent;
    assert.match(head, /falta la fecha de cobro/);
    assert.match(head, /emitido el 01\/12\/26/);
    const revisar = [...document.querySelectorAll('.recibos-pago button')].find((b) => /Revisar/.test(b.textContent));
    fireEvent.click(revisar);
    await waitFor(() => assert.ok(document.querySelector('.recibos-cheque')));
    const labels = [...document.querySelectorAll('.recibos-cheque label')].map((l) => l.textContent);
    assert.match(labels[1], /Fecha de cobro/); // la principal va primero, después del número
    assert.match(labels[2], /Emitido el/);
    assert.match(document.querySelector('.recibos-cheque').textContent, /Falta la fecha de cobro/);
    assert.match(document.querySelector('.recibos-editor').textContent, /la fecha de cobro del e-cheq/);
    const confirmar = () => [...document.querySelectorAll('.recibos-editor button')].find((b) => /Confirmar/.test(b.textContent));
    assert.equal(confirmar().disabled, true);
    const cobro = [...document.querySelectorAll('.recibos-cheque label')].find((l) => /Fecha de cobro/.test(l.textContent)).querySelector('input');
    fireEvent.change(cobro, { target: { value: '2027-01-15' } });
    await waitFor(() => assert.equal(confirmar().disabled, false));
    assert.ok(!document.querySelector('.recibos-cheque [role=alert]'));
  } finally { cleanup(); }
});

test('Cobros → Cheques: lista ordenada por cobro, con «emitido el» como dato secundario', async () => {
  const React = (await import('react')).default;
  const { render, waitFor, cleanup } = await import('@testing-library/react');
  const { loadJsxModule } = await import('./helpers/load-jsx.mjs');
  const { default: CobrosCheques } = await loadJsxModule('src/CobrosCheques.jsx');
  const fila = (id, emision, cobro) => ({ id, nro: id, importe: 100, fecha_emision: emision, fecha_pago: cobro, estado: 'en_cartera', pago: { tipo: 'cheque', estado: 'confirmado', cliente: { razon_social: `C${id}` }, unidad: { codigo: 'POLIPLAST' } } });
  const db = fakeDb((q) => {
    // Llegan desordenados a propósito: la pantalla igual ordena por cobro.
    if (q.table === 'cheques') return { data: [fila('1', '2026-12-05', '2027-03-01'), fila('2', '2026-06-01', '2026-12-20'), fila('3', '2026-12-01', null)] };
    return { data: [] };
  });
  const client = { schema: () => db, auth: { getUser: async () => ({ data: { user: { id: 'u', email: 'felipe@grupopoliplast.com.ar' } } }) }, storage: null };
  try {
    render(React.createElement(CobrosCheques, { client }));
    await waitFor(() => assert.equal(document.querySelectorAll('.recibos-pago').length, 3));
    const quien = [...document.querySelectorAll('.recibos-pago-quien')].map((p) => p.textContent);
    assert.match(quien[0], /C2 · cobro 20\/12\/26 · emitido el 01\/06\/26/);
    assert.match(quien[1], /C1 · cobro 01\/03\/27/);
    assert.match(quien[2], /C3 · falta la fecha de cobro · emitido el 01\/12\/26/);
  } finally { cleanup(); }
});
