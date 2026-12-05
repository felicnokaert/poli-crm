// Gastos (02/12, Felipe: «pasar de ganancia bruta a ganancia neta»). Lógica pura: validar un gasto, pasarlo a USD sin IVA
// y armar el tablero (por categoría, por empresa y por mes, contra el mes anterior) y la ganancia neta por empresa.
// Tablas: gastos y gasto_categorias (migración 20261202_gastos.sql). Archivos en el bucket privado «gastos».
// 07/12: gastos.impuestos (alícuota, si el IVA es crédito fiscal, percepciones, impuesto interno; migración
// 20261207_costos_impuestos.sql) → costo real (src/cost-taxes.mjs gastoTaxes). Sin impuestos, total − IVA como siempre.
import { gastoImpuestos, gastoTaxes } from './cost-taxes.mjs';

export const EMPRESAS = [['POLIPLAST', 'Poliplast'], ['COMARG', 'Comarg'], ['FOAMFACTORY', 'Foam Factory'], ['POLIOCHO', 'Poliocho']];
export const DEPOSITOS = ['Villa Domínico', 'Mar del Plata']; // 4/12: Berazategui ya no es depósito.
export const MEDIOS_PAGO = ['Efectivo', 'Transferencia', 'Tarjeta de débito', 'Tarjeta de crédito', 'Cheque', 'Mercado Pago'];
// Las mismas de la migración (si la tabla de categorías no responde, se usan estas).
export const CATEGORIAS_BASE = [
  ['envios', 'Envíos, fletes y transporte'], ['combustible', 'Combustible (nafta)'], ['luz', 'Luz'], ['gas', 'Gas'], ['agua', 'Agua'],
  ['grupo-electrogeno', 'Grupo electrógeno'], ['viaticos', 'Viáticos'], ['comida', 'Comida'], ['indumentaria', 'Indumentaria'],
  ['alquiler', 'Alquiler'], ['mantenimiento', 'Mantenimiento'], ['sueldos', 'Sueldos y cargas (solo total)'], ['impuestos', 'Impuestos y tasas'],
  ['servicios', 'Servicios (internet y teléfono)'], ['publicidad', 'Publicidad'], ['varios', 'Varios'],
].map(([id, nombre], index) => ({ id, nombre, orden: (index + 1) * 10, activa: true }));

export const empresaName = (code) => Object.fromEntries(EMPRESAS)[code] || code || '—';
export const slugCategoria = (text) => String(text || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

/** Número escrito a mano («1.234,56», «1234.5», «$ 12.000») → número o null. */
export function parseAmount(value) {
  if (value == null || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  let text = String(value).replace(/[^\d,.-]/g, '');
  if (!text) return null;
  if (/,\d{1,2}$/.test(text)) text = text.replace(/\./g, '').replace(',', '.');
  else if (/\.\d{3}$/.test(text) || /\.\d{3}\./.test(text)) text = text.replace(/\./g, '');
  else text = text.replace(/,/g, '');
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Formulario → fila para la tabla gastos, o { error } con una línea en castellano. */
export function gastoRow(form = {}, { email = '', tc = 0, categorias = CATEGORIAS_BASE } = {}) {
  const total = parseAmount(form.total);
  const iva = parseAmount(form.iva);
  const fecha = String(form.fecha || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return { error: 'Falta la fecha.' };
  if (!EMPRESAS.some(([id]) => id === form.empresa)) return { error: 'Elegí la empresa del grupo.' };
  if (!categorias.some((cat) => cat.id === form.categoria)) return { error: 'Elegí la categoría.' };
  if (total == null || total <= 0) return { error: 'Falta el total (mayor que cero).' };
  if (iva != null && (iva < 0 || iva > total)) return { error: 'El IVA no puede ser mayor que el total.' };
  if (form.deposito && !DEPOSITOS.includes(form.deposito)) return { error: 'Depósito desconocido.' };
  const clean = (text, max = 200) => (String(text || '').trim().slice(0, max) || null);
  const impuestos = gastoImpuestos(form);
  if (impuestos && gastoTaxes({ total, iva: iva || 0, impuestos }).neto < 0) return { error: 'IVA, percepciones e impuesto interno suman más que el total.' };
  return {
    row: {
      fecha, empresa: form.empresa, deposito: form.deposito || null, categoria: form.categoria,
      proveedor: clean(form.proveedor, 160), cuit: String(form.cuit || '').replace(/[^\d]/g, '').slice(0, 11) || null, numero: clean(form.numero, 60),
      descripcion: clean(form.descripcion, 300), moneda: form.moneda === 'USD' ? 'USD' : 'ARS', total: Math.round(total * 100) / 100,
      iva: iva == null ? null : Math.round(iva * 100) / 100, tc: tc > 0 ? tc : null,
      medio_pago: clean(form.medio_pago, 60), caja: clean(form.caja, 80),
      comprobante_path: form.comprobante_path || null, comprobante_tipo: form.comprobante_path ? (['ticket', 'factura'].includes(form.comprobante_tipo) ? form.comprobante_tipo : 'otro') : null,
      leido_ia: Boolean(form.leido_ia), cargado_por: String(email || '').toLowerCase(),
      ...(impuestos ? { impuestos } : {}),
    },
  };
}

/** Costo real de un gasto en USD (sin el IVA y las percepciones que se recuperan; con impuestos cargados, src/cost-taxes.mjs) (ARS ÷ el dólar del día de carga, o el de hoy si no lo tiene). null si no hay dólar. */
export function gastoUsd(gasto = {}, rateNow = 0) {
  const neto = gastoTaxes(gasto).costoReal;
  if (gasto.moneda === 'USD') return neto;
  const rate = Number(gasto.tc) > 0 ? Number(gasto.tc) : rateNow;
  return rate > 0 ? neto / rate : null;
}
export const gastoArs = (gasto = {}, rateNow = 0) => {
  const neto = gastoTaxes(gasto).costoReal;
  if (gasto.moneda !== 'USD') return neto;
  const rate = Number(gasto.tc) > 0 ? Number(gasto.tc) : rateNow;
  return rate > 0 ? neto * rate : null;
};

const month = (fecha) => String(fecha || '').slice(0, 7);
export function previousMonth(yyyymm) {
  const [year, mm] = String(yyyymm).split('-').map(Number);
  return mm === 1 ? `${year - 1}-12` : `${year}-${String(mm - 1).padStart(2, '0')}`;
}
const pct = (a, b) => (b ? Math.round(((a - b) / Math.abs(b)) * 100) : null);
const round2 = (value) => Math.round(value * 100) / 100;

/** Tablero de un mes (AAAA-MM): total USD sin IVA, por categoría, por empresa y por mes (últimos 6), contra el anterior. */
export function gastosTablero(gastos = [], mes, { rate = 0, categorias = CATEGORIAS_BASE } = {}) {
  const live = gastos.filter((gasto) => !gasto.anulado);
  const prev = previousMonth(mes);
  const sum = (rows) => rows.reduce((acc, row) => { const usd = gastoUsd(row, rate); if (usd == null) acc.sinDolar += 1; else acc.usd += usd; return acc; }, { usd: 0, sinDolar: 0 });
  const nowRows = live.filter((row) => month(row.fecha) === mes);
  const prevRows = live.filter((row) => month(row.fecha) === prev);
  const group = (key, labelOf) => {
    const keys = new Set([...nowRows, ...prevRows].map((row) => row[key] || ''));
    return [...keys].map((id) => {
      const a = sum(nowRows.filter((row) => (row[key] || '') === id)).usd;
      const b = sum(prevRows.filter((row) => (row[key] || '') === id)).usd;
      return { id, label: labelOf(id), usd: round2(a), antes: round2(b), cambio: pct(a, b) };
    }).sort((x, y) => y.usd - x.usd || y.antes - x.antes);
  };
  const catName = Object.fromEntries(categorias.map((cat) => [cat.id, cat.nombre]));
  const total = sum(nowRows);
  const antes = sum(prevRows);
  const meses = [];
  let cursor = mes;
  for (let index = 0; index < 6; index += 1) {
    const rows = live.filter((row) => month(row.fecha) === cursor);
    meses.unshift({ mes: cursor, usd: round2(sum(rows).usd), cantidad: rows.length });
    cursor = previousMonth(cursor);
  }
  return {
    mes, total: round2(total.usd), antes: round2(antes.usd), cambio: pct(total.usd, antes.usd), cantidad: nowRows.length, sinDolar: total.sinDolar,
    sinComprobante: nowRows.filter((row) => !row.comprobante_path).length,
    porCategoria: group('categoria', (id) => catName[id] || id || 'Sin categoría'),
    porEmpresa: group('empresa', empresaName),
    porDeposito: group('deposito', (id) => id || 'Sin depósito'),
    meses,
  };
}

/** Ganancia neta por empresa = ganancia bruta (src/profit.mjs, byCompany) − gastos del mes (USD sin IVA). */
export function gananciaNeta(byCompany = [], gastos = [], mes, { rate = 0 } = {}) {
  const live = gastos.filter((gasto) => !gasto.anulado && month(gasto.fecha) === mes);
  const filas = EMPRESAS.map(([id, label]) => {
    const bruta = byCompany.find((row) => row.id === id) || null;
    const propios = live.filter((gasto) => gasto.empresa === id);
    const gastoUsdTotal = propios.reduce((acc, gasto) => acc + (gastoUsd(gasto, rate) || 0), 0);
    const ganancia = bruta ? bruta.ganancia : 0;
    return {
      id, label, venta: bruta ? bruta.venta : 0, bruta: round2(ganancia), gastos: round2(gastoUsdTotal), neta: round2(ganancia - gastoUsdTotal),
      cobertura: bruta ? bruta.cobertura : null, cantidadGastos: propios.length,
    };
  }).filter((row) => row.venta || row.gastos);
  const total = filas.reduce((acc, row) => ({ venta: acc.venta + row.venta, bruta: acc.bruta + row.bruta, gastos: acc.gastos + row.gastos, neta: acc.neta + row.neta }), { venta: 0, bruta: 0, gastos: 0, neta: 0 });
  return { filas, total: { venta: round2(total.venta), bruta: round2(total.bruta), gastos: round2(total.gastos), neta: round2(total.neta) } };
}

/** Ruta del archivo en el bucket: AAAA-MM/<aleatorio>.<ext> (sin nombres de personas ni de proveedores). */
export function comprobantePath(fecha, file = {}, random = () => Math.random().toString(36).slice(2, 10)) {
  const ext = /pdf/i.test(file.type || '') ? 'pdf' : /png/i.test(file.type || '') ? 'png' : /webp/i.test(file.type || '') ? 'webp' : /heic/i.test(file.type || '') ? 'heic' : 'jpg';
  const day = /^\d{4}-\d{2}/.test(String(fecha || '')) ? String(fecha).slice(0, 7) : new Date().toISOString().slice(0, 7);
  return `${day}/${Date.now().toString(36)}-${random()}.${ext}`;
}
