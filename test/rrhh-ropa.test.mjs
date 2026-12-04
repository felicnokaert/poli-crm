import test from 'node:test';
import assert from 'node:assert/strict';
import { equipoDe, tallesConEquipo, pedidoProveedor, textoPedido, proximaEntrega, bordadoSugerido } from '../src/rrhh-ropa.mjs';


const felipe = { nombre: 'Felipe', sector: 'Ventas', puesto: 'Ventas', estado: 'activo', unidades: ['Poliplast'], talles: { remera: 'L', buzo: 'L', pantalon: '44' } };
const ariel = { nombre: 'Ariel', sector: 'Depósito Mar del Plata', puesto: 'Operario', estado: 'activo', unidades: ['Imperpur Carrozados'], talles: {} };

test('equipo por defecto: oficina chomba/suéter/de vestir; depósito remera/buzo/cargo; bordado por unidad', () => {
  const f = equipoDe(felipe);
  assert.deepEqual(f.arriba, { tipo: 'Chomba', talle: 'L', bordado: 'Grupo Poliplast' });
  assert.equal(f.pantalon.tipo, 'Pantalón de vestir');
  assert.equal(f.pantalon.bordado, 'Sin bordado');
  const a = equipoDe(ariel);
  assert.equal(a.arriba.tipo, 'Remera');
  assert.equal(a.pantalon.tipo, 'Pantalón cargo');
  assert.equal(a.calzado.tipo, 'Zapato de seguridad');
  assert.equal(f.calzado.tipo, '');
  assert.equal(bordadoSugerido(ariel), 'Imperpur');
});

test('guardar equipo mantiene los talles viejos al día', () => {
  const t = tallesConEquipo({ calzado: '43' }, { arriba: { tipo: 'Chomba', talle: 'XL', bordado: 'Imperpur' }, abrigo: { tipo: 'Saco', talle: 'M', bordado: 'Grupo Poliplast' }, pantalon: { tipo: 'Pantalón cargo', talle: '42', bordado: 'Sin bordado' } });
  assert.equal(t.remera, 'XL');
  assert.equal(t.calzado, '43');
  assert.equal(t.equipo.abrigo.tipo, 'Saco');
  assert.equal(equipoDe({ talles: t }).arriba.bordado, 'Imperpur');
});

test('pedido al proveedor agrupa por prenda, bordado y talle; sin talle queda aparte', () => {
  const otro = { ...felipe, nombre: 'Brenda', talles: { equipo: { arriba: { tipo: 'Chomba', talle: 'l', bordado: 'Grupo Poliplast' } } } };
  const p = pedidoProveedor([felipe, otro, ariel, { ...felipe, nombre: 'Baja', estado: 'baja' }]);
  const chomba = p.filas.find((f) => f.prenda === 'Chomba' && f.talle === 'L');
  assert.equal(chomba.cantidad, 2);
  assert.deepEqual(chomba.personas, ['Felipe', 'Brenda']);
  assert.ok(p.sinTalle.some((x) => x.nombre === 'Ariel'));
  assert.ok(!p.filas.some((f) => f.personas.includes('Baja')));
  assert.match(textoPedido(p), /Chomba · bordado Grupo Poliplast:\n- Talle L: 2/);
});

test('próxima entrega = entrega + meses', () => {
  assert.equal(proximaEntrega('2026-04-15', 6), '2026-10-15');
  assert.equal(proximaEntrega('2026-08-31', 6), '2027-02-28');
  assert.equal(proximaEntrega('', 6), '');
});

test('catálogo propio: prenda nueva con descripción del proveedor sale en el pedido', () => {
  const catalogo = [
    { pieza: 'arriba', nombre: 'Chomba', lleva_bordado: true, descripcion_proveedor: 'Chomba piqué manga corta', codigo_proveedor: 'CH-01' },
    { pieza: 'calzado', nombre: 'Zapatilla de seguridad', lleva_bordado: false, descripcion_proveedor: 'Zapatilla puntera composite' },
  ];
  const l = { nombre: 'Ana', sector: 'Ventas', estado: 'activo', talles: { equipo: { arriba: { tipo: 'Chomba', talle: 'M', bordado: 'Imperpur' }, calzado: { tipo: 'Zapatilla de seguridad', talle: '38', bordado: 'Imperpur' } } } };
  const eq = equipoDe(l, catalogo);
  assert.equal(eq.calzado.bordado, 'Sin bordado');
  const p = pedidoProveedor([l], { catalogo });
  assert.equal(p.filas.find((f) => f.prenda === 'Chomba').descripcion, 'Chomba piqué manga corta');
  assert.match(textoPedido(p), /CH-01 · Chomba piqué manga corta · bordado Imperpur:\n- Talle M: 1/);
  assert.match(textoPedido(p), /Zapatilla puntera composite:\n- Talle 38: 1/);
});
