import { useEffect, useMemo, useState } from "react";
import { ExternalLink } from "lucide-react";
import { AccountTag } from "./MlAccountTag.jsx";
import { Pager, usePaged } from "./Pager.jsx";
import { readPages } from "./read-pages.mjs";
import { SKU_PROBLEMS, filterSkuProblems, problemLabel, skuProblems, skuProblemsCsv } from "./ml-sku-view.mjs";

// Mercado Libre → SKU (02/12): una sola sección para ordenar los SKU (antes repartida en «Ordenar los SKU de ML»,
// «Mismo SKU, mismo producto», «SKU de ML sin producto» y «SKU repetidos»). Solo lee; se corrige en Mercado Libre.
const number = (value) => (Number(value) || 0).toLocaleString("es-AR");
const today = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const link = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(link); link.click(); link.remove(); URL.revokeObjectURL(url);
}

export function MlSku({ supabase, items = [], seller = "", nickname = {} }) {
  const [catalogSkus, setCatalogSkus] = useState(null);
  const [problem, setProblem] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    let alive = true;
    if (!supabase?.from) { setCatalogSkus([]); return undefined; }
    readPages(() => supabase.from("catalog_variants").select("sku").order("id"))
      .then((rows) => { if (alive) setCatalogSkus(rows.map((row) => row.sku)); })
      .catch(() => { if (alive) setCatalogSkus([]); });
    return () => { alive = false; };
  }, [supabase]);
  const result = useMemo(() => skuProblems({ items: items.filter((item) => !seller || String(item.seller_id) === String(seller)), catalogSkus: catalogSkus || [], nickname }), [items, seller, catalogSkus, nickname]);
  const shown = useMemo(() => filterSkuProblems(result.rows, { problem, query }), [result.rows, problem, query]);
  const paged = usePaged(shown, 25, [problem, query, seller].join("|"));
  if (catalogSkus === null) return <div className="ml-skeleton" role="status" aria-label="Cargando SKU"><i /><i /><i /></div>;
  return (
    <div className="content-stack">
      <section className="metric-grid ml-metric-grid ml-sku-counts">
        {SKU_PROBLEMS.map(([key, label]) => (
          <button key={key} type="button" className={`metric-card ml-sku-card ${problem === key ? "selected" : ""}`} aria-pressed={problem === key} onClick={() => setProblem(problem === key ? "" : key)}>
            <span>{label}</span><strong>{number(result.counts[key])}</strong>
          </button>
        ))}
      </section>
      <section className="panel">
        <div className="panel-head">
          <div><h2>SKU para corregir ({number(shown.length)})</h2><p className="muted small">Se corrigen en Mercado Libre; acá se acomodan solos en la próxima actualización.</p></div>
          <button type="button" className="secondary" disabled={!shown.length} onClick={() => download(`sku-mercado-libre-${today()}.csv`, skuProblemsCsv(shown))}>Descargar hoja ({number(shown.length)})</button>
        </div>
        <div className="cleanup-filters ml-list-filters">
          <label>Problema
            <select value={problem} onChange={(event) => setProblem(event.target.value)}>
              <option value="">Todos ({number(result.rows.length)})</option>
              {SKU_PROBLEMS.map(([key, label]) => <option key={key} value={key}>{label} ({number(result.counts[key])})</option>)}
            </select>
          </label>
          <label>Buscar
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="SKU, título o MLA" />
          </label>
        </div>
        {shown.length === 0 ? <p className="muted">Nada para corregir con ese filtro.</p> : (
          <div className="table-scroll"><table className="sales-history-table ml-board-table ml-sku-table">
            <thead><tr><th>Problema</th><th>SKU</th><th>Publicación</th><th>Qué hacer</th><th className="num">Vendidas</th></tr></thead>
            <tbody>{paged.rows.map((row) => (
              <tr key={row.key}>
                <td data-label="Problema"><span className="badge warn">{problemLabel(row.problem)}</span></td>
                <td data-label="SKU"><strong>{row.sku || "—"}</strong></td>
                <td data-label="Publicación">{row.items.slice(0, 3).map((item) => (
                  <div key={item.id} className="ml-sku-item"><a href={item.permalink} target="_blank" rel="noreferrer">{String(item.title || item.id).slice(0, 60)} <ExternalLink size={11} /></a> <AccountTag name={nickname[item.seller_id] || item.seller_id} /></div>
                ))}{row.items.length > 3 && <small className="muted">y {row.items.length - 3} más</small>}</td>
                <td data-label="Qué hacer">{row.todo}</td>
                <td data-label="Vendidas" className="num">{number(row.sold)}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
        <Pager paged={paged} label="filas" />
      </section>
    </div>
  );
}
