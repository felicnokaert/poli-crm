// Editor de PDF (5/12, Felipe: «que al tocar un texto detecte la fuente, el tamaño y el color, y que lo que escribo o
// reemplazo se vea igual»). Lógica SIN pantalla ni pdfjs importado (las pruebas le pasan la versión de Node).
//
// Cómo se detecta:
//  - pdfjs getTextContent da, por renglón, fontName (un id interno como «g_d0_f2») y la matriz `transform`: el tamaño
//    de letra es el largo de la columna vertical (hypot(c, d)), así sirve aunque el texto esté girado o estirado.
//  - getOperatorList carga las fuentes en page.commonObjs: ahí está el nombre real («ABCDEF+Arial-BoldMT»), si es
//    negrita/cursiva y si es con o sin serifa. La misma lista trae el color de relleno de cada texto (setFillRGBColor).
//  - El fondo (para tapar con el mismo color) sale de los píxeles alrededor de la palabra (dominantColors).
//
// Qué fuente se usa para escribir: las 14 estándar de PDF (Helvetica, Times y Courier con negrita/cursiva). Escriben
// acentos y ñ (WinAnsi) sin agregar archivos ni pesar más. No se reutiliza la fuente que trae el PDF: casi siempre viene
// recortada («subset», solo las letras que se usaron) y pdf-lib necesitaría fontkit para volver a usarla. Si la fuente
// del PDF no es una de las 14, se avisa «Fuente parecida: …».

import { textWords } from './pdf-editor.mjs';

export const STANDARD_FONTS = {
  'Helvetica': { family: 'sans', bold: false, italic: false, label: 'Helvetica' },
  'Helvetica-Bold': { family: 'sans', bold: true, italic: false, label: 'Helvetica negrita' },
  'Helvetica-Oblique': { family: 'sans', bold: false, italic: true, label: 'Helvetica cursiva' },
  'Helvetica-BoldOblique': { family: 'sans', bold: true, italic: true, label: 'Helvetica negrita cursiva' },
  'Times-Roman': { family: 'serif', bold: false, italic: false, label: 'Times' },
  'Times-Bold': { family: 'serif', bold: true, italic: false, label: 'Times negrita' },
  'Times-Italic': { family: 'serif', bold: false, italic: true, label: 'Times cursiva' },
  'Times-BoldItalic': { family: 'serif', bold: true, italic: true, label: 'Times negrita cursiva' },
  'Courier': { family: 'mono', bold: false, italic: false, label: 'Courier' },
  'Courier-Bold': { family: 'mono', bold: true, italic: false, label: 'Courier negrita' },
  'Courier-Oblique': { family: 'mono', bold: false, italic: true, label: 'Courier cursiva' },
  'Courier-BoldOblique': { family: 'mono', bold: true, italic: true, label: 'Courier negrita cursiva' },
};
export const DEFAULT_FONT = 'Helvetica';
export const FONT_KEYS = Object.keys(STANDARD_FONTS);

const FAMILY_BASE = { sans: 'Helvetica', serif: 'Times', mono: 'Courier' };
const FAMILY_CSS = {
  sans: 'Helvetica, Arial, "Liberation Sans", sans-serif',
  serif: '"Times New Roman", Times, "Liberation Serif", serif',
  mono: '"Courier New", Courier, "Liberation Mono", monospace',
};

export const isStandardFont = (key) => Object.prototype.hasOwnProperty.call(STANDARD_FONTS, key);
export const fontKeyOrDefault = (key) => (isStandardFont(key) ? key : DEFAULT_FONT);

// La clave estándar para una familia y estilo.
export function standardKey(family = 'sans', bold = false, italic = false) {
  const base = FAMILY_BASE[family] || 'Helvetica';
  if (base === 'Times') return bold && italic ? 'Times-BoldItalic' : bold ? 'Times-Bold' : italic ? 'Times-Italic' : 'Times-Roman';
  const slant = 'Oblique';
  if (bold && italic) return `${base}-Bold${slant}`;
  if (bold) return `${base}-Bold`;
  if (italic) return `${base}-${slant}`;
  return base;
}

// «ABCDEF+Arial-BoldMT» → «Arial-BoldMT» (saca el prefijo de fuente recortada).
export function cleanFontName(name = '') {
  return String(name || '').replace(/^[A-Z]{6}\+/, '').trim();
}

const SERIF_RE = /times|roman|serif(?!.*sans)|georgia|garamond|cambria|palatino|book ?antiqua|minion|baskerville|bodoni|century|caslon|didot|cheltenham|bookman|constantia|liberation ?serif|noto ?serif|dejavu ?serif|pt ?serif|merriweather|playfair|lora/i;
const MONO_RE = /courier|mono|consolas|menlo|monaco|lucida ?console|typewriter|fixed|inconsolata|source ?code/i;
const BOLD_RE = /bold|black|heavy|semibold|demibold|demi\b|extrabold|ultrabold|negrita|\bbd\b|,b\b|-b\b/i;
const ITALIC_RE = /italic|oblique|slanted|cursiva|\bit\b|,i\b|-i\b/i;

// Estilo de una fuente a partir de lo que da pdfjs: { name, bold, black, italic, fallbackName } (commonObjs) y/o
// fontFamily del textContent ('serif', 'sans-serif', 'monospace').
export function fontStyle(info = {}) {
  const name = cleanFontName(info.name || info.baseName || '');
  const hints = `${name} ${info.fallbackName || ''}`;
  let family = 'sans';
  if (MONO_RE.test(name) || /monospace/i.test(info.fontFamily || '') || /monospace|courier/i.test(info.fallbackName || '')) family = 'mono';
  else if (SERIF_RE.test(name) || (!name && /serif/i.test(info.fontFamily || '') && !/sans/i.test(info.fontFamily || '')) || (/^serif$/i.test(info.fallbackName || '') && !/sans|arial|helvet|verdana|tahoma|calibri|segoe|roboto|open ?sans/i.test(name))) family = 'serif';
  const bold = Boolean(info.bold || info.black || BOLD_RE.test(name));
  const italic = Boolean(info.italic || ITALIC_RE.test(name) || (/italic|oblique/i.test(hints) && !/nonitalic/i.test(hints)));
  return { name, family, bold, italic };
}

// La fuente estándar más parecida. `exact` = el PDF usa justo esa (Helvetica, Times o Courier, sin recortar o
// recortada del mismo nombre). Arial ≈ Helvetica y Times New Roman ≈ Times se marcan como «parecida».
export function matchStandardFont(info = {}) {
  const style = fontStyle(info);
  const key = standardKey(style.family, style.bold, style.italic);
  const base = style.name.split(/[-,]/)[0].replace(/\s+/g, '').toLowerCase();
  const exact = base === FAMILY_BASE[style.family].toLowerCase() || (style.family === 'serif' && base === 'times');
  return { key, ...STANDARD_FONTS[key], original: style.name, exact };
}

// Texto para la pantalla: «Times negrita · 14 pt» o «Fuente parecida: Helvetica (el PDF usa Arial-BoldMT)».
export function fontLabel(match, size) {
  if (!match) return '';
  const sz = size ? ` · ${formatPt(size)} pt` : '';
  if (match.exact || !match.original) return `${match.label}${sz}`;
  return `Fuente parecida: ${match.label}${sz} (el PDF usa ${match.original})`;
}

export const formatPt = (size) => String(Math.round(Number(size) * 2) / 2).replace('.', ',');

// Tamaño de letra a partir de la matriz de pdfjs ([a, b, c, d, e, f], ya multiplicada por el tamaño). Se redondea a
// medio punto. `fallback` si la matriz no sirve.
export function sizeFromTransform(transform, fallback = 12) {
  const [a = 0, b = 0, c = 0, d = 0] = Array.isArray(transform) ? transform : [];
  const vertical = Math.hypot(c, d);
  const size = vertical > 0 ? vertical : Math.hypot(a, b);
  return size > 0 ? Math.round(size * 2) / 2 : fallback;
}

// CSS para dibujar en pantalla lo mismo que va a salir en el PDF.
export function cssFont(key) {
  const font = STANDARD_FONTS[fontKeyOrDefault(key)];
  return { fontFamily: FAMILY_CSS[font.family], fontWeight: font.bold ? 700 : 400, fontStyle: font.italic ? 'italic' : 'normal' };
}
export function cssFontShorthand(key, sizePx) {
  const css = cssFont(key);
  return `${css.fontStyle} ${css.fontWeight} ${sizePx}px ${css.fontFamily}`;
}

// ——— Colores ———
const hex2 = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
export const rgbToHex = (r, g, b) => `#${hex2(r)}${hex2(g)}${hex2(b)}`;
export function normalizeHex(value, fallback = '#000000') {
  const text = String(value || '').trim();
  const long = /^#?([0-9a-f]{6})$/i.exec(text);
  if (long) return `#${long[1].toLowerCase()}`;
  const short = /^#?([0-9a-f]{3})$/i.exec(text);
  if (short) return `#${short[1].split('').map((c) => c + c).join('').toLowerCase()}`;
  return fallback;
}
// Color de pdfjs (setFillRGBColor trae «#rrggbb»; versiones viejas, [r, g, b] de 0 a 255).
export function opColor(args) {
  if (!args) return null;
  const [first] = args;
  if (typeof first === 'string') return normalizeHex(first, null);
  if (args.length >= 3 && args.slice(0, 3).every((n) => typeof n === 'number')) {
    const scale = args.slice(0, 3).every((n) => n <= 1) ? 255 : 1;
    return rgbToHex(args[0] * scale, args[1] * scale, args[2] * scale);
  }
  return null;
}
const colorDist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
const hexToTriple = (hex) => { const n = parseInt(normalizeHex(hex).slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };

// Fondo y tinta de un recorte de la página (RGBA, como getImageData().data). El fondo es el color más repetido; la
// tinta, el más repetido de los que se diferencian bien del fondo (los bordes suavizados quedan afuera).
export function dominantColors(data, { minContrast = 90 } = {}) {
  const counts = new Map();
  for (let i = 0; i + 3 < (data?.length || 0); i += 4) {
    if (data[i + 3] < 128) continue;
    const key = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
    const slot = counts.get(key);
    if (slot) { slot.n += 1; slot.r += data[i]; slot.g += data[i + 1]; slot.b += data[i + 2]; } else counts.set(key, { n: 1, r: data[i], g: data[i + 1], b: data[i + 2] });
  }
  if (!counts.size) return { background: '#ffffff', ink: null };
  const list = [...counts.values()].map((s) => ({ n: s.n, rgb: [s.r / s.n, s.g / s.n, s.b / s.n] })).sort((p, q) => q.n - p.n);
  const bg = list[0].rgb;
  const inkSlot = list.find((s) => colorDist(s.rgb, bg) >= minContrast);
  return { background: rgbToHex(...bg), ink: inkSlot ? rgbToHex(...inkSlot.rgb) : null };
}

// Recorre la lista de operaciones de pdfjs y arma los tramos de texto con su fuente, tamaño y color de relleno.
// OPS = pdfjsLib.OPS. Respeta save/restore (el color vuelve al anterior).
export function textRunsFromOps(fnArray = [], argsArray = [], OPS = {}) {
  const runs = [];
  let state = { font: '', size: 0, color: '#000000' };
  const stack = [];
  const glyphText = (glyphs) => (Array.isArray(glyphs) ? glyphs.map((g) => (g && typeof g === 'object' ? g.unicode || '' : typeof g === 'number' && g < -200 ? ' ' : '')).join('') : '');
  for (let i = 0; i < fnArray.length; i += 1) {
    const fn = fnArray[i];
    const args = argsArray[i];
    if (fn === OPS.save) stack.push({ ...state });
    else if (fn === OPS.restore) state = stack.pop() || state;
    else if (fn === OPS.setFont) state = { ...state, font: args?.[0] || '', size: Number(args?.[1]) || state.size };
    else if (fn === OPS.setFillRGBColor || fn === OPS.setFillGray || fn === OPS.setFillCMYKColor || fn === OPS.setFillColor || fn === OPS.setFillColorN) {
      const color = opColor(args);
      if (color) state = { ...state, color };
    } else if (fn === OPS.showText || fn === OPS.showSpacedText || fn === OPS.nextLineShowText || fn === OPS.nextLineSetSpacingShowText) {
      const glyphs = fn === OPS.nextLineSetSpacingShowText ? args?.[2] : args?.[0];
      const text = glyphText(glyphs);
      if (text.trim()) runs.push({ font: state.font, size: state.size, color: state.color, text });
    }
  }
  return runs;
}

const squash = (text) => String(text || '').replace(/\s+/g, '');

// A cada renglón del textContent le toca el tramo (en orden) con su mismo texto y fuente: así se sabe su color.
// Devuelve un arreglo paralelo a `items` con { color } o null.
export function colorsForItems(items = [], runs = []) {
  let cursor = 0;
  return items.map((item) => {
    const want = squash(item?.str);
    if (!want) return null;
    for (let j = cursor; j < runs.length; j += 1) {
      const run = runs[j];
      const have = squash(run.text);
      if ((run.font === item.fontName || !run.font) && (have.includes(want) || want.includes(have))) {
        cursor = have.includes(want) && have.indexOf(want) + want.length < have.length ? j : j + 1;
        return { color: run.color };
      }
    }
    return null;
  });
}

// Estilo de una palabra para la pantalla y para escribir encima.
export function wordStyle({ fontInfo, transform, color, background } = {}) {
  const match = matchStandardFont(fontInfo || {});
  const size = sizeFromTransform(transform, 12);
  return { font: match.key, fontLabel: match.label, fontOriginal: match.original, fontExact: match.exact, size, color: color || '#000000', background: background || '#ffffff' };
}

// El estilo que más se repite entre las palabras elegidas (manda el primero en caso de empate).
export function commonStyle(words = []) {
  const counts = new Map();
  for (const w of words) {
    if (!w?.style) continue;
    const key = `${w.style.font}|${w.style.size}|${w.style.color}`;
    const slot = counts.get(key);
    if (slot) slot.n += 1; else counts.set(key, { n: 1, style: w.style });
  }
  let best = null;
  for (const slot of counts.values()) if (!best || slot.n > best.n) best = slot;
  return best?.style || null;
}

// El texto de reemplazo: mismo renglón (misma línea de base), mismo tamaño, la fuente más parecida y el mismo color.
// `cover` = el rectángulo que tapa (fracciones). `baseline` = fracción desde arriba de la línea de base del texto
// original (si se conoce). `ascent` = la constante con la que el editor ubica el texto (pdf-editor.mjs ASCENT).
// measure(texto, tamaño, clave) = ancho en puntos.
export function replacementItem(cover, style, text, { pageW, pageH, baseline = null, ascent = 0.82, measure = null } = {}) {
  const size = Math.max(4, Math.min(96, Number(style?.size) || Number(cover?.fontSize) || 12));
  const font = fontKeyOrDefault(style?.font);
  const lines = String(text || '').split('\n');
  const widest = Math.max(...lines.map((line) => (measure ? measure(line || ' ', size, font) : (line || ' ').length * size * 0.5)));
  const w = Math.min(1, (widest + size * 0.2) / pageW);
  const h = Math.min(1, (lines.length * size * 1.2) / pageH);
  const top = baseline != null ? baseline - (size * ascent) / pageH : cover.y + 0.002 + (0.1 * size) / pageH;
  const clampTo = (value, max) => Math.min(Math.max(0, value), Math.max(0, max));
  return { type: 'text', text, size, font, color: normalizeHex(style?.color, '#000000'), x: clampTo(cover.x + 0.002, 1 - w), y: clampTo(top, 1 - h), w, h };
}

// Lee las palabras de una página de pdfjs con su estilo (fuente, tamaño, color y fondo). Sirve en el navegador y en
// Node (pruebas): `OPS` es pdfjsLib.OPS. `measure(texto, item)` = ancho relativo (opcional). `sample(word)` devuelve
// { background, ink } medidos en la página dibujada (opcional; sin eso el fondo es blanco).
export async function readStyledWords(page, { rotation = 0, OPS = {}, measure = null, sample = null } = {}) {
  const viewport = page.getViewport({ scale: 1, rotation });
  const content = await page.getTextContent();
  const words = textWords(content.items, { toView: (x, y) => viewport.convertToViewportPoint(x, y), viewW: viewport.width, viewH: viewport.height, measure: measure ? (text, item) => measure(text, item, content.styles) : null });
  if (!words.length) return words;
  // Fuentes reales y colores: getOperatorList carga las fuentes en commonObjs. Si algo falla, queda lo básico.
  let runs = [];
  const fonts = new Map();
  try {
    const ops = await page.getOperatorList();
    runs = textRunsFromOps(ops.fnArray, ops.argsArray, OPS);
  } catch { runs = []; }
  const fontInfo = (fontName) => {
    if (fonts.has(fontName)) return fonts.get(fontName);
    let info = { fontFamily: content.styles?.[fontName]?.fontFamily || '' };
    try {
      const obj = page.commonObjs?.has?.(fontName) ? page.commonObjs.get(fontName) : null;
      if (obj) info = { ...info, name: obj.name || '', bold: obj.bold, black: obj.black, italic: obj.italic, fallbackName: obj.fallbackName || '' };
    } catch { /* fuente sin cargar */ }
    fonts.set(fontName, info);
    return info;
  };
  const colors = colorsForItems(content.items, runs);
  return words.map((word) => {
    const colorInfo = colors[word.line];
    const measured = sample ? sample(word) : null;
    const style = wordStyle({ fontInfo: fontInfo(word.fontName), transform: word.transform, color: colorInfo?.color || measured?.ink || '#000000', background: measured?.background || '#ffffff' });
    return { ...word, style };
  });
}
