// 7/12: lecturas y escrituras de MAS TIN → Pedidos y Facturas 0003 (tablas mastin_pedidos y comprobante_vendedor,
// migración 20261207_mastin_pedidos.sql). Nunca escribe en Contabilium: el vendedor asignado queda en la copia.

export async function loadPedidos(supabase) {
  const { data, error } = await supabase.from("mastin_pedidos").select("*").order("created_at", { ascending: false }).limit(300);
  if (error) throw error;
  return data || [];
}

export async function guardarPedido(supabase, row) {
  const { data, error } = await supabase.from("mastin_pedidos").insert(row).select("*").single();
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
  const { data, error } = await supabase.from("mastin_pedidos").update({ ...resto, estado: "para-facturar", devolucion_pedida_at: null, devolucion_motivo: null, devuelto_at: null, editado_at: new Date().toISOString(), editado_por: por, updated_at: new Date().toISOString() })
    .eq("id", id).eq("estado", "devuelto").select("*").single();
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
