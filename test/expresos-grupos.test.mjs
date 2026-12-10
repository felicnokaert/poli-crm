// 06/12: Expresos en dos grupos (de la empresa / de clientes), un solo registro por expreso. src/expresos.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { armarExpresosClientes, armarExpresosEmpresa, esDeEmpresa, expresoNombreKey, filtrarExpresosClientes, nombreLindo, resolverExpreso, unirFichaYParticular } from '../src/expresos.mjs';

test('el nombre del expreso se normaliza: acentos, mayúsculas, «Expreso», «Transporte», S.A./SRL', () => {
  const k = expresoNombreKey('Brecia');
  for (const v of ['BRECIA', 'brecia', 'Expreso Brecia', 'Expreso Brecia S.A.', 'Transportes Brecia SRL', 'Transporte BRECÍA']) assert.equal(expresoNombreKey(v), k, v);
  assert.equal(expresoNombreKey('Vía Cargo'), expresoNombreKey('VIA CARGO'));
  assert.equal(expresoNombreKey('Via Cargo'), expresoNombreKey('Cargo Via'));
  assert.notEqual(expresoNombreKey('Via Cargo'), expresoNombreKey('Brecia'));
  assert.equal(expresoNombreKey('Expreso'), expresoNombreKey('Expreso'), 'solo genérico: queda con su nombre');
  assert.equal(expresoNombreKey(''), '');
  assert.equal(nombreLindo(['Expreso Brecia S.A.', 'Brecia']), 'Brecia');
});

const E = (id, nombre, extra = {}) => ({ id, nombre, activo: true, orden: 1, ...extra });
const M = (cliente, value, extra = {}) => ({ entity_key: `nombre:${cliente}`, entity_name: cliente, value, uses: 1, last_used: '2026-12-01T10:00:00Z', ...extra });

test('sin la columna es_empresa todos los de Entregas son de la empresa', () => {
  assert.equal(esDeEmpresa(E('1', 'OCA')), true);
  assert.equal(esDeEmpresa(E('1', 'OCA', { es_empresa: null })), true);
  assert.equal(esDeEmpresa(E('2', 'Brecia', { es_empresa: false })), false);
  const lista = armarExpresosEmpresa([E('1', 'OCA'), E('2', 'Brecia', { es_empresa: false }), E('3', 'Otro'), E('4', 'Retira el cliente'), E('5', 'Diagonal', { es_empresa: true })]);
  assert.deepEqual(lista.map((e) => e.nombre), ['OCA', 'Diagonal']);
  assert.ok(lista.every((e) => e.grupo === 'empresa'));
});

test('un expreso de clientes figura UNA sola vez aunque lo usen varios y esté escrito distinto', () => {
  const memoria = [
    M('Fulano SA', { nombre: 'Brecia', sucursal: 'Barracas' }),
    M('Mengano SRL', { nombre: 'Expreso Brecia S.A.', horario: 'lun-vie 8 a 13', nota: 'paga el cliente' }),
    M('Zutano', { nombre: 'BRECIA' }),
  ];
  const lista = armarExpresosClientes({ expresos: [E('1', 'OCA')], memoria });
  assert.equal(lista.length, 1);
  const b = lista[0];
  assert.equal(b.nombre, 'Brecia');
  assert.equal(b.virtual, true);
  assert.equal(b.clientes.length, 3);
  assert.equal(b.clientes.find((c) => c.nombre === 'Fulano SA').particular.sucursal, 'Barracas');
  assert.equal(b.clientes.find((c) => c.nombre === 'Mengano SRL').particular.horario, 'lun-vie 8 a 13');
  assert.equal(b.tambienEmpresa, false);
});

test('el mismo cliente con dos filas del mismo expreso suma usos y junta lo particular', () => {
  const memoria = [
    M('Fulano', { nombre: 'Brecia' }, { uses: 2, last_used: '2026-11-01T00:00:00Z' }),
    M('Fulano', { nombre: 'Expreso Brecia', sucursal: 'Barracas' }, { uses: 3, last_used: '2026-12-02T00:00:00Z' }),
  ];
  const [b] = armarExpresosClientes({ memoria });
  assert.equal(b.clientes.length, 1);
  assert.equal(b.clientes[0].usos, 5);
  assert.equal(b.clientes[0].ultimo, '2026-12-02T00:00:00Z');
  assert.equal(b.clientes[0].particular.sucursal, 'Barracas');
});

test('un expreso de clientes que ya está en Entregas trae su ficha y se une por id o por nombre', () => {
  const brecia = E('b1', 'Brecia', { es_empresa: false, activo: false });
  const oca = E('o1', 'OCA');
  const fichas = new Map([['b1', { expreso_id: 'b1', telefono: '011 4000-1111', horario: 'lun a vie 8 a 17', sucursales: [{ nombre: 'Barracas', direccion: 'Herrera 100, CABA' }] }]]);
  const memoria = [
    M('Fulano', { expreso_id: 'b1', nombre: 'Brecia', sucursal: 'Barracas' }),
    M('Mengano', { nombre: 'Expreso Brecia SA' }),
    M('Zutano', { expreso_id: 'o1', nombre: 'OCA' }),
  ];
  const lista = armarExpresosClientes({ expresos: [brecia, oca], fichas, memoria });
  assert.equal(lista.length, 2);
  const b = lista.find((e) => e.nombre === 'Brecia');
  assert.equal(b.id, 'b1');
  assert.equal(b.virtual, false);
  assert.equal(b.clientes.length, 2);
  assert.equal(b.ficha.telefono, '011 4000-1111');
  assert.deepEqual(b.zonas, ['CABA']);
  assert.equal(b.conDatos, true);
  assert.equal(b.tambienEmpresa, false);
  const o = lista.find((e) => e.nombre === 'OCA');
  assert.equal(o.tambienEmpresa, true, 'OCA es nuestro y también lo usa un cliente');
  assert.equal(lista[0].nombre, 'Brecia', 'primero el que más clientes tiene');
});

test('los dados de alta como «de clientes» salen aunque nadie los use; «Otro» no es expreso y «Retira el cliente» sí se ve (Felipe 6/12)', () => {
  const lista = armarExpresosClientes({
    expresos: [E('x', 'Lancioni', { es_empresa: false, activo: false }), E('y', 'Diagonal', { es_empresa: true })],
    memoria: [M('Fulano', { nombre: 'Otro' }), M('Mengano', { nombre: 'Retira el cliente' }), M('Zutano', { expreso_id: 'y', nombre: 'Diagonal' })],
  });
  assert.deepEqual(lista.map((e) => e.nombre).sort(), ['Diagonal', 'Lancioni', 'Retira el cliente']);
  assert.equal(lista.find((e) => e.nombre === 'Lancioni').clientes.length, 0);
});

test('resolverExpreso: por id, y si no por nombre normalizado (prefiere el activo)', () => {
  const lista = [E('a', 'Brecia', { activo: false }), E('b', 'Expreso Brecia'), E('c', 'OCA')];
  assert.equal(resolverExpreso({ expreso_id: 'c' }, lista).nombre, 'OCA');
  assert.equal(resolverExpreso({ nombre: 'BRECÍA S.A.' }, lista).id, 'b');
  assert.equal(resolverExpreso({ nombre: 'Andreani' }, lista), null);
  assert.equal(resolverExpreso({ expreso_id: 'zzz', nombre: 'oca' }, lista).id, 'c');
});

test('unión ficha del expreso + lo particular del cliente: lo del cliente pisa lo general', () => {
  const ficha = { telefono: '011 4000-1111', contacto: 'Marta', horario: 'lun a vie 8 a 17', mail: 'info@brecia.com', web: 'brecia.com', notas: 'No retira palets', sucursales: [{ nombre: 'Barracas', direccion: 'Herrera 100' }] };
  const r = unirFichaYParticular(E('b', 'Brecia'), ficha, { nombre: 'Brecia', sucursal: 'Avellaneda', horario: 'sáb 8 a 12', nota: 'Paga el cliente' });
  const propias = r.lineas.filter((l) => l.de === 'cliente');
  assert.deepEqual(propias.map((l) => l.etiqueta), ['Sucursal', 'Horario', 'Nota']);
  const horarios = r.lineas.filter((l) => l.etiqueta === 'Horario');
  assert.equal(horarios.length, 1, 'el horario general no se repite si el cliente tiene el suyo');
  assert.equal(horarios[0].valor, 'sáb 8 a 12');
  assert.ok(r.lineas.some((l) => l.etiqueta === 'Teléfono' && l.valor === '011 4000-1111' && l.de === 'expreso'));
  assert.ok(r.lineas.some((l) => l.etiqueta === 'Contacto' && l.valor === 'Marta'));
  assert.ok(r.lineas.some((l) => l.etiqueta === 'Sucursales del expreso' && /Barracas · Herrera 100/.test(l.valor)));
  // sin ficha: queda solo lo del cliente; sin nada: vacío
  assert.deepEqual(unirFichaYParticular(null, null, { nombre: 'Brecia', nota: 'x' }).lineas.map((l) => l.de), ['cliente']);
  assert.deepEqual(unirFichaYParticular(null, null, { nombre: 'Brecia' }).lineas, []);
  // el teléfono propio reemplaza al general
  const t = unirFichaYParticular(E('b', 'Brecia'), ficha, { telefono: '11 5555-0000' }).lineas.filter((l) => l.etiqueta === 'Teléfono');
  assert.deepEqual(t.map((l) => l.valor), ['11 5555-0000']);
});

test('filtrarExpresosClientes busca por expreso, cliente y zona', () => {
  const lista = armarExpresosClientes({
    expresos: [E('b1', 'Brecia', { es_empresa: false })],
    fichas: new Map([['b1', { expreso_id: 'b1', sucursales: [{ nombre: 'Rosario', direccion: 'Pellegrini 1, Rosario, Santa Fe' }] }]]),
    memoria: [M('Ferretería Sur', { expreso_id: 'b1', nombre: 'Brecia' }), M('Pinturas Norte', { nombre: 'Andreani' })],
  });
  assert.equal(filtrarExpresosClientes(lista, { texto: 'ferreteria' }).length, 1);
  assert.equal(filtrarExpresosClientes(lista, { texto: 'andreani' })[0].nombre, 'Andreani');
  assert.equal(filtrarExpresosClientes(lista, { zona: 'Santa Fe' })[0].nombre, 'Brecia');
  assert.equal(filtrarExpresosClientes(lista, { texto: 'nada' }).length, 0);
});

test('10/12: a qué zona suele ir cada expreso y la localidad de cada cliente', async () => {
  const { zonaDestino, destinosPorExpreso, conDestinos } = await import('../src/expresos.mjs');
  assert.equal(zonaDestino('MATADEROS', 'Ciudad de Buenos Aires'), 'CABA');
  assert.equal(zonaDestino('CASTELAR', 'Buenos Aires'), 'GBA');
  assert.equal(zonaDestino('Buenos Aires', 'Ramos Mejia'), 'GBA');
  assert.equal(zonaDestino('SAN MARTIN', 'Mendoza'), 'Mendoza');
  assert.equal(zonaDestino('MARCOS JUAREZ', 'Cordoba'), 'Córdoba');
  assert.equal(zonaDestino('', ''), '');
  const P = (expreso_id, cliente, localidad, provincia, fecha = '2026-12-01', estado = 'despachado') => ({ expreso_id, cliente, localidad, provincia, fecha_despacho: fecha, estado });
  const pedidos = [
    P('fp', 'Fulano SA', 'CABA', 'CABA'), P('fp', 'Fulano S.A.', 'CABA', 'CABA', '2026-12-05'), P('fp', 'Mengano', 'LOMAS DE ZAMORA', 'Buenos Aires'),
    P('fp', 'Zutano', 'LA FALDA', 'Cordoba', '2026-12-02', 'cargado'),
    P('cr', 'Perengano', 'SAN MIGUEL DE TUCUMAN', 'Tucuman'),
  ];
  const d = destinosPorExpreso(pedidos).get('fp');
  assert.deepEqual(d.destinos, [{ zona: 'CABA', n: 2 }, { zona: 'GBA', n: 1 }]);
  assert.equal(d.clientes[0].nombre, 'Fulano SA');
  assert.equal(d.clientes[0].localidad, 'Caba');
  assert.equal(d.clientes[0].n, 2);
  assert.equal(d.clientes[1].localidad, 'Lomas De Zamora');
  const lista = conDestinos([
    { id: 'fp', nombre: 'Full Pack', grupo: 'empresa', zonas: [] },
    { id: 'mem:x', nombre: 'Brecia', grupo: 'clientes', zonas: [], clientes: [{ entity_key: 'nombre:perengano', nombre: 'PERENGANO', particular: {} }] },
  ], pedidos);
  assert.equal(lista[0].clientesDespacho.length, 2);
  assert.equal(lista[1].clientes[0].localidad, 'San Miguel De Tucuman');
  assert.deepEqual(lista[1].destinos, []);
});
