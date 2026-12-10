// 9/12 (tarde): talonarios impresos (CAI, rango, vencimiento), LP con control OK/DIF como la planilla, 770 IR ≠ 770 IM,
// productos editables, remito por pedido, alerta de talonario y calendario.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { TALONARIOS, armarLp, controlLp, estadoTalonario, facturasSinLp, limpiarTalonario, numeroFueraDeRango, pendientesDeRemito, remitoDesdePedido, talonarioDe, textoSistemas, caiTexto } from '../src/mastin-docs.mjs';
import { remitoPdf, lpPdf, TOPE_PREIMPRESO } from '../src/mastin-docs-pdf.mjs';
import { catalogoDeVentas, codigoDe, productosConfig, rendicionDe, PRODUCTOS } from '../src/mastin-pedidos.mjs';
import { mezclarDocs, limpiarProductos } from '../lib/mastin-remitos.mjs';
import { mastinTalonarioAlerts } from '../src/crm-alerts.mjs';
import { eventosCalendario, semanasDelMes, moverMes } from '../src/mastin-calendario.mjs';

test('talonarios de fábrica: datos de las fotos de Felipe', () => {
  assert.equal(TALONARIOS.remito.cai, '52275219380753');
  assert.equal(TALONARIOS.remito.vence, '2027-07-08');
  assert.equal(TALONARIOS.lp.hasta, '0002-00001350');
  assert.match(caiTexto(talonarioDe({}, 'remito')), /52275219380753.*08\/07\/2027.*0002-00001101 al 0002-00001600/);
});

test('aviso del talonario: 60 días / 30 números = media; 15 días / 10 números = alta', () => {
  const t = (ultimo, vence = '2027-07-08') => ({ ...talonarioDe({ remito: { ultimo } }, 'remito'), vence });
  assert.equal(estadoTalonario(t('0002-00001460'), '2026-12-09').nivel, 'ok');
  assert.equal(estadoTalonario(t('0002-00001575'), '2026-12-09').nivel, 'media'); // quedan 25
  assert.equal(estadoTalonario(t('0002-00001592'), '2026-12-09').nivel, 'alta'); // quedan 8
  assert.equal(estadoTalonario(t('0002-00001460', '2027-01-30'), '2026-12-09').nivel, 'media'); // 52 días
  assert.equal(estadoTalonario(t('0002-00001460', '2026-12-20'), '2026-12-09').nivel, 'alta'); // 11 días
  assert.equal(estadoTalonario(t('0002-00001460', '2026-12-01'), '2026-12-09').nivel, 'vencido');
  assert.match(estadoTalonario(t('0002-00001592'), '2026-12-09').texto, /quedan 8 números/i);
});

test('número fuera del rango impreso y validación del talonario', () => {
  const t = talonarioDe({}, 'lp');
  assert.equal(numeroFueraDeRango('0002-00001211', t), '');
  assert.match(numeroFueraDeRango('0002-00001400', t), /no está en el talonario/);
  assert.match(limpiarTalonario({ cai: '123' }).error, /14 números/);
  assert.deepEqual(limpiarTalonario({ cai: '52275219380753', vence: '2027-07-08', desde: '0002-00001101', hasta: '0002-00001600', ajuste: { x: 2, y: -1 } }).talonario.ajuste, { x: 2, y: -1 });
});

test('docs-guardar: el talonario y la lista de precios los cambia solo un administrador; la LP queda registrada', () => {
  assert.match(mezclarDocs({}, { tipo: 'remito', talonario: { cai: '52275219380753' } }, 'x@y').error, /administrador/);
  const { detail } = mezclarDocs({}, { tipo: 'remito', talonario: { cai: '52275219380753', vence: '2027-07-08', desde: '0002-00001101', hasta: '0002-00001600', ultimo: '0002-00001460' } }, 'felipe@', { admin: true });
  assert.equal(detail.remito.ultimo, '0002-00001460');
  const lp = mezclarDocs(detail, { tipo: 'lp', lp: { numero: '0002-00001211', fecha: '2026-12-09', facturas: [{ id: '1', numero: '0003-00001873', cliente: 'ARAUJO' }] } }, 'nicolas');
  assert.equal(lp.detail.lps[0].numero, '0002-00001211');
  assert.equal(lp.detail.lp.ultimo, '0002-00001211');
  assert.deepEqual(facturasSinLp([{ id: '1', numero: '0003-00001873' }, { id: '2', numero: '0003-00001874' }], lp.detail.lps).map((f) => f.id), ['2']);
});

// LP 1186 (planilla de Juan Manuel): Vives, FC 0003-00001782, 618 a 5,50 y ISO PM a 4,70; t.c. 1.545,50.
const fc1782 = { id: '9', numero: '0003-00001782', fecha: '2026-11-02', cliente: 'PABLO ANDRES VIVES', cuit: '20292247444', tc: 1560, items: [{ codigo: 'ISOPMTAM', nombre: 'ISO PM', cantidad: 250, neto: 1175 }, { codigo: 'SP-618', nombre: '618 SP', cantidad: 220, neto: 1210 }] };

test('LP como la 1186: con P.U. 3,95 y t.c. 1.545,50 da los mismos números; el control marca DIF contra la lista (3,80)', () => {
  const { doc, control } = armarLp([fc1782], { numero: '0002-00001186', tcs: { '0003-00001782': 1545.5 }, pu: { '0003-00001782|SP-618': 3.95 }, divisas: [{ fecha: '2026-11-02', venta: 1545.5 }] });
  const b = doc.bloques[0];
  const f618 = b.filas.find((x) => x.codigo === 'SP-618');
  assert.equal(f618.comision, 341); assert.equal(f618.neto, 869);
  assert.equal(b.ventaArs, 3686017.5); assert.equal(b.comisionArs, 1029303); assert.equal(b.netoArs, 2656714.5);
  const c618 = control.bloques[0].filas.find((x) => x.codigo === 'SP-618');
  assert.equal(c618.pu, 'DIF'); // como la planilla: 3,95 contra 3,80 de «Precios»
  assert.equal(c618.cant, 'OK'); assert.equal(c618.precio, 'OK'); assert.equal(c618.importe, 'OK'); assert.equal(c618.neto, 'OK');
  assert.equal(c618.tc, 'OK'); // 9/12: se controla contra el dólar divisa BNA del día (1.545,50), no contra Contabilium (1.560, billete)
  const iso = control.bloques[0].filas.find((x) => x.codigo === 'ISOPMTAM');
  assert.equal(iso.pu, 'OK');
  assert.equal(control.ok, false);
});

test('LP con los valores de la lista y el dólar divisa del día: todo OK', () => {
  const { control, doc } = armarLp([fc1782], { divisas: [{ fecha: '2026-11-02', venta: 1545.5 }] });
  assert.equal(doc.bloques[0].tc, 1545.5);
  assert.equal(control.ok, true);
  const sinDivisa = armarLp([fc1782]).control; // sin divisa guardada el T.C. no se puede controlar: DIF y lo dice
  assert.equal(sinDivisa.bloques[0].filas[0].tc, 'DIF');
  assert.match(sinDivisa.difs.join(), /no hay dólar divisa BNA guardado/);
  const tcDistinto = armarLp([fc1782], { divisas: [{ fecha: '2026-11-02', venta: 1545.5 }], tcs: { '0003-00001782': 1560 } }).control;
  assert.match(tcDistinto.difs.join(), /T\.C\. 1560 y el dólar divisa BNA del 02\/11\/26 es 1545\.5/);
  assert.equal(controlLp({ bloques: [] }, []).ok, true);
});

test('770 IR (rápida) y 770 IM (media) nunca se mezclan; 771 queda aparte', () => {
  assert.equal(codigoDe({ codigo: '770IR', nombre: '770 IR' }), '770IR');
  assert.equal(codigoDe({ codigo: '770IR', nombre: '770 IM' }), '770IM');
  assert.equal(codigoDe({ codigo: '770IR', nombre: 'POLIPLUS 771 IR' }), '771IR');
  const cat = catalogoDeVentas([{ codigo: '770IR', nombre: '770 IM', cantidad: 220, comprobante_id: 1 }]);
  assert.ok(cat.productos.some((p) => p.codigo === '770IM'));
  assert.ok(cat.sistemas.some((s) => s.partes[0].codigo === '770IM'));
});

test('productos editables: valida, usa los de fábrica si no hay nada y lleva la rendición', () => {
  assert.equal(productosConfig(null).productos.length, PRODUCTOS.length);
  const cfg = { productos: [{ codigo: 'sp-618', nombre: 'Poliol 618', tipo: 'poliol', kgUnidad: 230, rendicion: 3.9 }, { codigo: 'ISOPMTAM', nombre: 'ISO', tipo: 'iso', kgUnidad: 250 }], sistemas: [{ id: '618', nombre: 'S 618', partes: [{ codigo: 'SP-618', kg: 230 }, { codigo: 'ISOPMTAM', kg: 250 }] }] };
  const c = productosConfig(cfg);
  assert.equal(c.productos[0].codigo, 'SP-618'); assert.equal(c.productos[0].kgUnidad, 230);
  assert.deepEqual(rendicionDe(cfg), { 'SP-618': 3.9 });
  assert.equal(catalogoDeVentas([], cfg).productos.length, 2);
  assert.match(limpiarProductos({ productos: [{ codigo: '', kgUnidad: 1 }] }).error, /Revisá/);
  assert.ok(limpiarProductos(cfg).detail);
});

test('remito por pedido: con factura sale de la factura; sin factura, de lo pedido y sin VPS', () => {
  const pedido = { id: 'p1', numero: 7, cliente_nombre: 'ARAUJO', cliente_cuit: '20177185737', entrega: 'expreso', expreso: 'Conte', renglones: [{ codigo: 'SP-618', nombre: 'Poliol 618 SP', kg: 440 }] };
  const sin = remitoDesdePedido(pedido, null, {}, { numero: '0002-00001461' });
  assert.equal(sin.doc.cantidadTotal, 440); assert.equal(sin.doc.vps, null); assert.equal(sin.doc.transporte, 'Conte');
  assert.match(sin.avisos.join(), /Todavía no está la factura/);
  const con = remitoDesdePedido(pedido, { numero: '0003-1', cliente: 'ARAUJO', neto: 100, tc: 1000, items: [{ codigo: 'SP-618', cantidad: 220, neto: 100 }] }, {}, { numero: '0002-00001461' });
  assert.equal(con.doc.vps, 100000); assert.equal(con.doc.pedido, 7);
  assert.match(textoSistemas(con.doc), /Pedido #7\nFactura 0003-1/);
});

test('pendientes de remito: pedido con factura una sola vez; lo que ya tiene remito no vuelve', () => {
  const pedidos = [{ id: 'p1', numero: 7, estado: 'facturado', factura_id: 1 }, { id: 'p2', numero: 8, estado: 'para-facturar' }, { id: 'p3', numero: 9, estado: 'cancelado' }];
  const facturas = [{ id: 1, numero: '0003-00000001', fecha: '2026-12-01' }, { id: 2, numero: '0003-00000002', fecha: '2026-12-02' }, { id: 3, numero: '0003-00000003', fecha: '2026-12-03' }];
  const remitos = [{ sistemas: '220 SP-618\nPedido #8' }, { sistemas: 'Factura 0003-00000003' }];
  assert.deepEqual(pendientesDeRemito(pedidos, facturas, remitos).map((x) => x.clave).sort(), ['f:2', 'p:p1']);
});

test('alerta del talonario en Qué atender hoy', () => {
  const rows = [{ key: 'mastin-docs', detail: { remito: { ultimo: '0002-00001595' } } }];
  const [a] = mastinTalonarioAlerts(rows, Date.parse('2026-12-09T15:00:00Z'));
  assert.equal(a.type, 'mastin-talonario'); assert.equal(a.severity, 'alta'); assert.equal(a.entity_id, 'remito');
  assert.deepEqual(mastinTalonarioAlerts([], Date.parse('2026-12-09T15:00:00Z')), []);
});

test('PDF para imprimir sobre el talonario: sin encabezado, todo en el blanco del medio', async () => {
  const pedido = { numero: 7, cliente_nombre: 'ARAUJO', entrega: 'retira', renglones: [{ codigo: 'SP-618', nombre: 'Poliol', kg: 220 }] };
  const { doc } = remitoDesdePedido(pedido, null, {}, { numero: '0002-00001461', fecha: '2026-12-09' });
  const bytes = await remitoPdf(doc, { talonario: talonarioDe({}, 'remito'), modo: 'preimpreso' });
  const pdf = await PDFDocument.load(bytes);
  assert.equal(pdf.getPageCount(), 1);
  assert.ok(TOPE_PREIMPRESO < 841.89 * 0.78);
  const texto = Buffer.from(bytes).toString('latin1');
  assert.ok(!/POLIOCHO ARG/.test(texto)); // el encabezado ya está impreso
  const completo = Buffer.from(await remitoPdf(doc, { talonario: talonarioDe({}, 'remito'), modo: 'completo' })).toString('latin1');
  assert.ok(completo.length > texto.length);
  const lp = await lpPdf(armarLp([fc1782]).doc, { talonario: talonarioDe({}, 'lp'), modo: 'preimpreso' });
  assert.equal(String.fromCharCode(...lp.slice(0, 4)), '%PDF');
});

test('calendario: pedidos, entrega pedida, facturas, remitos, LP y despachos por día', () => {
  const ev = eventosCalendario({
    pedidos: [{ numero: 7, cliente_nombre: 'A', estado: 'para-facturar', created_at: '2026-12-09T02:00:00Z', entrega_fecha: '2026-12-15' }, { numero: 8, estado: 'cancelado', created_at: '2026-12-09T15:00:00Z' }],
    facturas: [{ numero: '0003-1', cliente: 'A', fecha: '2026-12-09' }],
    remitos: [{ numero: '0002-1', cliente: 'A', fecha: '2026-12-09', estado: 'sale', fecha_estimada: '2026-12-11' }],
    lps: [{ numero: '0002-00001211', fecha: '2026-12-11', facturas: [{ cliente: 'A' }] }],
  });
  assert.deepEqual(ev.get('2026-12-08').map((e) => e.tipo), ['pedido']); // 02 UTC = 23 h del 8 en Argentina
  assert.deepEqual(ev.get('2026-12-09').map((e) => e.tipo), ['factura', 'remito']);
  assert.deepEqual(ev.get('2026-12-11').map((e) => e.tipo), ['lp', 'despacho']);
  assert.deepEqual(ev.get('2026-12-15').map((e) => e.tipo), ['entrega']);
  const semanas = semanasDelMes('2026-12');
  assert.equal(semanas[0][0].fecha, '2026-11-30'); // lunes
  assert.equal(moverMes('2026-12', 1), '2027-01');
});

test('link de Nicolás: LP sin LP previas, control y PDF guardado (registra la LP y no deja repetir el número)', async () => {
  const { mastinPublicHandler, hashClave } = await import('../lib/mastin-remitos.mjs');
  const clave = 'n'.repeat(40);
  let guardado = null;
  const docs = { lps: [{ numero: '0002-00001210', facturas: [{ id: '8', numero: '0003-00001780' }] }], lp: { ultimo: '0002-00001210' } };
  const http = async (url, opts = {}) => {
    const u = String(url);
    if (u.includes('/storage/v1/object/')) return { ok: true, json: async () => ({}) };
    if (opts.method === 'POST' && u.includes('crm_system_status')) { guardado = JSON.parse(opts.body)[0]; return { ok: true }; }
    if (u.includes('crm_system_status') && u.includes('mastin-link-nicolas')) return { ok: true, json: async () => [{ detail: { hash: hashClave(clave), activo: true } }] };
    if (u.includes('crm_system_status') && u.includes('mastin-docs')) return { ok: true, json: async () => [{ detail: docs }] };
    if (u.includes('crm_system_status')) return { ok: true, json: async () => [] };
    if (u.includes('contabilium_comprobantes')) return { ok: true, json: async () => [{ id: 9, numero: '0003-00001782', fecha: '2026-11-02', cliente: 'PABLO ANDRES VIVES', cliente_id: 5, tc: 1560 }, { id: 8, numero: '0003-00001780', fecha: '2026-11-01', cliente: 'YA EN LP', cliente_id: 6, tc: 1560 }] };
    if (u.includes('contabilium_items')) return { ok: true, json: async () => fc1782.items.map((it) => ({ ...it, comprobante_id: 9 })) };
    if (u.includes('contabilium_clientes')) return { ok: true, json: async () => [{ id: 5, cuit: '20292247444' }] };
    if (u.includes('tipo_cambio') && u.includes('fuente=eq.BNA_DIVISA')) return { ok: true, json: async () => [{ fecha: '2026-11-02', compra: '1530', venta: '1545.5' }] };
    return { ok: true, json: async () => [] };
  };
  const env = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' };
  const respuesta = () => { const r = { headers: {}, setHeader(k, v) { r.headers[k] = v; }, status(c) { r.code = c; return r; }, json(b) { r.body = b; return r; }, send(b) { r.bytes = b; return r; } }; return r; };
  const lista = respuesta();
  await mastinPublicHandler({ method: 'GET', query: { mastin: 'lp-facturas' }, headers: { 'x-mastin-key': clave } }, lista, env, http, () => Date.parse('2026-11-05T12:00:00Z'));
  assert.equal(lista.code, 200);
  assert.deepEqual(lista.body.facturas.map((f) => f.numero), ['0003-00001782']);
  assert.equal(lista.body.siguiente, '0002-00001211');
  const armar = respuesta();
  await mastinPublicHandler({ method: 'POST', query: { mastin: 'lp-armar' }, headers: { 'x-mastin-key': clave }, body: { facturas: ['9'], numero: '0002-00001211', pu: { '0003-00001782|SP-618': 3.95 } } }, armar, env, http, () => Date.parse('2026-11-05T12:00:00Z'));
  assert.equal(armar.code, 200);
  assert.equal(armar.body.control.bloques[0].filas.find((x) => x.codigo === 'SP-618').pu, 'DIF');
  assert.equal(armar.body.doc.bloques[0].tc, 1545.5); // 9/12: dólar divisa BNA del 02/11, no el 1.560 de Contabilium
  assert.equal(armar.body.doc.bloques[0].tcDivisaTexto, 'Divisa BNA del 02/11');
  assert.equal(armar.body.control.bloques[0].filas.find((x) => x.codigo === 'SP-618').tc, 'OK');
  const pdf = respuesta();
  await mastinPublicHandler({ method: 'POST', query: { mastin: 'lp-pdf' }, headers: { 'x-mastin-key': clave }, body: { facturas: ['9'], numero: '0002-00001211', guardar: true } }, pdf, env, http, () => Date.parse('2026-11-05T12:00:00Z'));
  assert.equal(pdf.code, 200);
  assert.equal(pdf.headers['Content-Type'], 'application/pdf');
  assert.equal(guardado.detail.lps[0].numero, '0002-00001211');
  const repetida = respuesta();
  await mastinPublicHandler({ method: 'POST', query: { mastin: 'lp-pdf' }, headers: { 'x-mastin-key': clave }, body: { facturas: ['9'], numero: '0002-00001210', guardar: true } }, repetida, env, http, () => Date.parse('2026-11-05T12:00:00Z'));
  assert.equal(repetida.code, 409);
});

// 9/12 (noche): seguimiento arriba del calendario.
import { seguimiento } from '../src/mastin-calendario.mjs';
test('seguimiento: atrasado, hoy y lo que viene en la cadena de MAS TIN', () => {
  const hoy = '2026-12-15';
  const pedidos = [
    { id: 'a', numero: 1, cliente_nombre: 'UNO', estado: 'para-facturar', created_at: '2026-12-09T15:00:00Z', vendedor_nombre: 'Juan' },
    { id: 'b', numero: 2, cliente_nombre: 'DOS', estado: 'facturado', factura_numero: '0003-00001900', created_at: '2026-12-13T15:00:00Z', entrega_fecha: '2026-12-16' },
    { id: 'c', numero: 3, cliente_nombre: 'TRES', estado: 'facturado', created_at: '2026-12-10T15:00:00Z', entrega_fecha: '2026-12-12' },
    { id: 'v', numero: 4, cliente_nombre: 'VIEJO', estado: 'para-facturar', created_at: '2026-11-20T15:00:00Z' },
  ];
  const remitos = [
    { pedido_id: 'c', numero: '0002-00001461', cliente: 'TRES', estado: 'sale', fecha_estimada: '2026-12-11', fecha: '2026-12-10' },
  ];
  const facturas = [{ id: 1, numero: '0003-00001880', fecha: '2026-12-07', cliente: 'X' }, { id: 2, numero: '0003-00001900', fecha: '2026-12-13', cliente: 'DOS' }];
  const s = seguimiento({ pedidos, remitos, facturas, lps: [], hoy });
  const textos = (l) => l.map((x) => x.texto).join(' | ');
  assert.match(textos(s.atrasado), /Falta facturar: pedido #1/);
  assert.match(textos(s.atrasado), /Lo necesitaba el 12\/12 y no salió: pedido #3/);
  assert.match(textos(s.atrasado), /Tenía que salir el 11\/12/);
  assert.match(textos(s.atrasado), /0003-00001880 sin LP/);
  assert.doesNotMatch(textos(s.atrasado), /VIEJO/); // antes de que MAS TIN estuviera en la app
  assert.match(textos(s.hoy), /Falta el remito: pedido #2/);
  assert.match(textos(s.hoy), /1 factura para la LP/);
  assert.match(textos(s.viene), /Lo necesita el 16\/12: pedido #2/);
});
