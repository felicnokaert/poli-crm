import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { textoPorPagina, separarPaginas, estamparFirma, adjuntosPdf, cleanConfig, runRecibosMail } from '../lib/rrhh-recibos-mail.mjs';
import { cuilValido, planRecibos } from '../src/rrhh-recibos.mjs';

const conDv = (base) => { for (let d = 0; d <= 9; d++) if (cuilValido(base + d)) return base + d; return ''; };
const A = conDv('2012345678');
const B = conDv('2733445566');
// PNG de 1x1 transparente
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

async function pdfDePrueba() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const linea of [`Recibo de haberes Periodo: 11/2026 CUIL ${A}`, `DUPLICADO Periodo: 11/2026 CUIL ${A}`, `Recibo de haberes Periodo: 11/2026 CUIL ${B}`]) {
    const p = doc.addPage([595, 842]);
    p.drawText(linea, { x: 40, y: 780, size: 11, font });
  }
  return doc.save();
}

test('lee el texto de cada hoja, separa por persona y estampa la firma', async () => {
  const bytes = await pdfDePrueba();
  const paginas = await textoPorPagina(bytes);
  assert.equal(paginas.length, 3);
  const plan = planRecibos(paginas, [{ id: 'L1', cuil: A }, { id: 'L2', cuil: B }]);
  assert.deepEqual(plan.recibos.map((r) => [r.legajoId, r.periodo, r.paginas.join(',')]), [['L1', '2026-11', '0,1'], ['L2', '2026-11', '2']]);
  const parte = await separarPaginas(bytes, plan.recibos[0].paginas);
  assert.equal((await PDFDocument.load(parte)).getPageCount(), 2);
  const firmado = await estamparFirma(parte, { firmaPng: PNG, aclaracion: 'Juan Pérez', now: Date.UTC(2026, 11, 11, 13) });
  const texto = await textoPorPagina(firmado);
  assert.match(texto[1], /Recibí conforme · 11\/12\/2026/);
  assert.match(texto[1], /Juan Pérez/);
});

test('adjuntos PDF anidados y configuración apagada de fábrica', async () => {
  const payload = { parts: [{ mimeType: 'text/plain' }, { parts: [{ filename: 'recibos nov.PDF', body: { attachmentId: 'x1' } }, { filename: 'logo.png', mimeType: 'image/png', body: { attachmentId: 'x2' } }] }] };
  assert.deepEqual(adjuntosPdf(payload), [{ id: 'x1', nombre: 'recibos nov.PDF' }]);
  const c = cleanConfig({ casillas: 'admin@grupopoliplast.com.ar, otro@gmail.com' });
  assert.equal(c.enabled, false);
  assert.deepEqual(c.casillas, ['admin@grupopoliplast.com.ar']);
  const http = async () => ({ ok: true, json: async () => [] });
  assert.deepEqual(await runRecibosMail({ environment: { SUPABASE_URL: 'https://x', SUPABASE_SERVICE_ROLE_KEY: 'k' }, http }), { ok: true, skipped: 'apagado' });
});
