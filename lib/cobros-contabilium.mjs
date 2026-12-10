// Cobros → Cobranzas → «Cargar en Contabilium» (10/12, portado de PoliRecibos cargar.ts).
// Arma el pedido POST /api/comprobantes/cobranza de Contabilium (formato probado el 26/10 con un recibo de prueba:
// { IdCliente, IdPuntoVenta, Fecha, Observaciones, Detalle:[{IDComprobante (0 = a cuenta), Importe ARS}],
//   FormasDePago:[{FormaDePago, NroReferencia, Importe, IdBanco}], TipoDeCambio si hay facturas en dólares }).
// OJO: en Contabilium el recibo sale EMITIDO con su numeración (la API no tiene borradores).
// Por ahora SOLO SIMULA: devuelve lo que se mandaría, no llama a Contabilium ni guarda nada. Emitir de verdad lo
// decide Felipe; hasta entonces el servidor responde 409 aunque se pida emitir.
import { baseRecibos } from './recibos-lector.mjs';

const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;
export const FORMA_CB = { transferencia: 'Transferencia', deposito: 'Depósito' };
const uuid = /^[0-9a-f-]{36}$/i;
const uno = (x) => (Array.isArray(x) ? x[0] : x) || null;

/** Nº de banco de Contabilium para el pago: el del tercero (SERCOB/MASTIN) en la empresa que emite, o el de la cuenta. */
export function bancoCb(pago, terceros = new Map()) {
  const cuenta = uno(pago.cuenta);
  const dueno = uno(cuenta?.unidad);
  const tercero = terceros.get(`${cuenta?.unidad_id}:${pago.unidad_id}`);
  if (tercero) return tercero;
  if (dueno?.tipo === 'tercero') return null;
  return cuenta?.contabilium_banco_id ? Number(cuenta.contabilium_banco_id) : null;
}

/** Por qué no se puede cargar sola esta cobranza (null = se puede). Mismas reglas que PoliRecibos. */
export function motivoNoCarga({ pagos = [], retenciones = 0, terceros = new Map() } = {}) {
  if (!pagos.length) return 'No encontré los pagos.';
  if (pagos.some((p) => p.estado === 'recibo_emitido')) return 'Este pago ya tiene recibo emitido.';
  if (pagos.some((p) => p.estado !== 'confirmado')) return 'Primero confirmá que el pago llegó al banco.';
  if (new Set(pagos.map((p) => `${p.cliente_id}:${p.unidad_id}`)).size > 1) return 'Los pagos son de distinto cliente o empresa.';
  if (!pagos[0].cliente_id || !uno(pagos[0].unidad)) return 'Falta el cliente o la empresa.';
  if (pagos.some((p) => !FORMA_CB[p.tipo || ''])) return 'Por ahora se cargan solas las transferencias y los depósitos. Los cheques, e-cheqs y el efectivo se cargan a mano en Contabilium.';
  if (retenciones > 0) return 'Tiene retenciones: por ahora esa cobranza se carga a mano en Contabilium.';
  const sinBanco = pagos.find((p) => !bancoCb(p, terceros));
  if (sinBanco) {
    const cuenta = uno(sinBanco.cuenta);
    const dueno = uno(cuenta?.unidad);
    if (dueno?.tipo === 'tercero') return `Falta el Nº del banco de ${dueno.codigo} en la Contabilium de ${uno(sinBanco.unidad)?.codigo || 'la empresa'}.`;
    return cuenta ? `Falta vincular la cuenta ${cuenta.banco}${cuenta.alias ? ` (${cuenta.alias})` : ''} con su banco en Contabilium.` : 'Falta la cuenta donde entró el pago.';
  }
  if (pagos.some((p) => p.moneda === 'USD' && !(Number(p.importe_ars) > 0))) return 'Hay un pago en dólares sin tipo de cambio.';
  return null;
}

/**
 * Arma el cuerpo del pedido. facturas = las elegidas, en orden, con saldo y moneda (las NC no van).
 * Cada factura recibe en pesos lo que se puede saldar (las de dólares al TC); lo que sobra va a cuenta (IDComprobante 0).
 */
export function cuerpoCobranza({ pagos, terceros = new Map(), idCliente, facturas = [], tc = 0, puntoVenta, hoy }) {
  const formas = pagos.map((p) => ({
    FormaDePago: FORMA_CB[p.tipo],
    NroReferencia: p.referencia || '',
    Importe: r2(p.moneda === 'USD' ? p.importe_ars : p.importe),
    IdBanco: Number(bancoCb(p, terceros)),
  }));
  const total = r2(formas.reduce((s, f) => s + f.Importe, 0));
  if (!(total > 0)) return { error: 'El importe del pago está vacío.' };
  const validas = facturas.filter((f) => !String(f.tipo || '').startsWith('NC') && Number(f.saldo) > 0);
  const hayUsd = validas.some((f) => f.moneda === 'USD');
  if (hayUsd && !(Number(tc) > 0)) return { error: 'Hay facturas en dólares: falta el tipo de cambio.' };
  let resto = total;
  const detalle = [];
  for (const f of validas) {
    if (resto <= 0.004) break;
    const saldoArs = r2(f.moneda === 'USD' ? Number(f.saldo) * Number(tc) : Number(f.saldo));
    const importe = r2(Math.min(resto, saldoArs));
    if (importe <= 0) continue;
    detalle.push({ IDComprobante: Number(f.contabilium_id), Importe: importe, _comprobante: `${f.tipo || ''} ${f.numero || ''}`.trim() });
    resto = r2(resto - importe);
  }
  if (resto > 0.004) detalle.push({ IDComprobante: 0, Importe: resto, _comprobante: 'A cuenta' });
  const pv = validas.find((f) => detalle.some((d) => d.IDComprobante === Number(f.contabilium_id)))?.punto_venta_cb || puntoVenta;
  if (!pv) return { error: 'Falta el punto de venta de los recibos de esta empresa.' };
  const refs = pagos.map((p) => p.referencia).filter(Boolean);
  const cuerpo = {
    IdCliente: Number(idCliente),
    IdPuntoVenta: Number(pv),
    Fecha: hoy,
    Observaciones: `Cargado desde Poliplast App${refs.length ? ` · ref. ${refs.join(', ')}` : ''}`,
    Detalle: detalle.map(({ _comprobante, ...d }) => d),
    FormasDePago: formas,
    ...(hayUsd ? { TipoDeCambio: Number(tc) } : {}),
  };
  return { cuerpo, total, renglones: detalle.map((d) => ({ comprobante: d._comprobante, importe: d.Importe })) };
}

const hoyAR = (now = Date.now()) => new Date(now - 3 * 3600000).toISOString().slice(0, 10);

export async function cargarEnContabilium(request, environment = process.env, http = fetch, { now = Date.now } = {}) {
  const pagoIds = (Array.isArray(request.body?.pagoIds) ? request.body.pagoIds : []).filter((x) => uuid.test(String(x))).slice(0, 20);
  const facturaIds = (Array.isArray(request.body?.facturaIds) ? request.body.facturaIds : []).filter((x) => uuid.test(String(x))).slice(0, 60);
  if (!pagoIds.length) return { status: 400, body: { error: 'Faltan los pagos.' } };
  const base = baseRecibos(environment, http);
  const lista = pagoIds.join(',');
  const pagos = await base.get(`pagos?select=id,estado,tipo,importe,moneda,importe_ars,referencia,cliente_id,unidad_id,orden_pago_id,cuenta:cuentas_bancarias(banco,alias,contabilium_banco_id,unidad_id,unidad:unidades_negocio(codigo,tipo)),pv:puntos_venta(contabilium_id),unidad:unidades_negocio!pagos_unidad_id_fkey(codigo,punto_venta_recibo),cliente:clientes(razon_social,cuit)&id=in.(${lista})`);
  const ops = [...new Set(pagos.map((p) => p.orden_pago_id).filter(Boolean))];
  const rets = await base.get(`retenciones?select=id&or=(${[`pago_id.in.(${lista})`, ...(ops.length ? [`orden_pago_id.in.(${ops.join(',')})`] : [])].join(',')})&limit=1`);
  const terc = await base.get('bancos_tercero_cb?select=unidad_tercero_id,unidad_emisora_id,contabilium_banco_id');
  const terceros = new Map(terc.map((t) => [`${t.unidad_tercero_id}:${t.unidad_emisora_id}`, Number(t.contabilium_banco_id)]));
  const motivo = motivoNoCarga({ pagos, retenciones: rets.length, terceros });
  if (motivo) return { status: 200, body: { ok: false, motivo } };
  const p0 = pagos[0];
  const vinc = await base.get(`clientes_contabilium?select=contabilium_id&cliente_id=eq.${p0.cliente_id}&unidad_id=eq.${p0.unidad_id}&limit=1`);
  if (!vinc.length) return { status: 200, body: { ok: false, motivo: `El cliente no está vinculado en Contabilium para ${uno(p0.unidad)?.codigo}.` } };
  const idCliente = Number(vinc[0].contabilium_id);
  const filas = facturaIds.length
    ? await base.get(`comprobantes_cache?select=id,contabilium_id,tipo,numero,saldo,moneda,punto_venta_cb&id=in.(${facturaIds.join(',')})&unidad_id=eq.${p0.unidad_id}&cliente_contabilium_id=eq.${idCliente}`)
    : [];
  const orden = new Map(facturaIds.map((id, i) => [id, i]));
  filas.sort((a, b) => (orden.get(a.id) ?? 0) - (orden.get(b.id) ?? 0));
  const armado = cuerpoCobranza({
    pagos, terceros, idCliente, facturas: filas, tc: Number(request.body?.tc) || 0,
    puntoVenta: uno(p0.pv)?.contabilium_id || uno(p0.unidad)?.punto_venta_recibo, hoy: hoyAR(now()),
  });
  if (armado.error) return { status: 200, body: { ok: false, motivo: armado.error } };
  const simulado = { ok: true, simulado: true, empresa: uno(p0.unidad)?.codigo, cliente: uno(p0.cliente)?.razon_social || '', ...armado };
  if (request.body?.emitir !== true) return { status: 200, body: simulado };
  // Emitir de verdad todavía no está habilitado en la app (lo decide Felipe). No se llama a Contabilium.
  return { status: 409, body: { ...simulado, ok: false, motivo: 'La emisión real en Contabilium todavía está apagada: esto es lo que se mandaría.' } };
}
