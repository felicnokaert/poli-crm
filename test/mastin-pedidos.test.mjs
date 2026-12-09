import test from 'node:test';
import assert from 'node:assert/strict';
import { catalogoDeVentas, armarRenglones, totalKg, validarPedido, filaPedido, diferencias, contactoSugerido, vendedorPorMail, textoPedido } from '../src/mastin-pedidos.mjs';

test('un sistema 618 = 220 kg de poliol + 250 de ISO PM; los sueltos se suman al mismo producto', () => {
  const r = armarRenglones({ sistemas: [{ id: '618', cantidad: 2 }], sueltos: [{ codigo: 'ISOPMTAM', unidades: 1 }] });
  assert.deepEqual(r.map((x) => [x.codigo, x.kg, x.tambores]), [['SP-618', 440, 2], ['ISOPMTAM', 750, 3]]);
  assert.equal(totalKg(r), 1190);
});

test('visco: un sistema = 400 kg de poliol 426 (2 tambores) + 230 de iso 1517 (1 tambor)', () => {
  const r = armarRenglones({ sistemas: [{ id: 'visco', cantidad: 2 }] });
  assert.deepEqual(r.map((x) => [x.codigo, x.kg, x.tambores]), [['PF-426', 800, 4], ['IF-1517', 460, 2]]);
});

test('catálogo desde las facturas: ordena por ventas, suma lo nuevo con su cantidad típica y saltea impuestos', () => {
  const items = [
    { codigo: 'SP-618', cantidad: 220, comprobante_id: 'a' }, { codigo: 'ISOPMTAM', cantidad: 250, comprobante_id: 'a' },
    { codigo: 'SP-618', cantidad: 440, comprobante_id: 'b' }, { codigo: 'ISOPM', cantidad: 250, comprobante_id: 'b' },
    { codigo: 'PF-426', cantidad: 400, comprobante_id: 'c' },
    { codigo: 'ISO1500', nombre: 'ISO 1500', cantidad: 250, comprobante_id: 'd' },
    { codigo: 'IMPINTERNO', cantidad: 1, comprobante_id: 'a' }, { codigo: null, cantidad: 1, comprobante_id: 'e' },
  ];
  const cat = catalogoDeVentas(items);
  assert.equal(cat.productos[0].codigo, 'ISOPMTAM');
  assert.equal(cat.productos[0].ventas, 2);
  const nuevo = cat.productos.find((p) => p.codigo === 'ISO1500');
  assert.deepEqual([nuevo.nombre, nuevo.kgUnidad, nuevo.tipo, nuevo.nuevo], ['Iso 1500', 250, 'iso', true]);
  assert.ok(!cat.productos.some((p) => p.codigo === 'IMPINTERNO'));
  assert.equal(cat.sistemas[0].id, '618');
  assert.deepEqual(armarRenglones({ sueltos: [{ codigo: 'ISO1500', unidades: 2 }] }, cat).map((x) => [x.codigo, x.kg]), [['ISO1500', 500]]);
});

test('un solo tambor de poliol suelto vale', () => {
  assert.deepEqual(armarRenglones({ sueltos: [{ codigo: '770IR', unidades: 1 }] }).map((x) => [x.codigo, x.kg]), [['770IR', 220]]);
});

test('validar: vendedor, cliente, algo pedido, expreso si va por expreso al cliente', () => {
  const base = { vendedorId: '20594', clienteNombre: 'Araujo', sistemas: [{ id: '618', cantidad: 1 }], descuento: 3, destino: 'cliente', entrega: 'expreso', expreso: 'Via Cargo' };
  assert.equal(validarPedido(base), '');
  assert.match(validarPedido({ ...base, vendedorId: '18003' }), /Juan, David o Felipe/);
  assert.match(validarPedido({ ...base, sistemas: [] }), /al menos un sistema/);
  assert.match(validarPedido({ ...base, expreso: '' }), /expreso/);
  assert.equal(validarPedido({ ...base, expreso: '', entrega: 'retira' }), '');
  assert.equal(validarPedido({ ...base, expreso: '', destino: 'villa-dominico' }), '');
  assert.match(validarPedido({ ...base, descuento: 60 }), /0 a 50/);
});

test('fila: guarda vendedor, renglones y el resumen en la nota', () => {
  const f = filaPedido({ vendedorId: '19719', clienteNombre: ' Araujo ', clienteCuit: '30-12345678-9', sistemas: [{ id: '770', cantidad: 1 }], descuento: '3', destino: 'cliente', entrega: 'retira', expreso: 'X', mail: 'A@B.COM' }, 'felipe@x');
  assert.equal(f.vendedor_nombre, 'Felipe');
  assert.equal(f.cliente_cuit, '30123456789');
  assert.equal(f.expreso, '');
  assert.equal(f.mail, 'a@b.com');
  assert.equal(f.descuento, 3);
  assert.match(f.nota, /1 × Sistema 770 IR/);
});

test('diferencias con la factura: ISOPM = ISOPMTAM, impuestos no cuentan', () => {
  const renglones = armarRenglones({ sistemas: [{ id: '770', cantidad: 2 }] });
  assert.deepEqual(diferencias(renglones, [{ codigo: '770IR', cantidad: 440 }, { codigo: 'ISOPM', cantidad: 500 }, { codigo: 'IMPINT', cantidad: 1 }]), []);
  assert.deepEqual(diferencias(renglones, [{ codigo: '770IR', cantidad: 660 }, { codigo: 'ISOPMTAM', cantidad: 500 }]).map((d) => [d.codigo, d.pedido, d.facturado]), [['770IR', 440, 660]]);
});

test('contacto sugerido: lo último usado, si no el mail de la ficha', () => {
  const groups = { expreso: { active: [{ value: { nombre: 'Via Cargo' } }, { value: { nombre: 'Credifin' } }] }, mail: { active: [] } };
  assert.deepEqual(contactoSugerido(groups, 'Compras@Cliente.com'), { expreso: 'Via Cargo', mail: 'compras@cliente.com', otrosExpresos: ['Credifin'], otrosMails: [] });
});

test('vendedor por mail y texto para copiar', () => {
  assert.equal(vendedorPorMail('Juan@grupopoliplast.com.ar').id, '20594');
  assert.equal(vendedorPorMail('nicolas@grupopoliplast.com.ar'), null);
  const t = textoPedido({ numero: 7, vendedor_nombre: 'David', cliente_nombre: 'Araujo', renglones: [{ nombre: 'Poliol 618 SP', kg: 220, tambores: 1 }], descuento: 3, destino: 'cliente', entrega: 'expreso', expreso: 'Via Cargo' });
  assert.match(t, /#7 · David/); assert.match(t, /220 kg \(1 tambor\)/); assert.match(t, /Descuento: 3 %/);
});

test('Poli-Plus 650 SP sin código en Contabilium se reconoce por el nombre', async () => {
  const { codigoDe, catalogoDeVentas, diferencias } = await import('../src/mastin-pedidos.mjs');
  assert.equal(codigoDe({ codigo: null, nombre: 'POLI-PLUS 650 SP' }), '650SP');
  assert.equal(codigoDe({ codigo: 'ISOPM', nombre: 'ISO PM' }), 'ISOPMTAM');
  assert.equal(codigoDe({ codigo: null, nombre: 'algo raro' }), '');
  const items = [{ comprobante_id: 1, codigo: null, nombre: 'POLI-PLUS 650 SP', cantidad: 1100 }, { comprobante_id: 1, codigo: 'ISOPM', nombre: 'ISO PM', cantidad: 1250 }];
  const cat = catalogoDeVentas(items);
  assert.ok(cat.productos.find((p) => p.codigo === '650SP' && p.ventas === 1));
  assert.ok(cat.sistemas.find((s) => s.id === '650'));
  const renglones = [{ codigo: '650SP', kg: 1100 }, { codigo: 'ISOPMTAM', kg: 1250 }];
  assert.deepEqual(diferencias(renglones, items.map((i) => ({ ...i, signo: 1 })), cat), []);
});

test('pedido por tambores: sistemas sugeridos, − / +, equivalencias, faltantes y editar un devuelto', async () => {
  const m = await import('../src/mastin-pedidos.mjs');
  let f = m.agregarSistema({ sueltos: [] }, 'visco');
  assert.deepEqual(f.sueltos, [{ codigo: 'PF-426', unidades: 2 }, { codigo: 'IF-1517', unidades: 1 }]);
  f = m.agregarSistema(f, '618');
  f = m.ponerTambores(f, 'SP-618', 2);
  const eq = m.equivalencias(f);
  assert.deepEqual(eq.sistemas.map((s) => [s.id, s.cantidad]).sort(), [['618', 1], ['visco', 1]]);
  assert.deepEqual(eq.sueltos.map((x) => [x.codigo, x.unidades]), [['SP-618', 1]]);
  f = m.ponerTambores(f, 'IF-1517', 0);
  assert.ok(!f.sueltos.some((x) => x.codigo === 'IF-1517'));
  assert.deepEqual(m.faltantes({ sueltos: [] }).length >= 3, true);
  assert.deepEqual(m.faltantes({ clienteNombre: 'X', vendedorId: '20594', sueltos: [{ codigo: 'SP-618', unidades: 1 }], entrega: 'retira' }), []);
  const back = m.formDesdePedido({ vendedor_id: '20594', cliente_nombre: 'X', renglones: [{ codigo: 'PF-426', kg: 400 }], nota: '1 × Sistema · llamar antes' });
  assert.deepEqual(back.sueltos, [{ codigo: 'PF-426', unidades: 2 }]);
  assert.equal(back.nota, 'llamar antes');
  assert.match(m.mensajeDevolucion({ numero: 7, cliente_nombre: 'GAGLIO' }, 'cambiar el expreso'), /#7 de GAGLIO.*cambiar el expreso/);
});

test('si el tambor cambia de peso en las facturas recientes se avisa (múltiplos no)', async () => {
  const { catalogoDeVentas } = await import('../src/mastin-pedidos.mjs');
  const hoy = new Date().toISOString().slice(0, 10);
  const items = [1, 2, 3].map((i) => ({ comprobante_id: i, codigo: 'PF-426', nombre: '426', cantidad: 210, fecha: hoy }))
    .concat([4, 5, 6].map((i) => ({ comprobante_id: i, codigo: 'SP-618', nombre: '618', cantidad: 440, fecha: hoy })));
  const cat = catalogoDeVentas(items);
  assert.equal(cat.productos.find((p) => p.codigo === 'PF-426').pesoReciente.kg, 210);
  assert.equal(cat.productos.find((p) => p.codigo === 'SP-618').pesoReciente, null);
});
