import test from 'node:test';
import assert from 'node:assert/strict';
import { armarRenglones, totalKg, validarPedido, filaPedido, diferencias, contactoSugerido, vendedorPorMail, textoPedido } from '../src/mastin-pedidos.mjs';

test('un sistema 618 = 220 kg de poliol + 250 de ISO PM; los sueltos se suman al mismo producto', () => {
  const r = armarRenglones({ sistemas: [{ id: '618', cantidad: 2 }], sueltos: [{ codigo: 'ISOPMTAM', unidades: 1 }] });
  assert.deepEqual(r.map((x) => [x.codigo, x.kg, x.tambores]), [['SP-618', 440, 2], ['ISOPMTAM', 750, 3]]);
  assert.equal(totalKg(r), 1190);
});

test('visco: 800 kg de poliol 426 + 460 de iso 1517 por sistema', () => {
  const r = armarRenglones({ sistemas: [{ id: 'visco', cantidad: 3 }] });
  assert.deepEqual(r.map((x) => [x.codigo, x.kg]), [['PF-426', 2400], ['IF-1517', 1380]]);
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
