// Bandeja de pagos de Cobros (03/12, Felipe: «apagar el link de PoliRecibos y hacer todo desde la app»).
// Copia de lo que hacía PoliRecibos en /pagos (web/src/app/(app)/pagos/actions.ts, lib/clientes.ts, lib/correcciones.ts,
// lib/cuentas.ts) pero escribiendo el esquema «recibos» con la sesión de la persona: la RLS (public.recibos_puede())
// decide quién puede. La LECTURA del comprobante la sigue haciendo el motor de PoliRecibos (lib/recibos-api.mjs, op 'leer').
// db = supabase.schema('recibos').
import { duplicadosParciales, duplicadosReales } from './pagos-duplicados.mjs';

export const PENDIENTES = ['recibido', 'extraido', 'sugerido'];
export const CONFIRMADOS = ['confirmado', 'recibo_emitido', 'enviado'];
export const TIPOS = [['transferencia', 'Transferencia'], ['deposito', 'Depósito'], ['cheque', 'Cheque'], ['echeq', 'E-cheq'], ['efectivo', 'Efectivo'], ['otro', 'Otro']];
export const DOCUMENTOS = {
  comprobante_pago: 'Comprobante de pago', orden_pago: 'Orden de pago', certificado_retencion: 'Certificado de retención', factura: 'Factura',
  recibo: 'Recibo', cuenta_corriente: 'Cuenta corriente', listado_cheques: 'Listado de cheques', presupuesto: 'Presupuesto',
  orden_compra: 'Orden de compra', venta_sin_factura: 'COT', pago_emitido: 'Pago emitido por el grupo', otro: 'Otro',
};
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const fail = (error) => { if (error) throw Object.assign(new Error(error.message || String(error)), { code: error.code || '' }); };

export const normalizarNombre = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()
  .replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
export const soloDigitos = (s) => String(s ?? '').replace(/\D/g, '');
/** Un CUIT se guarda con o sin guiones: se buscan las dos formas. */
export function variantesCuit(cuit) {
  const d = soloDigitos(cuit);
  if (d.length !== 11) return [];
  return [d, `${d.slice(0, 2)}-${d.slice(2, 10)}-${d.slice(10)}`];
}

/** "1.234,56", "5.000.000", "1500.5" → número (como lo escribe la gente acá). */
export function parseMonto(raw) {
  const s = String(raw ?? '').replace(/[^\d.,-]/g, '');
  if (!s) return null;
  const sinComa = /^-?\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, '') : s;
  const n = Number(sinComa.includes(',') ? sinComa.replace(/\./g, '').replace(',', '.') : sinComa);
  return Number.isFinite(n) ? n : null;
}

/** Lo que leyó el motor y sirve para decidir (de extraccion_json). */
export function leido(pago) {
  const x = pago?.extraccion_json && typeof pago.extraccion_json === 'object' ? pago.extraccion_json : {};
  return {
    documento: x.documento || null,
    pagador: x.pagador_nombre || pago?.cliente_texto || null,
    pagadorCuit: soloDigitos(x.pagador_cuit) || null,
    librador: x.librador_nombre || null,
    libradorCuit: soloDigitos(x.librador_cuit) || null,
    destino: [x.destino_banco, x.destino_alias].filter(Boolean).join(' · ') || null,
    comentario: x.comentario || null,
    facturas: Array.isArray(x.facturas_citadas) ? x.facturas_citadas : [],
    confianza: x.confianza == null ? null : Number(x.confianza),
  };
}

/** Borrador editable a partir del pago (lo que se ve en el formulario). */
export function borradorDe(pago) {
  return {
    fecha: pago?.fecha_operacion || '',
    importe: pago?.importe == null ? '' : String(pago.importe),
    moneda: pago?.moneda === 'USD' ? 'USD' : 'ARS',
    tipo: pago?.tipo || 'transferencia',
    unidad_id: pago?.unidad_id || pago?.unidad_sugerida_id || '',
    cuenta_id: pago?.cuenta_destino_id || '',
    cliente_id: pago?.cliente_id || '',
    cliente_nombre: pago?.cliente?.razon_social || '',
    referencia: pago?.referencia || '',
    tc: pago?.tc_aplicado == null ? '' : String(pago.tc_aplicado),
    caja_id: pago?.caja_id || '',
  };
}

/** Emisión que se propone cuando el cheque no la trae: el día en que se recibió, nunca después de su fecha de pago (PoliRecibos). */
export function emisionPorDefecto(recibido, pago) {
  if (DATE.test(recibido || '') && DATE.test(pago || '')) return recibido < pago ? recibido : pago;
  return DATE.test(recibido || '') ? recibido : DATE.test(pago || '') ? pago : '';
}

/** Tipo de cambio BNA billete (venta) del día o el último anterior (recibos.tipo_cambio). */
export async function tcDelDia(db, fecha) {
  if (!DATE.test(fecha || '')) return null;
  const { data, error } = await db.from('tipo_cambio').select('fecha,venta').eq('fuente', 'BNA_BILLETE').lte('fecha', fecha).order('fecha', { ascending: false }).limit(1);
  if (error || !data?.length) return null;
  return { fecha: data[0].fecha, venta: Number(data[0].venta) || null };
}

// 10/12 (Felipe: «lo cargado a mano como USD, ¿qué te parece?»): al cargar en dólares se ve a cuánto da en pesos con el
// BNA billete del día y se avisa si el importe parece estar en pesos (o en dólares cargado como pesos).
export function controlMoneda({ importe, moneda = 'ARS', tc = null } = {}) {
  const monto = parseMonto(importe);
  if (!(monto > 0)) return { pesos: null, aviso: '' };
  const venta = Number(tc?.venta) || null;
  const pesos = moneda === 'USD' && venta ? Math.round(monto * venta * 100) / 100 : null;
  let aviso = '';
  if (moneda === 'USD' && monto >= 50000) aviso = '¿Seguro que son dólares? Parece un importe en pesos.';
  else if (moneda !== 'USD' && monto > 0 && monto < 1000) aviso = '¿Seguro que son pesos? Es un importe muy chico: si son dólares, cambiá la moneda.';
  return { pesos, aviso };
}

export const esCheque = (tipo) => tipo === 'cheque' || tipo === 'echeq';

/** Qué falta para poder confirmar (vacío = se puede). */
export function faltantes(borrador, cheques = []) {
  const falta = [];
  if (!DATE.test(borrador?.fecha || '')) falta.push('la fecha');
  if (!(parseMonto(borrador?.importe) > 0)) falta.push('el importe');
  if (!borrador?.cliente_id) falta.push('el cliente');
  if (!borrador?.unidad_id) falta.push('la empresa');
  // La base exige el tipo de cambio para confirmar un cobro en dólares (pagos_usd_requiere_tc).
  if (borrador?.moneda === 'USD' && !(parseMonto(borrador?.tc) > 0)) falta.push('el tipo de cambio');
  if (esCheque(borrador?.tipo)) {
    const del = borrador.tipo === 'echeq' ? 'del e-cheq' : 'del cheque';
    if (!cheques.length) falta.push(`los datos ${del}`);
    // 06/12 (Felipe): la fecha principal es la de COBRO (cuándo vence); sin ella no se confirma.
    else if (cheques.some((c) => !DATE.test(c.fecha_pago || ''))) falta.push(`la fecha de cobro ${del}`);
    else if (cheques.some((c) => !DATE.test(c.fecha_emision || ''))) falta.push(`la fecha de emisión ${del}`);
    else if (cheques.some((c) => c.fecha_emision > c.fecha_pago)) falta.push(`revisar ${borrador.tipo === 'echeq' ? 'el e-cheq' : 'el cheque'}: la emisión es después del pago`);
    // 10/12 (Felipe): en cheques el número es el de cada cheque (no hay «Nº de operación»).
    if (cheques.length && cheques.some((c) => !String(c.nro || '').trim())) falta.push(`el número ${del}`);
    if (cheques.length > 1 && cheques.some((c) => !(parseMonto(c.importe) > 0))) falta.push(`el importe de cada ${borrador.tipo === 'echeq' ? 'e-cheq' : 'cheque'}`);
  }
  return falta;
}

/** Lo que se guarda en recibos.pagos (mismas reglas que guardarPago de PoliRecibos). */
export function cambiosDe(actual, borrador, cheques = []) {
  const unidad = borrador.unidad_id || null;
  const cambios = {
    fecha_operacion: DATE.test(borrador.fecha || '') ? borrador.fecha : null,
    importe: parseMonto(borrador.importe),
    tipo: borrador.tipo || actual.tipo,
    cliente_id: borrador.cliente_id || null,
    unidad_id: unidad,
    cuenta_destino_id: borrador.cuenta_id || null,
    referencia: String(borrador.referencia || '').trim() || null,
    moneda: borrador.moneda === 'USD' ? 'USD' : 'ARS',
  };
  // 10/12: en cheques y e-cheqs la referencia del pago son los números de los cheques (así funcionan los avisos de repetido).
  const nros = esCheque(cambios.tipo) ? cheques.map((c) => String(c.nro || '').trim()).filter(Boolean) : [];
  if (nros.length) cambios.referencia = nros.join(', ').slice(0, 200);
  // Dólares: TC aplicado (BNA billete venta, editable) e importe en pesos; pesos: el mismo importe.
  const tc = cambios.moneda === 'USD' ? parseMonto(borrador.tc) : null;
  if (cambios.moneda === 'USD') {
    cambios.tc_aplicado = tc > 0 ? tc : null;
    cambios.importe_ars = tc > 0 && cambios.importe != null ? Math.round(cambios.importe * tc * 100) / 100 : null;
  } else {
    cambios.tc_aplicado = null;
    cambios.importe_ars = cambios.importe;
  }
  // Los comprobantes de Contabilium elegidos valen para ese cliente y esa empresa: si cambian, se vacían.
  if ((cambios.cliente_id || null) !== (actual.cliente_id || null) || (unidad || actual.unidad_sugerida_id) !== (actual.unidad_id || actual.unidad_sugerida_id)) cambios.comprobantes_cb = null;
  return cambios;
}

/** Diferencias entre lo leído/sugerido y lo final, para medir dónde falla el lector (tabla correcciones_lectura). */
export function correccionesDe(actual, cambios, nombre = (_tipo, id) => id) {
  const num = (v) => (v == null || v === '' ? null : String(Number(v)));
  const filas = [];
  const cmp = (campo, a, b) => { if ((a ?? '') !== (b ?? '')) filas.push({ campo, leido: a ?? null, final: b ?? null }); };
  cmp('importe', num(actual.importe), num(cambios.importe));
  cmp('fecha', actual.fecha_operacion, cambios.fecha_operacion);
  cmp('tipo', actual.tipo, cambios.tipo);
  cmp('moneda', actual.moneda, cambios.moneda);
  cmp('referencia', actual.referencia, cambios.referencia);
  // Cliente, empresa y cuenta se guardan con el NOMBRE (como PoliRecibos), así Entrenamiento se entiende.
  const conNombre = (campo, tipo, a, b) => { if ((a ?? '') !== (b ?? '')) filas.push({ campo, leido: a ? nombre(tipo, a) : null, final: b ? nombre(tipo, b) : null }); };
  conNombre('cliente', 'cliente', actual.cliente_id, cambios.cliente_id);
  conNombre('empresa', 'empresa', actual.unidad_id ?? actual.unidad_sugerida_id, cambios.unidad_id);
  conNombre('cuenta', 'cuenta', actual.cuenta_destino_id, cambios.cuenta_destino_id);
  return filas;
}

/** Une las sugerencias sin repetir y con el motivo más fuerte primero. */
export function unirSugerencias(...listas) {
  const vistos = new Map();
  for (const lista of listas) for (const s of lista || []) if (s?.id && !vistos.has(s.id)) vistos.set(s.id, s);
  return [...vistos.values()];
}

const PAGO_COLS = 'id,estado,tipo,importe,moneda,fecha_operacion,referencia,banco_emisor,cliente_id,cliente_texto,cuenta_destino_id,unidad_id,unidad_sugerida_id,sugerencia_motivo,extraccion_json,archivo_path,origen,subido_por,created_at,comprobantes_cb,tc_aplicado,caja_id,cliente:clientes(id,razon_social,cuit),cheques(nro,importe,es_electronico,fecha_pago,fecha_emision),orden_pago:ordenes_pago(nro_op,importe_bruto,importe_neto,total_retenciones)';

/** Pagos por revisar (de a página), con sus avisos de duplicado. */
export async function listarBandeja(db, { page = 1, pageSize = 20 } = {}) {
  const { data, error, count } = await db.from('pagos').select(PAGO_COLS, { count: 'exact' })
    .in('estado', PENDIENTES).order('created_at', { ascending: false }).order('id').range((page - 1) * pageSize, page * pageSize - 1);
  fail(error);
  const pagos = data || [];
  const ids = pagos.map((p) => p.id);
  let duplicados = [];
  if (ids.length) {
    const dup = await db.from('pagos_duplicados').select('pago_id,otro_id,otro_estado,otro_fecha,otro_importe,otro_cliente,otro_referencia,motivo').in('pago_id', ids);
    if (!dup.error) duplicados = dup.data || [];
    // 10/12: mismo importe y Nº de operación escrito a medias (los últimos 4-6 números), contra todos los pagos y recibos.
    const importes = [...new Set(pagos.filter((p) => Number(p.importe) > 0 && String(p.referencia || '').replace(/\D/g, '').length >= 4).map((p) => p.importe))];
    if (importes.length) {
      const otros = await db.from('pagos').select('id,estado,importe,referencia,fecha_operacion,cliente_texto').in('importe', importes).neq('estado', 'descartado').limit(500);
      if (!otros.error) {
        const ya = new Set(duplicados.map((d) => `${d.pago_id}:${d.otro_id}`));
        for (const p of pagos) for (const d of duplicadosParciales(p, otros.data || [])) if (!ya.has(`${d.pago_id}:${d.otro_id}`)) duplicados.push(d);
      }
    }
    // 10/12 (Felipe): el mismo cheque (mismo Nº) ya cargado en otro pago o cobranza de la app.
    const nros = [...new Set(pagos.flatMap((p) => (p.cheques || []).map((c) => String(c.nro || '').trim()).filter((n) => n.replace(/\D/g, '').length >= 4)))];
    if (nros.length) {
      const ch = await db.from('cheques').select('nro,importe,pago_id,pago:pagos(id,estado,fecha_operacion,importe,cliente_texto,referencia,cobranza_id)').in('nro', nros).limit(500);
      if (!ch.error) {
        const ya = new Set(duplicados.map((d) => `${d.pago_id}:${d.otro_id}`));
        for (const p of pagos) {
          const mios = new Set((p.cheques || []).map((c) => String(c.nro || '').trim()));
          for (const c of ch.data || []) {
            if (!mios.has(String(c.nro || '').trim()) || c.pago_id === p.id || !c.pago || c.pago.estado === 'descartado') continue;
            const k = `${p.id}:${c.pago_id}`;
            if (ya.has(k)) continue;
            ya.add(k);
            duplicados.push({ pago_id: p.id, otro_id: c.pago_id, otro_estado: c.pago.estado, otro_fecha: c.pago.fecha_operacion, otro_importe: c.importe ?? c.pago.importe, otro_cliente: c.pago.cliente_texto, otro_referencia: c.nro, otro_cobranza: c.pago.cobranza_id || null, motivo: 'cheque_nro' });
          }
        }
      }
    }
  }
  const porPago = new Map();
  for (const d of duplicados) { if (!porPago.has(d.pago_id)) porPago.set(d.pago_id, []); porPago.get(d.pago_id).push(d); }
  return { total: count ?? pagos.length, pagos: pagos.map((p) => ({ ...p, duplicados: duplicadosReales(p, porPago.get(p.id) || []) })) };
}

export async function catalogos(db) {
  const [u, c, k] = await Promise.all([
    db.from('unidades_negocio').select('id,codigo,nombre,tipo,activa').order('codigo'),
    db.from('cuentas_bancarias').select('id,unidad_id,banco,moneda,alias,cbu,activa').order('banco'),
    db.from('cajas').select('id,nombre,tipo,moneda,activa').order('orden').order('nombre'),
  ]);
  fail(u.error); fail(c.error);
  // Las cajas son un extra (efectivo que entra a una caja): si no se pueden leer, la bandeja sigue.
  return { unidades: (u.data || []).filter((x) => x.activa !== false), cuentas: (c.data || []).filter((x) => x.activa !== false), cajas: (k.data || []).filter((x) => x.activa !== false) };
}

export async function chequesDe(db, pagoId) {
  const { data, error } = await db.from('cheques').select('id,nro,banco,es_electronico,importe,fecha_emision,fecha_pago,estado,librador_nombre').eq('pago_id', pagoId).order('fecha_pago', { ascending: true, nullsFirst: false });
  fail(error);
  return data || [];
}

/** Clientes sugeridos: por CUIT leído, por nombre aprendido (alias), por nombre parecido y por lo que se escribió. */
export async function sugerirClientes(db, pago, texto = '') {
  const datos = leido(pago);
  const listas = [];
  const cuits = [...new Set([datos.pagadorCuit, datos.libradorCuit].filter(Boolean))].flatMap(variantesCuit);
  if (cuits.length) {
    const { data } = await db.from('clientes').select('id,razon_social,cuit').in('cuit', cuits).limit(5);
    listas.push((data || []).map((c) => ({ ...c, motivo: 'mismo CUIT' })));
  }
  const nombre = String(datos.pagador || datos.librador || '').trim();
  if (nombre) {
    const alias = await db.from('clientes_alias').select('cliente:clientes(id,razon_social,cuit)').ilike('alias', nombre.replace(/[%_\\]/g, (m) => `\\${m}`)).limit(3);
    listas.push((alias.data || []).map((a) => a.cliente).filter(Boolean).map((c) => ({ ...c, motivo: 'pagó antes con ese nombre' })));
    const par = await db.rpc('clientes_parecidos', { q: nombre, lim: 4 });
    listas.push((par.data || []).filter((c) => Number(c.score) >= 0.35).map((c) => ({ id: c.id, razon_social: c.razon_social, cuit: c.cuit, motivo: `nombre parecido (${Math.round(Number(c.score) * 100)} %)` })));
  }
  const q = String(texto || '').trim();
  if (q.length >= 2) {
    const digitos = soloDigitos(q);
    if (digitos.length === 11) {
      const { data } = await db.from('clientes').select('id,razon_social,cuit').in('cuit', variantesCuit(digitos)).limit(5);
      listas.push((data || []).map((c) => ({ ...c, motivo: 'CUIT' })));
    } else {
      const { data } = await db.from('clientes').select('id,razon_social,cuit').ilike('razon_social', `%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`).order('razon_social').limit(8);
      listas.push((data || []).map((c) => ({ ...c, motivo: 'búsqueda' })));
    }
  }
  // lo escrito primero (la persona sabe lo que busca); si no escribió nada, CUIT > alias > parecido
  return q.length >= 2 ? unirSugerencias(listas[listas.length - 1], ...listas.slice(0, -1)) : unirSugerencias(...listas);
}

/**
 * Guarda lo corregido y, si confirmar, marca que llegó al banco. Devuelve { ok, confirmado, aviso }.
 * Reglas de PoliRecibos: datos completos (fecha, importe, cliente, empresa y fechas de los cheques) y freno anti doble recibo.
 */
export async function guardarPago(db, { pago, borrador, cheques = [], confirmar = false, user, por }) {
  const { data: actual, error } = await db.from('pagos')
    .select('id,tipo,cliente_texto,banco_emisor,estado,extraccion_json,importe,fecha_operacion,cliente_id,unidad_id,unidad_sugerida_id,cuenta_destino_id,referencia,moneda,archivo_path,caja_id')
    .eq('id', pago.id).maybeSingle();
  fail(error);
  if (!actual) return { ok: false, aviso: 'Ese pago ya no está.' };
  if (!PENDIENTES.includes(actual.estado)) return { ok: false, aviso: 'Ese pago ya no está por revisar (alguien lo confirmó o descartó).' };
  const cambios = cambiosDe(actual, borrador, cheques);

  // Cheques: se guardan las fechas y el número de cada uno; si no hay, se crea con lo cargado.
  if (esCheque(cambios.tipo)) {
    for (const c of cheques) {
      const campos = { nro: c.nro || null, fecha_emision: DATE.test(c.fecha_emision || '') ? c.fecha_emision : null, fecha_pago: DATE.test(c.fecha_pago || '') ? c.fecha_pago : null };
      if (c.importe !== undefined) campos.importe = parseMonto(c.importe);
      if (c.id) fail((await db.from('cheques').update(campos).eq('id', c.id).eq('pago_id', actual.id)).error);
      else {
        // 5/12 (QA): si un toque anterior ya lo guardó (y después frenó por «pago repetido» o por un error), se actualiza
        // ese mismo cheque en vez de crear otro.
        const { data: previo } = await db.from('cheques').select('id').eq('pago_id', actual.id).eq('nro', campos.nro || '').limit(1);
        if (campos.nro && previo?.length) fail((await db.from('cheques').update(campos).eq('id', previo[0].id).eq('pago_id', actual.id)).error);
        else fail((await db.from('cheques').insert({ ...campos, pago_id: actual.id, es_electronico: cambios.tipo === 'echeq', importe: campos.importe ?? cambios.importe }).error));
      }
    }
  }
  const falta = faltantes(borrador, esCheque(cambios.tipo) ? cheques : []);
  let aviso = null;
  if (confirmar && falta.length) aviso = `Falta ${falta.join(', ')} para confirmar.`;
  if (confirmar && !falta.length) {
    const { data: dup } = await db.from('pagos_duplicados').select('otro_id').eq('pago_id', actual.id).eq('motivo', 'referencia_e_importe').in('otro_estado', CONFIRMADOS).limit(1);
    if (dup?.length) {
      aviso = 'No se confirmó: ya hay un pago confirmado con el mismo número de operación e importe. Si es repetido, descartalo.';
      cambios.sugerencia_motivo = aviso;
    } else {
      cambios.estado = 'confirmado';
      cambios.confirmado_por = user?.id || null;
      cambios.confirmado_at = new Date().toISOString();
    }
  }
  // .in('estado', PENDIENTES): si otra persona lo confirmó en el medio, no se pisa.
  const upd = await db.from('pagos').update(cambios).eq('id', actual.id).in('estado', PENDIENTES).select('id');
  fail(upd.error);
  if (!upd.data?.length) return { ok: false, aviso: 'Otra persona cambió este pago recién: actualizá la bandeja.' };
  const confirmado = cambios.estado === 'confirmado';

  // Efectivo que entró a una caja: se anota el cobro en la caja (una sola vez por pago).
  if (confirmado && cambios.tipo === 'efectivo' && borrador.caja_id && !actual.caja_id) {
    try {
      const { data: caja } = await db.from('cajas').select('id,nombre,moneda').eq('id', borrador.caja_id).maybeSingle();
      if (caja && caja.moneda === cambios.moneda) {
        const mov = await db.from('movimientos_caja').insert({ caja_id: caja.id, fecha: cambios.fecha_operacion, importe: cambios.importe, concepto: 'cobro', contraparte: borrador.cliente_nombre || actual.cliente_texto || null, descripcion: 'Cobro confirmado en Por revisar', tipo_cambio: cambios.tc_aplicado ?? null, pago_id: actual.id, creado_por: user?.id || null });
        if (!mov.error) await db.from('pagos').update({ caja_id: caja.id, caja: caja.nombre }).eq('id', actual.id);
        else aviso = `Confirmado, pero no se pudo anotar en la caja: ${mov.error.message}`;
      } else if (caja) aviso = `Confirmado. No se anotó en la caja ${caja.nombre}: es en ${caja.moneda} y el cobro en ${cambios.moneda}.`;
    } catch (error) { aviso = `Confirmado, pero no se pudo anotar en la caja: ${error?.message || error}`; }
  }

  // Lo que sigue enseña al lector y deja constancia; si falla no frena lo guardado.
  const extras = [];
  const filas = correccionesDe(actual, cambios, await nombresPara(db, actual, cambios));
  if (filas.length) {
    extras.push(db.from('correcciones_lectura').insert(filas.map((f) => ({
      pago_id: actual.id, campo: f.campo, valor_leido: f.leido, valor_final: f.final,
      documento: actual.extraccion_json?.documento ?? null, tipo_pago: actual.tipo,
      archivo: actual.archivo_path?.split('/').pop() ?? null, por: por || user?.email || null, confirmado,
    }))));
  }
  if (cambios.cliente_id) extras.push(aprenderAlias(db, cambios.cliente_id, actual.cliente_texto, actual.banco_emisor));
  if (confirmado && cambios.cuenta_destino_id) extras.push(aprenderCuenta(db, cambios.cuenta_destino_id, actual.extraccion_json));
  // 04/12 (QA para Juan Manuel): confirmar un cheque o e-cheq NO lo acredita. Queda «en cartera» (así lo crea la base) y se
  // deposita, endosa o acredita después en Cobros → Cheques; antes se marcaba acreditado y nunca aparecía en la cartera.
  extras.push(db.from('auditoria').insert({ user_id: user?.id || null, entidad: 'pagos', entidad_id: actual.id, accion: confirmado ? 'confirmar' : 'editar', detalle: { desde: 'poliplast-app', por: por || null } }));
  await Promise.allSettled(extras);
  return { ok: true, confirmado, aviso };
}

/** Nombres de cliente, empresa y cuenta para que las correcciones se lean (si falla, queda el id). */
async function nombresPara(db, actual, cambios) {
  const mapa = new Map();
  const ids = (a, b) => [...new Set([a, b].filter(Boolean))];
  const pedir = async (tipo, tabla, cols, lista, texto) => {
    if (!lista.length) return;
    try {
      const { data } = await db.from(tabla).select(cols).in('id', lista);
      for (const row of data || []) mapa.set(`${tipo}:${row.id}`, texto(row));
    } catch { /* queda el id */ }
  };
  await Promise.all([
    pedir('cliente', 'clientes', 'id,razon_social', ids(actual.cliente_id, cambios.cliente_id), (r) => r.razon_social),
    pedir('empresa', 'unidades_negocio', 'id,codigo', ids(actual.unidad_id ?? actual.unidad_sugerida_id, cambios.unidad_id), (r) => r.codigo),
    pedir('cuenta', 'cuentas_bancarias', 'id,banco,alias', ids(actual.cuenta_destino_id, cambios.cuenta_destino_id), (r) => [r.banco, r.alias].filter(Boolean).join(' · ')),
  ]);
  return (tipo, id) => mapa.get(`${tipo}:${id}`) || id;
}

/** El pago ya tenía recibo hecho en Contabilium: sale de «Por revisar» sin hacerlo de nuevo (marcarConRecibo de PoliRecibos). */
export async function marcarConRecibo(db, { pago, nro = '', user, por }) {
  const limpio = String(nro || '').trim().slice(0, 40);
  const upd = await db.from('pagos').update({ estado: 'recibo_emitido', sugerencia_motivo: `Ya tenía recibo${limpio ? ` ${limpio}` : ''} emitido en Contabilium.` }).eq('id', pago.id).in('estado', PENDIENTES).select('id');
  fail(upd.error);
  if (!upd.data?.length) return { ok: false, aviso: 'Ese pago ya no está por revisar.' };
  await Promise.allSettled([db.from('auditoria').insert({ user_id: user?.id || null, entidad: 'pagos', entidad_id: pago.id, accion: 'marcar_con_recibo', detalle: { desde: 'poliplast-app', por: por || null, recibo: limpio || null } })]);
  return { ok: true };
}

/** Pago cargado a mano (efectivo o sin archivo): entra a «Por revisar» para asignar cliente y confirmar como cualquier otro. */
export function pagoManual(form = {}) {
  const importe = parseMonto(form.importe);
  const fecha = DATE.test(form.fecha || '') ? form.fecha : null;
  const tipo = TIPOS.some(([id]) => id === form.tipo) ? form.tipo : 'efectivo';
  if (!(importe > 0)) return { error: 'Poné el importe.' };
  if (!fecha) return { error: 'Poné la fecha.' };
  return {
    row: {
      estado: 'extraido', origen: 'manual', tipo, fecha_operacion: fecha, importe, moneda: form.moneda === 'USD' ? 'USD' : 'ARS',
      referencia: String(form.referencia || '').trim().slice(0, 80) || null, cliente_texto: String(form.pagador || '').trim().slice(0, 160) || null,
      observaciones: String(form.nota || '').trim().slice(0, 300) || null, sugerencia_motivo: 'Cargado a mano: asigná el cliente y confirmalo.',
    },
  };
}

export async function crearPagoManual(db, form, { user, por } = {}) {
  const armado = pagoManual(form);
  if (armado.error) return { ok: false, aviso: armado.error };
  const ins = await db.from('pagos').insert({ ...armado.row, subido_por: por || null }).select('id').single();
  fail(ins.error);
  await Promise.allSettled([db.from('auditoria').insert({ user_id: user?.id || null, entidad: 'pagos', entidad_id: ins.data?.id || null, accion: 'crear_manual', detalle: { desde: 'poliplast-app', por: por || null, tipo: armado.row.tipo, moneda: armado.row.moneda, importe: armado.row.importe } })]);
  return { ok: true, id: ins.data?.id || null };
}

/** Lo que se descartó en los últimos días (a mano o porque la app vio que no era un pago), para recuperarlo si hace falta. */
export async function listarDescartados(db, { dias = 30, hoy = new Date().toISOString().slice(0, 10) } = {}) {
  const desde = new Date(Date.parse(`${hoy}T12:00:00Z`) - dias * 86400000).toISOString();
  const { data, error } = await db.from('pagos').select(PAGO_COLS).eq('estado', 'descartado').gte('created_at', desde).order('created_at', { ascending: false }).limit(60);
  fail(error);
  return (data || []).map((p) => ({ ...p, duplicados: [] }));
}

export async function recuperarPago(db, { pago, user, por }) {
  const upd = await db.from('pagos').update({ estado: 'extraido' }).eq('id', pago.id).eq('estado', 'descartado').select('id');
  fail(upd.error);
  if (!upd.data?.length) return { ok: false, aviso: 'Ese pago ya no está descartado.' };
  await Promise.allSettled([db.from('auditoria').insert({ user_id: user?.id || null, entidad: 'pagos', entidad_id: pago.id, accion: 'recuperar', detalle: { desde: 'poliplast-app', por: por || null } })]);
  return { ok: true };
}

/**
 * Empresa y cuenta como en PoliRecibos: la EMPRESA es la que emite el recibo (solo emisoras) y la CUENTA es donde entró la
 * plata (todas, también MASTIN y SERCOB, que «funcionan como un banco más»). Primero las cuentas de la empresa elegida.
 */
export function opcionesEmpresaYCuenta(cat = {}, unidadId = '') {
  const unidades = cat.unidades || [];
  const codigo = new Map(unidades.map((u) => [u.id, u.codigo]));
  const emisoras = unidades.filter((u) => u.tipo !== 'tercero');
  const cuentas = [...(cat.cuentas || [])].sort((a, b) => Number(b.unidad_id === unidadId) - Number(a.unidad_id === unidadId))
    .map((c) => ({ ...c, etiqueta: [codigo.get(c.unidad_id), c.banco, c.moneda, c.alias].filter(Boolean).join(' · ') }));
  return { emisoras, cuentas };
}

/** Si la plata entró a una cuenta de terceros (MASTIN o SERCOB), su código. */
export function terceroDeCuenta(cat = {}, cuentaId = '') {
  const cuenta = (cat.cuentas || []).find((c) => c.id === cuentaId);
  const unidad = cuenta && (cat.unidades || []).find((u) => u.id === cuenta.unidad_id);
  return unidad?.tipo === 'tercero' ? unidad.codigo : null;
}

/** El cheque ya tuvo movimiento en la cartera (lo viejo «acreditado» sin banco era el confirmar de antes, no cuenta). */
export const chequeYaMovido = (c) => !!c && c.estado !== 'en_cartera' && !(c.estado === 'acreditado' && !c.caja_deposito_id);

/** Texto del botón de confirmar según la forma de pago (un cheque en mano no «llegó al banco»). */
export function textoConfirmar(tipo) {
  if (tipo === 'cheque') return 'Confirmar: tengo el cheque';
  if (tipo === 'echeq') return 'Confirmar: recibí el e-cheq';
  if (tipo === 'efectivo') return 'Confirmar: recibí el efectivo';
  return 'Confirmar: llegó al banco';
}

/**
 * Lo que dice el pago sobre retenciones de su orden de pago: el recibo va por el BRUTO (neto cobrado + retenciones).
 * Devuelve null si no hay retenciones.
 */
export function brutoDelRecibo(pago) {
  const op = Array.isArray(pago?.orden_pago) ? pago.orden_pago[0] : pago?.orden_pago;
  const ret = Number(op?.total_retenciones) || 0;
  if (!(ret > 0)) return null;
  const neto = Number(pago?.importe);
  const bruto = Number.isFinite(neto) && neto > 0 ? Math.round((neto + ret) * 100) / 100 : (Number(op?.importe_bruto) || null);
  return { nroOp: op?.nro_op || null, retenciones: ret, bruto };
}

/**
 * Deshace la confirmación de un pago SIN recibo (desconfirmarPago de PoliRecibos): vuelve a «Por revisar» para corregirlo o
 * descartarlo. Si el efectivo se había anotado en una caja, se saca ese movimiento; los cheques vuelven a cartera.
 */
export async function desconfirmarPago(db, { pago, user, por }) {
  const { data: actual, error } = await db.from('pagos').select('id,estado,cobranza_id,caja_id').eq('id', pago.id).maybeSingle();
  fail(error);
  if (!actual || actual.estado !== 'confirmado') return { ok: false, aviso: 'Solo se puede deshacer un pago confirmado que todavía no tiene recibo.' };
  if (actual.cobranza_id) return { ok: false, aviso: 'Ese pago está en una cobranza unificada: primero sacalo de la cobranza (Cobros → Cobranzas).' };
  // Un cheque que ya se depositó, endosó, acreditó en un banco o se rechazó tiene su historia en Cheques: primero volverlo a cartera.
  const ch = await db.from('cheques').select('id,estado,caja_deposito_id').eq('pago_id', actual.id);
  if (!ch.error && (ch.data || []).some((c) => chequeYaMovido(c))) return { ok: false, aviso: 'El cheque de este pago ya se movió en Cobros → Cheques (depositado, endosado, acreditado o rechazado): primero volvelo a cartera ahí.' };
  const upd = await db.from('pagos').update({ estado: 'extraido', confirmado_por: null, confirmado_at: null, caja_id: null, caja: null }).eq('id', actual.id).eq('estado', 'confirmado').select('id');
  fail(upd.error);
  if (!upd.data?.length) return { ok: false, aviso: 'Otra persona cambió este pago recién: actualizá.' };
  const extras = [db.from('cheques').update({ estado: 'en_cartera' }).eq('pago_id', actual.id).eq('estado', 'acreditado').is('caja_deposito_id', null)];
  if (actual.caja_id) extras.push(db.from('movimientos_caja').delete().eq('pago_id', actual.id).eq('concepto', 'cobro').is('cheque_id', null));
  extras.push(db.from('auditoria').insert({ user_id: user?.id || null, entidad: 'pagos', entidad_id: actual.id, accion: 'desconfirmar', detalle: { desde: 'poliplast-app', por: por || null } }));
  await Promise.allSettled(extras);
  return { ok: true };
}

export async function descartarPago(db, { pago, user, por, motivo = '' }) {
  const upd = await db.from('pagos').update({ estado: 'descartado', ...(motivo ? { observaciones: String(motivo).slice(0, 300) } : {}) }).eq('id', pago.id).in('estado', PENDIENTES).select('id');
  fail(upd.error);
  if (!upd.data?.length) return { ok: false, aviso: 'Ese pago ya no está por revisar.' };
  await Promise.allSettled([db.from('auditoria').insert({ user_id: user?.id || null, entidad: 'pagos', entidad_id: pago.id, accion: 'descartar', detalle: { desde: 'poliplast-app', por: por || null, motivo: motivo || null } })]);
  return { ok: true };
}

/** El que pagó figura con otro nombre: se recuerda para la próxima (clientes_alias). */
export async function aprenderAlias(db, clienteId, nombrePagador, bancoEmisor) {
  if (!nombrePagador) return;
  const { data: c } = await db.from('clientes').select('razon_social').eq('id', clienteId).maybeSingle();
  if (!c || normalizarNombre(c.razon_social) === normalizarNombre(nombrePagador)) return;
  await db.from('clientes_alias').upsert({ cliente_id: clienteId, alias: String(nombrePagador).trim(), banco_emisor: bancoEmisor ?? null }, { onConflict: 'alias,banco_emisor', ignoreDuplicates: true });
}

/** La cuenta elegida aprende el CBU / alias que trajo el comprobante (igual que lib/cuentas.ts de PoliRecibos). */
export async function aprenderCuenta(db, cuentaId, d) {
  if (!d) return;
  const { data: c } = await db.from('cuentas_bancarias').select('id,cbu,alias,aliases,nro_cuenta').eq('id', cuentaId).maybeSingle();
  if (!c) return;
  const cambios = {};
  const cbu = soloDigitos(d.destino_cbu);
  if (cbu.length === 22 && !c.cbu) {
    const { data: otra } = await db.from('cuentas_bancarias').select('id').eq('cbu', cbu).limit(1);
    if (!otra?.length) cambios.cbu = cbu;
  }
  const alias = String(d.destino_alias || '').trim().toLowerCase();
  const conocidos = [c.alias, ...(c.aliases || [])].map((a) => String(a || '').toLowerCase());
  if (alias && !conocidos.includes(alias)) {
    if (!c.alias) cambios.alias = alias;
    else cambios.aliases = [...(c.aliases || []), alias];
  }
  const nro = String(d.destino_cuenta || '').trim();
  if (nro && !/x/i.test(nro) && !c.nro_cuenta) cambios.nro_cuenta = nro;
  if (Object.keys(cambios).length) await db.from('cuentas_bancarias').update(cambios).eq('id', cuentaId);
}

/** 10/12 (Felipe): si el archivo ya estaba, decir quién lo subió, cuándo y en qué quedó. */
export function yaCargadoTexto(r = {}, nombreEstado = (e) => String(e || '').replace(/_/g, ' ')) {
  const quien = r.subido_por ? ` por ${r.subido_por}` : '';
  const cuando = r.subido_at ? ` el ${new Date(r.subido_at).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}` : '';
  const estado = r.estado ? ` Está en «${nombreEstado(r.estado)}»${r.estado === 'descartado' ? ' (lo encontrás en «Ver descartados»)' : ''}.` : '';
  return `Ese archivo ya estaba cargado${quien}${cuando}.${estado}`;
}
