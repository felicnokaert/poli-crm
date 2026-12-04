// Entregas parciales (30/11, Felipe): lo que el cliente PAGÓ (factura) contra lo que SE LLEVÓ (remito de Entregas).
// Módulo Entregas (Felipe 30/11). Lo que mueve stock: facturas y notas de crédito, incluidas COT y NCT. El remito lo sube el comercial
// en Entregas y se cruza por cliente (CUIT o razón social), punto de venta, producto (SKU) y cantidad. La app sugiere; una persona de
// Ventas / Administración confirma. Expedición la ve en solo lectura y copia el aviso para el comercial.
// Alertas: remito sin factura · factura con mercadería pendiente (parcial).
// Lógica en src/entregas-parciales.mjs; lo confirmado se guarda en entregas_compensaciones.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Pager, usePaged } from "./Pager.jsx";
import { cerrarSolos, clientesParaInicio, DIAS_CIERRE_SOLO, nombreDeMail, vendedoresDeCliente, vendedorInicial, misClavesVendedor, clienteDelVendedor, opcionesVendedor, etiquetaVendedor, VENDEDOR_TODOS, VENDEDOR_MIOS, conciliar, vinculosSugeridos, porRemito, vinculosDelRemito, planAsociacion, motivoSinConfirmar, DESDE_PARCIALES, resumenCliente, vinculosRetiro, historialCliente, puedeVerMontos } from "./entregas-parciales.mjs";
import { useConfirm } from "./ConfirmDialog.jsx";

const shortDate = (iso) => (iso ? `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}` : "—");
const qty = (n) => Number(n || 0).toLocaleString("es-AR", { maximumFractionDigits: 2 });
const ESTADO_F = { "cerrada-sola": [`Cerrada sola (más de ${DIAS_CIERRE_SOLO} días)`, ""], compensada: ["Compensada", "ok"], "por-confirmar": ["Por confirmar", "warn"], parcial: ["Retiró una parte", "warn"], pendiente: ["Pendiente de retirar", "danger"] };
const ESTADO_R = { "cerrado-solo": [`Cerrado solo (más de ${DIAS_CIERRE_SOLO} días)`, ""], compensado: ["Compensado", "ok"], "por-confirmar": ["Por confirmar", "warn"], "sin-factura": ["Sin factura", "danger"] };
const DESDE_DEFAULT = DESDE_PARCIALES; // 30/11 noche (Felipe): arranca en 0 desde el 01/11; lo de atrás ya está
const NO_CUENTA = ["cancelado", "anulado", "borrador"];

const ULTIMOS = new Map();
const CLAVE_VENDEDOR = "poliplast-parciales-vendedor"; // 04/12: el filtro de vendedor se recuerda en este navegador
const leerGuardado = () => { try { return window.localStorage.getItem(CLAVE_VENDEDOR) || ""; } catch { return ""; } };
const guardarElegido = (v) => { try { window.localStorage.setItem(CLAVE_VENDEDOR, v); } catch { /* sin almacenamiento */ } }; // desde → últimos datos leídos (memoria de esta sesión)

async function leerTodo(query, size = 1000, max = 20000) {
  const out = [];
  for (let from = 0; from < max; from += size) {
    const { data, error } = await query().range(from, from + size - 1);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < size) break;
  }
  return out;
}

// 02/12 (Felipe: «Entregas parciales tarda mucho»): las tandas se piden de a 6 a la vez (antes una detrás de otra).
async function enTandas(list, size, job, parallel = 6) {
  const chunks = [];
  for (let i = 0; i < list.length; i += size) chunks.push(list.slice(i, i + size));
  const out = [];
  for (let i = 0; i < chunks.length; i += parallel) out.push(...(await Promise.all(chunks.slice(i, i + parallel).map(job))).flat());
  return out;
}

// Arma las facturas (con sus renglones y el CUIT del cliente) a partir de filas de contabilium_comprobantes.
export async function armarFacturas(supabase, comps, vendedores = {}) {
  const clienteIds = [...new Set(comps.map((c) => c.cliente_id).filter(Boolean))];
  const [items, clientes] = await Promise.all([
    enTandas(comps.map((c) => c.id), 150, async (ids) => {
      const { data, error } = await supabase.from("contabilium_items").select("company,comprobante_id,codigo,nombre,cantidad,signo,canal,neto_usd").in("comprobante_id", ids);
      if (error) throw error;
      return data || [];
    }),
    enTandas(clienteIds, 200, async (ids) => {
      const { data } = await supabase.from("contabilium_clientes").select("company,id,cuit,razon_social").in("id", ids);
      return data || [];
    }),
  ]);
  const cuitDe = new Map(clientes.map((c) => [`${c.company}|${c.id}`, c.cuit || ""]));
  const porComp = new Map();
  items.filter((it) => (it.canal || "directo") === "directo").forEach((it) => {
    const k = `${it.company}|${it.comprobante_id}`;
    if (!porComp.has(k)) porComp.set(k, []);
    porComp.get(k).push({ sku: it.codigo, nombre: it.nombre, cantidad: Number(it.cantidad || 0) * (it.signo || 1), usd: Math.abs(Number(it.neto_usd || 0)) });
  });
  return comps.map((c) => ({ id: `${c.company}|${c.id}`, company: c.company, numero: `${c.tipo} ${c.numero}`, fecha: c.fecha, tipo: c.tipo, cliente: c.cliente, cuit: cuitDe.get(`${c.company}|${c.cliente_id}`) || "", clienteId: c.cliente_id ?? "", vendedorId: String(c.vendedor ?? ""), vendedor: nombreVendedor(c.vendedor, vendedores), lineas: porComp.get(`${c.company}|${c.id}`) || [] }))
    .filter((f) => (f.cuit || f.cliente) && f.lineas.length);
}

// 02/12 (Felipe): el VENDEDOR de cada factura y remito, para que él haga la compensación.
// Factura: número de Contabilium (raw.IDVendedor) → nombre cargado en crm_system_status contabilium-vendedores.
// Remito: el mail de quien lo subió a Entregas → nombre (felipe@… → Felipe).
async function nombresVendedores(supabase) {
  try {
    const { data } = await supabase.from("crm_system_status").select("detail").eq("key", "contabilium-vendedores").maybeSingle();
    return { names: data?.detail?.names || {}, emails: data?.detail?.emails || {} };
  } catch { return { names: {}, emails: {} }; }
}
// 04/12: vendedor/es de cada cliente cargados en su ficha (cliente_vendedores). Sin la tabla o sin permiso: vacío.
async function vendedoresPorCliente(supabase) {
  try {
    const rows = await leerTodo(() => supabase.from("cliente_vendedores").select("cliente_key,vendedor").order("cliente_key"));
    const m = new Map();
    rows.forEach((r) => { if (!r.vendedor) return; if (!m.has(r.cliente_key)) m.set(r.cliente_key, []); m.get(r.cliente_key).push(String(r.vendedor)); });
    return m;
  } catch { return new Map(); }
}
export function nombreVendedor(id, nombres = {}) {
  const k = String(id ?? "").trim();
  if (!k || k === "0") return "";
  return nombres[k] || `Vendedor ${k}`;
}
export { nombreDeMail };

async function cargar(supabase, desde) {
  let guardar = true;
  // lo que no depende de nada se pide a la vez: vínculos, comprobantes y remitos
  const [vinculos, comps, pedidos] = await Promise.all([
    (async () => { try { const { data, error } = await supabase.from("entregas_compensaciones").select("*"); if (error) throw error; return data || []; } catch { guardar = false; return []; } })(),
    leerTodo(() => supabase.from("contabilium_comprobantes").select("id,company,numero,fecha,tipo,cliente,cliente_id,vendedor").gte("fecha", desde).or("tipo.like.FC*,tipo.like.NC*,tipo.eq.COT").order("fecha")),
    leerTodo(() => supabase.from("entregas_pedidos").select("id,codigo,n_remito,fecha_remito,cliente,cuit,estado,items,deposito_salida,vendedor_email").gte("fecha_remito", desde).order("fecha_remito")),
  ]);
  // 01/12 (Felipe, caso Lacus Latina): una factura vieja (antes del «desde») asociada a mano a un remito también entra
  const tengo = new Set(comps.map((c) => `${c.company}|${c.id}`));
  const viejas = [...new Set(vinculos.map((v) => v.factura_id).filter((id) => id && !tengo.has(id)))];
  const sueltas = await Promise.all(viejas.map(async (key) => {
    const [company, id] = String(key).split("|");
    const { data } = await supabase.from("contabilium_comprobantes").select("id,company,numero,fecha,tipo,cliente,cliente_id,vendedor").eq("company", company).eq("id", id).maybeSingle();
    return data;
  }));
  comps.push(...sueltas.filter(Boolean));
  const [dir, porCliente] = await Promise.all([nombresVendedores(supabase), vendedoresPorCliente(supabase)]);
  const facturas = await armarFacturas(supabase, comps, dir.names);
  // cuenta todo remito SUBIDO a Entregas (no solo los despachados): desde que se carga, se compensa
  const remitos = pedidos.filter((p) => !NO_CUENTA.includes(p.estado) && Array.isArray(p.items) && p.items.length).map((p) => ({ id: p.id, numero: p.n_remito || `#${p.codigo}`, fecha: p.fecha_remito, cliente: p.cliente, cuit: p.cuit, deposito: p.deposito_salida || "", codigo: p.codigo, vendedor: p.vendedor_email || "", vendedorNombre: nombreDeMail(p.vendedor_email), estado: p.estado, items: p.items }));
  return { facturas, remitos, vinculos, guardar, dir, porCliente };
}

/** Para Inicio (02/12): clientes con pendiente de hace más de 30 días (semáforo rojo), el más viejo primero. Sin montos.
 *  4/12: por comercial (clientesParaInicio): todos = administradores y gerencia; el resto, solo sus clientes. */
export async function pendientesViejos(supabase, { email = "", todos = true } = {}) {
  const datos = await cargar(supabase, DESDE_DEFAULT);
  const res = cerrarSolos(conciliar({ facturas: datos.facturas, remitos: datos.remitos, vinculos: datos.vinculos.filter((v) => v.factura_id) }));
  return clientesParaInicio(res.clientes, { email, todos, dir: datos.dir, porCliente: datos.porCliente }).map((c) => ({ cliente: c.cliente || c.cuit, ...resumenCliente(c) })).filter((x) => x.semaforo === "rojo").sort((a, b) => b.diasPendiente - a.diasPendiente).map((x) => ({ cliente: x.cliente, dias: x.diasPendiente, pendiente: x.pendiente }));
}

/** Facturas (y COT) de un cliente, de cualquier fecha, para «Asociar factura» a un remito. */
export async function facturasDelCliente(supabase, cliente) {
  let rows = [];
  if (cliente.cuit) {
    const { data: fichas } = await supabase.from("contabilium_clientes").select("company,id").eq("cuit", cliente.cuit).limit(20);
    for (const f of fichas || []) {
      const { data } = await supabase.from("contabilium_comprobantes").select("id,company,numero,fecha,tipo,cliente,cliente_id,total").eq("company", f.company).eq("cliente_id", f.id).or("tipo.like.FC*,tipo.eq.COT").order("fecha", { ascending: false }).limit(25);
      rows.push(...(data || []));
    }
  }
  if (!rows.length && cliente.cliente) {
    const nombre = String(cliente.cliente).replace(/[^\p{L}\p{N} ]/gu, " ").trim().split(/\s+/).slice(0, 2).join("%");
    const { data } = await supabase.from("contabilium_comprobantes").select("id,company,numero,fecha,tipo,cliente,cliente_id,total").ilike("cliente", `%${nombre}%`).or("tipo.like.FC*,tipo.eq.COT").order("fecha", { ascending: false }).limit(25);
    rows = data || [];
  }
  return rows.sort((a, b) => String(b.fecha).localeCompare(String(a.fecha))).slice(0, 25);
}

/** Texto para mandarle al comercial (o al cliente) por WhatsApp: qué falta retirar y qué se llevó sin factura. */
export function avisoComercial(c, sinFacturaOk = new Set()) {
  const out = [`${c.cliente || c.cuit}${c.cuit ? ` (CUIT ${c.cuit})` : ""}`];
  c.facturas.filter((f) => f.pendiente > 0).forEach((f) => {
    out.push(`• ${f.numero} del ${shortDate(f.fecha)}: falta retirar ${f.lineas.filter((l) => l.pendiente > 0).map((l) => `${qty(l.pendiente)} ${l.sku}`).join(", ")}`);
  });
  c.remitos.filter((r) => r.estado === "sin-factura" && !sinFacturaOk.has(r.id)).forEach((r) => {
    out.push(`• Remito ${r.numero} del ${shortDate(r.fecha)}: se llevó sin factura ${r.lineas.filter((l) => l.sinFactura > 0).map((l) => `${qty(l.sinFactura)} ${l.sku || l.texto}`).join(", ")}`);
  });
  return out.length > 1 ? out.join("\n") : "";
}

// 02/12 (Felipe): una factura con pendiente se gestiona en Entregas: lo dice y lleva al pedido (si ya hay uno asociado).
export function pedidosDeFactura(facturaId, vinculos = [], remitos = []) {
  const ids = new Set(vinculos.filter((v) => v.factura_id === facturaId && v.remito_id).map((v) => v.remito_id));
  return remitos.filter((r) => ids.has(r.id) && r.codigo != null);
}
function EnEntregas({ factura, vinculos, remitos }) {
  if (!(factura.pendiente > 0)) return null;
  const peds = pedidosDeFactura(factura.id, vinculos, remitos);
  return (
    <p className="small ep-en-entregas">📦 Lo pendiente se gestiona en <strong>Entregas</strong>
      {peds.length ? <> · {peds.map((p, i) => <span key={p.id}>{i ? ", " : ""}<a href={`#/p/${p.codigo}`}>Ver pedido {p.numero}</a></span>)}</> : <span className="muted"> · todavía sin pedido: se arma al hacer el remito</span>}
    </p>
  );
}

const usd = (n) => `USD ${Number(n || 0).toLocaleString("es-AR", { maximumFractionDigits: 0 })}`;
const SEMAFORO = { verde: ["🟢", "Menos de 15 días"], amarillo: ["🟡", "15 a 30 días"], rojo: ["🔴", "Más de 30 días"] };

// 02/12 (Felipe): «Se llevó todo / parte» desde la factura (sin remito: no mueve stock, queda para hacer el remito).
function RetiroFactura({ factura, ocupado, onGuardar }) {
  const [parte, setParte] = useState(null);
  const pendientes = factura.lineas.filter((l) => l.pendiente > 0);
  if (!pendientes.length) return null;
  return (
    <div className="ep-retiro">
      {!parte ? (
        <div className="ep-acciones">
          <button type="button" className="secondary" disabled={ocupado} onClick={() => onGuardar(factura, null)}>Se llevó todo</button>
          <button type="button" className="secondary" disabled={ocupado} onClick={() => setParte(Object.fromEntries(pendientes.map((l) => [l.sku, ""])))}>Se llevó parte</button>
        </div>
      ) : (
        <div className="ep-resumen">
          <p className="small">¿Cuánto se llevó de cada producto? (sin remito: no mueve stock, queda marcado para hacer el remito)</p>
          {pendientes.map((l) => (
            <label key={l.sku} className="ep-parte">{l.sku} <span className="muted small">(pendiente {qty(l.pendiente)})</span>
              <input type="number" inputMode="decimal" min="0" max={l.pendiente} value={parte[l.sku]} onChange={(e) => setParte({ ...parte, [l.sku]: e.target.value })} />
            </label>
          ))}
          <div className="ep-acciones"><button type="button" className="primary" disabled={ocupado} onClick={async () => { if (await onGuardar(factura, parte)) setParte(null); }}>Guardar</button><button type="button" className="ghost" onClick={() => setParte(null)}>Cancelar</button></div>
        </div>
      )}
    </div>
  );
}

export default function EntregasParciales({ supabase, soloLectura = false, rol = "", email = "", esAdmin = false }) {
  const confirm = useConfirm();
  const [desde, setDesde] = useState(DESDE_DEFAULT);
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState("");
  const [filtro, setFiltro] = useState("alertas");
  const [texto, setTexto] = useState("");
  const [abierto, setAbierto] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [vendedor, setVendedor] = useState(() => vendedorInicial({ guardado: leerGuardado(), rol, esAdmin }));
  const elegirVendedor = (v) => { setVendedor(v); guardarElegido(v); };
  const [aviso, setAviso] = useState("");
  const [asociar, setAsociar] = useState(null); // { item, lista, cargando, elegida, plan }
  const [confirmando, setConfirmando] = useState(null); // { item, filas }
  const [ultimo, setUltimo] = useState(null); // { ids, texto } para «Deshacer»

  const recargar = useCallback(async () => {
    setError("");
    try { const d = await cargar(supabase, desde); ULTIMOS.set(desde, d); setDatos(d); } catch (e) { setError(`No se pudo leer: ${e.message || e}`); }
  }, [supabase, desde]);
  // 02/12: al volver a entrar se ve al instante lo último leído (en esta sesión) mientras se actualiza
  useEffect(() => { setDatos(ULTIMOS.get(desde) || null); recargar(); }, [recargar, desde]);

  // 02/12 (Felipe): lo de más de 7 días se da por entregado solo (solo en pantalla, no se escribe nada en la base)
  const [verCerrados, setVerCerrados] = useState(false);
  const res = useMemo(() => (datos ? cerrarSolos(conciliar({ facturas: datos.facturas, remitos: datos.remitos, vinculos: datos.vinculos.filter((v) => v.factura_id) })) : null), [datos]);
  const sinFacturaOk = useMemo(() => new Set((datos?.vinculos || []).filter((v) => !v.factura_id).map((v) => v.remito_id)), [datos]);
  // 01/12 (Felipe): por cliente (en negrita) y adentro sus remitos, del más nuevo al más viejo. Simple.
  const remitosDe = useMemo(() => {
    const m = new Map();
    if (res) porRemito(res).filter((x) => verCerrados || x.remito.estado !== "cerrado-solo").forEach((x) => { if (!m.has(x.cliente.clave)) m.set(x.cliente.clave, []); m.get(x.cliente.clave).push(x); });
    return m;
  }, [res, verCerrados]);
  // 04/12 (Felipe): filtro por vendedor (cada uno se ocupa de lo suyo). Las tarjetas de arriba cuentan según el filtro.
  const vendedoresDe = useMemo(() => {
    const cache = new Map();
    const dir = { names: datos?.dir?.names || {}, emails: datos?.dir?.emails || {}, porCliente: datos?.porCliente || new Map() };
    return (c) => { if (!cache.has(c.clave)) cache.set(c.clave, vendedoresDeCliente(c, dir)); return cache.get(c.clave); };
  }, [datos]);
  const mias = useMemo(() => misClavesVendedor(email, { names: datos?.dir?.names || {}, emails: datos?.dir?.emails || {} }), [email, datos]);
  const conAjuste = useMemo(() => (res ? res.clientes.map((c) => ({ ...c, sinFactura: c.remitos.filter((r) => r.estado === "sin-factura" && !sinFacturaOk.has(r.id)).length })) : []), [res, sinFacturaOk]);
  const delVendedor = useMemo(() => conAjuste.filter((c) => clienteDelVendedor(c, vendedor, vendedoresDe, mias)), [conAjuste, vendedor, vendedoresDe, mias]);
  const opciones = useMemo(() => {
    const ops = opcionesVendedor(conAjuste, vendedoresDe, datos?.dir?.names || {});
    if (![VENDEDOR_TODOS, VENDEDOR_MIOS].includes(vendedor) && !ops.some((o) => o.value === vendedor)) ops.push({ value: vendedor, label: etiquetaVendedor(vendedor, datos?.dir?.names || {}), count: 0 });
    return ops;
  }, [conAjuste, vendedoresDe, datos, vendedor]);
  const misPendientes = useMemo(() => conAjuste.filter((c) => c.porConfirmar + c.sinFactura + c.pendiente > 0 && clienteDelVendedor(c, VENDEDOR_MIOS, vendedoresDe, mias)).length, [conAjuste, vendedoresDe, mias]);
  const clientes = useMemo(() => {
    if (!res) return [];
    const palabras = texto.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return delVendedor.filter((c) => {
      if (palabras.length && !palabras.every((p) => `${c.cliente} ${c.cuit} ${c.remitos.map((r) => r.numero).join(" ")}`.toLowerCase().includes(p))) return false;
      // 02/12 (testeo del orquestador): buscando, aparece el cliente aunque esté al día o cerrado solo; con «Ver también
      // los cerrados solos», también los que solo tienen cerrados solos.
      const cerradoSolo = c.facturas.some((f) => f.estado === "cerrada-sola") || c.remitos.some((r) => r.estado === "cerrado-solo");
      if (filtro === "alertas") return palabras.length > 0 || c.porConfirmar + c.sinFactura + c.pendiente > 0 || (verCerrados && cerradoSolo);
      if (filtro === "sin-factura") return c.sinFactura > 0;
      if (filtro === "pendientes") return c.pendiente > 0;
      if (filtro === "por-confirmar") return c.porConfirmar > 0;
      if (filtro === "viejos") return resumenCliente(c).semaforo === "rojo";
      return true;
    }).sort((a, b) => String(b.remitos[b.remitos.length - 1]?.fecha || "").localeCompare(String(a.remitos[a.remitos.length - 1]?.fecha || "")));
  }, [res, delVendedor, texto, filtro, verCerrados]);
  const paged = usePaged(clientes, 20, `${filtro}|${texto}|${desde}|${vendedor}`);
  const totales = useMemo(() => (res ? { viejos: delVendedor.filter((c) => resumenCliente(c).semaforo === "rojo").length, porConfirmar: delVendedor.reduce((s, c) => s + c.porConfirmar, 0), sinFactura: delVendedor.reduce((s, c) => s + c.sinFactura, 0), pendientes: delVendedor.reduce((s, c) => s + c.pendiente, 0) } : null), [res, delVendedor]);

  const guardarFilas = async (filas, cliente) => {
    if (!datos?.guardar) { setAviso("Todavía no se pueden guardar compensaciones."); return false; }
    if (!filas.length) { setAviso("No hay productos en común entre el remito y esa factura."); return false; }
    setOcupado(true); setAviso("");
    const rows = filas.map((f) => ({ ...f, cliente_cuit: cliente.cuit || "", factura_company: String(f.factura_id || "").split("|")[0] || "", factura_numero: f.factura_numero || "" }));
    const { data: hechos, error: e } = await supabase.from("entregas_compensaciones").insert(rows).select("id");
    setOcupado(false);
    if (e) { setAviso(`No se pudo guardar: ${e.message}`); return false; }
    await recargar();
    return (hechos || []).map((h) => h.id);
  };
  const guardarRetiro = async (factura, cantidades) => {
    const cliente = res.clientes.find((c) => c.facturas.some((f) => f.id === factura.id)) || {};
    const filas = vinculosRetiro(factura, cantidades);
    if (!filas.length) { setAviso("Poné cuánto se llevó de al menos un producto."); return false; }
    if (!cantidades) {
      const ok = await confirm({ title: "Se llevó todo", message: `¿El cliente ya se llevó todo lo pendiente de ${factura.numero}? Queda registrado sin remito (no mueve stock): después hay que hacer el remito.`, confirmLabel: "Sí, se llevó todo" });
      if (!ok) return false;
    }
    const ids = await guardarFilas(filas, cliente);
    if (ids) setUltimo({ ids, texto: `${factura.numero}: ${cantidades ? "se llevó una parte" : "se llevó todo"} (sin remito).` });
    return Boolean(ids);
  };
  const deshacerUltimo = async () => {
    if (!ultimo?.ids?.length) return;
    setOcupado(true);
    const { error: e } = await supabase.from("entregas_compensaciones").delete().in("id", ultimo.ids);
    setOcupado(false);
    if (e) setAviso(`No se pudo deshacer: ${e.message}`); else { setUltimo(null); recargar(); }
  };
  const copiarAviso = async (c) => {
    try { await navigator.clipboard.writeText(avisoComercial(c, sinFacturaOk)); setAviso("Aviso copiado: pegalo en WhatsApp."); } catch { setAviso("No se pudo copiar."); }
  };
  // 01/12 (Felipe): todo en dos pasos: primero se ve el resumen, después «Guardar»; y un «Deshacer» corto después.
  const pedirConfirmar = (item) => { setAsociar(null); setConfirmando({ item, filas: item.facturas.flatMap((f) => vinculosDelRemito(f, item.remito.id).map((v) => ({ ...v, factura_numero: f.numero }))) }); };
  const guardarConfirmar = async () => {
    const { item, filas } = confirmando;
    const ids = await guardarFilas(filas, item.cliente);
    if (ids) { setConfirmando(null); setUltimo({ ids, texto: `Remito ${item.remito.numero}: confirmado.` }); }
  };
  const noLlevaFactura = async (r, cliente) => {
    const ok = await confirm({ title: "Remito sin factura", message: `¿El remito ${r.numero} no lleva factura (muestra, cambio, garantía)?`, confirmLabel: "Sí, no lleva factura" });
    if (!ok) return;
    const ids = await guardarFilas([{ factura_id: null, remito_id: r.id, sku: "", cantidad: 0, motivo: "No lleva factura" }], cliente);
    if (ids) setUltimo({ ids, texto: `Remito ${r.numero}: marcado «no lleva factura».` });
  };
  const deshacer = async (factura) => {
    const ids = (datos?.vinculos || []).filter((v) => v.factura_id === factura.id).map((v) => v.id);
    if (!ids.length) return;
    const ok = await confirm({ title: "Deshacer", message: `¿Deshacer lo confirmado en ${factura.numero}?`, confirmLabel: "Deshacer", danger: true });
    if (!ok) return;
    setOcupado(true);
    const { error: e } = await supabase.from("entregas_compensaciones").delete().in("id", ids);
    setOcupado(false);
    if (e) setAviso(`No se pudo deshacer: ${e.message}`); else recargar();
  };
  // «Asociar factura»: lista las facturas del cliente (de cualquier fecha) para elegir a mano
  const abrirAsociar = async (item) => {
    setConfirmando(null);
    setAsociar({ item, lista: [], cargando: true });
    try { setAsociar({ item, lista: await facturasDelCliente(supabase, item.cliente), cargando: false }); }
    catch (e) { setAsociar({ item, lista: [], cargando: false, error: e.message || String(e) }); }
  };
  // tocar una factura solo la SELECCIONA y muestra el resumen; «Guardar asociación» la graba
  const elegirFactura = async (row) => {
    const key = `${row.company}|${row.id}`;
    if (asociar.elegida === key) { setAsociar({ ...asociar, elegida: "", plan: null, factura: null }); return; }
    const [f] = await armarFacturas(supabase, [row]).catch(() => []);
    const remitoOriginal = datos.remitos.find((r) => r.id === asociar.item.remito.id);
    const plan = f ? planAsociacion(remitoOriginal, f, datos.vinculos) : { vinculos: [], resumen: [], motivo: "Esa factura todavía no tiene productos leídos de Contabilium." };
    setAsociar({ ...asociar, elegida: key, plan, factura: f || { numero: `${row.tipo} ${row.numero}` } });
  };
  const guardarAsociacion = async () => {
    const ids = await guardarFilas(asociar.plan.vinculos, asociar.item.cliente);
    if (ids) { setUltimo({ ids, texto: `Remito ${asociar.item.remito.numero} ↔ ${asociar.factura.numero}: guardado.` }); setAsociar(null); }
  };

  const remitoCard = (item) => {
    const { remito: r, cliente: c, facturas } = item;
    const sinFac = r.estado === "sin-factura" && !sinFacturaOk.has(r.id);
    const [label, tone] = sinFacturaOk.has(r.id) ? ["No lleva factura", ""] : ESTADO_R[r.estado];
    const hayParaConfirmar = facturas.some((f) => vinculosDelRemito(f, r.id).length);
    return (
      <div key={r.id} className="ep-remito">
        <div className="ep-doc-head"><span><strong>Remito {r.numero}</strong> · {shortDate(r.fecha)}{r.deposito ? ` · ${r.deposito}` : ""}{r.vendedorNombre ? <> · <span className="ep-vendedor">Vendedor: {r.vendedorNombre}</span></> : null}{r.tercero ? <span className="muted small"> (de terceros: no descuenta stock)</span> : null}</span><span className={`badge ${tone}`}>{label}</span></div>
        <ul className="ep-items">{r.lineas.map((l, i) => <li key={i}>{l.sku ? <strong>{l.sku}</strong> : <span className="muted">{l.texto}</span>} × {qty(l.cantidad)}{l.sinFactura ? <span className="ep-falta"> · {qty(l.sinFactura)} sin factura</span> : null}</li>)}</ul>
        {facturas.map((f) => {
          const [fl, ft] = ESTADO_F[f.estado];
          return (
            <div key={f.id} className="ep-doc">
              <div className="ep-doc-head"><span><strong>{f.numero}</strong> · {shortDate(f.fecha)} · {f.company}{f.vendedor ? <> · <span className="ep-vendedor">Vendedor: {f.vendedor}</span></> : null}</span><span className={`badge ${ft}`}>{fl}</span></div>
              {f.ncIgual?.length ? <p className="form-notice small">Nota de crédito con el mismo producto y cantidad: {f.ncIgual.join(", ")}.</p> : null}
              <table className="ep-tabla"><thead><tr><th>Producto</th><th>Facturado</th><th>Remitido</th><th>Pendiente</th></tr></thead>
                <tbody>{f.lineas.map((l, i) => <tr key={i}><td>{l.sku}<br /><span className="muted small">{l.nombre}</span></td><td>{qty(l.facturado)}</td><td>{qty(l.confirmado + l.sugerido)}{l.sugerido ? <span className="ep-sug"> (sin confirmar)</span> : null}</td><td className={l.pendiente ? "ep-falta" : ""}>{qty(l.pendiente)}</td></tr>)}</tbody></table>
              {!soloLectura && f.confirmado > 0 ? <div className="ep-acciones"><button type="button" className="ghost" disabled={ocupado} onClick={() => deshacer(f)}>Deshacer</button></div> : null}
              <EnEntregas factura={f} vinculos={datos?.vinculos || []} remitos={datos?.remitos || []} />
              {!soloLectura && f.pendiente > 0 ? <RetiroFactura factura={f} ocupado={ocupado} onGuardar={guardarRetiro} /> : null}
            </div>
          );
        })}
        {!soloLectura ? <div className="ep-acciones">
          {hayParaConfirmar ? <button type="button" className="primary" disabled={ocupado} onClick={() => pedirConfirmar(item)}>Confirmar</button> : r.estado !== "compensado" && !sinFacturaOk.has(r.id) ? <span className="muted small ep-motivo">{motivoSinConfirmar(r, facturas)}</span> : null}
          {r.estado !== "compensado" ? <button type="button" className="secondary" disabled={ocupado} onClick={() => abrirAsociar(item)}>Asociar factura</button> : null}
          {sinFac ? <button type="button" className="ghost" disabled={ocupado} onClick={() => noLlevaFactura(r, c)}>No lleva factura</button> : null}
        </div> : null}
        {asociar?.item.remito.id === r.id ? (
          <div className="ep-asociar">
            <div className="ep-doc-head"><strong>Facturas de {c.cliente || c.cuit}</strong><button type="button" className="ghost" onClick={() => setAsociar(null)}>Cerrar</button></div>
            {asociar.cargando ? <p className="muted small">Buscando…</p> : asociar.error ? <p className="form-notice">{asociar.error}</p> : !asociar.lista.length ? <p className="muted small">No encontré facturas de este cliente.</p> : (
              <ul className="ep-lista">{asociar.lista.map((row) => { const key = `${row.company}|${row.id}`; const sel = asociar.elegida === key; return <li key={key}><button type="button" className={`ep-elegir${sel ? " is-selected" : ""}`} aria-pressed={sel} disabled={ocupado} onClick={() => elegirFactura(row)}>{sel ? "✓ " : ""}<strong>{row.tipo} {row.numero}</strong> · {shortDate(row.fecha)}/{String(row.fecha || "").slice(2, 4)} · {row.company}{row.total != null ? ` · $ ${Number(row.total).toLocaleString("es-AR", { maximumFractionDigits: 0 })}` : ""}</button></li>; })}</ul>
            )}
            {asociar.plan ? (
              <div className="ep-resumen">
                {asociar.plan.motivo ? <p className="small ep-motivo">No se puede: {asociar.plan.motivo}</p> : <>
                  <p className="small"><strong>Remito {r.numero} ↔ {asociar.factura.numero}:</strong> {asociar.plan.resumen.map((x) => `${qty(x.cantidad)} ${x.sku} (queda pendiente ${qty(x.quedaPendiente)})`).join(" · ")}</p>
                  <div className="ep-acciones"><button type="button" className="primary" disabled={ocupado} onClick={guardarAsociacion}>Guardar asociación</button><button type="button" className="ghost" onClick={() => setAsociar({ ...asociar, elegida: "", plan: null, factura: null })}>Elegir otra</button></div>
                </>}
              </div>
            ) : null}
          </div>
        ) : null}
        {confirmando?.item.remito.id === r.id ? (
          <div className="ep-resumen">
            <p className="small"><strong>Confirmar remito {r.numero}:</strong> {confirmando.filas.map((v) => `${qty(v.cantidad)} ${v.sku} → ${v.factura_numero}`).join(" · ")}</p>
            <div className="ep-acciones"><button type="button" className="primary" disabled={ocupado} onClick={guardarConfirmar}>Guardar</button><button type="button" className="ghost" onClick={() => setConfirmando(null)}>Cancelar</button></div>
          </div>
        ) : null}
      </div>
    );
  };

  return (
    <section className="panel entregas-parciales">
      <div className="panel-head"><div><span className="eyebrow">Entregas</span><h2>Entregas parciales</h2></div></div>
      {error ? <p className="form-notice">{error}</p> : null}
      {aviso ? <p className="form-notice">{aviso}</p> : null}
      {ultimo ? <p className="form-notice ep-ultimo">{ultimo.texto} <button type="button" className="ghost" disabled={ocupado} onClick={deshacerUltimo}>Deshacer</button> <button type="button" className="ghost" onClick={() => setUltimo(null)}>Listo</button></p> : null}
      {!res ? <p className="muted">Cargando…</p> : <>
        <p className="muted small ep-criterio">Los remitos sin factura y lo «por confirmar» de más de {DIAS_CIERRE_SOLO} días se cierran solos y salen de la lista; lo pagado sin retirar sigue hasta que se lo lleven{res.cerradosSolos ? ` (${res.cerradosSolos} cerrados solos)` : ""}. <label className="ep-ver-cerrados"><input type="checkbox" checked={verCerrados} onChange={(e) => setVerCerrados(e.target.checked)} /> Ver también los cerrados solos</label></p>
        <div className="ep-kpis">
          <button type="button" className={filtro === "por-confirmar" ? "selected" : ""} onClick={() => setFiltro(filtro === "por-confirmar" ? "alertas" : "por-confirmar")}><b>{totales.porConfirmar}</b><span>Por confirmar</span></button>
          <button type="button" className={`mal${filtro === "sin-factura" ? " selected" : ""}`} onClick={() => setFiltro(filtro === "sin-factura" ? "alertas" : "sin-factura")}><b>{totales.sinFactura}</b><span>Sin factura asociada</span></button>
          <button type="button" className={filtro === "pendientes" ? "selected" : ""} onClick={() => setFiltro(filtro === "pendientes" ? "alertas" : "pendientes")}><b>{totales.pendientes}</b><span>Facturas con pendiente</span></button>
          <button type="button" className={`mal${filtro === "viejos" ? " selected" : ""}`} onClick={() => setFiltro(filtro === "viejos" ? "alertas" : "viejos")}><b>{totales.viejos}</b><span>🔴 Pendiente de hace más de 30 días</span></button>
        </div>
        <div className="list-toolbar">
          <label className="search"><Search size={16} /><input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Buscar cliente, CUIT o remito" aria-label="Buscar" /></label>
          <label className="small ep-vendedor-filtro">Vendedor <select value={vendedor} onChange={(e) => elegirVendedor(e.target.value)} aria-label="Vendedor">
            <option value={VENDEDOR_TODOS}>Todos</option>
            <option value={VENDEDOR_MIOS}>Mis clientes ({misPendientes})</option>
            {opciones.map((o) => <option key={o.value} value={o.value}>{o.label} ({o.count})</option>)}
          </select></label>
          <label className="small">Desde <input type="date" value={desde} onChange={(e) => setDesde(e.target.value || DESDE_DEFAULT)} aria-label="Desde" /></label>
        </div>
        {clientes.length === 0 ? <p className="muted">{vendedor === VENDEDOR_TODOS ? "Nada pendiente. 👍" : <>Nada pendiente {vendedor === VENDEDOR_MIOS ? "de tus clientes" : `de ${etiquetaVendedor(vendedor, datos?.dir?.names || {})}`}. 👍 <button type="button" className="ghost" onClick={() => elegirVendedor(VENDEDOR_TODOS)}>Ver todos</button></>}</p> : paged.rows.map((c) => {
          const open = abierto === c.clave || (texto.trim() && clientes.length <= 3);
          const rems = remitosDe.get(c.clave) || [];
          const sueltas = c.facturas.filter((f) => (f.pendiente > 0 || (verCerrados && f.estado === "cerrada-sola")) && !rems.some((x) => x.facturas.some((y) => y.id === f.id)));
          return (
            <div key={c.clave} className={`ep-cliente${open ? " open" : ""}`}>
              <button type="button" className="ep-cliente-head" onClick={() => setAbierto(open ? "" : c.clave)} aria-expanded={open}>
                <span><strong>{c.cliente || c.cuit}</strong>{(() => { const r = resumenCliente(c); const sem = SEMAFORO[r.semaforo]; const montos = puedeVerMontos({ rol, email, esAdmin }, c); return <span className="ep-resumen-cliente small">{sem ? <span title={sem[1]}>{sem[0]} {r.diasPendiente} días · </span> : null}Facturado {qty(r.facturado)} · Entregado {qty(r.entregado)} · <b>Pendiente {qty(r.pendiente)}</b>{montos && r.usd.facturado ? <span className="muted"> ({usd(r.usd.pendiente)} de {usd(r.usd.facturado)})</span> : null}</span>; })()}</span>
                <span className="ep-chips">
                  {c.sinFactura ? <span className="badge danger">{c.sinFactura} sin factura asociada</span> : null}
                  {c.porConfirmar ? <span className="badge warn">{c.porConfirmar} por confirmar</span> : null}
                  {c.pendiente ? <span className="badge">{c.pendiente} con pendiente</span> : null}
                </span>
              </button>
              {open ? (
                <div className="ep-detalle">
                  {rems.map((item) => remitoCard(item))}
                  {sueltas.length ? <>
                    <h4>Facturas con mercadería pendiente</h4>
                    {sueltas.map((f) => <div key={f.id} className="ep-doc"><div className="ep-doc-head"><span><strong>{f.numero}</strong> · {shortDate(f.fecha)}{f.vendedor ? <> · <span className="ep-vendedor">Vendedor: {f.vendedor}</span></> : null}</span><span className="badge danger">Falta {f.lineas.filter((l) => l.pendiente > 0).map((l) => `${qty(l.pendiente)} ${l.sku}`).join(", ")}</span></div><EnEntregas factura={f} vinculos={datos?.vinculos || []} remitos={datos?.remitos || []} />{!soloLectura ? <RetiroFactura factura={f} ocupado={ocupado} onGuardar={guardarRetiro} /> : null}</div>)}
                  </> : null}
                  {(() => { const h = historialCliente(c, datos?.vinculos || []); return h.length ? (
                    <details className="ep-historial"><summary>Historial de entregas ({h.length})</summary>
                      <ul>{h.map((e, i) => <li key={i} className="small"><b>{e.fecha ? `${shortDate(e.fecha)} ${String(e.fecha).slice(11, 16)}` : "—"}</b> · {e.sinRemito ? `sin remito (${e.motivo})` : e.remito ? `remito ${e.remito}` : e.motivo || "—"}{e.factura ? ` · ${e.factura}` : ""}{e.productos.length ? ` · ${e.productos.map((x) => `${qty(x.cantidad)} ${x.sku}`).join(", ")}` : ""}{e.por ? <span className="muted"> · {e.por}</span> : null}</li>)}</ul>
                    </details>) : null; })()}
                  {avisoComercial(c, sinFacturaOk) ? <div className="ep-acciones"><button type="button" className="ghost" onClick={() => copiarAviso(c)}>Copiar aviso para el comercial</button></div> : null}
                </div>
              ) : null}
            </div>
          );
        })}
        <Pager paged={paged} label="clientes" />
      </>}
    </section>
  );
}
