// Método PACS en las campañas: autoridad (nada inventado), secuencia de 5 toques y en qué toque responden.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TOUCHES, authorityOf, fillAuthority, nextTouch, proofCount, proofFor, touchTemplates, warmUpLinks } from '../src/prospect-pacs.mjs';
import { blankCampaign, campaignFunnel, campaignMessage, touchMessage } from '../src/prospect-campaigns.mjs';
import { blankProspect, setProspectState } from '../src/prospect-model.mjs';

const touchAt = (prospect, dates) => dates.reduce((p, at, i) => setProspectState(p, 'Contactado', i ? 'Seguimiento' : '', `${at}T12:00:00Z`), prospect);

test('secuencia: días 0, 3, 7, 12 y 18, mínimo 2 días entre toques, cierre 4 días después del último', () => {
  assert.deepEqual(TOUCHES.map((t) => t.day), [0, 3, 7, 12, 18]);
  const p = blankProspect({ id: 'p', company: 'X' });
  assert.equal(nextTouch(p, '2026-12-01').touch.n, 1);
  const one = touchAt(p, ['2026-12-01']);
  assert.equal(nextTouch(one, '2026-12-03'), null);
  assert.equal(nextTouch(one, '2026-12-04').touch.key, 'caso');
  const two = touchAt(p, ['2026-12-01', '2026-12-06']);
  assert.equal(nextTouch(two, '2026-12-07'), null, 'el 2 se mandó tarde: espera 2 días');
  assert.equal(nextTouch(two, '2026-12-08').touch.key, 'ficha');
  const four = touchAt(p, ['2026-12-01', '2026-12-04', '2026-12-08', '2026-12-13']);
  assert.equal(nextTouch(four, '2026-12-19').touch.key, 'cierre');
  const five = touchAt(p, ['2026-12-01', '2026-12-04', '2026-12-08', '2026-12-13', '2026-12-19']);
  assert.equal(nextTouch(five, '2026-12-22'), null);
  assert.equal(nextTouch(five, '2026-12-23').kind, 'close');
  const answered = setProspectState(one, 'Con interés', '', '2026-12-02T12:00:00Z');
  assert.equal(nextTouch(answered, '2026-12-20'), null, 'si respondió sale de la secuencia');
});

test('prueba: solo clientes que ya compraron, de esos rubros; mínimo 3 o el número a mano', () => {
  const campaign = blankCampaign({ family: 'Planchas', rubros: ['cámaras frigoríficas', 'paneles'] }, { id: 'c' });
  const clients = [
    { id: 1, industry: 'Paneles', lastPurchase: '2026-10-01' },
    { id: 2, industry: 'Cámaras frigoríficas', contabilium: { ultimaCompra: '2026-11-01' } },
    { id: 3, industry: 'Paneles', stage: 'Apertura' }, // recién prospectado: no cuenta
    { id: 4, industry: 'Colchones', lastPurchase: '2026-10-01' },
    { id: 5, industry: 'paneles', lastPurchase: '2026-01-01', deleted: true },
  ];
  assert.equal(proofCount(campaign, clients), 2);
  assert.equal(proofFor(campaign, clients).count, 0, 'con 2 no se usa');
  assert.equal(proofFor({ ...campaign, authority: { pruebaManual: '25' } }, clients).count, 25);
  const three = [...clients, { id: 6, industry: 'Paneles sándwich', items: [{}] }];
  assert.equal(proofFor(campaign, three).count, 3);
});

test('los toques usan el caso o la prueba si existen, y nunca inventan', () => {
  const campaign = blankCampaign({ family: 'Planchas', rubros: ['paneles'] }, { id: 'c' });
  const sinNada = touchTemplates(campaign, []);
  assert.doesNotMatch(sinNada.caso, /\{caso\}|\{prueba\}/);
  assert.doesNotMatch(sinNada.ficha, /\{ficha\}/);
  const conCaso = { ...campaign, authority: { ...authorityOf(campaign), caso: 'Una fábrica de paneles pasó a dosificado.', ficha: 'Sistema 770-IR', fichaUrl: 'https://x.y/ficha.pdf' } };
  const msg = campaignMessage(conCaso, blankProspect({ id: 'p', company: 'Paneles Sur', rubro: 'paneles' }), 'Felipe');
  assert.match(msg.touches.caso, /Una fábrica de paneles pasó a dosificado\. ¿Les pasa/);
  assert.match(msg.touches.ficha, /Sistema 770-IR.*https:\/\/x\.y\/ficha\.pdf/);
  assert.match(msg.touches.llamada, /Preguntar por: jefe de planta/);
  assert.match(touchMessage(msg, TOUCHES[4]), /no te escribo más/);
  for (const text of Object.values(msg.touches)) {
    assert.doesNotMatch(text, /\{[a-zA-Z]+\}/, 'sin huecos sin completar');
    assert.doesNotMatch(text, /\$|USD|precio/i, 'sin precios');
  }
  assert.equal(fillAuthority('{prueba}', campaign, []), 'varias');
});

test('resultados: en qué toque respondieron; calentar el contacto antes de escribir', () => {
  const p = (id, dates, state) => { let x = touchAt(blankProspect({ id, campaignId: 'c' }), dates); if (state) x = setProspectState(x, state, '', '2026-12-30T12:00:00Z'); return x; };
  const funnel = campaignFunnel({ id: 'c' }, [p('a', ['2026-12-01'], 'Con interés'), p('b', ['2026-12-01', '2026-12-04'], 'Con interés'), p('c', ['2026-12-01'])]);
  assert.deepEqual(funnel.total.byTouch, [1, 1, 0, 0, 0]);
  assert.deepEqual(warmUpLinks({ website: 'paneles.com.ar', instagram: '@panelessur' }).map((l) => l.url), ['https://paneles.com.ar', 'https://instagram.com/panelessur']);
  assert.match(warmUpLinks({ company: 'Paneles Sur', city: 'Rosario' })[0].url, /google\.com\/search\?q=Paneles%20Sur%20Rosario/);
});
