// Productos → «Costos y kits» (29/11): el costo de cada SKU en un solo lugar (última compra > Contabilium) y el costo
// de los kits que se arman en Dosificado (suma de sus componentes). Solo mira; el costo de compra se carga solo al
// recibir una orden de compra con costo.
import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { conteoDb } from "./logistica/conteo-db.js";
import { adminFetch } from "./admin-api.mjs";
import { Pager, usePaged } from "./Pager.jsx";
import { SOURCE_LABEL, costIndex, kitCost } from "./product-costs.mjs";
import { loadDollar } from "./product-hub-data.js";
import { normCode } from "./quote-stock.mjs";

const usd = (value) => (value == null ? "—" : `USD ${Number(value).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const ars = (value) => `$ ${Math.round(Number(value) || 0).toLocaleString("es-AR")}`;
const plain = (value) => String(value || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

async function readAll(build) {
  const out = [];
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await build().range(from, from + 999);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export function ProductCosts({ supabase, isAdmin = false }) {
  const [pulling, setPulling] = useState("");
  const [state, setState] = useState({ loading: true, costs: [], kits: [], rate: 0, error: "" });
  const [tab, setTab] = useState("skus");
  const [text, setText] = useState("");
  const [source, setSource] = useState("");
  useEffect(() => {
    if (!supabase) return undefined;
    let alive = true;
    (async () => {
      try {
        const [costs, kitsResult, dollar] = await Promise.all([
          readAll(() => supabase.from("product_costs").select("sku,name,cost,currency,source,company,detail,updated_at").order("sku")),
          conteoDb().from("dosif_catalogo").select("sku,descripcion,componentes").eq("tipo", "kit").eq("activo", true).then((result) => result, () => ({ data: [] })),
          loadDollar(),
        ]);
        if (alive) setState({ loading: false, costs, kits: kitsResult.data || [], rate: dollar?.rate || 0, error: "" });
      } catch (failure) { if (alive) setState((current) => ({ ...current, loading: false, error: failure.message || String(failure) })); }
    })();
    return () => { alive = false; };
  }, [supabase]);
  const index = useMemo(() => costIndex(state.costs), [state.costs]);
  const words = plain(text.trim());
  const skuRows = useMemo(() => state.costs.filter((row) => (!source || row.source === source) && (!words || plain(`${row.sku} ${row.name}`).includes(words))), [state.costs, source, words]);
  const kitRows = useMemo(() => state.kits.map((kit) => ({ kit, result: kitCost(kit, index, { rate: state.rate }) }))
    .filter(({ kit }) => !words || plain(`${kit.sku} ${kit.descripcion} ${(kit.componentes || []).map((c) => c.sku).join(" ")}`).includes(words))
    .sort((a, b) => (a.result.cost == null) - (b.result.cost == null) || String(a.kit.sku).localeCompare(String(b.kit.sku))), [state.kits, index, state.rate, words]);
  const skuPaged = usePaged(skuRows, 25, `${text}|${source}`);
  const kitPaged = usePaged(kitRows, 20, text);
  const counts = useMemo(() => state.costs.reduce((acc, row) => { acc[row.source] = (acc[row.source] || 0) + 1; return acc; }, {}), [state.costs]);
  const kitsReady = kitRows.filter((row) => row.result.cost != null).length;
  if (!supabase) return <section className="panel"><p className="muted">Costos necesita la conexión en línea.</p></section>;
  return (
    <section className="panel product-costs">
      <span className="eyebrow">Productos</span>
      <h2>Costos y kits</h2>
      <p className="muted small">El costo de cada SKU en un solo lugar: si llegó por una orden de compra con costo, manda esa (la última); si no, el de Contabilium (se copia todas las madrugadas). Los kits que se arman en Dosificado se calculan con sus componentes por kilo{state.rate ? `; lo que está en pesos se pasa al dólar BNA ${ars(state.rate)}` : ""}.</p>
      {isAdmin && <p className="small"><button type="button" className="secondary" disabled={pulling === "…"} onClick={async () => {
        setPulling("…");
        let total = 0;
        for (let round = 0; round < 12; round += 1) {
          const response = await adminFetch({ action: "contabilium", op: "costs" }).catch(() => null);
          const body = await response?.json().catch(() => ({}));
          if (!response?.ok) { setPulling(`No se pudo: ${body?.error || "sin respuesta"}`); return; }
          total += body.saved || 0;
          setPulling(`Leyendo… ${total} costos`);
          if (body.done) break;
        }
        setPulling(`Listo: ${total} costos leídos. Recargá la pantalla para verlos.`);
      }}>Traer costos de Contabilium ahora</button> {pulling && pulling !== "…" ? <span className="muted">{pulling}</span> : pulling ? <span className="muted">Leyendo…</span> : null}</p>}
      <div className="segmented" role="tablist" aria-label="Costos">
        <button type="button" role="tab" aria-selected={tab === "skus"} className={tab === "skus" ? "selected" : ""} onClick={() => setTab("skus")}>Por SKU <span className="muted">{state.costs.length}</span></button>
        <button type="button" role="tab" aria-selected={tab === "kits"} className={tab === "kits" ? "selected" : ""} onClick={() => setTab("kits")}>Kits de Dosificado <span className="muted">{kitsReady}/{state.kits.length}</span></button>
      </div>
      <div className="billing-filters">
        <label className="search"><Search size={15} /><input value={text} onChange={(event) => setText(event.target.value)} placeholder="SKU o producto" aria-label="Buscar" /></label>
        {tab === "skus" && <select value={source} onChange={(event) => setSource(event.target.value)} aria-label="Fuente"><option value="">Todas las fuentes</option>{["compra", "contabilium", "manual"].map((id) => <option key={id} value={id}>{SOURCE_LABEL[id]} ({counts[id] || 0})</option>)}</select>}
      </div>
      {state.error ? <p className="form-notice">No se pudo leer: {state.error}</p> : state.loading ? <p className="muted">Cargando…</p> : tab === "skus" ? (
        state.costs.length === 0 ? <p className="muted">Todavía no hay costos: se copian de Contabilium la primera madrugada (o al recibir una orden de compra con costo).</p> : (
          <>
            <div className="table-scroll"><table className="billing-table">
              <thead><tr><th>Producto</th><th>Fuente</th><th className="num">Costo</th><th className="num">En USD</th><th>Actualizado</th></tr></thead>
              <tbody>{skuPaged.rows.map((row) => (
                <tr key={row.sku}>
                  <td data-label="Producto"><strong>{row.sku}</strong>{row.name ? <><br /><span className="muted small">{row.name}</span></> : null}</td>
                  <td data-label="Fuente" className="small">{SOURCE_LABEL[row.source] || row.source}{row.source === "compra" && row.detail?.orden ? <><br /><span className="muted">{row.detail.orden}{row.detail.proveedor ? ` · ${row.detail.proveedor}` : ""}</span></> : row.company ? <><br /><span className="muted">{row.company}</span></> : null}</td>
                  <td data-label="Costo" className="num">{row.currency === "ARS" ? ars(row.cost) : usd(row.cost)}</td>
                  <td data-label="En USD" className="num">{row.currency === "ARS" ? (state.rate ? usd(row.cost / state.rate) : "—") : usd(row.cost)}</td>
                  <td data-label="Actualizado" className="small">{row.updated_at ? new Date(row.updated_at).toLocaleDateString("es-AR") : "—"}</td>
                </tr>
              ))}</tbody>
            </table></div>
            <Pager paged={skuPaged} label="costos" />
          </>
        )
      ) : (
        <>
          <ul className="kit-costs">
            {kitPaged.rows.map(({ kit, result }) => (
              <li key={kit.sku}>
                <div className="kit-head"><span><strong>{kit.descripcion || kit.sku}</strong><br /><span className="muted small">{kit.sku}</span></span>
                  <span className="num">{result.cost != null ? <><strong>{usd(result.cost)}</strong>{result.estimated ? <><br /><span className="muted small" title="Algún componente no dice cuántos kilos trae: se tomó su costo como por kilo.">estimado</span></> : null}</> : <span className="quote-warn small">Falta el costo de {result.missing.join(", ")}</span>}</span>
                </div>
                <ul className="kit-parts small">{(kit.componentes || []).map((component) => {
                  const part = result.parts.find((item) => normCode(item.sku) === normCode(component.sku));
                  return <li key={component.sku}><span>{component.kg} kg · {component.descripcion || component.sku} <span className="muted">({component.sku})</span></span><span>{part ? `${usd(part.amount)} (${usd(part.perKg)}/kg)` : <span className="muted">sin costo</span>}</span></li>;
                })}</ul>
              </li>
            ))}
          </ul>
          {kitRows.length === 0 && <p className="muted">No hay kits con ese filtro.</p>}
          <Pager paged={kitPaged} label="kits" />
        </>
      )}
    </section>
  );
}
