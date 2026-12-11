// 11/12 (Felipe: «que Diego tenga una comparativa de los SKU de Mercado Libre, Shopify y Contabilium completa»):
// Productos → Comparativa de SKU. Usa la MISMA lectura que la lista de Productos (loadProductHub, con su memoria de
// 10 min), así no se baja nada dos veces. Lógica en src/sku-compare.mjs. Solo mira: no cambia nada en ningún sistema.
import { useEffect, useMemo, useState } from "react";
import { Pager, usePaged } from "./Pager.jsx";
import { cachedHub, loadProductHub } from "./product-hub-data.js";
import { COMPARE_FILTERS, buildSkuComparison, companyLabel, comparisonCounts, comparisonCsv, filterComparison } from "./sku-compare.mjs";
import { OfflineNotice } from "./StateNotice.jsx";

const qty = (value) => Number(value).toLocaleString("es-AR", { maximumFractionDigits: 1 });
const HINTS = {
  "falta-cb": "Está en Mercado Libre o Shopify y no en Contabilium: no se puede facturar con ese SKU.",
  "solo-cb": "Vende o tiene stock en Contabilium y no está publicado en Mercado Libre ni en Shopify.",
  nombre: "El nombre de Contabilium no se parece al del cotizador (o de Shopify), o cambia entre empresas.",
  casi: "Hay un SKU parecido en el otro lado (0.750 = 750, un guion o una letra de diferencia): puede ser un error de tipeo.",
  ok: "Está en Contabilium y en algún canal con el mismo SKU y un nombre parecido.",
};

function Mark({ on, label }) {
  return on ? <span className="skc-yes" aria-label={`${label}: sí`}>✓</span> : <span className="skc-no" aria-label={`${label}: no`}>—</span>;
}

function download(name, text) {
  const url = URL.createObjectURL(new Blob(["﻿" + text], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url; link.download = name;
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function stockText(stock) {
  if (!stock) return "—";
  const parts = [];
  if (stock.vd != null) parts.push(`VD ${qty(stock.vd)}`);
  if (stock.mdq != null) parts.push(`MdP ${qty(stock.mdq)}`);
  if (stock.gen != null && stock.gen !== 0) parts.push(`sin depósito ${qty(stock.gen)}`);
  return { total: qty(stock.total), detail: parts.join(" · ") };
}

export function SkuComparison({ supabase }) {
  const [state, setState] = useState(() => { const cached = cachedHub(); return cached?.contabilium ? { status: "ready", data: cached } : { status: "loading", data: null }; });
  const [filter, setFilter] = useState("falta-cb");
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (state.status === "ready") return undefined;
    if (!supabase?.from) { setState({ status: "offline", data: null }); return undefined; }
    let alive = true;
    loadProductHub(supabase).then((data) => { if (alive) setState({ status: "ready", data }); }).catch(() => { if (alive) setState({ status: "error", data: null }); });
    return () => { alive = false; };
  }, [supabase, state.status]);

  const rows = useMemo(() => (state.data?.contabilium?.map ? buildSkuComparison(state.data.rows || [], state.data.contabilium.map) : []), [state.data]);
  const counts = useMemo(() => comparisonCounts(rows), [rows]);
  const list = useMemo(() => filterComparison(rows, { filter, query }), [rows, filter, query]);
  const paged = usePaged(list, 50, `${filter}|${query}`);

  if (state.status === "loading") return <div className="ml-skeleton" role="status" aria-label="Cargando"><i /><i /><i /></div>;
  if (state.status === "offline") return <OfflineNotice what="la comparativa de SKU" />;
  if (state.status === "error") return <section className="panel"><p className="muted">No se pudieron leer los productos. Probá de nuevo en un rato.</p></section>;
  if (!state.data?.contabilium?.ok) return <section className="panel"><p className="muted">No se pudo leer Contabilium (catálogo, stock o ventas). Probá de nuevo en un rato.</p></section>;

  const stockAt = state.data.contabilium.stockAt;
  return (
    <section className="panel sku-compare">
      <div className="panel-head">
        <div>
          <h2>Comparativa de SKU</h2>
          <p className="muted small">Cotizador, Mercado Libre (publicaciones activas de todas las cuentas), Shopify y Contabilium (las 4 empresas), por SKU. Stock de Contabilium{stockAt ? ` al ${new Date(stockAt).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}` : ""}; vendidas de Contabilium del último mes y de 3 meses (incluye lo facturado de Mercado Libre). Solo mira: lo que no coincide se corrige en cada sistema.</p>
        </div>
        <div className="panel-head-actions"><button type="button" className="secondary" disabled={!list.length} onClick={() => download(`comparativa-sku-${filter}.csv`, comparisonCsv(list))}>Descargar CSV</button></div>
      </div>
      <div className="ph-toolbar">
        <input type="search" placeholder="Buscar por SKU o nombre" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Buscar SKU" />
      </div>
      <div className="ph-chips-filtro" role="group" aria-label="Filtro de la comparativa">
        {COMPARE_FILTERS.map(([key, label]) => <button key={key} type="button" className={`ph-chip-f${filter === key ? " selected" : ""}`} aria-pressed={filter === key} onClick={() => setFilter(key)}>{label} <b>{counts[key] || 0}</b></button>)}
      </div>
      {HINTS[filter] ? <p className="muted small">{HINTS[filter]}</p> : null}
      {list.length === 0 ? <p className="muted">No hay SKU con ese filtro.</p> : (
        <div className="table-scroll"><table className="sales-history-table ml-board-table skc-table">
          <thead><tr><th>SKU y nombre</th><th>Cotizador</th><th>ML</th><th>Shopify</th><th>Contabilium</th><th>Empresas</th><th>Stock Contabilium</th><th>Vendidas Contabilium 30 d / 90 d</th></tr></thead>
          <tbody>{paged.rows.map((item) => {
            const stock = stockText(item.cb?.stock);
            return (
              <tr key={item.sku}>
                <td className="skc-main">
                  <strong className="skc-sku">{item.sku}</strong> <span>{item.name}</span>
                  {item.names.contabilium && item.names.contabilium !== item.name ? <span className="muted small skc-sub">En Contabilium: {item.names.contabilium}</span> : null}
                  {item.notes.map((note) => <span key={note} className="small skc-note">{note}</span>)}
                </td>
                <td data-label="Cotizador"><Mark on={item.in.cotizador} label="Cotizador" /></td>
                <td data-label="ML"><Mark on={item.in.ml} label="Mercado Libre" />{item.units30ml ? <span className="muted small"> {item.units30ml} u. 30 d</span> : null}</td>
                <td data-label="Shopify"><Mark on={item.in.shopify} label="Shopify" /></td>
                <td data-label="Contabilium"><Mark on={item.in.contabilium} label="Contabilium" /></td>
                <td data-label="Empresas">{item.cb?.companies?.length ? item.cb.companies.map(companyLabel).join(", ") : "—"}</td>
                <td data-label="Stock">{typeof stock === "string" ? stock : <>{stock.total}{stock.detail ? <span className="muted small skc-sub">{stock.detail}</span> : null}</>}</td>
                <td data-label="Vendidas 30 / 90 d">{item.cb ? `${qty(item.cb.u30)} / ${qty(item.cb.u90)}` : "—"}</td>
              </tr>
            );
          })}</tbody>
        </table></div>
      )}
      <Pager paged={paged} label="SKU" />
    </section>
  );
}
