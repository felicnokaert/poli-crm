// 7/12: lecturas y escrituras de MAS TIN → Pedidos y Facturas 0003 (tablas mastin_pedidos y comprobante_vendedor,
// migración 20261207_mastin_pedidos.sql). Nunca escribe en Contabilium: el vendedor asignado queda en la copia.
import { cotSinProductos, numeroComprobante, sinAnuladas } from "./mastin-docs.mjs";

export async function loadPedidos(supabase) {
  const { data, error } = await supabase.from("mastin_pedidos").select("*").order("created_at", { ascending: false }).limit(300);
  if (error) throw error;
  return data || [];
}

// 9/12: entrega_fecha es columna nueva (migración 20261209_mastin_entrega.sql); sin ella, se guarda igual sin la fecha.
const sinColumnaEntrega = (error) => /entrega_fecha/.test(String(error?.message || ""));

export async function guardarPedido(supabase, row) {
  let { data, error } = await supabase.from("mastin_pedidos").insert(row).select("*").single();
  if (error && sinColumnaEntrega(error)) { const { entrega_fecha: _e, ...sin } = row; ({ data, error } = await supabase.from("mastin_pedidos").insert(sin).select("*").single()); }
  if (error) throw error;
  return data;
}

export async function cancelarPedido(supabase, id, motivo = "") {
  const { error } = await supabase.from("mastin_pedidos").update({ estado: "cancelado", cancelado_motivo: motivo, updated_at: new Date().toISOString() }).eq("id", id).in("estado", ["para-facturar", "devuelto"]);
  if (error) throw error;
}

/** 9/12: el comercial le pide a Nicolás que le devuelva el pedido (no cambia el contenido: lo frena la base). */
export async function pedirDevolucion(supabase, id, motivo = "", por = "") {
  const { error } = await supabase.from("mastin_pedidos").update({ devolucion_pedida_at: new Date().toISOString(), devolucion_pedida_por: por, devolucion_motivo: String(motivo || "").slice(0, 200), updated_at: new Date().toISOString() }).eq("id", id).eq("estado", "para-facturar");
  if (error) throw error;
}

/** Pedido devuelto por Nicolás: se edita y vuelve a «para facturar». */
export async function reenviarPedido(supabase, id, row, por = "") {
  const { created_by: _c, ...resto } = row;
  const pedir = (cambios) => supabase.from("mastin_pedidos").update({ ...cambios, estado: "para-facturar", devolucion_pedida_at: null, devolucion_motivo: null, devuelto_at: null, editado_at: new Date().toISOString(), editado_por: por, updated_at: new Date().toISOString() })
    .eq("id", id).eq("estado", "devuelto").select("*").single();
  let { data, error } = await pedir(resto);
  if (error && sinColumnaEntrega(error)) { const { entrega_fecha: _e, ...sin } = resto; ({ data, error } = await pedir(sin)); }
  if (error) throw error;
  return data;
}

const limpio = (t) => String(t || "").replace(/[,()%*]/g, " ").trim();

/** Clientes de Contabilium por nombre o CUIT (los de Poliocho primero), uno por CUIT. */
export async function buscarClientes(supabase, texto) {
  const q = limpio(texto);
  if (q.length < 2) return [];
  const digits = q.replace(/\D/g, "");
  const filtro = digits.length >= 5 ? `cuit.ilike.*${digits}*,razon_social.ilike.*${q}*` : `razon_social.ilike.*${q}*`;
  const { data, error } = await supabase.from("contabilium_clientes").select("company,id,razon_social,cuit,email,ciudad,provincia").or(filtro).limit(40);
  if (error) throw error;
  const rows = (data || []).sort((a, b) => Number(b.company === "POLIOCHO") - Number(a.company === "POLIOCHO"));
  const vistos = new Set();
  const out = [];
  for (const r of rows) {
    const clave = String(r.cuit || "").replace(/\D/g, "") || `${r.company}:${r.id}`;
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    out.push(r);
  }
  return out.slice(0, 12);
}

/** Facturas del punto de venta 0003 (POLIOCHO) de los últimos `dias`, con su vendedor asignado y el pedido unido. */
export async function loadFacturas0003(supabase, dias = 45) {
  const desde = new Date(Date.now() - dias * 86400000).toISOString().slice(0, 10);
  const { data, error } = await supabase.from("contabilium_comprobantes").select("company,id,tipo,numero,fecha,cliente,cliente_id,total,neto,moneda,vendedor")
    .eq("company", "POLIOCHO").like("numero", "0003-%").like("tipo", "FC%").gte("fecha", desde).order("fecha", { ascending: false }).limit(300);
  if (error) throw error;
  const facturas = data || [];
  const ids = facturas.map((f) => f.id);
  if (!ids.length) return { facturas: [], asignados: new Map() };
  const { data: asig } = await supabase.from("comprobante_vendedor").select("company,comprobante_id,vendedor,origen,pedido_id,asignado_por").eq("company", "POLIOCHO").in("comprobante_id", ids);
  return { facturas, asignados: new Map((asig || []).map((a) => [a.comprobante_id, a])) };
}

/**
 * 11/12: todo lo que necesita la pestaña Facturas 0003 para decir qué le falta a cada factura: vendedor (loadFacturas0003),
 * kilos y anuladas por NC (loadFacturasConItems), pedidos y remitos hechos. Si una parte falla, la vista sigue sin ella.
 */
export async function loadFacturasTablero(supabase, dias = 45) {
  const [base, conItems, pedidos, remitos] = await Promise.all([
    loadFacturas0003(supabase, dias),
    loadFacturasConItems(supabase, dias).catch(() => null),
    loadPedidos(supabase).catch(() => []),
    loadRemitosHechos(supabase).catch(() => []),
  ]);
  const items = new Map((conItems || []).map((f) => [String(f.id), f.items]));
  // Anulada = no vino en loadFacturasConItems (que saca las anuladas por NC), dentro de las fechas que esa lista cubre.
  const desde = conItems?.length ? conItems.reduce((m, f) => (String(f.fecha) < m ? String(f.fecha) : m), String(conItems[0].fecha)) : null;
  const anuladas = new Set(desde ? base.facturas.filter((f) => String(f.fecha) >= desde && !items.has(String(f.id))).map((f) => String(f.id)) : []);
  return { facturas: base.facturas.map((f) => ({ ...f, items: items.get(String(f.id)) || [] })), asignados: base.asignados, pedidos, remitos, anuladas };
}

/** Renglones de las facturas (para comparar con el pedido). */
export async function loadRenglones(supabase, ids = []) {
  if (!ids.length) return new Map();
  const { data, error } = await supabase.from("contabilium_items").select("comprobante_id,codigo,nombre,cantidad,signo").eq("company", "POLIOCHO").in("comprobante_id", ids);
  if (error) throw error;
  const por = new Map();
  for (const it of data || []) {
    if (!por.has(it.comprobante_id)) por.set(it.comprobante_id, []);
    por.get(it.comprobante_id).push(it);
  }
  return por;
}

export async function asignarVendedor(supabase, { company = "POLIOCHO", comprobanteId, vendedor, pedidoId = null }) {
  const { error } = await supabase.rpc("mastin_asignar_vendedor", { p_company: company, p_comprobante: comprobanteId, p_vendedor: vendedor, p_pedido: pedidoId });
  if (error) throw error;
}

/** Renglones de las facturas 0003 (POLIOCHO) desde el 1/1/2026: base de la lista de sistemas y tambores (lo más vendido). */
export async function loadVentas0003(supabase, desde = "2026-01-01") {
  const { data: comps, error } = await supabase.from("contabilium_comprobantes").select("id,fecha")
    .eq("company", "POLIOCHO").like("numero", "0003-%").like("tipo", "FC%").gte("fecha", desde).limit(3000);
  if (error) throw error;
  const ids = (comps || []).map((c) => c.id);
  const out = [];
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error: e2 } = await supabase.from("contabilium_items").select("comprobante_id,codigo,nombre,cantidad,fecha")
      .eq("company", "POLIOCHO").in("comprobante_id", ids.slice(i, i + 200));
    if (e2) throw e2;
    out.push(...(data || []));
  }
  return out;
}

/** Vendedor/es cargados en la ficha del cliente (cliente_vendedores), por CUIT. */
export async function loadVendedoresCliente(supabase, cuit = "") {
  const digits = String(cuit || "").replace(/\D/g, "");
  if (digits.length !== 11) return [];
  try {
    const { data } = await supabase.from("cliente_vendedores").select("vendedor,pct").eq("cliente_key", `cuit:${digits}`);
    return (data || []).sort((a, b) => (Number(b.pct) || 0) - (Number(a.pct) || 0)).map((r) => String(r.vendedor));
  } catch { return []; }
}

// ── 9/12 (tarde): configuración de MAS TIN (talonarios, LP armadas y productos editables) y datos de remitos/LP.

/** crm_system_status 'mastin-docs' (talonarios, últimos números, LP armadas) y 'mastin-productos'. */
export async function loadMastinConfig(supabase) {
  try {
    const { data } = await supabase.from("crm_system_status").select("key,detail").in("key", ["mastin-docs", "mastin-productos"]);
    const por = new Map((data || []).map((r) => [r.key, r.detail || {}]));
    return { docs: por.get("mastin-docs") || {}, productos: por.get("mastin-productos") || null };
  } catch { return { docs: {}, productos: null }; }
}

/**
 * Facturas 0003 (POLIOCHO) de los últimos `dias` con sus renglones. 12/12: con { conCot: true } suma las COT 0003 de
 * productos (para remitos: se mueve stock), con número «COT 0003-…»; la LP sigue solo con facturas.
 */
export async function loadFacturasConItems(supabase, dias = 45, { conCot = false } = {}) {
  const desde = new Date(Date.now() - dias * 86400000).toISOString().slice(0, 10);
  let q = supabase.from("contabilium_comprobantes").select("company,id,tipo,numero,fecha,cliente,cliente_id,neto,total,tc")
    .eq("company", "POLIOCHO").like("numero", "0003-%");
  q = conCot ? q.or("tipo.like.FC%,tipo.eq.COT") : q.like("tipo", "FC%");
  const { data: comps, error } = await q.gte("fecha", desde).order("fecha", { ascending: false }).limit(250);
  if (error) throw error;
  // 10/12: sin las facturas anuladas por una NC (refacturaciones: remito 1453 de Inger).
  const { data: ncs } = await supabase.from("contabilium_comprobantes").select("id,neto,asoc:raw->>IdComprobanteAsociado")
    .eq("company", "POLIOCHO").like("numero", "0003-%").like("tipo", "NC%").gte("fecha", desde);
  const facturas = sinAnuladas(comps || [], ncs || []);
  const ids = facturas.map((f) => f.id);
  const items = new Map();
  for (let i = 0; i < ids.length; i += 100) {
    const { data } = await supabase.from("contabilium_items").select("comprobante_id,codigo,nombre,cantidad,neto,signo").eq("company", "POLIOCHO").in("comprobante_id", ids.slice(i, i + 100));
    for (const it of data || []) { const k = String(it.comprobante_id); if (!items.has(k)) items.set(k, []); items.get(k).push(it); }
  }
  const out = facturas.map((f) => ({ ...f, items: items.get(String(f.id)) || [] }));
  return conCot ? out.filter((f) => !cotSinProductos(f)).map((f) => ({ ...f, numero: numeroComprobante(f) })) : out;
}

/** Remitos ya armados (para saber qué pedido o factura ya tiene). Con pedido_id si la base ya tiene la columna. */
export async function loadRemitosHechos(supabase) {
  const cols = "numero,fecha,cliente,sistemas,created_at,estado,fecha_estimada,transporte";
  let res = await supabase.from("mastin_remitos").select(`${cols},pedido_id`).order("created_at", { ascending: false }).limit(500);
  if (res.error && /pedido_id/.test(res.error.message || "")) res = await supabase.from("mastin_remitos").select(cols).order("created_at", { ascending: false }).limit(500);
  if (res.error) throw res.error;
  return res.data || [];
}

/** Guarda el remito armado; si la base todavía no tiene pedido_id, lo guarda sin él (el texto lleva «Pedido #N»). */
export async function insertarRemito(supabase, row) {
  let res = await supabase.from("mastin_remitos").insert(row);
  if (res.error && /pedido_id/.test(res.error.message || "") && row.pedido_id !== undefined) {
    const { pedido_id: _p, ...sin } = row;
    res = await supabase.from("mastin_remitos").insert(sin);
  }
  if (res.error) throw res.error;
}

/** Ficha de Contabilium del cliente: por «EMPRESA:id» del pedido o por el cliente_id de la factura. */
export async function fichaContabilium(supabase, { ficha = "", clienteId = null } = {}) {
  const [company, id] = ficha ? String(ficha).split(":") : ["POLIOCHO", clienteId];
  if (!company || id == null || id === "") return {};
  try {
    const { data } = await supabase.from("contabilium_clientes").select("cuit,ciudad,provincia,telefono,raw,razon_social").eq("company", company).eq("id", id).maybeSingle();
    return data || {};
  } catch { return {}; }
}
