// Compras → «Compras (comprobantes)» (11/12, Felipe y Diego): lo que factura el PROVEEDOR (factura, ticket, remito), de
// las 4 empresas, separado de las órdenes de compra (lo que pedimos nosotros). Con stock = mercadería vinculada a su
// orden; sin stock = gasto o servicio (nafta, comida…), que va a Administración → Gastos. Arriba, «Subir comprobante de
// compra» (la IA lo lee y dice qué es). Abajo, lo que Contabilium da por API (solo lectura): «Probar Contabilium» y,
// si alguna ruta anda, «Traer de Contabilium» al espejo contabilium_compras. Nunca escribe en Contabilium.
import { useEffect, useMemo, useState } from "react";
import { Camera, Download, Paperclip, Search } from "lucide-react";
import PurchaseVoucher from "./PurchaseVoucher.jsx";
import { OrderDocuments } from "./PurchaseOrders.jsx";
import { DOCS, documentUrl } from "./purchase-voucher-data.js";
import { adminFetch } from "./admin-api.mjs";
import { COMPANIES, companyLabel } from "./purchase-orders.mjs";
import { Pager, usePaged } from "./Pager.jsx";
import { docRows, filterDocs } from "./purchase-docs.mjs";

const day = (iso) => (iso ? `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}/${String(iso).slice(2, 4)}` : "—");
const missing = (error) => error?.code === "42P01" || error?.code === "PGRST205" || /does not exist|schema cache|could not find the table/i.test(String(error?.message || ""));

async function loadDocs(supabase) {
  const out = { docs: [], docsReady: true, mirror: [], mirrorReady: true, gastos: new Map() };
  try {
    const { data, error } = await supabase.from(DOCS).select("id,created_at,created_by,doc_type,letter,clase,rubro,supplier,cuit,number,doc_date,currency,bucket,storage_path,file_name,order_id,gasto_id,outcome").order("created_at", { ascending: false }).limit(1000);
    if (error) out.docsReady = !missing(error); else out.docs = data || [];
  } catch { out.docsReady = false; }
  const gastoIds = out.docs.map((doc) => doc.gasto_id).filter(Boolean);
  if (gastoIds.length) {
    try {
      const { data, error } = await supabase.from("gastos").select("id,empresa").in("id", gastoIds.slice(0, 500));
      if (!error) out.gastos = new Map((data || []).map((row) => [row.id, row.empresa]));
    } catch { /* sin permiso de Gastos: la empresa del gasto no se ve */ }
  }
  try {
    const { data, error } = await supabase.from("contabilium_compras").select("company,kind,id,numero,tipo,fecha,proveedor,cuit,moneda,tc,total,estado,orden_ref").order("fecha", { ascending: false }).limit(1000);
    if (error) out.mirrorReady = !missing(error) ? "sin-permiso" : false; else out.mirror = data || [];
  } catch { out.mirrorReady = false; }
  return out;
}

export default function PurchaseDocs({ supabase, who = "", data, canRead = true }) {
  const [state] = data;
  const [voucher, setVoucher] = useState(false);
  const [loaded, setLoaded] = useState({ loading: true, docs: [], mirror: [], docsReady: true, mirrorReady: true, gastos: new Map() });
  const [filters, setFilters] = useState({ text: "", empresa: "", clase: "", origen: "" });
  const [error, setError] = useState("");
  const [filesOf, setFilesOf] = useState("");
  const reload = async () => { const next = await loadDocs(supabase); setLoaded({ loading: false, ...next }); };
  useEffect(() => { reload(); }, [supabase]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = useMemo(() => docRows(loaded.docs, { orders: state.orders, gastos: loaded.gastos, mirror: loaded.mirror }), [loaded, state.orders]);
  const list = useMemo(() => filterDocs(rows, filters), [rows, filters]);
  const paged = usePaged(list, 25, JSON.stringify(filters));
  const counts = useMemo(() => ({ stock: rows.filter((row) => row.clase === "mercaderia").length, gasto: rows.filter((row) => row.clase && row.clase !== "mercaderia").length }), [rows]);
  const set = (key) => (event) => setFilters((current) => ({ ...current, [key]: event.target.value }));
  const open = async (row) => {
    setError("");
    try { const url = await documentUrl(supabase, row.doc); if (url) window.open(url, "_blank", "noopener"); } catch (failure) { setError(failure.message || String(failure)); }
  };
  return (
    <section className="panel purchase-orders purchase-docs">
      {canRead && <button type="button" className="primary purchase-voucher-cta" onClick={() => setVoucher((value) => !value)} aria-expanded={voucher}><Camera size={20} /> Subir comprobante de compra<span className="small">Factura, ticket o remito del proveedor: foto o archivo. Con orden = suma stock; sin orden (nafta, comida…) = gasto</span></button>}
      {voucher && <PurchaseVoucher supabase={supabase} who={who} data={data} onClose={() => { setVoucher(false); reload(); }} />}
      <div className="purchase-head">
        <div>
          <h2>Compras (comprobantes)</h2>
          <p className="muted small">Lo que nos factura el proveedor, de las 4 empresas. <b>Con stock</b>: mercadería vinculada a su orden de compra (número de comprobante, letra y punto de venta salen de la factura). <b>Sin stock</b>: gastos y servicios (nafta, comida, luz…), que quedan en Administración → Gastos. Las órdenes de compra (lo que pedimos nosotros) están en su pestaña.</p>
        </div>
      </div>
      <div className="metric-grid suppliers-counts">
        <button type="button" className={`metric-card purchasing-state${filters.clase === "" ? " selected" : ""}`} onClick={() => setFilters((current) => ({ ...current, clase: "" }))}><span>Todos</span><strong>{rows.length}</strong></button>
        <button type="button" className={`metric-card purchasing-state${filters.clase === "stock" ? " selected" : ""}`} onClick={() => setFilters((current) => ({ ...current, clase: "stock" }))}><span>Con stock</span><strong>{counts.stock}</strong></button>
        <button type="button" className={`metric-card purchasing-state${filters.clase === "sin-stock" ? " selected" : ""}`} onClick={() => setFilters((current) => ({ ...current, clase: "sin-stock" }))}><span>Sin stock (gastos)</span><strong>{counts.gasto}</strong></button>
      </div>
      <div className="billing-filters">
        <label className="search"><Search size={15} /><input value={filters.text} onChange={set("text")} placeholder="Proveedor, CUIT o número" aria-label="Buscar comprobante" /></label>
        <select value={filters.empresa} onChange={set("empresa")} aria-label="Empresa"><option value="">Todas las empresas</option>{COMPANIES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}<option value="sin">Sin empresa</option></select>
        <select value={filters.origen} onChange={set("origen")} aria-label="Origen"><option value="">Cargados en la app y de Contabilium</option><option value="app">Cargados en la app</option><option value="contabilium">De Contabilium</option></select>
      </div>
      {!loaded.docsReady && <p className="form-notice">Falta aplicar la migración de comprobantes de compra (20261207_compras_comprobantes.sql): se pueden subir, pero no queda la lista.</p>}
      {loaded.loading ? <p className="muted">Cargando…</p> : list.length === 0 ? <p className="muted">{rows.length ? "Nada con ese filtro." : "Todavía no hay comprobantes de compra. Tocá «Subir comprobante de compra»."}</p> : (
        <ul className="purchase-list">
          {paged.rows.map((row) => (
            <li key={row.key}>
              <div className="purchase-row purchase-doc-row">
                <span className="purchase-main"><strong>{row.supplier || "Sin proveedor"}</strong><span className="muted small">{[row.label, row.cuit && `CUIT ${row.cuit}`, day(row.date)].filter(Boolean).join(" · ")}</span></span>
                <span className="purchase-meta">
                  <span className={`purchasing-chip ${row.clase === "mercaderia" ? "is-ok" : row.clase ? "is-bajo" : ""}`}>{row.claseLabel}</span>
                  {row.empresa && <span className="purchasing-chip">{companyLabel(row.empresa).split(" ")[0]}</span>}
                  {row.source === "contabilium" && <span className="purchasing-chip">Contabilium{row.estado ? ` · ${row.estado}` : ""}</span>}
                  {row.orderNumber && <span className="purchasing-chip">OC {row.orderNumber}</span>}
                </span>
                <span className="purchase-eta small">{row.doc?.storage_path ? <button type="button" className="ghost small" onClick={() => open(row)}><Paperclip size={13} /> Ver</button> : <span className="muted">{row.source === "contabilium" ? "" : "sin archivo"}</span>}{row.doc?.order_id ? <button type="button" className="ghost small" aria-expanded={filesOf === row.key} onClick={() => setFilesOf(filesOf === row.key ? "" : row.key)}>Archivos</button> : null}<br /><span className="muted">{row.by || ""}</span></span>
              </div>
              {filesOf === row.key && row.doc?.order_id && <div className="purchase-detail"><OrderDocuments supabase={supabase} orderId={row.doc.order_id} supplier={row.supplier} title="Archivos de esta compra y su orden (factura, remito, OC…)" /></div>}
            </li>
          ))}
        </ul>
      )}
      {list.length > 25 && <Pager paged={paged} label="comprobantes" />}
      {error && <p className="form-notice">{error}</p>}
      <ContabiliumCompras mirrorReady={loaded.mirrorReady} mirrorCount={loaded.mirror.length} onSynced={reload} />
    </section>
  );
}

const STATUS_TEXT = (row) => (row.works ? `anda (${row.count ?? 0} en la prueba${row.total != null ? `, ${row.total} en total` : ""})` : row.status === 404 ? "no existe (404)" : row.status === 401 || row.status === 403 ? `sin permiso (${row.status})` : row.status ? `respondió ${row.status}` : `no respondió${row.shape ? `: ${row.shape}` : ""}`);

/** Prueba de solo lectura: qué rutas de Contabilium dan órdenes de compra y comprobantes de compra. */
function ContabiliumCompras({ mirrorReady, mirrorCount, onSynced }) {
  const [company, setCompany] = useState("POLIPLAST");
  const [busy, setBusy] = useState("");
  const [result, setResult] = useState(null);
  const [note, setNote] = useState("");
  const call = async (op) => {
    setBusy(op); setNote("");
    try {
      const response = await adminFetch({ action: "purchase-read", op, company });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || `Error ${response.status}`);
      if (op === "compras-probe") setResult(body);
      else { setNote(body.ok ? `Listo: ${body.saved} comprobantes de Contabilium copiados.` : body.reason || "No se copió nada."); if (body.ok) onSynced?.(); }
    } catch (failure) { setNote(failure.message || String(failure)); }
    setBusy("");
  };
  const works = result?.results?.filter((row) => row.works) || [];
  return (
    <details className="purchase-envio purchase-ctb">
      <summary>Órdenes y compras de Contabilium (solo lectura)</summary>
      <p className="muted small">Contabilium no confirmó rutas de compras por API (en noviembre daban 404). «Probar Contabilium» prueba, sin cambiar nada, las rutas posibles de órdenes de compra y comprobantes de compra en la empresa que elijas y dice qué contestó cada una. Si alguna anda, «Traer de Contabilium» copia las 4 empresas a la app{mirrorReady === false ? " (falta aplicar la migración 20261211_contabilium_compras.sql)" : mirrorCount ? ` (hoy hay ${mirrorCount})` : ""}.</p>
      <div className="billing-filters">
        <select value={company} onChange={(event) => setCompany(event.target.value)} aria-label="Empresa a probar">{COMPANIES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
        <button type="button" className="secondary" disabled={Boolean(busy)} onClick={() => call("compras-probe")}>{busy === "compras-probe" ? "Probando… (hasta 10 s)" : "Probar Contabilium"}</button>
        <button type="button" className="secondary" disabled={Boolean(busy) || mirrorReady === false} onClick={() => call("compras-sync")}><Download size={15} /> {busy === "compras-sync" ? "Trayendo…" : "Traer de Contabilium"}</button>
      </div>
      {result && (
        <>
          <p className="small"><b>{works.length ? `Anda${works.length === 1 ? "" : "n"} ${works.length} ruta${works.length === 1 ? "" : "s"}` : "Ninguna ruta de compras anda por API"}</b> en {result.company} ({new Date(result.at).toLocaleString("es-AR")}).</p>
          <ul className="small purchase-events">{(result.results || []).map((row) => <li key={row.path}><b>{row.kind === "oc" ? "Órdenes de compra" : row.kind === "compra" ? "Compras" : "Pagos"}</b> · <code>{row.path}</code>: {STATUS_TEXT(row)}{row.works && row.shape ? <><br /><span className="muted">{row.shape}</span></> : null}</li>)}</ul>
        </>
      )}
      {note && <p className="form-notice small">{note}</p>}
    </details>
  );
}

