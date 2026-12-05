import test from 'node:test';
import assert from 'node:assert/strict';
import { afueraPorDia, colorDe, diasDelMes, filasAusencias, moverMes } from '../src/rrhh-calendario.mjs';
import { empleadorDe } from '../src/rrhh-ropa.mjs';

test('días del mes con domingos, feriados y hoy', () => {
  const d = diasDelMes('2026-12', { feriadosLista: [{ fecha: '2026-12-08', nombre: 'Inmaculada Concepción', tipo: 'inamovible' }, { fecha: '2026-12-24', nombre: 'Cierre', tipo: 'empresa' }], hoy: '2026-12-05' });
  assert.equal(d.length, 31);
  assert.equal(d[5].domingo, true); // 6/12/2026 es domingo
  assert.equal(d[7].feriado, 'Inmaculada Concepción');
  assert.equal(d[23].feriado, ''); // día de la empresa no se pinta como feriado
  assert.equal(d[4].hoy, true);
});

test('moverMes cruza el año', () => {
  assert.equal(moverMes('2026-12', 1), '2027-01');
  assert.equal(moverMes('2026-01', -1), '2025-12');
});

test('filas de ausencias: pinta vacaciones y licencias, la licencia manda y lo aprobado sobre lo pedido', () => {
  const legajos = [{ id: 'a', nombre: 'Ana', sector: 'Ventas', estado: 'activo' }, { id: 'b', nombre: 'Beto', sector: 'Ventas', estado: 'activo' }, { id: 'c', nombre: 'Caro', estado: 'baja' }];
  const vacaciones = [{ id: 'v1', legajo_id: 'a', desde: '2026-11-28', hasta: '2026-12-03', estado: 'aprobada' }, { id: 'v2', legajo_id: 'b', desde: '2026-12-10', hasta: '2026-12-11', estado: 'rechazada' }];
  const licencias = [{ id: 'l1', legajo_id: 'a', desde: '2026-12-02', hasta: null, estado: 'aprobada', tipo: 'enfermedad' }];
  const filas = filasAusencias({ mes: '2026-12', legajos, vacaciones, licencias, soloConAusencias: true });
  assert.equal(filas.length, 1);
  assert.equal(filas[0].celdas[0].tipo, 'vac');
  assert.equal(filas[0].celdas[1].tipo, 'lic');
  assert.equal(filas[0].celdas[30].tipo, 'lic'); // sin fecha de fin: hasta fin de mes
  assert.equal(filasAusencias({ mes: '2026-12', legajos, vacaciones, licencias }).length, 2); // la baja no aparece
  assert.equal(afueraPorDia(filasAusencias({ mes: '2026-12', legajos, vacaciones, licencias }))[0], 1);
});

test('color: el de la persona, si no el del sector, si no el de fábrica', () => {
  const p = { id: 'a', sector: 'Ventas' };
  assert.equal(colorDe(p, [], 'sector'), '#c81e25');
  assert.equal(colorDe(p, [{ clave: 'sector:Ventas', color: '#123456' }], 'sector'), '#123456');
  assert.equal(colorDe(p, [{ clave: 'sector:Ventas', color: '#123456' }, { clave: 'persona:a', color: '#abcdef' }], 'persona'), '#abcdef');
  assert.equal(colorDe(p, [{ clave: 'persona:a', color: 'rojo' }], 'persona'), '#c81e25');
});

test('empleador con razón social legal y CUIT (también con los nombres viejos)', () => {
  assert.deepEqual(empleadorDe('Foam Factory Latam (COMARG)'), { nombre: 'Foam Factory Latam', cuit: '30-71907863-6' });
  assert.equal(empleadorDe('Poliuretano y Plástico Proyectado SRL').cuit, '30-71576484-5');
  assert.equal(empleadorDe(''), null);
});

test('aviso de deudas: los «sin comercial» traen las claves para asignar desde la lista', async () => {
  const { previewSummary } = await import('../src/aviso-deudas.mjs');
  const out = previewSummary({ sellers: [], unassigned: { usd: 10, clients: [{ key: 'k1', company: 'POLIOCHO', clienteId: '123', cuit: '30715764845', cliente: 'X', companyLabel: 'Poliocho', usd: 10, partial: false, days: 3 }] } });
  assert.deepEqual(out.unassigned.list[0].keys, ['cuit:30715764845', 'ficha:POLIOCHO:123']);
});
