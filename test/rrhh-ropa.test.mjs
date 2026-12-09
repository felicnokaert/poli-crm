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

test('constancia de entrega: nombre, DNI del CUIL, elementos y firma o línea', async () => {
  const { constanciaHtml, dniDeCuil } = await import('../src/rrhh-ropa.mjs');
  assert.equal(dniDeCuil('20-43388460-5'), '43388460');
  assert.equal(dniDeCuil('47476555'), '47476555');
  const html = constanciaHtml({ legajo: { nombre_completo: 'GIAIMO MARCOS URIEL', cuil: '20433884605', deposito: 'Villa Domínico' }, items: [{ prenda: 'Remera', talle: 'XL', cantidad: 2, nota: 'Bordado Grupo Poliplast · Cada 6 meses' }, { prenda: 'Zapato de seguridad', talle: '42', cantidad: 1 }], fecha: '2026-12-05' });
  assert.match(html, /GIAIMO MARCOS URIEL/);
  assert.match(html, /43388460/);
  assert.match(html, /20-43388460-5/);
  assert.match(html, /Remera<small> · Bordado Grupo Poliplast<\/small><\/td><td>XL<\/td><td>2/);
  assert.match(html, /Villa Domínico, 05\/12\/2026/);
  assert.match(html, /class="linea"/);
  assert.ok(!/<script>alert/.test(constanciaHtml({ legajo: { nombre: '<script>alert(1)</script>' } })));
});

test('próximos cumpleaños (30 días, pasa de año, sin bajas)', async () => {
  const { proximosCumples } = await import('../src/rrhh-ropa.mjs');
  const r = proximosCumples([{ id: 'a', nombre: 'Ana', fecha_nacimiento: '1990-12-10' }, { id: 'b', nombre: 'Beto', fecha_nacimiento: '1985-01-02' }, { id: 'c', nombre: 'Caro', fecha_nacimiento: '1999-06-01' }, { id: 'd', nombre: 'Dani', fecha_nacimiento: '1990-12-06', estado: 'baja' }], '2026-12-05');
  assert.deepEqual(r.map((x) => [x.nombre, x.faltan, x.cumple]), [['Ana', 5, 36], ['Beto', 28, 42]]);
});

test('cumpleaños sin año (1900) no inventan la edad', async () => {
  const { proximosCumples } = await import('../src/rrhh-ropa.mjs');
  const [c] = proximosCumples([{ id: 'f', nombre: 'Felipe', fecha_nacimiento: '1900-12-10' }], '2026-12-09');
  assert.equal(c.fecha, '10/12');
  assert.equal(c.cumple, null);
});
