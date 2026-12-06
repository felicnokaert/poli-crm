// Planilla de cajas (06/12, Felipe): la rendición del Mostrador que sale por mail, pero UNA sola planilla en la app con una
// fila por día hábil. Lógica pura (sin red): reusa armarRendicion (src/cierre-mostrador.mjs) para cada día, así las cuentas
// son las mismas que las del mail. Pesos y dólares nunca se suman.
import { armarRendicion, esCajaMostrador, fechaLarga, filasExcel } from './cierre-mostrador.mjs';

/** Tope de días por consulta: cada día pide saldos_cajas_al a la base. */
export const MAX_DIAS = 31;
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const noonMs = (f) => Date.parse(`${f}T12:00:00Z`);
const sumarDias = (f, d) => new Date(noonMs(f) + d * 86400000).toISOString().slice(0, 10);

/** Primer y último día de un mes «AAAA-MM». */
export function rangoDeMes(mes) {
  if (!/^\d{4}-\d{2}$/.test(mes || '')) return null;
  const [y, m] = mes.split('-').map(Number);
  return { desde: `${mes}-01`, hasta: new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10) };
}

/** Recorta el rango a MAX_DIAS (los más recientes) y a hoy. Devuelve { desde, hasta, recortado }. */
export function acotarRango(desde, hasta, hoy) {
  if (!DATE.test(desde || '') || !DATE.test(hasta || '')) return null;
  let d = desde; let h = hasta; let recortado = false;
  if (d > h) [d, h] = [h, d];
  if (hoy && h > hoy) h = hoy;
  if (d > h) return { desde: h, hasta: h, recortado: false };
  const dias = Math.round((noonMs(h) - noonMs(d)) / 86400000) + 1;
  if (dias > MAX_DIAS) { d = sumarDias(h, -(MAX_DIAS - 1)); recortado = true; }
  return { desde: d, hasta: h, recortado };
}

/** Lunes a viernes. Los feriados no se conocen acá: un día sin cierre ni movimiento se oculta. */
export function esDiaHabil(fecha) { const d = new Date(noonMs(fecha)).getUTCDay(); return d >= 1 && d <= 5; }

/** Todos los días del rango (los hábiles, más los de fin de semana si hubo cierre). */
export function diasDelRango(desde, hasta, conCierre = new Set()) {
  const out = [];
  for (let f = desde; f <= hasta; f = sumarDias(f, 1)) if (esDiaHabil(f) || conCierre.has(f)) out.push(f);
  return out;
}

/**
 * Arma la planilla. cajas: recibos.cajas; cierres: cierres_caja del rango (todas las cajas); saldosPorDia: { [fecha]: filas de
 * saldos_cajas_al } (solo hace falta para los días con cajas sin cerrar); nombres: { [user_id]: nombre }.
 * Devuelve { dias: [{ fecha, rend, estado, fisico, resinplast, imperpur, sistema, diferencia, dolares, por }], totales }.
 */
export function armarPlanilla({ desde, hasta, cajas = [], cierres = [], saldosPorDia = {}, nombres = {}, ocultarVacios = true } = {}) {
  const ids = new Set((cajas || []).filter(esCajaMostrador).map((c) => c.id));
  const porDia = new Map();
  for (const c of cierres || []) { if (!ids.has(c.caja_id)) continue; const l = porDia.get(c.fecha) || []; l.push(c); porDia.set(c.fecha, l); }
  const dias = [];
  for (const fecha of diasDelRango(desde, hasta, new Set(porDia.keys()))) {
    const cierresDia = porDia.get(fecha) || [];
    const rend = armarRendicion({ fecha, cajas, saldos: saldosPorDia[fecha] || [], cierres: cierresDia, nombres });
    if (!rend.hayCajas) continue;
    const movio = rend.pesos.totalSistema !== 0 || (rend.dolares && rend.dolares.totalSistema !== 0);
    if (ocultarVacios && !rend.cerradas && !movio) continue; // día sin cierre ni movimiento (feriado o sin actividad)
    const estado = rend.completa ? 'cerrado' : (rend.cerradas ? 'parcial' : 'sin cerrar');
    const p = rend.pesos;
    dias.push({
      fecha, rend, estado, por: rend.por,
      fisico: p.totalFisico, resinplast: p.resinplast, imperpur: p.imperpur, hayImperpur: p.hayImperpur,
      sistema: p.totalSistema, diferencia: p.diferencia, dolares: rend.dolares,
    });
  }
  return { dias, totales: totalesPlanilla(dias) };
}

/** Totales del período: pesos y dólares por separado. La diferencia solo suma los días contados. */
export function totalesPlanilla(dias) {
  const t = {
    dias: dias.length, cerrados: 0, sinCerrar: 0, conDiferencia: 0,
    pesos: { fisico: 0, sistema: 0, diferencia: 0, resinplast: 0, imperpur: 0 },
    dolares: { fisico: 0, sistema: 0, diferencia: 0, dias: 0 },
  };
  for (const d of dias) {
    if (d.estado === 'cerrado') t.cerrados += 1; else t.sinCerrar += 1;
    if (d.diferencia !== null && Math.abs(d.diferencia) >= 0.005) t.conDiferencia += 1;
    t.pesos.sistema = r2(t.pesos.sistema + d.sistema);
    t.pesos.resinplast = r2(t.pesos.resinplast + d.resinplast);
    t.pesos.imperpur = r2(t.pesos.imperpur + d.imperpur);
    if (d.fisico !== null) { t.pesos.fisico = r2(t.pesos.fisico + d.fisico); t.pesos.diferencia = r2(t.pesos.diferencia + (d.diferencia || 0)); }
    if (d.dolares) {
      t.dolares.dias += 1;
      t.dolares.sistema = r2(t.dolares.sistema + d.dolares.totalSistema);
      if (d.dolares.totalFisico !== null) { t.dolares.fisico = r2(t.dolares.fisico + d.dolares.totalFisico); t.dolares.diferencia = r2(t.dolares.diferencia + (d.dolares.diferencia || 0)); }
    }
  }
  return t;
}

/** Filas del Excel único: un bloque por día (mismo formato que la rendición de cada día), separados por una fila en blanco. */
export function filasPlanilla(dias, { desde, hasta } = {}) {
  const filas = [];
  filas.push({ celdas: ['Planilla de cajas · Mostrador Mar del Plata', null, null], estilo: 'titulo' });
  filas.push({ celdas: ['Período', `${fechaLarga(desde)} al ${fechaLarga(hasta)}`, null], estilo: '' });
  if (!dias.length) filas.push({ celdas: ['Sin días en el período', null, null], estilo: '' });
  for (const d of dias) {
    filas.push({ celdas: ['', null, null], estilo: '' });
    filas.push({ celdas: [`Día ${fechaLarga(d.fecha)} · ${d.estado}`, null, null], estilo: 'dia' });
    filas.push(...filasExcel(d.rend).slice(1)); // sin el título repetido
  }
  return filas;
}

export const nombreArchivoPlanilla = (desde, hasta) => `Planilla de cajas Mostrador MdP ${fechaLarga(desde).replace(/\//g, '-')} a ${fechaLarga(hasta).replace(/\//g, '-')}.xlsx`;

/** Pasa las filas a un libro de ExcelJS (misma presentación que el Excel de la rendición). Devuelve el buffer. */
export async function excelPlanilla(dias, rango, ExcelJS) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Grupo Poliplast';
  const ws = wb.addWorksheet('Planilla de cajas');
  ws.columns = [{ width: 34 }, { width: 14 }, { width: 18 }];
  const plata = '"$" #,##0.00';
  for (const fila of filasPlanilla(dias, rango)) {
    const row = ws.addRow(fila.celdas.map((v) => (v === null ? null : v)));
    const [a, b, c] = [row.getCell(1), row.getCell(2), row.getCell(3)];
    if (fila.estilo === 'titulo') a.font = { bold: true, size: 14 };
    if (fila.estilo === 'seccion') a.font = { bold: true };
    if (fila.estilo === 'dia') for (const cell of [a, b, c]) { cell.font = { bold: true, size: 12 }; cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE6E6E6' } }; }
    if (fila.estilo === 'encabezado') for (const cell of [a, b, c]) { cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }; cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF242424' } }; }
    if (['plata', 'total', 'diferencia', 'diferencia-mal'].includes(fila.estilo)) { c.numFmt = plata; if (typeof a.value === 'number') a.numFmt = plata; }
    if (fila.estilo === 'total' || fila.estilo === 'diferencia') { a.font = { bold: true }; c.font = { bold: true }; }
    if (fila.estilo === 'diferencia-mal') { a.font = { bold: true }; c.font = { bold: true, color: { argb: 'FFC62828' } }; }
  }
  return wb.xlsx.writeBuffer();
}
