// 9/12: dibuja en PDF el remito y la LP de MAS TIN (datos de src/mastin-docs.mjs). A4 vertical, Helvetica.
// Dos formas:
//  - 'completo' (por defecto desde el 10/12): copia fiel del documento real, ver más abajo (remitoReal / lpReal).
//  - 'preimpreso' (9/12, por si vuelve un talonario impreso): la imprenta ya imprimió el encabezado (logo, POLIOCHO, letra, número) y el CAI al pie.
//    El PDF lleva SOLO los datos, en el blanco del medio: deja libre ~22 % de arriba y ~6 % de abajo. Se imprime sobre
//    la hoja del talonario. `ajuste` { x, y } en mm corre todo si la impresora no cae justo.
import { PDFDocument, StandardFonts, rgb, degrees, setCharacterSqueeze } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { LOGO_PNG, IMPRENTA_LP_PNG, IMPRENTA_REMITO_PNG, CARLITO_REGULAR, CARLITO_BOLD } from './mastin-docs-assets.mjs';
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
async function remitoViejo(doc, { logo, talonario = null, modo = 'preimpreso', copia = 'ORIGINAL' } = {}) {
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
async function lpViejo(doc, { logo, talonario = null, modo = 'preimpreso', copia = 'ORIGINAL' } = {}) {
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

// ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// 10/12 (Felipe: «tienen que ser idénticos a los documentos actuales»): la imprenta ya no manda talonarios; el remito y
// la LP salen ENTEROS de la computadora. Esta es la copia fiel de los dos documentos reales (remito 0002-00001412 y
// LP 0002-00001203): mismas posiciones, letras (Arial → Helvetica, Calibri → Carlito, mismas medidas), logo y bloque de
// la imprenta recortados del escaneo, código de barras AFIP (Interleaved 2 de 5) y el pie con CAI, numeración,
// fecha de impresión y vencimiento. Cada medida está en píxeles del escaneo a 200 ppp (1642 × 2324) y se pasa a la
// hoja A4; así se corrige mirando el escaneo.

const KX = ANCHO / 1642;
const KY = ALTO / 2324;
const PX = (x) => x * KX;
const PY = (y) => ALTO - y * KY;
const CAP_HELV = 0.718;
const NEGRO_DOC = rgb(0.08, 0.08, 0.08);
const MESES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];
const MES_CORTO = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const b64 = (s) => (typeof Buffer !== 'undefined' ? Uint8Array.from(Buffer.from(s, 'base64')) : Uint8Array.from(atob(s), (c) => c.charCodeAt(0)));

// Código de barras de los comprobantes con CAI (RG AFIP 1702): CUIT + punto de venta + tipo + CAI + vencimiento
// AAAAMMDD + dígito verificador (módulo 10: impares × 3 + pares). LP 1203 → …20270716 0; remito 1412 → …20270708 5.
export function digitoVerificador(numeros = '') {
  let impares = 0; let pares = 0;
  for (let i = 0; i < numeros.length; i++) { const d = Number(numeros[i]) || 0; if (i % 2 === 0) impares += d; else pares += d; }
  return String((10 - ((impares * 3 + pares) % 10)) % 10);
}
export function codigoBarrasCai({ cuit = '30718361865', puntoVenta = '0002', tipo = '91', cai = '', vence = '' } = {}) {
  const v = String(vence || '').replace(/\D/g, '');
  const aaaammdd = /^\d{4}-\d{2}-\d{2}/.test(vence) ? v.slice(0, 8) : v.length === 8 ? `${v.slice(4, 8)}${v.slice(2, 4)}${v.slice(0, 2)}` : '';
  const base = `${String(cuit).replace(/\D/g, '')}${String(puntoVenta).padStart(4, '0').slice(-4)}${String(tipo).padStart(2, '0')}${String(cai).replace(/\D/g, '')}${aaaammdd}`;
  if (!/^\d{39}$/.test(base)) return '';
  return base + digitoVerificador(base);
}
const ITF = ['00110', '10001', '01001', '11000', '00101', '10100', '01100', '00011', '10010', '01010'];
/** Barras de Interleaved 2 de 5: [{ barra, ancho }] en módulos (angosta 1, ancha 3). */
export function barrasItf(numeros = '') {
  const s = numeros.length % 2 ? `0${numeros}` : numeros;
  const out = [[1, 1], [0, 1], [1, 1], [0, 1]];
  for (let i = 0; i < s.length; i += 2) {
    const a = ITF[Number(s[i])]; const b = ITF[Number(s[i + 1])];
    for (let k = 0; k < 5; k++) { out.push([1, a[k] === '1' ? 3 : 1]); out.push([0, b[k] === '1' ? 3 : 1]); }
  }
  out.push([1, 3], [0, 1], [1, 1]);
  return out.map(([barra, ancho]) => ({ barra: !!barra, ancho }));
}

const fechaLargaDoc = (iso) => { const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso || ''); };
/** '07/2026' → 'JULIO 2026' (como lo imprime la imprenta). */
export function mesImpresion(t = '') {
  const m = String(t || '').match(/^(\d{1,2})\/(\d{4})$/) || String(t || '').match(/^(\d{4})-(\d{2})/);
  if (!m) return String(t || '').toUpperCase();
  const [mes, anio] = m[0].includes('-') ? [Number(m[2]), m[1]] : [Number(m[1]), m[2]];
  return MESES[mes - 1] ? `${MESES[mes - 1]} ${anio}` : String(t).toUpperCase();
}
const partesNumero = (n = '') => { const m = String(n || '').match(/^(\d{1,4})-(\d{1,8})$/); return m ? [m[1].padStart(4, '0'), m[2].padStart(8, '0')] : ['0002', '']; };
// Números como los imprime la planilla: LP en formato argentino, VPS del remito en formato de EE. UU. ($5,454,225.00).
const ar = (n, dec = 2) => (n == null ? '' : Number(n).toLocaleString('es-AR', { minimumFractionDigits: dec, maximumFractionDigits: dec }));
const kgDoc = (n) => Number(n || 0).toLocaleString('es-AR', { maximumFractionDigits: 2 });
const us = (n) => (n == null ? '' : `$${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const diaMes = (corta = '') => { const m = String(corta).match(/^(\d{2})\/(\d{2})/); return m ? `${Number(m[1])}-${MES_CORTO[Number(m[2]) - 1] || ''}` : String(corta || ''); };
const fechaCuatro = (corta = '') => { const m = String(corta).match(/^(\d{2})\/(\d{2})\/(\d{2})$/); return m ? `${m[1]}/${m[2]}/20${m[3]}` : String(corta || ''); };
const IVA_CORTO = { 'Responsable Inscripto': 'RI', Monotributo: 'MO', 'Consumidor Final': 'CF', Exento: 'EX' };
// Cómo se escribe cada producto en el papel (planilla de remitos y LP): código y descripción corta.
const PAPEL = { ISOPMTAM: { codigo: 'ISO PM TAM', desc: 'ISO PM' }, 'SP-618': { codigo: 'SP-618', desc: '618 SP' } };
export const codigoPapel = (codigo = '') => PAPEL[codigo]?.codigo || codigo;
export function descripcionPapel(codigo = '', descripcion = '') {
  if (PAPEL[codigo]) return PAPEL[codigo].desc;
  return String(descripcion || codigo).replace(/\s*\(.*\)\s*/g, ' ').replace(/^(Poliol|Isocianato|Iso)\s+/i, '').trim();
}

async function hojaReal() {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const f = { h: await pdf.embedFont(StandardFonts.Helvetica), hb: await pdf.embedFont(StandardFonts.HelveticaBold), hi: await pdf.embedFont(StandardFonts.HelveticaOblique) };
  try { f.c = await pdf.embedFont(b64(CARLITO_REGULAR), { subset: true }); f.cb = await pdf.embedFont(b64(CARLITO_BOLD), { subset: true }); } catch { f.c = f.h; f.cb = f.hb; }
  const img = { logo: await pdf.embedPng(b64(LOGO_PNG)), impLp: await pdf.embedPng(b64(IMPRENTA_LP_PNG)), impRemito: await pdf.embedPng(b64(IMPRENTA_REMITO_PNG)) };
  /** Tamaño de letra para que `ref` mida `ancho` píxeles del escaneo. */
  const tam = (font, ref, ancho) => (ancho * KX) / f[font].widthOfTextAtSize(ref, 1);
  const pagina = () => {
    const page = pdf.addPage([ANCHO, ALTO]);
    /** Texto en píxeles del escaneo: x, y = línea de base. sq = apretado horizontal (%). */
    const t = (texto, x, y, { font = 'h', size = 10, sq = 100, al = 'l', color = NEGRO_DOC, rot = 0, max = 0 } = {}) => {
      let s = String(texto ?? '');
      if (!s) return 0;
      const fo = f[font];
      const ancho = (x2) => fo.widthOfTextAtSize(x2, size) * (sq / 100);
      if (max) while (s.length > 1 && ancho(s) > max * KX) s = s.slice(0, -1);
      const w = ancho(s);
      const x0 = PX(x) - (al === 'r' ? w : al === 'c' ? w / 2 : 0);
      if (sq !== 100) page.pushOperators(setCharacterSqueeze(sq));
      page.drawText(s, { x: x0, y: PY(y), size, font: fo, color, ...(rot ? { rotate: degrees(rot) } : {}) });
      if (sq !== 100) page.pushOperators(setCharacterSqueeze(100));
      return w / KX; // ancho en píxeles del escaneo
    };
    /** Texto angosto: alto de mayúscula y ancho medidos en el escaneo. */
    const angosto = (texto, x, y, cap, ancho, opts = {}) => {
      const font = opts.font || 'h';
      const size = (cap * KY) / CAP_HELV;
      const natural = f[font].widthOfTextAtSize(String(texto), size);
      return t(texto, x, y, { ...opts, font, size, sq: Math.min(100, Math.round(((ancho * KX) / natural) * 1000) / 10) });
    };
    const linea = (x1, y1, x2, y2, grosor = 2) => page.drawLine({ start: { x: PX(x1), y: PY(y1) }, end: { x: PX(x2), y: PY(y2) }, thickness: grosor * KX, color: NEGRO_DOC });
    const caja = (x1, y1, x2, y2, grosor = 2, fondo = null) => page.drawRectangle({ x: PX(x1), y: PY(y2), width: (x2 - x1) * KX, height: (y2 - y1) * KY, borderColor: NEGRO_DOC, borderWidth: grosor * KX, ...(fondo ? { color: fondo } : {}) });
    const imagen = (im, x1, y1, x2, y2) => page.drawImage(im, { x: PX(x1), y: PY(y2), width: (x2 - x1) * KX, height: (y2 - y1) * KY });
    const barras = (numeros, x1, y1, x2, y2, yDigitos, sizeDigitos) => {
      if (!numeros) return;
      const lista = barrasItf(numeros);
      const total = lista.reduce((s, b) => s + b.ancho, 0);
      const mod = ((x2 - x1) * KX) / total;
      let x = PX(x1);
      for (const b of lista) { if (b.barra) page.drawRectangle({ x, y: PY(y2), width: b.ancho * mod, height: (y2 - y1) * KY, color: rgb(0, 0, 0) }); x += b.ancho * mod; }
      const paso = (x2 - x1) / numeros.length;
      for (let i = 0; i < numeros.length; i++) t(numeros[i], x1 + paso * (i + 0.5), yDigitos, { size: sizeDigitos, al: 'c' });
    };
    return { page, t, angosto, linea, caja, imagen, barras };
  };
  return { pdf, f, img, tam, pagina };
}

/** Bloque del emisor (logo, domicilio e IVA), igual en los dos documentos; `dy` = cuánto más abajo está (remito). */
function emisor(p, img, tam, dy) {
  p.imagen(img.logo, 100, 93.3 + dy, 696.7, 266.7 + dy);
  const s = tam('h', 'Av. Jorge Newbery 4555', 347);
  p.t('Av. Jorge Newbery 4555', 131 - (dy ? 3 : 0), 355 + dy, { size: s });
  p.t('Lote 51 7600 Mar del Plata', 131 - (dy ? 3 : 0), 391 + dy, { size: s });
  p.t('Buenos Aires', 131 - (dy ? 3 : 0), 427 + dy, { size: s });
  p.angosto('IVA RESPONSABLE INSCRIPTO', 131 - (dy ? 3 : 0), 460 + dy, 17, 284);
}

function copiasDe(opciones = {}) {
  if (Array.isArray(opciones.copias) && opciones.copias.length) return opciones.copias;
  if (opciones.copia && opciones.copias !== 'todas') return [opciones.copia];
  return ['ORIGINAL', 'DUPLICADO'];
}

/** Remito R (código 91) igual al de papel. Una hoja por copia (ORIGINAL y DUPLICADO). */
async function remitoReal(doc = {}, opciones = {}) {
  const tal = opciones.talonario || {};
  const H = await hojaReal();
  const { tam, img } = H;
  const [pv, nro] = partesNumero(doc.numero);
  const [, desde] = partesNumero(tal.desde); const [, hasta] = partesNumero(tal.hasta);
  const codigo = codigoBarrasCai({ puntoVenta: pv, tipo: '91', cai: tal.cai, vence: tal.vence });
  const sz = {
    num: tam('h', '0002-00001412', 269), fecha: tam('h', '18/11/26', 313), cuit: tam('h', 'CUIT:30718361865', 270),
    rot: tam('cb', 'Condicion de Venta', 212), valor: tam('h', 'ALDASORO MARCELO', 261), dato: tam('h', 'C.U.I.T.', 71),
    cuitCli: tam('hb', '20206489600', 147), venta: tam('c', 'Cuenta corriente', 197), renglon: tam('c', 'ISO PM TAM', 97),
    vps: tam('cb', '$5,454,225.00', 126), leyenda: tam('cb', 'FACTURA POR CUENTA Y ORDEN DE MAS-TIN CUIT 30-54921610-9.-', 737),
  };
  const [ciudad, provincia] = (() => { const u = String(doc.ubicacion || ''); const i = u.lastIndexOf(', '); return i > 0 ? [u.slice(0, i), u.slice(i + 2)] : [u, '']; })();
  for (const copia of copiasDe(opciones)) {
    const p = H.pagina();
    emisor(p, img, tam, 78);
    // Letra R con su código.
    p.caja(820, 177, 903, 283, 2);
    p.t('R', 862, 252, { size: (57 * KY) / CAP_HELV, sq: 68, al: 'c' });
    p.angosto('Cód. Nº 91', 862, 275, 13, 70, { al: 'c' });
    p.t('Documento No Valido Como Factura', 948, 196, { size: tam('h', 'Documento No Valido Como Factura', 426) });
    p.t('REMITO', 944, 250, { font: 'cb', size: tam('cb', 'REMITO', 132) });
    p.t('Nº', 944, 307, { font: 'hb', size: sz.num });
    p.t(`${pv}-${nro}`, 1000, 310, { size: sz.num });
    p.t(doc.fecha || '', 1545, 398, { size: sz.fecha, al: 'r' });
    p.t(`CUIT:${EMISOR_CUIT}`, 1561, 467, { size: sz.cuit, al: 'r' });
    p.t('Ingresos Brutos:', 1130, 500, { size: sz.cuit }); p.t(EMISOR_CUIT, 1563, 500, { size: sz.cuit, al: 'r' });
    p.t('Inicio de Actividades:', 1122, 533, { size: sz.cuit }); p.t('01/2024', 1560, 533, { size: sz.cuit, al: 'r' });
    // Cliente.
    p.t('Razón social', 37, 640, { font: 'cb', size: sz.rot }); p.t(doc.razon, 263, 643, { size: sz.valor, max: 1100 });
    p.t('Domicilio', 37, 721, { font: 'cb', size: sz.rot }); p.t(doc.domicilio, 263, 726, { size: sz.valor, max: 430 });
    p.t('CP', 700, 724, { size: sz.valor }); p.t(doc.cp, 745, 724, { size: sz.valor, max: 200 });
    p.t('Tel:', 963, 727, { size: sz.dato }); p.t(doc.telefono, 1010, 727, { size: sz.dato, max: 600 });
    p.t('Ubicación', 37, 783, { font: 'cb', size: sz.rot }); p.t(ciudad, 263, 788, { size: sz.valor, max: 280 }); p.t(provincia, 552, 789, { size: sz.valor, max: 400 });
    p.t('C.U.I.T.', 963, 825, { size: sz.dato }); p.t(String(doc.cuit || '').replace(/\D/g, ''), 1146, 828, { font: 'hb', size: sz.cuitCli });
    p.t('Condicion de Venta', 36, 901, { font: 'cb', size: sz.rot }); p.t(doc.condicionVenta, 375, 903, { font: 'c', size: sz.venta, max: 560 });
    p.t('Condición de IVA:', 963, 908, { size: sz.dato }); p.t(IVA_CORTO[doc.condicionIva] || doc.condicionIva, 1146, 908, { size: sz.dato * 1.1 });
    // Renglones.
    p.t('Cantidad', 36, 1032, { font: 'cb', size: sz.rot }); p.t('Codigo', 320, 1032, { font: 'cb', size: sz.rot }); p.t('Descripcion', 772, 1035, { font: 'cb', size: sz.rot });
    (doc.renglones || []).slice(0, 9).forEach((r, i) => {
      const y = 1108 + i * 72;
      p.t(kgDoc(r.cantidad), 249, y, { font: 'c', size: sz.renglon, al: 'r' });
      p.t(codigoPapel(r.codigo), 331, y, { font: 'c', size: sz.renglon, al: 'c' });
      p.t(descripcionPapel(r.codigo, r.descripcion), 555, y + 1, { font: 'c', size: sz.renglon, max: 1000 });
    });
    p.angosto('ORIGINAL BLANCO - DUPLICADO BLANCO', 89, 1877, 15, 315, { rot: 90 });
    p.t('Recibí Conforme', 758, 1876, { font: 'cb', size: tam('cb', 'Recibí Conforme', 182) });
    p.linea(760, 1886, 1622, 1886, 2.5);
    p.t('Cantidad Total:', 31, 1947, { font: 'cb', size: sz.rot });
    const anchoTotal = p.t(kgDoc(doc.cantidadTotal), 258, 1948, { size: sz.valor });
    if (doc.parcial) p.t('(entrega parcial)', 258 + anchoTotal + 14, 1948, { size: sz.dato });
    p.t('VPS:', 31, 1985, { font: 'cb', size: sz.rot });
    const anchoVps = p.t(us(doc.vps), 271, 1989, { font: 'cb', size: sz.vps });
    const xTr = Math.max(410, 271 + anchoVps + 13);
    const anchoTr = p.t('Transporte:', xTr, 1988, { font: 'cb', size: tam('cb', 'Transporte:', 127) });
    p.t(doc.transporte, xTr + anchoTr + 10, 1990, { size: sz.valor, max: 1600 - xTr - anchoTr });
    p.t(doc.leyenda || 'FACTURA POR CUENTA Y ORDEN DE MAS-TIN CUIT 30-54921610-9.-', 31, 2101, { font: 'cb', size: sz.leyenda });
    // Pie de la imprenta.
    p.linea(92, 2218, 1590, 2218, 4);
    p.imagen(img.impRemito, 86.7, 2222.7, 481.3, 2292);
    p.barras(codigo, 497, 2226, 950, 2284, 2293, 5.2);
    p.angosto(`del ${pv} - ${desde} al ${hasta}`, 975, 2252, 15, 245);
    p.angosto(`CAI: ${tal.cai || ''}`, 1240, 2252, 19, 187);
    const anchoFi = p.angosto('FECHA DE IMPRESION:', 975, 2280, 15, 173);
    p.angosto(mesImpresion(tal.impreso), 975 + anchoFi + 8, 2280, 12, 71, { font: 'hb' });
    const anchoVto = p.angosto('FECHA DE VTO:', 1243, 2280, 17, 130);
    p.angosto(fechaLargaDoc(tal.vence), 1243 + anchoVto, 2281, 19, 102, { font: 'hb' });
    p.t(copia, 1492, 2245, { font: 'hb', size: tam('hb', 'DUPLICADO', 81) });
  }
  return H.pdf.save();
}

const EMISOR_CUIT = '30718361865';

/** Cuenta de venta y líquido producto A (código 60) igual a la de papel. Una hoja por copia. */
async function lpReal(doc = {}, opciones = {}) {
  const tal = opciones.talonario || {};
  const H = await hojaReal();
  const { tam, img } = H;
  const [pv, nro] = partesNumero(doc.numero);
  const [, desde] = partesNumero(tal.desde); const [, hasta] = partesNumero(tal.hasta);
  const codigo = codigoBarrasCai({ puntoVenta: pv, tipo: '60', cai: tal.cai, vence: tal.vence });
  const para = doc.para || {};
  const sz = {
    cab: tam('h', 'CUIT:30718361865', 270), rot: tam('cb', 'Condicion de IVA', 189), valor: tam('h', 'MAS-TIN S.A.', 167),
    dato: tam('c', 'R.Inscripto', 127), th: tam('cb', 'Importe Neto Total', 153), fila: tam('c', 'DON RUBEN S. R. L.', 153),
    totTit: tam('c', 'Total de ventas', 164), totUsd: tam('c', 'USD 3.494,00', 106), totArs: tam('cb', '5.607.870,00', 117),
    totRot: tam('cb', 'SUBTOTAL:', 120), mon: tam('cb', 'U$S', 35),
  };
  const COL = [25, 255, 403, 541, 689, 764, 931, 1116, 1284, 1437, 1612];
  const TIT = ['CLIENTE', 'CUIT', 'Fecha Fc LP', 'Descrip', 'Cantidad', 'Precio vta', 'Importe vta', 'Comision', 'P.U.Liq Prod.', 'Importe Neto Total'];
  const usd = (n) => (n == null ? '' : `USD ${ar(n)}`);
  // Filas de la tabla: renglones de cada factura y su fila «En pesos».
  const filas = [];
  for (const b of doc.bloques || []) {
    for (const x of b.filas || []) filas.push({ tipo: 'r', b, x });
    filas.push({ tipo: 'p', b });
  }
  const ALTO_FILA = 36; const TOPE_TABLA = 1155; const PISO_TABLA = 1880;
  const entran = Math.floor((PISO_TABLA - TOPE_TABLA) / ALTO_FILA);
  for (const copia of copiasDe(opciones)) {
    const p = H.pagina();
    emisor(p, img, tam, 0);
    p.caja(831, 92, 928, 218, 3);
    p.t('A', 879.5, 178, { font: 'hb', size: (45 * KY) / CAP_HELV, al: 'c' });
    p.angosto('Código:60', 880, 247, 13, 84, { al: 'c' });
    p.linea(880, 268, 880, 475, 4);
    p.t('CUENTA DE VENTA Y LIQUIDO PRODUCTO', 988, 137, { font: 'hb', size: tam('hb', 'CUENTA DE VENTA Y LIQUIDO PRODUCTO', 605) });
    p.t(`Nº ${pv}-${nro}`, 988, 205, { size: tam('h', 'Nº 0002-00001203', 358) });
    p.angosto('Fecha', 1090, 327, 27, 87);
    p.t(doc.fecha || '', 1600, 343, { size: tam('h', '30/11/26', 320), al: 'r' });
    p.t(`CUIT:${EMISOR_CUIT}`, 1563, 391, { size: sz.cab, al: 'r' });
    p.t(`Ingresos Brutos:${EMISOR_CUIT}`, 1542, 424, { size: sz.cab, al: 'r' });
    p.t('Inicio de Actividades:01/2024', 1514, 457, { size: sz.cab, al: 'r' });
    // Destinatario (MAS-TIN).
    p.t('Señores', 32, 592, { font: 'cb', size: sz.rot }); p.t(para.razon || 'MAS-TIN S.A.', 261, 592, { size: sz.valor });
    p.t('Domicilio', 32, 674, { font: 'cb', size: sz.rot }); p.t([para.domicilio, para.localidad].filter(Boolean).join(', '), 261, 674, { size: sz.valor });
    p.t('Localidad', 32, 736, { font: 'cb', size: sz.rot }); p.t(para.provincia || '', 261, 736, { size: sz.valor });
    p.t('Condicion de IVA', 32, 843, { font: 'cb', size: sz.rot }); p.t(String(para.iva || 'R.Inscripto').replace(/\.\s+/, '.'), 411, 843, { font: 'c', size: sz.dato });
    p.t('C.U.I.T.', 937, 843, { font: 'c', size: sz.dato }); p.t(cuitGuiones(para.cuit || '30549216109'), 1290, 843, { font: 'c', size: sz.dato });
    p.t('Condicion de Venta', 32, 893, { font: 'cb', size: sz.rot }); p.t('I.B N', 937, 893, { font: 'c', size: sz.dato });
    p.t('Vencimiento', 32, 990, { font: 'cb', size: sz.rot }); p.t(fechaCuatro(doc.fecha), 291, 987, { font: 'c', size: tam('c', '30/11/2026', 106) });
    // Encabezado de la tabla.
    p.caja(25, 1088, 1612, 1118, 2);
    for (let i = 1; i < COL.length - 1; i++) p.linea(COL[i], 1088, COL[i], 1118, 2);
    TIT.forEach((x, i) => p.t(x, (COL[i] + COL[i + 1]) / 2, 1108, { font: 'cb', size: sz.th, al: 'c' }));
    // Filas.
    const visibles = filas.slice(0, entran);
    const fondo = TOPE_TABLA + ALTO_FILA * Math.max(visibles.length, 1) + 4;
    visibles.forEach((r, i) => {
      const y0 = TOPE_TABLA + i * ALTO_FILA; const y = y0 + 30;
      if (r.tipo === 'p') p.page.drawRectangle({ x: PX(25), y: PY(y0 + ALTO_FILA + 4), width: (1612 - 25) * KX, height: (ALTO_FILA + 4) * KY, color: rgb(0.92, 0.92, 0.92) });
      if (i > 0) p.linea(25, y0, 1612, y0, visibles[i - 1].tipo === 'p' || r.tipo === 'p' ? 3 : 1.2);
      const o = { font: 'c', size: sz.fila };
      if (r.tipo === 'r') {
        const x = r.x;
        p.t(r.b.cliente, 33, y, { ...o, max: 250 });
        p.t(String(r.b.cuit || '').replace(/\D/g, ''), 288, y, o);
        p.t(diaMes(x.fecha || r.b.fecha), 535, y, { ...o, al: 'r' });
        p.t(codigoPapel(x.codigo), 547, y, { ...o, max: 140 });
        p.t(kgDoc(x.cantidad), 758, y, { ...o, al: 'r' });
        p.t(usd(x.precio), 919, y, { ...o, al: 'r' });
        p.t(usd(x.venta), 1104, y, { ...o, al: 'r' });
        p.t(usd(x.comision), 1273, y, { ...o, al: 'r' });
        p.t(x.rendicion == null ? 'sin precio' : usd(x.rendicion), 1397, y, { ...o, al: 'r' });
        p.t(usd(x.neto), 1598, y, { ...o, al: 'r' });
      } else {
        const b = r.b;
        p.t('En pesos', 33, y, o); p.t('t.c', 262, y, o);
        if (b.tc) {
          p.t('$', 553, y, o); p.t(ar(b.tc), 678, y, { ...o, al: 'r' });
          p.t('$', 943, y, o); p.t(ar(b.ventaArs), 1104, y, { ...o, al: 'r' });
          p.t('$', 1128, y, o); p.t(ar(b.comisionArs), 1273, y, { ...o, al: 'r' });
          p.t('$', 1448, y, o); p.t(ar(b.netoArs), 1598, y, { ...o, al: 'r' });
        }
      }
    });
    p.caja(25, TOPE_TABLA - 2, 1612, fondo, 3);
    if (filas.length > visibles.length) p.t('No entran todos los renglones en una hoja: armá dos LP.', 33, fondo + 40, { font: 'cb', size: sz.fila, color: ROJO });
    // Totales.
    const T = doc.totales || {};
    const v = (grupo, mon, campo) => T?.[grupo]?.[mon]?.[campo];
    p.t('Total de ventas', 772, 1933, { font: 'c', size: sz.totTit });
    p.t('Comision', 1125, 1933, { font: 'c', size: sz.totTit });
    p.t('Ventas Netas', 1445, 1933, { font: 'c', size: sz.totTit });
    const filasTot = [['SUBTOTAL:', 'sub', 1973, 2015], ['I.V.A. 21%', 'iva', 2054, 2096], ['TOTAL U$S:', 'total', 2135, 2177]];
    filasTot.forEach(([rot, campo, yU, yP], i) => {
      p.linea(765, yU - 28, 1615, yU - 28, 2);
      p.t(rot, 35, yP - 2, { font: 'cb', size: sz.totRot });
      p.t('U$S', 698, yU, { font: 'cb', size: sz.mon });
      p.t('Pesos', 698, yP, { font: 'c', size: tam('c', 'Pesos', 50) });
      [['venta', 920, 779], ['comision', 1274, 1130], ['neto', 1601, 1452]].forEach(([g, xr, xs]) => {
        p.t(usd(v(g, 'usd', campo)), xr, yU, { font: 'c', size: sz.totUsd, al: 'r' });
        const pesos = v(g, 'ars', campo);
        if (pesos) { p.t('$', xs, yP, { font: 'cb', size: sz.totArs }); p.t(ar(pesos), xr, yP, { font: 'cb', size: sz.totArs, al: 'r' }); }
      });
      if (i === 0) p.linea(765, 1945, 1615, 1945, 2);
    });
    p.angosto('Original - Duplicado', 69, 1900, 14, 155, { font: 'hi', rot: 90 });
    // Pie de la imprenta.
    const anchoNum = p.t('NUMERACION :', 96, 2213, { size: tam('h', 'NUMERACION :', 104) });
    p.t(`${pv} DEL ${desde} AL ${hasta}`, 96 + anchoNum + 13, 2213, { size: tam('h', '0002 DEL 00001101 AL 00001350', 256) });
    p.imagen(img.impLp, 90.7, 2218.7, 408, 2266.7);
    p.barras(codigo, 519, 2200, 1012, 2250, 2259, 4.6);
    const sPie = tam('h', 'Fecha de Vencimiento:', 192);
    p.t('Fecha de Imp :', 1052, 2220, { size: sPie }); p.t('C.A.I.:', 1052, 2238, { size: sPie }); p.t('Fecha de Vencimiento:', 1052, 2256, { size: sPie });
    p.t(mesImpresion(tal.impreso), 1252, 2222, { size: tam('h', 'JULIO 2026', 116) });
    p.t(tal.cai || '', 1252, 2240, { size: tam('h', '52295219506755', 143) });
    p.t(fechaLargaDoc(tal.vence), 1252, 2258, { size: tam('h', '52295219506755', 143) });
    p.t(copia, 1460, 2220, { font: 'hb', size: tam('hb', 'ORIGINAL', 97) });
  }
  return H.pdf.save();
}
const cuitGuiones = (c) => { const d = String(c || '').replace(/\D/g, ''); return d.length === 11 ? `${d.slice(0, 2)}-${d.slice(2, 10)}-${d.slice(10)}` : String(c || ''); };

/**
 * Remito de MAS TIN. modo 'completo' (por defecto desde el 10/12) = copia fiel del documento real, una hoja ORIGINAL y
 * otra DUPLICADO (opciones.copia = una sola); 'preimpreso' = solo los datos para imprimir sobre un talonario viejo.
 */
export async function remitoPdf(doc, opciones = {}) {
  return (opciones.modo || 'completo') === 'preimpreso' ? remitoViejo(doc, opciones) : remitoReal(doc, opciones);
}
/** Cuenta de venta y líquido producto de MAS TIN (mismos modos que el remito). */
export async function lpPdf(doc, opciones = {}) {
  return (opciones.modo || 'completo') === 'preimpreso' ? lpViejo(doc, opciones) : lpReal(doc, opciones);
}

// ── 11/12 (Felipe): remito ANULADO ───────────────────────────────────────────────────────────────────────────────────
// «Que aparezca en grande la leyenda ANULADO» (como el 0002-00001450 de MATCH POINT, anulado a mano). Se estampa sobre
// el PDF guardado: «ANULADO» rojo, semitransparente, en diagonal y en TODAS las hojas, más una línea chica abajo con la
// fecha y el motivo. Una foto (JPG o PNG) se pasa a una hoja de PDF y se estampa igual. El original no se toca.

const ROJO_ANULADO = rgb(0.84, 0.07, 0.11);
const winAnsi = (t) => String(t ?? '').replace(/[^\x20-\x7e\u00a0-\u00ff\u2026\u2013\u2014]/g, '');

function sellarHoja(page, bold, regular, leyenda = '') {
  const { width, height } = page.getSize();
  const angulo = Math.atan2(height, width);
  const diagonal = Math.hypot(width, height);
  const texto = 'ANULADO';
  const size = Math.min((diagonal * 0.72) / bold.widthOfTextAtSize(texto, 1), height * 0.5);
  const w = bold.widthOfTextAtSize(texto, size);
  const capa = size * 0.72; // alto de las mayúsculas
  const cx = width / 2;
  const cy = height / 2;
  const cos = Math.cos(angulo);
  const sin = Math.sin(angulo);
  page.drawText(texto, {
    x: cx - (w / 2) * cos + (capa / 2) * sin,
    y: cy - (w / 2) * sin - (capa / 2) * cos,
    size, font: bold, color: ROJO_ANULADO, opacity: 0.32, rotate: degrees((angulo * 180) / Math.PI),
  });
  if (leyenda) {
    const s = Math.max(7, Math.min(10, width / 70));
    let linea = winAnsi(leyenda);
    while (linea.length > 4 && regular.widthOfTextAtSize(linea, s) > width - 40) linea = `${linea.slice(0, -2)}…`;
    page.drawRectangle({ x: 14, y: 10, width: width - 28, height: s + 8, color: rgb(1, 1, 1), opacity: 0.85 });
    page.drawText(linea, { x: 20, y: 14, size: s, font: regular, color: ROJO_ANULADO });
  }
}

/**
 * PDF con el sello ANULADO. bytes: el archivo guardado (PDF, JPG o PNG; un WEBP se pasa antes a PNG en el navegador).
 * leyenda: «Anulado el 11/12/2026 por felipe: datos mal cargados». Devuelve los bytes del PDF nuevo.
 */
export async function estamparAnulado(bytes, { mime = 'application/pdf', leyenda = '' } = {}) {
  const tipo = String(mime || '').toLowerCase();
  let pdf;
  if (tipo === 'application/pdf') {
    pdf = await PDFDocument.load(bytes, { ignoreEncryption: true });
  } else if (tipo === 'image/jpeg' || tipo === 'image/jpg' || tipo === 'image/png') {
    pdf = await PDFDocument.create();
    const img = tipo === 'image/png' ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
    const apaisada = img.width > img.height;
    const [pw, ph] = apaisada ? [ALTO, ANCHO] : [ANCHO, ALTO];
    const page = pdf.addPage([pw, ph]);
    const escala = Math.min((pw - 36) / img.width, (ph - 56) / img.height);
    const w = img.width * escala;
    const h = img.height * escala;
    page.drawImage(img, { x: (pw - w) / 2, y: (ph - h) / 2 + 10, width: w, height: h });
  } else {
    throw new Error('Solo se puede sellar un PDF o una foto JPG/PNG.');
  }
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const paginas = pdf.getPages();
  if (!paginas.length) throw new Error('El PDF no tiene hojas.');
  for (const page of paginas) sellarHoja(page, bold, regular, leyenda);
  return pdf.save();
}

/** Hoja sola «ANULADO» (cuando el archivo no se puede sellar): número, cliente y motivo. */
export async function hojaAnulado({ numero = '', cliente = '', leyenda = '' } = {}) {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([ANCHO, ALTO]);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  page.drawText(winAnsi(`Remito ${numero || 's/n'}`), { x: 48, y: ALTO - 80, size: 22, font: bold, color: NEGRO });
  if (cliente) page.drawText(winAnsi(cliente).slice(0, 70), { x: 48, y: ALTO - 108, size: 13, font: regular, color: GRIS });
  page.drawText('Por cuenta y orden de MAS-TIN S.A.', { x: 48, y: ALTO - 130, size: 10, font: regular, color: GRIS });
  sellarHoja(page, bold, regular, leyenda);
  return pdf.save();
}
