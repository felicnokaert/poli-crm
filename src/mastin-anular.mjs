// 11/12 (Felipe: «en caso de un remito hacerse mal, se marca como ANULADO: listar los remitos, "Anular remito" y que
// aparezca en grande la leyenda ANULADO»; ejemplo real: remito 0002-00001450 de MATCH POINT GROUP SA con «ANULADO»
// escrito a mano). Lógica pura de la anulación de remitos de MAS TIN (src/MastinRemitos.jsx la usa).
//
// Un remito anulado:
//  - queda en la lista (no se borra ni se archiva) con su número USADO: el talonario nunca lo vuelve a ofrecer;
//  - deja de contar como el remito de su pedido / factura: vuelven a quedar «sin remito» para hacer uno nuevo;
//  - Abigail lo sigue viendo en su link, como ANULADO y sin botones.
//
// Con la migración 20261211_mastin_remitos_anular.sql: estado = 'anulado' y columnas anulado_at, anulado_por,
// anulado_motivo y pdf_original_path. Sin la migración (respaldo, sin romper): el estado queda como estaba y el texto
// «sistemas» arranca con la marca «ANULADO · motivo · quién · fecha» (y una línea «[original: …]» con el PDF sin sello).

export const MARCA_ANULADO = 'ANULADO';
const LINEA_ORIGINAL = /^\[original: ([^\]]*)\]$/;
const NUMERO = /^\d{4}-\d{8}$/;
export const MOTIVOS_ANULACION = ['Datos mal cargados', 'Número equivocado', 'Se imprimió mal', 'El cliente no lo lleva', 'Se rehízo con otro número'];

const limpio = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const fechaAR = (iso) => { const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };
const diaAR = (iso) => { const t = Date.parse(iso || ''); return Number.isFinite(t) ? new Date(t - 3 * 3600000).toISOString().slice(0, 10) : ''; };
const lineas = (row) => String(row?.sistemas || '').split('\n');

/** ¿El remito está anulado? (por el estado de la base o por la marca de respaldo en «sistemas»). */
export function esRemitoAnulado(row = {}) {
  if (!row) return false;
  if (row.estado === 'anulado' || row.anulado_at) return true;
  return lineas(row)[0].startsWith(`${MARCA_ANULADO} ·`) || lineas(row)[0] === MARCA_ANULADO;
}

/** Datos de la anulación: { motivo, por, at, original } o null. */
export function anuladoInfo(row = {}) {
  if (!esRemitoAnulado(row)) return null;
  if (row.anulado_at || row.anulado_motivo) {
    return { motivo: row.anulado_motivo || '', por: row.anulado_por || '', at: row.anulado_at || null, original: row.pdf_original_path || null };
  }
  const [primera, ...resto] = lineas(row);
  const partes = primera.split(' · ').slice(1);
  const original = resto.map((l) => l.match(LINEA_ORIGINAL)?.[1]).find(Boolean) || row.pdf_original_path || null;
  const fecha = (partes[2] || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return { motivo: partes[0] || '', por: partes[1] || '', at: fecha ? `${fecha[3]}-${fecha[2]}-${fecha[1]}T12:00:00.000Z` : null, original };
}

/** «sistemas» sin la marca de respaldo (lo que se muestra). */
export function sistemasVisibles(row = {}) {
  const ls = lineas(row);
  const sinMarca = esRemitoAnulado(row) && (ls[0].startsWith(`${MARCA_ANULADO} ·`) || ls[0] === MARCA_ANULADO) ? ls.slice(1) : ls;
  return sinMarca.filter((l) => !LINEA_ORIGINAL.test(l)).join('\n').trim();
}

/** Texto de la marca de respaldo (primera línea de «sistemas»). */
export function marcaAnulado({ motivo = '', por = '', at = new Date().toISOString(), original = '' } = {}) {
  const primera = [MARCA_ANULADO, limpio(motivo, 160).replace(/ · /g, ' - '), limpio(String(por).split('@')[0], 40), fechaAR(diaAR(at))].join(' · ');
  return original ? `${primera}\n[original: ${original}]` : primera;
}

/** «Anulado el 11/12/2026 por felipe: Datos mal cargados». */
export function textoAnulado(info = null) {
  if (!info) return '';
  const quien = String(info.por || '').split('@')[0];
  return [`Anulado${info.at ? ` el ${fechaAR(diaAR(info.at))}` : ''}${quien ? ` por ${quien}` : ''}`, info.motivo].filter(Boolean).join(': ');
}

/** Motivo obligatorio (4 a 160 caracteres). Devuelve { motivo } o { error }. */
export function validarMotivo(motivo = '') {
  const m = limpio(motivo, 160);
  if (m.length < 4) return { error: 'Escribí por qué se anula (por ejemplo «Datos mal cargados»).' };
  return { motivo: m };
}

/**
 * Cambios para la base. completo: con la migración (estado 'anulado' y columnas nuevas). respaldo: sin la migración
 * (marca en «sistemas»; el estado no se toca). pdfPath: el PDF con el sello ANULADO (null si no había archivo).
 */
export function cambiosAnulacion(row = {}, { motivo, por = '', at = new Date().toISOString(), pdfPath = null } = {}) {
  const original = row.pdf_path || null;
  const pdf = pdfPath ? { pdf_path: pdfPath } : {};
  return {
    completo: { estado: 'anulado', anulado_at: at, anulado_por: por, anulado_motivo: motivo, ...(pdfPath && original ? { pdf_original_path: original } : {}), ...pdf, updated_at: at },
    respaldo: { sistemas: `${marcaAnulado({ motivo, por, at, original: pdfPath ? original : '' })}\n${String(row.sistemas || '')}`.slice(0, 1200), ...pdf, updated_at: at },
  };
}

/** ¿El error de la base es porque falta la migración? (estado fuera del check o columnas que no existen). */
export const faltaMigracion = (error) => /anulado|pdf_original_path|check constraint|estado_check|column/i.test(String(error?.message || error || ''));

/**
 * «Anular un remito hecho a mano» (el 1450 en papel): número obligatorio, fecha, cliente opcional, motivo obligatorio.
 * usados: números ya en la lista (si está, se anula desde la lista). Devuelve { fila } (la fila sin el estado) o { error }.
 */
export function validarAnuladoAMano(form = {}, { usados = [] } = {}) {
  const numero = String(form.numero || '').trim();
  if (!NUMERO.test(numero)) return { error: 'El número va como 0002-00001450.' };
  if ((usados || []).includes(numero)) return { error: `El remito ${numero} ya está en la lista: anulalo desde ahí.` };
  const fecha = String(form.fecha || '').trim();
  if (fecha && !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return { error: 'La fecha no es válida.' };
  const { motivo, error } = validarMotivo(form.motivo || 'Hecho a mano y anulado');
  if (error) return { error };
  return { fila: { numero, fecha: fecha || null, cliente: limpio(form.cliente, 120), localidad: '', transporte: '', sistemas: limpio(form.detalle, 400) }, motivo };
}

// ── Lista de remitos: filtros simples (mes, cliente/número, estado) ──────────────────────────────────────────────────

export const FILTROS_REMITOS = [
  ['abiertos', 'Por salir'],
  ['salieron', 'Salieron'],
  ['anulados', 'Anulados'],
  ['archivados', 'Archivados'],
  ['todos', 'Todos'],
];
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const sinAcento = (t = '') => String(t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const diaDe = (r) => String(r.fecha || '').slice(0, 10) || diaAR(r.created_at);

/** Meses con remitos, del más nuevo al más viejo: [{ clave: '2026-12', titulo: 'Diciembre 2026', cantidad }]. */
export function mesesRemitos(rows = []) {
  const cuenta = new Map();
  for (const r of rows || []) { const k = diaDe(r).slice(0, 7); if (k) cuenta.set(k, (cuenta.get(k) || 0) + 1); }
  return [...cuenta.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([clave, cantidad]) => ({ clave, titulo: `${MESES[Number(clave.slice(5)) - 1]} ${clave.slice(0, 4)}`, cantidad }));
}

/** ¿En qué pestaña cae? */
export function estadoFiltro(row = {}) {
  if (esRemitoAnulado(row)) return 'anulados';
  if (row.archivado) return 'archivados';
  return row.estado === 'salio' ? 'salieron' : 'abiertos';
}

/** Filtra por estado, mes y texto (cliente o número; «1450» encuentra 0002-00001450). */
export function filtrarRemitos(rows = [], { filtro = 'abiertos', mes = '', texto = '' } = {}) {
  const q = sinAcento(texto).trim();
  const qNum = q.replace(/\D/g, '').replace(/^0+/, '');
  return (rows || []).filter((r) => {
    if (filtro !== 'todos' && estadoFiltro(r) !== filtro) return false;
    if (mes && diaDe(r).slice(0, 7) !== mes) return false;
    if (!q) return true;
    if (sinAcento(`${r.cliente} ${r.numero}`).includes(q)) return true;
    return Boolean(qNum) && String(r.numero || '').replace(/\D/g, '').replace(/^0+/, '').endsWith(qNum) && qNum.length >= 3;
  });
}

/** Cuántos hay en cada pestaña (para los rótulos). */
export function contarRemitos(rows = []) {
  const out = { abiertos: 0, salieron: 0, anulados: 0, archivados: 0, todos: (rows || []).length };
  for (const r of rows || []) out[estadoFiltro(r)] += 1;
  return out;
}
