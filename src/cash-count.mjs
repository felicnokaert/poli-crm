// Contar billetes en el cierre de caja (07/12, Felipe: el cierre diario del mostrador de Mar del Plata se cuenta por
// billete). Lógica pura: qué billetes hay por moneda, cuánto suma cada fila y el total, qué se guarda con el cierre
// (cierres_caja.billetes, jsonb) y cómo se muestra un cierre viejo. El total llena «Lo que contaste» del arqueo.

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** Billetes por moneda: los principales siempre a la vista; «otros» plegado (pesos chicos y monedas en un solo importe). */
export const DENOMINACIONES = {
  ARS: { principales: [20000, 10000, 2000, 1000], otros: [500, 200, 100], monedas: true },
  USD: { principales: [100, 50, 20, 10, 5, 1], otros: [], monedas: false },
};

export function denominacionesDe(moneda) {
  return DENOMINACIONES[moneda === 'USD' ? 'USD' : moneda === 'ARS' ? 'ARS' : ''] || null;
}

/** Solo las cajas de efectivo (no bancos) en pesos o dólares tienen «Contar billetes». */
export const puedeContarBilletes = (caja) => !!caja && caja.tipo === 'caja' && !!denominacionesDe(caja.moneda);

/** Cantidad de billetes: entero ≥ 0 (lo que no es número cuenta 0). */
export function parseCantidad(raw) {
  const s = String(raw ?? '').replace(/\D/g, '');
  if (!s) return 0;
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

/** Importe suelto de monedas: acepta «1.250,50» o «1250.5»; negativo o inválido = 0. */
export function parseImporte(raw) {
  const s = String(raw ?? '').replace(/[^\d.,]/g, '');
  if (!s) return 0;
  const sinMiles = /^\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, '') : s;
  const n = Number(sinMiles.includes(',') ? sinMiles.replace(/\./g, '').replace(',', '.') : sinMiles);
  return Number.isFinite(n) && n > 0 ? r2(n) : 0;
}

/**
 * conteo = { '20000': '3', '1000': 5, monedas: '350,50' } (lo que escribieron).
 * Devuelve filas con subtotal, el importe de monedas, el total y cuántos billetes hay.
 */
export function contarBilletes(moneda, conteo = {}) {
  const d = denominacionesDe(moneda);
  if (!d) return { filas: [], monedas: 0, total: 0, billetes: 0, vacio: true };
  const filas = [...d.principales, ...d.otros].map((valor) => {
    const cantidad = parseCantidad(conteo?.[valor] ?? conteo?.[String(valor)]);
    return { valor, cantidad, subtotal: r2(valor * cantidad), otro: d.otros.includes(valor) };
  });
  const monedas = d.monedas ? parseImporte(conteo?.monedas) : 0;
  const total = r2(filas.reduce((s, f) => s + f.subtotal, 0) + monedas);
  const billetes = filas.reduce((s, f) => s + f.cantidad, 0);
  return { filas, monedas, total, billetes, vacio: billetes === 0 && monedas === 0 };
}

/** El total como texto para el campo «Lo que contaste» (parseMonto lo lee: «123000» o «123000.5»). */
export const totalComoTexto = (total) => (Number.isInteger(r2(total)) ? String(r2(total)) : r2(total).toFixed(2));

/** Lo que se guarda con el cierre: solo las filas con billetes, más monedas y el total. null si no se contó nada. */
export function billetesParaGuardar(moneda, conteo = {}) {
  const c = contarBilletes(moneda, conteo);
  if (c.vacio) return null;
  const detalle = {};
  for (const f of c.filas) if (f.cantidad > 0) detalle[String(f.valor)] = f.cantidad;
  const out = { moneda: moneda === 'USD' ? 'USD' : 'ARS', detalle, total: c.total };
  if (c.monedas > 0) out.monedas = c.monedas;
  return out;
}

/** ¿Lo escrito en «Lo que contaste» es lo mismo que suman los billetes? (si lo cambiaron a mano, no se guarda el detalle) */
export const coincideConContado = (total, contado) => Math.abs(r2(total) - r2(contado)) < 0.005;

/** Para mostrar un cierre guardado: filas de mayor a menor valor y el total. null si no hay detalle válido. */
export function resumenBilletes(billetes) {
  if (!billetes || typeof billetes !== 'object' || !billetes.detalle || typeof billetes.detalle !== 'object') return null;
  const filas = Object.entries(billetes.detalle)
    .map(([valor, cantidad]) => ({ valor: Number(valor), cantidad: parseCantidad(cantidad) }))
    .filter((f) => f.valor > 0 && f.cantidad > 0)
    .sort((a, b) => b.valor - a.valor)
    .map((f) => ({ ...f, subtotal: r2(f.valor * f.cantidad) }));
  const monedas = parseImporte(billetes.monedas);
  if (!filas.length && !monedas) return null;
  const total = r2(filas.reduce((s, f) => s + f.subtotal, 0) + monedas);
  return { moneda: billetes.moneda === 'USD' ? 'USD' : 'ARS', filas, monedas, total };
}

/** Nombre corto del billete: «$ 20.000» o «US$ 100». */
export function nombreBillete(valor, moneda) {
  const n = Number(valor).toLocaleString('es-AR');
  return moneda === 'USD' ? `US$ ${n}` : `$ ${n}`;
}

/** Subtotal corto para la fila (sin «,00» si es entero, así entra en el celular): «$ 120.000», «US$ 400», «$ 350,50». */
export function importeCorto(n, moneda) {
  const v = r2(n);
  const t = v.toLocaleString('es-AR', { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 });
  return moneda === 'USD' ? `US$ ${t}` : `$ ${t}`;
}
