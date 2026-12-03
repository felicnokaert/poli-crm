import { useEffect, useMemo, useState } from "react";
import { ExternalLink } from "lucide-react";
import { AccountTag } from "./MlAccountTag.jsx";
import { Pager, usePaged } from "./Pager.jsx";
import { readPages } from "./read-pages.mjs";
import { coverText, fullByAccount, fullStockRows, hasFullData } from "./ml-full.mjs";
import { FullTablero } from "./FullTablero.jsx";

// Mercado Libre → Publicaciones → Full (02/12). Solo aparece cuando la base ya guarda el stock de Full
// (columna logistic_type de ml_items; ver src/ml-full.mjs). Sin la columna o sin publicaciones en Full, no se ve.
const FULL_COLUMNS = "id,seller_id,title,permalink,sku,status,logistic_type,inventory_id,available_quantity,sold_quantity";
const number = (value) => (value == null ? "—" : Number(value).toLocaleString("es-AR"));

async function readFull(supabase) {
  return readPages(() => supabase.from("ml_items").select(FULL_COLUMNS).eq("logistic_type", "fulfillment").order("id"));
}

// ¿Ya hay stock de Full guardado? (si las columnas no existen, la consulta falla y queda en false).
// 03/12: foto diaria de Full (ml_full_history), últimos 75 días. Sin la tabla, vacío.
export function readHistory(supabase) {
  const desde = new Date(Date.now() - 75 * 86400000).toISOString().slice(0, 10);
  return readPages(() => supabase.from("ml_full_history").select("day,id,stock,sold_total").gte("day", desde).order("day")).catch(() => []);
}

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
    Promise.all([readFull(supabase), readPages(() => supabase.from("ml_item_economics").select("id,units_30d").order("id")).catch(() => []), minimos, readHistory(supabase)])
      .then(([items, economics, mins, history]) => { if (alive) setState({ status: "ready", items, economics, minimos: mins, history }); })
      .catch(() => { if (alive) setState({ status: "error", items: [], economics: [] }); });
    return () => { alive = false; };
  }, [supabase]);
  const rows = useMemo(() => fullStockRows({ items: state.items, economics: state.economics, nickname, seller }), [state, nickname, seller]);
  const accounts = useMemo(() => fullByAccount(rows), [rows]);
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
      <FullTablero items={state.items} economics={state.economics} nickname={nickname} seller={seller} minimos={state.minimos || {}} history={state.history || []} />
      <details className="full-detalle">
        <summary>Stock en Full por publicación ({rows.length})</summary>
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
      </details>
    </div>
  );
}
