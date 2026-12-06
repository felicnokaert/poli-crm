// Quitar fondo (6/12): vuelve transparente el fondo claro (papel blanco o casi blanco) de una firma, sello o logo.
// Lógica pura sobre píxeles RGBA (Uint8ClampedArray), sin canvas ni librerías: la pantalla solo lee y escribe el canvas.

export const DEFAULT_INTENSITY = 40; // 0 a 100 -> umbral 250 a 200 (por defecto 230)
export const SOFT_BAND = 24; // ancho del borde suave, en niveles de luminosidad

// «Intensidad» de la pantalla (0 a 100) -> umbral de luminosidad (250 a 200): más intensidad, más se borra.
export function intensityToThreshold(intensity = DEFAULT_INTENSITY) {
  const i = Math.min(100, Math.max(0, Number(intensity) || 0));
  return Math.round(250 - i * 0.5);
}

export function luminance(r, g, b) {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

// Multiplicador de opacidad (0 a 1) según la luminosidad: 0 si es fondo, 1 si es tinta, proporcional en el borde.
export function fadeFor(lum, threshold, soft) {
  if (lum >= threshold) return 0;
  if (soft <= 0 || lum <= threshold - soft) return 1;
  return (threshold - lum) / soft;
}

// pixels: RGBA de width*height. Devuelve un arreglo NUEVO (no toca el original).
// opciones: threshold (luminosidad desde la que es fondo), soft (borde suave), edgeOnly (solo el fondo conectado al borde).
export function removeBackground(pixels, width, height, options = {}) {
  const w = Math.max(0, Math.floor(width));
  const h = Math.max(0, Math.floor(height));
  if (pixels.length < w * h * 4) throw new Error('El arreglo de píxeles es más corto que ancho × alto × 4');
  const threshold = options.threshold ?? intensityToThreshold(DEFAULT_INTENSITY);
  const soft = options.soft ?? SOFT_BAND;
  const out = new Uint8ClampedArray(w * h * 4);
  out.set(pixels.subarray(0, w * h * 4));
  const total = w * h;
  const lowest = threshold - soft;
  const lumAt = (p) => luminance(out[p * 4], out[p * 4 + 1], out[p * 4 + 2]);

  let allowed = null; // null = todos los píxeles; si no, los alcanzados desde el borde
  if (options.edgeOnly) {
    allowed = new Uint8Array(total);
    const stack = new Int32Array(total);
    let top = 0;
    const seed = (p) => {
      if (allowed[p]) return;
      if (out[p * 4 + 3] === 0 || lumAt(p) > lowest) { allowed[p] = 1; stack[top++] = p; }
    };
    for (let x = 0; x < w; x += 1) { seed(x); seed((h - 1) * w + x); }
    for (let y = 0; y < h; y += 1) { seed(y * w); seed(y * w + w - 1); }
    while (top > 0) {
      const p = stack[--top];
      const x = p % w;
      const y = (p - x) / w;
      if (x > 0) seed(p - 1);
      if (x < w - 1) seed(p + 1);
      if (y > 0) seed(p - w);
      if (y < h - 1) seed(p + w);
    }
  }

  for (let p = 0; p < total; p += 1) {
    if (allowed && !allowed[p]) continue;
    const a = out[p * 4 + 3];
    if (a === 0) continue;
    const factor = fadeFor(lumAt(p), threshold, soft);
    if (factor < 1) out[p * 4 + 3] = Math.round(a * factor);
  }
  return out;
}

// Parte de la imagen que quedó (casi) transparente. Sirve para avisar «no se encontró fondo claro».
export function transparentShare(pixels, width, height) {
  const total = Math.max(1, width * height);
  let clear = 0;
  for (let p = 0; p < width * height; p += 1) if (pixels[p * 4 + 3] < 255) clear += 1;
  return clear / total;
}
