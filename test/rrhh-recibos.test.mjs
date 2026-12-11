import test from 'node:test';
import assert from 'node:assert/strict';
import { cuilValido, cuilsEnTexto, periodoDeTexto, tipoDeTexto, planRecibos, rutaRecibo, rutaFirmado, nombreDrive } from '../src/rrhh-recibos.mjs';

const conDv = (base) => { for (let d = 0; d <= 9; d++) if (cuilValido(base + d)) return base + d; return ''; };
const A = conDv('2012345678');
const B = conDv('2733445566');

test('CUIL: valida el dígito y descarta empresas', () => {
  assert.ok(A && B);
  assert.equal(cuilValido('30715764845'), false);
  assert.equal(cuilValido(A.slice(0, 10) + ((Number(A[10]) + 1) % 10)), false);
  const texto = `Empleador CUIT 30-71576484-5 Empleado ${A.slice(0, 2)}-${A.slice(2, 10)}-${A[10]} otra ${B}`;
  assert.deepEqual(cuilsEnTexto(texto), [A, B]);
});

test('período y tipo', () => {
  assert.equal(periodoDeTexto('Período: 11/2026'), '2026-11');
  assert.equal(periodoDeTexto('LIQUIDACION NOVIEMBRE 2026'), '2026-11');
  assert.equal(periodoDeTexto('Mes: Dic-2026'), '2026-12');
  assert.equal(periodoDeTexto('sin nada'), '');
  assert.equal(tipoDeTexto('S.A.C. 1er semestre'), 'sac');
  assert.equal(tipoDeTexto('Liquidación final por renuncia'), 'final');
  assert.equal(tipoDeTexto('Haberes del mes'), 'mensual');
});

test('arma un recibo por persona: original y duplicado juntos; sin legajo aparte', () => {
  const legajos = [{ id: 'L1', cuil: `${A.slice(0, 2)}-${A.slice(2, 10)}-${A[10]}` }];
  const pags = [`Período 11/2026 CUIL ${A}`, `DUPLICADO Período 11/2026 CUIL ${A}`, 'hoja de notas', `Período 11/2026 ${B}`];
  const plan = planRecibos(pags, legajos);
  assert.deepEqual(plan.recibos, [{ legajoId: 'L1', periodo: '2026-11', tipo: 'mensual', paginas: [0, 1, 2] }]);
  assert.deepEqual(plan.sinLegajo, [{ cuilFinal: B.slice(-3), paginas: [3] }]);
  assert.equal(rutaRecibo({ periodo: '2026-11', legajoId: 'L1', tipo: 'mensual' }), '2026-11/L1-mensual.pdf');
  assert.equal(rutaFirmado('2026-11/L1-mensual.pdf'), '2026-11/L1-mensual-firmado.pdf');
  assert.equal(nombreDrive({ periodo: '2026-11', nombre: 'Pérez / Juan', firmado: true }), '2026-11 · Pérez Juan · Sueldo (firmado).pdf');
});
