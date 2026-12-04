import test from 'node:test';
import assert from 'node:assert/strict';
import { conciliar, skuDeRenglon, vinculosSugeridos } from '../src/entregas-parciales.mjs';

test('Entregas parciales: el SKU del remito sale del texto aunque el código traiga la cantidad', () => {
  assert.equal(skuDeRenglon({ codigo: '8', cantidad: 8, descripcion: 'BLRO-10-1 BLRO-10-1 Balde Plástico 10 L' }, ['BLRO-10-1', 'BLRO-10-10']), 'BLRO-10-1');
  assert.equal(skuDeRenglon({ codigo: 'ISO', descripcion: 'PM TAM ISO PM' }, ['ISOPMTAM']), 'ISOPMTAM'); // pedido real de Lacus
  assert.equal(skuDeRenglon({ codigo: '5', descripcion: 'Producto sin código' }, ['ISOPMTAM']), null);
});

const facturas = [
  { id: 'f1', numero: '0006-1', fecha: '2026-11-20', cuit: '30-70724270-8', cliente: 'ACME', tipo: 'FCA', lineas: [{ sku: 'RE-608-1.6', cantidad: 4 }, { sku: 'KT-710-10', cantidad: 1 }] },
  { id: 'f2', numero: '0006-2', fecha: '2026-11-26', cuit: '30707242708', cliente: 'ACME', tipo: 'FCA', lineas: [{ sku: 'RE-608-1.6', cantidad: 2 }] },
  { id: 'f3', numero: '0006-3', fecha: '2026-11-29', cuit: '20111', cliente: 'OTRO', tipo: 'FCB', lineas: [{ sku: 'RE-608-1', cantidad: 2 }] },
];
const remitos = [
  { id: 'r1', numero: 'R-1', fecha: '2026-11-25', cuit: '30707242708', items: [{ codigo: '5', cantidad: 5, descripcion: 'RE-608-1.6 Kit resina epoxi 1,6' }, { codigo: 'Descuento:', cantidad: 1, descripcion: 'x' }] },
  { id: 'r2', numero: 'R-2', fecha: '2026-11-29', cuit: '99', cliente: 'SIN FACTURA', items: [{ codigo: 'XX-1', cantidad: 3 }] },
];

test('Entregas parciales: sugiere la compensación por cliente y producto, sin importar la fecha', () => {
  const r = conciliar({ facturas, remitos });
  const acme = r.clientes.find((c) => c.cuit === '30707242708');
  const [f1, f2] = acme.facturas;
  assert.deepEqual([f1.sugerido, f1.pendiente, f1.estado], [4, 1, 'parcial']); // 4 kits sugeridos, falta el kit 710
  assert.deepEqual([f2.sugerido, f2.pendiente, f2.estado], [1, 1, 'parcial']);
  assert.equal(acme.remitos[0].estado, 'por-confirmar');
  assert.equal(r.clientes.find((c) => c.cuit === '20111').facturas[0].estado, 'pendiente'); // pagó y todavía no retiró
  assert.equal(r.clientes.find((c) => c.cuit === '99').remitos[0].estado, 'sin-factura'); // alerta
  assert.deepEqual(r.alertas, { facturasPendientes: 3, remitosSinFactura: 1, porConfirmar: 1 });
  assert.deepEqual(vinculosSugeridos(f1), [{ factura_id: 'f1', remito_id: 'r1', sku: 'RE-608-1.6', cantidad: 4 }]);
});

test('Entregas parciales: lo confirmado a mano manda y deja de sugerirse', () => {
  const r = conciliar({ facturas, remitos, vinculos: [{ factura_id: 'f2', remito_id: 'r1', sku: 'RE-608-1.6', cantidad: 2 }] });
  const acme = r.clientes.find((c) => c.cuit === '30707242708');
  const [f1, f2] = acme.facturas;
  assert.deepEqual([f2.confirmado, f2.estado], [2, 'compensada']);
  assert.deepEqual([f1.sugerido, f1.pendiente], [3, 2]); // los 3 restantes del remito van a la factura vieja (falta 1 kit 608 y el 710)
});

test('Entregas parciales: la nota de crédito descuenta lo que no hay que entregar', () => {
  const r = conciliar({ facturas: [
    { id: 'a', fecha: '2026-11-20', cuit: '1', tipo: 'FCA', lineas: [{ sku: 'X', cantidad: 10 }] },
    { id: 'nc', fecha: '2026-11-21', cuit: '1', tipo: 'NCA', lineas: [{ sku: 'X', cantidad: -4 }] },
  ], remitos: [{ id: 'r', fecha: '2026-11-22', cuit: '1', items: [{ codigo: 'X', cantidad: 6 }] }] });
  assert.equal(r.clientes[0].facturas[0].estado, 'por-confirmar');
  assert.equal(r.clientes[0].facturas[0].pendiente, 0);
});

test('Entregas parciales: 1.6 no es 16', () => {
  const r = conciliar({ facturas: [{ id: 'a', fecha: '2026-11-20', cuit: '1', tipo: 'FCA', lineas: [{ sku: 'RE-608-16', cantidad: 1 }] }], remitos: [{ id: 'r', cuit: '1', items: [{ codigo: 'RE-608-1.6', cantidad: 1 }] }] });
  assert.equal(r.clientes[0].remitos[0].estado, 'sin-factura');
});

test('Entregas parciales: remito sin CUIT se cruza por razón social y prefiere el mismo punto de venta', async () => {
  const { conciliar, puntoDeVenta, esFacturaDeStock } = await import('../src/entregas-parciales.mjs');
  assert.equal(puntoDeVenta('FCA 0003-00000923'), '0003');
  assert.equal(esFacturaDeStock('COT'), true);
  assert.equal(esFacturaDeStock('NDA'), false);
  const facturas = [
    { id: 'a', numero: 'FCA 0002-00000001', fecha: '2026-11-10', cuit: '30-11111111-1', cliente: 'Pinturas Sur S.R.L.', tipo: 'FCA', lineas: [{ sku: 'PU-46', cantidad: 5 }] },
    { id: 'b', numero: 'FCA 0003-00000002', fecha: '2026-11-12', cuit: '30-11111111-1', cliente: 'Pinturas Sur S.R.L.', tipo: 'FCA', lineas: [{ sku: 'PU-46', cantidad: 5 }] },
  ];
  const remitos = [{ id: 'r1', numero: '0003-00000777', fecha: '2026-11-20', cuit: '', cliente: 'PINTURAS SUR SRL', items: [{ codigo: 'PU-46', cantidad: 3 }] }];
  const { clientes } = conciliar({ facturas, remitos });
  assert.equal(clientes.length, 1);
  const [fa, fb] = clientes[0].facturas;
  assert.equal(fa.sugerido, 0);
  assert.equal(fb.sugerido, 3); // mismo punto de venta (0003) aunque sea la más nueva
});

test('Entregas parciales: el impuesto interno de las COT no es mercadería', async () => {
  const { conciliar } = await import('../src/entregas-parciales.mjs');
  const facturas = [{ id: 'c', numero: 'COT 0003-00000923', fecha: '2026-11-10', cuit: '20-1', cliente: 'X', tipo: 'COT', lineas: [{ sku: 'PU-46', cantidad: 2 }, { sku: 'IMPINTERNO', nombre: 'IMPUESTO INTERNO', cantidad: 1 }, { sku: 'IMP.INT', nombre: 'IMPUESTO INTERNO', cantidad: 1 }] }];
  const { clientes } = conciliar({ facturas, remitos: [] });
  assert.deepEqual(clientes[0].facturas[0].lineas.map((l) => l.sku), ['PU-46']);
  assert.equal(clientes[0].facturas[0].estado, 'pendiente');
});

test('Entregas parciales v2: POLIOCHO 0003 queda afuera, NC igual avisa y la vista arranca por remito', async () => {
  const { conciliar, porRemito, vinculosDelRemito } = await import('../src/entregas-parciales.mjs');
  const facturas = [
    { id: 'p', company: 'POLIOCHO', numero: 'FCA 0003-00000010', fecha: '2026-11-05', cuit: '20-9', cliente: 'Z', tipo: 'FCA', lineas: [{ sku: 'X', cantidad: 3 }] },
    { id: 'a', company: 'POLIPLAST', numero: 'FCA 0002-00000001', fecha: '2026-11-05', cuit: '20-1', cliente: 'Marcelo', tipo: 'FCA', lineas: [{ sku: 'PU-46', cantidad: 10 }] },
    { id: 'n', company: 'POLIPLAST', numero: 'NCA 0002-00000002', fecha: '2026-11-06', cuit: '20-1', cliente: 'Marcelo', tipo: 'NCA', lineas: [{ sku: 'PU-46', cantidad: -10 }] },
  ];
  const remitos = [{ id: 'r1', numero: '0002-00000500', fecha: '2026-11-20', cuit: '20-1', cliente: 'Marcelo', items: [{ codigo: 'PU-46', cantidad: 4 }] }];
  const res = conciliar({ facturas, remitos });
  assert.equal(res.clientes.length, 1); // la de POLIOCHO 0003 no entra
  const [fa] = res.clientes[0].facturas;
  assert.deepEqual(fa.ncIgual, ['NCA 0002-00000002']);
  const pr = porRemito(res);
  assert.equal(pr.length, 1); assert.equal(pr[0].remito.id, 'r1');
  assert.ok(Array.isArray(vinculosDelRemito(fa, 'r1')));
});

test('Stock: lo que sale por remito después del conteo se descuenta del depósito', async () => {
  const { salidasPorRemito, salidoDesde } = await import('../src/stock-sheet.mjs');
  const sal = salidasPorRemito([
    { fecha: '2026-11-20', deposito: 'Villa Domínico', items: [{ codigo: 'BLNE-10-1', cantidad: 5 }, { codigo: '', descripcion: 'Kit KT-710-1 boyas', cantidad: 2 }] },
    { fecha: '2026-11-10', deposito: 'Villa Domínico', items: [{ codigo: 'BLNE-10-1', cantidad: 9 }] },
    { fecha: '2026-11-21', deposito: 'Mar del Plata', items: [{ codigo: 'BLNE-10-1', cantidad: 1 }] },
  ], ['BLNE-10-1', 'KT-710-1']);
  assert.equal(salidoDesde(sal, 'BLNE-10-1', 'vd', '2026-11-15T10:00:00Z'), 5);
  assert.equal(salidoDesde(sal, 'KT-710-1', 'vd', '2026-11-15T10:00:00Z'), 2);
  assert.equal(salidoDesde(sal, 'BLNE-10-1', 'mdq', '2026-11-15T10:00:00Z'), 1);
});

test('Entregas parciales: lo que sale de PANAMERICANA (terceros) se ve y compensa, marcado como de terceros', async () => {
  const { conciliar, porRemito } = await import('../src/entregas-parciales.mjs');
  const facturas = [{ id: 'h', company: 'FOAMFACTORY', numero: 'COT 0009-00000077', fecha: '2026-11-30', cuit: '30715305328', cliente: 'HEADWAY', tipo: 'COT', lineas: [{ sku: 'BLNE-10-1', cantidad: 500 }, { sku: '1001-ENVIO', nombre: 'ENVIOS', cantidad: 1 }] }];
  const remitos = [{ id: 'r', numero: '0009-00000035', fecha: '2026-11-30', cuit: '30715305328', cliente: 'HEADWAY', deposito: 'PANAMERICANA', items: [{ codigo: 'BLNE-10-1', cantidad: 500 }] }];
  const res = conciliar({ facturas, remitos });
  const [x] = porRemito(res);
  assert.equal(x.remito.tercero, true);
  assert.equal(x.facturas[0].estado, 'por-confirmar');
  assert.equal(x.facturas[0].pendiente, 0);
});

test('Entregas parciales: asociar a mano una factura vieja (caso Lacus Latina, FCA del 03/09)', async () => {
  const { vinculosAsociados } = await import('../src/entregas-parciales.mjs');
  const remito = { id: 'r', items: [{ codigo: '25', cantidad: 25, descripcion: '740T 740T POLI-PLUS 740 IR POLI-PLUS 740 IR' }, { codigo: 'ISO', cantidad: 25, descripcion: 'PM TAM ISO PM' }] };
  const factura = { id: 'POLIPLAST|180117560', numero: 'FCA 0006-00011202', lineas: [{ sku: 'ISOPMTAM', cantidad: 25 }, { sku: '740T', cantidad: 25 }] };
  const v = vinculosAsociados(remito, factura);
  assert.deepEqual(v.map((x) => [x.sku, x.cantidad]).sort(), [['740T', 25], ['ISOPMTAM', 25]]);
});

test('Entregas parciales: el plan de asociación explica por qué no se puede y descuenta lo ya asociado', async () => {
  const { planAsociacion } = await import('../src/entregas-parciales.mjs');
  const remito = { id: 'r', items: [{ codigo: '22', cantidad: 22, descripcion: 'PRFV-2X2MM-1 PRFV DE 2 X 2 MM X M2' }] };
  const factura = { id: 'POLIPLAST|1', numero: 'FCB 0008-00016290', lineas: [{ sku: 'PRFV-2X2MM-1', cantidad: 22 }] };
  const p = planAsociacion(remito, factura, []);
  assert.equal(p.motivo, ''); assert.deepEqual(p.resumen, [{ sku: 'PRFV-2X2MM-1', cantidad: 22, quedaPendiente: 0 }]);
  assert.match(planAsociacion(remito, factura, [{ factura_id: 'POLIPLAST|1', remito_id: 'otro', sku: 'PRFV-2X2MM-1', cantidad: 22 }]).motivo, /ya está compensada/);
  assert.match(planAsociacion(remito, { id: 'x', lineas: [{ sku: 'PU-46', cantidad: 3 }] }).motivo, /Ningún producto/);
  assert.match(planAsociacion(remito, { id: 'y', lineas: [] }).motivo, /todavía no tiene productos/);
});

test('Entregas parciales: POLIOCHO 0003 con remito en Entregas SÍ se asocia; sin remito no aparece', async () => {
  const { conciliar } = await import('../src/entregas-parciales.mjs');
  const f = { id: 'p', company: 'POLIOCHO', numero: 'FCA 0003-00000010', fecha: '2026-11-05', cuit: '20-9', cliente: 'Z', tipo: 'FCA', lineas: [{ sku: 'X1', cantidad: 3 }] };
  assert.equal(conciliar({ facturas: [f], remitos: [] }).clientes.length, 0);
  const res = conciliar({ facturas: [f], remitos: [{ id: 'r', numero: '0003-1', fecha: '2026-11-06', cuit: '20-9', cliente: 'Z', items: [{ codigo: 'X1', cantidad: 3 }] }] });
  assert.equal(res.clientes[0].facturas.length, 1);
  assert.equal(res.clientes[0].facturas[0].estado, 'por-confirmar');
});

test('Entregas parciales (caso DIEGO JOSE DOBAL): factura sin CUIT en la ficha y remito con CUIT se cruzan; un doble guardado no infla', async () => {
  const { conciliar } = await import('../src/entregas-parciales.mjs');
  const facturas = [{ id: 'FOAMFACTORY|189088826', company: 'FOAMFACTORY', numero: 'FCB 0008-00016290', fecha: '2026-11-30', cuit: '', cliente: 'DIEGO JOSE DOBAL', tipo: 'FCB', lineas: [{ sku: 'PRFV-2X2MM-1', cantidad: 22 }] }];
  const remitos = [{ id: 'r', numero: '0008-00001260', fecha: '2026-11-30', cuit: '20255979656', cliente: 'DIEGO JOSE DOBAL', items: [{ codigo: 'PRFV-2X2MM-1', cantidad: 22 }] }];
  const sinVinc = conciliar({ facturas, remitos });
  assert.equal(sinVinc.clientes.length, 1);
  assert.equal(sinVinc.clientes[0].facturas[0].estado, 'por-confirmar');
  const v = { factura_id: 'FOAMFACTORY|189088826', remito_id: 'r', sku: 'PRFV-2X2MM-1', cantidad: 22 };
  const res = conciliar({ facturas, remitos, vinculos: [v, v, v] });
  const f = res.clientes[0].facturas[0];
  assert.equal(f.confirmado, 22); assert.equal(f.pendiente, 0); assert.equal(f.estado, 'compensada');
});

test('pendientes y parciales (02/12): resumen por cliente, semáforo, «se llevó» sin remito, historial y montos', async () => {
  const { conciliar, resumenCliente, semaforoDias, vinculosRetiro, historialCliente, puedeVerMontos } = await import('../src/entregas-parciales.mjs');
  const facturas = [{ id: 'P|1', numero: 'FCA 0001-1', fecha: '2026-10-20', cuit: '30712345678', cliente: 'Constructora Sur', tipo: 'FCA', lineas: [{ sku: 'PU-46', cantidad: 10, usd: 80 }, { sku: 'BL-1', cantidad: 4, usd: 20 }] }];
  const remitos = [{ id: 'r1', numero: 'R-1', fecha: '2026-10-25', cuit: '30712345678', cliente: 'Constructora Sur', vendedor: 'yuliani@x', items: [{ codigo: 'PU-46', cantidad: 6 }] }];
  const res = conciliar({ facturas, remitos, vinculos: [] });
  const c = res.clientes[0];
  const r = resumenCliente(c, '2026-12-01');
  assert.deepEqual([r.facturado, r.entregado, r.pendiente], [14, 6, 8]);
  assert.deepEqual(r.usd, { facturado: 100, entregado: 48, pendiente: 52 });
  assert.equal(r.diasPendiente, 42);
  assert.equal(r.semaforo, 'rojo');
  assert.deepEqual([semaforoDias(3), semaforoDias(15), semaforoDias(31), semaforoDias(null)], ['verde', 'amarillo', 'rojo', '']);
  // «Se llevó parte»: 2 baldes, sin remito
  const f = c.facturas[0];
  const parte = vinculosRetiro(f, { 'BL-1': 2, 'PU-46': 99 }, { ahora: 1 });
  assert.deepEqual(parte.map((v) => [v.sku, v.cantidad, v.motivo]), [['PU-46', 4, 'Se llevó parte (sin remito)'], ['BL-1', 2, 'Se llevó parte (sin remito)']], 'nunca más que lo pendiente');
  assert.ok(parte.every((v) => v.remito_id.startsWith('retiro:')));
  const todo = vinculosRetiro(f, null, { ahora: 2 });
  const despues = conciliar({ facturas, remitos, vinculos: [...todo.map((v) => ({ ...v, created_at: '2026-12-01T10:00:00Z', created_by: 'diego@x' }))] });
  assert.equal(resumenCliente(despues.clientes[0], '2026-12-01').pendiente, 0, '«se llevó todo» deja la factura sin pendiente');
  const hist = historialCliente(despues.clientes[0], todo.map((v) => ({ ...v, created_at: '2026-12-01T10:00:00Z', created_by: 'diego@x' })));
  assert.equal(hist[0].sinRemito, true);
  assert.equal(hist[0].por, 'diego@x');
  // montos: administración sí, comercial solo de su cliente, expedición nunca
  assert.equal(puedeVerMontos({ rol: 'administrativo' }, c), true);
  assert.equal(puedeVerMontos({ rol: 'comercial', email: 'yuliani@x' }, c), true);
  assert.equal(puedeVerMontos({ rol: 'comercial', email: 'otro@x' }, c), false);
  assert.equal(puedeVerMontos({ rol: 'expedicion', esAdmin: true }, c), false);
});

test('2/12 (opción B): a los 7 días se cierran solos solo lo por confirmar y los remitos sin factura; lo pagado sin retirar sigue', async () => {
  const { cerrarSolos } = await import('../src/entregas-parciales.mjs');
  const res = { clientes: [{ cliente: 'X', facturas: [
    { id: 'f1', fecha: '2026-11-20', estado: 'pendiente', pendiente: 3, lineas: [{ facturado: 3, pendiente: 3 }] },
    { id: 'f2', fecha: '2026-12-01', estado: 'parcial', pendiente: 1, lineas: [{ facturado: 2, pendiente: 1 }] },
    { id: 'f3', fecha: '2026-11-15', estado: 'por-confirmar', pendiente: 2, lineas: [{ facturado: 2, pendiente: 2 }] },
    { id: 'f4', fecha: '2026-10-01', estado: 'parcial', pendiente: 1, lineas: [{ facturado: 3, pendiente: 1 }] },
  ], remitos: [{ id: 'r1', fecha: '2026-11-10', estado: 'sin-factura' }, { id: 'r2', fecha: '2026-12-01', estado: 'por-confirmar' }, { id: 'r3', fecha: '2026-11-01', estado: 'por-confirmar' }], pendiente: 3, sinFactura: 1, porConfirmar: 3 }], alertas: { facturasPendientes: 3, remitosSinFactura: 1, porConfirmar: 3 } };
  const out = cerrarSolos(res, { hoy: '2026-12-02' });
  const est = (lista) => Object.fromEntries(lista.map((x) => [x.id, x.estado]));
  assert.deepEqual(est(out.clientes[0].facturas), { f1: 'pendiente', f2: 'parcial', f3: 'cerrada-sola', f4: 'parcial' }, 'pagado sin retirar NO se cierra, aunque sea viejo');
  assert.deepEqual(est(out.clientes[0].remitos), { r1: 'cerrado-solo', r2: 'por-confirmar', r3: 'cerrado-solo' });
  assert.equal(out.cerradosSolos, 3);
  assert.deepEqual(out.alertas, { facturasPendientes: 3, remitosSinFactura: 0, porConfirmar: 1 });
  assert.equal(out.clientes[0].facturas[0].lineas[0].pendiente, 3, 'el pendiente de lo pagado sigue contando');
  assert.equal(out.clientes[0].facturas[2].lineas[0].pendiente, 0);
  assert.equal(res.clientes[0].facturas[2].estado, 'por-confirmar', 'no toca los datos originales');
  const { resumenCliente } = await import('../src/entregas-parciales.mjs');
  const r = resumenCliente(out.clientes[0], '2026-12-02');
  assert.equal(r.semaforo, 'rojo', 'el aviso de más de 30 días sigue andando con lo pagado sin retirar');
  assert.equal(r.diasPendiente, 62);
});

test('Entregas parciales: filtro por vendedor (factura, cliente_vendedores para 18003, remito)', async () => {
  const m = await import('../src/entregas-parciales.mjs');
  const dir = { names: { 34829: 'Brenda', 40001: 'Juan', 18003: 'Francisco' }, emails: { 34829: 'brenda@grupopoliplast.com.ar' } };
  const porCliente = new Map([['cuit:30111111118', ['40001']], ['ficha:POLIOCHO:77', ['34829', '40001']]]);
  const opt = { ...dir, porCliente };
  // 1) vendedor del comprobante
  assert.deepEqual(m.vendedoresDeCliente({ cuit: '30-22222222-2', facturas: [{ vendedorId: '34829', company: 'POLIPLAST', clienteId: 5 }], remitos: [{ vendedor: 'juan@x.com' }] }, opt), ['34829']);
  // 2) 18003 (POLIOCHO 0003) → los vendedores del cliente, por CUIT o por ficha
  assert.deepEqual(m.vendedoresDeCliente({ cuit: '30111111118', facturas: [{ vendedorId: '18003', company: 'POLIOCHO', clienteId: 9 }] }, opt), ['40001']);
  assert.deepEqual(m.vendedoresDeCliente({ cuit: '', facturas: [{ vendedorId: '18003', company: 'POLIOCHO', clienteId: 77 }] }, opt).sort(), ['34829', '40001']);
  // 3) sin vendedor de factura ni de ficha → quien subió el remito (mail cargado o mismo nombre; si no, el mail)
  assert.deepEqual(m.vendedoresDeCliente({ facturas: [], remitos: [{ vendedor: 'brenda@grupopoliplast.com.ar' }] }, opt), ['34829']);
  assert.deepEqual(m.vendedoresDeCliente({ facturas: [], remitos: [{ vendedor: 'juan@grupopoliplast.com.ar' }] }, opt), ['40001']);
  assert.deepEqual(m.vendedoresDeCliente({ facturas: [{ vendedorId: '0' }], remitos: [{ vendedor: 'yuliani@grupopoliplast.com.ar' }] }, opt), ['mail:yuliani@grupopoliplast.com.ar']);
  assert.equal(m.etiquetaVendedor('mail:yuliani@grupopoliplast.com.ar', dir.names), 'Yuliani');
  // por defecto: comercial → Mis clientes; admin / gerencia → Todos; lo guardado manda
  assert.equal(m.vendedorInicial({ rol: 'comercial' }), m.VENDEDOR_MIOS);
  assert.equal(m.vendedorInicial({ rol: 'comercial', esAdmin: true }), m.VENDEDOR_TODOS);
  assert.equal(m.vendedorInicial({ rol: 'gerencia' }), m.VENDEDOR_TODOS);
  assert.equal(m.vendedorInicial({ rol: 'comercial', guardado: '40001' }), '40001');
  // filtro, «Mis clientes» y opciones con cuántos (solo clientes con algo pendiente)
  const cs = [
    { clave: 'a', pendiente: 1, sinFactura: 0, porConfirmar: 0, ks: ['34829'] },
    { clave: 'b', pendiente: 0, sinFactura: 1, porConfirmar: 0, ks: ['34829', '40001'] },
    { clave: 'c', pendiente: 0, sinFactura: 0, porConfirmar: 0, ks: ['40001'] },
  ];
  const de = (c) => c.ks;
  const mias = m.misClavesVendedor('brenda@grupopoliplast.com.ar', dir);
  assert.ok(mias.has('34829'));
  assert.deepEqual(cs.filter((c) => m.clienteDelVendedor(c, m.VENDEDOR_MIOS, de, mias)).map((c) => c.clave), ['a', 'b']);
  assert.deepEqual(cs.filter((c) => m.clienteDelVendedor(c, '40001', de, mias)).map((c) => c.clave), ['b', 'c']);
  assert.equal(cs.filter((c) => m.clienteDelVendedor(c, m.VENDEDOR_TODOS, de, mias)).length, 3);
  assert.deepEqual(m.opcionesVendedor(cs, de, dir.names), [{ value: '34829', label: 'Brenda', count: 2 }, { value: '40001', label: 'Juan', count: 1 }]);
});

test('Entregas parciales: conciliar conserva el vendedor y la ficha de cada factura', () => {
  const res = conciliar({ facturas: [{ id: 'P|1', numero: 'FCA 0006-1', fecha: '2026-11-10', cuit: '30111111118', cliente: 'X', company: 'POLIPLAST', clienteId: 9, vendedorId: '34829', vendedor: 'Brenda', tipo: 'FCA', lineas: [{ sku: 'A', cantidad: 2 }] }], remitos: [] });
  assert.equal(res.clientes[0].facturas[0].vendedorId, '34829');
  assert.equal(res.clientes[0].facturas[0].clienteId, 9);
});
