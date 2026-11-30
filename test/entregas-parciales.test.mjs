import test from 'node:test';
import assert from 'node:assert/strict';
import { entregasParciales, skuDeRenglon } from '../src/entregas-parciales.mjs';

test('Entregas parciales: el SKU del remito sale del texto aunque el código traiga la cantidad', () => {
  assert.equal(skuDeRenglon({ codigo: '8', cantidad: 8, descripcion: 'BLRO-10-1 BLRO-10-1 Balde Plástico 10 L' }, ['BLRO-10-1', 'BLRO-10-10']), 'BLRO-10-1');
  assert.equal(skuDeRenglon({ codigo: 'ISO', descripcion: 'PM TAM ISO PM' }, ['ISOPMTAM']), 'ISOPMTAM'); // pedido real de Lacus
  assert.equal(skuDeRenglon({ codigo: '5', descripcion: 'Producto sin código' }, ['ISOPMTAM']), null);
  assert.equal(skuDeRenglon({ codigo: 'ISO PM TAM', descripcion: 'Isocianato' }, ['ISOPMTAM']), 'ISOPMTAM');
});

test('Entregas parciales: reparte lo entregado por cliente y producto, lo más viejo primero; semáforo', () => {
  const facturas = [
    { id: 'f1', numero: '0006-1', fecha: '2026-11-20', cuit: '30-70724270-8', cliente: 'ACME', tipo: 'FCA', lineas: [{ sku: 'BLNE-20-1', cantidad: 40 }, { sku: 'KT-710-10', cantidad: 1 }] },
    { id: 'f2', numero: '0006-2', fecha: '2026-11-26', cuit: '30707242708', cliente: 'ACME', tipo: 'FCA', lineas: [{ sku: 'BLNE-20-1', cantidad: 20 }] },
    { id: 'f3', numero: '0006-3', fecha: '2026-11-29', cuit: '20111', cliente: 'OTRO', tipo: 'FCB', lineas: [{ sku: 'RE-608-1', cantidad: 2 }] },
    { id: 'f4', numero: '0006-4', fecha: '2026-11-10', cuit: '20999', cliente: 'VIEJO', tipo: 'FCB', lineas: [{ sku: 'RE-608-1', cantidad: 1 }] },
  ];
  const pedidos = [
    { codigo: 1, cuit: '30707242708', estado: 'despachado', fecha: '2026-11-25', items: [{ codigo: '50', cantidad: 50, descripcion: 'BLNE-20-1 Balde negro' }, { codigo: 'Descuento:', cantidad: 1, descripcion: 'x' }] },
    { codigo: 2, cuit: '30707242708', estado: 'impreso', fecha: '2026-11-27', items: [{ codigo: 'KT-710-10', cantidad: 1 }] }, // impreso: todavía no salió
    { codigo: 3, cuit: '20111', estado: 'entregado', fecha: '2026-11-29', items: [{ codigo: 'XX-1', cantidad: 3 }] },
  ];
  const r = entregasParciales({ facturas, pedidos, hoy: '2026-11-30' });
  const f = Object.fromEntries(r.facturas.map((x) => [x.id, x]));
  assert.deepEqual([f.f1.entregado, f.f1.pendiente, f.f1.estado], [40, 1, 'parcial']); // 40 baldes de la vieja, falta el kit
  assert.deepEqual([f.f2.entregado, f.f2.pendiente, f.f2.estado], [10, 10, 'parcial']);
  assert.equal(f.f3.estado, 'sin-entregar'); // de ayer: todavía no es rojo
  assert.equal(f.f4.estado, 'atrasada'); // 20 días sin entregar
  assert.equal(r.facturas[0].id, 'f4'); // las atrasadas primero
  assert.deepEqual(r.sinFactura.map((x) => x.pedido), [3]); // lo entregado que no encontró factura
});

test('Entregas parciales: la nota de crédito descuenta lo que no hay que entregar', () => {
  const r = entregasParciales({ facturas: [
    { id: 'a', fecha: '2026-11-20', cuit: '1', tipo: 'FCA', lineas: [{ sku: 'X', cantidad: 10 }] },
    { id: 'nc', fecha: '2026-11-21', cuit: '1', tipo: 'NCA', lineas: [{ sku: 'X', cantidad: -4 }] },
  ], pedidos: [{ codigo: 9, cuit: '1', estado: 'entregado', fecha: '2026-11-22', items: [{ codigo: 'X', cantidad: 6 }] }], hoy: '2026-11-30' });
  assert.equal(r.facturas.length, 1);
  assert.equal(r.facturas[0].estado, 'completa');
});
