// Cobros → Cobranzas → «Cargar en Contabilium» (10/12, portado de PoliRecibos cargar.ts).
// Arma el pedido POST /api/comprobantes/cobranza de Contabilium (formato probado el 26/10 con un recibo de prueba:
// { IdCliente, IdPuntoVenta, Fecha, Observaciones, Detalle:[{IDComprobante (0 = a cuenta), Importe ARS}],
//   FormasDePago:[{FormaDePago, NroReferencia, Importe, IdBanco}], TipoDeCambio si hay facturas en dólares }).
// OJO: en Contabilium el recibo sale EMITIDO con su numeración (la API no tiene borradores).
// «Ver lo que se mandaría» simula (no llama a Contabilium ni guarda nada). Emitir de verdad (Felipe dio el OK el 10/12)
// exige CONTABILIUM_EMITIR=1 en Vercel y que la empresa esté en CONTABILIUM_EMITIR_EMPRESAS (por defecto solo POLIPLAST,
// para arrancar con las transferencias al Nación). Candado: fila «pendiente» en recibos.recibos (índice único por pago
// o por cobranza): nadie emite dos veces el mismo pago. Sin respuesta de Contabilium, el candado queda puesto hasta que
// alguien mire en Contabilium y lo libere (op liberar-intento).
import { baseRecibos } from './recibos-lector.mjs';
import { contabiliumEmisor } from './contabilium.mjs';
import { EMPRESA_CLAVES } from './cobros-diagnostico.mjs';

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
  const pagos = await base.get(`pagos?select=id,estado,tipo,cobranza_id,importe,moneda,importe_ars,referencia,cliente_id,unidad_id,orden_pago_id,cuenta:cuentas_bancarias(banco,alias,contabilium_banco_id,unidad_id,unidad:unidades_negocio(codigo,tipo)),pv:puntos_venta(contabilium_id),unidad:unidades_negocio!pagos_unidad_id_fkey(codigo,punto_venta_recibo),cliente:clientes(razon_social,cuit)&id=in.(${lista})`);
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
  const empresa = uno(p0.unidad)?.codigo || '';
  const simulado = { ok: true, simulado: true, empresa, cliente: uno(p0.cliente)?.razon_social || '', ...armado };
  if (request.body?.emitir !== true) return { status: 200, body: { ...simulado, emision: emisionHabilitada(environment, empresa) } };
  const habilitada = emisionHabilitada(environment, empresa);
  if (!habilitada.ok) return { status: 409, body: { ...simulado, ok: false, motivo: habilitada.motivo } };
  return emitir({ base, terceros, environment, http, now, pagos, p0, empresa, armado, filas, tc: Number(request.body?.tc) || 0, caller: request.caller, aunqueHayaOtro: request.body?.aunqueHayaOtro === true });
}

export function emisionHabilitada(environment = {}, empresa = '') {
  if (environment.CONTABILIUM_EMITIR !== '1') return { ok: false, motivo: 'La emisión real en Contabilium está apagada (falta CONTABILIUM_EMITIR=1 en Vercel): esto es lo que se mandaría.' };
  const empresas = String(environment.CONTABILIUM_EMITIR_EMPRESAS || 'POLIPLAST').toUpperCase().split(/[\s,]+/).filter(Boolean);
  if (!empresas.includes(String(empresa).toUpperCase())) return { ok: false, motivo: `Por ahora se emite solo en ${empresas.join(', ')}. Este recibo de ${empresa || 'esta empresa'} se carga a mano.` };
  if (!EMPRESA_CLAVES[String(empresa).toUpperCase()]) return { ok: false, motivo: `No sé con qué claves de Contabilium emitir para ${empresa}.` };
  return { ok: true };
}

const mismoCliente = (r, cliente) => {
  const cuit = String(cliente?.cuit || '').replace(/\D/g, '');
  return (cuit && String(r?.NroDocumento || '').replace(/\D/g, '') === cuit) || (!!cliente?.razon_social && String(r?.RazonSocial || '').toLowerCase() === String(cliente.razon_social).toLowerCase());
};

async function auditar(base, caller, id, accion, detalle) {
  try { await base.insert('auditoria', [{ user_id: caller?.id || null, entidad: 'recibos', entidad_id: id, accion, detalle }], { devolver: false }); } catch { /* la auditoría no frena */ }
}

async function emitir({ base, terceros, environment, http, now, pagos, p0, empresa, armado, filas, tc, caller, aunqueHayaOtro }) {
  const ids = pagos.map((p) => p.id);
  if (pagos.length > 1 && !p0.cobranza_id) return { status: 200, body: { ok: false, motivo: 'Unificá los pagos en una cobranza antes de cargarlos juntos.' } };
  const hoy = hoyAR(now());
  let cb;
  try { cb = await contabiliumEmisor(EMPRESA_CLAVES[empresa], environment, http); } catch (error) { return { status: 200, body: { ok: false, motivo: `No pude entrar a Contabilium: ${error?.message || error}` } }; }
  // Saldos al momento: si una factura ya se pagó en Contabilium, se rearma sin ella (lo que sobra va a cuenta).
  let cuerpo = armado.cuerpo;
  let renglones = armado.renglones;
  if (filas.length) {
    const vivas = [];
    for (const f of filas) {
      const c = await cb.get(`/api/comprobantes/${Number(f.contabilium_id)}`).catch(() => null);
      const saldo = c && c.Saldo != null ? Number(String(c.Saldo).includes(',') ? String(c.Saldo).replace(/\./g, '').replace(',', '.') : c.Saldo) : Number(f.saldo);
      vivas.push({ ...f, saldo });
    }
    const re = cuerpoCobranza({ pagos, terceros, idCliente: cuerpo.IdCliente, facturas: vivas, tc, puntoVenta: cuerpo.IdPuntoVenta, hoy });
    if (re.error) return { status: 200, body: { ok: false, motivo: re.error } };
    cuerpo = re.cuerpo; renglones = re.renglones;
  }
  if (!aunqueHayaOtro) {
    const delDia = await cb.get(`/api/cobranzas/search?fechaDesde=${hoy}&fechaHasta=${hoy}&page=0&pageSize=50`).catch(() => null);
    const otro = (delDia?.Items || []).find((r) => mismoCliente(r, uno(p0.cliente)));
    if (otro) return { status: 200, body: { ok: false, mismoDia: `${otro.Numero} por $ ${otro.ImporteTotal}`, motivo: `Este cliente ya tiene hoy el recibo ${otro.Numero} por $ ${otro.ImporteTotal} en Contabilium. ¿Es otro pago distinto?` } };
  }
  const total = cuerpo.FormasDePago.reduce((s, f) => s + f.Importe, 0);
  let lock;
  try {
    [lock] = await base.insert('recibos', [{
      ...(p0.cobranza_id ? { cobranza_id: p0.cobranza_id } : { pago_id: p0.id }),
      unidad_id: p0.unidad_id, cliente_id: p0.cliente_id, estado: 'pendiente', moneda: 'ARS', importe: r2(total),
      tipo_cambio: cuerpo.TipoDeCambio || null, tipo_cambio_fecha: cuerpo.TipoDeCambio ? hoy : null,
      idempotency_key: `cb:${[...ids].sort().join(',')}:${now()}`,
    }]);
  } catch (error) {
    const dup = /23505|duplicate/i.test(String(error?.body || error?.message));
    return { status: 200, body: { ok: false, motivo: dup ? 'Este pago ya se está cargando o ya tiene recibo: actualizá la pantalla.' : `No se pudo reservar el recibo: ${error?.message || error}` } };
  }
  let idCb;
  try {
    idCb = await cb.crearCobranza(cuerpo);
  } catch (error) {
    const msg = String(error?.message || error).slice(0, 500);
    await base.update('recibos', `id=eq.${lock.id}`, { estado: error?.rechazado ? 'error' : 'pendiente', error_detalle: msg }).catch(() => null);
    await auditar(base, caller, lock.id, 'contabilium_error', { pagos: ids, error: msg, rechazado: !!error?.rechazado });
    if (!error?.rechazado) return { status: 200, body: { ok: false, enDuda: lock.id, motivo: `No hubo respuesta clara de Contabilium (${msg.slice(0, 140)}). Puede que el recibo se haya creado: revisalo en Contabilium antes de volver a intentar.` } };
    return { status: 200, body: { ok: false, motivo: msg } };
  }
  let numero = String(idCb);
  try { const c = await cb.get(`/api/cobranzas/${idCb}`); if (c?.Numero) numero = String(c.Numero); } catch { /* queda el Id: el recibo igual se creó */ }
  await base.update('recibos', `id=eq.${lock.id}`, { estado: 'emitido', nro_recibo: numero.slice(0, 40), contabilium_id: idCb, emitido_at: new Date(now()).toISOString(), error_detalle: null });
  // 11/12: las facturas que cancela quedan en los pagos (comprobantes_cb) para verlas en Cobros → Recibos.
  const facturasCb = [...new Set((filas || []).map((f) => Number(f.contabilium_id)).filter((n) => Number.isFinite(n) && n > 0))];
  await base.update('pagos', `id=in.(${ids.join(',')})&estado=eq.confirmado`, { estado: 'recibo_emitido', sugerencia_motivo: `Recibo ${numero} cargado en Contabilium desde Poliplast App.`, ...(facturasCb.length ? { comprobantes_cb: facturasCb } : {}) });
  if (p0.cobranza_id) await base.update('cobranzas', `id=eq.${p0.cobranza_id}`, { estado: 'emitida' }).catch(() => null);
  await auditar(base, caller, lock.id, 'recibo_emitido_contabilium', { nro: numero, contabilium_id: idCb, pagos: ids, por: caller?.email || '', facturas: (filas || []).map((f) => `${f.tipo || ''} ${f.numero || ''}`.trim()) });
  return { status: 200, body: { ok: true, emitido: true, numero, contabilium_id: idCb, empresa, renglones, cuerpo } };
}

/** Después de mirar en Contabilium que un intento sin respuesta NO creó el recibo: se libera para volver a intentar. */
export async function liberarIntento(request, environment = process.env, http = fetch) {
  const id = String(request.body?.reciboId || '');
  if (!uuid.test(id)) return { status: 400, body: { error: 'Falta el intento.' } };
  const base = baseRecibos(environment, http);
  const filas = await base.update('recibos', `id=eq.${id}&estado=eq.pendiente`, { estado: 'anulado' });
  if (!filas.length) return { status: 200, body: { ok: false, motivo: 'Ese intento ya no estaba pendiente.' } };
  await auditar(base, request.caller, id, 'liberar_intento', {});
  return { status: 200, body: { ok: true } };
}
