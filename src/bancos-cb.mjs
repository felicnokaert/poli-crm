// 10/12 (Felipe: «llegamos a 0 pendientes»): qué Nº de banco usa Contabilium para cada cuenta. Sin ese número la app no
// puede emitir el recibo de una transferencia que entró a esa cuenta (hoy lo tienen 3 de 28).
// Cómo se deduce, sin adivinar: el DIARIO de Karen dice, por cada cobro, la empresa (CUENTA), el banco propio donde entró
// (Bco Propio) y el Nº del recibo que se hizo en Contabilium (Recibo cliente). Se busca ese recibo en Contabilium (mismo
// número y mismo importe) y se lee con qué IdBanco se cargó. Cada coincidencia es una prueba. Lógica pura: se prueba sola.

const sinAcentos = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '');
const norm = (s) => sinAcentos(s).toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const digitos = (s) => String(s ?? '').replace(/\D/g, '');

export const TERCEROS = ['MASTIN', 'SERCOB'];
/** Empresas que emiten recibos en Contabilium (código de la base de Recibos). */
export const EMISORAS = ['POLIPLAST', 'POLIOCHO', 'BENOSILIO', 'FOAMFACTORY'];

const CANON = [
  ['Mercado Pago', /^(mp|mercado ?pago|mercadopago)\b/],
  ['Galicia', /galicia/], ['Macro', /macro/], ['ICBC', /icbc/], ['Nación', /nacion|^bna\b/], ['Hipotecario', /hipotecario/],
  ['Provincia', /provincia/], ['Santander', /santander/], ['BBVA', /bbva|frances/], ['Patagonia', /patagonia/],
  ['Supervielle', /supervielle/], ['Credicoop', /credicoop/],
];

/** «mp», «GALICIA», «Banco Nación» → nombre único del banco; '' si no se reconoce (efectivo, «Dominico», notas). */
export function bancoCanon(texto = '') {
  const t = norm(texto);
  if (!t) return '';
  return CANON.find(([, re]) => re.test(t))?.[0] || '';
}

/** «POLIPLAST » → POLIPLAST. */
export const empresaDeFila = (fila = {}) => String(fila.cuenta || '').trim().toUpperCase();

/** Nº de recibo sin punto de venta ni ceros: «0006-00047076» → 47076; «47076» → 47076; 0 si no hay. */
export function numeroRecibo(valor) {
  const texto = String(valor ?? '');
  const parte = texto.includes('-') ? texto.slice(texto.lastIndexOf('-') + 1) : texto;
  const n = Number(digitos(parte).slice(-9));
  return Number.isFinite(n) ? n : 0;
}

/** Filas del diario que sirven de prueba: transferencias o depósitos desde `desde`, con Nº de recibo e importe. */
export function filasCandidatas(filas = [], { desde = '' } = {}) {
  return filas.filter((f) => f.fecha && (!desde || f.fecha >= desde) && /^(trf|dep|transf)/i.test(String(f.tipo || '').trim())
    && numeroRecibo(f.recibo) > 0 && Number(f.importe) > 0);
}

/**
 * A qué cuenta de la app apunta una fila. Empresa propia: la cuenta en pesos de esa empresa con ese banco.
 * MASTIN/SERCOB: el tercero (la emisora se sabe recién cuando aparece el recibo en Contabilium).
 * → { key, tipo: 'cuenta'|'tercero'|'nombre', cuentaId?, tercero?, empresa, banco, ambiguas?: [ids] } o null.
 */
export function destinoDeFila(fila = {}, cuentas = [], unidades = []) {
  const empresa = empresaDeFila(fila);
  if (TERCEROS.includes(empresa)) return { key: `tercero:${empresa}`, tipo: 'tercero', tercero: empresa, empresa };
  if (!EMISORAS.includes(empresa)) return null;
  const banco = bancoCanon(fila.propio);
  if (!banco) return null;
  const unidad = unidades.find((u) => String(u.codigo).toUpperCase() === empresa);
  const posibles = cuentas.filter((c) => unidad && c.unidad_id === unidad.id && c.activa !== false && (c.moneda || 'ARS') === 'ARS' && bancoCanon(c.banco) === banco);
  if (posibles.length === 1) return { key: `cuenta:${posibles[0].id}`, tipo: 'cuenta', cuentaId: posibles[0].id, empresa, banco };
  return { key: `nombre:${empresa}:${banco}`, tipo: 'nombre', empresa, banco, ambiguas: posibles.map((c) => c.id) };
}

const ultimos = (s) => digitos(s).slice(-6);

/**
 * Pruebas de UN recibo de Contabilium (el detalle de GET /api/cobranzas/{id}) contra las filas del diario con ese mismo
 * Nº de recibo. Cada forma de pago con IdBanco y el mismo importe (±1 centavo) es una prueba; si además repite el Nº de
 * operación, es «con referencia». → [{ fila, idBanco, conReferencia }]
 */
export function pruebasDeCobranza(cobranza = {}, filas = []) {
  const numero = numeroRecibo(cobranza.Numero);
  const delRecibo = filas.filter((f) => numeroRecibo(f.recibo) === numero);
  const usadas = new Set();
  const out = [];
  for (const fp of cobranza.FormasDePago || []) {
    const idBanco = Number(fp.IdBanco);
    if (!idBanco) continue;
    const importe = Number(fp.Importe);
    const iguales = delRecibo.filter((f) => !usadas.has(f) && Math.abs(Number(f.importe) - importe) < 0.011);
    const ref = ultimos(fp.NroReferencia);
    const fila = iguales.find((f) => ref.length >= 4 && ultimos(f.ref) === ref) || iguales[0];
    if (!fila) continue;
    usadas.add(fila);
    out.push({ fila, idBanco, conReferencia: ref.length >= 4 && ultimos(fila.ref) === ref });
  }
  return out;
}

/** Suma una prueba: evidencias[key][idBanco] = { n, conReferencia, ejemplos } (hasta 3 ejemplos). */
export function sumarPrueba(evidencias, key, idBanco, ejemplo = '', conReferencia = false) {
  const porBanco = evidencias[key] || (evidencias[key] = {});
  const v = porBanco[idBanco] || (porBanco[idBanco] = { n: 0, conReferencia: 0, ejemplos: [] });
  v.n += 1;
  if (conReferencia) v.conReferencia += 1;
  if (ejemplo && v.ejemplos.length < 3 && !v.ejemplos.includes(ejemplo)) v.ejemplos.push(ejemplo);
  return evidencias;
}

/** Junta las pruebas de varias corridas (una por empresa). */
export function unirEvidencias(...listas) {
  const out = {};
  for (const ev of listas) for (const [key, porBanco] of Object.entries(ev || {})) for (const [id, v] of Object.entries(porBanco || {})) {
    const dst = (out[key] ||= {})[id] ||= { n: 0, conReferencia: 0, ejemplos: [] };
    dst.n += Number(v.n) || 0; dst.conReferencia += Number(v.conReferencia) || 0;
    for (const e of v.ejemplos || []) if (dst.ejemplos.length < 3 && !dst.ejemplos.includes(e)) dst.ejemplos.push(e);
  }
  return out;
}

/**
 * Lo que se muestra: una sugerencia por destino con el Nº más probado. Confiable = 2 o más recibos y ningún otro Nº
 * para el mismo destino. → [{ key, idBanco, pruebas, conReferencia, ejemplos, otros: [{ idBanco, pruebas }], confiable }]
 */
export function sugerenciasBancos(evidencias = {}) {
  return Object.entries(evidencias).map(([key, porBanco]) => {
    const orden = Object.entries(porBanco).map(([id, v]) => ({ idBanco: Number(id), ...v })).sort((a, b) => b.n - a.n || b.conReferencia - a.conReferencia);
    const [top, ...resto] = orden;
    return {
      key, idBanco: top.idBanco, pruebas: top.n, conReferencia: top.conReferencia, ejemplos: top.ejemplos,
      otros: resto.map((x) => ({ idBanco: x.idBanco, pruebas: x.n })),
      confiable: top.n >= 2 && !resto.length,
    };
  }).sort((a, b) => a.key.localeCompare(b.key));
}

/** Texto de un destino para la pantalla. */
export function etiquetaDestino(key = '', { cuentas = [], unidades = [] } = {}) {
  const [tipo, a, b] = key.split(':');
  if (tipo === 'cuenta') {
    const c = cuentas.find((x) => x.id === a);
    const u = c && unidades.find((x) => x.id === c.unidad_id);
    return c ? `${u?.codigo || ''} · ${c.banco}${c.alias ? ` (${c.alias})` : ''} · ${c.moneda || 'ARS'}`.trim() : 'Cuenta borrada';
  }
  if (tipo === 'tercero') { const [tercero, emisora] = String(a || '').split('@'); return `${tercero} cobrado por ${emisora || '¿?'} (banco del tercero)`; }
  if (tipo === 'nombre') return `${a} · ${b}: hay más de una cuenta (o ninguna) con ese banco, elegila a mano`;
  return key;
}
