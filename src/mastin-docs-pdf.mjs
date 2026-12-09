// 9/12: dibuja en PDF el remito y la LP de MAS TIN (datos de src/mastin-docs.mjs). A4 vertical, Helvetica.
// Dos formas (Felipe, 9/12, con fotos de los formularios):
//  - 'preimpreso' (por defecto): la imprenta ya imprimió el encabezado (logo, POLIOCHO, letra, número) y el CAI al pie.
//    El PDF lleva SOLO los datos, en el blanco del medio: deja libre ~22 % de arriba y ~6 % de abajo. Se imprime sobre
//    la hoja del talonario. `ajuste` { x, y } en mm corre todo si la impresora no cae justo.
//  - 'completo': hoja entera para mandar por mail, con encabezado y el CAI escrito como texto (sin imagen).
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { caiTexto } from './mastin-docs.mjs';

const NEGRO = rgb(0.1, 0.1, 0.1);
const GRIS = rgb(0.45, 0.45, 0.45);
const LINEA = rgb(0.75, 0.75, 0.75);
const ROJO = rgb(0.82, 0.1, 0.13);
const ANCHO = 595.28;
const ALTO = 841.89;
// Lo que ocupa lo impreso por la imprenta (fotos del 9/12).
export const MARGEN_ARRIBA = 0.22;
export const MARGEN_ABAJO = 0.06;
export const TOPE_PREIMPRESO = Math.floor(ALTO * (1 - MARGEN_ARRIBA)) - 6; // primer renglón de datos
export const PISO_PREIMPRESO = Math.ceil(ALTO * MARGEN_ABAJO) + 6; // nada por debajo de esto
const MM = 72 / 25.4;
const num = (n, dec = 2) => (n == null ? '—' : Number(n).toLocaleString('es-AR', { minimumFractionDigits: dec, maximumFractionDigits: dec }));
const kg = (n) => Number(n || 0).toLocaleString('es-AR', { maximumFractionDigits: 2 });

async function base({ logo, ajuste } = {}) {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([ANCHO, ALTO]);
  const f = await pdf.embedFont(StandardFonts.Helvetica);
  const b = await pdf.embedFont(StandardFonts.HelveticaBold);
  const dx = (Number(ajuste?.x) || 0) * MM;
  const dy = -(Number(ajuste?.y) || 0) * MM; // + mm = más abajo en la hoja
  const minY = { v: ALTO };
  const t = (texto, x, y, { size = 9, bold = false, color = NEGRO, right = false, center = false, max = 0 } = {}) => {
    const font = bold ? b : f;
    let s = String(texto ?? '');
    if (max) while (s.length > 1 && font.widthOfTextAtSize(s, size) > max) s = s.slice(0, -2) + '…';
    const w = font.widthOfTextAtSize(s, size);
    minY.v = Math.min(minY.v, y);
    page.drawText(s, { x: (right ? x - w : center ? x - w / 2 : x) + dx, y: y + dy, size, font, color });
  };
  const linea = (x1, y1, x2, y2, grosor = 0.7, color = LINEA) => page.drawLine({ start: { x: x1 + dx, y: y1 + dy }, end: { x: x2 + dx, y: y2 + dy }, thickness: grosor, color });
  const caja = (x, y, w, h) => page.drawRectangle({ x: x + dx, y: y + dy, width: w, height: h, borderColor: LINEA, borderWidth: 0.7 });
  return { pdf, page, t, linea, caja, logo, minY };
}

async function encabezado(c, { letra, codigo, titulo, numero, fecha, nota }) {
  const { pdf, page, t, caja, linea, logo } = c;
  let conLogo = false;
  if (logo?.bytes) {
    try {
      const img = logo.type === 'jpg' ? await pdf.embedJpg(logo.bytes) : await pdf.embedPng(logo.bytes);
      const h = 34; const w = (img.width / img.height) * h;
      page.drawImage(img, { x: 40, y: 780, width: w, height: h });
      conLogo = true;
    } catch { /* sin logo */ }
  }
  if (!conLogo) t('Grupo Poliplast', 40, 795, { size: 14, bold: true, color: ROJO });
  t('POLIOCHO ARG S.A.', 40, 765, { size: 10, bold: true });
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
  t('CUIT: 30718361865 · IIBB: 30718361865 · Inicio de actividades: 01/2024', 555, 734, { size: 7, right: true, color: GRIS });
  linea(40, 724, 555, 724, 1);
}

function pie(c, talonario, copia) {
  const texto = caiTexto(talonario || {});
  c.t(texto || 'Falta cargar el CAI del talonario.', 40, 30, { size: 7.5, color: texto ? GRIS : ROJO, max: 470 });
  c.t(copia, 555, 16, { size: 8, bold: true, right: true, color: GRIS });
}

/**
 * Remito R, código 91, talonario 0002. opciones: { modo: 'preimpreso'|'completo', talonario, logo, copia }.
 * Devuelve los bytes del PDF.
 */
export async function remitoPdf(doc, { logo, talonario = null, modo = 'preimpreso', copia = 'ORIGINAL' } = {}) {
  const completo = modo === 'completo';
  const c = await base({ logo: completo ? logo : null, ajuste: completo ? null : talonario?.ajuste });
  const { t, linea, caja } = c;
  let y;
  if (completo) {
    await encabezado(c, { letra: 'R', codigo: '91', titulo: 'REMITO', numero: doc.numero, fecha: doc.fecha, nota: 'Documento no válido como factura' });
    y = 706;
  } else {
    y = TOPE_PREIMPRESO;
    t(`Fecha: ${doc.fecha || ''}`, 555, y, { size: 10, bold: true, right: true });
    if (doc.pedido) t(`Pedido MAS TIN #${doc.pedido}`, 40, y, { size: 8, color: GRIS });
    y -= 22;
  }
  const campo = (rotulo, valor, x, w) => { t(rotulo, x, y, { size: 7, color: GRIS }); t(valor || '—', x, y - 11, { size: 9.5, bold: rotulo === 'Razón social', max: w || 160 }); if (w) linea(x, y - 15, x + w, y - 15, 0.4); };
  campo('Razón social', doc.razon, 40, 330); campo('C.U.I.T.', doc.cuit, 390, 165);
  y -= 30; campo('Domicilio', doc.domicilio, 40, 330); campo('Condición de IVA', doc.condicionIva, 390, 165);
  y -= 30; campo('Ubicación', doc.ubicacion, 40, 230); campo('CP', doc.cp, 280, 90); campo('Teléfono', doc.telefono, 390, 165);
  y -= 30; campo('Condición de venta', doc.condicionVenta, 40, 230); campo('Factura', doc.factura, 280, 90); campo('Transporte', doc.transporte, 390, 165);
  y -= 40;
  const filas = Math.max(doc.renglones.length, completo ? 6 : 4);
  caja(40, y - 4 - 20 * filas, 515, 20 * filas + 20);
  t('Cantidad (kg)', 48, y + 4, { size: 8, bold: true }); t('Código', 150, y + 4, { size: 8, bold: true }); t('Descripción', 260, y + 4, { size: 8, bold: true });
  linea(40, y - 4, 555, y - 4);
  for (const r of doc.renglones) {
    y -= 20;
    t(kg(r.cantidad), 48, y + 2, { size: 10 }); t(r.codigo, 150, y + 2, { size: 10 }); t(r.descripcion, 260, y + 2, { size: 10, max: 290 });
  }
  y -= 20 * Math.max(0, filas - doc.renglones.length) + 26;
  t(`Cantidad total: ${kg(doc.cantidadTotal)} kg`, 48, y, { size: 10, bold: true });
  t(`VPS: ${doc.vps == null ? '—' : `$ ${num(doc.vps)}`}`, 555, y, { size: 10, bold: true, right: true });
  y -= 20; t(doc.leyenda, 48, y, { size: 9, bold: true });
  y -= 50; linea(330, y, 555, y, 0.6, NEGRO); t('Recibí conforme (firma, aclaración y DNI)', 442, y - 11, { size: 8, center: true, color: GRIS });
  if (completo) pie(c, talonario, copia);
  return c.pdf.save();
}

/** Cuenta de venta y líquido producto (A, código 60), con el formato de la planilla LP de Juan Manuel. */
export async function lpPdf(doc, { logo, talonario = null, modo = 'preimpreso', copia = 'ORIGINAL' } = {}) {
  const completo = modo === 'completo';
  const c = await base({ logo: completo ? logo : null, ajuste: completo ? null : talonario?.ajuste });
  const { t, linea } = c;
  const piso = completo ? 60 : PISO_PREIMPRESO;
  let y;
  if (completo) {
    await encabezado(c, { letra: 'A', codigo: '60', titulo: 'CUENTA DE VENTA Y LÍQUIDO PRODUCTO', numero: doc.numero, fecha: doc.fecha });
    y = 706;
  } else {
    y = TOPE_PREIMPRESO;
    t(`Fecha: ${doc.fecha || ''}`, 555, y, { size: 10, bold: true, right: true });
    y -= 18;
  }
  t('Señores', 40, y, { size: 7, color: GRIS }); t(doc.para.razon, 100, y, { size: 10, bold: true });
  t('C.U.I.T. 30-54921610-9', 555, y, { size: 8.5, right: true });
  y -= 12; t('Domicilio', 40, y, { size: 7, color: GRIS }); t(`${doc.para.domicilio}, ${doc.para.localidad}`, 100, y, { size: 8.5 });
  y -= 12; t('Localidad', 40, y, { size: 7, color: GRIS }); t(doc.para.provincia, 100, y, { size: 8.5 });
  t('Condición de IVA: R. Inscripto · Condición de venta: cuenta corriente', 555, y, { size: 8, right: true });
  y -= 12; t('Vencimiento', 40, y, { size: 7, color: GRIS }); t(doc.fecha || '', 100, y, { size: 8.5 });
  y -= 18;
  // Columnas de la planilla: CLIENTE · CUIT · Fecha Fc · Descrip · Cantidad · Precio vta · Importe vta · Comisión · P.U. Liq · Importe neto.
  const C = { cli: 40, cuit: 146, fec: 196, des: 228, can: 322, pv: 352, iv: 408, com: 464, pu: 500, net: 555 };
  const head = () => {
    t('Cliente', C.cli, y, { size: 7, bold: true }); t('CUIT', C.cuit, y, { size: 7, bold: true }); t('Fecha Fc', C.fec, y, { size: 7, bold: true });
    t('Descrip', C.des, y, { size: 7, bold: true }); t('Cant.', C.can, y, { size: 7, bold: true, right: true }); t('P. vta', C.pv, y, { size: 6.5, bold: true, right: true });
    t('Importe vta U$S', C.iv, y, { size: 6.5, bold: true, right: true }); t('Comisión U$S', C.com, y, { size: 6.5, bold: true, right: true });
    t('P.U. Liq.', C.pu, y, { size: 6.5, bold: true, right: true }); t('Imp. neto U$S', C.net, y, { size: 6.5, bold: true, right: true });
    linea(40, y - 4, 555, y - 4);
  };
  head();
  const totalesAlto = 92;
  let cortado = false;
  for (const blq of doc.bloques) {
    if (y - 14 * (blq.filas.length + 1) - 8 < piso + totalesAlto) { cortado = true; break; }
    for (const f of blq.filas) {
      y -= 13;
      t(blq.cliente, C.cli, y, { size: 7, max: 100 }); t(String(blq.cuit || '').replace(/\D/g, ''), C.cuit, y, { size: 7 }); t(f.fecha || blq.fecha, C.fec, y, { size: 7 });
      t(f.descripcion || f.codigo, C.des, y, { size: 7, max: 60 }); t(kg(f.cantidad), C.can, y, { size: 7.5, right: true });
      t(num(f.precio), C.pv, y, { size: 7.5, right: true }); t(num(f.venta), C.iv, y, { size: 7.5, right: true });
      t(f.comision == null ? '—' : num(f.comision), C.com, y, { size: 7.5, right: true });
      t(f.rendicion == null ? 's/precio' : num(f.rendicion), C.pu, y, { size: 7.5, right: true, color: f.rendicion == null ? ROJO : NEGRO });
      t(f.neto == null ? '—' : num(f.neto), C.net, y, { size: 7.5, right: true });
    }
    y -= 12;
    t('En pesos ($)', C.cli, y, { size: 7, color: GRIS }); t('t.c.', C.cuit, y, { size: 7, color: GRIS }); t(blq.tc ? num(blq.tc) : '—', C.fec, y, { size: 7 });
    if (blq.tc) { t(num(blq.ventaArs), C.iv, y, { size: 6.5, right: true }); t(num(blq.comisionArs), C.com, y, { size: 6.5, right: true }); t(num(blq.netoArs), C.net, y, { size: 6.5, right: true }); }
    linea(40, y - 5, 555, y - 5, 0.3);
  }
  if (cortado) t('No entran todos los clientes en una hoja: armá dos LP.', 40, y - 14, { size: 8, bold: true, color: ROJO });
  // Totales como la planilla: columnas Total de ventas · Comisión · Ventas netas; filas U$S / Pesos.
  y = Math.max(piso + totalesAlto - 14, Math.min(y - 26, 300));
  const T = doc.totales;
  t('Total de ventas', 300, y, { size: 8, bold: true, right: true }); t('Comisión', 430, y, { size: 8, bold: true, right: true }); t('Ventas netas', 555, y, { size: 8, bold: true, right: true });
  const fila = (rotulo, mon, campo, bold = false) => {
    y -= 12;
    if (rotulo) t(rotulo, 40, y, { size: 8, bold: true });
    t(mon, 170, y, { size: 7.5, color: GRIS });
    const f = (v) => (mon === 'U$S' ? `USD ${num(v)}` : `$ ${num(v)}`);
    const k = mon === 'U$S' ? 'usd' : 'ars';
    t(f(T.venta[k][campo]), 300, y, { size: 8, bold, right: true }); t(f(T.comision[k][campo]), 430, y, { size: 8, bold, right: true }); t(f(T.neto[k][campo]), 555, y, { size: 8, bold, right: true });
  };
  fila('', 'U$S', 'sub'); fila('SUBTOTAL', 'Pesos', 'sub');
  fila('', 'U$S', 'iva'); fila('I.V.A. 21 %', 'Pesos', 'iva');
  fila('', 'U$S', 'total', true); fila('TOTAL', 'Pesos', 'total', true);
  if (completo) pie(c, talonario, copia);
  return c.pdf.save();
}
