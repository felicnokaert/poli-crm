// Arreglos del 6/12 a partir del examen del 30/11 (preguntas reales de Mercado Libre).
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAiContext, detectIntent, rankRows } from '../src/assistant-answer.mjs';
import { examinable, pickQuestions, trainingContext } from '../src/assistant-training.mjs';
import { JUDGE_PROMPT, SYSTEM_PROMPT, parseVerdict } from '../lib/assistant-ai.mjs';

const pregunta = (question, answer, family = '') => ({ kind: 'pregunta', body: `${family ? `[Otra publicación de la familia: ${family}] ` : ''}Pregunta: ${question}\nRespuesta: ${answer}` });

test('las «preguntas parecidas» son las que se parecen, no las primeras de la publicación', () => {
  // Caso real: «Es apto alimentación» (balde negro). La respuesta estaba en la pregunta 10 de 34 y la IA veía solo las 6 primeras.
  const rows = [
    ...Array.from({ length: 8 }, (_, index) => pregunta(`Tienen color azul ${index}?`, 'Sí, hay azul.')),
    pregunta('Hola, son grado alimenticio?.', 'No, este tipo de baldes no son de grado alimenticio.'),
  ];
  const query = 'Es apto alimentación';
  const ranked = rankRows(rows, query, detectIntent(query), { max: 3 });
  assert.match(ranked[0].body, /grado alimenticio/);
  const context = buildAiContext({ intent: detectIntent(query), mlRows: rows, query });
  assert.match(context, /no son de grado alimenticio/);
  // Sin pregunta (otros usos) sigue como antes: las 6 primeras.
  assert.doesNotMatch(buildAiContext({ mlRows: rows }), /alimenticio/);
});

test('rankRows: «¿viene con boquilla?» trae la respuesta de la boquilla aunque esté entre 31', () => {
  const rows = [
    ...Array.from({ length: 30 }, (_, index) => pregunta(`Sirve para pintar paredes ${index}?`, 'Sí, sirve para látex.')),
    pregunta('Hola con que boquilla viene?', 'Número de boquilla 521.'),
  ];
  const query = 'Ya viene con la boquilla incluida para usar con latex interior?';
  assert.match(rankRows(rows, query, detectIntent(query), { max: 2 })[0].body, /521/);
});

test('rankRows: a igual parecido, primero la misma publicación que la familia', () => {
  const rows = [pregunta('Rinde mucho?', 'Rinde 2 m2.', 'Otra'), pregunta('Rinde mucho?', 'Rinde 3 m2.')];
  assert.match(rankRows(rows, 'cuanto rinde', detectIntent('cuanto rinde'))[0].body, /3 m2/);
});

test('trainingContext usa la pregunta para elegir las parecidas', () => {
  const row = { id: 'x', item_id: 'i', title: 'Balde Negro 20 L', question: 'Es apto alimentación', answer: 'No es apto.' };
  const siblings = [
    ...Array.from({ length: 10 }, (_, index) => ({ id: `s${index}`, item_id: 'i', question: `Tienen tapa ${index}?`, answer: 'Sí, con tapa.' })),
    { id: 'g', item_id: 'i', question: 'Son grado alimenticio?', answer: 'No, este tipo de baldes no son de grado alimenticio.' },
  ];
  assert.match(trainingContext(row, siblings).context, /grado alimenticio/);
});

test('examen: no toma preguntas cuya respuesta depende del momento o que no se entienden solas', () => {
  assert.equal(examinable({ question: 'Hola sirve para domes??', answer: 'Hola, en este momento no tenemos stock de resina para domes, la semana próxima.' }), false);
  assert.equal(examinable({ question: 'Cuanto es el valor 36 m² de lamina', answer: 'El valor aproximado es $1.400.000 con envío.' }), false);
  assert.equal(examinable({ question: 'TENÉS EL LINK DONDE COMPRAR LA PISTOLA', answer: 'Hola, te dejo el link https://articulo.mercadolibre.com.ar/MLA-123-pistola' }), false);
  assert.equal(examinable({ question: '1 metro aproximadamente', answer: 'Unos 20 kg.' }), false);
  assert.equal(examinable({ question: 'Es apto alimentación', answer: 'No es apto para alimentación.' }), true);
  const titles = { a: 'Resina', b: 'Balde' };
  const questions = [
    ...['1', '2', '3'].map((n) => ({ id: `a${n}`, item_id: 'a', question: 'sirve para domes?', answer: 'No tenemos stock, ingresa la semana próxima.' })),
    ...['1', '2', '3'].map((n) => ({ id: `b${n}`, item_id: 'b', question: 'es apto alimentos?', answer: 'No es apto.' })),
  ];
  assert.deepEqual(pickQuestions(questions, titles, { count: 5, seed: 1 }).map((row) => row.item_id), ['b']);
});

test('el asistente deriva lo que cambia día a día en vez de inventarlo', () => {
  assert.match(SYSTEM_PROMPT, /Stock, costo de envío, demora de entrega, precio especial o link de compra/);
  assert.match(SYSTEM_PROMPT, /No digas "no tengo el dato" si está en "Preguntas parecidas"/);
});

test('juez: misma respuesta con otras palabras, datos del momento y respuesta real vacía', () => {
  assert.match(JUDGE_PROMPT, /500 g\/m² = 2 m² por kg/);
  assert.match(JUDGE_PROMPT, /depende del momento/);
  assert.match(JUDGE_PROMPT, /no contesta lo preguntado \(cortada/);
});

test('el examen solo aprende la respuesta del equipo si dice lo mismo que la real de esa pregunta', async () => {
  const { learnable, agreesWithReal } = await import('../lib/ai-exam.mjs');
  // Casos reales aprendidos mal entre el 30/11 y el 6/12.
  assert.equal(learnable({ verdict: 'sin-dato' }, { text: 'Le sirve perfectamente.', uses: 5 }, 'Hola, no es apto para alimentación de Foam Factory.'), null);
  assert.equal(learnable({ verdict: 'incorrecta' }, { text: 'El ancho maximo de este tipo de piso es de 1.20mts.', uses: 4 }, 'Debe ofertar por 3 unidades de esta publicación.'), null);
  assert.equal(learnable({ verdict: 'incorrecta' }, { text: 'Se calcula un rendimiento de 1.3kg en un espesor de 2,5cm por m2.', uses: 3 }, 'Unos 20 kg para 1 metro.'), null);
  // Lo que sí coincide se sigue aprendiendo.
  assert.equal(learnable({ verdict: 'sin-dato' }, { text: 'Se calcula un rendimiento de 500 gramos por m2.', uses: 3 }, 'Hola, se calculan 500 gramos por m2. Saludos'), 'Se calcula un rendimiento de 500 gramos por m2.');
  assert.ok(agreesWithReal('No realizamos trabajos a medida.', 'Hola, no realizamos trabajos a medida. Saludos Brenda'));
  assert.ok(!agreesWithReal('Sí, realizamos trabajos a medida.', 'No realizamos trabajos a medida.'));
});

test('parseVerdict: «incorrecta» fuera del JSON ya no se lee como correcta y acepta variantes', () => {
  assert.equal(parseVerdict('La respuesta de la IA es incorrecta: da otro rendimiento.').verdict, 'incorrecta');
  assert.equal(parseVerdict('{"veredicto":"sin dato","motivo":"No contesta"}').verdict, 'sin-dato');
  assert.equal(parseVerdict('{"veredicto":"Correcto","motivo":"Igual"}').verdict, 'correcta');
  assert.equal(parseVerdict('{"veredicto":"sin_dato","motivo":"x"}').verdict, 'sin-dato');
  assert.equal(parseVerdict('Veredicto: correcta').verdict, 'correcta');
  assert.equal(parseVerdict('nada claro').verdict, 'parcial');
});
