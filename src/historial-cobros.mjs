// 10/12 (Felipe): «un módulo historial de cobranzas, como el diario, que se pueda filtrar: busco cliente tal y aparece
// todo su historial, como una planilla simple» + «un score de qué tan cumplidor es ese cliente con nosotros: Saltapor,
// se le facturó hace 34 días y todavía no me pagó, ya está en rojo».
// Lógica pura: buscar en las filas del diario (la planilla de PoliRecibos y el DIARIO real, que solo se lee), sumarle los
// pagos de la app que no estén en el diario, y el puntaje de pago de un cliente de Contabilium.

const norm = (v) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const digitos = (v) => String(v ?? '').replace(/\D/g, '').replace(/^0+/, '');
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const diasEntre = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);

/** «1.000.000», «1000000,50», «$ 874.672,5» → número; si no parece un importe, null. */
export function importeBuscado(q = '') {
  const t = String(q).replace(/[$\s]/g, '');
  if (!/^\d[\d.,]*$/.test(t)) return null;
  let s = t;
  if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else if (/\.\d{1,2}$/.test(s) && (s.match(/\./g) || []).length === 1 && !/,/.test(s)) s = s.replace(/,/g, '');
  else s = s.replace(/[.,]/g, '');
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** ¿La fila coincide con lo buscado? Todas las palabras tienen que estar en cliente, Nº, recibo, OP, banco o cuenta; o el importe (±$1); o el Nº (últimos 4+). */
export function coincide(fila = {}, q = '') {
  const texto = norm(q);
  if (!texto) return true;
  const monto = importeBuscado(q);
  if (monto != null && Math.abs((Number(fila.importe) || 0) - monto) <= 1) return true;
  const d = digitos(q);
  if (d.length >= 4 && [fila.ref, fila.recibo, fila.op].some((v) => { const x = digitos(v); return x.length >= 4 && (x === d || x.endsWith(d) || d.endsWith(x)); })) return true;
  const pajar = norm([fila.cliente, fila.ref, fila.recibo, fila.op, fila.banco, fila.cuenta, fila.tipo].join(' '));
  return texto.split(' ').every((p) => pajar.includes(p));
}

const claveFila = (f) => `${f.fecha}|${r2(f.importe)}|${digitos(f.ref) || norm(f.ref)}|${norm(f.cliente).slice(0, 12)}`;

/**
 * Busca en las filas del diario. La planilla de PoliRecibos manda (es la que se usa); del DIARIO real entra solo lo que
 * no esté ya en la de PoliRecibos (misma fecha, importe, Nº y cliente). Ordena de lo más nuevo a lo más viejo.
 * filtros: { q, desde, hasta, cuenta, limite }
 */
export function buscarHistorial(filas = [], { q = '', desde = '', hasta = '', cuenta = '', limite = 500 } = {}) {
  const vistas = new Set();
  const unicas = [];
  const orden = [...filas].sort((a, b) => (a.fuente === 'prueba' ? 0 : 1) - (b.fuente === 'prueba' ? 0 : 1));
  for (const f of orden) {
    const k = claveFila(f);
    if (vistas.has(k)) continue;
    vistas.add(k);
    unicas.push(f);
  }
  const c = norm(cuenta);
  const encontradas = unicas
    .filter((f) => (!desde || f.fecha >= desde) && (!hasta || f.fecha <= hasta))
    .filter((f) => !c || norm(f.cuenta) === c)
    .filter((f) => coincide(f, q))
    .sort((a, b) => b.fecha.localeCompare(a.fecha) || (b.fila || 0) - (a.fila || 0));
  const total = r2(encontradas.reduce((s, f) => s + (Number(f.importe) || 0), 0));
  const porCuenta = {};
  for (const f of encontradas) { const k = String(f.cuenta || 'Sin cuenta').trim() || 'Sin cuenta'; porCuenta[k] = r2((porCuenta[k] || 0) + (Number(f.importe) || 0)); }
  return { filas: encontradas.slice(0, limite), cantidad: encontradas.length, total, porCuenta, cuentas: [...new Set(unicas.map((f) => String(f.cuenta || '').trim()).filter(Boolean))].sort() };
}

/**
 * Suma los pagos de la app (confirmados o con recibo) que el diario no tiene. Un pago de la app ya está en el diario si
 * coincide el importe (±$1), la fecha (±3 días) y, si los dos tienen Nº, el Nº (últimos 4+).
 * pagos: [{ id, fecha, cliente, referencia, importe, cuenta, estado, recibo }]
 */
export function unirConApp(filas = [], pagos = []) {
  const out = filas.map((f) => ({ ...f, origen: 'diario' }));
  for (const p of pagos) {
    const nro = digitos(p.referencia);
    const igual = out.find((f) => f.origen === 'diario' && Math.abs((Number(f.importe) || 0) - (Number(p.importe) || 0)) <= 1
      && f.fecha && p.fecha && Math.abs(diasEntre(f.fecha, p.fecha)) <= 3
      && (!nro || !digitos(f.ref) || nro.endsWith(digitos(f.ref).slice(-4)) || digitos(f.ref).endsWith(nro.slice(-4))));
    if (igual) { igual.enApp = true; continue; }
    out.push({ origen: 'app', id: p.id, fecha: p.fecha, cliente: p.cliente || '', ref: p.referencia || '', importe: Number(p.importe) || 0, tipo: p.tipo || '', cuenta: p.cuenta || '', recibo: p.recibo || '', op: '', banco: '', estado: p.estado });
  }
  return out.sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
}

// ─────────────────────────── Puntaje de pago (cómo se porta el cliente con nosotros) ───────────────────────────

/** Plazo que se da por bueno si el cliente no tiene uno anotado (Felipe: «nunca leí un plazo de 34 días»). */
export const PLAZO_DIAS = 30;

/**
 * Puntaje 0-100 y semáforo de un cliente:
 * - deudas: comprobantes pendientes de clientBalances (ya sin notas de crédito ni lo anterior al corte; ML no cuenta).
 * - habito: { dias, n } = cuántos días suele tardar en pagar (diasDePago de la proyección de caja), o null.
 * Rojo: algo sin pagar hace más del plazo, o suele pagar a más de 45 días. Amarillo: algo sin pagar hace más de la mitad del
 * plazo, o suele pagar después del plazo. Verde: el resto con datos. Sin facturas ni historia: «Sin datos».
 */
export function puntajePago({ deudas = [], habito = null, today = '', plazo = PLAZO_DIAS } = {}) {
  const abiertas = (deudas || []).filter((d) => !d.old && !d.ml && !d.credit && (Number(d.left ?? d.saldo) || 0) > 0.01 && d.fecha);
  const conDias = abiertas.map((d) => ({ ...d, dias: today ? diasEntre(d.fecha, today) : (Number(d.days) || 0) })).sort((a, b) => b.dias - a.dias);
  const peor = conDias[0] || null;
  const vencidas = conDias.filter((d) => d.dias > plazo);
  const suele = habito && Number.isFinite(Number(habito.dias)) ? Number(habito.dias) : null;
  if (!peor && suele == null) return { puntaje: null, color: 'gris', estado: 'Sin datos', motivos: ['No hay facturas pendientes ni pagos anteriores para medirlo.'], vencidas: [], plazo };
  let puntaje = 100;
  const motivos = [];
  if (peor) {
    if (peor.dias > plazo) puntaje -= Math.min(60, 30 + (peor.dias - plazo) * 2);
    else if (peor.dias > plazo / 2) puntaje -= Math.round((peor.dias - plazo / 2));
    motivos.push(peor.dias > plazo
      ? `Le facturamos hace ${peor.dias} días y todavía no pagó (${[peor.tipo, peor.numero].filter(Boolean).join(' ')}). El plazo es de ${plazo} días.`
      : `Tiene ${conDias.length} comprobante(s) sin pagar; el más viejo es de hace ${peor.dias} días (todavía dentro de los ${plazo}).`);
    if (vencidas.length > 1) { puntaje -= Math.min(15, (vencidas.length - 1) * 5); motivos.push(`${vencidas.length} comprobantes pasaron los ${plazo} días.`); }
  } else motivos.push('No debe nada hoy.');
  if (suele != null) {
    if (suele > 45) puntaje -= Math.min(35, 15 + (suele - 45));
    else if (suele > plazo) puntaje -= Math.round((suele - plazo));
    motivos.push(`Suele pagar a ${suele} días${habito.n ? ` (de ${habito.n} facturas del último año)` : ''}.`);
  } else motivos.push('Todavía no hay pagos anteriores para saber cuánto suele tardar.');
  puntaje = Math.max(0, Math.min(100, Math.round(puntaje)));
  const rojo = (peor && peor.dias > plazo) || (suele != null && suele > 45);
  const amarillo = (peor && peor.dias > plazo / 2) || (suele != null && suele > plazo);
  const color = rojo ? 'rojo' : amarillo ? 'amarillo' : 'verde';
  return { puntaje, color, estado: { rojo: 'Atrasado', amarillo: 'Atento', verde: 'Cumplidor' }[color], motivos, vencidas, peor, suele, plazo };
}

/** Clientes de Contabilium cuyo nombre tiene todas las palabras buscadas (para mostrar su puntaje). */
export function clientesQueCoinciden(clientes = [], q = '', limite = 4) {
  const palabras = norm(q).split(' ').filter((p) => p.length >= 3 && !/^\d+$/.test(p));
  if (!palabras.length) return [];
  return clientes.filter((c) => { const n = norm(c.cliente); return palabras.every((p) => n.includes(p)); }).slice(0, limite);
}
