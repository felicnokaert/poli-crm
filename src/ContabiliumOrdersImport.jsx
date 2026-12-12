// Compras → Órdenes de compra → «Subir Excel de Contabilium» (12/12). La API de Contabilium no da órdenes ni compras:
// se suben los Excel que exporta Contabilium (órdenes en detalle y, si se quiere, compras realizadas) y la app crea las
// órdenes con sus renglones, les pone la factura que coincide y avisa qué productos no están en el catálogo.
// Por defecto entran como PRÁCTICA (no tocan stock ni costos) y se pueden borrar todas juntas.
import { useEffect, useMemo, useState } from "react";
import { FileSpreadsheet, Trash2 } from "lucide-react";
import { COMPANIES, depotLabel } from "./purchase-orders.mjs";
import { companyFromFile, importPlan, importSummary, matchInvoices, parseComprasTable, parseOrdersTable } from "./purchase-ctb-import.mjs";
import { catalogSkus, deleteImportedPractice, loadImported, readCtbFile, runImport } from "./purchase-ctb-import-data.js";

const money = (value, currency) => `${currency === "USD" ? "U$S" : "$"} ${Number(value || 0).toLocaleString("es-AR", { maximumFractionDigits: 2 })}`;
const dmy = (day) => (day ? `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(2, 4)}` : "—");

export default function ContabiliumOrdersImport({ supabase, onDone = () => {}, onClose = () => {} }) {
  const [files, setFiles] = useState([]);
  const [company, setCompany] = useState("");
  const [practice, setPractice] = useState(true);
  const [existing, setExisting] = useState([]);
  const [catalog, setCatalog] = useState(null);
  const [busy, setBusy] = useState("");
  const [result, setResult] = useState("");
  const [error, setError] = useState("");

  const refreshExisting = () => loadImported(supabase).then(setExisting, (failure) => setError(failure.message || String(failure)));
  useEffect(() => { refreshExisting(); }, [supabase]); // eslint-disable-line react-hooks/exhaustive-deps

  const ordersFile = files.find((file) => file.kind === "ordenes");
  const comprasFile = files.find((file) => file.kind === "compras");
  const orders = useMemo(() => (ordersFile ? parseOrdersTable(ordersFile.table) : []), [ordersFile]);
  const compras = useMemo(() => (comprasFile ? parseComprasTable(comprasFile.table) : []), [comprasFile]);
  const matched = useMemo(() => matchInvoices(orders, compras), [orders, compras]);
  const summary = useMemo(() => (catalog ? importSummary(orders, catalog, matched) : null), [orders, catalog, matched]);
  const plan = useMemo(() => importPlan(orders, { company, existing, matches: matched.matches, practice }), [orders, company, existing, matched, practice]);
  const practiceCount = existing.filter((row) => row.is_test).length;

  useEffect(() => {
    if (!orders.length) { setCatalog(null); return; }
    let alive = true;
    catalogSkus(supabase, orders.flatMap((order) => order.items.map((item) => item.sku))).then((set) => { if (alive) setCatalog(set); }, () => { if (alive) setCatalog(new Set()); });
    return () => { alive = false; };
  }, [orders, supabase]);

  const pick = async (event) => {
    setError(""); setResult("");
    const list = await Promise.all([...(event.target.files || [])].map(readCtbFile));
    event.target.value = "";
    const bad = list.find((file) => file.error);
    if (bad) setError(`${bad.name}: ${bad.error}`);
    const good = list.filter((file) => file.kind);
    setFiles((current) => [...current.filter((file) => !good.some((next) => next.kind === file.kind)), ...good]);
    const guess = good.map((file) => companyFromFile(file.name).company).find(Boolean);
    if (guess && !company) setCompany(guess);
  };

  const doImport = async () => {
    if (!company) { setError("Elegí a qué razón social son estas órdenes."); return; }
    setBusy("importando"); setError(""); setResult("");
    try {
      const done = await runImport(supabase, plan, (made, total) => setResult(`Cargando ${made} de ${total} órdenes…`));
      setResult(`Listo: ${done.created} órdenes y ${done.lines} productos en ${(done.ms / 1000).toLocaleString("es-AR", { maximumFractionDigits: 1 })} s${practice ? " (de práctica: no tocan stock ni costos)" : ""}.`);
      await refreshExisting();
      onDone();
    } catch (failure) { setError(`Se cortó: ${failure.message || failure}`); }
    setBusy("");
  };

  const doDelete = async () => {
    if (!window.confirm(`¿Borrar las ${practiceCount} órdenes de práctica importadas de Contabilium? Las órdenes reales no se tocan.`)) return;
    setBusy("borrando"); setError("");
    try { const count = await deleteImportedPractice(supabase); setResult(`Borradas ${count} órdenes de práctica.`); await refreshExisting(); onDone(); }
    catch (failure) { setError(`No se pudo borrar: ${failure.message || failure}`); }
    setBusy("");
  };

  return (
    <section className="panel ctb-import" aria-label="Subir Excel de Contabilium">
      <div className="purchase-head">
        <h3><FileSpreadsheet size={18} /> Subir Excel de Contabilium</h3>
        <button type="button" className="ghost" onClick={onClose}>Cerrar</button>
      </div>
      <p className="small muted">La API de Contabilium no da las órdenes de compra. Bajá el Excel de <b>Órdenes de compra → Exportar</b> (trae el detalle por producto) y, si querés, el de <b>Compras realizadas → Exportar</b> para que cada orden quede con su factura. Uno por razón social.</p>
      <label className="secondary ctb-import-file">Elegir archivos (.xlsx)<input type="file" accept=".xlsx,.csv" multiple onChange={pick} hidden /></label>
      {files.length > 0 && <ul className="small">{files.map((file) => <li key={file.kind}>{file.kind === "ordenes" ? "Órdenes" : "Compras"}: {file.name}</li>)}</ul>}
      {ordersFile && (
        <div className="ctb-import-options">
          <label>Razón social
            <select value={company} onChange={(event) => setCompany(event.target.value)}>
              <option value="">Elegí…</option>
              {COMPANIES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
          <label className="purchase-paid"><input type="checkbox" checked={practice} onChange={(event) => setPractice(event.target.checked)} /> Como <b>práctica</b> (no suma stock ni cambia costos; se borra con un botón)</label>
          {!practice && <p className="small error">De verdad: las órdenes pagadas o conciliadas en Contabilium casi seguro ya están en el stock. No les toques «Recibir mercadería» o se suman dos veces.</p>}
        </div>
      )}
      {summary && (
        <div className="ctb-import-summary">
          <div className="ctb-import-numbers">
            <span><b>{summary.orders}</b> órdenes · {summary.lines} productos</span>
            {comprasFile && <span><b>{summary.invoices}</b> con su factura</span>}
            <span><b>{summary.inCatalog}</b> de {summary.codes} códigos en el catálogo</span>
            <span><b>{plan.create.length}</b> para cargar{plan.skip.length ? ` · ${plan.skip.length} ya estaban` : ""}</span>
          </div>
          <details>
            <summary>Productos que no están en el catálogo ({summary.missing.length}){summary.noCode ? ` y ${summary.noCode} renglones sin código` : ""}</summary>
            <ul className="small">{summary.missing.map((row) => <li key={row.sku}><b>{row.sku}</b> {row.name}{row.lines > 1 ? ` (${row.lines} veces)` : ""}</li>)}</ul>
          </details>
          {comprasFile && <>
            <details>
              <summary>Órdenes sin factura todavía ({summary.withoutInvoice.length})</summary>
              <ul className="small">{summary.withoutInvoice.map((order) => <li key={order.number}>OC {order.number} · {order.supplier} · {dmy(order.ordered_at)} · {money(order.total, order.currency)} · {order.ctbState || "—"}</li>)}</ul>
            </details>
            <details>
              <summary>Para revisar: la factura no da el mismo monto ({summary.review.length})</summary>
              <ul className="small">{summary.review.map(({ order, match }) => <li key={order.number}>OC {order.number} · {order.supplier} · orden {money(order.neto, order.currency)} neto · {match.compra.ref} {money(match.compra.neto, match.compra.currency)} neto ({match.diffPct} % de diferencia)</li>)}</ul>
            </details>
            <details>
              <summary>Facturas sin orden ({summary.unmatched}; con depósito: {summary.unmatchedGoods.length})</summary>
              <p className="small muted">Casi todas son fletes, servicios o bancos. Las que tienen depósito son mercadería que entró sin orden.</p>
              <ul className="small">{summary.unmatchedGoods.map((row) => <li key={`${row.cuit}-${row.ref}`}>{row.ref} · {row.supplier} · {dmy(row.fecha)} · {money(row.total, row.currency)} · {row.deposito}</li>)}</ul>
            </details>
          </>}
          {summary.unsureDepot > 0 && <p className="small muted">{summary.unsureDepot} órdenes no dicen a qué depósito van: quedan en {depotLabel("vd")} (se cambia en cada orden).</p>}
          <button type="button" className="primary" disabled={Boolean(busy) || !plan.create.length || !company} onClick={doImport}>{busy === "importando" ? "Cargando…" : `Cargar ${plan.create.length} órdenes${practice ? " de práctica" : ""}`}</button>
        </div>
      )}
      {practiceCount > 0 && <button type="button" className="ghost" disabled={Boolean(busy)} onClick={doDelete}><Trash2 size={16} /> Borrar las {practiceCount} órdenes de práctica importadas</button>}
      {result && <p className="small" role="status">{result}</p>}
      {error && <p className="small error" role="alert">{error}</p>}
    </section>
  );
}
