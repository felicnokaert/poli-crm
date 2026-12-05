// RRHH · vacaciones (3/12, Felipe). Reglas de la Ley de Contrato de Trabajo (LCT 20.744, arts. 150 a 157) y del
// Convenio del Plástico (CCT 797/22, art. 11). TODO lo de acá es un borrador para que lo valide el contador.
//
// - Antigüedad: entre la fecha de ingreso y el 31/12 del período (LCT 150). Por defecto la fecha de ingreso REAL; se puede
//   cambiar a la del recibo (decisión del contador).
// - Días: menos de 6 meses → 1 día cada 20 de trabajo efectivo (LCT 153); hasta 5 años 14; más de 5 a 10: 21; más de 10
//   a 20: 28; más de 20: 35. Con el CCT 797/22, desde 2 años de antigüedad el mínimo es 17.
// - Hasta 21 días se cuentan HÁBILES (sin domingos ni feriados obligatorios, CCT 797 art. 11 a); 28 y 35, corridos.
// - Empiezan un lunes, o el siguiente hábil si el lunes es feriado (LCT 151).
// - Se gozan entre el 1/10 del período y el 30/4 del año siguiente (LCT 154).
// - Fraccionadas: al menos el 40 % y nunca menos de 6 días entre diciembre y febrero; los días de mayo a septiembre
//   llevan un recargo del 15 % en el jornal (CCT 797 art. 11 b).

const DAY = 86400000;
export const isoDate = (value) => (value ? String(value).slice(0, 10) : '');
const toUtc = (iso) => {
  const [y, m, d] = isoDate(iso).split('-').map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1);
};
const fromUtc = (ms) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (iso, days) => fromUtc(toUtc(iso) + days * DAY);
export const weekday = (iso) => new Date(toUtc(iso)).getUTCDay(); // 0 domingo … 6 sábado
const validIso = (value) => /^\d{4}-\d{2}-\d{2}$/.test(isoDate(value));

// Feriados OBLIGATORIOS (no cuentan los puentes turísticos ni los días que cierra la empresa: esos son hábiles para
// el convenio; lo decide el contador).
export function obligatorios(holidays = []) {
  return new Set((Array.isArray(holidays) ? holidays : [])
    .filter((item) => item && validIso(item.fecha) && !/puente|empresa/.test(String(item.tipo || '')))
    .map((item) => isoDate(item.fecha)));
}

// Hábil para vacaciones: no es domingo ni feriado obligatorio (el sábado es hábil, CCT 797 art. 11 a).
export const habil = (iso, feriados = new Set()) => weekday(iso) !== 0 && !feriados.has(isoDate(iso));

// Antigüedad entre la fecha de ingreso y el 31/12 del período: años, meses y días cumplidos.
export function antiguedad(ingreso, periodo) {
  if (!validIso(ingreso)) return null;
  const corte = `${Number(periodo)}-12-31`;
  if (isoDate(ingreso) > corte) return { anios: 0, meses: 0, dias: 0, total: -1, corte, antesDeIngresar: true };
  // Meses cumplidos: el mismo día del mes siguiente al último cumplido ya no entra antes del 1/1 siguiente.
  const fin = addDays(corte, 1);
  const [y1, m1, d1] = isoDate(ingreso).split('-').map(Number);
  let meses = 0;
  while (meses < 1200 && fromUtc(Date.UTC(y1, m1 - 1 + meses + 1, d1)) <= fin) meses += 1;
  const desdeMes = fromUtc(Date.UTC(y1, m1 - 1 + meses, d1));
  const dias = (toUtc(fin) - toUtc(desdeMes)) / DAY;
  const anios = Math.floor(meses / 12);
  meses %= 12;
  const total = (toUtc(corte) - toUtc(ingreso)) / DAY + 1;
  return { anios, meses, dias, total, corte, antesDeIngresar: false };
}

// ¿Cumplió N años al 31/12? (comparando fechas, sin redondeos tipo YEARFRAC).
const cumplio = (ingreso, periodo, anios) => {
  const [y, m, d] = isoDate(ingreso).split('-').map(Number);
  const aniversario = fromUtc(Date.UTC(y + anios, m - 1, d));
  return aniversario <= `${Number(periodo) + 1}-01-01`; // trabajó hasta el 31/12 inclusive
};
const masDe = (ingreso, periodo, anios) => {
  const [y, m, d] = isoDate(ingreso).split('-').map(Number);
  return fromUtc(Date.UTC(y + anios, m - 1, d)) < `${Number(periodo) + 1}-01-01`; // al menos un día más que N años
};

// Días hábiles de trabajo (lunes a viernes, sin feriados obligatorios) entre el ingreso y el 31/12: base del proporcional.
export function diasTrabajados(ingreso, periodo, feriados = new Set()) {
  let n = 0;
  const inicio = isoDate(ingreso) < `${periodo}-01-01` ? `${periodo}-01-01` : isoDate(ingreso);
  for (let day = inicio; day <= `${periodo}-12-31`; day = addDays(day, 1)) {
    const w = weekday(day);
    if (w !== 0 && w !== 6 && !feriados.has(day)) n += 1;
  }
  return n;
}

// Días que corresponden en el período. convenio: texto del legajo (si dice 797 aplica el mínimo de 17).
export function corresponden({ ingreso, periodo, convenio = 'CCT 797/22', feriados = new Set() } = {}) {
  const ant = antiguedad(ingreso, periodo);
  if (!ant) return { dias: null, tipo: 'habiles', regla: 'Falta la fecha de ingreso', antiguedad: null };
  if (ant.antesDeIngresar) return { dias: 0, tipo: 'habiles', regla: 'Ingresó después del 31/12 del período', antiguedad: ant };
  const ccPlastico = /797/.test(String(convenio || ''));
  const seisMeses = cumplio(ingreso, periodo, 0) && (() => {
    const [y, m, d] = isoDate(ingreso).split('-').map(Number);
    return fromUtc(Date.UTC(y, m - 1 + 6, d)) <= `${Number(periodo) + 1}-01-01`;
  })();
  if (!seisMeses) {
    const trabajados = diasTrabajados(ingreso, periodo, feriados);
    return { dias: Math.floor(trabajados / 20), tipo: 'habiles', regla: `Menos de 6 meses: 1 día cada 20 trabajados (${trabajados} días hábiles)`, antiguedad: ant, proporcional: true };
  }
  if (masDe(ingreso, periodo, 20)) return { dias: 35, tipo: 'corridos', regla: 'Más de 20 años: 35 días corridos', antiguedad: ant };
  if (masDe(ingreso, periodo, 10)) return { dias: 28, tipo: 'corridos', regla: 'Más de 10 años: 28 días corridos', antiguedad: ant };
  if (masDe(ingreso, periodo, 5)) return { dias: 21, tipo: 'habiles', regla: 'Más de 5 años: 21 días hábiles', antiguedad: ant };
  if (ccPlastico && cumplio(ingreso, periodo, 2)) return { dias: 17, tipo: 'habiles', regla: 'Convenio del plástico: desde 2 años, mínimo 17 días hábiles', antiguedad: ant };
  return { dias: 14, tipo: 'habiles', regla: 'Hasta 5 años: 14 días hábiles', antiguedad: ant };
}

// Días que consume un tramo: hábiles (sin domingos ni feriados) o corridos.
export function contarDias(desde, hasta, tipo = 'habiles', feriados = new Set()) {
  if (!validIso(desde) || !validIso(hasta) || isoDate(hasta) < isoDate(desde)) return 0;
  if (tipo === 'corridos') return (toUtc(hasta) - toUtc(desde)) / DAY + 1;
  let n = 0;
  for (let day = isoDate(desde); day <= isoDate(hasta); day = addDays(day, 1)) if (habil(day, feriados)) n += 1;
  return n;
}

// Fecha de fin para tomar N días desde «desde».
export function hastaPara(desde, dias, tipo = 'habiles', feriados = new Set()) {
  if (!validIso(desde) || !(Number(dias) > 0)) return '';
  if (tipo === 'corridos') return addDays(desde, Number(dias) - 1);
  let n = 0;
  let day = isoDate(desde);
  for (let guard = 0; guard < 400; guard += 1, day = addDays(day, 1)) {
    if (habil(day, feriados)) n += 1;
    if (n >= Number(dias)) return day;
  }
  return '';
}

// Empieza un lunes, o el siguiente hábil si el lunes de esa semana es feriado (y los días del medio también lo son).
export function inicioValido(desde, feriados = new Set()) {
  if (!validIso(desde)) return { ok: false, motivo: 'Falta la fecha de inicio' };
  const w = weekday(desde);
  if (w === 1 && !feriados.has(isoDate(desde))) return { ok: true };
  if (w === 1) return { ok: false, motivo: 'Ese lunes es feriado: empiezan el siguiente día hábil', sugerida: siguienteHabil(desde, feriados) };
  const lunes = addDays(desde, -((w + 6) % 7));
  if (w !== 0 && feriados.has(lunes) && siguienteHabil(lunes, feriados) === isoDate(desde)) return { ok: true };
  const proximoLunes = addDays(desde, (8 - w) % 7 || 7);
  const sugerida = feriados.has(proximoLunes) ? siguienteHabil(proximoLunes, feriados) : proximoLunes;
  return { ok: false, motivo: 'Las vacaciones empiezan un lunes (o el siguiente hábil si es feriado)', sugerida };
}
export function siguienteHabil(iso, feriados = new Set()) {
  let day = addDays(iso, 1);
  for (let guard = 0; guard < 20 && !habil(day, feriados); guard += 1) day = addDays(day, 1);
  return day;
}

// Cuántos días del tramo caen entre mayo y septiembre (llevan 15 % de recargo) y entre diciembre y febrero.
export function diasPorEpoca(desde, hasta, tipo = 'habiles', feriados = new Set()) {
  const out = { mayoSep: 0, dicFeb: 0 };
  if (!validIso(desde) || !validIso(hasta)) return out;
  for (let day = isoDate(desde); day <= isoDate(hasta); day = addDays(day, 1)) {
    if (tipo !== 'corridos' && !habil(day, feriados)) continue;
    const m = Number(day.slice(5, 7));
    if (m >= 5 && m <= 9) out.mayoSep += 1;
    if (m === 12 || m <= 2) out.dicFeb += 1;
  }
  return out;
}

export const ESTADOS = { pedida: 'Pedida', aprobada: 'Aprobada', rechazada: 'Rechazada', cancelada: 'Cancelada' };
const cuenta = (item) => item && (item.estado === 'aprobada' || item.estado === 'pedida');

// 5/12 (Felipe): en la empresa las vacaciones van por AÑO CALENDARIO: las del período N se toman del 1/1 al 31/12 del
// año N+1 (en 2026 se toman las del 2025). Antes era la ventana de la LCT (1/10 al 30/4).
export const ventana = (periodo) => ({ desde: `${Number(periodo) + 1}-01-01`, hasta: `${Number(periodo) + 1}-12-31` });
/** Período que se toma en un año (el anterior): fecha 2026-03-10 → 2025. */
export const periodoParaFecha = (iso) => (/^\d{4}/.test(String(iso || '')) ? Number(String(iso).slice(0, 4)) - 1 : null);

// Saldo de una persona en un período: corresponden, tomadas, pedidas sin aprobar, próximas y avisos.
export function saldo({ legajo, periodo, items = [], ajuste = null, feriados = new Set(), hoy = '', base = 'real' } = {}) {
  const ingreso = base === 'recibo' && legajo?.ingreso_recibo ? legajo.ingreso_recibo : legajo?.ingreso_real || legajo?.ingreso_recibo;
  const calc = corresponden({ ingreso, periodo, convenio: legajo?.convenio, feriados });
  const manual = ajuste && ajuste.corresponden !== null && ajuste.corresponden !== undefined && ajuste.corresponden !== '' ? Number(ajuste.corresponden) : null;
  const total = (manual ?? calc.dias ?? 0) + Number(ajuste?.arrastre || 0);
  const mine = items.filter((item) => item.legajo_id === legajo?.id && Number(item.periodo) === Number(periodo));
  const aprobadas = mine.filter((item) => item.estado === 'aprobada');
  const tomadas = aprobadas.filter((item) => !item.desde || isoDate(item.desde) <= hoy).reduce((sum, item) => sum + Number(item.dias || 0), 0);
  const proximas = aprobadas.filter((item) => item.desde && isoDate(item.desde) > hoy).sort((a, b) => isoDate(a.desde).localeCompare(isoDate(b.desde)));
  const enProximas = proximas.reduce((sum, item) => sum + Number(item.dias || 0), 0);
  const pedidas = mine.filter((item) => item.estado === 'pedida').reduce((sum, item) => sum + Number(item.dias || 0), 0);
  const pendientes = total - tomadas - enProximas;
  const avisos = [];
  const win = ventana(periodo);
  if (pendientes > 0 && hoy > win.hasta) avisos.push({ nivel: 'alta', texto: `Le quedaron ${pendientes} días del ${periodo} sin tomar en ${Number(periodo) + 1}: consultarlo con el contador` });
  else if (pendientes > 0 && hoy >= `${Number(periodo) + 1}-10-01`) avisos.push({ nivel: 'media', texto: `Tiene ${pendientes} días del ${periodo} para tomar antes del 31/12/${Number(periodo) + 1}` });
  if (pendientes < 0) avisos.push({ nivel: 'media', texto: `Tomó ${-pendientes} días de más (a cuenta del período siguiente)` });
  // Fraccionadas (más de un tramo con fechas): 40 % y al menos 6 días entre diciembre y febrero.
  const tramos = mine.filter((item) => cuenta(item) && item.desde && item.hasta);
  if (tramos.length > 1 && total > 0) {
    const tipo = calc.tipo;
    const dicFeb = tramos.reduce((sum, item) => sum + diasPorEpoca(item.desde, item.hasta, tipo, feriados).dicFeb, 0);
    const minimo = Math.max(6, Math.ceil(total * 0.4));
    if (dicFeb < minimo) avisos.push({ nivel: 'baja', texto: `Fraccionadas: entre diciembre y febrero van al menos ${minimo} días (hay ${dicFeb})` });
  }
  const recargo = tramos.reduce((sum, item) => sum + diasPorEpoca(item.desde, item.hasta, calc.tipo, feriados).mayoSep, 0);
  if (recargo > 0) avisos.push({ nivel: 'baja', texto: `${recargo} días entre mayo y septiembre: llevan 15 % de recargo en el jornal` });
  return { periodo, calc, manual, total, tomadas, pedidas, proximas, enProximas, pendientes, avisos, tipo: calc.tipo, ingresoUsado: ingreso };
}

// Superposiciones dentro de un mismo sector (pedidas o aprobadas que se pisan).
export function superposiciones(items = [], legajos = []) {
  const sector = new Map(legajos.map((item) => [item.id, item.sector || '']));
  const vivos = items.filter((item) => cuenta(item) && item.desde && item.hasta);
  const out = [];
  for (let i = 0; i < vivos.length; i += 1) {
    for (let j = i + 1; j < vivos.length; j += 1) {
      const a = vivos[i];
      const b = vivos[j];
      if (a.legajo_id === b.legajo_id || !sector.get(a.legajo_id) || sector.get(a.legajo_id) !== sector.get(b.legajo_id)) continue;
      if (isoDate(a.desde) <= isoDate(b.hasta) && isoDate(b.desde) <= isoDate(a.hasta)) out.push({ a, b, sector: sector.get(a.legajo_id) });
    }
  }
  return out;
}

// Revisión de un pedido nuevo antes de guardarlo (no frena: avisa).
export function revisarPedido({ legajo, desde, hasta, items = [], legajos = [], feriados = new Set(), tipo = 'habiles' } = {}) {
  const avisos = [];
  const inicio = inicioValido(desde, feriados);
  if (!inicio.ok) avisos.push(`${inicio.motivo}${inicio.sugerida ? ` (por ejemplo el ${fechaCorta(inicio.sugerida)})` : ''}`);
  const dias = contarDias(desde, hasta, tipo, feriados);
  const epoca = diasPorEpoca(desde, hasta, tipo, feriados);
  if (epoca.mayoSep > 0) avisos.push(`${epoca.mayoSep} días entre mayo y septiembre: 15 % de recargo`);
  if (dias > 0 && dias < 6) avisos.push('Los tramos son de al menos 6 días hábiles (procedimiento de la empresa)');
  const nuevo = { id: '_nuevo', legajo_id: legajo?.id, desde, hasta, estado: 'pedida' };
  for (const choque of superposiciones([...items, nuevo], legajos)) {
    if (choque.a.id !== '_nuevo' && choque.b.id !== '_nuevo') continue;
    const otro = choque.a.id === '_nuevo' ? choque.b : choque.a;
    const persona = legajos.find((item) => item.id === otro.legajo_id);
    avisos.push(`Se superpone con ${persona?.nombre || 'otra persona'} (${choque.sector})`);
  }
  return { dias, avisos };
}

export function fechaCorta(iso) {
  if (!validIso(iso)) return '';
  const [y, m, d] = isoDate(iso).split('-');
  return `${d}/${m}/${y.slice(2)}`;
}
