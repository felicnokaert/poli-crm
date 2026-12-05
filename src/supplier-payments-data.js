// Pagos a proveedores (5/12): lectura y escritura con la sesión de la persona. db = supabase.schema('recibos');
// client = supabase (órdenes de compra y archivos). La RLS decide quién puede (recibos_puede / is_poliplast_oficina).
// Siempre try/await sobre las consultas (nunca .catch sobre el builder). Nada se escribe en Contabilium.
import { fail, faltaMigracion } from "./cobros-data.mjs";
import { ordenPagada, pagoProveedorDesde, problemaComprobante, rutaComprobante } from "./supplier-payments.mjs";

export const BUCKET = "recibos-comprobantes";
export const MIGRACION = "20261205_pagos_proveedor_ordenes.sql";
const FALTA = `Falta aplicar la migración ${MIGRACION} en Supabase: todavía no se pueden guardar pagos a proveedores.`;
const newId = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `${Date.now().toString(16).padStart(8, "0").slice(-8)}-0000-4000-8000-${Math.random().toString(16).slice(2, 14).padEnd(12, "0")}`);
const COLUMNAS = "id,numero,fecha,proveedor,unidad_id,moneda,importe_bruto,retenciones,neto,referencia,detalle,anulada,anulada_at,created_at";
const NUEVAS = ",forma,caja_id,cheque_nro,cheque_banco,cheque_fecha_cobro,comprobante_path,comprobante_nombre,ordenes";

/** Pagos de un mes (por fecha de pago) + los cheques propios que todavía no se cobraron. ready=false sin la migración. */
export async function listarPagosProveedor(db, mes, hoy) {
  const desde = `${mes}-01`;
  const [y, m] = mes.split("-").map(Number);
  const hasta = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  let res = await db.from("pagos_proveedor").select(COLUMNAS + NUEVAS).gte("fecha", desde).lte("fecha", hasta).order("fecha", { ascending: false }).order("numero", { ascending: false }).limit(500);
  if (res.error && faltaMigracion(res.error)) {
    res = await db.from("pagos_proveedor").select(COLUMNAS).gte("fecha", desde).lte("fecha", hasta).order("fecha", { ascending: false }).limit(500);
    fail(res.error);
    return { ready: false, pagos: res.data || [], pendientes: [] };
  }
  fail(res.error);
  const pend = await db.from("pagos_proveedor").select(COLUMNAS + NUEVAS).eq("anulada", false).gt("cheque_fecha_cobro", hoy).order("cheque_fecha_cobro").limit(300);
  return { ready: true, pagos: res.data || [], pendientes: pend.error ? [] : pend.data || [] };
}

/** Órdenes de compra sin pagar (para elegir cuáles cancela el pago). Sin permiso o sin conexión: lista vacía. */
export async function listarOrdenesSinPagar(client) {
  try {
    const { data, error } = await client.from("purchase_orders").select("id,number,supplier,status,currency,paid,is_test,ordered_at,created_at,invoice_ref,company").eq("paid", false).order("created_at", { ascending: false }).limit(1000);
    return error ? [] : data || [];
  } catch { return []; }
}

async function siguienteNumero(db) {
  const { data, error } = await db.from("pagos_proveedor").select("numero").order("numero", { ascending: false }).limit(1);
  fail(error);
  return (Number(data?.[0]?.numero) || 0) + 1;
}

/**
 * Registra el pago: 1) el pago, 2) el comprobante (si hay), 3) la salida de caja (en la fecha de cobro si es cheque
 * propio), 4) marca las órdenes como pagadas con referencia. Si falla la salida de caja, se borra el pago (no queda a medias).
 * Devuelve { ok, aviso, avisos, numero }.
 */
export async function registrarPagoProveedor({ db, client, form, file = null, cajas = [], orders = [], user = null }) {
  const problema = problemaComprobante(file);
  if (problema) return { ok: false, aviso: problema };
  const id = newId();
  let numero = await siguienteNumero(db);
  let armado = pagoProveedorDesde(form, { cajas, orders, numero, id, userId: user?.id || null });
  if (armado.error) return { ok: false, aviso: armado.error };
  let ins = await db.from("pagos_proveedor").insert(armado.pago);
  if (ins.error?.code === "23505") { // otro cargó un pago al mismo tiempo: se toma el número siguiente
    numero = await siguienteNumero(db);
    armado = pagoProveedorDesde(form, { cajas, orders, numero, id, userId: user?.id || null });
    ins = await db.from("pagos_proveedor").insert(armado.pago);
  }
  if (ins.error) { if (faltaMigracion(ins.error)) return { ok: false, aviso: FALTA }; fail(ins.error); }
  const avisos = [...(armado.avisos || [])];
  const mov = await db.from("movimientos_caja").insert(armado.mov);
  if (mov.error) {
    try { await db.from("pagos_proveedor").delete().eq("id", id); } catch { /* si no se puede borrar, queda para anular a mano */ }
    fail(mov.error);
  }
  if (file && client?.storage) {
    const path = rutaComprobante(armado.pago.fecha, id, file.name);
    try {
      const up = await client.storage.from(BUCKET).upload(path, file, { contentType: file.type || undefined, upsert: false });
      if (up.error) avisos.push(`El pago quedó, pero el comprobante no se pudo subir (${up.error.message}). Adjuntalo de nuevo desde la lista.`);
      else await db.from("pagos_proveedor").update({ comprobante_path: path, comprobante_nombre: String(file.name || "").slice(0, 160) }).eq("id", id);
    } catch (error) { avisos.push(`El pago quedó, pero el comprobante no se pudo subir (${error?.message || error}).`); }
  }
  if (armado.ordenes.length) {
    const marca = await marcarOrdenes(client, armado.ordenes, ordenPagada(armado.pago, armado.referencia), { numero, referencia: armado.referencia });
    if (marca) avisos.push(marca);
  }
  return { ok: true, numero, avisos };
}

/** Marca las órdenes pagadas (solo las que siguen sin pagar) y deja constancia en su historial. Devuelve un aviso o ''. */
async function marcarOrdenes(client, ids, cambios, detalle) {
  try {
    let up = await client.from("purchase_orders").update({ ...cambios, updated_at: new Date().toISOString() }).in("id", ids).eq("paid", false).select("id");
    if (up.error && faltaMigracion(up.error)) {
      const { pago_proveedor_id: _omit, ...sinId } = cambios; // eslint-disable-line no-unused-vars
      up = await client.from("purchase_orders").update({ ...sinId, updated_at: new Date().toISOString() }).in("id", ids).eq("paid", false).select("id");
    }
    if (up.error) return `El pago quedó, pero no se pudieron marcar las órdenes como pagadas (${up.error.message}).`;
    const hechas = (up.data || []).map((row) => row.id);
    if (hechas.length) {
      try { await client.from("purchase_order_events").insert(hechas.map((orderId) => ({ order_id: orderId, kind: "pagada", detail: { pago: detalle.numero, referencia: detalle.referencia } }))); } catch { /* el historial no frena */ }
    }
    return hechas.length < ids.length ? "Alguna orden ya figuraba pagada: no se tocó." : "";
  } catch (error) { return `El pago quedó, pero no se pudieron marcar las órdenes (${error?.message || error}).`; }
}

/** Sube (o cambia) el comprobante de un pago ya cargado. */
export async function adjuntarComprobante({ db, client, pago, file }) {
  const problema = problemaComprobante(file);
  if (!file) return { ok: false, aviso: "Elegí el archivo." };
  if (problema) return { ok: false, aviso: problema };
  const path = rutaComprobante(pago.fecha, pago.id, file.name);
  const up = await client.storage.from(BUCKET).upload(path, file, { contentType: file.type || undefined, upsert: true });
  fail(up.error);
  const res = await db.from("pagos_proveedor").update({ comprobante_path: path, comprobante_nombre: String(file.name || "").slice(0, 160) }).eq("id", pago.id);
  if (res.error && faltaMigracion(res.error)) return { ok: false, aviso: FALTA };
  fail(res.error);
  return { ok: true };
}

/** Link firmado (10 min) para ver el comprobante. */
export async function linkComprobante(client, path) {
  const { data, error } = await client.storage.from(BUCKET).createSignedUrl(path, 600);
  fail(error);
  return data?.signedUrl || "";
}

/** Anula el pago: lo marca anulado, borra su salida de caja y vuelve las órdenes a «sin pagar». */
export async function anularPagoProveedor({ db, client, pago }) {
  if (!pago?.id || pago.anulada) return { ok: false, aviso: "Ese pago ya está anulado." };
  fail((await db.from("pagos_proveedor").update({ anulada: true, anulada_at: new Date().toISOString() }).eq("id", pago.id)).error);
  fail((await db.from("movimientos_caja").delete().eq("pago_proveedor_id", pago.id)).error);
  const avisos = [];
  const ids = Array.isArray(pago.ordenes) ? pago.ordenes : [];
  if (ids.length) {
    try {
      const up = await client.from("purchase_orders").update({ paid: false, paid_at: null, payment_ref: "", pago_proveedor_id: null, updated_at: new Date().toISOString() }).in("id", ids).eq("pago_proveedor_id", pago.id);
      if (up.error) avisos.push(`No se pudieron volver las órdenes a «sin pagar» (${up.error.message}): cambialo en Compras.`);
      else { try { await client.from("purchase_order_events").insert(ids.map((orderId) => ({ order_id: orderId, kind: "pago-anulado", detail: { pago: pago.numero } }))); } catch { /* el historial no frena */ } }
    } catch (error) { avisos.push(`No se pudieron volver las órdenes a «sin pagar» (${error?.message || error}).`); }
  }
  return { ok: true, avisos };
}
