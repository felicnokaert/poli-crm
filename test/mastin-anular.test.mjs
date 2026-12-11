// 11/12 (Felipe): remitos de MAS TIN anulados (src/mastin-anular.mjs y lo que los usa).
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { anuladoInfo, cambiosAnulacion, contarRemitos, esRemitoAnulado, faltaMigracion, filtrarRemitos, marcaAnulado, mesesRemitos, sistemasVisibles, textoAnulado, validarAnuladoAMano, validarMotivo } from '../src/mastin-anular.mjs';
import { marcasDeRemitos, numerosUsados, pendientesDeRemito, proximoNumero } from '../src/mastin-docs.mjs';
import { filasFacturas } from '../src/mastin-facturas-view.mjs';
import { eventosCalendario, seguimiento } from '../src/mastin-calendario.mjs';
import { paraMastin } from '../lib/mastin-remitos.mjs';
import { mailMastin, pedidoEnvio, mastinMailOp } from '../lib/mastin-mail.mjs';
import { estamparAnulado, hojaAnulado } from '../src/mastin-docs-pdf.mjs';

const vivo = { id: 'a', numero: '0002-00001449', fecha: '2026-12-02', cliente: 'INGER', sistemas: '220 SP-618\nPedido #7\nFactura 0003-00001880', estado: 'pendiente', pedido_id: 'p7', pdf_path: 'generados/remito-1449.pdf' };
const anuladoBase = { id: 'b', numero: '0002-00001450', fecha: '2026-12-02', cliente: 'MATCH POINT GROUP SA', sistemas: '250 ISO\nPedido #8\nFactura 0003-00001881', estado: 'anulado', anulado_at: '2026-12-11T15:00:00Z', anulado_por: 'felipe@grupopoliplast.com.ar', anulado_motivo: 'Datos mal cargados', pedido_id: 'p8', pdf_path: 'anulados/remito-1450.pdf', pdf_original_path: 'generados/remito-1450.pdf' };

test('motivo obligatorio y marca de respaldo sin la migración', () => {
  assert.ok(validarMotivo('').error);
  assert.ok(validarMotivo(' ab ').error);
  assert.equal(validarMotivo('  Datos   mal cargados ').motivo, 'Datos mal cargados');
  const { completo, respaldo } = cambiosAnulacion(vivo, { motivo: 'Datos mal cargados', por: 'felipe@grupopoliplast.com.ar', at: '2026-12-11T15:00:00Z', pdfPath: 'anulados/x.pdf' });
  assert.equal(completo.estado, 'anulado');
  assert.equal(completo.pdf_path, 'anulados/x.pdf');
  assert.equal(completo.pdf_original_path, 'generados/remito-1449.pdf');
  assert.equal(respaldo.estado, undefined, 'sin la migración el estado no se toca');
  const fila = { ...vivo, ...respaldo };
  assert.ok(esRemitoAnulado(fila));
  const info = anuladoInfo(fila);
  assert.equal(info.motivo, 'Datos mal cargados');
  assert.equal(info.por, 'felipe');
  assert.equal(info.original, 'generados/remito-1449.pdf');
  assert.equal(sistemasVisibles(fila), vivo.sistemas);
  assert.match(textoAnulado(info), /Anulado el 11\/12\/2026 por felipe: Datos mal cargados/);
  assert.ok(!esRemitoAnulado(vivo));
  assert.ok(esRemitoAnulado(anuladoBase));
  assert.ok(marcaAnulado({ motivo: 'a · b' }).startsWith('ANULADO · a - b'));
  assert.ok(faltaMigracion({ message: 'new row for relation "mastin_remitos" violates check constraint "mastin_remitos_estado_check"' }));
  assert.ok(faltaMigracion({ message: "Could not find the 'anulado_at' column of 'mastin_remitos'" }));
  assert.ok(!faltaMigracion({ message: 'JWT expired' }));
});

test('un remito anulado deja su pedido y su factura sin remito, pero el número queda usado', () => {
  const remitos = [vivo, anuladoBase];
  const m = marcasDeRemitos(remitos);
  assert.ok(m.pedidos.has('p7'));
  assert.ok(!m.pedidos.has('p8'));
  assert.ok(!m.facturas.has('0003-00001881'));
  const pedidos = [{ id: 'p8', numero: 8, estado: 'facturado', cliente_nombre: 'MATCH POINT', created_at: '2026-12-01T12:00:00Z' }];
  assert.equal(pendientesDeRemito(pedidos, [], remitos).length, 1, 'el pedido vuelve a la lista para armar el remito nuevo');
  const usados = numerosUsados('remito', { docs: {}, remitos });
  assert.ok(usados.includes('0002-00001450'));
  assert.equal(proximoNumero({ desde: '0002-00001101', hasta: '0002-00001600' }, usados), '0002-00001451');
});

test('Facturas 0003: el remito anulado no cuenta y se informa', () => {
  const facturas = [{ id: 'f1', numero: '0003-00001881', fecha: '2026-12-02', cliente: 'MATCH POINT', vendedor: '' }];
  const [fila] = filasFacturas({ facturas, remitos: [anuladoBase] });
  assert.equal(fila.remito, 'falta');
  assert.deepEqual(fila.remitoAnulados, ['0002-00001450']);
  const [conNuevo] = filasFacturas({ facturas, remitos: [anuladoBase, { ...vivo, numero: '0002-00001451', sistemas: 'Factura 0003-00001881' }] });
  assert.equal(conNuevo.remito, 'hecho');
  assert.deepEqual(conNuevo.remitoNumeros, ['0002-00001451']);
});

test('calendario y seguimiento: el anulado se ve como anulado y no se espera que salga', () => {
  const ev = eventosCalendario({ remitos: [anuladoBase] }).get('2026-12-02');
  assert.match(ev[0].texto, /ANULADO/);
  const s = seguimiento({ remitos: [{ ...anuladoBase, fecha: '2026-12-08' }], hoy: '2026-12-20' });
  assert.equal(s.atrasado.length, 0);
});

test('filtros de la lista: estado, mes y cliente o número', () => {
  const rows = [vivo, anuladoBase, { ...vivo, id: 'c', numero: '0002-00001440', fecha: '2026-11-20', estado: 'salio', cliente: 'OTRO' }, { ...vivo, id: 'd', archivado: true }];
  assert.deepEqual(contarRemitos(rows), { abiertos: 1, salieron: 1, anulados: 1, archivados: 1, todos: 4 });
  assert.equal(filtrarRemitos(rows, { filtro: 'anulados' })[0].id, 'b');
  assert.equal(filtrarRemitos(rows, { filtro: 'todos', texto: '1450' })[0].id, 'b');
  assert.equal(filtrarRemitos(rows, { filtro: 'todos', texto: 'match point' })[0].id, 'b');
  assert.equal(filtrarRemitos(rows, { filtro: 'todos', mes: '2026-11' }).length, 1);
  assert.deepEqual(mesesRemitos(rows).map((m) => m.clave), ['2026-12', '2026-11']);
});

test('anular uno hecho a mano: número obligatorio y que no esté en la lista', () => {
  assert.ok(validarAnuladoAMano({ numero: '1450' }).error);
  assert.ok(validarAnuladoAMano({ numero: '0002-00001450' }, { usados: ['0002-00001450'] }).error);
  const { fila, motivo } = validarAnuladoAMano({ numero: '0002-00001450', fecha: '2026-12-02', cliente: ' MATCH POINT ' });
  assert.equal(fila.cliente, 'MATCH POINT');
  assert.equal(motivo, 'Hecho a mano y anulado');
});

test('Abigail lo ve como ANULADO, sin la marca interna', () => {
  const v = paraMastin(anuladoBase);
  assert.equal(v.estado, 'anulado');
  assert.equal(v.anulado.motivo, 'Datos mal cargados');
  const respaldo = { ...vivo, sistemas: `${marcaAnulado({ motivo: 'Mal', por: 'x', original: 'generados/a.pdf' })}\n${vivo.sistemas}` };
  const r = paraMastin(respaldo);
  assert.equal(r.estado, 'anulado');
  assert.ok(!/ANULADO|original/.test(r.sistemas));
});

test('el PDF queda sellado ANULADO en todas las hojas (y una foto también)', async () => {
  const doc = await PDFDocument.create();
  doc.addPage([595, 842]); doc.addPage([842, 595]);
  const sellado = await estamparAnulado(await doc.save(), { leyenda: 'Anulado el 11/12/2026: ñandú 🙂' });
  const back = await PDFDocument.load(sellado);
  assert.equal(back.getPageCount(), 2);
  const hoja = await hojaAnulado({ numero: '0002-00001450', cliente: 'MATCH POINT' });
  assert.equal((await PDFDocument.load(hoja)).getPageCount(), 1);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAAA2iEnWAAAAEklEQVR4nGP4z8DAwMDAwMDAAAA0AAH8x4n5AAAAAElFTkSuQmCC', 'base64');
  const deFoto = await estamparAnulado(png, { mime: 'image/png', leyenda: 'x' });
  assert.equal((await PDFDocument.load(deFoto)).getPageCount(), 1);
  await assert.rejects(estamparAnulado(new Uint8Array([1, 2]), { mime: 'text/plain' }));
});

test('aviso de anulación por mail al mismo destinatario', async () => {
  const { subject, html } = mailMastin({ tipo: 'remito', numero: '0002-00001450', anulado: { motivo: 'Datos <mal>' } });
  assert.match(subject, /^ANULADO/);
  assert.match(html, /Datos &lt;mal&gt;/);
  const pdf = Buffer.from('%PDF-1.4 x').toString('base64');
  assert.deepEqual(pedidoEnvio({ tipo: 'remito', numero: '0002-00001450', pdf, anulado: { motivo: 'm' } }).anulado, { motivo: 'm' });
  assert.equal(pedidoEnvio({ tipo: 'lp', numero: '0002-00001450', pdf, anulado: { motivo: 'm' } }).anulado, null);
  // Sin Gmail configurado frena antes de mandar, pero después de elegir el destinatario.
  const guardado = [];
  const store = {
    select: async (q) => (q.startsWith('crm_system_status') ? [{ detail: { remito: ['otro@mas-tin.com.ar'], envios: [{ tipo: 'remito', numero: '0002-00001450', a: ['abigail@mas-tin.com.ar'] }] } }] : [{ id: 'b' }]),
    upsert: async (...a) => guardado.push(a),
  };
  const r = await mastinMailOp('mandar', { tipo: 'remito', numero: '0002-00001450', pdf, anulado: { motivo: 'm' } }, { caller: { email: 'felipe@grupopoliplast.com.ar' }, store, isAdmin: () => true, environment: {} });
  assert.equal(r.status, 503);
});
