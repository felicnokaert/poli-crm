// Tesorería → «Informes de la semana» (07/12, Felipe: Juan Manuel de administración manda a mano cada lunes tres informes;
// que estén en la app y salgan solos por mail):
//  1. Tenencias y cheques por rango de vencimiento: cheques de clientes en cartera (sin depositar ni endosar) por rango,
//     por empresa y moneda, más la plata disponible por caja o banco.
//  2. Saldos P8 (Poliocho / Promo): cuenta promo con MAS TIN («estamos en 0 / a favor 380 USD»), dinero en la calle
//     (cheques de terceros y cobranzas pendientes de POLIOCHO) y lo que SERCOB nos debe. Parte A en pesos y Parte B en
//     dólares: NUNCA se suman pesos con dólares.
//  3. Saldo MAS TIN Benosilio y SRL: lo que le debemos a MAS TIN por empresa, con el vencimiento de cada pago, y a favor.
// Lo que la base NO tiene (el saldo con MAS TIN por la promo, los vencimientos de lo que le debemos a MAS TIN, otras
// deudas de P8) se carga a mano en la misma pantalla (crm_system_status key 'tesoreria-informes'): si falta, dice
// «sin cargar», nunca un número inventado. Puro: sin React ni base (lo usan la pantalla, el servidor y el mail).
import { GRUPOS, grupoDe } from './tesoreria.mjs';
import { quienDelCheque } from './cheque-format.mjs';

export const INFORMES_KEY = 'tesoreria-informes';
export const INFORMES_ENVIO_KEY = 'tenencias-semanal-envio';
export const MAIL_TIPO = 'tenencias-semanal';
export const DESDE_HORA = 8;

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const cur = (moneda) => (String(moneda || '').toUpperCase() === 'USD' ? 'USD' : 'ARS');
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const DAY = 86400000;
const dias = (desde, hasta) => Math.round((Date.parse(`${hasta}T12:00:00Z`) - Date.parse(`${desde}T12:00:00Z`)) / DAY);
const plain = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const vacio = () => ({ ARS: 0, USD: 0 });

/** Lunes de la semana de una fecha AAAA-MM-DD. */
export function lunesDe(fecha) {
  const d = new Date(`${fecha}T12:00:00Z`);
  const dow = d.getUTCDay();
  return new Date(d.getTime() - ((dow + 6) % 7) * DAY).toISOString().slice(0, 10);
}

/** Rangos de vencimiento (desde hoy). «Esta semana» = de hoy a 7 días. */
export const RANGOS = [
  { id: 'vencidos', label: 'Vencidos' },
  { id: 'semana', label: 'Esta semana (hasta 7 días)' },
  { id: 'd15', label: '8 a 15 días' },
  { id: 'd30', label: '16 a 30 días' },
  { id: 'd60', label: '31 a 60 días' },
  { id: 'mas60', label: 'Más de 60 días' },
  { id: 'sinFecha', label: 'Sin fecha de pago' },
];

/** Rango de un cheque según su fecha de pago. */
export function rangoDe(fechaPago, today) {
  if (!FECHA.test(String(fechaPago || '').slice(0, 10)) || !FECHA.test(String(today || ''))) return 'sinFecha';
  const d = dias(today, String(fechaPago).slice(0, 10));
  if (d < 0) return 'vencidos';
  if (d <= 7) return 'semana';
  if (d <= 15) return 'd15';
  if (d <= 30) return 'd30';
  if (d <= 60) return 'd60';
  return 'mas60';
}

/** Empresas como figuran en Cobros (unidades_negocio.codigo). Benosilio = Foam Factory en Contabilium. */
export const EMPRESAS = {
  POLIPLAST: 'Poliplast SRL', POLIOCHO: 'Poliocho (P8)', BENOSILIO: 'Benosilio', FOAMFACTORY: 'Benosilio', COMARG: 'COMARG',
  MASTIN: 'Cuenta de MAS TIN', SERCOB: 'Cuenta de SERCOB',
};
export const empresaLabel = (codigo) => EMPRESAS[String(codigo || '').toUpperCase()] || (codigo ? String(codigo) : 'Sin empresa');

const uno = (v) => (Array.isArray(v) ? v[0] ?? null : v ?? null);
/** Cheque normalizado: moneda y empresa salen del cobro al que pertenece. */
export function chequeDe(row = {}) {
  const pago = uno(row.pago) || {};
  const unidad = uno(pago.unidad) || {};
  return {
    id: row.id, nro: row.nro || '', banco: row.banco || '', cliente: quienDelCheque(pago, row.librador_nombre).cliente, librador: row.librador_nombre || '',
    electronico: Boolean(row.es_electronico), importe: r2(row.importe), moneda: cur(pago.moneda), fechaPago: row.fecha_pago ? String(row.fecha_pago).slice(0, 10) : '',
    empresa: String(unidad.codigo || '').toUpperCase(), estado: row.estado || 'en_cartera', pagoEstado: pago.estado || '',
  };
}

/** ¿Está en cartera? (recibido de un cliente, sin depositar, endosar, acreditar ni rechazar; el cobro no se descartó). */
export const enCartera = (cheque) => (!cheque.estado || cheque.estado === 'en_cartera') && cheque.pagoEstado !== 'descartado';

// ─────────────────────────────── 1. Tenencias y cheques ───────────────────────────────

/**
 * cheques = filas de recibos.cheques (con pago → moneda, estado, unidad); cajas = vistaCajas (con empresa).
 * Devuelve rangos (cantidad y total por moneda), por empresa y moneda, total y la plata disponible por caja.
 */
export function informeTenencias({ cheques = [], cajas = [], today = '' } = {}) {
  const lista = cheques.map(chequeDe).filter(enCartera);
  const rangos = RANGOS.map((r) => ({ ...r, cantidad: 0, total: vacio(), cheques: [] }));
  const porRango = new Map(rangos.map((r) => [r.id, r]));
  const empresas = new Map();
  const total = { ...vacio(), cantidad: 0 };
  for (const cheque of [...lista].sort((a, b) => String(a.fechaPago || '9999').localeCompare(String(b.fechaPago || '9999')))) {
    const rango = porRango.get(rangoDe(cheque.fechaPago, today));
    rango.cantidad += 1;
    rango.total[cheque.moneda] = r2(rango.total[cheque.moneda] + cheque.importe);
    rango.cheques.push(cheque);
    const key = cheque.empresa || 'SIN';
    const emp = empresas.get(key) || { empresa: key, label: empresaLabel(cheque.empresa), cantidad: 0, ...vacio() };
    emp.cantidad += 1; emp[cheque.moneda] = r2(emp[cheque.moneda] + cheque.importe);
    empresas.set(key, emp);
    total.cantidad += 1; total[cheque.moneda] = r2(total[cheque.moneda] + cheque.importe);
  }
  const propios = new Set(GRUPOS.filter((g) => g.propio).map((g) => g.id));
  const lab = new Map(GRUPOS.map((g) => [g.id, g.label]));
  const filas = cajas
    .map((caja) => ({ id: caja.id, nombre: caja.nombre, moneda: cur(caja.moneda), saldo: caja.saldo == null ? null : r2(caja.saldo), grupo: grupoDe(caja) }))
    .filter((caja) => propios.has(caja.grupo))
    .map((caja) => ({ ...caja, grupoLabel: lab.get(caja.grupo) || '' }))
    .sort((a, b) => [...propios].indexOf(a.grupo) - [...propios].indexOf(b.grupo) || a.moneda.localeCompare(b.moneda) || String(a.nombre).localeCompare(String(b.nombre), 'es'));
  const disponible = filas.reduce((acc, caja) => { if (caja.saldo != null) acc[caja.moneda] = r2(acc[caja.moneda] + caja.saldo); return acc; }, vacio());
  return {
    rangos, total,
    porEmpresa: [...empresas.values()].sort((a, b) => (b.ARS + b.USD * 1500) - (a.ARS + a.USD * 1500)),
    cajas: filas, disponible, hayCajas: filas.length > 0,
  };
}

// ─────────────────────────────── Datos cargados a mano ───────────────────────────────

const ESTADOS_PROMO = new Set(['cero', 'debemos', 'a-favor']);
const EMPRESAS_MASTIN = ['POLIPLAST', 'BENOSILIO'];
export const EMPRESAS_MASTIN_LABEL = { POLIPLAST: 'SRL (Poliplast)', BENOSILIO: 'Benosilio' };
const txt = (v, max = 120) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const monto = (v) => { const n = Number(String(v ?? '').replace(/\s/g, '')); return Number.isFinite(n) && n >= 0 ? r2(n) : null; };
const fechaOk = (v) => (FECHA.test(String(v || '')) ? String(v) : '');

/** Lee un número escrito a mano: «1.234,56», «1234.5», «380». */
export function parseImporte(value) {
  let s = String(value ?? '').trim().replace(/[^\d.,-]/g, '');
  if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? r2(n) : null;
}

/** Limpia lo cargado a mano (lo que no se entiende se descarta). */
export function cleanManual(raw = {}) {
  const input = raw && typeof raw === 'object' ? raw : {};
  const promoIn = input.promo && typeof input.promo === 'object' ? input.promo : null;
  let promo = null;
  if (promoIn && ESTADOS_PROMO.has(promoIn.estado)) {
    const m = promoIn.estado === 'cero' ? 0 : monto(promoIn.monto);
    if (m != null) promo = { estado: promoIn.estado, monto: m, moneda: cur(promoIn.moneda), nota: txt(promoIn.nota, 200), fecha: fechaOk(promoIn.fecha) };
  }
  const deudasP8 = (Array.isArray(input.deudasP8) ? input.deudasP8 : []).slice(0, 30)
    .map((d) => ({ concepto: txt(d?.concepto), monto: monto(d?.monto), moneda: cur(d?.moneda), vence: fechaOk(d?.vence) }))
    .filter((d) => d.concepto && d.monto > 0);
  const mastinPagos = (Array.isArray(input.mastinPagos) ? input.mastinPagos : []).slice(0, 60)
    .map((p) => ({ empresa: EMPRESAS_MASTIN.includes(String(p?.empresa).toUpperCase()) ? String(p.empresa).toUpperCase() : '', monto: monto(p?.monto), moneda: cur(p?.moneda), vence: fechaOk(p?.vence), nota: txt(p?.nota) }))
    .filter((p) => p.empresa && p.monto > 0 && p.vence);
  const mastinFavor = {};
  for (const empresa of EMPRESAS_MASTIN) {
    const f = input.mastinFavor?.[empresa];
    const m = monto(f?.monto);
    if (m > 0) mastinFavor[empresa] = { monto: m, moneda: cur(f?.moneda) };
  }
  return { promo, deudasP8, mastinPagos, mastinFavor };
}

// ─────────────────────────────── 2. Saldos P8 (Poliocho / Promo) ───────────────────────────────

/**
 * cheques = filas de recibos.cheques; promoCajas = cajas de la cuenta promo (vistaCajas, puede faltar);
 * cobranzas = clientBalances(...).totals.deben de POLIOCHO ({ ARS: {total, clientes}, USD: {...} }) o null si no se leyó;
 * sercob = cuentaSercob() o null; manual = cleanManual().
 */
export function informeP8({ cheques = [], promoCajas = [], cobranzas = null, sercob = null, manual = {}, today = '' } = {}) {
  const m = cleanManual(manual);
  const chequesP8 = cheques.map(chequeDe).filter(enCartera).filter((c) => c.empresa === 'POLIOCHO');
  const chequesTotal = chequesP8.reduce((acc, c) => { acc[c.moneda] = r2(acc[c.moneda] + c.importe); return acc; }, vacio());
  const cajas = promoCajas.filter((c) => !c.falta).map((c) => ({ nombre: c.nombre, moneda: cur(c.moneda), saldo: c.saldo == null ? null : r2(c.saldo) }));
  const parte = (moneda) => {
    const debemos = [];
    if (m.promo && m.promo.estado === 'debemos' && m.promo.moneda === moneda && m.promo.monto > 0) debemos.push({ concepto: 'Cuenta promo con MAS TIN', monto: m.promo.monto, vence: '' });
    for (const d of m.deudasP8) if (d.moneda === moneda) debemos.push({ concepto: d.concepto, monto: d.monto, vence: d.vence, vencido: Boolean(d.vence && today && d.vence < today) });
    const debemosTotal = r2(debemos.reduce((s, d) => s + d.monto, 0));
    const cobranzasMonto = cobranzas ? r2(cobranzas[moneda]?.total) : null;
    const sercobMonto = moneda === 'ARS' && sercob ? r2(sercob.nosDebe) : moneda === 'ARS' ? null : 0;
    const aFavorPromo = m.promo && m.promo.estado === 'a-favor' && m.promo.moneda === moneda ? m.promo.monto : 0;
    const calle = r2(chequesTotal[moneda] + (cobranzasMonto || 0));
    const nosDeben = r2(calle + (sercobMonto || 0) + aFavorPromo);
    return {
      moneda, debemos, debemosTotal,
      cheques: chequesTotal[moneda], cobranzas: cobranzasMonto, cobranzasClientes: cobranzas ? Number(cobranzas[moneda]?.clientes) || 0 : null,
      sercob: sercobMonto, aFavorPromo, calle, nosDeben, neto: r2(nosDeben - debemosTotal),
    };
  };
  return {
    promo: {
      manual: m.promo, cajas, sinCargar: !m.promo,
      texto: !m.promo ? 'Sin cargar' : m.promo.estado === 'cero' ? 'Estamos en 0' : m.promo.estado === 'a-favor' ? `A favor nuestro ${fmt(m.promo.monto, m.promo.moneda)}` : `Le debemos ${fmt(m.promo.monto, m.promo.moneda)}`,
    },
    chequesCantidad: chequesP8.length,
    parteA: parte('ARS'),
    parteB: parte('USD'),
    sercob: sercob ? { nosDebe: r2(sercob.nosDebe), masViejoDias: sercob.masViejoDias, sinComision: sercob.sinComision > 0 } : null,
    cobranzasLeidas: Boolean(cobranzas),
    deudasCargadas: m.deudasP8.length > 0,
  };
}

// ─────────────────────────────── 3. Saldo MAS TIN Benosilio y SRL ───────────────────────────────

const ES_MASTIN = /\bmas ?tin\b/;
const REPORTE_EMPRESA = { POLIPLAST: 'POLIPLAST', FOAMFACTORY: 'BENOSILIO' };

/**
 * reporte = filas de contabilium_saldos_reporte (tipo proveedores, el último de cada empresa) o null si no se pudo leer;
 * mastin = cuentaMastin() (cobros en cuentas de MAS TIN sin liquidar) o null; manual = cleanManual().
 * MAS TIN cobra en pesos: aunque el reporte de Contabilium diga «U$S», el saldo se toma como pesos (como Facturación →
 * Reporte de saldos). Positivo = le debemos.
 */
export function informeMastin({ reporte = null, mastin = null, manual = {}, today = '' } = {}) {
  const m = cleanManual(manual);
  const empresas = EMPRESAS_MASTIN.map((empresa) => {
    const filas = (reporte || []).filter((row) => REPORTE_EMPRESA[String(row.company || '').toUpperCase()] === empresa && ES_MASTIN.test(plain(row.razon_social)));
    const fechaReporte = filas.reduce((max, row) => (String(row.fecha_reporte || '') > max ? String(row.fecha_reporte) : max), '');
    const saldoReporte = filas.length ? r2(filas.reduce((s, row) => s + (Number(row.saldo) || 0), 0)) : null;
    const pagos = m.mastinPagos.filter((p) => p.empresa === empresa)
      .sort((a, b) => a.vence.localeCompare(b.vence))
      .map((p) => ({ ...p, vencido: Boolean(today && p.vence < today), dias: today ? dias(today, p.vence) : null }));
    const totalPagos = pagos.reduce((acc, p) => { acc[p.moneda] = r2(acc[p.moneda] + p.monto); return acc; }, vacio());
    const favor = m.mastinFavor[empresa] || null;
    return {
      empresa, label: EMPRESAS_MASTIN_LABEL[empresa],
      reporte: saldoReporte == null ? null : { saldo: saldoReporte, moneda: 'ARS', fecha: fechaReporte },
      pagos, totalPagos, proximo: pagos.find((p) => !p.vencido) || null, vencidos: pagos.filter((p) => p.vencido).length,
      aFavor: favor, sinPagos: pagos.length === 0,
    };
  });
  return {
    empresas,
    reporteLeido: Array.isArray(reporte),
    sinLiquidar: mastin && !mastin.sinMigracion ? { cobros: mastin.sinLiquidar, monto: r2(mastin.sinLiquidarMonto) } : null,
  };
}

// ─────────────────────────────── Textos (WhatsApp y mail) ───────────────────────────────

/** «$ 1.234.567» o «US$ 380». */
export function fmt(n, moneda = 'ARS') {
  if (n == null || !Number.isFinite(Number(n))) return 'sin dato';
  const v = Math.round(Number(n));
  return `${cur(moneda) === 'USD' ? 'US$' : '$'} ${Math.abs(v).toLocaleString('es-AR')}${v < 0 ? ' (negativo)' : ''}`;
}
const ddmm = (iso) => (iso ? `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}` : '');
/** Pesos y dólares lado a lado, nunca sumados. Lo que es 0 no se muestra (salvo que todo sea 0). */
export function dosMonedas(t = {}) {
  const partes = [];
  if (Number(t.ARS)) partes.push(fmt(t.ARS, 'ARS'));
  if (Number(t.USD)) partes.push(fmt(t.USD, 'USD'));
  return partes.length ? partes.join(' + ') : '$ 0';
}

export function textoTenencias(inf, { today = '', bold = (s) => s } = {}) {
  const out = [bold(`Informe de tenencias y cheques por rango de vencimiento · ${ddmm(today)}`), ''];
  out.push(bold('Cheques en cartera (sin depositar ni endosar)'));
  if (!inf.total.cantidad) out.push('No hay cheques en cartera.');
  for (const r of inf.rangos) if (r.cantidad) out.push(`• ${r.label}: ${r.cantidad} · ${dosMonedas(r.total)}`);
  if (inf.total.cantidad) out.push(`Total: ${inf.total.cantidad} cheques · ${dosMonedas(inf.total)}`);
  if (inf.porEmpresa.length) {
    out.push('', bold('Por empresa'));
    for (const e of inf.porEmpresa) out.push(`• ${e.label}: ${e.cantidad} · ${dosMonedas(e)}`);
  }
  out.push('', bold('Plata disponible por caja y banco'));
  if (!inf.hayCajas) out.push('Sin cajas cargadas en Cobros.');
  for (const c of inf.cajas) out.push(`• ${c.nombre}: ${c.saldo == null ? 'sin saldo' : fmt(c.saldo, c.moneda)}`);
  if (inf.hayCajas) out.push(`Disponible: ${fmt(inf.disponible.ARS, 'ARS')} y ${fmt(inf.disponible.USD, 'USD')} (no se suman)`);
  return out.join('\n');
}

function textoParte(p, titulo, bold) {
  const out = [bold(titulo)];
  out.push(`Lo que debemos: ${p.debemos.length ? fmt(p.debemosTotal, p.moneda) : 'sin cargar'}`);
  for (const d of p.debemos) out.push(`  – ${d.concepto}: ${fmt(d.monto, p.moneda)}${d.vence ? ` (vence ${ddmm(d.vence)}${d.vencido ? ', VENCIDO' : ''})` : ''}`);
  out.push(`Dinero en la calle: ${fmt(p.calle, p.moneda)}`);
  out.push(`  – Cheques de terceros en cartera: ${fmt(p.cheques, p.moneda)}`);
  out.push(`  – Cobranzas pendientes: ${p.cobranzas == null ? 'no se pudo leer' : `${fmt(p.cobranzas, p.moneda)}${p.cobranzasClientes ? ` (${p.cobranzasClientes} clientes)` : ''}`}`);
  if (p.moneda === 'ARS') out.push(`SERCOB nos debe: ${p.sercob == null ? 'no se pudo leer' : fmt(p.sercob, 'ARS')}`);
  if (p.aFavorPromo) out.push(`A favor en la cuenta promo: ${fmt(p.aFavorPromo, p.moneda)}`);
  return out;
}

export function textoP8(inf, { today = '', bold = (s) => s } = {}) {
  const out = [bold(`Saldos P8 (Poliocho / Promo) · ${ddmm(today)}`), ''];
  out.push(`Cuenta promo con MAS TIN: ${inf.promo.texto}${inf.promo.manual?.fecha ? ` (al ${ddmm(inf.promo.manual.fecha)})` : ''}`);
  for (const c of inf.promo.cajas) out.push(`  – Caja ${c.nombre}: ${c.saldo == null ? 'sin saldo' : fmt(c.saldo, c.moneda)}`);
  out.push('', ...textoParte(inf.parteA, 'Parte A · en pesos', bold));
  const b = inf.parteB;
  if (b.debemos.length || b.cheques || b.cobranzas || b.aFavorPromo) out.push('', ...textoParte(b, 'Parte B · en dólares', bold));
  return out.join('\n');
}

export function textoMastin(inf, { today = '', bold = (s) => s } = {}) {
  const out = [bold(`Saldo MAS TIN Benosilio y SRL · ${ddmm(today)}`)];
  for (const e of inf.empresas) {
    out.push('', bold(e.label));
    out.push(`Según Contabilium: ${e.reporte ? `${fmt(e.reporte.saldo, 'ARS')} (reporte del ${ddmm(e.reporte.fecha)})` : 'sin reporte subido'}`);
    if (e.sinPagos) out.push('Pagos con vencimiento: sin cargar');
    else {
      out.push(`Le debemos: ${dosMonedas(e.totalPagos)}`);
      for (const p of e.pagos) out.push(`  – ${ddmm(p.vence)}: ${fmt(p.monto, p.moneda)}${p.vencido ? ' (VENCIDO)' : ''}${p.nota ? ` · ${p.nota}` : ''}`);
    }
    if (e.aFavor) out.push(`A favor nuestro: ${fmt(e.aFavor.monto, e.aFavor.moneda)}`);
  }
  if (inf.sinLiquidar?.cobros) out.push('', `Cobros en cuentas de MAS TIN sin liquidar: ${inf.sinLiquidar.cobros} · ${fmt(inf.sinLiquidar.monto, 'ARS')}`);
  return out.join('\n');
}

/** Los tres juntos, para WhatsApp (negritas con *). */
export const whatsapp = (cual, inf, today) => {
  const bold = (s) => `*${s}*`;
  if (cual === 'tenencias') return textoTenencias(inf, { today, bold });
  if (cual === 'p8') return textoP8(inf, { today, bold });
  return textoMastin(inf, { today, bold });
};

/** Mail de los lunes: los tres informes en texto. */
export function informesMail({ tenencias, p8, mastin, today = '', prueba = false, link = '' } = {}) {
  const subject = `${prueba ? '[PRUEBA] ' : ''}Tenencias, saldos P8 y MAS TIN · semana del ${ddmm(lunesDe(today))}`;
  const partes = [
    'Informes de tesorería de la semana (los arma la app solo; pesos y dólares nunca se suman).',
    '',
    textoTenencias(tenencias, { today }),
    '', '────────────', '',
    textoP8(p8, { today }),
    '', '────────────', '',
    textoMastin(mastin, { today }),
    '',
    'Lo que dice «sin cargar» se completa en la app: Gerencia → Administración → Tesorería → Informes de la semana.',
  ];
  if (link) partes.push(link);
  return { subject, body: partes.join('\n') };
}

/**
 * ¿Toca mandarlo hoy? El lunes o, si el lunes no es hábil, el primer día hábil de esa semana; una vez por semana
 * (envio.semana = lunes de la última semana enviada). Si falló, reintenta como mucho 3 veces en la semana.
 */
export function tocaEnviar({ envio = {}, today = '', habilHoy = true, hora = 12 } = {}) {
  if (!FECHA.test(String(today || ''))) return { toca: false, motivo: 'fecha inválida' };
  const semana = lunesDe(today);
  if (envio?.semana === semana) return { toca: false, motivo: 'ya salió esta semana' };
  if (!habilHoy) return { toca: false, motivo: 'hoy no es día hábil' };
  if (hora < DESDE_HORA) return { toca: false, motivo: `antes de las ${DESDE_HORA}` };
  if (envio?.intentosSemana === semana && Number(envio?.intentos) >= 3) return { toca: false, motivo: 'falló 3 veces esta semana' };
  return { toca: true, semana };
}
