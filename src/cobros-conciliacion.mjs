// Conciliación bancaria y cruce con el DIARIO (03/12): copia de PoliRecibos (web/src/lib/conciliacion.ts y diario-cruce.ts)
// en funciones puras. El Excel se lee en el navegador (la misma librería xlsx del mapa) y se pasa a filas de texto.
// El DIARIO real es SOLO LECTURA: se sube una copia y nunca se escribe en ella.

const r2 = (n) => Math.round(n * 100) / 100;
const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

/** "1.234,56", "1,234.56", "-1234.5", "(1.234,56)", "$ 1.234,56 -" → número (o null). */
export function numeroBanco(raw) {
  if (raw == null) return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? r2(raw) : null;
  let s = String(raw).trim();
  if (!s || s === '-') return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (/-\s*$/.test(s)) { neg = true; s = s.replace(/-\s*$/, ''); }
  if (/^-/.test(s.trim())) neg = true;
  s = s.replace(/[^\d.,]/g, '');
  if (!s || !/\d/.test(s)) return null;
  const ultPunto = s.lastIndexOf('.');
  const ultComa = s.lastIndexOf(',');
  if (ultPunto >= 0 && ultComa >= 0) s = ultComa > ultPunto ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (ultComa >= 0) s = /,\d{1,2}$/.test(s) && (s.match(/,/g) || []).length === 1 ? s.replace(',', '.') : s.replace(/,/g, '');
  else if (ultPunto >= 0) s = /\.\d{1,2}$/.test(s) && (s.match(/\./g) || []).length === 1 ? s : s.replace(/\./g, '');
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return r2(neg ? -Math.abs(n) : n);
}

/** "26/11/2026", "26-11-26", "2026-11-26", "26/11/2026 14:35" → YYYY-MM-DD (o null). */
export function fechaBanco(raw) {
  if (!raw) return null;
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : raw.toISOString().slice(0, 10);
  const s = String(raw).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  let y; let mo; let d;
  if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; } else {
    m = s.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})/);
    if (!m) return null;
    d = +m[1]; mo = +m[2]; y = +m[3]; if (y < 100) y += 2000;
  }
  if (y < 2015 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function celdas(linea, sep) {
  const out = []; let cur = ''; let q = false;
  for (let i = 0; i < linea.length; i += 1) {
    const c = linea[i];
    if (c === '"') { if (q && linea[i + 1] === '"') { cur += '"'; i += 1; } else q = !q; } else if (c === sep && !q) { out.push(cur.trim()); cur = ''; } else cur += c;
  }
  out.push(cur.trim());
  return out;
}
function detectarSeparador(lineas) {
  const muestra = lineas.slice(0, 30).join('\n');
  const cuenta = (c) => (muestra.match(new RegExp(c === '\t' ? '\\t' : `\\${c}`, 'g')) || []).length;
  const cand = [[';', cuenta(';')], ['\t', cuenta('\t')], [',', cuenta(',')]].sort((a, b) => b[1] - a[1]);
  return cand[0][1] > 0 ? cand[0][0] : ';';
}
function mapearEncabezado(cols) {
  const m = { fecha: -1, desc: -1, debito: -1, credito: -1, importe: -1, saldo: -1 };
  cols.forEach((c, i) => {
    const n = norm(c);
    if (m.fecha < 0 && /^(fecha|fec|date|f operacion|fecha operacion|fecha mov)/.test(n)) m.fecha = i;
    else if (m.saldo < 0 && /saldo|balance/.test(n)) m.saldo = i;
    else if (m.debito < 0 && /debito|debitos|egreso|egresos|retiro|salida|debe/.test(n)) m.debito = i;
    else if (m.credito < 0 && /credito|creditos|ingreso|ingresos|deposito|entrada|haber/.test(n)) m.credito = i;
    else if (m.importe < 0 && /^(importe|monto|valor|amount)/.test(n)) m.importe = i;
    else if (m.desc < 0 && /descripcion|concepto|detalle|movimiento|referencia|leyenda|observacion/.test(n)) m.desc = i;
  });
  if (m.fecha < 0) return null;
  if (m.importe < 0 && m.debito < 0 && m.credito < 0) return null;
  return m;
}

/** Filas de una hoja de Excel (celdas como vienen) → texto con tabulaciones que entiende leerExtracto. */
export function filasATexto(filas = []) {
  const celda = (v) => {
    if (v == null) return '';
    if (v instanceof Date) return `${String(v.getUTCDate()).padStart(2, '0')}/${String(v.getUTCMonth() + 1).padStart(2, '0')}/${v.getUTCFullYear()}`;
    if (typeof v === 'number') return String(v).replace('.', ',');
    return String(v).replace(/[\t\r\n]+/g, ' ').trim();
  };
  return filas.map((f) => (f || []).map(celda).join('\t')).join('\n');
}

/** Lee un extracto en texto (CSV con ; , o tabulación, o pegado del home banking). libro=true: libro mayor (Debe = entró). */
export function leerExtracto(texto, { libro = false } = {}) {
  const avisos = [];
  const lineas = String(texto || '').replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  if (lineas.length < 2) return { filas: [], avisos: ['El archivo está vacío o tiene una sola línea.'], columnas: '' };
  const sep = detectarSeparador(lineas);
  const tabla = lineas.map((l) => celdas(l, sep));
  let hIdx = -1; let mapa = null;
  for (let i = 0; i < Math.min(tabla.length, 40); i += 1) {
    const mm = mapearEncabezado(tabla[i]);
    if (mm) { hIdx = i; mapa = mm; break; }
  }
  if (!mapa) {
    avisos.push('No encontré los títulos de columna: supuse fecha + descripción + importe + saldo.');
    const w = Math.max(...tabla.slice(0, 20).map((r) => r.length));
    mapa = { fecha: 0, desc: 1, debito: -1, credito: -1, importe: w >= 4 ? w - 2 : w - 1, saldo: w >= 4 ? w - 1 : -1 };
    hIdx = -1;
  }
  const columnas = `fecha=${mapa.fecha} descripción=${mapa.desc} ${mapa.importe >= 0 ? `importe=${mapa.importe}` : `débito=${mapa.debito} crédito=${mapa.credito}`} saldo=${mapa.saldo}`;
  const filas = [];
  let ignoradas = 0;
  for (let i = hIdx + 1; i < tabla.length; i += 1) {
    const r = tabla[i];
    const fecha = fechaBanco(r[mapa.fecha]);
    if (!fecha) { ignoradas += 1; continue; }
    let importe = null;
    if (mapa.importe >= 0) importe = numeroBanco(r[mapa.importe]);
    else {
      const d = mapa.debito >= 0 ? numeroBanco(r[mapa.debito]) : null;
      const c = mapa.credito >= 0 ? numeroBanco(r[mapa.credito]) : null;
      if (d != null || c != null) importe = r2((c ?? 0) - Math.abs(d ?? 0));
      if (importe != null && libro) importe = -importe;
    }
    if (importe == null || importe === 0) { ignoradas += 1; continue; }
    filas.push({
      orden: filas.length, fecha,
      descripcion: (mapa.desc >= 0 ? r[mapa.desc] || '' : r.filter((_, k) => k !== mapa.fecha).join(' ')).replace(/\s+/g, ' ').trim().slice(0, 200),
      importe, saldo: mapa.saldo >= 0 ? numeroBanco(r[mapa.saldo]) : null,
    });
  }
  if (ignoradas > 0) avisos.push(`${ignoradas} línea(s) sin fecha o sin importe se ignoraron (títulos, totales, saldos).`);
  if (!filas.length) avisos.push('No pude leer ningún movimiento: revisá que el archivo sea el extracto con fecha e importe.');
  return { filas, avisos, columnas };
}

const dias = (a, b) => Math.abs(Math.round((Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / 86400000));

/** Empareja uno a uno: mismo importe (±1 centavo), mismo signo y fecha a ≤ tolerancia días; gana el par más cercano. */
export function cruzar(filas = [], sistema = [], tolerancia = 3) {
  const pares = [];
  for (const f of filas) for (const s of sistema) {
    if (Math.sign(f.importe) !== Math.sign(s.importe)) continue;
    if (Math.abs(f.importe - s.importe) > 0.011) continue;
    const d = dias(f.fecha, s.fecha);
    if (d <= tolerancia) pares.push({ fila: f.id, clave: s.clave, d });
  }
  pares.sort((a, b) => a.d - b.d);
  const usadasF = new Set(); const usadasS = new Set(); const out = new Map();
  for (const p of pares) {
    if (usadasF.has(p.fila) || usadasS.has(p.clave)) continue;
    usadasF.add(p.fila); usadasS.add(p.clave); out.set(p.fila, p.clave);
  }
  return out;
}

/** Resultado de la conciliación: qué coincide, qué está en el banco y no en el sistema, y al revés. */
export function conciliar(filas = [], sistema = [], { ignoradas = new Set(), tolerancia = 3 } = {}) {
  const conId = filas.map((f, i) => ({ ...f, id: f.id ?? String(i) }));
  const activas = conId.filter((f) => !ignoradas.has(f.id));
  const pares = cruzar(activas, sistema, tolerancia);
  const porClave = new Map(sistema.map((s) => [s.clave, s]));
  const usadas = new Set(pares.values());
  return {
    coinciden: activas.filter((f) => pares.has(f.id)).map((f) => ({ fila: f, sistema: porClave.get(pares.get(f.id)) })),
    soloBanco: activas.filter((f) => !pares.has(f.id)),
    soloSistema: sistema.filter((s) => !usadas.has(s.clave)),
    ignoradas: conId.filter((f) => ignoradas.has(f.id)),
  };
}

// ─────────────────────────── Cruce con el DIARIO ───────────────────────────

const MESES = { enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12 };
const iso = (y, m, d) => (y >= 2015 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null);
const normD = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9. ]/g, ' ').replace(/\s+/g, ' ').trim();

export function fechaDiario(v) {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : iso(v.getUTCFullYear(), v.getUTCMonth() + 1, v.getUTCDate());
  const s = normD(v);
  if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2}) ([a-z]+) (\d{4})$/);
  if (m && MESES[m[2]]) return iso(+m[3], MESES[m[2]], +m[1]);
  m = s.match(/^(\d{1,2})[ /.-](\d{1,2})[ /.-](\d{2,4})/);
  if (m) return iso(+m[3] < 100 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
  return null;
}

/** Importe del diario: número, "1.907.202.00" (miles con punto y centavos con punto), "6.747.224,50" o "1,234.56". */
export function importeDiario(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? r2(v) : null;
  const s = String(v ?? '').trim().replace(/[$\s]/g, '');
  if (!s) return null;
  if (/^\d{1,3}(\.\d{3})*\.\d{2}$/.test(s) && (s.match(/\./g) || []).length >= 2) return r2(Number(s.replace(/\.(?=\d{3}(\.|$))/g, '')));
  return numeroBanco(s);
}

const COLUMNAS = [['fecha', 'fecha'], ['cliente', 'cliente'], ['ref', 'ref.'], ['importe', 'importe'], ['tipo', 'tipo'], ['cuenta', 'cuenta'], ['recibo', 'recibo cliente'], ['op', 'orden de pago'], ['banco', 'banco emisor'], ['propio', 'bco propio']];

/** Lee la hoja «Recibos» del DIARIO ya pasada a filas (Excel) o un texto pegado (CSV/TSV). */
export function leerDiario(origen) {
  let tabla;
  if (Array.isArray(origen)) tabla = origen;
  else {
    const lineas = String(origen || '').replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
    const sep = (lineas[0]?.match(/\t/g)?.length ?? 0) > (lineas[0]?.match(/;/g)?.length ?? 0) ? '\t' : ';';
    tabla = lineas.map((l) => l.split(sep));
  }
  const h = tabla.findIndex((r) => (r || []).some((c) => normD(c) === 'fecha') && (r || []).some((c) => normD(c) === 'cliente'));
  if (h < 0) return { filas: [], avisos: ['No encontré los títulos FECHA y CLIENTE: subí la hoja «Recibos» del DIARIO.'], ignoradas: 0 };
  const cols = new Map();
  tabla[h].forEach((c, i) => { const n = normD(c); if (!cols.has(n)) cols.set(n, i); });
  const idx = Object.fromEntries(COLUMNAS.map(([k, nombre]) => [k, cols.get(nombre) ?? -1]));
  if (idx.fecha < 0 || idx.importe < 0) return { filas: [], avisos: ['Faltan las columnas FECHA o importe.'], ignoradas: 0 };
  const filas = []; let ignoradas = 0;
  for (let r = h + 1; r < tabla.length; r += 1) {
    const f = tabla[r] || [];
    const fecha = fechaDiario(f[idx.fecha]);
    const importe = importeDiario(f[idx.importe]);
    if (!fecha || importe == null || importe === 0) { if (f.some((c) => c != null && String(c).trim() !== '')) ignoradas += 1; continue; }
    const t = (k) => (idx[k] >= 0 ? String(f[idx[k]] ?? '').replace(/\s+/g, ' ').trim() : '');
    filas.push({ fila: r + 1, fecha, cliente: t('cliente'), ref: t('ref'), importe, tipo: t('tipo'), cuenta: t('cuenta'), recibo: t('recibo'), op: t('op'), banco: t('banco'), propio: t('propio') });
  }
  const avisos = [];
  if (!filas.length) avisos.push('No pude leer ninguna fila con fecha e importe.');
  if (ignoradas) avisos.push(`${ignoradas} fila(s) sin fecha o importe legible se ignoraron.`);
  return { filas, avisos, ignoradas };
}

/** Cruza por importe (±1 centavo) y fecha (±3 días) dentro de [desde, hasta]. */
export function cruzarDiario(diario = [], app = [], desde, hasta, tolerancia = 3) {
  const d = diario.filter((f) => f.fecha >= desde && f.fecha <= hasta);
  const a = app.filter((p) => p.fecha >= desde && p.fecha <= hasta);
  const pares = cruzar(d.map((f) => ({ id: String(f.fila), fecha: f.fecha, importe: f.importe })), a.map((p) => ({ clave: p.id, fecha: p.fecha, importe: p.importe })), tolerancia);
  const porFila = new Map(d.map((f) => [String(f.fila), f]));
  const porId = new Map(a.map((p) => [p.id, p]));
  const usadosApp = new Set(pares.values());
  return {
    desde, hasta,
    coinciden: [...pares].map(([fila, id]) => ({ diario: porFila.get(fila), app: porId.get(id) })),
    faltaEnDiario: a.filter((p) => !usadosApp.has(p.id)),
    faltaEnApp: d.filter((f) => !pares.has(String(f.fila))),
    totalDiario: d.length, totalApp: a.length,
  };
}
