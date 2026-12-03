import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TIPOS, TIPO_IDS, aniosAl, choquesConVacaciones, diasEnComun, licenciaActual, mesesEnfermedad, revisarLicencia, sugerir, textoEstadoLicencia } from '../src/rrhh-licencias.mjs';
import { obligatorios } from '../src/rrhh-vacaciones.mjs';
import { FALLBACK } from '../lib/feriados.mjs';
import { RRHH_TABS } from '../src/screen-tabs.mjs';

const feriados = obligatorios(FALLBACK[2026]);

test('Licencias: pestaña registrada en RRHH y tipos con los días de la LCT', () => {
  assert.ok(RRHH_TABS.some((tab) => tab.id === 'licencias' && tab.que === 'Licencias'));
  assert.equal(TIPOS.maternidad.dias, 90);
  assert.equal(TIPOS.matrimonio.dias, 10);
  assert.equal(TIPOS.nacimiento.dias, 2);
  assert.match(TIPOS.nacimiento.revisar, /convenio/i);
  assert.equal(TIPOS.fallecimiento.dias, 3);
  assert.equal(TIPOS.fallecimiento_hermano.dias, 1);
  assert.equal(TIPOS.examen.dias, 2);
  assert.equal(TIPOS.examen.topeAnual, 10);
  assert.equal(TIPOS.excedencia.conGoce, false);
  assert.equal(TIPOS.sin_goce.conGoce, false);
  // Los tipos del código son los mismos que acepta la migración.
  const sql = readFileSync(new URL('../supabase/migrations/20261203_rrhh_licencias.sql', import.meta.url), 'utf8');
  for (const id of TIPO_IDS) assert.ok(sql.includes(`'${id}'`), id);
});

test('Licencias: maternidad 45 + 45 desde la fecha probable de parto, y pasar días al posparto', () => {
  const s = sugerir('maternidad', { fpp: '2026-12-20' }, feriados);
  assert.equal(s.desde, '2026-11-05'); // 45 días antes
  assert.equal(s.hasta, '2027-02-02'); // el parto + 44 días
  assert.equal(s.dias, 90);
  const corta = sugerir('maternidad', { fpp: '2026-12-20', diasPre: 30 }, feriados);
  assert.equal(corta.desde, '2026-11-20');
  assert.equal(corta.dias, 90);
  assert.match(corta.regla, /30 días antes del parto y 60 después/);
  const menos = sugerir('maternidad', { fpp: '2026-12-20', diasPre: 20 }, feriados);
  assert.equal(menos.desde, '2026-11-20'); // nunca menos de 30
  assert.ok(menos.avisos.some((a) => /menos de 30/.test(a)));
  assert.equal(sugerir('maternidad', { desde: '2026-11-01' }).hasta, '2027-01-29'); // sin fecha de parto: 90 desde el inicio
});

test('Licencias: especiales en días corridos y aviso si caen enteras en domingo o feriado', () => {
  const m = sugerir('matrimonio', { desde: '2026-12-07' }, feriados);
  assert.equal(m.hasta, '2026-12-16');
  assert.equal(m.dias, 10);
  const her = sugerir('fallecimiento_hermano', { desde: '2026-12-13' }, feriados); // domingo
  assert.equal(her.dias, 1);
  assert.ok(her.avisos.some((a) => /LCT art\. 160/.test(a)));
  const nav = sugerir('fallecimiento_hermano', { desde: '2026-12-25' }, feriados); // Navidad
  assert.ok(nav.avisos.some((a) => /hábil/.test(a)));
  assert.ok(!sugerir('fallecimiento', { desde: '2026-12-14' }, feriados).avisos.some((a) => /LCT art\. 160/.test(a)));
});

test('Licencias: enfermedad inculpable 3/6/12 meses según antigüedad y cargas (LCT 208)', () => {
  assert.equal(aniosAl('2021-12-04', '2026-12-03'), 4);
  assert.equal(aniosAl('2021-12-03', '2026-12-03'), 5);
  assert.equal(mesesEnfermedad(4, false), 3);
  assert.equal(mesesEnfermedad(4, true), 6);
  assert.equal(mesesEnfermedad(5, false), 6);
  assert.equal(mesesEnfermedad(5, true), 12);
  const s = sugerir('enfermedad', { desde: '2026-12-03', ingreso: '2015-03-01', cargas: true });
  assert.equal(s.hasta, '2027-12-02');
  assert.match(s.regla, /12 meses/);
  assert.equal(sugerir('enfermedad', { desde: '2026-12-03', ingreso: '2024-03-01' }).hasta, '2027-03-02');
  assert.equal(sugerir('excedencia', { desde: '2027-02-03', meses: 6 }).hasta, '2027-08-02');
  assert.equal(sugerir('excedencia', { desde: '2027-02-03', meses: 9 }).hasta, '2027-08-02'); // tope 6
  assert.equal(sugerir('sin_goce', { desde: '2026-12-03' }).hasta, ''); // sin días fijos
});

test('Licencias: superposición con vacaciones (avisa, maternidad corre las vacaciones)', () => {
  const lic = { id: 'l1', legajo_id: 'ana', tipo: 'maternidad', desde: '2026-11-05', hasta: '2027-02-02', estado: 'aprobada' };
  const vacaciones = [
    { id: 'v1', legajo_id: 'ana', desde: '2027-01-04', hasta: '2027-01-17', estado: 'aprobada' },
    { id: 'v2', legajo_id: 'ana', desde: '2027-03-01', hasta: '2027-03-14', estado: 'aprobada' }, // después: no choca
    { id: 'v3', legajo_id: 'otro', desde: '2027-01-04', hasta: '2027-01-17', estado: 'aprobada' }, // otra persona
    { id: 'v4', legajo_id: 'ana', desde: '2026-12-01', hasta: '2026-12-10', estado: 'rechazada' }, // rechazada no cuenta
  ];
  const choques = choquesConVacaciones(lic, vacaciones);
  assert.equal(choques.length, 1);
  assert.equal(choques[0].vacacion.id, 'v1');
  assert.equal(choques[0].dias, 14);
  assert.match(choques[0].texto, /se corren/);
  // Sin fecha de fin (enfermedad abierta) choca con todo lo que viene.
  const abierta = { legajo_id: 'ana', tipo: 'enfermedad', desde: '2027-02-20', hasta: null };
  assert.equal(choquesConVacaciones(abierta, vacaciones).length, 1);
  assert.equal(diasEnComun({ desde: '2026-01-01', hasta: '2026-01-05' }, { desde: '2026-01-06', hasta: '2026-01-07' }), 0);
});

test('Licencias: exámenes hasta 10 días por año y licencias que se pisan', () => {
  const previas = [1, 2, 3, 4].map((n) => ({ id: `e${n}`, legajo_id: 'ana', tipo: 'examen', desde: `2026-0${n}-10`, hasta: `2026-0${n}-11`, dias: 2, estado: 'aprobada' }));
  const quinto = { id: 'e5', legajo_id: 'ana', tipo: 'examen', desde: '2026-07-10', hasta: '2026-07-11', dias: 2 };
  assert.deepEqual(revisarLicencia(quinto, { licencias: previas }), []);
  const sexto = { id: 'e6', legajo_id: 'ana', tipo: 'examen', desde: '2026-08-10', hasta: '2026-08-11', dias: 2 };
  assert.ok(revisarLicencia(sexto, { licencias: [...previas, { ...quinto, estado: 'aprobada' }] }).some((a) => /tope es 10/.test(a)));
  const pisa = { id: 'x', legajo_id: 'ana', tipo: 'matrimonio', desde: '2026-02-09', hasta: '2026-02-18' };
  assert.ok(revisarLicencia(pisa, { licencias: previas }).some((a) => /otra licencia/.test(a)));
});

test('Licencias: «De licencia hasta dd/mm» en Personas', () => {
  const licencias = [
    { legajo_id: 'ana', tipo: 'maternidad', desde: '2026-11-05', hasta: '2027-02-02', estado: 'aprobada' },
    { legajo_id: 'ana', tipo: 'examen', desde: '2026-12-01', hasta: '2026-12-02', estado: 'pedida' },
    { legajo_id: 'beto', tipo: 'enfermedad', desde: '2026-12-01', hasta: null, estado: 'aprobada' },
    { legajo_id: 'caro', tipo: 'matrimonio', desde: '2026-11-01', hasta: '2026-11-10', estado: 'aprobada' },
  ];
  const ana = licenciaActual('ana', licencias, '2026-12-03');
  assert.equal(ana.tipo, 'maternidad');
  assert.equal(textoEstadoLicencia(ana), 'De licencia hasta 02/02');
  assert.equal(textoEstadoLicencia(licenciaActual('beto', licencias, '2026-12-03')), 'De licencia (sin fecha de fin)');
  assert.equal(licenciaActual('caro', licencias, '2026-12-03'), null);
  assert.equal(licenciaActual('ana', licencias, '2026-11-04'), null);
});
