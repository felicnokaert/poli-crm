// Entregas parciales (30/11, Felipe): lo que el cliente PAGÓ (factura) contra lo que SE LLEVÓ (remito de Entregas).
// Módulo Entregas (Felipe 30/11). Lo que mueve stock: facturas y notas de crédito, incluidas COT y NCT. El remito lo sube el comercial
// en Entregas y se cruza por cliente (CUIT o razón social), punto de venta, producto (SKU) y cantidad. La app sugiere; una persona de
// Ventas / Administración confirma. Expedición la ve en solo lectura y copia el aviso para el comercial.
// Alertas: remito sin factura · factura con mercadería pendiente (parcial).
// Lógica en src/entregas-parciales.mjs; lo confirmado se guarda en entregas_compensaciones.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Pager, usePaged } from "./Pager.jsx";
import { conciliar, vinculosSugeridos, porRemito, vinculosDelRemito, DESDE_PARCIALES } from "./entregas-parciales.mjs";
import { useConfirm } from "./ConfirmDialog.jsx";

const shortDate = (iso) => (iso ? `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}` : "—");
const qty = (n) => Number(n || 0).toLocaleString("es-AR", { maximumFractionDigits: 2 });
const ESTADO_F = { compensada: ["Compensada", "ok"], "por-confirmar": ["Por confirmar", "warn"], parcial: ["Retiró una parte", "warn"], pendiente: ["Pendiente de retirar", "danger"] };
const ESTADO_R = { compensado: ["Compensado", "ok"], "por-confirmar": ["Por confirmar", "warn"], "sin-factura": ["Sin factura", "danger"] };
const DESDE_DEFAULT = DESDE_PARCIALES; // 30/11 noche (Felipe): arranca en 0 desde el 01/11; lo de atrás ya está
const NO_CUENTA = ["cancelado", "anulado", "borrador"];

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

async function cargar(supabase, desde) {
  const comps = await leerTodo(() => supabase.from("contabilium_comprobantes").select("id,company,numero,fecha,tipo,cliente,cliente_id").gte("fecha", desde).or("tipo.like.FC*,tipo.like.NC*,tipo.eq.COT").order("fecha"));
  const items = [];
  for (let i = 0; i < comps.length; i += 150) {
    const ids = comps.slice(i, i + 150).map((c) => c.id);
    const { data, error } = await supabase.from("contabilium_items").select("company,comprobante_id,codigo,nombre,cantidad,signo,canal").in("comprobante_id", ids);
    if (error) throw error;
    items.push(...(data || []));
  }
  const clienteIds = [...new Set(comps.map((c) => c.cliente_id).filter(Boolean))];
  const clientes = [];
  for (let i = 0; i < clienteIds.length; i += 200) {
    const { data } = await supabase.from("contabilium_clientes").select("company,id,cuit,razon_social").in("id", clienteIds.slice(i, i + 200));
    clientes.push(...(data || []));
  }
  const cuitDe = new Map(clientes.map((c) => [`${c.company}|${c.id}`, c.cuit || ""]));
  const porComp = new Map();
  items.filter((it) => (it.canal || "directo") === "directo").forEach((it) => {
    const k = `${it.company}|${it.comprobante_id}`;
    if (!porComp.has(k)) porComp.set(k, []);
    porComp.get(k).push({ sku: it.codigo, nombre: it.nombre, cantidad: Number(it.cantidad || 0) * (it.signo || 1) });
  });
  const facturas = comps.map((c) => ({ id: `${c.company}|${c.id}`, company: c.company, numero: `${c.tipo} ${c.numero}`, fecha: c.fecha, tipo: c.tipo, cliente: c.cliente, cuit: cuitDe.get(`${c.company}|${c.cliente_id}`) || "", lineas: porComp.get(`${c.company}|${c.id}`) || [] }))
    .filter((f) => (f.cuit || f.cliente) && f.lineas.length);
  const pedidos = await leerTodo(() => supabase.from("entregas_pedidos").select("id,codigo,n_remito,fecha_remito,cliente,cuit,estado,items,deposito_salida").gte("fecha_remito", desde).order("fecha_remito"));
  // cuenta todo remito SUBIDO a Entregas (no solo los despachados): desde que se carga, se compensa
  const remitos = pedidos.filter((p) => !NO_CUENTA.includes(p.estado) && Array.isArray(p.items) && p.items.length).map((p) => ({ id: p.id, numero: p.n_remito || `#${p.codigo}`, fecha: p.fecha_remito, cliente: p.cliente, cuit: p.cuit, deposito: p.deposito_salida || "", estado: p.estado, items: p.items }));
  let vinculos = []; let guardar = true;
  try {
    const { data, error } = await supabase.from("entregas_compensaciones").select("*");
    if (error) throw error;
    vinculos = data || [];
  } catch { guardar = false; }
  return { facturas, remitos, vinculos, guardar };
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

export default function EntregasParciales({ supabase, soloLectura = false }) {
  const confirm = useConfirm();
  const [desde, setDesde] = useState(DESDE_DEFAULT);
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState("");
  const [filtro, setFiltro] = useState("alertas");
  const [vista, setVista] = useState("remitos");
  const [texto, setTexto] = useState("");
  const [abierto, setAbierto] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState("");

  const recargar = useCallback(async () => {
    setError("");
    try { setDatos(await cargar(supabase, desde)); } catch (e) { setError(`No se pudo leer: ${e.message || e}`); }
  }, [supabase, desde]);
  useEffect(() => { setDatos(null); recargar(); }, [recargar]);

  const res = useMemo(() => (datos ? conciliar({ facturas: datos.facturas, remitos: datos.remitos, vinculos: datos.vinculos.filter((v) => v.factura_id) }) : null), [datos]);
  // remitos que alguien marcó «no lleva factura»: dejan de ser alerta
  const sinFacturaOk = useMemo(() => new Set((datos?.vinculos || []).filter((v) => !v.factura_id).map((v) => v.remito_id)), [datos]);
  const clientes = useMemo(() => {
    if (!res) return [];
    const palabras = texto.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return res.clientes.map((c) => ({ ...c, sinFactura: c.remitos.filter((r) => r.estado === "sin-factura" && !sinFacturaOk.has(r.id)).length })).filter((c) => {
      if (palabras.length && !palabras.every((p) => `${c.cliente} ${c.cuit}`.toLowerCase().includes(p))) return false;
      if (filtro === "alertas") return c.porConfirmar + c.sinFactura > 0;
      if (filtro === "sin-factura") return c.sinFactura > 0;
      if (filtro === "pendientes") return c.pendiente > 0;
      if (filtro === "por-confirmar") return c.porConfirmar > 0;
      return true;
    });
  }, [res, texto, filtro, sinFacturaOk]);
  const paged = usePaged(clientes, 20, `${filtro}|${texto}|${desde}`);
  const remitosLista = useMemo(() => {
    if (!res) return [];
    const palabras = texto.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return porRemito(res).filter((x) => !palabras.length || palabras.every((p) => `${x.cliente.cliente} ${x.cliente.cuit} ${x.remito.numero}`.toLowerCase().includes(p)));
  }, [res, texto]);
  const pagedR = usePaged(remitosLista, 15, `r|${texto}|${desde}`);
  const totales = useMemo(() => (res ? { porConfirmar: res.alertas.porConfirmar, sinFactura: res.clientes.reduce((s, c) => s + c.remitos.filter((r) => r.estado === "sin-factura" && !sinFacturaOk.has(r.id)).length, 0), pendientes: res.alertas.facturasPendientes } : null), [res, sinFacturaOk]);

  const guardarFilas = async (filas, cliente) => {
    if (!datos?.guardar) { setAviso("Todavía no está habilitado guardar compensaciones (falta crear la tabla en la base)."); return; }
    setOcupado(true); setAviso("");
    const rows = filas.map((f) => ({ ...f, cliente_cuit: cliente.cuit, factura_company: String(f.factura_id || "").split("|")[0] || "", factura_numero: f.factura_numero || "" }));
    const { error: e } = await supabase.from("entregas_compensaciones").insert(rows);
    setOcupado(false);
    if (e) { setAviso(`No se pudo guardar: ${e.message}`); return; }
    await recargar();
  };
  const copiarAviso = async (c) => {
    try { await navigator.clipboard.writeText(avisoComercial(c, sinFacturaOk)); setAviso("Aviso copiado: pegalo en WhatsApp."); } catch { setAviso("No se pudo copiar."); }
  };
  const confirmarRemito = (item) => guardarFilas(item.facturas.flatMap((f) => vinculosDelRemito(f, item.remito.id).map((v) => ({ ...v, factura_numero: f.numero }))), item.cliente);
  const confirmarFactura = (f, cliente) => guardarFilas(vinculosSugeridos(f).map((v) => ({ ...v, factura_numero: f.numero })), cliente);
  const noLlevaFactura = async (r, cliente) => {
    const ok = await confirm({ title: "Remito sin factura", message: `¿Marcar el remito ${r.numero} como que no lleva factura (muestra, cambio, garantía)? Deja de ser alerta.`, confirmLabel: "Sí, no lleva factura" });
    if (ok) guardarFilas([{ factura_id: null, remito_id: r.id, sku: "", cantidad: 0, motivo: "No lleva factura" }], cliente);
  };
  const deshacer = async (cliente, factura) => {
    const ids = (datos?.vinculos || []).filter((v) => v.factura_id === factura.id).map((v) => v.id);
    if (!ids.length) return;
    const ok = await confirm({ title: "Deshacer compensación", message: `¿Deshacer lo confirmado en ${factura.numero}?`, confirmLabel: "Deshacer", danger: true });
    if (!ok) return;
    setOcupado(true);
    const { error: e } = await supabase.from("entregas_compensaciones").delete().in("id", ids);
    setOcupado(false);
    if (e) setAviso(`No se pudo deshacer: ${e.message}`); else recargar();
  };

  return (
    <section className="panel entregas-parciales">
      <div className="panel-head"><div><span className="eyebrow">Entregas</span><h2>Entregas parciales</h2></div></div>
      <p className="muted small">Cada remito que se sube a Entregas muestra las facturas de <strong>ese cliente</strong> que siguen abiertas: <strong>Facturado · Remitido · Pendiente</strong>. Cuando el pendiente queda en 0, la factura se da por compensada. Cuentan facturas y notas de crédito (también COT y NCT) desde el {shortDate(desde)}; POLIOCHO punto de venta 0003 no lleva remito (sale de MAS TIN) y queda afuera. Lo que sale de PANAMERICANA (depósito de terceros) tampoco aparece. {soloLectura ? "Lo confirma Ventas o Administración; copiá el aviso y pasáselo al comercial." : "La app sugiere; vos confirmás."}</p>
      {error ? <p className="form-notice">{error}</p> : null}
      {aviso ? <p className="form-notice">{aviso}</p> : null}
      {datos && !datos.guardar && !soloLectura ? <p className="form-notice">Por ahora es solo lectura: falta habilitar en la base dónde se guardan las compensaciones confirmadas.</p> : null}
      {!res ? <p className="muted">Cruzando facturas y remitos…</p> : <>
        <div className="ep-kpis">
          <button type="button" className={filtro === "por-confirmar" ? "selected" : ""} onClick={() => setFiltro("por-confirmar")}><b>{totales.porConfirmar}</b><span>Por confirmar</span></button>
          <button type="button" className={`mal${filtro === "sin-factura" ? " selected" : ""}`} onClick={() => setFiltro("sin-factura")}><b>{totales.sinFactura}</b><span>Remitos sin factura</span></button>
          <button type="button" className={filtro === "pendientes" ? "selected" : ""} onClick={() => setFiltro("pendientes")}><b>{totales.pendientes}</b><span>Facturas con mercadería pendiente</span></button>
        </div>
        <div className="segmented" role="tablist" aria-label="Cómo ver">
          {[["remitos", "Por remito"], ["clientes", "Por cliente"]].map(([id, l]) => <button key={id} type="button" role="tab" aria-selected={vista === id} className={vista === id ? "selected" : ""} onClick={() => setVista(id)}>{l}</button>)}
        </div>
        <div className="list-toolbar">
          <label className="search"><Search size={16} /><input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder={vista === "remitos" ? "Buscar cliente, CUIT o remito" : "Buscar cliente o CUIT"} aria-label="Buscar" /></label>
          {vista === "clientes" ? <select value={filtro} onChange={(e) => setFiltro(e.target.value)} aria-label="Qué mostrar"><option value="alertas">Con algo para hacer</option><option value="por-confirmar">Por confirmar</option><option value="sin-factura">Remitos sin factura</option><option value="pendientes">Mercadería pendiente</option><option value="todos">Todos</option></select> : null}
          <label className="small">Desde <input type="date" value={desde} onChange={(e) => setDesde(e.target.value || DESDE_DEFAULT)} aria-label="Desde" /></label>
        </div>
        {vista === "remitos" ? (remitosLista.length === 0 ? <p className="muted">Todavía no hay remitos cargados en Entregas desde el {shortDate(desde)}.</p> : <>
          {pagedR.rows.map((item) => {
            const { remito: r, cliente: c, facturas } = item;
            const sinFac = r.estado === "sin-factura" && !sinFacturaOk.has(r.id);
            const [label, tone] = sinFacturaOk.has(r.id) ? ["No lleva factura", ""] : ESTADO_R[r.estado];
            const hayParaConfirmar = facturas.some((f) => vinculosDelRemito(f, r.id).length);
            return (
              <div key={r.id} className="ep-remito">
                <div className="ep-doc-head"><span><strong>Remito {r.numero}</strong> · {c.cliente || c.cuit} · {shortDate(r.fecha)}{r.deposito ? ` · ${r.deposito}` : ""}</span><span className={`badge ${tone}`}>{label}</span></div>
                <ul className="ep-items">{r.lineas.map((l, i) => <li key={i}>{l.sku ? <strong>{l.sku}</strong> : <span className="muted">{l.texto}</span>} × {qty(l.cantidad)}{l.sinFactura ? <span className="ep-falta"> · {qty(l.sinFactura)} sin factura</span> : null}</li>)}</ul>
                {facturas.length === 0 ? <p className="muted small">Este cliente no tiene facturas abiertas{sinFac ? ": lo remitido no tiene factura." : "."}</p> : (
                  <>
                    <h4>Facturas de este cliente para compensar</h4>
                    {facturas.map((f) => {
                      const [fl, ft] = ESTADO_F[f.estado];
                      return (
                        <div key={f.id} className="ep-doc">
                          <div className="ep-doc-head"><span><strong>{f.numero}</strong> · {shortDate(f.fecha)} · {f.company}</span><span className={`badge ${ft}`}>{fl}</span></div>
                          {f.ncIgual?.length ? <p className="form-notice small">Tiene nota de crédito con el mismo producto y cantidad ({f.ncIgual.join(", ")}): revisar si hay que compensarla internamente.</p> : null}
                          <table className="ep-tabla"><thead><tr><th>Producto</th><th>Facturado</th><th>Remitido</th><th>Pendiente</th></tr></thead>
                            <tbody>{f.lineas.map((l, i) => {
                              const deEste = l.sugerencias.filter((s2) => s2.remito === r.id).reduce((a, s2) => a + s2.cantidad, 0);
                              return <tr key={i}><td>{l.sku}<br /><span className="muted small">{l.nombre}</span></td><td>{qty(l.facturado)}</td><td>{qty(l.confirmado + l.sugerido)}{deEste ? <span className="ep-sug"> ({qty(deEste)} de este remito, sin confirmar)</span> : null}{l.nc ? <span className="muted small"> · {qty(l.nc)} con nota de crédito</span> : null}</td><td className={l.pendiente ? "ep-falta" : ""}>{qty(l.pendiente)}</td></tr>;
                            })}</tbody></table>
                        </div>
                      );
                    })}
                  </>
                )}
                {!soloLectura ? <div className="ep-acciones">
                  {hayParaConfirmar ? <button type="button" className="primary" disabled={ocupado} onClick={() => confirmarRemito(item)}>Confirmar: este remito descuenta de estas facturas</button> : null}
                  {sinFac ? <button type="button" className="ghost" disabled={ocupado} onClick={() => noLlevaFactura(r, c)}>No lleva factura</button> : null}
                </div> : null}
              </div>
            );
          })}
          <Pager paged={pagedR} label="remitos" />
        </>) : clientes.length === 0 ? <p className="muted">Nada con ese filtro. 👍</p> : paged.rows.map((c) => {
          const open = abierto === c.clave;
          return (
            <div key={c.clave} className={`ep-cliente${open ? " open" : ""}`}>
              <button type="button" className="ep-cliente-head" onClick={() => setAbierto(open ? "" : c.clave)} aria-expanded={open}>
                <span><strong>{c.cliente || c.cuit}</strong> <span className="muted small">{c.cuit}</span></span>
                <span className="ep-chips">
                  {c.porConfirmar ? <span className="badge warn">{c.porConfirmar} por confirmar</span> : null}
                  {c.sinFactura ? <span className="badge danger">{c.sinFactura} remito{c.sinFactura === 1 ? "" : "s"} sin factura</span> : null}
                  {c.pendiente ? <span className="badge">{c.pendiente} con pendiente</span> : null}
                </span>
              </button>
              {open ? (
                <div className="ep-detalle">
                  {avisoComercial(c, sinFacturaOk) ? <div className="ep-acciones"><button type="button" className="secondary" onClick={() => copiarAviso(c)}>Copiar aviso para el comercial</button></div> : null}
                  <h4>Facturas (lo que pagó)</h4>
                  {c.facturas.length === 0 ? <p className="muted small">Sin facturas en el período.</p> : c.facturas.map((f) => {
                    const [label, tone] = ESTADO_F[f.estado];
                    return (
                      <div key={f.id} className="ep-doc">
                        <div className="ep-doc-head"><span><strong>{f.numero}</strong> · {shortDate(f.fecha)} · {f.company}</span><span className={`badge ${tone}`}>{label}</span></div>
                        <table className="ep-tabla"><thead><tr><th>Producto</th><th>Pagó</th><th>Se llevó</th><th>Falta</th></tr></thead>
                          <tbody>{f.lineas.map((l, i) => (
                            <tr key={i}><td>{l.sku}<br /><span className="muted small">{l.nombre}</span></td><td>{qty(l.facturado)}</td><td>{qty(l.confirmado)}{l.sugerido ? <span className="ep-sug"> +{qty(l.sugerido)} sugerido</span> : null}{l.nc ? <span className="muted small"> ({qty(l.nc)} con nota de crédito)</span> : null}</td><td className={l.pendiente ? "ep-falta" : ""}>{qty(l.pendiente)}</td></tr>
                          ))}</tbody></table>
                        <div className="ep-acciones">
                          {!soloLectura && f.sugerido > 0 ? <button type="button" className="primary" disabled={ocupado} onClick={() => confirmarFactura(f, c)}>Confirmar lo sugerido</button> : null}
                          {!soloLectura && f.confirmado > 0 ? <button type="button" className="ghost" disabled={ocupado} onClick={() => deshacer(c, f)}>Deshacer lo confirmado</button> : null}
                        </div>
                      </div>
                    );
                  })}
                  <h4>Remitos (lo que se llevó)</h4>
                  {c.remitos.length === 0 ? <p className="muted small">Sin remitos despachados en el período.</p> : c.remitos.map((r) => {
                    const sinFac = r.estado === "sin-factura" && !sinFacturaOk.has(r.id);
                    const [label, tone] = sinFacturaOk.has(r.id) ? ["No lleva factura", ""] : ESTADO_R[r.estado];
                    return (
                      <div key={r.id} className="ep-doc">
                        <div className="ep-doc-head"><span><strong>Remito {r.numero}</strong> · {shortDate(r.fecha)}</span><span className={`badge ${tone}`}>{label}</span></div>
                        <ul className="ep-items">{r.lineas.map((l, i) => <li key={i}>{l.sku ? <strong>{l.sku}</strong> : <span className="muted">{l.texto}</span>} × {qty(l.cantidad)}{l.sinFactura ? <span className="ep-falta"> · {qty(l.sinFactura)} sin factura</span> : null}</li>)}</ul>
                        {sinFac && !soloLectura ? <div className="ep-acciones"><button type="button" className="ghost" disabled={ocupado} onClick={() => noLlevaFactura(r, c)}>No lleva factura</button></div> : null}
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>
          );
        })}
        {vista === "clientes" ? <Pager paged={paged} label="clientes" /> : null}
      </>}
    </section>
  );
}

