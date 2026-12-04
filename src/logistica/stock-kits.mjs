// 04/12 (idea de Felipe): STOCK DE KITS. Lo que se dosifica cada día (kits y fraccionados, ej. 10 × KT-R29-1) se acumula
// como stock propio (en Conteo está el tambor, no el kit). Se descuentan las ventas: Mercado Libre = etiquetas escaneadas
// (etq_escaneos, no canceladas) y por fuera = Contabilium canal «directo» (FC/COT suman, NC/NCT restan con signo).
// Ajustes (+) y mermas (−) de Dosificado → Resumen también cuentan; las «salidas» manuales NO (serían doble con la venta).
// Cada SKU cuenta desde su PRIMER dosificado (lo vendido antes salía de otro lado). Lógica pura: la pantalla solo dibuja.

export const norm = (s = '') => String(s).trim().toUpperCase().replace(/\s+/g, '');
const dia = (v) => String(v || '').slice(0, 10);
const restarDias = (hoy, n) => { const d = new Date(`${hoy}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };

/** Ventas por SKU y día. ml: [{creado, estado, lineas:[{sku,qty}]}]; directo: [{codigo, cantidad, signo, fecha}]. */
export function ventasPorDia({ ml = [], directo = [] } = {}) {
  const out = []; // {sku, fecha, cant, canal}
  for (const e of ml) {
    if (!e || e.estado === 'cancelado') continue;
    for (const l of e.lineas || []) if (l?.sku) out.push({ sku: norm(l.sku), fecha: dia(e.creado), cant: Number(l.qty) || 0, canal: 'ml' });
  }
  for (const it of directo) {
    if (!it?.codigo) continue;
    out.push({ sku: norm(it.codigo), fecha: dia(it.fecha), cant: (Number(it.cantidad) || 0) * (Number(it.signo) || 1), canal: 'directo' });
  }
  return out;
}

/**
 * lineas: [{sku, descripcion, cant, fecha, operario}] (dosificado), movs: [{sku, tipo, cantidad, fecha}], ventas: ventasPorDia().
 * Devuelve renglones por SKU dosificado: {sku, descripcion, desde, dosif, ajustes, mermas, vendidoMl, vendidoDirecto, stock,
 * porDia (venta promedio de los últimos `ventana` días), dias (cobertura), estado: 'preparar'|'ok'|'sobra'|'sin-ventas'}.
 */
export function stockKits({ lineas = [], movs = [], ventas = [], hoy = new Date().toISOString().slice(0, 10), ventana = 14, minDias = 3, maxDias = 45 } = {}) {
  const m = new Map();
  for (const l of lineas) {
    const sku = norm(l.sku); if (!sku) continue;
    const r = m.get(sku) || { sku, descripcion: l.descripcion || '', desde: dia(l.fecha), dosif: 0, ajustes: 0, mermas: 0, vendidoMl: 0, vendidoDirecto: 0, recientes: 0 };
    r.dosif += Number(l.cant) || 0;
    if (dia(l.fecha) < r.desde) r.desde = dia(l.fecha);
    if (!r.descripcion && l.descripcion) r.descripcion = l.descripcion;
    m.set(sku, r);
  }
  for (const mv of movs) {
    const r = m.get(norm(mv.sku)); if (!r) continue;
    if (mv.tipo === 'ajuste') r.ajustes += Number(mv.cantidad) || 0;
    else if (mv.tipo === 'merma') r.mermas += Number(mv.cantidad) || 0;
  }
  const corte = restarDias(hoy, ventana);
  for (const v of ventas) {
    const r = m.get(v.sku); if (!r || v.fecha < r.desde) continue;
    if (v.canal === 'ml') r.vendidoMl += v.cant; else r.vendidoDirecto += v.cant;
    if (v.fecha > corte) r.recientes += v.cant;
  }
  return [...m.values()].map((r) => {
    const stock = r.dosif + r.ajustes - r.mermas - r.vendidoMl - r.vendidoDirecto;
    const diasConDatos = Math.max(1, Math.min(ventana, Math.round((Date.parse(`${hoy}T12:00:00Z`) - Date.parse(`${r.desde}T12:00:00Z`)) / 86400000) + 1));
    const porDia = r.recientes > 0 ? r.recientes / diasConDatos : 0;
    const dias = porDia > 0 ? stock / porDia : null;
    const estado = porDia === 0 ? (stock <= 0 ? 'preparar' : 'sin-ventas') : stock <= 0 || dias < minDias ? 'preparar' : dias > maxDias ? 'sobra' : 'ok';
    const { recientes, ...resto } = r;
    return { ...resto, stock, porDia, dias, estado };
  }).sort((a, b) => ORDEN[a.estado] - ORDEN[b.estado] || (a.dias ?? Infinity) - (b.dias ?? Infinity) || a.sku.localeCompare(b.sku));
}
const ORDEN = { preparar: 0, ok: 1, sobra: 2, 'sin-ventas': 3 };

/** Avisos simples para Diego: qué preparar y qué sobra (el «desbalance» de Felipe: hay 200 de R29 y se vende 608). */
export function avisosKits(filas = []) {
  const n = (x) => (Math.round(x * 10) / 10).toLocaleString('es-AR');
  const preparar = filas.filter((f) => f.estado === 'preparar').map((f) => `Preparar ${f.sku}: ${f.stock <= 0 ? 'no queda' : `quedan ${n(f.stock)}`}${f.porDia ? ` (se venden ≈${n(f.porDia)} por día)` : ''}`);
  const sobra = filas.filter((f) => f.estado === 'sobra').map((f) => `Sobra ${f.sku}: ${n(f.stock)} (${f.dias > 365 ? 'más de 1 año' : `≈${Math.round(f.dias)} días`} de venta)`);
  return { preparar, sobra, desbalance: preparar.length > 0 && sobra.length > 0 };
}
