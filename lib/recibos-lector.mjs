// Lectura de comprobantes de pago CON IA DESDE LA APP (03/12, Felipe: «todo perfecto lo que es PoliRecibos dentro de la
// app» y «usar el crédito de la API»). Antes «Subir comprobante» dependía de RECIBOS_API_KEY y del motor de PoliRecibos
// (poli-recibos.vercel.app); esa clave nunca se cargó en Vercel. Ahora el servidor de la app lee el PDF o la foto con
// Claude y guarda el pago en el esquema «recibos» con la MISMA forma que PoliRecibos (web/src/lib/procesar.ts,
// extraccion.ts y matching.ts), así la bandeja, Cobranzas, Cheques y el resto lo ven igual.
//
// Reglas de negocio (CLAUDE.md de poli-recibos):
//  - e-cheq: la fecha del comprobante es la de EMISIÓN; la de pago va en el cheque. Cheque físico: el recibo es del día
//    en que se recibe (hoy, o el día del nombre «WhatsApp Image AAAA-MM-DD»).
//  - Orden de pago + la transferencia que la paga = UN cobro: la orden queda como respaldo (descartada) del pago.
//  - COT = venta sin factura: no es un pago. Facturas, recibos, cuentas corrientes, presupuestos: tampoco (quedan
//    descartados con el motivo, como en PoliRecibos).
//  - El cliente lo decide la persona: acá solo se SUGIERE (CUIT, nombre ya visto, razón social, factura citada, parecido).
// Entrenamiento: las correcciones que hace la gente en «Por revisar» (recibos.correcciones_lectura) van al pedido como
// ejemplos («la app leyó X, la persona lo corrigió a Y»), las más parecidas primero (mismo tipo de archivo y de pago).
// Costo: cada lectura queda en recibos.uso_ia (modo «app-…») y hay un tope mensual en dólares (RECIBOS_IA_TOPE_USD).
// La base se toca con la clave de servicio SOLO desde acá, después de que recibosAdmin verificó que la persona tiene Cobros.
import { createHash } from 'node:crypto';
import { serviceHeaders } from './corporate-auth.mjs';
import { fileFromRequest, readWithAi } from './purchase-reader.mjs';
import { CAMPOS_LECTURA } from '../src/cobros-extra.mjs';
import { RECIBOS_RULES_KEY, formatRules, rulesForPrompt } from '../src/recibos-reglas.mjs';
import { duplicadosReales } from '../src/pagos-duplicados.mjs';
import { CHEQUE_PROMPT, avisosDeCheques, chequesParaReleer, pedidoCheque, revisarCheques, unirCheque } from './recibos-cheques.mjs';

export const BUCKET = 'recibos-comprobantes';
export const LECTOR_MODEL = 'claude-sonnet-5-5';
export const VERSION_LECTOR = 'app-2026-12-11';
export const TOPE_MENSUAL_USD = 40;
const PENDIENTES = ['recibido', 'extraido', 'sugerido'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIPOS_PAGO = ['transferencia', 'deposito', 'cheque', 'echeq', 'efectivo', 'otro'];
export const DOCUMENTOS = ['comprobante_pago', 'orden_pago', 'certificado_retencion', 'factura', 'recibo', 'cuenta_corriente', 'listado_cheques', 'presupuesto', 'orden_compra', 'venta_sin_factura', 'pago_emitido', 'otro'];
const TIPOS_RET = ['iibb', 'ganancias', 'iva', 'suss', 'percepcion', 'otro'];

export const NO_PAGO = {
  factura: 'Es una factura o nota de crédito/débito: no es un pago.',
  recibo: 'Es un recibo ya emitido: no es un pago nuevo (sus cheques quedan registrados para detectar repetidos).',
  cuenta_corriente: 'Es una cuenta corriente: no es un pago.',
  listado_cheques: 'Es un listado de cheques: no es un pago.',
  presupuesto: 'Es un presupuesto o pedido de cotización: no es un pago.',
  orden_compra: 'Es una orden de compra: no es un pago.',
  venta_sin_factura: 'Es una COT: no es un pago. Se cobra en efectivo o por SERCOB y queda como saldo a cobrar del cliente.',
  pago_emitido: 'Es un pago que HIZO una empresa del grupo (e-cheq o transferencia a un proveedor): no es un cobro. Si es un pago a proveedor, va en Salidas.',
  otro: 'No parece un comprobante de pago (no muestra ninguna transferencia, cheque ni depósito). Si lo es, completalo a mano.',
  certificado_retencion: 'Certificado de retención.',
};

export const LECTOR_PROMPT = [
  'Leés comprobantes de pago que recibe una empresa argentina (Grupo Poliplast): transferencias, depósitos, cheques físicos, e-cheq, capturas de apps bancarias o de Mercado Pago, órdenes de pago de clientes y certificados de retención.',
  'Extraé solo lo que se ve; si un dato no figura o no se lee, va null. Nunca inventes CBU, alias, CUIT, números ni importes.',
  'Devolvé SOLO un objeto JSON, sin texto alrededor, con esta forma (todas las claves; arreglos vacíos si no hay):',
  '{"documento":"comprobante_pago|orden_pago|certificado_retencion|factura|recibo|cuenta_corriente|listado_cheques|presupuesto|orden_compra|venta_sin_factura|pago_emitido|otro","tipo":"transferencia|deposito|cheque|echeq|efectivo|otro|null","fecha_operacion":"AAAA-MM-DD|null","importe":0,"moneda":"ARS|USD|null","referencia":null,"banco_emisor":null,"pagador_nombre":null,"pagador_cuit":null,"destino_nombre":null,"destino_cbu":null,"destino_alias":null,"destino_banco":null,"destino_cuit":null,"destino_cuenta":null,"comentario":null,"facturas_citadas":[],"librador_nombre":null,"librador_cuit":null,"es_endoso":null,"nro_orden_pago":null,"importe_bruto":null,"importe_neto":null,"retenciones":[{"tipo":"iibb|ganancias|iva|suss|percepcion|otro","jurisdiccion":null,"nro_certificado":null,"fecha":null,"base_imponible":null,"alicuota":null,"importe":null,"orden_pago_ref":null}],"comprobantes":[{"tipo":null,"numero":null,"fecha":null,"importe":null}],"cheques":[{"nro":null,"banco":null,"importe":null,"importe_letras":null,"fecha_emision":null,"fecha_pago":null,"es_electronico":null,"librador_nombre":null,"librador_cuit":null,"ubicacion":null,"notas":null}],"otros_pagos":[{"tipo":null,"importe":null,"moneda":null,"fecha_operacion":null,"referencia":null,"destino_nombre":null,"destino_cbu":null,"destino_alias":null,"destino_cuenta":null,"destino_cuit":null}],"confianza":0.0,"notas":null}',
  'Formato: importes argentinos usan punto de miles y coma decimal (1.234.567,89 → 1234567.89). Fechas día/mes/año. Si solo figura día y mes, usá el año de HOY (el anterior si la fecha quedaría en el futuro). CUIT y CBU solo con dígitos.',
  'Transferencia: el pagador es quien ordena y el destino quien recibe. Cheque: el pagador y el librador son quien firma; banco_emisor es el banco del cheque.',
  'documento: comprobante_pago = transferencia/depósito/cheque/e-cheq que RECIBIMOS; orden_pago = orden de pago del cliente (lista facturas que cancela, medios de pago y retenciones: importe_neto es lo que paga, importe_bruto el total de facturas); certificado_retencion = retención o percepción (IIBB ARBA/AGIP, Ganancias, IVA, SUSS), una por cada impuesto en retenciones[]; factura = factura o nota de crédito/débito; recibo = recibo «X» ya emitido por una empresa del grupo (POLIPLAST, POLIOCHO, BENOSILIO, FOAM FACTORY): pagador = el CLIENTE del recibo; cuenta_corriente = reporte de movimientos de un cliente; venta_sin_factura = comprobante «COT» (venta sin factura, NO es un pago); listado_cheques = planilla o «Listado de cheques recibidos» con varios cheques que RECIBIMOS (un elemento por cheque en cheques[], con nro, importe, fechas y librador de cada uno; importe = la suma); un listado de cheques que EMITIÓ una empresa del grupo es pago_emitido; pago_emitido = e-cheq, cheque o transferencia que EMITIÓ o MANDÓ una empresa del grupo (Poliplast / Poliuretano y Plástico Proyectado, Poliocho, Benosilio, Foam Factory, Comarg) a un tercero (pantallas de «Emisión» de e-cheq, transferencias enviadas a proveedores): NO es un cobro. Si el grupo es quien RECIBE, es comprobante_pago aunque el titular de la cuenta sea David Benosilio.',
  'E-cheq: en las capturas «Detalle de cheque electrónico» fecha_operacion es la fecha de EMISIÓN; la fecha de pago (diferida) va en cheques[].fecha_pago. Usá el ID del e-cheq como referencia si no hay otro número. Si fue endosado por un tercero: es_endoso = true, pagador_nombre = quien endosa y librador_nombre el librador original. En un «Listado de cheques recibidos» del home banking todos son e-cheq (es_electronico = true); en una orden de pago, el cheque es e-cheq si dice ECHEQ, e-cheq o cheque electrónico.',
  'CHEQUE FÍSICO (foto de cheques en papel): primero contá cuántos cheques hay y ubicá cada uno (ubicacion: «arriba a la izquierda», «abajo al centro»…); la foto puede estar girada 90° o 180°: leé cada cheque derecho. Por cada cheque: banco = logo; nro = casilla «Nº» (los 8 dígitos con sus ceros); importe = casilla «$» en números (1.400.000.- → 1400000); importe_letras = lo escrito después de «La cantidad de pesos», copiado tal cual; fecha_emision = lugar y fecha de arriba («Córdoba, 20 de agosto de 2026»); en un «Cheque de pago diferido» (CPD) fecha_pago = la línea «El … de … de …» (suele estar a mano); en un cheque común fecha_pago = fecha_emision; librador_nombre y librador_cuit = la razón social y el CUIT/CUIL IMPRESOS en el cuerpo del cheque (no la firma; «Páguese a» es el beneficiario). Si la casilla $ se ve, el importe nunca va null. Lo dudoso de un cheque va en sus notas, no bajes la confianza de todos.',
  'Boleta de depósito en cheque: tipo = deposito, importe = TOTAL depositado y cada cheque legible va en cheques[]. Foto con varios cheques físicos: un elemento por cheque, importe = la suma, tipo = cheque; si son de libradores distintos, pagador_nombre = null y cada librador va en su cheque.',
  'VARIOS pagos independientes en un archivo (dos boletas, varias transferencias con su propio número): los campos principales son SOLO del primero y los demás van en otros_pagos[]. Nunca sumes comprobantes distintos.',
  'destino_cuit: CUIT de quien RECIBE el dinero aunque esté en observaciones (sirve para saber a qué empresa entró). destino_cuenta: el número de cuenta tal cual, aunque esté enmascarado. comentario: el concepto que escribió el pagador («pago factura 6-11399»). facturas_citadas: números de NUESTRAS facturas que cite el documento.',
  'confianza: 0 a 1, qué tan seguro estás de importe y fecha. notas: dudas (tachaduras, ilegible, varios cheques).',
].join('\n');

// ─────────────────────────── utilidades puras ───────────────────────────

const soloDigitos = (v) => String(v ?? '').replace(/\D/g, '');
const texto = (v, max = 200) => { const t = String(v ?? '').trim(); return t && t.toLowerCase() !== 'null' ? t.slice(0, max) : null; };
const fecha = (v) => { const t = String(v ?? '').slice(0, 10); return DATE.test(t) ? t : null; };
export const numero = (v) => {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let t = String(v).replace(/[^\d,.-]/g, '');
  if (/,\d{1,2}$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  else t = t.replace(/,/g, '');
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};
const enumero = (v, lista) => (lista.includes(String(v ?? '')) ? String(v) : null);
const moneda = (v) => { const t = String(v ?? '').toUpperCase(); return /USD|U\$S|DOLAR|DÓLAR/.test(t) ? 'USD' : /ARS|PESO|\$/.test(t) ? 'ARS' : null; };

export const hoyAR = (now = Date.now()) => new Date(now - 3 * 3600000).toISOString().slice(0, 10);

/** Día en que llegó por WhatsApp, del nombre del archivo (copia de fechaDelNombre de PoliRecibos). */
export function fechaDelNombre(nombre, hoy) {
  const m = String(nombre || '').match(/WhatsApp[_ ]+(?:Image|Imagen|Video|Document|Documento)[_ ]+(\d{4})-(\d{2})-(\d{2})/i);
  if (!m) return null;
  const f = `${m[1]}-${m[2]}-${m[3]}`;
  const d = new Date(`${f}T12:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== f) return null;
  const dias = (Date.parse(`${hoy}T12:00:00Z`) - d.getTime()) / 86400000;
  return dias >= 0 && dias <= 365 ? f : null;
}

/** Cheque físico: el día en que se recibe. E-cheq: la emisión leída (o el día de recibido). El resto: lo leído. */
export function fechaRecepcion(tipo, leida, nombre, hoy) {
  const recibido = fechaDelNombre(nombre, hoy) ?? hoy;
  if (tipo === 'cheque') return recibido;
  if (tipo === 'echeq') return leida ?? recibido;
  return leida;
}

const chequeLimpio = (c) => {
  const out = {
    nro: texto(c?.nro, 40), banco: texto(c?.banco, 80), importe: numero(c?.importe),
    fecha_emision: fecha(c?.fecha_emision), fecha_pago: fecha(c?.fecha_pago),
    es_electronico: typeof c?.es_electronico === 'boolean' ? c.es_electronico : null,
    librador_nombre: texto(c?.librador_nombre, 120), librador_cuit: soloDigitos(c?.librador_cuit) || null,
  };
  // 11/12: lo que ayuda a controlar un cheque físico (importe en letras, dónde está en la foto, dudas). Solo si vino.
  const letras = texto(c?.importe_letras, 200); if (letras) out.importe_letras = letras;
  const ubicacion = texto(c?.ubicacion, 60); if (ubicacion) out.ubicacion = ubicacion;
  const notas = texto(c?.notas, 200); if (notas) out.notas = notas;
  return out;
};

/** Un cheque leído en la segunda pasada (JSON suelto) → cheque limpio, o null. */
export function normalizarCheque(text = '') {
  const match = String(text).match(/\{[\s\S]*\}/);
  if (!match) return null;
  let raw;
  try { raw = JSON.parse(match[0]); } catch { return null; }
  if (!raw || typeof raw !== 'object') return null;
  const c = chequeLimpio({ ...raw, es_electronico: false });
  if (!c.fecha_pago && raw.es_pago_diferido === false && c.fecha_emision) c.fecha_pago = c.fecha_emision;
  return c.nro || c.importe != null || c.importe_letras ? c : null;
}

/** Texto de la IA → DatosComprobante limpio (misma forma que extraccion_json de PoliRecibos), o null si no hay JSON. */
export function normalizarLectura(text = '') {
  const match = String(text).match(/\{[\s\S]*\}/);
  if (!match) return null;
  let raw;
  try { raw = JSON.parse(match[0]); } catch { return null; }
  if (!raw || typeof raw !== 'object') return null;
  const cheques = (Array.isArray(raw.cheques) ? raw.cheques : []).slice(0, 40).map(chequeLimpio).filter((c) => c.nro || c.importe != null || c.banco);
  const retenciones = (Array.isArray(raw.retenciones) ? raw.retenciones : []).slice(0, 20).map((r) => ({
    tipo: enumero(r?.tipo, TIPOS_RET) || 'otro', jurisdiccion: texto(r?.jurisdiccion, 60), nro_certificado: texto(r?.nro_certificado, 60),
    fecha: fecha(r?.fecha), base_imponible: numero(r?.base_imponible), alicuota: numero(r?.alicuota), importe: numero(r?.importe),
    orden_pago_ref: texto(r?.orden_pago_ref, 40),
  })).filter((r) => r.importe != null);
  const comprobantes = (Array.isArray(raw.comprobantes) ? raw.comprobantes : []).slice(0, 60).map((c) => ({
    tipo: texto(c?.tipo, 20), numero: texto(c?.numero, 40), fecha: fecha(c?.fecha), importe: numero(c?.importe),
  })).filter((c) => c.numero || c.importe != null);
  const otros = (Array.isArray(raw.otros_pagos) ? raw.otros_pagos : []).slice(0, 10).map((o) => ({
    tipo: enumero(o?.tipo, TIPOS_PAGO), importe: numero(o?.importe), moneda: moneda(o?.moneda), fecha_operacion: fecha(o?.fecha_operacion),
    referencia: texto(o?.referencia, 80), destino_nombre: texto(o?.destino_nombre, 120), destino_cbu: soloDigitos(o?.destino_cbu) || null,
    destino_alias: texto(o?.destino_alias, 80), destino_cuenta: texto(o?.destino_cuenta, 40), destino_cuit: soloDigitos(o?.destino_cuit) || null,
  })).filter((o) => o.importe != null);
  const confianza = numero(raw.confianza);
  return {
    documento: enumero(raw.documento, DOCUMENTOS) || 'comprobante_pago',
    tipo: enumero(raw.tipo, TIPOS_PAGO),
    fecha_operacion: fecha(raw.fecha_operacion),
    importe: numero(raw.importe),
    moneda: moneda(raw.moneda),
    referencia: texto(raw.referencia, 80),
    banco_emisor: texto(raw.banco_emisor, 80),
    pagador_nombre: texto(raw.pagador_nombre, 160),
    pagador_cuit: soloDigitos(raw.pagador_cuit) || null,
    destino_nombre: texto(raw.destino_nombre, 160),
    destino_cbu: soloDigitos(raw.destino_cbu) || null,
    destino_alias: texto(raw.destino_alias, 80),
    destino_banco: texto(raw.destino_banco, 80),
    destino_cuit: soloDigitos(raw.destino_cuit) || null,
    destino_cuenta: texto(raw.destino_cuenta, 40),
    comentario: texto(raw.comentario, 300),
    facturas_citadas: (Array.isArray(raw.facturas_citadas) ? raw.facturas_citadas : []).map((f) => texto(f, 40)).filter(Boolean).slice(0, 12),
    librador_nombre: texto(raw.librador_nombre, 160),
    librador_cuit: soloDigitos(raw.librador_cuit) || null,
    es_endoso: typeof raw.es_endoso === 'boolean' ? raw.es_endoso : null,
    nro_orden_pago: texto(raw.nro_orden_pago, 40),
    importe_bruto: numero(raw.importe_bruto),
    importe_neto: numero(raw.importe_neto),
    retenciones, comprobantes, cheques, otros_pagos: otros,
    confianza: confianza == null ? 0 : Math.max(0, Math.min(1, confianza)),
    notas: texto(raw.notas, 600),
  };
}

const CAMPO_TEXTO = { importe: 'el importe', fecha: 'la fecha', tipo: 'la forma de pago', moneda: 'la moneda', referencia: 'el número de operación' };
const TIPO_ARCHIVO = (nombre) => (/\.pdf$/i.test(String(nombre || '')) ? 'pdf' : 'foto');

/**
 * Correcciones de la gente → ejemplos para el pedido a la IA (few-shot). Solo campos de LECTURA, sin repetir el mismo
 * error, las más parecidas primero (mismo tipo de archivo, después mismo tipo de pago) y las más nuevas.
 * filas: [{ campo, valor_leido, valor_final, documento, tipo_pago, archivo, banco, created_at }].
 */
export function ejemplosDeCorrecciones(filas = [], { archivo = '', max = 12 } = {}) {
  const tipoArchivo = TIPO_ARCHIVO(archivo);
  const vistos = new Set();
  const utiles = filas
    .filter((f) => CAMPOS_LECTURA.includes(f.campo) && f.valor_final != null && String(f.valor_final) !== String(f.valor_leido ?? ''))
    .map((f, orden) => ({ f, orden, puntos: (TIPO_ARCHIVO(f.archivo) === tipoArchivo ? 2 : 0) }))
    .sort((a, b) => b.puntos - a.puntos || a.orden - b.orden)
    .filter(({ f }) => {
      const clave = `${f.campo}|${f.documento || ''}|${f.tipo_pago || ''}|${String(f.valor_leido ?? '').length}|${String(f.valor_final).length}`;
      if (vistos.has(clave)) return false;
      vistos.add(clave);
      return true;
    })
    .slice(0, max)
    .map(({ f }) => {
      const que = [f.tipo_pago || f.documento || 'comprobante', TIPO_ARCHIVO(f.archivo) === 'pdf' ? 'en PDF' : 'en foto', f.banco ? `de ${f.banco}` : ''].filter(Boolean).join(' ');
      return `- ${que}: leíste ${CAMPO_TEXTO[f.campo] || f.campo} «${f.valor_leido ?? 'vacío'}» y la persona lo corrigió a «${f.valor_final}».`;
    });
  if (!utiles.length) return '';
  return ['Correcciones que hizo el equipo sobre lecturas anteriores (aprendé de estos errores; no copies los valores):', ...utiles].join('\n');
}

/** Costo aproximado de una lectura en dólares (precios por millón de tokens de entrada/salida). */
export function costoUsd(modelo = '', usage = {}) {
  const precio = /haiku/.test(modelo) ? [0.1, 0.5] : /opus/.test(modelo) ? [4, 20] : [2, 10];
  const entrada = (Number(usage?.input_tokens) || 0) + (Number(usage?.cache_creation_input_tokens) || 0) + (Number(usage?.cache_read_input_tokens) || 0);
  const salida = Number(usage?.output_tokens) || 0;
  return Math.round(((entrada * precio[0] + salida * precio[1]) / 1e6) * 100000) / 100000;
}

const pesos = (n) => Number(n || 0).toLocaleString('es-AR', { minimumFractionDigits: 2 });
const normalizarNombre = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

// ─────────────────────────── base (esquema recibos, clave de servicio) ───────────────────────────

export function baseRecibos(environment, http) {
  const url = `${environment.SUPABASE_URL}/rest/v1`;
  const headers = (extra = {}) => serviceHeaders(environment, { 'Accept-Profile': 'recibos', 'Content-Profile': 'recibos', ...extra });
  const leerError = async (response) => { const t = await response.text().catch(() => ''); return Object.assign(new Error(`base ${response.status}: ${t.slice(0, 200)}`), { status: response.status, body: t }); };
  return {
    async get(path) {
      const response = await http(`${url}/${path}`, { headers: headers() });
      if (!response.ok) throw await leerError(response);
      return response.json();
    },
    async insert(table, rows, { devolver = true } = {}) {
      const response = await http(`${url}/${table}`, { method: 'POST', headers: headers({ 'Content-Type': 'application/json', Prefer: devolver ? 'return=representation' : 'return=minimal' }), body: JSON.stringify(rows) });
      if (!response.ok) throw await leerError(response);
      return devolver ? response.json() : [];
    },
    async update(table, filtro, row) {
      const response = await http(`${url}/${table}?${filtro}`, { method: 'PATCH', headers: headers({ 'Content-Type': 'application/json', Prefer: 'return=representation' }), body: JSON.stringify(row) });
      if (!response.ok) throw await leerError(response);
      return response.json();
    },
    async remove(table, filtro) {
      const response = await http(`${url}/${table}?${filtro}`, { method: 'DELETE', headers: headers({ Prefer: 'return=minimal' }) });
      if (!response.ok) throw await leerError(response);
    },
    async rpc(fn, args) {
      const response = await http(`${url}/rpc/${fn}`, { method: 'POST', headers: headers({ 'Content-Type': 'application/json' }), body: JSON.stringify(args) });
      if (!response.ok) throw await leerError(response);
      return response.json();
    },
    async subir(path, bytes, mime) {
      const response = await http(`${environment.SUPABASE_URL}/storage/v1/object/${BUCKET}/${path.split('/').map(encodeURIComponent).join('/')}`, { method: 'POST', headers: serviceHeaders(environment, { 'Content-Type': mime, 'x-upsert': 'false' }), body: bytes });
      if (!response.ok && response.status !== 409) throw await leerError(response);
    },
    async bajar(path) {
      const response = await http(`${environment.SUPABASE_URL}/storage/v1/object/${BUCKET}/${path.split('/').map(encodeURIComponent).join('/')}`, { headers: serviceHeaders(environment) });
      if (!response.ok) throw await leerError(response);
      return Buffer.from(await response.arrayBuffer());
    },
  };
}

const eq = (v) => `eq.${encodeURIComponent(v)}`;
const inList = (vals) => `in.(${vals.map((v) => `"${String(v).replace(/"/g, '')}"`).map(encodeURIComponent).join(',')})`;
const intento = async (fn, fallback = null) => { try { return await fn(); } catch { return fallback; } };

// ─────────────────────────── sugerencia de cuenta, empresa y cliente (copia de matching.ts) ───────────────────────────

export async function sugerir(base, d) {
  const out = { cuenta_destino_id: null, unidad_sugerida_id: null, cliente_id: null, punto_venta_id: null, motivo: [], via_tercero: false, tercero_codigo: null };
  const [cuentas, unidades] = await Promise.all([
    intento(() => base.get('cuentas_bancarias?select=id,unidad_id,cbu,alias,aliases,nro_cuenta,punto_venta_id&activa=eq.true'), []),
    intento(() => base.get('unidades_negocio?select=id,codigo,nombre,cuit,tipo'), []),
  ]);
  const unidadPorId = new Map(unidades.map((u) => [u.id, u]));
  const aplicarUnidad = (u, motivo) => {
    if (!u) return;
    out.via_tercero = u.tipo === 'tercero';
    out.tercero_codigo = out.via_tercero ? u.codigo : null;
    if (!out.via_tercero) out.unidad_sugerida_id = u.id; // una cuenta de terceros no emite recibos
    out.motivo.push(motivo);
  };
  const cbu = soloDigitos(d.destino_cbu);
  const baseMascara = (String(d.destino_cuenta || '').match(/^\s*0*(\d{3,})/) || [])[1] || '';
  const candidatas = baseMascara ? cuentas.filter((c) => (String(c.nro_cuenta || '').match(/^\D*0*(\d+)/) || [])[1] === baseMascara) : [];
  const alias = String(d.destino_alias || '').trim().toLowerCase();
  const cuenta = (cbu.length === 22 && cuentas.find((c) => c.cbu === cbu))
    || (alias && cuentas.find((c) => [c.alias, ...(c.aliases || [])].some((a) => String(a || '').toLowerCase() === alias)))
    || (candidatas.length === 1 ? candidatas[0] : null) || null;
  if (cuenta) {
    out.cuenta_destino_id = cuenta.id;
    out.punto_venta_id = cuenta.punto_venta_id ?? null;
    aplicarUnidad(unidadPorId.get(cuenta.unidad_id), `Cuenta destino reconocida (${unidadPorId.get(cuenta.unidad_id)?.codigo ?? '?'})`);
  } else {
    const cuitDestino = soloDigitos(d.destino_cuit);
    let u = cuitDestino.length === 11 ? unidades.find((x) => soloDigitos(x.cuit) === cuitDestino) : undefined;
    let por = 'CUIT del destinatario';
    if (!u && d.destino_nombre) {
      const n = normalizarNombre(d.destino_nombre);
      const corto = n.slice(0, 22);
      u = unidades.find((x) => {
        const cod = normalizarNombre(x.codigo);
        const nom = normalizarNombre(x.nombre);
        return (cod && n.includes(cod)) || (corto.length >= 12 && (nom.startsWith(corto) || n.startsWith(nom.slice(0, 22))));
      });
      por = 'nombre del destinatario';
    }
    if (u) aplicarUnidad(u, `Empresa reconocida por ${por} (${u.codigo})`);
  }

  const cuit = soloDigitos(d.pagador_cuit || d.librador_cuit);
  if (cuit.length === 11) {
    const [c] = await intento(() => base.get(`clientes?select=id&cuit=${inList([cuit, `${cuit.slice(0, 2)}-${cuit.slice(2, 10)}-${cuit.slice(10)}`])}&limit=1`), []);
    if (c) { out.cliente_id = c.id; out.motivo.push('Cliente por CUIT del pagador'); }
  }
  const nombre = String(d.pagador_nombre || d.librador_nombre || '').trim();
  if (!out.cliente_id && nombre) {
    const ilike = encodeURIComponent(nombre.replace(/[%_*,()]/g, ' ').trim());
    const [a] = await intento(() => base.get(`clientes_alias?select=cliente_id&alias=ilike.${ilike}&limit=1`), []);
    if (a) { out.cliente_id = a.cliente_id; out.motivo.push('Cliente por alias aprendido'); } else {
      const exactos = await intento(() => base.get(`clientes?select=id&razon_social=ilike.${ilike}&limit=2`), []);
      if (exactos.length === 1) { out.cliente_id = exactos[0].id; out.motivo.push('Cliente por razón social'); }
    }
  }
  if (!out.cliente_id && d.facturas_citadas?.length) {
    const hallados = new Map();
    for (const f of d.facturas_citadas.slice(0, 6)) {
      const filtro = String(f).includes('-') ? `numero=${eq(f)}` : `numero=like.${encodeURIComponent(`*-${soloDigitos(f).padStart(8, '0')}`)}`;
      const filas = await intento(() => base.get(`comprobantes_cache?select=unidad_id,cliente_contabilium_id,tipo,numero&${filtro}&tipo=not.like.NC*${out.unidad_sugerida_id ? `&unidad_id=${eq(out.unidad_sugerida_id)}` : ''}&limit=6`), []);
      for (const x of filas) hallados.set(`${x.unidad_id}:${x.cliente_contabilium_id}`, x);
    }
    if (hallados.size === 1) {
      const h = [...hallados.values()][0];
      const [v] = await intento(() => base.get(`clientes_contabilium?select=cliente_id&unidad_id=${eq(h.unidad_id)}&contabilium_id=${eq(h.cliente_contabilium_id)}&limit=1`), []);
      if (v) {
        out.cliente_id = v.cliente_id;
        out.motivo.push(`Cliente por la factura citada (${h.tipo} ${h.numero})`);
        const u = unidadPorId.get(h.unidad_id);
        if (!out.unidad_sugerida_id && u?.tipo === 'emisora') { out.unidad_sugerida_id = u.id; out.motivo.push(`Empresa de esa factura (${u.codigo})`); }
      }
    }
  }
  if (!out.cliente_id && nombre.length >= 4) {
    const lista = await intento(() => base.rpc('clientes_parecidos', { q: nombre, lim: 4 }), []);
    const [a, b] = Array.isArray(lista) ? lista : [];
    if (a && Number(a.score) >= 0.7 && (!b || Number(a.score) - Number(b.score) >= 0.1)) {
      out.cliente_id = a.id;
      out.motivo.push(`Cliente por nombre parecido (${a.razon_social})`);
    } else if (a && Number(a.score) >= 0.4) {
      out.motivo.push(`Posibles clientes: ${lista.filter((x) => Number(x.score) >= 0.4).slice(0, 3).map((x) => x.razon_social).join(' / ')}`);
    }
  }
  if (out.cliente_id && !out.unidad_sugerida_id) {
    const [c] = await intento(() => base.get(`clientes?select=unidad_habitual_id&id=${eq(out.cliente_id)}&limit=1`), []);
    const u = c?.unidad_habitual_id ? unidadPorId.get(c.unidad_habitual_id) : null;
    if (u && u.tipo === 'emisora') { out.unidad_sugerida_id = u.id; out.motivo.push('Empresa habitual del cliente'); }
  }
  return out;
}

// ─────────────────────────── guardar lo leído (copia de procesarArchivo) ───────────────────────────

const chequeFila = (pagoId, c, tipo, d = {}) => ({
  pago_id: pagoId, nro: c.nro, banco: c.banco, es_electronico: c.es_electronico ?? tipo === 'echeq', fecha_emision: c.fecha_emision, fecha_pago: c.fecha_pago,
  importe: c.importe, librador_nombre: c.librador_nombre ?? d.librador_nombre ?? null, librador_cuit: c.librador_cuit || soloDigitos(d.librador_cuit) || null,
});
const nroClave = (v) => { const t = String(v ?? '').trim().toLowerCase(); return /^\d+$/.test(t) ? t.replace(/^0+/, '') || '0' : t; };

/**
 * Listado de cheques recibidos (home banking): separa los cheques legibles, descarta los que ya están cargados en otro
 * pago vivo (mismo número + importe, o mismo número + librador) y decide si el listado se descarta entero (sin cheques
 * legibles, todos ya cargados, o cheques emitidos por el grupo). Devuelve { descartar } o { d, resto, repetidos, ilegibles }.
 */
export async function prepararListado(base, { pagoId, d }) {
  const todos = d.cheques || [];
  const legibles = todos.filter((c) => c.nro && c.importe != null && c.importe > 0);
  if (!legibles.length) return { descartar: NO_PAGO.listado_cheques };
  const unidades = await intento(() => base.get('unidades_negocio?select=cuit,tipo'), []);
  const cuitsGrupo = new Set(unidades.filter((u) => u.tipo !== 'tercero').map((u) => soloDigitos(u.cuit)).filter((c) => c.length === 11));
  const cuitDe = (c) => soloDigitos(c.librador_cuit || d.librador_cuit);
  if (legibles.every((c) => cuitsGrupo.has(cuitDe(c)))) return { descartar: 'Es un listado de cheques EMITIDOS por una empresa del grupo: no es un cobro. Si son pagos a proveedores, van en Salidas.' };
  // Ya cargados: cheques de otros pagos que no estén descartados (misma regla de número que cheques_duplicados) y pagos con esa referencia e importe (pagos_duplicados).
  const nros = [...new Set(legibles.flatMap((c) => [String(c.nro).trim(), nroClave(c.nro)]))];
  const existentes = await intento(() => base.get(`cheques?select=pago_id,nro,importe,librador_nombre,librador_cuit&nro=${inList(nros)}&pago_id=neq.${pagoId}`), []);
  const idsPago = [...new Set(existentes.map((x) => x.pago_id).filter(Boolean))];
  const vivos = idsPago.length ? new Set((await intento(() => base.get(`pagos?select=id,estado&id=${inList(idsPago)}`), [])).filter((p) => !['descartado', 'error'].includes(p.estado)).map((p) => p.id)) : new Set();
  const conRef = await intento(() => base.get(`pagos?select=id,referencia,importe&referencia=${inList(nros)}&estado=neq.descartado&id=neq.${pagoId}`), []);
  const mismoImporte = (a, b) => a != null && b != null && Math.abs(Number(a) - Number(b)) < 0.01;
  const mismoLibrador = (a, c) => {
    const ca = soloDigitos(a.librador_cuit); const cc = cuitDe(c);
    if (ca.length === 11 && ca === cc) return true;
    const na = normalizarNombre(a.librador_nombre); return !!na && na === normalizarNombre(c.librador_nombre);
  };
  const yaCargado = (c) => existentes.some((x) => vivos.has(x.pago_id) && nroClave(x.nro) === nroClave(c.nro) && (mismoImporte(x.importe, c.importe) || mismoLibrador(x, c)))
    || conRef.some((p) => nroClave(p.referencia) === nroClave(c.nro) && mismoImporte(p.importe, c.importe));
  const vistos = new Set();
  const nuevos = []; const repetidos = [];
  for (const c of legibles) {
    const k = `${nroClave(c.nro)}|${c.importe}`;
    if (vistos.has(k)) continue; // el mismo cheque dos veces en el listado
    vistos.add(k);
    (yaCargado(c) ? repetidos : nuevos).push(c);
  }
  const ilegibles = todos.length - legibles.length;
  if (!nuevos.length) return { descartar: `Cheque ya cargado: Nº ${repetidos.map((c) => c.nro).join(', ')}. El listado no trae cobros nuevos.`, repetidos };
  const [primero, ...resto] = nuevos;
  const tipo = primero.es_electronico === false ? 'cheque' : 'echeq';
  return {
    resto, repetidos, ilegibles,
    d: {
      ...d, tipo, importe: primero.importe, fecha_operacion: primero.fecha_emision ?? d.fecha_operacion, referencia: primero.nro, nro_orden_pago: null,
      banco_emisor: primero.banco ?? d.banco_emisor, pagador_nombre: primero.librador_nombre ?? null, pagador_cuit: primero.librador_cuit ?? null,
      librador_nombre: primero.librador_nombre ?? null, librador_cuit: primero.librador_cuit ?? null, cheques: [primero], otros_pagos: [], retenciones: [],
      _listado: { cheques: legibles.length, nuevos: nuevos.length, ya_cargados: repetidos.map((c) => c.nro), total: legibles.reduce((a, c) => a + c.importe, 0) },
    },
  };
}

/** Completa el pago `pagoId` con la lectura `d` y deja cheques, retenciones, orden de pago y avisos. Devuelve { aviso, duplicado }. */
export async function guardarLectura(base, { pagoId, path, nombre, d: leida, origen = 'app', hoy }) {
  // Listado de cheques RECIBIDOS: cada cheque es un cobro (el primero va en este pago, el resto en pagos hermanos del mismo archivo).
  const listado = leida.documento === 'listado_cheques' ? await prepararListado(base, { pagoId, d: leida }) : null;
  if (listado?.descartar) {
    await base.update('pagos', `id=${eq(pagoId)}`, {
      estado: 'descartado', tipo: null, importe: null, cuenta_destino_id: null, punto_venta_id: null, fecha_operacion: leida.fecha_operacion,
      moneda: leida.moneda || 'ARS', cliente_texto: leida.pagador_nombre ?? leida.librador_nombre, extraccion_json: { ...leida, _lector: VERSION_LECTOR }, sugerencia_motivo: listado.descartar,
    });
    return { aviso: listado.descartar, duplicado: !!listado.repetidos?.length, noEsPago: true };
  }
  const d = listado ? listado.d : leida;
  const s = await sugerir(base, d);
  const tipo = d.tipo ?? (d.cheques?.length ? (d.cheques[0].es_electronico ? 'echeq' : 'cheque') : null);
  const esOrdenPago = d.documento === 'orden_pago';
  const noEsPago = !listado && !!d.documento && d.documento in NO_PAGO;
  const solaRetencion = d.documento === 'certificado_retencion';
  const importePago = esOrdenPago ? (d.importe_neto ?? d.importe) : d.importe;
  const totalRet = (d.retenciones || []).reduce((acc, r) => acc + (r.importe || 0), 0);
  const avisos = [];

  let ordenPagoId = null;
  if (esOrdenPago) {
    try {
      const [op] = await base.insert('ordenes_pago', [{ cliente_id: s.cliente_id, cliente_texto: d.pagador_nombre, nro_op: d.nro_orden_pago, fecha: d.fecha_operacion, moneda: d.moneda || 'ARS', importe_bruto: d.importe_bruto, importe_neto: d.importe_neto ?? d.importe, total_retenciones: totalRet || null, archivo_path: path, extraccion_json: d }]);
      ordenPagoId = op?.id || null;
      if (ordenPagoId && d.comprobantes?.length) await intento(() => base.insert('orden_pago_comprobantes', d.comprobantes.map((c) => ({ orden_pago_id: ordenPagoId, ...c })), { devolver: false }));
    } catch (error) {
      if (/23505|duplicate/i.test(String(error?.body || error?.message))) avisos.push('Esta orden de pago ya estaba cargada para ese cliente.');
    }
  }

  // Retenciones: la orden de pago y su certificado informan la MISMA retención; si ya está (mismo importe y cliente o agente), no se duplica.
  const agenteCuit = soloDigitos(d.pagador_cuit);
  // Nº de orden: «X0002-00002777» = «0002-2777» (cada tramo sin ceros a la izquierda); sin guion, solo los dígitos.
  const norm = (v) => { const m = String(v ?? '').match(/(\d+)\D+(\d+)\s*$/); return m ? `${Number(m[1])}-${Number(m[2])}` : soloDigitos(v).replace(/^0+/, ''); };
  // 10/12 (práctica con la carpeta Comprobantes): si los certificados se subieron ANTES que su orden de pago, quedaron con
  // el número de la orden pero sin vincular. Al llegar la orden, se vinculan (aunque la orden no liste las retenciones).
  if (ordenPagoId && norm(d.nro_orden_pago)) {
    const sueltas = await intento(() => base.get('retenciones?select=id,orden_pago_ref&orden_pago_id=is.null&orden_pago_ref=not.is.null&limit=500'), []);
    for (const r of sueltas.filter((x) => norm(x.orden_pago_ref) === norm(d.nro_orden_pago))) {
      await intento(() => base.update('retenciones', `id=${eq(r.id)}`, { orden_pago_id: ordenPagoId }));
    }
  }
  let retVinculada = false;
  for (const r of d.retenciones || []) {
    const ref = r.orden_pago_ref ?? (esOrdenPago ? d.nro_orden_pago : null);
    let ordenId = ordenPagoId;
    if (!ordenId && norm(ref)) {
      const ops = await intento(() => base.get(`ordenes_pago?select=id,nro_op&estado=neq.descartada${s.cliente_id ? `&cliente_id=${eq(s.cliente_id)}` : ''}&limit=500`), []);
      ordenId = ops.find((o) => norm(o.nro_op) === norm(ref))?.id || null;
    }
    if (ordenId) retVinculada = true;
    const mismas = await intento(() => base.get(`retenciones?select=id,cliente_id,agente_cuit,orden_pago_id,nro_certificado&importe=eq.${r.importe}`), []);
    const igual = mismas.find((x) => (s.cliente_id && x.cliente_id === s.cliente_id) || (agenteCuit.length === 11 && soloDigitos(x.agente_cuit) === agenteCuit));
    if (igual) {
      const cambios = {};
      if (!igual.nro_certificado && r.nro_certificado) cambios.nro_certificado = r.nro_certificado;
      if (!igual.orden_pago_id && ordenId) cambios.orden_pago_id = ordenId;
      if (Object.keys(cambios).length) await intento(() => base.update('retenciones', `id=${eq(igual.id)}`, cambios));
      if (igual.orden_pago_id || ordenId) retVinculada = true;
      continue;
    }
    try {
      await base.insert('retenciones', [{ orden_pago_id: ordenId, orden_pago_ref: ref, pago_id: pagoId, cliente_id: s.cliente_id, agente_nombre: d.pagador_nombre, agente_cuit: agenteCuit || null, tipo: r.tipo || 'otro', jurisdiccion: r.jurisdiccion, nro_certificado: r.nro_certificado, fecha: r.fecha, base_imponible: r.base_imponible, alicuota: r.alicuota, importe: r.importe, moneda: d.moneda || 'ARS', archivo_path: path }], { devolver: false });
    } catch (error) {
      if (/23505|duplicate/i.test(String(error?.body || error?.message))) avisos.push(`El certificado Nº ${r.nro_certificado || 's/n'} ya estaba cargado.`);
    }
  }

  if (d.cheques?.length && (listado || d.documento !== 'listado_cheques')) {
    await intento(() => base.insert('cheques', d.cheques.map((c) => chequeFila(pagoId, c, tipo, d)), { devolver: false }));
  }

  let mensajeDocumento = null;
  if (solaRetencion) {
    const tipos = [...new Set((d.retenciones || []).map((r) => (r.tipo || 'otro').toUpperCase()))].join(', ');
    mensajeDocumento = `Certificado de retención ${tipos} por $ ${pesos(totalRet)}${retVinculada ? ' · vinculado a su orden de pago' : ' · sin orden de pago cargada todavía'}`;
  } else if (noEsPago) mensajeDocumento = NO_PAGO[d.documento];
  else if (totalRet > 0) avisos.push(`Incluye retenciones por $ ${pesos(totalRet)}.`);

  const fechaPago = noEsPago ? d.fecha_operacion : fechaRecepcion(tipo, d.fecha_operacion, nombre, hoy);
  await base.update('pagos', `id=${eq(pagoId)}`, {
    estado: noEsPago ? 'descartado' : 'extraido',
    tipo: noEsPago ? null : tipo,
    fecha_operacion: fechaPago,
    importe: noEsPago ? null : importePago,
    moneda: d.moneda || 'ARS',
    referencia: d.referencia ?? d.nro_orden_pago ?? null,
    banco_emisor: d.banco_emisor,
    cliente_texto: d.pagador_nombre ?? d.librador_nombre,
    cliente_id: s.cliente_id,
    cuenta_destino_id: noEsPago ? null : s.cuenta_destino_id,
    unidad_sugerida_id: s.unidad_sugerida_id,
    punto_venta_id: noEsPago ? null : s.punto_venta_id,
    orden_pago_id: ordenPagoId,
    extraccion_json: { ...d, _lector: VERSION_LECTOR },
    ...(noEsPago ? { sugerencia_motivo: mensajeDocumento } : {}),
  });
  if (noEsPago) return { aviso: mensajeDocumento, duplicado: false, noEsPago: true };

  // Orden de pago + la transferencia o cheque que la paga = UN cobro: la orden queda como respaldo.
  if (importePago != null && importePago > 0) {
    const gemelos = await intento(() => base.get(`pagos?select=id,extraccion_json,orden_pago_id,cliente_id&id=neq.${pagoId}&estado=${inList(PENDIENTES)}&importe=gte.${importePago - 0.01}&importe=lte.${importePago + 0.01}&limit=20`), []);
    const g = gemelos.find((x) => (x.extraccion_json?.documento === 'orden_pago') !== esOrdenPago);
    if (g) {
      const idOrden = esOrdenPago ? pagoId : g.id;
      const idPago = esOrdenPago ? g.id : pagoId;
      const ordenDeLaOp = esOrdenPago ? ordenPagoId : g.orden_pago_id;
      await intento(() => base.update('pagos', `id=${eq(idOrden)}`, { estado: 'descartado', sugerencia_motivo: 'Orden de pago de respaldo: el cobro es el pago cargado por el mismo importe (queda uno solo para confirmar).' }));
      const clienteOrden = esOrdenPago ? s.cliente_id : g.cliente_id;
      const clientePago = esOrdenPago ? g.cliente_id : s.cliente_id;
      const cambios = {};
      if (ordenDeLaOp) cambios.orden_pago_id = ordenDeLaOp;
      if (clienteOrden && !clientePago) cambios.cliente_id = clienteOrden;
      if (Object.keys(cambios).length) await intento(() => base.update('pagos', `id=${eq(idPago)}`, cambios));
      if (esOrdenPago) return { aviso: 'Es la orden de pago de un pago ya cargado: queda como respaldo y no hay que confirmarla.', duplicado: false };
      avisos.push('Coincide con una orden de pago cargada: la orden quedó como respaldo de este pago.');
    }
  }

  // Varios pagos en un archivo: se separan y se agrupan en una cobranza.
  const adicionales = (d.otros_pagos || []).filter((a) => a.importe != null);
  if (adicionales.length) {
    const [cob] = await intento(() => base.insert('cobranzas', [{ cliente_id: s.cliente_id, unidad_id: s.unidad_sugerida_id, origen: 'archivo' }]), []);
    for (const a of adicionales) {
      const sa = await sugerir(base, { ...d, destino_nombre: a.destino_nombre, destino_cbu: a.destino_cbu, destino_alias: a.destino_alias, destino_cuenta: a.destino_cuenta, destino_cuit: a.destino_cuit ?? d.destino_cuit, otros_pagos: [] });
      const tipoA = a.tipo ?? tipo;
      await intento(() => base.insert('pagos', [{
        estado: 'extraido', tipo: tipoA, archivo_path: path, fecha_operacion: fechaRecepcion(tipoA, a.fecha_operacion ?? d.fecha_operacion, nombre, hoy),
        importe: a.importe, moneda: a.moneda || d.moneda || 'ARS', referencia: a.referencia, banco_emisor: d.banco_emisor, cliente_texto: d.pagador_nombre,
        cliente_id: s.cliente_id, cuenta_destino_id: sa.cuenta_destino_id, unidad_sugerida_id: sa.unidad_sugerida_id ?? s.unidad_sugerida_id, punto_venta_id: sa.punto_venta_id,
        sugerencia_motivo: [...sa.motivo, 'Venía en el mismo archivo que otro pago'].join(' · '), extraccion_json: { ...a, _de_archivo_multiple: true }, origen, cobranza_id: cob?.id ?? null,
      }], { devolver: false }));
    }
    if (cob) await intento(() => base.update('pagos', `id=${eq(pagoId)}`, { cobranza_id: cob.id }));
    avisos.push(`El archivo trae ${adicionales.length + 1} pagos: se separaron y quedaron agrupados en una cobranza.`);
  }

  if (listado) {
    for (const c of listado.resto) {
      const tipoC = c.es_electronico === false ? 'cheque' : 'echeq';
      const dc = { ...leida, pagador_nombre: c.librador_nombre ?? null, pagador_cuit: c.librador_cuit ?? null, librador_nombre: c.librador_nombre ?? null, librador_cuit: c.librador_cuit ?? null, otros_pagos: [] };
      const sc = await sugerir(base, dc);
      const [nuevo] = await intento(() => base.insert('pagos', [{
        estado: 'extraido', tipo: tipoC, archivo_path: path, fecha_operacion: fechaRecepcion(tipoC, c.fecha_emision ?? leida.fecha_operacion, nombre, hoy),
        importe: c.importe, moneda: leida.moneda || 'ARS', referencia: c.nro, banco_emisor: c.banco ?? leida.banco_emisor, cliente_texto: c.librador_nombre,
        cliente_id: sc.cliente_id, cuenta_destino_id: sc.cuenta_destino_id ?? s.cuenta_destino_id, unidad_sugerida_id: sc.unidad_sugerida_id ?? s.unidad_sugerida_id, punto_venta_id: sc.punto_venta_id ?? s.punto_venta_id,
        sugerencia_motivo: [...sc.motivo, 'Cheque del mismo listado que otros cobros'].join(' · ').slice(0, 1000),
        extraccion_json: { documento: 'listado_cheques', tipo: tipoC, ...c, _de_archivo_multiple: true, _lector: VERSION_LECTOR }, origen,
      }]), []);
      if (nuevo?.id) await intento(() => base.insert('cheques', [chequeFila(nuevo.id, c, tipoC)], { devolver: false }));
    }
    const cargados = listado.resto.length + 1;
    avisos.push(`El listado trae ${cargados} cheque${cargados === 1 ? '' : 's'} nuevo${cargados === 1 ? '' : 's'}: se cargó cada uno como un cobro aparte.`);
    if (listado.repetidos.length) avisos.unshift(`Cheque ya cargado: Nº ${listado.repetidos.map((c) => c.nro).join(', ')} (no se cargó de nuevo).`);
    if (listado.ilegibles) avisos.push(`${listado.ilegibles} cheque${listado.ilegibles === 1 ? '' : 's'} del listado sin número o importe legible: cargalo${listado.ilegibles === 1 ? '' : 's'} a mano.`);
  }

  // Duplicados: se miran DESPUÉS de guardar (la vista ya ve este pago).
  const dups = duplicadosReales({ referencia: d.referencia ?? d.nro_orden_pago ?? null }, await intento(() => base.get(`pagos_duplicados?select=motivo,otro_fecha,otro_referencia&pago_id=${eq(pagoId)}&limit=6`), []));
  for (const x of dups) {
    if (x.motivo === 'referencia_e_importe') avisos.unshift(`Posible duplicado: mismo número de operación e importe que otro pago${x.otro_fecha ? ` (${x.otro_fecha})` : ''}.`);
    else if (x.motivo === 'referencia') avisos.push('Mismo número de operación que otro pago, con otro importe: revisalo.');
    else avisos.push('Mismo importe, fecha y cliente que otro pago.');
  }
  if (d.cheques?.some((c) => c.nro)) {
    const ch = await intento(() => base.get(`cheques_duplicados?select=nro&pago_id=${eq(pagoId)}`), []);
    if (ch.length) avisos.unshift(`Cheque ya cargado: Nº ${[...new Set(ch.map((c) => c.nro))].join(', ')}.`);
  }
  // Cheques físicos: un aviso por cheque que no cierra (no «dudoso» todo el pago por uno solo).
  const avisosCheques = avisosDeCheques(d);
  if (avisosCheques.length) avisos.push(...avisosCheques);
  else if ((d.confianza ?? 1) < 0.6 && !d._cheques_revisados) avisos.push('La lectura salió dudosa: revisá importe y fecha contra el archivo.');
  const motivo = [...s.motivo, s.via_tercero ? `Entró por ${s.tercero_codigo}: indicar cliente y empresa` : null, ...avisos].filter(Boolean).join(' · ');
  if (motivo) await intento(() => base.update('pagos', `id=${eq(pagoId)}`, { sugerencia_motivo: motivo.slice(0, 1000) }));
  const faltan = [importePago == null && 'el importe', !fechaPago && 'la fecha'].filter(Boolean);
  return {
    aviso: avisos[0] || (faltan.length ? `No se leyó ${faltan.join(' ni ')}: completalo a mano.` : null),
    duplicado: dups.length > 0 || avisos.some((a) => /ya estaba|ya cargado/i.test(a)),
  };
}

// ─────────────────────────── IA ───────────────────────────

async function gastoDelMes(base, now) {
  const desde = `${hoyAR(now).slice(0, 7)}-01T03:00:00Z`;
  const filas = await intento(() => base.get(`uso_ia?select=costo_usd&modo=like.app*&creado_at=gte.${desde}&limit=5000`), []);
  return filas.reduce((acc, f) => acc + (Number(f.costo_usd) || 0), 0);
}

/** Ejemplos del equipo para el pedido. `excluirPagoId`: al PROBAR el lector contra un pago ya confirmado, sus propias
 * correcciones no van (sería pasarle la respuesta). */
export async function ejemplosParaLeer(base, nombre, { excluirPagoId = '' } = {}) {
  const filas = await intento(() => base.get(`correcciones_lectura?select=pago_id,campo,valor_leido,valor_final,documento,tipo_pago,archivo,created_at,pago:pagos(banco_emisor)&campo=${inList(CAMPOS_LECTURA)}&order=created_at.desc&limit=80`), []);
  return ejemplosDeCorrecciones(filas.filter((f) => !excluirPagoId || f.pago_id !== excluirPagoId).map((f) => ({ ...f, banco: f.pago?.banco_emisor || null })), { archivo: nombre });
}

// 5/12: reglas de lectura que escribieron y aprobaron los expertos (Configuración → Asistente → Entrenamiento intensivo →
// Recibos). Se leen de crm_system_status 'recibos-reglas' (5 minutos en memoria) y solo van las que corresponden.
let reglasCache = { at: 0, rules: [] };
export function olvidarReglasEnMemoria() { reglasCache = { at: 0, rules: [] }; }
export async function reglasDeLectura(environment, http, { now = Date.now() } = {}) {
  if (now - reglasCache.at < 5 * 60000) return reglasCache.rules;
  let rules = [];
  try {
    const response = await http(`${environment.SUPABASE_URL}/rest/v1/crm_system_status?select=detail&key=eq.${RECIBOS_RULES_KEY}`, { headers: serviceHeaders(environment) });
    if (response.ok) rules = (await response.json())?.[0]?.detail?.rules || [];
  } catch { rules = reglasCache.rules; }
  reglasCache = { at: now, rules: Array.isArray(rules) ? rules : [] };
  return reglasCache.rules;
}
export async function reglasParaLeer(environment, http, { nombre = '', mime = '', hint = {}, now = Date.now() } = {}) {
  const elegidas = rulesForPrompt(await reglasDeLectura(environment, http, { now }), { nombre, mime, hint });
  return { texto: formatRules(elegidas), cantidad: elegidas.length };
}

/** Arma el pedido (prompt + ejemplos + reglas). Lo usan la lectura real y la prueba del entrenamiento. */
export function systemLector({ ejemplos = '', reglas = '' } = {}) {
  return [LECTOR_PROMPT, reglas, ejemplos].filter(Boolean).join('\n\n');
}

/**
 * Lee un archivo con la IA SIN tocar la base (ni pagos ni uso_ia). Devuelve { datos, usage, modelo } o { error, usage }.
 * La prueba del entrenamiento (lib/ai-recibos.mjs) usa esta función directo.
 */
export async function leerArchivo({ environment, http, mime, data, nombre, now = Date.now(), system = LECTOR_PROMPT, timeoutMs = 45000, onUsage = null }) {
  const modelo = environment.RECIBOS_READER_MODEL || LECTOR_MODEL;
  const hoy = hoyAR(now);
  const ask = `Hoy es ${hoy}. Archivo: «${String(nombre || '').slice(0, 80)}». Leé este comprobante y devolvé el JSON.`;
  const inicio = Date.now();
  const usos = [];
  // 11/12: las fotos se leen con más esfuerzo (con «low» la foto de 6 cheques salió solo con los números).
  const effort = /^image\//.test(mime) ? 'medium' : 'low';
  const anotar = async (usage, m) => { if (!usage) return; usos.push([m, usage]); if (onUsage) await onUsage(usage, m); };
  let result = await readWithAi({ environment, http, system, mime, data, ask, model: modelo, maxTokens: 8000, tag: 'recibos-read', timeoutMs, effort });
  await anotar(result?.usage, modelo);
  // Se cortó por largo (órdenes de pago con muchas facturas): un reintento con más lugar, solo si queda tiempo (la función corta a los 60 s).
  if (!result.error && result.stopReason === 'max_tokens' && Date.now() - inicio < 18000) {
    result = await readWithAi({ environment, http, system, mime, data, ask, model: modelo, maxTokens: 16000, tag: 'recibos-read', timeoutMs: 30000, effort });
    await anotar(result?.usage, modelo);
  }
  const usd = () => usos.reduce((acc, [m, u]) => acc + costoUsd(m, u), 0);
  if (result.error) return { error: result.error.body?.error || 'La IA no pudo leerlo.', usd: usd(), modelo };
  let datos = normalizarLectura(result.text);
  if (!datos) return { error: 'La IA no devolvió datos claros: completalo a mano.', usd: usd(), modelo };
  // Cheques físicos en foto: los que quedaron incompletos o no cierran se vuelven a leer DE A UNO (misma foto, el pedido
  // apunta a ese cheque), en paralelo y solo si queda tiempo. Después se controla cada cheque y el total es la suma.
  if (/^image\//.test(mime)) {
    const releer = chequesParaReleer(datos, { hoy }).slice(0, 8);
    const resta = timeoutMs - (Date.now() - inicio) - 1500;
    if (releer.length && resta >= 10000) {
      const modeloCheque = environment.RECIBOS_CHEQUE_MODEL || modelo;
      const total = datos.cheques.length;
      const lecturas = await Promise.all(releer.map(async ({ c, indice }) => {
        const r = await readWithAi({ environment, http, system: CHEQUE_PROMPT, mime, data, ask: `Hoy es ${hoy}. ${pedidoCheque(c, total)}`, model: modeloCheque, maxTokens: 3000, tag: 'recibos-cheque', timeoutMs: resta, effort: 'medium' });
        await anotar(r?.usage, modeloCheque);
        return { indice, cheque: r.error ? null : normalizarCheque(r.text) };
      }));
      const cheques = [...datos.cheques];
      for (const { indice, cheque } of lecturas) if (cheque) cheques[indice] = unirCheque(cheques[indice], cheque);
      datos = { ...datos, cheques, _segunda_pasada: lecturas.filter((x) => x.cheque).length };
    }
    datos = revisarCheques(datos, { hoy });
  }
  return { datos, usd: usd(), modelo };
}

/** Lee el archivo con la IA (con ejemplos del equipo y reglas aprendidas) y anota el costo. Devuelve { datos } o { error }. */
export async function leerConIa({ base, environment, http, mime, data, nombre, sha, userId, now = Date.now(), hint = {} }) {
  if (!environment.ANTHROPIC_API_KEY) return { error: 'Falta la clave de la IA en el servidor: completalo a mano.' };
  const tope = Number(environment.RECIBOS_IA_TOPE_USD) > 0 ? Number(environment.RECIBOS_IA_TOPE_USD) : TOPE_MENSUAL_USD;
  if (await gastoDelMes(base, now) >= tope) return { error: `Se llegó al tope mensual de lectura con IA (US$ ${tope}): completalo a mano o pedile a Felipe que lo suba.`, tope: true };
  const [ejemplos, reglas] = await Promise.all([
    ejemplosParaLeer(base, nombre),
    reglasParaLeer(environment, http, { nombre, mime, hint, now }).catch(() => ({ texto: '', cantidad: 0 })),
  ]);
  const anotar = (usage, modelo) => intento(() => base.insert('uso_ia', [{ archivo_sha256: sha, modelo, modo: `app-${mime === 'application/pdf' ? 'documento' : 'imagen'}`, entrada: Number(usage.input_tokens) || 0, salida: Number(usage.output_tokens) || 0, costo_usd: costoUsd(modelo, usage), user_id: userId || null }], { devolver: false }));
  const lectura = await leerArchivo({ environment, http, mime, data, nombre, now, system: systemLector({ ejemplos, reglas: reglas.texto }), onUsage: anotar });
  if (lectura.error) return { error: lectura.error };
  return { datos: lectura.datos, ejemplos: ejemplos ? ejemplos.split('\n').length - 1 : 0, reglas: reglas.cantidad };
}

const NOMBRE = (name, mime) => {
  const b = String(name || 'comprobante').replace(/[^\w.\-]+/g, '_').slice(0, 80) || 'comprobante';
  return /\.\w{2,4}$/.test(b) ? b : `${b}.${mime === 'application/pdf' ? 'pdf' : mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg'}`;
};

/**
 * Sube, lee con IA y guarda el pago. Misma respuesta que la lectura por el motor de PoliRecibos:
 * { pago_id, archivo_repetido, posible_duplicado, aviso, estado }.
 */
export async function recibosLeerDirecto(request, environment = process.env, http = fetch, { caller = null, now = Date.now } = {}) {
  if (!environment.SUPABASE_URL || !environment.SUPABASE_SERVICE_ROLE_KEY) return { status: 503, body: { error: 'La lectura de comprobantes no está configurada en el servidor.' } };
  const file = fileFromRequest(request);
  if (file.error) return file.error;
  const base = baseRecibos(environment, http);
  const bytes = Buffer.from(file.data, 'base64');
  const sha = createHash('sha256').update(bytes).digest('hex');
  const nombre = NOMBRE(request.body?.name, file.mime);
  try {
    const [ya] = await base.get(`pagos?select=id,estado,subido_por,created_at&archivo_sha256=${eq(sha)}&limit=1`);
    if (ya) return { status: 200, body: { ok: true, pago_id: ya.id, archivo_repetido: true, posible_duplicado: false, aviso: 'Este archivo ya estaba cargado.', estado: ya.estado, subido_por: ya.subido_por || null, subido_at: ya.created_at || null } };
    const hoy = hoyAR(now());
    const path = `${hoy.slice(0, 7)}/${sha.slice(0, 16)}-${nombre}`;
    await base.subir(path, bytes, file.mime);
    const origen = ['app', 'enlace'].includes(request.body?.origen) ? request.body.origen : 'app';
    const [pago] = await base.insert('pagos', [{ estado: 'recibido', archivo_path: path, archivo_sha256: sha, origen }]);
    const lectura = await leerConIa({ base, environment, http, mime: file.mime, data: file.data, nombre, sha, userId: caller?.id, now: now() });
    if (lectura.error) {
      await intento(() => base.update('pagos', `id=${eq(pago.id)}`, { sugerencia_motivo: lectura.error }));
      return { status: 200, body: { ok: true, pago_id: pago.id, archivo_repetido: false, posible_duplicado: false, aviso: `Guardado sin leer: ${lectura.error}`, estado: 'recibido', manual: true } };
    }
    const res = await guardarLectura(base, { pagoId: pago.id, path, nombre, d: lectura.datos, origen, hoy });
    return { status: 200, body: { ok: true, pago_id: pago.id, archivo_repetido: false, posible_duplicado: !!res.duplicado, aviso: res.aviso, estado: res.noEsPago ? 'descartado' : 'extraido', ejemplos: lectura.ejemplos || 0 } };
  } catch (error) {
    if (/23505|duplicate/i.test(String(error?.body || error?.message))) return { status: 200, body: { ok: true, archivo_repetido: true, aviso: 'Este archivo ya estaba cargado.' } };
    console.error('recibos-lector', String(error?.message || error).slice(0, 300));
    return { status: 502, body: { error: 'No se pudo guardar el comprobante. Probá de nuevo en un rato.' } };
  }
}

export const MIME_EXT = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };

/**
 * «Volver a leer» (copia de releerPago de PoliRecibos): solo pagos por revisar o descartados, con archivo. Limpia lo que
 * generó la lectura anterior (cheques y retenciones de ese pago, la orden de pago del mismo archivo y los pagos separados
 * del mismo archivo que no se confirmaron) y vuelve a leer. Lo que eligió una persona (cliente, empresa) se conserva.
 */
export async function recibosReleer(request, environment = process.env, http = fetch, { caller = null, now = Date.now } = {}) {
  const id = String(request.body?.pago_id || '');
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { status: 400, body: { error: 'Falta el pago.' } };
  if (!environment.SUPABASE_URL || !environment.SUPABASE_SERVICE_ROLE_KEY) return { status: 503, body: { error: 'La lectura no está configurada en el servidor.' } };
  const base = baseRecibos(environment, http);
  const [p] = await intento(() => base.get(`pagos?select=id,estado,archivo_path,archivo_sha256,origen,orden_pago_id,cliente_id,unidad_id,extraccion_json&id=${eq(id)}&limit=1`), []);
  if (!p) return { status: 404, body: { error: 'No se encontró el comprobante.' } };
  if (![...PENDIENTES, 'descartado', 'error'].includes(p.estado)) return { status: 409, body: { error: 'Ya está confirmado: no se vuelve a leer.' } };
  if (!p.archivo_path) return { status: 400, body: { error: 'Se cargó a mano: no tiene archivo para leer.' } };
  if (p.extraccion_json?._de_archivo_multiple) return { status: 400, body: { error: 'Este pago salió de un archivo con varios pagos: volvé a leer el primero de ese archivo.' } };
  const hermanos = await intento(() => base.get(`pagos?select=id,estado&archivo_path=${eq(p.archivo_path)}&id=neq.${id}`), []);
  if (hermanos.some((h) => ![...PENDIENTES, 'descartado', 'error'].includes(h.estado))) return { status: 409, body: { error: 'Otro pago de este mismo archivo ya está confirmado: no se vuelve a leer.' } };
  const ext = String(p.archivo_path).split('.').pop().toLowerCase();
  const mime = MIME_EXT[ext];
  if (!mime) return { status: 400, body: { error: 'Ese tipo de archivo no se puede leer.' } };
  let bytes;
  try { bytes = await base.bajar(p.archivo_path); } catch { return { status: 404, body: { error: 'No se pudo abrir el archivo guardado.' } }; }
  const nombre = String(p.archivo_path).split('/').pop();
  const previa = p.extraccion_json || {};
  const lectura = await leerConIa({ base, environment, http, mime, data: bytes.toString('base64'), nombre, sha: p.archivo_sha256, userId: caller?.id, now: now(), hint: { documento: previa.documento, tipo: previa.tipo, banco: previa.banco_emisor } });
  if (lectura.error) return { status: 200, body: { ok: false, aviso: lectura.error } };
  // Recién con la lectura nueva en la mano se limpia lo anterior.
  const vivos = hermanos.filter((h) => h.estado !== 'descartado').map((h) => h.id);
  if (vivos.length) {
    await intento(() => base.remove('cheques', `pago_id=${inList(vivos)}`));
    await intento(() => base.update('pagos', `id=${inList(vivos)}`, { estado: 'descartado', sugerencia_motivo: 'Reemplazado al volver a leer el archivo.', cobranza_id: null }));
  }
  await intento(() => base.remove('cheques', `pago_id=${eq(id)}`));
  await intento(() => base.remove('retenciones', `pago_id=${eq(id)}`));
  if (p.orden_pago_id) {
    const [op] = await intento(() => base.get(`ordenes_pago?select=id,archivo_path&id=${eq(p.orden_pago_id)}&limit=1`), []);
    if (op && op.archivo_path === p.archivo_path) await intento(() => base.update('ordenes_pago', `id=${eq(op.id)}`, { estado: 'descartada' }));
  }
  await base.update('pagos', `id=${eq(id)}`, { estado: 'recibido', orden_pago_id: null, cobranza_id: null, sugerencia_motivo: null });
  const res = await guardarLectura(base, { pagoId: id, path: p.archivo_path, nombre, d: lectura.datos, origen: p.origen || 'app', hoy: hoyAR(now()) });
  const [ahora] = await intento(() => base.get(`pagos?select=cliente_id,unidad_id&id=${eq(id)}&limit=1`), []);
  const conservar = {};
  if (p.cliente_id && !ahora?.cliente_id) conservar.cliente_id = p.cliente_id;
  if (p.unidad_id && !ahora?.unidad_id) conservar.unidad_id = p.unidad_id;
  if (Object.keys(conservar).length) await intento(() => base.update('pagos', `id=${eq(id)}`, conservar));
  await intento(() => base.insert('auditoria', [{ user_id: caller?.id || null, entidad: 'pagos', entidad_id: id, accion: 'volver_a_leer', detalle: { desde: 'poliplast-app', aviso: res.aviso || null } }], { devolver: false }));
  return { status: 200, body: { ok: true, aviso: res.aviso || 'Leído de nuevo.', ejemplos: lectura.ejemplos || 0 } };
}
