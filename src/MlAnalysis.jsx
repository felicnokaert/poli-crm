import { useEffect, useMemo, useState } from "react";
import { Download, Search } from "lucide-react";
import { Pager, usePaged } from "./Pager.jsx";
import { AccountTag } from "./MlAccountTag.jsx";
import { Empty } from "./ui-primitives";
import { readPages } from "./read-pages.mjs";
import { ANALYSIS_DAYS, analysisCsv, mlAnalysis } from "./ml-analysis.mjs";

// Mercado Libre → Resumen → Análisis (6/12, Felipe: «tipo Nubimetrics»). Cómo se reparte lo vendido en 30 días por la
// cuenta elegida arriba: categoría, envío gratis, logística, exposición y regla 80/20, más la tabla de publicaciones
// para exportar. El día por día (ventas, visitas, conversión) está en Resumen. Solo lee.

const money = (value) => (typeof value === "number" ? value.toLocaleString("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 }) : "—");
const number = (value) => (typeof value === "number" ? value.toLocaleString("es-AR") : "—");
const pct = (value) => `${Math.round((value || 0) * 100)} %`;
// Paleta categórica validada (la misma de Gerencia → Explorar: --xp-1..6, con su versión oscura). Orden fijo; «Otras» gris.
const SLICE_VARS = ["var(--xp-1)", "var(--xp-2)", "var(--xp-3)", "var(--xp-4)", "var(--xp-5)", "var(--xp-6)"];
const sliceColor = (slice, index) => (slice.other || slice.label === "Sin dato" ? "var(--xp-otros)" : SLICE_VARS[index % SLICE_VARS.length]);

async function loadAnalysisData(supabase) {
  const [items, economics, trends] = await Promise.all([
    readPages(() => supabase.from("ml_items").select("id,seller_id,title,permalink,status,price,currency,sku,category_id,listing_type,logistic_type,shipping").eq("status", "active").order("id")),
    readPages(() => supabase.from("ml_item_economics").select("id,seller_id,units_30d,revenue_30d").order("id")),
    supabase.from("ml_trends").select("category_id,category_name").limit(200).then((result) => result.data || [], () => []),
  ]);
  const categories = Object.fromEntries((trends || []).filter((row) => row.category_id && row.category_name).map((row) => [row.category_id, row.category_name]));
  return { items: items || [], economics: economics || [], categories };
}

/** Dona con porciones separadas por 2 px; cada porción con su tooltip. La leyenda trae el monto y el %. */
export function Donut({ title, data, note = "" }) {
  const R = 42;
  const C = 2 * Math.PI * R;
  const gap = data.slices.length > 1 ? 2 : 0;
  let offset = 0;
  return (
    <article className="ml-an-donut">
      <h3>{title}</h3>
      {data.total > 0 ? (
        <div className="ml-an-donut-body">
          <svg viewBox="0 0 100 100" width="112" height="112" role="img" aria-label={`${title}: ${data.slices.map((slice) => `${slice.label} ${pct(slice.share)}`).join(", ")}`}>
            <circle cx="50" cy="50" r={R} fill="none" stroke="var(--xp-grid)" strokeWidth="14" />
            {data.slices.map((slice, index) => {
              const length = Math.max(0, slice.share * C - gap);
              const dash = <circle key={slice.label} cx="50" cy="50" r={R} fill="none" stroke={sliceColor(slice, index)} strokeWidth="14" strokeDasharray={`${length} ${C - length}`} strokeDashoffset={-offset} transform="rotate(-90 50 50)"><title>{`${slice.label}: ${money(slice.value)} (${pct(slice.share)})`}</title></circle>;
              offset += slice.share * C;
              return dash;
            })}
          </svg>
          <ul className="ml-an-legend">
            {data.slices.map((slice, index) => (
              <li key={slice.label}><i style={{ background: sliceColor(slice, index) }} aria-hidden="true" /><span className="ml-an-legend-label">{slice.label}</span><strong>{pct(slice.share)}</strong><small className="muted">{money(slice.value)}</small></li>
            ))}
          </ul>
        </div>
      ) : <p className="muted small">Sin ventas en los últimos {ANALYSIS_DAYS} días.</p>}
      {note && <p className="muted small">{note}</p>}
    </article>
  );
}

export function MlAnalysis({ supabase, seller = "", nickname = {} }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [onlySelling, setOnlySelling] = useState(true);

  useEffect(() => {
    let alive = true;
    if (!supabase) { setData({ items: [], economics: [], categories: {} }); return undefined; }
    (async () => {
      try {
        const loaded = await loadAnalysisData(supabase);
        if (alive) { setData(loaded); setError(""); }
      } catch {
        if (alive) { setError("No se pudieron leer las publicaciones."); setData({ items: [], economics: [], categories: {} }); }
      }
    })();
    return () => { alive = false; };
  }, [supabase]);

  const analysis = useMemo(() => (data ? mlAnalysis({ ...data, seller }) : null), [data, seller]);
  const shown = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return (analysis?.rows || []).filter((row) => (!onlySelling || row.revenue > 0) && words.every((word) => `${row.title} ${row.sku} ${row.id}`.toLowerCase().includes(word)));
  }, [analysis, query, onlySelling]);
  const paged = usePaged(shown, 25, `${seller}|${query}|${onlySelling}`);

  function exportCsv() {
    const url = URL.createObjectURL(new Blob([`﻿${analysisCsv(shown, nickname)}`], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `mercadolibre-analisis-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  if (!analysis) return <div className="ml-skeleton" role="status" aria-label="Cargando análisis"><i /><i /><i /></div>;
  const { totals, pareto: p } = analysis;
  return (
    <div className="content-stack ml-analysis xp-root">
      {error && <div className="system-message error">{error}</div>}
      <p className="muted small">Últimos {ANALYSIS_DAYS} días · {seller ? nickname[seller] || seller : "todas las cuentas"} · publicaciones activas. Ventas sin cancelaciones, en pesos. El día por día (visitas y conversión) está en Resumen.</p>
      {!analysis.hasEconomics && <div className="system-message">Todavía no hay ventas por publicación guardadas: se llenan solas con la actualización de Mercado Libre (cada 2 h).</div>}
      <section className="metric-grid ml-metric-grid">
        <article className="metric-card"><span>Ventas 30 días</span><strong>{money(totals.revenue)}</strong></article>
        <article className="metric-card"><span>Unidades</span><strong>{number(totals.units)}</strong><small className="muted">{totals.ticket ? `${money(totals.ticket)} por unidad` : ""}</small></article>
        <article className="metric-card"><span>Publicaciones con ventas</span><strong>{number(totals.withSales)}</strong><small className="muted">de {number(totals.active)} activas</small></article>
        <article className="metric-card"><span>Regla 80/20</span><strong>{p.withSales ? `${number(p.top)} publ.` : "—"}</strong><small className="muted">{p.withSales ? `${pct(p.topShare)} de las activas hacen el ${pct(p.revenueShare)} de lo vendido` : "sin ventas"}</small></article>
      </section>
      <section className="ml-an-grid" aria-label="Cómo se reparte lo vendido">
        <Donut title="Por categoría" data={analysis.category} note={analysis.category.slices.some((slice) => /^Categoría MLA/.test(slice.label)) ? "Las categorías sin nombre se ven con su código de Mercado Libre." : ""} />
        <Donut title="Con envío gratis" data={analysis.free} />
        <Donut title="Por logística" data={analysis.logistic} note="Full = depósito de Mercado Libre; Colecta y Drop off = Mercado Envíos; Flex = nuestra moto." />
        <Donut title="Por exposición" data={analysis.listing} note="Premium = cuotas sin interés." />
        <article className="ml-an-donut ml-an-nodata">
          <h3>Con descuento</h3>
          <p className="muted small">Sin dato: Mercado Libre no nos manda el precio anterior de cada publicación, así que no se puede saber cuánto se vendió con descuento.</p>
        </article>
      </section>
      <section className="panel">
        <div className="panel-head">
          <div><span className="eyebrow">Últimos {ANALYSIS_DAYS} días</span><h2>Publicaciones</h2></div>
          <div className="panel-head-actions"><button type="button" className="secondary" onClick={exportCsv} disabled={!shown.length}><Download size={15} /> Exportar</button></div>
        </div>
        <div className="list-toolbar">
          <label className="search"><Search size={15} /><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar título, SKU o MLA" aria-label="Buscar publicación" /></label>
          <label className="check-row"><input type="checkbox" checked={onlySelling} onChange={(event) => setOnlySelling(event.target.checked)} /> Solo las que vendieron</label>
        </div>
        {shown.length === 0 ? <Empty text={analysis.rows.length ? "Ninguna publicación coincide con el filtro." : "No hay publicaciones activas."} /> : (
          <div className="table-scroll"><table className="sales-history-table ml-board-table ml-an-table">
            <thead><tr><th scope="col">Publicación</th><th scope="col" className="num">Ventas</th><th scope="col" className="num">Unidades</th><th scope="col" className="num">Precio</th><th scope="col">Envío gratis</th><th scope="col">Tipo</th><th scope="col">Logística</th></tr></thead>
            <tbody>
              {paged.rows.map((row) => (
                <tr key={row.id}>
                  <td data-label="Publicación">{row.permalink ? <a href={row.permalink} target="_blank" rel="noreferrer">{row.title}</a> : row.title}<div className="muted small">{!seller && <AccountTag name={nickname[row.seller_id] || row.seller_id} />} {row.sku ? `SKU ${row.sku}` : "Sin SKU"}</div></td>
                  <td data-label="Ventas" className="num">{money(row.revenue)}</td>
                  <td data-label="Unidades" className="num">{number(row.units)}</td>
                  <td data-label="Precio" className="num">{money(row.price)}</td>
                  <td data-label="Envío gratis">{row.freeLabel}</td>
                  <td data-label="Tipo">{row.listing}</td>
                  <td data-label="Logística">{row.logistic}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
        <Pager paged={paged} label="publicaciones" />
      </section>
    </div>
  );
}

export default MlAnalysis;
