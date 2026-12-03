// Recibos DIRECTO (02/12): PoliRecibos ya vive en el esquema «recibos» de esta misma base (nghwmtccpovrdtzvllwe), así que
// Cobros y Gerencia leen con la sesión de la persona (supabase.schema('recibos')) en vez de la API v1 con RECIBOS_API_KEY.
// Quién ve: la RLS de cada tabla (public.recibos_puede(): administradores, perfiles administrativo/gerencia y quien tenga
// el módulo «recibos»). Solo lectura. Las formas de los datos son LAS MISMAS que devolvía la API v1 de PoliRecibos
// (web/src/app/api/v1/*/route.ts), así las pantallas no cambian.

const uno = (value) => (Array.isArray(value) ? value[0] ?? null : value ?? null);
const r2 = (value) => Math.round((Number(value) || 0) * 100) / 100;
const enmascarar = (text) => (text ? `****${String(text).replace(/\D/g, '').slice(-4)}` : null);
export const PENDIENTES = ['recibido', 'extraido', 'sugerido'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export const diasHasta = (fecha, hoy) => {
  if (!fecha || !hoy) return null;
  return Math.round((Date.parse(`${String(fecha).slice(0, 10)}T12:00:00Z`) - Date.parse(`${hoy}T12:00:00Z`)) / 86400000);
};

/** Filas de recibos.resumen_empresas agrupadas por empresa (copia de armarResumen de PoliRecibos, lib/resumen.ts). */
export function armarResumen(filas = []) {
  const por = new Map();
  const de = (id) => {
    const key = id ?? 'sin';
    if (!por.has(key)) por.set(key, { cobradoArs: 0, cobradoCantidad: 0, cobradoUsd: 0, porForma: [], recibos: 0, pendientes: { cantidad: 0, ars: 0 }, retenciones: [], retencionesArs: 0, salidas: [], salidasArs: 0, salidasUsd: 0 });
    return por.get(key);
  };
  for (const fila of filas) {
    const r = de(fila.unidad_id);
    const ars = Number(fila.total_ars ?? 0);
    const n = Number(fila.cantidad) || 0;
    const tot = Number(fila.total) || 0;
    if (fila.rubro === 'cobro') {
      r.cobradoArs += ars; r.cobradoCantidad += n;
      if (fila.moneda === 'USD') r.cobradoUsd += tot;
      const e = r.porForma.find((x) => x.forma === fila.clave);
      if (e) { e.cantidad += n; e.ars += ars; } else r.porForma.push({ forma: fila.clave, cantidad: n, ars });
    } else if (fila.rubro === 'recibo') r.recibos += n;
    else if (fila.rubro === 'pendiente') { r.pendientes.cantidad += n; r.pendientes.ars += ars; }
    else if (fila.rubro === 'retencion') {
      r.retencionesArs += ars;
      const e = r.retenciones.find((x) => x.tipo === fila.clave);
      if (e) { e.cantidad += n; e.ars += ars; } else r.retenciones.push({ tipo: fila.clave, cantidad: n, ars });
    } else if (fila.rubro === 'salida') {
      let e = r.salidas.find((x) => x.concepto === fila.clave);
      if (!e) { e = { concepto: fila.clave, ars: 0, usd: 0 }; r.salidas.push(e); }
      if (fila.moneda === 'USD') { e.usd += tot; r.salidasUsd += tot; } else { e.ars += tot; r.salidasArs += tot; }
    }
  }
  for (const r of por.values()) {
    r.porForma.sort((a, b) => b.ars - a.ars);
    r.retenciones.sort((a, b) => b.ars - a.ars);
  }
  return por;
}

/** Igual que GET /api/v1/resumen: { desde, hasta, empresas: [...] }. */
export function vistaResumen(filas = [], unidades = [], { desde, hasta } = {}) {
  const byId = new Map(unidades.map((u) => [u.id, u]));
  const empresas = [...armarResumen(filas).entries()].map(([id, r]) => {
    const u = byId.get(id);
    return {
      empresa: u?.codigo ?? (id === 'sin' ? null : id),
      nombre: u?.nombre ?? null,
      tercero: u?.tipo === 'tercero',
      cobrado: { ars: r.cobradoArs, usd: r.cobradoUsd, cantidad: r.cobradoCantidad },
      por_forma_de_pago: r.porForma,
      recibos_emitidos: r.recibos,
      pendientes: r.pendientes,
      retenciones: { ars: r.retencionesArs, detalle: r.retenciones },
      salidas: { ars: r.salidasArs, usd: r.salidasUsd, detalle: r.salidas },
    };
  });
  return { desde, hasta, empresas };
}

/** Igual que GET /api/v1/cheques. */
export function vistaCheques(rows = [], hoy) {
  const cheques = rows.map((c) => {
    const pago = uno(c.pago);
    const dias = c.estado === 'en_cartera' ? diasHasta(c.fecha_pago, hoy) : null;
    return {
      id: c.id, numero: c.nro, banco: c.banco, electronico: c.es_electronico,
      importe: Number(c.importe), moneda: 'ARS',
      fecha_emision: c.fecha_emision, fecha_pago: c.fecha_pago,
      estado: c.estado, estado_fecha: c.estado_fecha, endosado_a: c.endosado_a, librador: c.librador_nombre,
      empresa: uno(pago?.unidad)?.codigo ?? null, cliente: uno(pago?.cliente)?.razon_social ?? null,
      dias_para_cobro: dias,
      alerta: dias === null ? null : dias < 0 ? 'vencido' : dias <= 3 ? 'vence_pronto' : null,
    };
  });
  return { total: cheques.length, cheques };
}

/** Igual que GET /api/v1/cajas (saldo = saldo inicial + movimientos, de la vista saldos_cajas). */
export function vistaCajas(cajas = [], saldos = [], unidades = []) {
  const porId = new Map(saldos.map((s) => [s.caja_id, s]));
  const cod = new Map(unidades.map((u) => [u.id, u.codigo]));
  return {
    cajas: cajas.map((c) => {
      const s = porId.get(c.id);
      return {
        id: c.id, nombre: c.nombre, tipo: c.tipo, moneda: c.moneda,
        empresa: c.unidad_id ? cod.get(c.unidad_id) ?? null : null,
        saldo: r2(s?.saldo ?? c.saldo_inicial), movimientos: Number(s?.movimientos ?? 0), ultimo_movimiento: s?.ultimo_movimiento ?? null,
      };
    }),
  };
}

/** Igual que GET /api/v1/pagos (CBU enmascarado). */
export function vistaPagos(rows = [], { page = 1, pageSize = 25, total = 0 } = {}) {
  return {
    page, pageSize, total,
    pagos: rows.map((x) => {
      const cuenta = uno(x.cuenta);
      return {
        id: x.id, estado: x.estado, tipo: x.tipo, cobranza_id: x.cobranza_id ?? null,
        importe: Number(x.importe), moneda: x.moneda, importe_ars: x.importe_ars == null ? null : Number(x.importe_ars),
        fecha_operacion: x.fecha_operacion, referencia: x.referencia,
        cuenta_destino: cuenta ? { banco: cuenta.banco, cbu: enmascarar(cuenta.cbu) } : null,
        empresa: uno(x.unidad)?.codigo ?? null,
        cliente: uno(x.cliente)?.razon_social ?? null,
        cheques: (x.cheques || []).map((c) => ({ nro: c.nro, es_electronico: c.es_electronico })),
      };
    }),
  };
}

const fail = (error) => { if (error) throw Object.assign(new Error(error.message || String(error)), { code: error.code || '' }); };

/** Lee una vista con la sesión de la persona. supabase = cliente de la app (con .schema()). */
export async function loadRecibosView(supabase, view, params = {}, hoy) {
  if (typeof supabase?.schema !== 'function') throw Object.assign(new Error('Sin conexión a la base.'), { code: 'sin_base' });
  const { data: puede, error: errPuede } = await supabase.rpc('recibos_puede');
  if (!errPuede && puede === false) throw Object.assign(new Error('Tu usuario no tiene permiso para ver Recibos.'), { code: 'sin_permiso' });
  const db = supabase.schema('recibos');
  const unidades = async (cols = 'id,codigo,nombre,tipo') => { const { data, error } = await db.from('unidades_negocio').select(cols); fail(error); return data || []; };
  if (view === 'resumen') {
    const desde = DATE.test(params.desde || '') ? params.desde : `${hoy.slice(0, 7)}-01`;
    const hasta = DATE.test(params.hasta || '') ? params.hasta : hoy;
    const [{ data, error }, us] = await Promise.all([db.rpc('resumen_empresas', { p_desde: desde, p_hasta: hasta }), unidades()]);
    fail(error);
    return vistaResumen(data || [], us, { desde, hasta });
  }
  if (view === 'cheques') {
    let query = db.from('cheques')
      .select('id,nro,banco,es_electronico,importe,fecha_emision,fecha_pago,estado,estado_fecha,endosado_a,librador_nombre,pago:pagos!inner(estado,cliente:clientes(razon_social),unidad:unidades_negocio!pagos_unidad_id_fkey(codigo))')
      .neq('pago.estado', 'descartado').order('fecha_pago', { ascending: true, nullsFirst: false }).limit(1000);
    if (params.estado) query = query.eq('estado', params.estado);
    const { data, error } = await query;
    fail(error);
    return vistaCheques(data || [], hoy);
  }
  if (view === 'cajas') {
    const [cajas, saldos, us] = await Promise.all([
      db.from('cajas').select('id,nombre,tipo,moneda,unidad_id,saldo_inicial,activa').eq('activa', true).order('orden').order('nombre'),
      db.from('saldos_cajas').select('caja_id,saldo,movimientos,ultimo_movimiento'),
      unidades('id,codigo'),
    ]);
    fail(cajas.error); fail(saldos.error);
    return vistaCajas(cajas.data || [], saldos.data || [], us);
  }
  if (view === 'pagos') {
    const page = Math.max(1, Number(params.page) || 1);
    const pageSize = Math.min(50, Math.max(1, Number(params.pageSize) || 25));
    let query = db.from('pagos')
      .select('id,estado,tipo,importe,moneda,importe_ars,fecha_operacion,referencia,cobranza_id,cuenta:cuentas_bancarias(banco,cbu),unidad:unidades_negocio!pagos_unidad_id_fkey(codigo),cliente:clientes(razon_social),cheques(nro,es_electronico)', { count: 'exact' })
      .neq('estado', 'descartado').order('fecha_operacion', { ascending: false }).order('id').range((page - 1) * pageSize, page * pageSize - 1);
    // «pendiente» no es un estado de la base: son los que todavía no se confirmaron (recibido, extraído, sugerido).
    if (params.estado === 'pendiente') query = query.in('estado', PENDIENTES);
    else if (params.estado) query = query.eq('estado', params.estado);
    // Forma de pago: «cheque» (físico) y «echeq» van separados.
    if (/^[a-z_]{2,20}$/.test(params.tipo || '')) query = query.eq('tipo', params.tipo);
    if (DATE.test(params.desde || '')) query = query.gte('fecha_operacion', params.desde);
    if (DATE.test(params.hasta || '')) query = query.lte('fecha_operacion', params.hasta);
    const { data, error, count } = await query;
    fail(error);
    return vistaPagos(data || [], { page, pageSize, total: count ?? 0 });
  }
  throw Object.assign(new Error('Vista desconocida.'), { code: 'vista' });
}
