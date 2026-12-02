import test from 'node:test';
import assert from 'node:assert/strict';
import { lastInvoices, splitNumber } from '../src/quote-client.mjs';
import { listGap, pickRow } from '../src/quote-model.mjs';
import { contabiliumDraft, missingColumn, quoteRow, quoteSummary, withoutUnit } from '../src/quote-store.js';
import { quoteContact, quoteMailLink, quoteMessage, quoteWhatsappLink } from '../src/quote-send.mjs';

test('Presupuestos 02/12: punto de venta y número salen del comprobante', () => {
  assert.deepEqual(splitNumber('0006-00011425'), { pv: '0006', nro: '00011425' });
  assert.deepEqual(splitNumber('3-125'), { pv: '0003', nro: '125' });
  assert.deepEqual(splitNumber('000600011425'), { pv: '0006', nro: '00011425' });
  assert.deepEqual(splitNumber(''), { pv: '', nro: '' });
  const [inv] = lastInvoices([{ id: 1, tipo: 'FCA', numero: '0013-00000077', fecha: '2026-11-30', company: 'COMARG' }], [{ comprobante_id: 1, codigo: 'pu-46', nombre: 'PU-46', cantidad: 12, neto_usd: 120 }]);
  assert.equal(inv.company, 'COMARG');
  assert.equal(inv.pv, '0013');
  assert.equal(inv.nro, '00000077');
  assert.equal(inv.lines[0].qty, 12); // la cantidad de la factura viaja al botón «Sumar»
});

test('Presupuestos 02/12: aviso en el renglón si el producto no tiene precio en la lista elegida', () => {
  const unique = [{ wholesale: false, from: 1, to: null, gross: 121, net: 100, vat: 0.21, list: 'Lista' }];
  assert.equal(listGap(unique, 'minorista'), null);
  assert.match(listGap(unique, 'mayorista'), /No tiene precio mayorista/);
  assert.equal(pickRow(unique, 'mayorista', 1).gross, 121); // va con su precio único, no queda sin precio
  assert.match(listGap([{ wholesale: true, from: 1, to: null, gross: 1, net: 1 }], 'minorista'), /No tiene precio minorista/);
  assert.equal(listGap([], 'mayorista'), null);
});

test('Presupuestos 02/12: unidad de negocio, punto de venta y CUIT se guardan (y se puede guardar sin la migración)', () => {
  const row = quoteRow({ number: 'PA-1', userId: 'u', client: 'Sur', mode: 'minorista', unit: 'POLIPLAST', pv: '0006', cuit: '30-71576484-5' });
  assert.equal(row.business_unit, 'POLIPLAST');
  assert.equal(row.point_of_sale, '0006');
  assert.equal(row.client_cuit, '30715764845');
  const bare = withoutUnit(row);
  assert.ok(!('business_unit' in bare) && !('point_of_sale' in bare) && !('client_cuit' in bare));
  assert.ok(missingColumn({ code: 'PGRST204', message: "Could not find the 'business_unit' column of 'sales_quotes' in the schema cache" }));
  assert.ok(!missingColumn({ code: '23514', message: 'violates check constraint' }));
  const summary = quoteSummary({ ...row, issued_at: '2026-12-02T12:00:00Z' }, []);
  assert.equal(summary.unit, 'POLIPLAST');
  assert.equal(summary.pv, '0006');
});

test('Presupuestos 02/12: datos listos para Contabilium (no se envían)', () => {
  const line = { sku: 'PU-46', name: 'PU-46', quantity: 3, row: { net: 10, gross: 12.1, vat: 0.21 } };
  const draft = contabiliumDraft({ unit: 'POLIPLAST', pv: '0006', client: 'Sur SRL', cuit: '30-1', lines: [line] });
  assert.equal(draft.ready, true);
  assert.deepEqual(draft.items, [{ codigo: 'PU-46', descripcion: 'PU-46', cantidad: 3, precioUnitarioNetoUsd: 10, iva: 0.21 }]);
  assert.deepEqual(contabiliumDraft({ lines: [] }).missing, ['unidad de negocio', 'punto de venta', 'cliente', 'productos']);
});

test('Presupuestos 02/12: mail y WhatsApp solo si hay dato, texto con saludo y nada se envía solo', () => {
  const client = { company: 'Sur SRL', email: 'compras@sur.com.ar', phone: '011 15 5262-7555', contacts: [{ name: 'Marta Gómez', primary: true, phone: '' }] };
  const contact = quoteContact(client);
  assert.equal(contact.email, 'compras@sur.com.ar');
  assert.equal(contact.mobile, '5491152627555');
  assert.equal(contact.name, 'Marta');
  const fixed = quoteContact({ company: 'X', phone: '011 4222-3333' });
  assert.equal(fixed.mobile, '');
  assert.equal(quoteWhatsappLink(fixed, 'hola'), '');
  assert.equal(quoteContact(null, { email: 'a@b.com', telefono: '+54 9 223 555 1234' }).mobile, '5492235551234');
  const lines = [{ key: '1', name: 'PU-46', sku: 'PU-46', quantity: 4, row: { gross: 12.1, net: 10 } }];
  const text = quoteMessage({ greet: 'Marta', client: 'Sur SRL', number: 'PA-1', lines, totals: { gross: 48.4, net: 40 }, validDays: 7, seller: 'Felipe' });
  assert.match(text, /^Hola Marta/);
  assert.match(text, /4 × PU-46/);
  assert.match(text, /válidos por 7 días/);
  assert.match(text, /Felipe/);
  assert.match(quoteWhatsappLink(contact, text), /^https:\/\/wa\.me\/5491152627555\?text=Hola/);
  const mail = quoteMailLink({ to: contact.email, number: 'PA-1', text, account: 'felipe@grupopoliplast.com.ar' });
  assert.match(mail, /^https:\/\/mail\.google\.com\/mail\/\?view=cm/);
  assert.ok(!decodeURIComponent(mail).includes('*'));
  assert.equal(quoteMailLink({ to: '', text }), '');
});

test('Presupuestos 02/12: número de Contabilium y borrar solo si no está allá', async () => {
  const { contabiliumNumber, deleteCheck } = await import('../src/quote-store.js');
  assert.equal(contabiliumNumber('6-1234'), '0006-00001234');
  assert.equal(contabiliumNumber('1234', '0006'), '0006-00001234');
  assert.equal(contabiliumNumber('000600011425'), '0006-00011425');
  assert.equal(contabiliumNumber('1234'), ''); // sin punto de venta no se adivina
  assert.equal(deleteCheck({}, false).ok, true);
  assert.equal(deleteCheck({ contabilium_numero: '0006-00000001' }, false).ok, true); // ya no está en Contabilium
  const blocked = deleteCheck({ contabilium_numero: '0006-00000001' }, true);
  assert.equal(blocked.ok, false);
  assert.match(blocked.reason, /ya está en Contabilium \(N\.º 0006-00000001\)/);
});

test('Presupuestos 02/12: borrar consulta Contabilium y no borra si el número figura', async () => {
  const { deleteQuote } = await import('../src/quote-store.js');
  const calls = [];
  const fake = (found) => ({ from(table) {
    const q = { select() { return q; }, eq(col, val) { calls.push([table, col, val]); return q; }, limit() { return Promise.resolve({ data: found ? [{ id: 1 }] : [], error: null }); }, delete() { calls.push([table, 'delete']); return { eq: () => Promise.resolve({ error: null }) }; } };
    return q;
  } });
  const quote = { id: 'q1', contabilium_company: 'POLIPLAST', contabilium_numero: '0006-00000001' };
  assert.equal((await deleteQuote(fake(true), quote)).ok, false);
  assert.ok(!calls.some((call) => call[1] === 'delete'));
  calls.length = 0;
  assert.equal((await deleteQuote(fake(false), quote)).ok, true);
  assert.deepEqual(calls.filter((call) => call[1] === 'delete').map((call) => call[0]), ['sales_quote_items', 'sales_quotes']);
});
