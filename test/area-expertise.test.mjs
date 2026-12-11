import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EXPERTISE, expertiseForArea, expertiseForSpecialist, expertiseParts, domainsForQuestion, expertiseMarkdown, expertiseText } from '../src/area-expertise.mjs';
import { MESA_AREA_IDS, specialistMessages, areaMessages, minutesMessages, MESA_AREAS } from '../src/mesa-chica.mjs';

test('cada área de la Mesa recibe un manual del experto con reglas de Poliplast', () => {
  for (const area of MESA_AREA_IDS) {
    const text = expertiseForArea(area);
    assert.ok(text.length > 800, `${area} sin manual`);
    assert.ok(text.length <= 4500, `${area} pasa el tope (${text.length})`);
    assert.match(text, /Reglas de Poliplast|Lo que sabe un experto/);
    assert.match(text, /Cómo piensa la Mesa/, `${area} sin la forma de pensar de la Mesa`);
  }
});

test('cada dominio está completo y apunta a áreas que existen', () => {
  const ids = new Set();
  for (const row of EXPERTISE) {
    assert.ok(!ids.has(row.id), `id repetido ${row.id}`); ids.add(row.id);
    assert.ok(row.quien && row.principios.length >= 3, `${row.id} flojo`);
    assert.ok(row.areas.length && row.areas.every((area) => MESA_AREA_IDS.includes(area)), `${row.id} con área que no existe`);
    assert.ok(row.pregunta instanceof RegExp);
    assert.ok(row.lecturas.length, `${row.id} sin lecturas`);
  }
});

test('el manual no trae precios en pesos ni datos que cambian (salvo las reglas de precio que fijó Felipe)', () => {
  const all = EXPERTISE.flatMap((row) => [...row.principios, ...row.poliplast, ...row.cuentas, ...row.numeros]).join('\n');
  assert.doesNotMatch(all, /\$\s?\d/);
});

test('reglas clave de Poliplast están en el manual', () => {
  const md = expertiseMarkdown();
  assert.match(md, /COT.*VENTA sin factura/);
  assert.match(md, /divisa BNA/i);
  assert.match(md, /FECHA DE COBRO/);
  assert.match(md, /BRUTO/);
  assert.match(md, /01\/01\/2026/);
});

test('el especialista y la reunión del CEO reciben el manual en el mensaje', () => {
  const specialist = MESA_AREAS.ventas[0];
  const expertise = expertiseForSpecialist('ventas');
  assert.ok(expertise.length > 300);
  const [msg] = specialistMessages({ area: 'ventas', specialist, board: 'x', expertise });
  assert.match(msg.content, /MANUAL DEL EXPERTO/);
  const [area] = areaMessages({ area: 'cobranzas', board: 'x', expertise: expertiseForArea('cobranzas') });
  assert.match(area.content, /MANUAL DEL EXPERTO[\s\S]*Créditos y cobranzas/);
  const [minutes] = minutesMessages({ day: '2026-12-11', expertise: expertiseForArea('lider') });
  assert.match(minutes.content, /Dirección general/);
  const [plain] = areaMessages({ area: 'cobranzas', board: 'x' });
  assert.doesNotMatch(plain.content, /MANUAL DEL EXPERTO/);
});

test('Poli suma el manual del tema de la pregunta con sus módulos', () => {
  assert.deepEqual(domainsForQuestion('¿Cómo armo la LP de MAS TIN?').map((row) => row.id), ['mastin']);
  const parts = expertiseParts('¿qué hago con un cheque de pago diferido que vence?');
  assert.ok(parts.some((part) => /Cobros, recibos/.test(part.text)));
  assert.ok(parts.every((part) => part.text.length < 2100));
  assert.deepEqual(expertiseParts('hola, cómo andás'), []);
  assert.equal(expertiseParts('relación de mezcla del poliol')[0].module, null);
});

test('expertiseText corta en renglón entero', () => {
  const text = expertiseText('ventas', { max: 500 });
  assert.ok(text.length <= 500);
  assert.ok(!text.endsWith('…'));
});

test('docs/MANUAL_DEL_EXPERTO.md está al día (correr node scripts/build-expert-manual.mjs)', () => {
  const file = readFileSync(new URL('../docs/MANUAL_DEL_EXPERTO.md', import.meta.url), 'utf8');
  assert.equal(file, expertiseMarkdown());
});
