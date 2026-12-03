import { useEffect, useMemo, useState } from "react";
import { ExternalLink } from "lucide-react";
import { AccountTag } from "./MlAccountTag.jsx";
import { Pager, usePaged } from "./Pager.jsx";
import { readPages } from "./read-pages.mjs";
import { FULL_ALERT_DAYS, coverText, fullByAccount, fullStockRows, fullToRestock, hasFullData } from "./ml-full.mjs";

// Mercado Libre → Publicaciones → Full (02/12). Solo aparece cuando la base ya guarda el stock de Full
// (columna logistic_type de ml_items; ver src/ml-full.mjs). Sin la columna o sin publicaciones en Full, no se ve.
const FULL_COLUMNS = "id,seller_id,title,permalink,sku,status,logistic_type,inventory_id,available_quantity";
const number = (value) => (value == null ? "—" : Number(value).toLocaleString("es-AR"));

async function readFull(supabase) {
  return readPages(() => supabase.from("ml_items").select(FULL_COLUMNS).eq("logistic_type", "fulfillment").order("id"));
}

// ¿Ya hay stock de Full guardado? (si las columnas no existen, la consulta falla y queda en false).
export function useFullAvailable(supabase) {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    let alive = true;
    if (!supabase?.from) return undefined;
    Promise.resolve(supabase.from("ml_items").select("id,logistic_type").eq("logistic_type", "fulfillment").limit(5))
      .then(({ data, error }) => { if (alive) setAvailable(!error && hasFullData(data || [])); }, () => {});
    return () => { alive = false; };
  }, [supabase]);
  return available;
}

export function MlFull({ supabase, seller = "", nickname = {} }) {
  const [state, setState] = useState({ status: "loading", items: [], economics: [] });
  useEffect(() => {
    let alive = true;
    // 03/12: mínimo en Full por SKU (stock_sku_config.full_minimo); sin la columna queda vacío y avisa solo por días.
    const minimos = Promise.resolve(supabase.from("stock_sku_config").select("sku,full_minimo").not("full_minimo", "is", null))
      .then(({ data, error }) => (error ? {} : Object.fromEntries((data || []).map((r) => [String(r.sku).toUpperCase(), Number(r.full_minimo)]))), () => ({}));
    Promise.all([readFull(supabase), readPages(() => supabase.from("ml_item_economics").select("id,units_30d").order("id")).catch(() => []), minimos])
      .then(([items, economics, mins]) => { if (alive) setState({ status: "ready", items, economics, minimos: mins }); })
      .catch(() => { if (alive) setState({ status: "error", items: [], economics: [] }); });
    return () => { alive = false; };
  }, [supabase]);
  const rows = useMemo(() => fullStockRows({ items: state.items, economics: state.economics, nickname, seller }), [state, nickname, seller]);
  const accounts = useMemo(() => fullByAccount(rows), [rows]);
  const reponer = useMemo(() => fullToRestock({ items: state.items, economics: state.economics, nickname, minimos: state.minimos || {} }).filter((row) => !seller || row.sellerId === String(seller)), [state, nickname, seller]);
  const paged = usePaged(rows, 25, seller);
  if (state.status === "loading") return <div className="ml-skeleton" role="status" aria-label="Cargando Full"><i /><i /><i /></div>;
  if (state.status === "error") return <p className="muted">No se pudo leer el stock de Full.</p>;
  return (
    <div className="content-stack">
      <section className="metric-grid ml-metric-grid">
        {accounts.map((row) => (
          <article key={row.sellerId} className="metric-card"><span><AccountTag name={row.account} /></span><strong>{number(row.units)}</strong><small className="muted">{row.items} publicaciones · {row.empty} sin stock · {row.short} cortas</small></article>
        ))}
      </section>
      {reponer.length ? (
        <section className="stock-full-reponer" role="status">
          <strong>⚠ {reponer.length} para reponer en Full</strong>
          <ul>{reponer.slice(0, 8).map((row) => <li key={row.id}><b>{row.sku || row.title.slice(0, 40)}</b> · {row.account} · {row.motivo}</li>)}</ul>
          <span className="small">Regla: sin stock y vende, bajo el mínimo del SKU (se carga en Stock → FULL) o menos de {FULL_ALERT_DAYS} días al ritmo de 30 días.</span>
        </section>
      ) : null}
      <section className="panel">
        <div className="panel-head"><div><h2>Stock en Full ({rows.length})</h2><p className="muted small">Cobertura = stock en Full ÷ ventas por día de los últimos 30 días.</p></div></div>
        {rows.length === 0 ? <p className="muted">No hay publicaciones en Full.</p> : (
          <div className="table-scroll"><table className="sales-history-table ml-board-table">
            <thead><tr><th>Publicación</th><th>SKU</th><th className="num">En Full</th><th className="num">Vendidas 30 d</th><th className="num">Cobertura</th></tr></thead>
            <tbody>{paged.rows.map((row) => (
              <tr key={row.id}>
                <td><a href={row.permalink} target="_blank" rel="noreferrer">{row.title.slice(0, 60)} <ExternalLink size={11} /></a> <AccountTag name={row.account} /></td>
                <td data-label="SKU">{row.sku || "—"}</td>
                <td data-label="En Full" className="num">{number(row.stock)}</td>
                <td data-label="Vendidas 30 d" className="num">{number(row.units30)}</td>
                <td data-label="Cobertura" className="num">{row.state === "sin-stock" || row.state === "corto" ? <span className="badge warn">{coverText(row)}</span> : coverText(row)}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
        <Pager paged={paged} label="publicaciones" />
      </section>
    </div>
  );
}
