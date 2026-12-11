// 11/12 (Felipe): los recibos de sueldo llegan por mail a administración (o a David), se suben solos a la app, cada persona los
// firma con el dedo en su Perfil y quedan en la app y en un Drive de la empresa. Lógica pura (sin red): leer de cada página
// del PDF el CUIL de la persona, el período y el tipo, y armar un recibo por persona. NUNCA se leen ni guardan importes.

export const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

const digits = (value) => String(value ?? '').replace(/\D/g, '');

/** CUIL de una PERSONA (20, 23, 24 o 27) con dígito verificador correcto. Los CUIT de empresa (30, 33, 34) no cuentan. */
export function cuilValido(value) {
  const d = digits(value);
  if (d.length !== 11 || !/^(20|23|24|27)/.test(d)) return false;
  const pesos = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const suma = pesos.reduce((acc, p, i) => acc + p * Number(d[i]), 0);
  let dv = 11 - (suma % 11);
  if (dv === 11) dv = 0;
  if (dv === 10) dv = 9;
  return dv === Number(d[10]);
}

/** CUILs de personas que aparecen en el texto (con o sin guiones, puntos o espacios), sin repetir, en orden. */
export function cuilsEnTexto(texto = '') {
  const vistos = [];
  const re = /\b(\d{2})[\s.\-/]?(\d{8}|\d{2}[.\s]?\d{3}[.\s]?\d{3})[\s.\-/]?(\d)\b/g;
  let m;
  while ((m = re.exec(String(texto)))) {
    const cuil = digits(m[1] + m[2] + m[3]);
    if (cuilValido(cuil) && !vistos.includes(cuil)) vistos.push(cuil);
  }
  return vistos;
}

/** «AAAA-MM» del período liquidado: «Período: 11/2026», «Noviembre 2026», «NOV-2026», «2026-11». Vacío si no lo encuentra. */
export function periodoDeTexto(texto = '') {
  const t = String(texto).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const conEtiqueta = t.match(/(?:periodo|mes)(?:\s+(?:liquidado|abonado|de\s+liquidacion))?\s*[:.-]?\s*(\d{1,2})\s*[/-]\s*(\d{4})/);
  if (conEtiqueta) return armar(conEtiqueta[2], conEtiqueta[1]);
  for (let i = 0; i < 12; i++) {
    const nombre = MESES[i];
    const re = new RegExp(`\\b(?:${nombre}|${nombre.slice(0, 3)})\\b[\\s/.-]*(?:de\\s+)?(\\d{4})`);
    const m = t.match(re);
    if (m) return armar(m[1], i + 1);
  }
  const iso = t.match(/\b(20\d{2})-(0[1-9]|1[0-2])\b/);
  if (iso) return armar(iso[1], iso[2]);
  return '';
}

function armar(anio, mes) {
  const y = Number(anio); const mm = Number(mes);
  if (!(y >= 2000 && y <= 2100 && mm >= 1 && mm <= 12)) return '';
  return `${y}-${String(mm).padStart(2, '0')}`;
}

/** mensual, sac (aguinaldo), vacaciones o final (liquidación final). */
export function tipoDeTexto(texto = '') {
  const t = String(texto).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (/liquidacion\s+final|indemnizacion|preaviso/.test(t)) return 'final';
  if (/aguinaldo|\bs\.?\s?a\.?\s?c\.?\b|sueldo\s+anual\s+complementario/.test(t) && !/\bhaberes?\s+mensual/.test(t)) return 'sac';
  if (/recibo\s+de\s+vacaciones|liquidacion\s+de\s+vacaciones/.test(t)) return 'vacaciones';
  return 'mensual';
}

/**
 * Arma un recibo por persona con las páginas de un PDF.
 * paginas = [texto de cada página]; legajos = [{ id, cuil, email, nombre_completo, estado }].
 * Páginas seguidas con el mismo CUIL (original y duplicado) van juntas; una página sin CUIL se pega a la anterior.
 * Devuelve { recibos: [{ legajoId, periodo, tipo, paginas }], sinLegajo: [{ cuilFinal, paginas }], sinCuil: [índices], sinPeriodo }.
 */
export function planRecibos(paginas = [], legajos = [], { periodoPorDefecto = '' } = {}) {
  const porCuil = new Map();
  for (const l of legajos) { const c = digits(l.cuil); if (c.length === 11) porCuil.set(c, l); }
  const grupos = [];
  const sinCuil = [];
  paginas.forEach((texto, i) => {
    // De todos los CUIL de la hoja, el de una persona con legajo manda (la hoja puede traer el del empleador u otro).
    const cuils = cuilsEnTexto(texto);
    const cuil = cuils.find((c) => porCuil.has(c)) || cuils[0] || '';
    const anterior = grupos[grupos.length - 1];
    if (!cuil) {
      if (anterior) anterior.paginas.push(i); else sinCuil.push(i);
      return;
    }
    if (anterior && anterior.cuil === cuil) { anterior.paginas.push(i); anterior.textos.push(texto); return; }
    grupos.push({ cuil, paginas: [i], textos: [texto] });
  });
  const recibos = []; const sinLegajo = []; let sinPeriodo = 0;
  for (const g of grupos) {
    const legajo = porCuil.get(g.cuil);
    const todo = g.textos.join('\n');
    if (!legajo) { sinLegajo.push({ cuilFinal: g.cuil.slice(-3), paginas: g.paginas }); continue; }
    const periodo = periodoDeTexto(todo) || periodoPorDefecto;
    if (!periodo) { sinPeriodo += 1; continue; }
    recibos.push({ legajoId: legajo.id, periodo, tipo: tipoDeTexto(todo), paginas: g.paginas });
  }
  return { recibos, sinLegajo, sinCuil, sinPeriodo };
}

/** Ruta del archivo en el depósito privado: «AAAA-MM/<legajo>-<tipo>.pdf» (la versión firmada termina en «-firmado.pdf»). */
export const rutaRecibo = ({ periodo, legajoId, tipo }) => `${periodo}/${String(legajoId).replace(/[^\w-]/g, '_')}-${tipo}.pdf`;
export const rutaFirmado = (ruta) => String(ruta).replace(/\.pdf$/i, '') + '-firmado.pdf';

export const TIPO_LABEL = { mensual: 'Sueldo', sac: 'Aguinaldo', vacaciones: 'Vacaciones', final: 'Liquidación final' };

/** «Noviembre 2026» */
export function periodoLabel(periodo = '') {
  const [y, m] = String(periodo).split('-');
  const nombre = MESES[Number(m) - 1];
  return nombre ? `${nombre[0].toUpperCase()}${nombre.slice(1)} ${y}` : String(periodo);
}

/** Nombre del archivo en Drive: «2026-11 · Pérez Juan · Sueldo (firmado).pdf». */
export function nombreDrive({ periodo, nombre = '', tipo = 'mensual', firmado = false }) {
  const limpio = String(nombre).replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim() || 'Sin nombre';
  return `${periodo} · ${limpio} · ${TIPO_LABEL[tipo] || tipo}${firmado ? ' (firmado)' : ''}.pdf`;
}
