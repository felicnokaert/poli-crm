// 11/12 (Felipe): Facturas 0003 con resumen y filtros, numeración editable y correlativa, y VPS del remito 1472.
import test from 'node:test';
import assert from 'node:assert/strict';
import { avisoNumero, numerosUsados, proximoNumero, remitoDesdeFacturas, talonarioDe } from '../src/mastin-docs.mjs';
import { enPeriodo, filasFacturas, filtrarFacturas, mesesDisponibles, porMes, remitosPorFactura, resumenFacturas } from '../src/mastin-facturas-view.mjs';
import { mezclarDocs } from '../lib/mastin-remitos.mjs';

// Factura real FCA 0003-00001880 de BRUNO GENTILI S. R. L. (10/12): neto USD 2.319 (220 SP-618 + 250 ISO PM), dólar
// de la factura en Contabilium 1.655.
const gentili = { id: '190340754', numero: '0003-00001880', fecha: '2026-12-10', cliente: 'BRUNO GENTILI S. R. L.', neto: 2319, tc: 1655, items: [{ codigo: 'SP-618', cantidad: 220, neto: 1144 }, { codigo: 'ISOPM', cantidad: 250, neto: 1175 }] };

test('remito 1472 (Bruno Gentili): VPS = neto × dólar de la factura en Contabilium = $3.837.945', () => {
  const { doc } = remitoDesdeFacturas([gentili], {}, { numero: '0002-00001472', transporte: 'ALFA' });
  assert.equal(doc.vps, 3837945);
  assert.deepEqual(doc.vpsDetalle, [{ factura: '0003-00001880', neto: 2319, tc: 1655, tcFactura: 1655, manual: false, vps: 3837945 }]);
});

test('remito 1472: con el T.C. 1.645 que tiene la planilla de Juan Manuel da $3.814.755 (escrito a mano y avisado)', () => {
  const { doc, avisos } = remitoDesdeFacturas([gentili], {}, { numero: '0002-00001472', transporte: 'ALFA', tcs: { '0003-00001880': 1645 } });
  assert.equal(doc.vps, 3814755);
  assert.equal(doc.vpsDetalle[0].manual, true);
  assert.match(avisos.join(' '), /T\.C\. 1645 escrito a mano \(la factura en Contabilium dice 1655\)/);
});

test('numeración: sigue del MAYOR usado (también uno hecho a mano), avisa repetidos y saltos', () => {
  const docs = { remito: { ultimo: '0002-00001463' } };
  const remitos = [{ numero: '0002-00001460' }, { numero: '0002-00001472' }];
  const usados = numerosUsados('remito', { docs, remitos });
  const talonario = talonarioDe(docs, 'remito');
  assert.equal(proximoNumero(talonario, usados), '0002-00001473');
  assert.equal(proximoNumero(talonarioDe({}, 'remito'), []), '0002-00001101');
  assert.match(avisoNumero('0002-00001472', { usados, talonario }), /ya se usó/);
  assert.match(avisoNumero('0002-00001470', { usados, talonario }), /anterior al último usado/);
  assert.match(avisoNumero('0002-00001480', { usados, talonario }), /Saltea números/);
  assert.match(avisoNumero('0002-00001700', { usados, talonario }), /no está en el talonario/);
  assert.equal(avisoNumero('0002-00001473', { usados, talonario }), '');
  const lp = numerosUsados('lp', { docs: { lp: { ultimo: '0002-00001210' }, lps: [{ numero: '0002-00001215', facturas: [] }] } });
  assert.equal(proximoNumero(talonarioDe({ lp: { ultimo: '0002-00001210' } }, 'lp'), lp), '0002-00001216');
});

test('mezclarDocs: guardar un número menor no vuelve atrás; «hicimos uno a mano» lo puede poner cualquiera del módulo', () => {
  let { detail } = mezclarDocs({ remito: { ultimo: '0002-00001472' } }, { tipo: 'remito', numero: '0002-00001465' }, 'nahuel@');
  assert.equal(detail.remito.ultimo, '0002-00001472');
  ({ detail } = mezclarDocs(detail, { tipo: 'remito', numero: '0002-00001473' }, 'nahuel@'));
  assert.equal(detail.remito.ultimo, '0002-00001473');
  ({ detail } = mezclarDocs(detail, { tipo: 'remito', ultimoManual: '0002-00001475' }, 'juanmanuel@'));
  assert.equal(detail.remito.ultimo, '0002-00001475');
  assert.equal(detail.remito.ultimo_por, 'juanmanuel@');
  assert.match(mezclarDocs({}, { tipo: 'remito', ultimoManual: '1475' }, 'x@').error, /0002-00001472/);
  assert.match(mezclarDocs({}, { tipo: 'remito', ultimoManual: '0002-00001900' }, 'x@').error, /no está en el talonario/);
});

test('Facturas 0003: qué le falta a cada una, resumen, filtros y por mes', () => {
  const facturas = [
    { id: '1', numero: '0003-00001870', fecha: '2026-11-28', cliente: 'CORIA', vendedor: '20594', items: [{ codigo: 'SP-618', cantidad: 220, neto: 1 }] },
    { id: '2', numero: '0003-00001879', fecha: '2026-12-10', cliente: 'CORIA POWER', vendedor: '18003', items: [] },
    { id: '3', numero: '0003-00001880', fecha: '2026-12-10', cliente: 'BRUNO GENTILI', vendedor: '20594', items: [] },
    { id: '4', numero: '0003-00001858', fecha: '2026-12-02', cliente: 'FRAMANDARIC', vendedor: '20594', items: [] },
    { id: '5', numero: '0003-00001864', fecha: '2026-12-03', cliente: 'INGER', vendedor: '18003', items: [] },
  ];
  const remitos = [
    { numero: '0002-00001456', sistemas: '220 SP-618\nFactura 0003-00001870' },
    { numero: '0002-00001446', sistemas: '1100 SP-618\nEntrega parcial\nFactura 0003-00001858' },
    { numero: '0002-00001472', sistemas: '220 SP-618\nPedido #9', pedido_id: 'p9' },
  ];
  const pedidos = [{ id: 'p9', numero: 9, factura_id: '3' }];
  const docs = { lps: [{ numero: '0002-00001211', facturas: [{ id: '1', numero: '0003-00001870' }] }] };
  const porRemito = remitosPorFactura(remitos, pedidos, facturas);
  assert.deepEqual(porRemito.get('0003-00001880').numeros, ['0002-00001472']);
  const filas = filasFacturas({ facturas, remitos, pedidos, docs, anuladas: new Set(['5']) });
  const por = Object.fromEntries(filas.map((f) => [f.numero, f]));
  assert.equal(por['0003-00001870'].kg, 220);
  assert.equal(por['0003-00001870'].completa, true); // vendedor Juan, remito 1456 y LP 1211
  assert.equal(por['0003-00001858'].remito, 'parcial');
  assert.equal(por['0003-00001880'].remito, 'hecho'); // por el pedido #9
  assert.deepEqual(por['0003-00001879'].falta, ['vendedor', 'remito', 'lp']);
  assert.equal(por['0003-00001864'].anulada, true);
  assert.deepEqual(resumenFacturas(filas), { total: 4, pendientes: 3, vendedor: 1, remito: 2, lp: 3, completas: 1, anuladas: 1 });
  // 11/12: siempre de la más reciente a la más vieja (también lo pendiente), sin las anuladas.
  assert.deepEqual(filtrarFacturas(filas, { filtro: 'pendientes' }).map((f) => f.numero), ['0003-00001880', '0003-00001879', '0003-00001858']);
  assert.deepEqual(filtrarFacturas(filas, { filtro: 'vendedor' }).map((f) => f.numero), ['0003-00001879']);
  assert.deepEqual(filtrarFacturas(filas, { filtro: 'completas' }).map((f) => f.numero), ['0003-00001870']);
  assert.deepEqual(filtrarFacturas(filas, { filtro: 'todas', texto: 'gentili' }).map((f) => f.numero), ['0003-00001880']);
  assert.deepEqual(porMes(filtrarFacturas(filas, { filtro: 'todas' })).map((g) => [g.titulo, g.filas.length]), [['Diciembre 2026', 4], ['Noviembre 2026', 1]]);
});

test('Facturas 0003: filtros de mes y desde/hasta que se combinan, de la más nueva a la más vieja', () => {
  const f = (numero, fecha, completa = false) => ({ id: numero, numero, fecha, cliente: `Cliente ${numero}`, anulada: false, completa, falta: completa ? [] : ['remito'] });
  const filas = [f('A', '2026-10-20'), f('B', '2026-12-02', true), f('C', '2026-11-15'), f('D', '2026-12-09'), f('E', '2026-11-30'), f('F', '2026-12-09')];
  assert.deepEqual(mesesDisponibles(filas), [
    { clave: '2026-12', titulo: 'Diciembre 2026', cantidad: 3 },
    { clave: '2026-11', titulo: 'Noviembre 2026', cantidad: 2 },
    { clave: '2026-10', titulo: 'Octubre 2026', cantidad: 1 },
  ]);
  const nums = (o) => filtrarFacturas(filas, o).map((x) => x.numero);
  assert.deepEqual(nums({ filtro: 'todas' }), ['F', 'D', 'B', 'E', 'C', 'A']); // mismo día: el número más alto arriba
  assert.deepEqual(nums({ filtro: 'pendientes', mes: '2026-12' }), ['F', 'D']);
  assert.deepEqual(nums({ filtro: 'todas', desde: '2026-11-15', hasta: '2026-12-02' }), ['B', 'E', 'C']);
  assert.deepEqual(nums({ filtro: 'todas', desde: '2026-12-02', hasta: '2026-11-15' }), ['B', 'E', 'C']); // al revés también
  assert.deepEqual(nums({ filtro: 'pendientes', mes: '2026-11', desde: '2026-11-20' }), ['E']); // mes + desde
  assert.deepEqual(nums({ filtro: 'pendientes', mes: '2026-12', texto: 'cliente d' }), ['D']);
  assert.deepEqual(nums({ filtro: 'completas', mes: '2026-11' }), []);
  // El resumen se arma con el período.
  assert.deepEqual(resumenFacturas(enPeriodo(filas, { mes: '2026-12' })).pendientes, 2);
  assert.equal(enPeriodo(filas, {}).length, 6);
  assert.deepEqual(porMes(filtrarFacturas(filas, { filtro: 'todas' })).map((g) => g.titulo), ['Diciembre 2026', 'Noviembre 2026', 'Octubre 2026']);
  assert.deepEqual(porMes([{ numero: 'X', fecha: '' }]).map((g) => g.titulo), ['Sin fecha']);
});
