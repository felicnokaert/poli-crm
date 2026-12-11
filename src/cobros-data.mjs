// Lecturas y escrituras de Cobros (03/12) sobre el esquema «recibos» de esta misma base, con la sesión de la persona:
// la RLS (public.recibos_puede()) decide quién puede. db = supabase.schema('recibos'). Siempre try/await (nunca .catch sobre el builder).
import { conMisCajas } from './cajas-acceso.mjs';
import {
  DATE, aperturaDeCaja, arToday, arqueo, proximoNumeroRecibo, borrable, ultimosCierres, cajaDesde, estadosDeFiltro, movimientoAcreditacion, movimientoManual, paseEntreCajas, r2, repartirEntregaSercob, sumarDias, transicionCheque,
} from './cobros-logic.mjs';
import { medioDePago, quienDelCheque } from './cheque-format.mjs';
import { descartarPago, desconfirmarPago } from './recibos-bandeja.mjs';
import { esCajaMostrador } from './cierre-mostrador.mjs';
import { diasDelRango } from './planilla-cajas.mjs';

export const fail = (error) => { if (error) throw Object.assign(new Error(error.message || String(error)), { code: error.code || '' }); };
/** La base todavía no tiene la columna o la tabla de una migración sin aplicar. */
export const faltaMigracion = (error) => !!error && (['42703', '42P01', 'PGRST204', 'PGRST205', 'PGRST200'].includes(error.code || '') || /does not exist|could not find/i.test(error.message || ''));
const uno = (v) => (Array.isArray(v) ? v[0] ?? null : v ?? null);
const auditar = async (db, user, entidad, id, accion, detalle = {}) => {
  try { await db.from('auditoria').insert({ user_id: user?.id || null, entidad, entidad_id: id, accion, detalle: { desde: 'poliplast-app', ...detalle } }); } catch { /* la constancia no frena */ }
};
const newId = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `${Date.now().toString(16)}-0000-4000-8000-${Math.random().toString(16).slice(2, 14).padEnd(12, '0')}`);

// ─────────────────────────── Catálogos ───────────────────────────

export async function catalogosCobros(db) {
  const [u, c, pv] = await Promise.all([
    db.from('unidades_negocio').select('id,codigo,nombre,tipo,activa').order('codigo'),
    db.from('cuentas_bancarias').select('id,unidad_id,banco,moneda,alias,aliases,cbu,nro_cuenta,titular,activa,tipo_identificador,notas,punto_venta_id,contabilium_banco_id').order('banco'),
    db.from('puntos_venta').select('id,unidad_id,numero,nombre,es_general,activo').order('numero'),
  ]);
  fail(u.error); fail(c.error);
  return { unidades: u.data || [], cuentas: c.data || [], puntosVenta: pv.error ? [] : pv.data || [] };
}

/** TC BNA guardados (recibos.tipo_cambio) en un rango, para buscar el del día o el último anterior. */
export async function tiposDeCambio(db, desde, hasta) {
  const { data, error } = await db.from('tipo_cambio').select('fecha,venta').eq('fuente', 'BNA_BILLETE').gte('fecha', sumarDias(desde, -10)).lte('fecha', hasta).order('fecha');
  fail(error);
  return (data || []).map((x) => ({ fecha: x.fecha, venta: Number(x.venta) }));
}

// ─────────────────────────── Cobranzas ───────────────────────────

const PAGO_COBRANZA = 'id,estado,tipo,fecha_operacion,importe,moneda,importe_ars,tc_aplicado,referencia,cliente_id,cliente_texto,unidad_id,punto_venta_id,orden_pago_id,cobranza_id,cuenta_destino_id,extraccion_json,comprobantes_cb,cliente:clientes(id,razon_social,cuit,emails,telefonos),unidad:unidades_negocio!pagos_unidad_id_fkey(id,codigo,nombre,tipo),cuenta:cuentas_bancarias(banco,alias,dueno:unidades_negocio!cuentas_bancarias_unidad_id_fkey(codigo,tipo)),cheques(nro,es_electronico,fecha_pago,librador_nombre)';

/** Pagos confirmados sin recibo (los que hay que pasar a Contabilium), de empresas que emiten recibo. */
export async function pagosParaCobranza(db) {
  const { data, error } = await db.from('pagos').select(PAGO_COBRANZA).eq('estado', 'confirmado').order('fecha_operacion', { ascending: true }).limit(500);
  fail(error);
  return (data || []).map((p) => ({ ...p, cliente: uno(p.cliente), unidad: uno(p.unidad), cuenta: uno(p.cuenta) }));
}

/** Todo lo que hace falta para armar el borrador de una cobranza (pagos del mismo cliente y empresa). */
export async function datosCobranza(db, pagos) {
  const ids = pagos.map((p) => p.id);
  const primero = pagos[0];
  const opIds = [...new Set(pagos.map((p) => p.orden_pago_id).filter(Boolean))];
  const filtroRet = [`pago_id.in.(${ids.join(',')})`, ...(opIds.length ? [`orden_pago_id.in.(${opIds.join(',')})`] : [])].join(',');
  const [ret, ch, vinc, pv] = await Promise.all([
    db.from('retenciones').select('id,importe,tipo,jurisdiccion,nro_certificado').or(filtroRet),
    db.from('cheques').select('id,pago_id,nro,banco,importe,fecha_emision,fecha_pago,es_electronico,librador_nombre').in('pago_id', ids),
    primero.cliente_id && primero.unidad_id ? db.from('clientes_contabilium').select('contabilium_id').eq('cliente_id', primero.cliente_id).eq('unidad_id', primero.unidad_id).limit(1) : Promise.resolve({ data: [] }),
    primero.punto_venta_id ? db.from('puntos_venta').select('numero,nombre').eq('id', primero.punto_venta_id).limit(1) : Promise.resolve({ data: [] }),
  ]);
  fail(ret.error); fail(ch.error);
  // 09/12: si el cliente tiene el arreglo «no se ajusta» (Diferencia de cambio → criterio 'pago'), el ajuste por TC
  // arranca destildado. Sin la columna (migración sin aplicar) no pasa nada.
  let criterio = '';
  if (primero.cliente_id) {
    try { const c = await db.from('clientes').select('criterio_cambio').eq('id', primero.cliente_id).maybeSingle(); if (!c.error) criterio = c.data?.criterio_cambio || ''; } catch { /* sin criterio */ }
  }
  const retenciones = [...new Map((ret.data || []).map((x) => [x.id, x])).values()];
  const idCb = vinc.data?.[0]?.contabilium_id ? Number(vinc.data[0].contabilium_id) : null;
  let facturas = [];
  let saldadas = [];
  if (idCb) {
    const desde90 = sumarDias(arToday(), -90);
    const [ab, sa] = await Promise.all([
      db.from('comprobantes_cache').select('id,contabilium_id,tipo,numero,fecha,vencimiento,saldo,total,moneda,tipo_cambio,actualizado_at').eq('unidad_id', primero.unidad_id).eq('cliente_contabilium_id', idCb).gt('saldo', 0).order('fecha', { ascending: true }).limit(200),
      db.from('comprobantes_cache').select('tipo,numero,fecha').eq('unidad_id', primero.unidad_id).eq('cliente_contabilium_id', idCb).eq('saldo', 0).gte('fecha', desde90).order('fecha', { ascending: false }).limit(3),
    ]);
    fail(ab.error);
    facturas = (ab.data || []).map((f) => ({ ...f, saldo: Number(f.saldo), tipo_cambio: f.tipo_cambio == null ? null : Number(f.tipo_cambio) }));
    saldadas = (sa.data || []).filter((f) => !/^NC/i.test(f.tipo || ''));
  }
  const fechas = pagos.map((p) => p.fecha_operacion).filter(Boolean).sort();
  const ultima = fechas[fechas.length - 1] || arToday();
  let tc = null;
  try {
    const { data } = await db.from('tipo_cambio').select('fecha,venta').eq('fuente', 'BNA_BILLETE').lte('fecha', ultima).order('fecha', { ascending: false }).limit(1);
    if (data?.[0]) tc = { fecha: data[0].fecha, venta: Number(data[0].venta) };
  } catch { /* sin TC guardado: se usa el de hoy */ }
  return {
    retenciones, cheques: ch.data || [], idCb,
    puntoVenta: pv.data?.[0] || null,
    facturas: facturas.filter((f) => !/^NC/i.test(f.tipo || '')),
    notasCredito: facturas.filter((f) => /^NC/i.test(f.tipo || '')),
    saldadas, tc, criterio,
  };
}

/** Junta varios pagos del mismo cliente y empresa en una cobranza (un solo recibo). */
export async function unificarPagos(db, pagos, user) {
  const existente = pagos.find((p) => p.cobranza_id)?.cobranza_id || null;
  let id = existente;
  const clienteId = pagos.find((p) => p.cliente_id)?.cliente_id || null;
  const unidadId = pagos.find((p) => p.unidad_id)?.unidad_id || null;
  if (!id) {
    const { data, error } = await db.from('cobranzas').insert({ cliente_id: clienteId, unidad_id: unidadId, origen: 'manual', created_by: user?.id || null }).select('id').single();
    fail(error);
    id = data.id;
  }
  fail((await db.from('pagos').update({ cobranza_id: id }).in('id', pagos.map((p) => p.id)).eq('estado', 'confirmado')).error);
  await auditar(db, user, 'cobranzas', id, 'unificar', { pagos: pagos.map((p) => p.id) });
  return id;
}

/** Saca todos los pagos de la cobranza y la borra. */
export async function deshacerCobranza(db, cobranzaId, user) {
  fail((await db.from('pagos').update({ cobranza_id: null }).eq('cobranza_id', cobranzaId)).error);
  fail((await db.from('cobranzas').delete().eq('id', cobranzaId)).error);
  await auditar(db, user, 'cobranzas', cobranzaId, 'deshacer');
}

/**
 * 09/12 (Felipe: «las cobranzas armadas no se pueden borrar, volver atrás ni editar»). Una cobranza que todavía NO tiene
 * recibo vuelve a «Por revisar» (para editar cliente, empresa, importe o cheques): si estaba unificada, primero se separan
 * los pagos. Lo que ya tiene recibo no pasa por acá: se anula en «Recibos y diario» (el número queda guardado como
 * anulado y no se vuelve a usar). Devuelve { ok, hechos, avisos }.
 */
export async function volverARevisar(db, pagos = [], user, por = '') {
  const ids = pagos.map((p) => p.id).filter(Boolean);
  if (!ids.length) return { ok: false, hechos: 0, avisos: ['No hay pagos para volver atrás.'] };
  const conRecibo = await db.from('recibos').select('id,nro_recibo').in('pago_id', ids).neq('estado', 'anulado').limit(1);
  fail(conRecibo.error);
  if (conRecibo.data?.length) return { ok: false, hechos: 0, avisos: [`Ya tiene el recibo ${conRecibo.data[0].nro_recibo || '(sin número)'}: anulalo primero en «Recibos y diario».`] };
  const cobranzas = [...new Set(pagos.map((p) => p.cobranza_id).filter(Boolean))];
  for (const id of cobranzas) await deshacerCobranza(db, id, user);
  const avisos = [];
  let hechos = 0;
  for (const p of pagos) {
    const r = await desconfirmarPago(db, { pago: { ...p, cobranza_id: null }, user, por });
    if (r.ok) hechos += 1; else avisos.push(r.aviso);
  }
  return { ok: hechos === pagos.length, hechos, avisos };
}

/** Borra la cobranza: vuelve a «Por revisar» y se descarta (queda en «Ver descartados» para recuperarla), con el motivo. */
export async function borrarCobros(db, pagos = [], user, { por = '', motivo = '' } = {}) {
  const atras = await volverARevisar(db, pagos, user, por);
  if (!atras.hechos) return atras;
  const texto = `Borrado desde Cobranzas${String(motivo).trim() ? `: ${String(motivo).trim()}` : ''}`.slice(0, 300);
  const avisos = [...atras.avisos];
  let hechos = 0;
  for (const p of pagos) {
    const r = await descartarPago(db, { pago: p, user, por, motivo: texto });
    if (r.ok) { hechos += 1; await auditar(db, user, 'pagos', p.id, 'borrar_desde_cobranzas', { por: por || null, motivo: String(motivo).trim() || null }); } else avisos.push(r.aviso);
  }
  return { ok: hechos === pagos.length, hechos, avisos };
}

/** Corrige el número de un recibo ya registrado (se tipeó mal). Queda en auditoría el número anterior. */
export async function corregirNumeroRecibo(db, recibo, nro, user) {
  const numero = String(nro || '').trim().slice(0, 40);
  if (!numero) return { ok: false, aviso: 'Escribí el número.' };
  if (numero === recibo.nro_recibo) return { ok: true };
  const otro = await db.from('recibos').select('id').eq('nro_recibo', numero).eq('unidad_id', recibo.unidad_id || recibo.unidad?.id || null).neq('estado', 'anulado').neq('id', recibo.id).limit(1);
  if (!otro.error && otro.data?.length) return { ok: false, aviso: `Ya hay otro recibo con el número ${numero} en esta empresa.` };
  fail((await db.from('recibos').update({ nro_recibo: numero }).eq('id', recibo.id)).error);
  await auditar(db, user, 'recibos', recibo.id, 'corregir_numero', { antes: recibo.nro_recibo || '', ahora: numero });
  return { ok: true };
}

/**
 * Se cargó a mano en Contabilium: queda el recibo con su número y los pagos pasan a «recibo emitido».
 * Freno anti doble recibo: si alguno de esos pagos ya tiene un recibo, no se crea otro.
 * 05/12 (testeo): si el recibo se guardó pero falló el paso siguiente (los pagos siguen «confirmado»), el reintento
 * COMPLETA lo que faltó con el recibo que ya existe, en vez de quedar trabado en «ya tiene recibo».
 */
export async function marcarReciboEmitido(db, { pagos, cobranzaId = null, nro, importe, tipoCambio = null, ajusteTc = null, facturas = [], user }) {
  const numero = String(nro || '').trim();
  if (!numero) return { ok: false, aviso: 'Escribí el número de recibo que dio Contabilium.' };
  const ids = pagos.map((p) => p.id);
  const previo = await db.from('recibos').select('id,nro_recibo').in('pago_id', ids).neq('estado', 'anulado').limit(1);
  fail(previo.error);
  if (previo.data?.length) return completarSiQuedoAMedias(db, { recibo: previo.data[0], ids, cobranzaId, numero, user });
  const primero = pagos[0];
  // 11/12: el número lo puede escribir la persona (un recibo hecho a mano): si ya lo tiene otro recibo de la empresa, frena.
  const choque = await db.from('recibos').select('id').eq('nro_recibo', numero.slice(0, 40)).eq('unidad_id', primero.unidad_id || null).neq('estado', 'anulado').limit(1);
  if (!choque.error && choque.data?.length) return { ok: false, aviso: `Ya hay otro recibo con el número ${numero} en esta empresa. Revisalo o corregí el número.` };
  const ahora = new Date().toISOString();
  const clave = `app:${[...ids].sort().join(',')}`;
  const { data, error } = await db.from('recibos').insert({
    pago_id: primero.id, cobranza_id: cobranzaId, unidad_id: primero.unidad_id, cliente_id: primero.cliente_id,
    estado: 'emitido', moneda: 'ARS', importe: r2(importe), tipo_cambio: tipoCambio || null, tipo_cambio_fecha: tipoCambio ? arToday() : null,
    nro_recibo: numero.slice(0, 40), emitido_at: ahora, idempotency_key: clave,
  }).select('id').single();
  if (error?.code === '23505') {
    const mismo = await db.from('recibos').select('id,nro_recibo').eq('idempotency_key', clave).neq('estado', 'anulado').limit(1);
    if (!mismo.error && mismo.data?.length) return completarSiQuedoAMedias(db, { recibo: mismo.data[0], ids, cobranzaId, numero, user });
    return { ok: false, aviso: 'Ese recibo ya estaba registrado.' };
  }
  fail(error);
  await anotarComprobantes(db, ids, facturas);
  await pasarAReciboEmitido(db, ids, cobranzaId);
  await auditar(db, user, 'recibos', data.id, 'recibo_emitido_a_mano', { nro: numero, pagos: ids, ...(ajusteTc ? { ajuste_tc: ajusteTc } : {}), ...(facturas.length ? { facturas: facturas.map((f) => `${f.tipo || ''} ${f.numero || ''}`.trim()) } : {}) });
  return { ok: true, reciboId: data.id };
}

/**
 * 11/12 (Felipe: «relacionar el recibo con sus comprobantes»): las facturas que cancela el recibo quedan en los pagos
 * (comprobantes_cb = Id de Contabilium, la misma columna donde el equipo las indica en «Por revisar»). Así «Recibos y diario» muestra
 * «cancela FCA 0006-00011425». No frena el recibo si falla.
 */
async function anotarComprobantes(db, ids, facturas = []) {
  const cb = [...new Set((facturas || []).map((f) => Number(f?.contabilium_id ?? f)).filter((n) => Number.isFinite(n) && n > 0))];
  if (!cb.length || !ids.length) return;
  try { await db.from('pagos').update({ comprobantes_cb: cb }).in('id', ids); } catch { /* informativo */ }
}

async function pasarAReciboEmitido(db, ids, cobranzaId) {
  const upd = await db.from('pagos').update({ estado: 'recibo_emitido' }).in('id', ids).eq('estado', 'confirmado');
  fail(upd.error);
  if (cobranzaId) { try { await db.from('cobranzas').update({ estado: 'emitida' }).eq('id', cobranzaId); } catch { /* el estado de la cobranza es informativo */ } }
}

// Hay un recibo para estos pagos. Si alguno sigue «confirmado», el guardado anterior quedó a medias: se completa.
async function completarSiQuedoAMedias(db, { recibo, ids, cobranzaId, numero, user }) {
  const nroPrevio = recibo.nro_recibo || '(sin número)';
  const estados = await db.from('pagos').select('id,estado').in('id', ids);
  fail(estados.error);
  const pendientes = (estados.data || []).filter((p) => p.estado === 'confirmado').map((p) => p.id);
  if (!pendientes.length) return { ok: false, aviso: `Ese pago ya tiene el recibo ${nroPrevio}.` };
  await pasarAReciboEmitido(db, pendientes, cobranzaId);
  await auditar(db, user, 'recibos', recibo.id, 'recibo_emitido_completado', { nro: recibo.nro_recibo || '', escrito: numero, pagos: pendientes });
  const distinto = recibo.nro_recibo && recibo.nro_recibo !== numero.slice(0, 40);
  return {
    ok: true, reciboId: recibo.id, completado: true,
    aviso: distinto
      ? `El recibo ${nroPrevio} ya estaba guardado pero el pago había quedado sin marcar: se completó con ese número (no con ${numero}). Si el número correcto es otro, corregilo en Recibos.`
      : `El recibo ${nroPrevio} ya estaba guardado pero el pago había quedado sin marcar: se completó.`,
  };
}

// ─────────────────────────── Recibos ───────────────────────────

export const BUCKET_RECIBOS = 'recibos-recibos';
/** Cheques y e-cheqs del recibo (de su pago o de todos los pagos de su cobranza), para el texto de WhatsApp. */
export async function chequesDeRecibo(db, recibo) {
  if (!recibo?.pago_id && !recibo?.cobranza_id) return [];
  let q = db.from('pagos').select('id,tipo,cheques(nro,es_electronico)');
  q = recibo.cobranza_id ? q.eq('cobranza_id', recibo.cobranza_id) : q.eq('id', recibo.pago_id);
  const { data, error } = await q;
  fail(error);
  return (data || []).flatMap((p) => (p.cheques || []).map((c) => ({ ...c, tipo: p.tipo })));
}

const RECIBO_COLS = 'id,pago_id,cobranza_id,unidad_id,estado,importe,moneda,tipo_cambio,nro_recibo,recibo_pdf_path,cuenta_corriente_pdf_path,emitido_at,created_at,unidad:unidades_negocio(codigo,nombre),envios(id,canal,destino,estado,created_at,error_detalle)';

/**
 * Recibos con filtros (11/12: una sola pestaña «Recibos y diario»): empresa, número, cliente (nombre o CUIT), fechas y estado
 * (emitido, anulado, sin PDF). Paginado en la base.
 */
export async function listarRecibos(db, { page = 1, pageSize = 20, q = '', cliente = '', unidadId = '', desde = '', hasta = '', estado = '' } = {}) {
  const quien = String(cliente || '').trim();
  const cols = `${RECIBO_COLS},cliente:clientes${quien ? '!inner' : ''}(id,razon_social,cuit,emails,telefonos)`;
  let query = db.from('recibos').select(cols, { count: 'exact' })
    .order('created_at', { ascending: false }).range((page - 1) * pageSize, page * pageSize - 1);
  const escapar = (v) => v.replace(/[%_\\,()]/g, (m) => `\\${m}`);
  const texto = String(q || '').trim();
  if (texto) query = query.ilike('nro_recibo', `%${escapar(texto)}%`);
  if (quien) {
    const cuit = quien.replace(/\D/g, '');
    query = cuit.length >= 6 && cuit.length === quien.replace(/[\s-]/g, '').length ? query.ilike('cliente.cuit', `%${cuit}%`) : query.ilike('cliente.razon_social', `%${escapar(quien)}%`);
  }
  if (unidadId) query = query.eq('unidad_id', unidadId);
  if (DATE.test(desde || '')) query = query.gte('created_at', `${desde}T00:00:00-03:00`);
  if (DATE.test(hasta || '')) query = query.lte('created_at', `${hasta}T23:59:59-03:00`);
  if (estado === 'anulado') query = query.eq('estado', 'anulado');
  else if (estado === 'emitido') query = query.neq('estado', 'anulado');
  else if (estado === 'sin-pdf') query = query.neq('estado', 'anulado').is('recibo_pdf_path', null);
  const { data, error, count } = await query;
  fail(error);
  return { total: count ?? 0, recibos: (data || []).map((r) => ({ ...r, cliente: uno(r.cliente), unidad: uno(r.unidad), envios: r.envios || [] })) };
}

/**
 * Lo que hay adentro de cada recibo (11/12): sus pagos (forma y Nº de la transferencia, cheque o e-cheq) y las facturas que
 * cancela (tipo y número, de comprobantes_cache por el Id de Contabilium anotado en el pago). { [reciboId]: { pagos, comprobantes } }.
 */
export async function detalleDeRecibos(db, recibos = []) {
  const out = {};
  const pagoIds = [...new Set(recibos.map((r) => r.pago_id).filter(Boolean))];
  const cobIds = [...new Set(recibos.map((r) => r.cobranza_id).filter(Boolean))];
  if (!pagoIds.length && !cobIds.length) return out;
  const filtro = [pagoIds.length ? `id.in.(${pagoIds.join(',')})` : '', cobIds.length ? `cobranza_id.in.(${cobIds.join(',')})` : ''].filter(Boolean).join(',');
  const { data, error } = await db.from('pagos').select('id,tipo,referencia,importe,moneda,importe_ars,fecha_operacion,cobranza_id,unidad_id,comprobantes_cb,cheques(nro,importe,es_electronico,fecha_pago),cuenta:cuentas_bancarias(banco)').or(filtro).limit(500);
  fail(error);
  const pagos = (data || []).map((p) => ({ ...p, cuenta: uno(p.cuenta), medio: medioDePago(p) }));
  const cbIds = [...new Set(pagos.flatMap((p) => p.comprobantes_cb || []).map(Number).filter(Boolean))];
  const unidades = [...new Set(pagos.map((p) => p.unidad_id).filter(Boolean))];
  let comprobantes = [];
  if (cbIds.length && unidades.length) {
    try {
      const r = await db.from('comprobantes_cache').select('contabilium_id,unidad_id,tipo,numero,fecha,total,moneda').in('contabilium_id', cbIds).in('unidad_id', unidades).limit(500);
      if (!r.error) comprobantes = r.data || [];
    } catch { /* sin el detalle de las facturas: se muestra el Id */ }
  }
  for (const r of recibos) {
    const mios = pagos.filter((p) => (r.cobranza_id && p.cobranza_id === r.cobranza_id) || p.id === r.pago_id);
    const ids = [...new Set(mios.flatMap((p) => p.comprobantes_cb || []).map(Number))];
    out[r.id] = {
      pagos: mios,
      comprobantes: ids.map((id) => comprobantes.find((c) => Number(c.contabilium_id) === id && (!r.unidad_id || c.unidad_id === r.unidad_id)) || { contabilium_id: id }),
    };
  }
  return out;
}

/** El número que sigue para un recibo de esa empresa: el mayor usado (anulados incluidos, no se reusan) + 1. */
export async function siguienteNumeroRecibo(db, unidadId) {
  if (!unidadId) return '';
  const { data, error } = await db.from('recibos').select('nro_recibo').eq('unidad_id', unidadId).not('nro_recibo', 'is', null).order('created_at', { ascending: false }).limit(400);
  if (error) return '';
  return proximoNumeroRecibo((data || []).map((r) => r.nro_recibo));
}

/** Sube el PDF del recibo (o de la cuenta corriente) al bucket privado y lo deja anotado. */
export async function subirPdfRecibo({ db, storage, recibo, file, tipo = 'recibo' }) {
  if (!file) return { ok: false, aviso: 'Elegí el PDF.' };
  if (file.size > 8 * 1024 * 1024) return { ok: false, aviso: 'El PDF pesa más de 8 MB.' };
  if (!/pdf$/i.test(file.type || '') && !/\.pdf$/i.test(file.name || '')) return { ok: false, aviso: 'Tiene que ser un PDF.' };
  const path = `${String(recibo.created_at || arToday()).slice(0, 7)}/${recibo.id}-${tipo === 'cuenta' ? 'cuenta-corriente' : 'recibo'}.pdf`;
  const up = await storage.from(BUCKET_RECIBOS).upload(path, file, { contentType: 'application/pdf', upsert: true });
  fail(up.error);
  const campo = tipo === 'cuenta' ? 'cuenta_corriente_pdf_path' : 'recibo_pdf_path';
  fail((await db.from('recibos').update({ [campo]: path }).eq('id', recibo.id)).error);
  return { ok: true, path };
}

export async function linkPdf(storage, path) {
  const { data, error } = await storage.from(BUCKET_RECIBOS).createSignedUrl(path, 600);
  fail(error);
  return data?.signedUrl || '';
}

export async function registrarEnvio(db, { recibo, canal, destino, ok, error = '', proveedorId = '', user }) {
  try { await db.from('envios').insert({ recibo_id: recibo.id, canal, destino: String(destino || '').slice(0, 300), estado: ok ? 'enviado' : 'error', proveedor_id: proveedorId || null, error_detalle: error ? String(error).slice(0, 300) : null }); } catch { /* el registro no frena */ }
  if (ok && recibo.pago_id) { try { await db.from('pagos').update({ estado: 'enviado' }).eq('id', recibo.pago_id).eq('estado', 'recibo_emitido'); } catch { /* informativo */ } }
  // 6/12: Cuentas → Clientes ya no existe: el mail con el que se mandó el recibo queda en la ficha del cliente de
  // Recibos para que la próxima vez se complete solo (antes se cargaba en esa pantalla).
  if (ok && canal === 'email') await recordarMailCliente(db, recibo.cliente, destino);
  await auditar(db, user, 'recibos', recibo.id, 'enviar', { canal, ok });
}

/** Suma al cliente los mails nuevos de un envío (separados por coma o punto y coma); nunca borra los que tenía. */
export function mailsNuevos(actuales = [], destino = '') {
  const tiene = new Set((actuales || []).map((m) => String(m).trim().toLowerCase()));
  const nuevos = String(destino || '').split(/[;,\s]+/).map((m) => m.trim().toLowerCase()).filter((m) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(m) && !tiene.has(m));
  return [...new Set(nuevos)];
}
async function recordarMailCliente(db, cliente, destino) {
  if (!cliente?.id) return;
  const nuevos = mailsNuevos(cliente.emails, destino);
  if (!nuevos.length) return;
  try { await db.from('clientes').update({ emails: [...(cliente.emails || []), ...nuevos] }).eq('id', cliente.id); } catch { /* recordar el mail no frena el envío */ }
}

export async function anularRecibo(db, recibo, user) {
  fail((await db.from('recibos').update({ estado: 'anulado' }).eq('id', recibo.id)).error);
  if (recibo.pago_id) fail((await db.from('pagos').update({ estado: 'confirmado' }).eq('id', recibo.pago_id).in('estado', ['recibo_emitido', 'enviado'])).error);
  if (recibo.cobranza_id) fail((await db.from('pagos').update({ estado: 'confirmado' }).eq('cobranza_id', recibo.cobranza_id).in('estado', ['recibo_emitido', 'enviado'])).error);
  await auditar(db, user, 'recibos', recibo.id, 'anular');
}

// ─────────────────────────── Cheques ───────────────────────────

export async function listarCheques(db, filtro = 'cartera') {
  let q = db.from('cheques')
    .select('id,pago_id,nro,banco,es_electronico,importe,fecha_emision,fecha_pago,estado,estado_fecha,endosado_a,librador_nombre,librador_cuit,caja_deposito_id,rechazo_motivo,notas,pago:pagos!inner(id,tipo,estado,fecha_operacion,tc_aplicado,cliente_id,cliente_texto,cliente:clientes(id,razon_social),unidad:unidades_negocio!pagos_unidad_id_fkey(codigo))')
    .neq('pago.estado', 'descartado').order('fecha_pago', { ascending: true, nullsFirst: false }).limit(1000);
  const estados = estadosDeFiltro(filtro);
  if (estados) q = q.in('estado', estados);
  const { data, error } = await q;
  fail(error);
  return (data || []).map((c) => { const pago = uno(c.pago); return { ...c, pago: pago ? { ...pago, cliente: uno(pago.cliente), unidad: uno(pago.unidad) } : null }; });
}

/** Mueve el cheque de estado; al acreditar en una caja-banco el importe entra a esa caja (y se rehace si se vuelve atrás). */
// Un cheque rechazado no borra el cobro: la plata no entró y el cliente vuelve a deber.
export const AVISO_RECHAZO = 'Cheque marcado como rechazado. El cobro sigue figurando como confirmado: avisale al cliente y, si ya se hizo el recibo en Contabilium, consultá con el contador si va una nota de débito por el cheque rechazado.';

export async function moverCheque(db, { cheque, accion, fecha, cajaId = '', endosadoA = '', motivo = '', cajas = [], user }) {
  const t = transicionCheque(accion, { fecha, cajaId, endosadoA, motivo });
  if (t.error) return { ok: false, aviso: t.error };
  fail((await db.from('cheques').update(t.cambios).eq('id', cheque.id)).error);
  fail((await db.from('movimientos_caja').delete().eq('cheque_id', cheque.id)).error);
  let aviso = '';
  if (accion === 'acreditar') {
    const caja = cajas.find((c) => c.id === (t.cambios.caja_deposito_id || cheque.caja_deposito_id));
    const quien = quienDelCheque(cheque.pago, cheque.librador_nombre);
    const cliente = quien.cliente || quien.librador || 'cliente';
    const m = movimientoAcreditacion({ cheque, caja, cliente, fecha, userId: user?.id || null });
    if (m.mov) fail((await db.from('movimientos_caja').insert(m.mov)).error);
    aviso = m.aviso || '';
  }
  if (accion === 'rechazar') aviso = AVISO_RECHAZO;
  await auditar(db, user, 'cheques', cheque.id, `cheque_${accion}`, t.cambios);
  return { ok: true, aviso };
}

export async function notaCheque(db, cheque, nota, user) {
  const texto = String(nota || '').trim().slice(0, 500) || null;
  fail((await db.from('cheques').update({ notas: texto }).eq('id', cheque.id)).error);
  await auditar(db, user, 'cheques', cheque.id, 'nota', { nota: texto });
}

// ─────────────────────────── Cajas, salidas y cierre ───────────────────────────

const CAMPOS_CAJA = 'id,nombre,tipo,moneda,unidad_id,cuenta_bancaria_id,responsable,saldo_inicial,saldo_inicial_fecha,activa,notas,orden';
// 06/12: acceso por caja (recibos.mis_cajas(), migración 20261207_cajas_acceso.sql). Sin la migración queda como antes.
async function leerMisCajas(db) {
  try {
    if (typeof db?.rpc !== 'function') return null;
    const { data, error } = await db.rpc('mis_cajas');
    return error ? null : (data || []);
  } catch { return null; }
}

export async function listarCajas(db, { soloActivas = false } = {}) {
  const pedir = (campos) => {
    let q = db.from('cajas').select(campos).order('orden').order('nombre');
    if (soloActivas) q = q.eq('activa', true);
    return q;
  };
  const [conGrupo, saldos, mis] = await Promise.all([pedir(`${CAMPOS_CAJA},grupo`), db.from('saldos_cajas').select('caja_id,saldo,movimientos,ultimo_movimiento'), leerMisCajas(db)]);
  let cajas = conGrupo;
  if (faltaMigracion(cajas.error)) cajas = await pedir(CAMPOS_CAJA);
  fail(cajas.error); fail(saldos.error);
  const por = new Map((saldos.data || []).map((s) => [s.caja_id, s]));
  return conMisCajas(cajas.data || [], mis).map((c) => {
    const s = por.get(c.id);
    return { ...c, saldo_inicial: Number(c.saldo_inicial), saldo: r2(s?.saldo ?? c.saldo_inicial), movimientos: Number(s?.movimientos ?? 0), ultimo_movimiento: s?.ultimo_movimiento ?? null };
  });
}

export async function guardarCaja(db, form, id = null) {
  const v = cajaDesde(form);
  if (v.error) return { ok: false, aviso: v.error };
  const row = id ? { ...v.row, activa: form.activa !== false } : v.row;
  let res = id ? await db.from('cajas').update(row).eq('id', id) : await db.from('cajas').insert(row);
  // Sin la columna grupo (migración 20261207 sin aplicar) se guarda igual, sin el grupo.
  if ('grupo' in row && faltaMigracion(res.error)) {
    const { grupo, ...sin } = row; // eslint-disable-line no-unused-vars
    res = id ? await db.from('cajas').update(sin).eq('id', id) : await db.from('cajas').insert(sin);
  }
  fail(res.error);
  return { ok: true };
}

export async function movimientosDeCaja(db, cajaId, { page = 1, pageSize = 25 } = {}) {
  const { data, error, count } = await db.from('movimientos_caja').select('id,caja_id,fecha,importe,concepto,contraparte,descripcion,referencia,tipo_cambio,grupo_id,pago_id,cheque_id,pago_proveedor_id,created_at', { count: 'exact' })
    .eq('caja_id', cajaId).order('fecha', { ascending: false }).order('created_at', { ascending: false }).range((page - 1) * pageSize, page * pageSize - 1);
  fail(error);
  return { total: count ?? 0, movimientos: data || [] };
}

export async function registrarMovimiento(db, datos, user) {
  const v = movimientoManual({ ...datos, userId: user?.id || null });
  if (v.error) return { ok: false, aviso: v.error };
  fail((await db.from('movimientos_caja').insert(v.row)).error);
  return { ok: true };
}

export async function pasarEntreCajas(db, { origen, destino, ...rest }, user) {
  const v = paseEntreCajas({ origen, destino, ...rest, grupo: newId(), userId: user?.id || null });
  if (v.error) return { ok: false, aviso: v.error };
  fail((await db.from('movimientos_caja').insert(v.rows)).error);
  return { ok: true };
}

export async function borrarMovimiento(db, mov) {
  const motivo = borrable(mov);
  if (motivo) return { ok: false, aviso: motivo };
  const res = mov.grupo_id ? await db.from('movimientos_caja').delete().eq('grupo_id', mov.grupo_id) : await db.from('movimientos_caja').delete().eq('id', mov.id);
  fail(res.error);
  return { ok: true };
}

/** Salidas (importes negativos) de un mes, de todas las cajas. */
export async function salidasDelMes(db, mes) {
  const desde = `${mes}-01`;
  const [y, m] = mes.split('-').map(Number);
  const hasta = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const { data, error } = await db.from('movimientos_caja').select('id,caja_id,fecha,importe,concepto,contraparte,descripcion,referencia,grupo_id,pago_id,cheque_id,pago_proveedor_id')
    .lt('importe', 0).gte('fecha', desde).lte('fecha', hasta).order('fecha', { ascending: false }).limit(2000);
  fail(error);
  return data || [];
}

/** Para el cierre: saldo de cada caja al día (lo calcula la base) y los cierres ya hechos ese día. */
export async function datosCierre(db, fecha) {
  const CAMPOS = 'id,caja_id,fecha,saldo_sistema,saldo_contado,diferencia,nota,ajuste_id,cerrado_at';
  const [saldos, conBilletes] = await Promise.all([
    db.rpc('saldos_cajas_al', { p_fecha: fecha }),
    db.from('cierres_caja').select(`${CAMPOS},billetes`).eq('fecha', fecha),
  ]);
  fail(saldos.error);
  let cierres = conBilletes;
  // 07/12: sin la migración 20261207_cierre_billetes la columna no existe: se lee como antes (sin el detalle de billetes).
  if (faltaMigracion(cierres.error)) cierres = await db.from('cierres_caja').select(CAMPOS).eq('fecha', fecha);
  fail(cierres.error);
  // 09/12: el último cierre ANTES de ese día (la caja abre con lo que se contó ahí) y la apertura registrada ese día.
  const [antes, aperturas] = await Promise.all([
    db.from('cierres_caja').select('caja_id,fecha,saldo_contado').lt('fecha', fecha).gte('fecha', sumarDias(fecha, -60)).order('fecha', { ascending: false }).limit(500),
    leerAperturas(db, fecha),
  ]);
  return {
    saldos: (saldos.data || []).map((s) => ({ ...s, apertura: Number(s.apertura), entradas: Number(s.entradas), salidas: Number(s.salidas), cierre: Number(s.cierre) })),
    cierres: cierres.data || [],
    anteriores: antes.error ? new Map() : ultimosCierres(antes.data || []),
    aperturas: aperturas.filas, sinAperturas: aperturas.sinTabla,
  };
}

// 09/12: aperturas de caja (recibos.aperturas_caja, migración 20261209_aperturas_caja.sql). Sin la tabla se calcula igual
// y se avisa que no quedó guardada.
async function leerAperturas(db, fecha) {
  try {
    const { data, error } = await db.from('aperturas_caja').select('id,caja_id,fecha,contado,cierre_anterior,diferencia,billetes,nota,abierta_por,created_at').eq('fecha', fecha);
    if (error) return { filas: new Map(), sinTabla: faltaMigracion(error) };
    return { filas: new Map((data || []).map((a) => [a.caja_id, a])), sinTabla: false };
  } catch { return { filas: new Map(), sinTabla: false }; }
}

/** Registra la apertura del día (lo contado al abrir contra el cierre anterior). Una por caja y día (la segunda la reemplaza). */
export async function abrirCaja(db, { caja, fecha, contado, cierreAnterior = null, aperturaSistema = null, billetes = null, nota = '' }, user) {
  if (!DATE.test(fecha || '')) return { ok: false, aviso: 'La fecha no es válida.' };
  const a = aperturaDeCaja({ cierreAnterior, aperturaSistema, contado });
  if (a.contado === null) return { ok: false, aviso: 'Escribí cuánto hay en la caja al abrir.' };
  const fila = {
    caja_id: caja.id, fecha, contado: a.contado, cierre_anterior: a.base, cierre_anterior_fecha: a.desde || null,
    diferencia: a.diferenciaConteo ?? 0, billetes: billetes || null, nota: String(nota || '').trim().slice(0, 300) || null,
    abierta_por: user?.id || null, abierta_por_nombre: String(user?.user_metadata?.full_name || user?.email || '').slice(0, 120) || null,
  };
  const res = await db.from('aperturas_caja').upsert(fila, { onConflict: 'caja_id,fecha' });
  if (res.error && faltaMigracion(res.error)) return { ok: true, sinTabla: true, ...a };
  fail(res.error);
  return { ok: true, ...a };
}

/** Cierra el día de una caja (el saldo del sistema se vuelve a calcular acá) y, si se pide, ajusta la diferencia. */
export async function cerrarCaja(db, { cajaId, fecha, contado, nota = '', ajustar = false, billetes = null }, user) {
  if (!DATE.test(fecha || '')) return { ok: false, aviso: 'La fecha no es válida.' };
  const previo = await db.from('cierres_caja').select('id,ajuste_id').eq('caja_id', cajaId).eq('fecha', fecha).limit(1);
  fail(previo.error);
  if (previo.data?.[0]?.ajuste_id) fail((await db.from('movimientos_caja').delete().eq('id', previo.data[0].ajuste_id)).error);
  const { data: saldos, error } = await db.rpc('saldos_cajas_al', { p_fecha: fecha });
  fail(error);
  const s = (saldos || []).find((x) => x.caja_id === cajaId);
  if (!s) return { ok: false, aviso: 'No encuentro esa caja.' };
  const sistema = r2(s.cierre);
  const a = arqueo(sistema, contado);
  if (a.error) return { ok: false, aviso: a.error };
  const c = a.contado;
  const diferencia = a.diferencia;
  let ajusteId = null;
  if (ajustar && Math.abs(diferencia) >= 0.005) {
    const mov = await db.from('movimientos_caja').insert({ caja_id: cajaId, fecha, importe: diferencia, concepto: 'ajuste', descripcion: `Ajuste por arqueo del ${fecha.split('-').reverse().join('/')}`, creado_por: user?.id || null }).select('id').single();
    fail(mov.error);
    ajusteId = mov.data.id;
  }
  const fila = { caja_id: cajaId, fecha, saldo_sistema: sistema, saldo_contado: r2(c), diferencia, nota: String(nota).trim() || null, ajuste_id: ajusteId, cerrado_por: user?.id || null, cerrado_at: new Date().toISOString() };
  // 07/12: el detalle de billetes va en cierres_caja.billetes (jsonb). Sin esa columna (migración sin aplicar) el cierre
  // se guarda igual con el total contado y se avisa que el detalle no quedó.
  let sinBilletes = false;
  let res = await db.from('cierres_caja').upsert(billetes ? { ...fila, billetes } : fila, { onConflict: 'caja_id,fecha' });
  if (billetes && faltaMigracion(res.error)) {
    sinBilletes = true;
    res = await db.from('cierres_caja').upsert(fila, { onConflict: 'caja_id,fecha' });
  }
  fail(res.error);
  return { ok: true, diferencia, sistema, sinBilletes };
}

export async function reabrirCaja(db, cierre) {
  if (cierre.ajuste_id) fail((await db.from('movimientos_caja').delete().eq('id', cierre.ajuste_id)).error);
  fail((await db.from('cierres_caja').delete().eq('id', cierre.id)).error);
  return { ok: true };
}

// ─────────────────────────── Terceros: MASTIN y SERCOB ───────────────────────────

const PAGO_TERCERO = 'id,estado,tipo,fecha_operacion,importe,moneda,importe_ars,referencia,cliente_texto,sercob_estado,sercob_pagado,sercob_liquidacion_fecha,cliente:clientes(razon_social),unidad:unidades_negocio!pagos_unidad_id_fkey(codigo),cheques(nro,es_electronico,importe)';
const POR_CUENTA = 'cuenta:cuentas_bancarias!inner(banco,dueno:unidades_negocio!cuentas_bancarias_unidad_id_fkey!inner(codigo))';
const POR_UNIDAD = 'cuenta:cuentas_bancarias(banco),tercero:unidades_negocio!pagos_unidad_id_fkey!inner(codigo)';

/**
 * Pagos que entraron a una cuenta de terceros (MASTIN o SERCOB) en el rango. Avisa si falta la migración de liquidaciones.
 * 04/12: se busca por la CUENTA donde entró (como PoliRecibos: la empresa del pago es la que emite el recibo) y, por lo
 * cargado antes, también por la empresa elegida = MASTIN/SERCOB. Sin repetir.
 */
export async function pagosDeTercero(db, codigo, { desde, hasta }) {
  const base = (cols, filtro) => db.from('pagos').select(cols).eq(filtro, codigo).in('estado', ['confirmado', 'recibo_emitido', 'enviado'])
    .gte('fecha_operacion', desde).lte('fecha_operacion', hasta).order('fecha_operacion').limit(1000);
  const leer = async (extra) => Promise.all([base(`${PAGO_TERCERO},${POR_CUENTA}${extra}`, 'cuenta.dueno.codigo'), base(`${PAGO_TERCERO},${POR_UNIDAD}${extra}`, 'tercero.codigo')]);
  let res = await leer(',tercero_liquidacion_id');
  let sinMigracion = false;
  if (res.some((r) => r.error && faltaMigracion(r.error))) { sinMigracion = true; res = await leer(''); }
  for (const r of res) fail(r.error);
  const vistos = new Map();
  for (const p of [...(res[0].data || []), ...(res[1].data || [])]) if (!vistos.has(p.id)) vistos.set(p.id, p);
  const pagos = [...vistos.values()].sort((a, b) => String(a.fecha_operacion).localeCompare(String(b.fecha_operacion)));
  return { sinMigracion, pagos: pagos.map(({ tercero, ...p }) => { const cuenta = uno(p.cuenta); return { ...p, cliente: uno(p.cliente), cuenta: cuenta ? { banco: cuenta.banco } : null, unidad: uno(p.unidad) }; }) };
}

/** Guarda la orden de pago de MASTIN y marca esos pagos como liquidados (necesita la migración 20261203_cobros_app). */
export async function guardarLiquidacionMastin(db, { items, numero = '', fecha, nota = '' }, user) {
  const ids = items.filter((x) => !x.liquidado).map((x) => x.id);
  if (!ids.length) return { ok: false, aviso: 'No hay comprobantes sin liquidar en la lista.' };
  const total = r2(items.filter((x) => ids.includes(x.id)).reduce((s, x) => s + x.importe, 0));
  const ins = await db.from('liquidaciones_terceros').insert({ tercero: 'MASTIN', numero: String(numero).trim() || null, fecha: DATE.test(fecha || '') ? fecha : arToday(), total, cantidad: ids.length, nota: String(nota).trim() || null, creado_por: user?.id || null }).select('id').single();
  if (ins.error && faltaMigracion(ins.error)) return { ok: false, aviso: 'Para guardar la orden falta aplicar la migración 20261203_cobros_app (pedísela a Felipe). Mientras tanto copiala o descargala.' };
  fail(ins.error);
  fail((await db.from('pagos').update({ tercero_liquidacion_id: ins.data.id }).in('id', ids).is('tercero_liquidacion_id', null)).error);
  await auditar(db, user, 'liquidaciones_terceros', ins.data.id, 'orden_mastin', { pagos: ids, total });
  return { ok: true, id: ins.data.id, total, cantidad: ids.length };
}

export async function marcarSercob(db, pago, estado, user) {
  fail((await db.from('pagos').update({ sercob_estado: estado, sercob_estado_at: new Date().toISOString() }).eq('id', pago.id)).error);
  await auditar(db, user, 'pagos', pago.id, 'sercob_estado', { estado });
}

/** Comisiones cargadas de un tercero (SERCOB). Sin la migración 20261207_terceros_comision devuelve historial vacío y sinMigracion. */
export async function comisionesTercero(db, tercero = 'SERCOB') {
  const { data, error } = await db.from('terceros_comisiones').select('id,tercero,pct,desde,nota,creado_email,created_at').eq('tercero', tercero).order('desde', { ascending: false }).limit(50);
  if (error && faltaMigracion(error)) return { historial: [], sinMigracion: true };
  fail(error);
  return { historial: data || [], sinMigracion: false };
}

/** Carga una comisión nueva (no se edita la vieja: queda el historial). La base deja solo a administradores y Administrativo. */
export async function guardarComisionTercero(db, { tercero = 'SERCOB', pct, desde, nota = '' }, user) {
  const v = Number(String(pct ?? '').replace(',', '.'));
  if (!Number.isFinite(v) || v < 0 || v >= 100) return { ok: false, aviso: 'Escribí el porcentaje (de 0 a 99,99).' };
  if (!DATE.test(desde || '')) return { ok: false, aviso: 'Elegí desde qué fecha rige.' };
  const res = await db.from('terceros_comisiones').insert({ tercero, pct: r2(v), desde, nota: String(nota).trim() || null, creado_por: user?.id || null, creado_email: user?.email || null });
  if (res.error && faltaMigracion(res.error)) return { ok: false, aviso: 'Falta aplicar la migración 20261207_terceros_comision para guardar la comisión.' };
  if (res.error && (res.error.code === '42501' || /row-level security/i.test(res.error.message || ''))) return { ok: false, aviso: 'Solo administradores o Administrativo pueden cargar la comisión.' };
  fail(res.error);
  await auditar(db, user, 'terceros_comisiones', null, 'comision', { tercero, pct: r2(v), desde });
  return { ok: true };
}

/** SERCOB trajo efectivo: entra a la caja elegida (movimiento «cobro», contraparte SERCOB) y se aplica a los netos
 *  pendientes, del más viejo al más nuevo (con la comisión vigente de cada cobro). */
export async function entregaSercob(db, { pagos, monto, fecha, caja = null, historial = [] }, user) {
  if (!caja?.id) return { ok: false, aviso: 'Elegí a qué caja entró el efectivo.' };
  if ((caja.moneda || 'ARS') !== 'ARS') return { ok: false, aviso: 'SERCOB trae pesos: elegí una caja en pesos.' };
  const r = repartirEntregaSercob(pagos, monto, historial);
  if (r.error) return { ok: false, aviso: r.error };
  if (!r.cambios.length) return { ok: false, aviso: 'No hay cobros de SERCOB pendientes en la lista.' };
  const dia = DATE.test(fecha || '') ? fecha : arToday();
  const mov = await registrarMovimiento(db, { cajaId: caja.id, fecha: dia, importe: monto, sentido: 'entra', concepto: 'cobro', contraparte: 'SERCOB', descripcion: 'SERCOB trajo efectivo', referencia: 'sercob' }, user);
  if (!mov.ok) return mov;
  for (const c of r.cambios) fail((await db.from('pagos').update({ sercob_pagado: c.sercob_pagado, sercob_liquidacion_fecha: dia }).eq('id', c.id)).error);
  await auditar(db, user, 'pagos', r.cambios[0].id, 'sercob_entrega', { monto, fecha: dia, caja: caja.id, pagos: r.cambios.map((c) => c.id) });
  return { ok: true, aplicados: r.cambios.length, sobra: r.sobra };
}

export async function deshacerPagoSercob(db, pago, user) {
  fail((await db.from('pagos').update({ sercob_pagado: null, sercob_liquidacion_fecha: null }).eq('id', pago.id)).error);
  await auditar(db, user, 'pagos', pago.id, 'sercob_deshacer');
}

// ─────────────────────────── Diferencia de cambio ───────────────────────────

/** Cheques y e-cheqs de los últimos días con su cliente (para calcular la diferencia). Lee el criterio si la migración está. */
export async function chequesParaCambio(db, { desde, hasta }) {
  const sel = (extra) => db.from('cheques').select(`id,nro,banco,es_electronico,importe,fecha_emision,fecha_pago,estado,estado_fecha,librador_nombre,pago:pagos!inner(id,tipo,estado,fecha_operacion,tc_aplicado,unidad_id,cliente_id,cliente_texto,cliente:clientes(id,razon_social,cuit${extra}),unidad:unidades_negocio!pagos_unidad_id_fkey(codigo))`)
    .neq('pago.estado', 'descartado').gte('fecha_pago', desde).lte('fecha_pago', hasta).order('fecha_pago', { ascending: false }).limit(300);
  let res = await sel(',criterio_cambio,tolerancia_usd');
  let sinMigracion = false;
  if (res.error && faltaMigracion(res.error)) { sinMigracion = true; res = await sel(''); }
  fail(res.error);
  return { sinMigracion, cheques: (res.data || []).map((c) => { const pago = uno(c.pago); return { ...c, pago: pago ? { ...pago, cliente: uno(pago.cliente), unidad: uno(pago.unidad) } : null }; }) };
}

/** TC de las facturas en dólares abiertas o recientes del cliente (para el criterio «dólar de la factura»). */
export async function facturasUsdDe(db, { clienteId, unidadId }) {
  if (!clienteId || !unidadId) return [];
  const v = await db.from('clientes_contabilium').select('contabilium_id').eq('cliente_id', clienteId).eq('unidad_id', unidadId).limit(1);
  fail(v.error);
  const idCb = v.data?.[0]?.contabilium_id;
  if (!idCb) return [];
  const { data, error } = await db.from('comprobantes_cache').select('id,tipo,numero,fecha,saldo,total,moneda,tipo_cambio').eq('unidad_id', unidadId).eq('cliente_contabilium_id', idCb).eq('moneda', 'USD').order('fecha', { ascending: false }).limit(10);
  fail(error);
  return (data || []).filter((f) => Number(f.tipo_cambio) > 1 && !/^NC/i.test(f.tipo || ''));
}

export async function guardarCriterio(db, clienteId, { criterio, toleranciaUsd }, user) {
  const tol = Number(String(toleranciaUsd ?? '').replace(',', '.'));
  const res = await db.from('clientes').update({ criterio_cambio: criterio || null, tolerancia_usd: Number.isFinite(tol) ? tol : null }).eq('id', clienteId);
  if (res.error && faltaMigracion(res.error)) return { ok: false, aviso: 'Para guardar el criterio del cliente falta aplicar la migración 20261203_cobros_app (pedísela a Felipe).' };
  fail(res.error);
  await auditar(db, user, 'clientes', clienteId, 'criterio_cambio', { criterio, toleranciaUsd: tol });
  return { ok: true };
}

// ─────────────────────────── Conciliación y diario ───────────────────────────

/** Lo que el sistema tiene para una cuenta: cobros confirmados que entraron ahí y movimientos de sus cajas-banco (±5 días). */
export async function sistemaDeCuenta(db, cuenta, desde, hasta) {
  const d0 = sumarDias(desde, -5); const d1 = sumarDias(hasta, 5);
  const out = [];
  const pagos = await db.from('pagos').select('id,fecha_operacion,fecha_acreditacion,importe,moneda,referencia,cliente_texto,cliente:clientes(razon_social)')
    .eq('cuenta_destino_id', cuenta.id).in('estado', ['confirmado', 'recibo_emitido', 'enviado']).not('tipo', 'in', '(efectivo,cheque,echeq)')
    .gte('fecha_operacion', sumarDias(d0, -5)).lte('fecha_operacion', d1).limit(1000);
  fail(pagos.error);
  for (const p of pagos.data || []) {
    const fecha = p.fecha_acreditacion || p.fecha_operacion;
    if (p.moneda !== (cuenta.moneda || 'ARS') || p.importe == null || !fecha || fecha < d0 || fecha > d1) continue;
    out.push({ clave: `pago:${p.id}`, fecha, importe: r2(p.importe), descripcion: `Cobro · ${uno(p.cliente)?.razon_social || p.cliente_texto || 'cliente'}${p.referencia ? ` · ref. ${p.referencia}` : ''}` });
  }
  const cajas = await db.from('cajas').select('id').eq('cuenta_bancaria_id', cuenta.id);
  fail(cajas.error);
  const ids = (cajas.data || []).map((c) => c.id);
  if (ids.length) {
    const movs = await db.from('movimientos_caja').select('id,fecha,importe,concepto,contraparte,descripcion').in('caja_id', ids).gte('fecha', d0).lte('fecha', d1).limit(1000);
    fail(movs.error);
    for (const m of movs.data || []) out.push({ clave: `mov:${m.id}`, fecha: m.fecha, importe: r2(m.importe), descripcion: [m.concepto, m.contraparte, m.descripcion].filter(Boolean).join(' · ') });
  }
  return out;
}

/** Pagos de la app en un rango, para cruzar con el DIARIO (importe en pesos). */
export async function pagosParaDiario(db, desde, hasta) {
  const { data, error } = await db.from('pagos').select('id,fecha_operacion,importe,importe_ars,moneda,tipo,estado,referencia,cliente_texto,cliente:clientes(razon_social),cheques(nro,es_electronico)')
    .in('estado', ['confirmado', 'recibo_emitido', 'enviado']).gte('fecha_operacion', sumarDias(desde, -3)).lte('fecha_operacion', sumarDias(hasta, 3)).limit(3000);
  fail(error);
  // 11/12 (Felipe: «falta el detalle de qué tipo de comprobante es y nro»): forma de pago y su Nº (operación o cheque).
  return (data || []).filter((p) => p.fecha_operacion).map((p) => {
    const cheque = (p.cheques || [])[0];
    return { id: p.id, fecha: p.fecha_operacion, importe: r2(p.moneda === 'USD' ? p.importe_ars : p.importe), cliente: uno(p.cliente)?.razon_social || p.cliente_texto || '—', tipo: p.tipo, medio: medioDePago(p), nro: cheque?.nro || p.referencia || '', estado: p.estado };
  });
}

/** 10/12 Historial de cobranzas: pagos de la app (todos menos descartados) del rango, con su Nº y la cuenta, para sumarlos
 *  al historial del diario (src/historial-cobros.mjs unirConApp). Hasta 3000. */
export async function pagosParaHistorial(db, desde, hasta) {
  let query = db.from('pagos').select('id,fecha_operacion,importe,importe_ars,moneda,tipo,estado,referencia,cliente_texto,cliente:clientes(razon_social),cuenta:cuentas_bancarias(banco),cheques(nro,es_electronico)')
    .neq('estado', 'descartado').order('fecha_operacion', { ascending: false }).limit(3000);
  if (desde) query = query.gte('fecha_operacion', desde);
  if (hasta) query = query.lte('fecha_operacion', hasta);
  const { data, error } = await query;
  fail(error);
  return (data || []).filter((p) => p.fecha_operacion).map((p) => {
    const cheque = (p.cheques || [])[0];
    return { id: p.id, fecha: p.fecha_operacion, importe: r2(p.moneda === 'USD' ? (p.importe_ars || p.importe) : p.importe), moneda: p.moneda, cliente: uno(p.cliente)?.razon_social || p.cliente_texto || '', referencia: p.referencia || cheque?.nro || '', tipo: medioDePago(p), cuenta: uno(p.cuenta)?.banco || '', estado: p.estado };
  });
}

// ─────────────────────────── Cuentas y clientes ───────────────────────────

export async function guardarCuenta(db, form, id = null) {
  const banco = String(form.banco || '').trim();
  if (!banco) return { ok: false, aviso: 'Falta el banco.' };
  if (!form.unidad_id) return { ok: false, aviso: 'Elegí la empresa dueña de la cuenta.' };
  const cbu = String(form.cbu || '').replace(/\D/g, '');
  if (cbu && cbu.length !== 22) return { ok: false, aviso: 'El CBU/CVU tiene 22 números.' };
  const row = {
    unidad_id: form.unidad_id, banco: banco.slice(0, 80), moneda: form.moneda === 'USD' ? 'USD' : 'ARS',
    nro_cuenta: String(form.nro_cuenta || '').trim() || null, cbu: cbu || null, alias: String(form.alias || '').trim().toLowerCase() || null,
    titular: String(form.titular || '').trim() || null, notas: String(form.notas || '').trim() || null,
    tipo_identificador: form.tipo_identificador === 'CVU' ? 'CVU' : 'CBU', activa: form.activa !== false,
  };
  const idCb = String(form.contabilium_banco_id ?? '').replace(/\D/g, '');
  if ('contabilium_banco_id' in form) row.contabilium_banco_id = idCb ? Number(idCb) : null;
  const res = id ? await db.from('cuentas_bancarias').update(row).eq('id', id) : await db.from('cuentas_bancarias').insert({ ...row, origen: 'app' });
  if (res.error?.code === '23505') return { ok: false, aviso: 'Ya hay una cuenta con ese CBU.' };
  fail(res.error);
  return { ok: true };
}

/** Nº de banco de Contabilium de los terceros (MASTIN/SERCOB) en cada empresa que emite. */
export async function bancosTercero(db) {
  const { data, error } = await db.from('bancos_tercero_cb').select('unidad_tercero_id,unidad_emisora_id,contabilium_banco_id');
  fail(error);
  return data || [];
}

/** «Usar este número»: lo pone en la cuenta (cuenta:<id>) o en el tercero de esa empresa (tercero:MASTIN@POLIOCHO). */
export async function usarBancoCb(db, { key, idBanco, unidades = [] }) {
  const n = Number(idBanco);
  if (!Number.isInteger(n) || n <= 0) return { ok: false, aviso: 'Número inválido.' };
  const [tipo, resto] = String(key).split(':');
  if (tipo === 'cuenta') { const { error } = await db.from('cuentas_bancarias').update({ contabilium_banco_id: n }).eq('id', resto); fail(error); return { ok: true }; }
  if (tipo === 'tercero') {
    const [tercero, emisora] = String(resto || '').split('@');
    const t = unidades.find((u) => u.codigo === tercero); const e = unidades.find((u) => u.codigo === emisora);
    if (!t || !e) return { ok: false, aviso: 'No encontré el tercero o la empresa.' };
    const { error } = await db.from('bancos_tercero_cb').upsert({ unidad_tercero_id: t.id, unidad_emisora_id: e.id, contabilium_banco_id: n }, { onConflict: 'unidad_tercero_id,unidad_emisora_id' });
    fail(error); return { ok: true };
  }
  return { ok: false, aviso: 'Hay más de una cuenta con ese banco: cargá el número a mano en «Editar».' };
}

/** Clientes de Recibos (paginado), con filtro de búsqueda y «sin mail». */
export async function buscarClientesCobros(db, { q = '', sinMail = false, page = 1, pageSize = 25 } = {}) {
  const sel = (extra) => {
    let query = db.from('clientes').select(`id,razon_social,cuit,emails,telefonos,contacto,ciudad,provincia,notas${extra}`, { count: 'exact' }).order('razon_social').range((page - 1) * pageSize, page * pageSize - 1);
    const texto = String(q || '').trim();
    if (texto) {
      const dig = texto.replace(/\D/g, '');
      query = dig.length >= 6 && dig.length === texto.replace(/[\s-]/g, '').length ? query.ilike('cuit', `%${dig}%`) : query.ilike('razon_social', `%${texto.replace(/[%_\\]/g, (m) => `\\${m}`)}%`);
    }
    if (sinMail) query = query.or('emails.is.null,emails.eq.{}');
    return query;
  };
  let res = await sel(',criterio_cambio,tolerancia_usd');
  let sinMigracion = false;
  if (res.error && faltaMigracion(res.error)) { sinMigracion = true; res = await sel(''); }
  fail(res.error);
  return { sinMigracion, total: res.count ?? 0, clientes: res.data || [] };
}

/** Saldos abiertos de Contabilium (copia comprobantes_cache) de esos clientes, por moneda. */
export async function saldosDeClientes(db, clienteIds = []) {
  if (!clienteIds.length) return new Map();
  const v = await db.from('clientes_contabilium').select('cliente_id,unidad_id,contabilium_id').in('cliente_id', clienteIds);
  fail(v.error);
  const vinc = v.data || [];
  if (!vinc.length) return new Map();
  const cbIds = [...new Set(vinc.map((x) => x.contabilium_id))];
  const { data, error } = await db.from('comprobantes_cache').select('unidad_id,cliente_contabilium_id,tipo,saldo,moneda').in('cliente_contabilium_id', cbIds).gt('saldo', 0).limit(2000);
  fail(error);
  const porCb = new Map(vinc.map((x) => [`${x.unidad_id}:${x.contabilium_id}`, x.cliente_id]));
  const out = new Map();
  for (const f of data || []) {
    const cliente = porCb.get(`${f.unidad_id}:${f.cliente_contabilium_id}`);
    if (!cliente) continue;
    const e = out.get(cliente) || { ars: 0, usd: 0, comprobantes: 0 };
    const signo = /^NC/i.test(f.tipo || '') ? -1 : 1;
    if (f.moneda === 'USD') e.usd = r2(e.usd + signo * Number(f.saldo)); else e.ars = r2(e.ars + signo * Number(f.saldo));
    e.comprobantes += 1;
    out.set(cliente, e);
  }
  return out;
}

export async function guardarContactoCliente(db, clienteId, { emails = [], telefonos = [], notas = undefined }, user) {
  const cambios = { emails, telefonos };
  if (notas !== undefined) cambios.notas = String(notas || '').trim() || null;
  fail((await db.from('clientes').update(cambios).eq('id', clienteId)).error);
  await auditar(db, user, 'clientes', clienteId, 'contacto', { emails: emails.length, telefonos: telefonos.length });
  return { ok: true };
}

/**
 * Planilla de cajas (06/12): cierres del rango y, solo para los dias con cajas del Mostrador sin cerrar, el saldo del sistema
 * de ese dia (saldos_cajas_al). Maximo 31 dias por consulta (lo recorta acotarRango).
 */
export async function datosPlanilla(db, desde, hasta, cajas) {
  const CAMPOS = 'caja_id,fecha,saldo_sistema,saldo_contado,diferencia,cerrado_por,cerrado_at';
  let res = await db.from('cierres_caja').select(`${CAMPOS},billetes`).gte('fecha', desde).lte('fecha', hasta).limit(2000);
  if (faltaMigracion(res.error)) res = await db.from('cierres_caja').select(CAMPOS).gte('fecha', desde).lte('fecha', hasta).limit(2000);
  fail(res.error);
  const cierres = res.data || [];
  const ids = (cajas || []).filter(esCajaMostrador).map((c) => c.id);
  const cerradasPor = new Map();
  for (const c of cierres) { const s = cerradasPor.get(c.fecha) || new Set(); s.add(c.caja_id); cerradasPor.set(c.fecha, s); }
  const faltan = diasDelRango(desde, hasta, new Set(cerradasPor.keys())).filter((f) => ids.some((id) => !cerradasPor.get(f)?.has(id)));
  const saldosPorDia = {};
  for (let i = 0; i < faltan.length; i += 6) {
    await Promise.all(faltan.slice(i, i + 6).map(async (fecha) => {
      const { data, error } = await db.rpc('saldos_cajas_al', { p_fecha: fecha });
      fail(error);
      saldosPorDia[fecha] = (data || []).map((s) => ({ ...s, apertura: Number(s.apertura), entradas: Number(s.entradas), salidas: Number(s.salidas), cierre: Number(s.cierre) }));
    }));
  }
  return { cierres, saldosPorDia };
}
