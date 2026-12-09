// 9/12: dibuja en PDF el remito y la LP de MAS TIN (datos de src/mastin-docs.mjs). A4 vertical, Helvetica.
// El CAI de la imprenta va abajo como imagen o como la primera hoja de un PDF (igual que una firma en el editor de PDF).
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

const NEGRO = rgb(0.1, 0.1, 0.1);
const GRIS = rgb(0.45, 0.45, 0.45);
const LINEA = rgb(0.75, 0.75, 0.75);
const ROJO = rgb(0.82, 0.1, 0.13);
const num = (n, dec = 2) => (n == null ? '—' : Number(n).toLocaleString('es-AR', { minimumFractionDigits: dec, maximumFractionDigits: dec }));
const kg = (n) => Number(n || 0).toLocaleString('es-AR', { maximumFractionDigits: 2 });

async function base({ logo } = {}) {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595.28, 841.89]);
  const f = await pdf.embedFont(StandardFonts.Helvetica);
  const b = await pdf.embedFont(StandardFonts.HelveticaBold);
  const t = (texto, x, y, { size = 9, bold = false, color = NEGRO, right = false, center = false } = {}) => {
    const font = bold ? b : f;
    const s = String(texto ?? '');
    const w = font.widthOfTextAtSize(s, size);
    page.drawText(s, { x: right ? x - w : center ? x - w / 2 : x, y, size, font, color });
  };
  const linea = (x1, y1, x2, y2, grosor = 0.7, color = LINEA) => page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: grosor, color });
  const caja = (x, y, w, h) => page.drawRectangle({ x, y, width: w, height: h, borderColor: LINEA, borderWidth: 0.7 });
  if (logo?.bytes) {
    try {
      const img = logo.type === 'jpg' ? await pdf.embedJpg(logo.bytes) : await pdf.embedPng(logo.bytes);
      const h = 34; const w = (img.width / img.height) * h;
      page.drawImage(img, { x: 40, y: 780, width: w, height: h });
    } catch { /* sin logo */ }
  } else t('Grupo Poliplast', 40, 795, { size: 14, bold: true, color: ROJO });
  return { pdf, page, t, linea, caja };
}

async function ponerCai(pdf, page, cai) {
  if (!cai?.bytes) return false;
  const x = 40; const y = 28; const maxW = 515; const maxH = 70;
  try {
    let w; let h; let dibujo;
    if (cai.type === 'pdf') {
      const [emb] = await pdf.embedPdf(cai.bytes, [0]);
      w = emb.width; h = emb.height; dibujo = (o) => page.drawPage(emb, o);
    } else {
      const img = cai.type === 'jpg' ? await pdf.embedJpg(cai.bytes) : await pdf.embedPng(cai.bytes);
      w = img.width; h = img.height; dibujo = (o) => page.drawImage(img, o);
    }
    const k = Math.min(maxW / w, maxH / h, 1);
    dibujo({ x, y, width: w * k, height: h * k });
    return true;
  } catch { return false; }
}

function encabezado(c, { letra, codigo, titulo, numero, fecha, nota }) {
  const { t, caja, linea } = c;
  t(`POLIOCHO ARG S.A.`, 40, 765, { size: 10, bold: true });
  t('Av. Jorge Newbery 4555 Lote 51', 40, 753, { size: 8, color: GRIS });
  t('7600 Mar del Plata, Buenos Aires', 40, 743, { size: 8, color: GRIS });
  t('IVA RESPONSABLE INSCRIPTO', 40, 733, { size: 8, color: GRIS });
  caja(276, 752, 44, 44);
  t(letra, 298, 767, { size: 24, bold: true, center: true });
  t(`Cód. ${codigo}`, 298, 742, { size: 7, center: true, color: GRIS });
  t(titulo, 555, 790, { size: 11, bold: true, right: true });
  if (nota) t(nota, 555, 778, { size: 7, right: true, color: GRIS });
  t(`N° ${numero || '0002-________'}`, 555, 762, { size: 12, bold: true, right: true });
  t(`Fecha: ${fecha || ''}`, 555, 748, { size: 9, right: true });
  t('CUIT: 30-71836186-5 · IIBB: 30718361865 · Inicio de actividades: 01/2024', 555, 734, { size: 7, right: true, color: GRIS });
  linea(40, 724, 555, 724, 1);
}

/** Remito R, código 91, talonario 0002. Devuelve los bytes del PDF. */
export async function remitoPdf(doc, { logo, cai, copia = 'ORIGINAL' } = {}) {
  const c = await base({ logo });
  const { pdf, page, t, linea, caja } = c;
  encabezado(c, { letra: 'R', codigo: '91', titulo: 'REMITO', numero: doc.numero, fecha: doc.fecha, nota: 'Documento no válido como factura' });
  let y = 706;
  const campo = (rotulo, valor, x, w) => { t(rotulo, x, y, { size: 7, color: GRIS }); t(valor || '—', x, y - 11, { size: 9.5, bold: rotulo === 'Razón social' }); if (w) linea(x, y - 15, x + w, y - 15, 0.4); };
  campo('Razón social', doc.razon, 40, 330); campo('C.U.I.T.', doc.cuit, 390, 165);
  y -= 30; campo('Domicilio', doc.domicilio, 40, 330); campo('Condición de IVA', doc.condicionIva, 390, 165);
  y -= 30; campo('Ubicación', doc.ubicacion, 40, 230); campo('CP', doc.cp, 280, 90); campo('Teléfono', doc.telefono, 390, 165);
  y -= 30; campo('Condición de venta', doc.condicionVenta, 40, 230); campo('Factura', doc.factura, 280, 90); campo('Transporte', doc.transporte, 390, 165);
  y -= 44;
  caja(40, y - 4 - 22 * Math.max(doc.renglones.length, 6), 515, 22 * Math.max(doc.renglones.length, 6) + 22);
  t('Cantidad (kg)', 48, y + 4, { size: 8, bold: true }); t('Código', 150, y + 4, { size: 8, bold: true }); t('Descripción', 260, y + 4, { size: 8, bold: true });
  linea(40, y - 4, 555, y - 4);
  for (const r of doc.renglones) {
    y -= 22;
    t(kg(r.cantidad), 48, y + 4, { size: 10 }); t(r.codigo, 150, y + 4, { size: 10 }); t(r.descripcion, 260, y + 4, { size: 10 });
  }
  y -= 22 * Math.max(0, 6 - doc.renglones.length) + 30;
  t(`Cantidad total: ${kg(doc.cantidadTotal)} kg`, 48, y, { size: 10, bold: true });
  t(`VPS: ${doc.vps == null ? '—' : `$ ${num(doc.vps)}`}`, 555, y, { size: 10, bold: true, right: true });
  y -= 22; t(doc.leyenda, 48, y, { size: 9, bold: true });
  y -= 60; linea(330, y, 555, y, 0.6, NEGRO); t('Recibí conforme (firma, aclaración y DNI)', 442, y - 11, { size: 8, center: true, color: GRIS });
  const conCai = await ponerCai(pdf, page, cai);
  if (!conCai) t('Acá va el CAI de la imprenta (cargalo con su vencimiento).', 40, 60, { size: 8, color: ROJO });
  t(copia, 555, 16, { size: 8, bold: true, right: true, color: GRIS });
  return pdf.save();
}

/** Cuenta de venta y líquido producto (A, código 60). */
export async function lpPdf(doc, { logo, cai, copia = 'ORIGINAL' } = {}) {
  const c = await base({ logo });
  const { pdf, page, t, linea } = c;
  encabezado(c, { letra: 'A', codigo: '60', titulo: 'CUENTA DE VENTA Y LÍQUIDO PRODUCTO', numero: doc.numero, fecha: doc.fecha });
  let y = 706;
  t('Señores', 40, y, { size: 7, color: GRIS }); t(doc.para.razon, 40, y - 11, { size: 10, bold: true });
  t(`${doc.para.domicilio}, ${doc.para.localidad}, ${doc.para.provincia}`, 40, y - 23, { size: 8.5 });
  t('C.U.I.T. 30-54921610-9 · R. Inscripto · Cuenta corriente', 555, y - 11, { size: 8.5, right: true });
  y -= 44;
  const cols = [[40, 'Fecha'], [78, 'Producto'], [200, 'Kg'], [260, 'Precio vta'], [320, 'Importe vta'], [390, 'Comisión'], [455, 'P.U. líq.'], [555, 'Neto']];
  const head = () => { for (const [x, h] of cols) t(h, x === 555 ? 555 : x, y, { size: 7.5, bold: true, right: x === 555 }); linea(40, y - 4, 555, y - 4); };
  head();
  for (const blq of doc.bloques) {
    y -= 16;
    if (y < 190) break;
    t(`${blq.cliente}  ·  CUIT ${blq.cuit}  ·  Factura ${blq.factura}`, 40, y, { size: 8.5, bold: true });
    for (const f of blq.filas) {
      y -= 13;
      t(f.fecha, 40, y, { size: 8 }); t(f.codigo, 78, y, { size: 8 }); t(kg(f.cantidad), 200, y, { size: 8 });
      t(`USD ${num(f.precio)}`, 260, y, { size: 8 }); t(`USD ${num(f.venta)}`, 320, y, { size: 8 });
      t(f.comision == null ? '—' : `USD ${num(f.comision)}`, 390, y, { size: 8 }); t(f.rendicion == null ? 'sin precio' : `USD ${num(f.rendicion)}`, 455, y, { size: 8, color: f.rendicion == null ? ROJO : NEGRO });
      t(f.neto == null ? '—' : `USD ${num(f.neto)}`, 555, y, { size: 8, right: true });
    }
    y -= 12;
    t(blq.tc ? `En pesos (t.c. $ ${num(blq.tc)}): venta $ ${num(blq.ventaArs)} · comisión $ ${num(blq.comisionArs)} · neto $ ${num(blq.netoArs)}` : 'Sin dólar de la factura: no se pasa a pesos', 78, y, { size: 7.5, color: GRIS });
    linea(40, y - 5, 555, y - 5, 0.3);
  }
  // Totales: tres columnas como en la LP de papel (Total de ventas · Comisión · Ventas netas).
  y = Math.min(y - 24, 250);
  const T = doc.totales;
  const bloque = (x, titulo, v) => {
    t(titulo, x, y, { size: 8.5, bold: true });
    t(`Subtotal  USD ${num(v.usd.sub)}   $ ${num(v.ars.sub)}`, x, y - 13, { size: 7.5 });
    t(`I.V.A. 21%  USD ${num(v.usd.iva)}   $ ${num(v.ars.iva)}`, x, y - 25, { size: 7.5 });
    t(`Total  USD ${num(v.usd.total)}`, x, y - 39, { size: 8.5, bold: true });
    t(`$ ${num(v.ars.total)}`, x, y - 51, { size: 8.5, bold: true });
  };
  bloque(40, 'Total de ventas', T.venta); bloque(215, 'Comisión', T.comision); bloque(390, 'Ventas netas (a MAS-TIN)', T.neto);
  const conCai = await ponerCai(pdf, page, cai);
  if (!conCai) t('Acá va el CAI de la imprenta (cargalo con su vencimiento).', 40, 60, { size: 8, color: ROJO });
  t(copia, 555, 16, { size: 8, bold: true, right: true, color: GRIS });
  return pdf.save();
}
