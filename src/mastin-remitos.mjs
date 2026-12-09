// 7/12 (Felipe): Entregas → MAS TIN. Lógica pura de la pestaña (las pruebas viven en test/mastin-remitos.test.mjs).
export const MASTIN_ESTADOS = [
  { id: 'pendiente', texto: 'Pendiente', tono: 'neutral' },
  { id: 'preparacion', texto: 'En preparación', tono: 'warn' },
  { id: 'sale', texto: 'Sale el día', tono: 'info' },
  { id: 'salio', texto: 'Salió', tono: 'ok' },
];
export const MASTIN_BUCKET = 'mastin-remitos';
export const MASTIN_MIMES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
export const MASTIN_MAX_BYTES = 15 * 1024 * 1024;

export const estadoDe = (id) => MASTIN_ESTADOS.find((item) => item.id === id) || MASTIN_ESTADOS[0];

export function fechaAR(iso) {
  if (!iso) return '';
  const [y, m, d] = String(iso).slice(0, 10).split('-');
  return d && m && y ? `${d}/${m}/${y}` : '';
}

/** Texto corto del estado para la lista: «Sale el 09/12», «Salió», «En preparación». */
export function estadoTexto(row = {}) {
  if (row.estado === 'sale') return row.fecha_estimada ? `Sale el ${fechaAR(row.fecha_estimada)}` : 'Sale (sin día)';
  if (row.estado === 'salio') return row.fecha_estimada ? `Salió (${fechaAR(row.fecha_estimada)})` : 'Salió';
  const base = estadoDe(row.estado).texto;
  return row.fecha_estimada ? `${base} · estimado ${fechaAR(row.fecha_estimada)}` : base;
}

/** Abigail cambió algo desde la última vez que lo miramos en la app. */
export function cambioNuevo(row = {}) {
  if (!row.mastin_at) return false;
  return !row.visto_at || Date.parse(row.mastin_at) > Date.parse(row.visto_at);
}

/** Link para Abigail: la clave va en el # (no llega al servidor en la dirección). */
export function linkMastin(origin, clave) {
  return `${String(origin || '').replace(/\/+$/, '')}/mastin/#k=${encodeURIComponent(clave)}`;
}

export function linkNicolas(origin, clave) {
  return `${String(origin || '').replace(/\/+$/, '')}/mastin/facturar.html#k=${encodeURIComponent(clave)}`;
}

export function mensajeLinkNicolas(link) {
  return `Hola Nicolás, te paso el link de Poliplast con los pedidos de MAS TIN para facturar (Poliocho, punto de venta 0003): ${link}\n\nAhí ves cada pedido con cliente, CUIT, kilos, descuento, expreso y mail. Cuando lo facturás en Contabilium pasa solo a «Facturado». Si un comercial te pide que se lo devuelvas, tocá «Devolver»; también podés editarlo vos antes de facturar. No hace falta usuario.`;
}

export function mensajeLink(link) {
  return `Hola Abigail, te paso el link de Poliplast para los remitos por cuenta y orden de MAS-TIN: ${link}\n\nAhí ves cada remito y marcás cómo está (Pendiente, En preparación, Sale el día o Salió) y el día estimado de salida. No hace falta usuario. Al cliente le avisamos nosotros. ¡Gracias!`;
}

export function limpiarNombre(name) {
  const clean = String(name || 'remito').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/_+/g, '_');
  return clean.slice(-80) || 'remito';
}

export function rutaArchivo(name, now = new Date(), random = Math.random) {
  const day = now.toISOString().slice(0, 10);
  return `${day.slice(0, 7)}/${day}-${Math.floor(random() * 1e9).toString(36)}-${limpiarNombre(name)}`;
}

/** Valida el formulario de «Cargar remito». Devuelve { row } o { error }. */
export function validarCarga(form = {}, file = null) {
  const cliente = String(form.cliente || '').trim();
  if (!cliente) return { error: 'Falta el cliente.' };
  if (file) {
    if (!MASTIN_MIMES.includes(String(file.type || '').toLowerCase())) return { error: 'El remito tiene que ser PDF o foto (JPG, PNG o WEBP).' };
    if (Number(file.size) > MASTIN_MAX_BYTES) return { error: 'El archivo pasa los 15 MB.' };
  }
  const fecha = String(form.fecha || '').trim();
  if (fecha && !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return { error: 'La fecha no es válida.' };
  const corto = (value, max) => String(value || '').trim().slice(0, max);
  return {
    row: {
      numero: corto(form.numero, 30),
      fecha: fecha || null,
      cliente: corto(cliente, 120),
      localidad: corto(form.localidad, 120),
      transporte: corto(form.transporte, 80),
      sistemas: corto(form.sistemas, 600),
    },
  };
}

/** Por salir primero (los que Abigail cambió arriba), después por fecha estimada y por carga. */
export function ordenar(rows = []) {
  return [...rows].sort((a, b) => {
    const na = cambioNuevo(a) ? 0 : 1;
    const nb = cambioNuevo(b) ? 0 : 1;
    if (na !== nb) return na - nb;
    const fa = a.fecha_estimada || '9999';
    const fb = b.fecha_estimada || '9999';
    if (fa !== fb) return fa < fb ? -1 : 1;
    return String(b.created_at || '').localeCompare(String(a.created_at || ''));
  });
}
