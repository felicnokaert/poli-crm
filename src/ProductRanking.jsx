import { draftKeys, withoutDraftItems } from "./contabilium-draft.mjs";
import { useEffect, useMemo, useState } from "react";
import { loadNonProductMarks } from "./non-product-data.js";
import { barWidths, catalogIndex, withContabiliumRubros, CHANNELS, LEVELS, MEASURES, PERIODS, rankingCsv, rankItems, sinceDate, weeklySeries } from "./product-ranking.mjs";
import { adminFetch } from "./admin-api.mjs";
import { cargarEliminados, sinEliminados } from "./productos-eliminados.mjs";
import { OfflineNotice } from "./StateNotice.jsx";
import { Pager, usePaged } from "./Pager.jsx";

// 27/11: Ranking de ventas (Contabilium) dentro de Productos. FC y COT suman; NC y NCT restan.
// Los renglones los trae el servidor de madrugada (lib/contabilium-items.mjs → contabilium_items).
import { forget, readPages, remember } from "./read-pages.mjs";
const RANK_PAGE = 25;
const PAGE = 1000;
const money = (value) => `$ ${Math.round(Number(value) || 0).toLocaleString("es-AR")}`;
const units = (value) => `${(Number(value) || 0).toLocaleString("es-AR", { maximumFractionDigits: 1 })} u.`;
const COMPANIES = ["POLIPLAST", "POLIOCHO", "FOAMFACTORY", "COMARG"];

const loadAll = (query) => readPages(query, { size: PAGE, max: 60000 });

// 03/12 (Felipe: «Gerencia demora mucho»): antes se bajaban 370 días de renglones (~13.500 filas, 3,3 MB) para
// mostrar 30 días. Ahora: primero los últimos 32 días (lo que se ve al abrir) y, ya dibujado, el resto hasta 6 meses
// (el período más largo del ranking) en segundo plano. Se lee UNA vez por pestaña (queda en memoria 5 minutos).
export const RANKING_FIRST_DAYS = 32;
// Cada conexión a la base tiene su propia memoria (en las pruebas se usan varias).
const clients = new WeakMap(); let clientCount = 0;
const tagOf = (supabase) => { if (!clients.has(supabase)) clients.set(supabase, ++clientCount); return clients.get(supabase); };
export const RANKING_MAX_DAYS = Math.max(...PERIODS.map(([days]) => days)) + 5;
const ITEM_COLUMNS = "company,comprobante_id,fecha,signo,codigo,nombre,cantidad,neto,neto_usd,canal,rubro,subrubro";
const loadItems = (supabase, since, until = "") => loadAll(() => {
  let query = supabase.from("contabilium_items").select(ITEM_COLUMNS).gte("fecha", since);
  if (until) query = query.lt("fecha", until);
  return query.order("fecha", { ascending: false }).order("company").order("comprobante_id").order("linea");
});
const loadCatalog = (supabase) => remember(`ranking:catalogo:${tagOf(supabase)}`, async () => {
  try {
    const [variants, products] = await Promise.all([
      loadAll(() => supabase.from("catalog_variants").select("sku,product_id").order("id")),
      loadAll(() => supabase.from("catalog_products").select("id,name,family,subfamily").order("id")),
    ]);
    const byId = new Map(products.map((product) => [product.id, product]));
    const catalog = variants.filter((variant) => variant.sku).map((variant) => {
      const product = byId.get(variant.product_id) || {};
      return { sku: variant.sku, name: product.name, family: product.family, subfamily: product.subfamily };
    });
    // 4/12: lo que no está en el catálogo del cotizador toma el rubro de la ficha de Contabilium (si ya se leyó).
    const costs = await loadAll(() => supabase.from("product_costs").select("sku,detail").eq("source", "contabilium").order("sku")).catch(() => []);
    return withContabiliumRubros(catalog, costs);
  } catch { return []; } // sin catálogo: el rubro sale solo de Contabilium
}, { ttlMs: 30 * 60 * 1000 });

/** Primera tanda (lo que se ve al abrir): renglones de los últimos 32 días, borradores y catálogo, a la vez. */
export async function loadRanking(supabase, now = Date.now()) {
  const since = sinceDate(RANKING_FIRST_DAYS, now);
  const day = new Date(now).toISOString().slice(0, 10);
  // 2/12: sin los renglones de borradores de Contabilium (no son ventas).
  const [loaded, drafts, catalog] = await Promise.all([
    remember(`ranking:items:${tagOf(supabase)}:${since}:${day}`, () => loadItems(supabase, since), { ttlMs: 5 * 60 * 1000 }),
    remember(`ranking:borradores:${tagOf(supabase)}`, () => draftKeys(supabase), { ttlMs: 5 * 60 * 1000 }),
    loadCatalog(supabase),
  ]);
  return { items: withoutDraftItems(loaded, drafts), catalog, since, drafts };
}
/** Segunda tanda: lo anterior a `until` hasta 6 meses atrás (para 90 días y 6 meses). */
export async function loadRankingRest(supabase, until, drafts = new Set(), now = Date.now()) {
  const since = sinceDate(RANKING_MAX_DAYS, now);
  const rows = await remember(`ranking:items:${tagOf(supabase)}:${since}:${until}`, () => loadItems(supabase, since, until), { ttlMs: 5 * 60 * 1000 });
  return withoutDraftItems(rows, drafts);
}

function download(text, name) {
  const blob = new Blob([`﻿${text}`], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function SyncButton({ onDone }) {
  const [state, setState] = useState({ busy: false, text: "" });
  const run = async () => {
    setState({ busy: true, text: "Leyendo renglones en Contabilium…" });
    const parts = [];
    for (const company of COMPANIES) {
      try {
        const response = await adminFetch({ action: "contabilium-items", op: "sync", company });
        const body = await response.json().catch(() => ({}));
        parts.push(body.error ? `${company}: ${body.error}` : `${company}: ${body.read || 0} leídos${body.pending ? `, faltan ${body.pending}` : ""}${body.lastError ? ` (${body.lastError})` : ""}`);
      } catch (error) {
        parts.push(`${company}: ${error.message}`);
      }
    }
    setState({ busy: false, text: parts.join(" · ") });
    onDone?.();
  };
  return <p className="small"><button type="button" className="secondary" disabled={state.busy} onClick={run}>{state.busy ? "Leyendo…" : "Traer renglones ahora"}</button> <span className="muted">{state.text}</span></p>;
}

function WeeklyChart({ items, rowKey, level, days, company, channel, catalog, label, onClose }) {
  const [metric, setMetric] = useState("usd");
  const [picked, setPicked] = useState(-1); // 01/12 (Felipe): en el celular no hay «pasar el mouse»: se toca la barra y se ve el valor
  const series = useMemo(() => weeklySeries(items, { key: rowKey, level, days, company, channel, catalog }), [items, rowKey, level, days, company, channel, catalog]);
  const values = series.rows.map((row) => (metric === "units" ? row.units : row.usd));
  const max = Math.max(0, ...values);
  const fmtWeek = (week) => `${week.slice(8, 10)}/${week.slice(5, 7)}`;
  const shownAt = picked >= 0 && picked < series.rows.length ? picked : series.rows.length - 1;
  const current = series.rows[shownAt];
  return (
    <section className="ranking-weekly" aria-label={`Semanas de ${label}`}>
      <div className="ranking-weekly-head">
        <strong>{label}</strong>
        <div className="segmented" role="tablist" aria-label="Medida del gráfico">
          <button type="button" role="tab" aria-selected={metric === "usd"} className={metric === "usd" ? "selected" : ""} onClick={() => setMetric("usd")}>USD</button>
          <button type="button" role="tab" aria-selected={metric === "units"} className={metric === "units" ? "selected" : ""} onClick={() => setMetric("units")}>Unidades</button>
        </div>
        <button type="button" className="secondary" onClick={onClose}>Cerrar</button>
      </div>
      {current && <p className="ranking-readout small" role="status">Semana del <b>{fmtWeek(current.week)}</b>: <b>{money(current.usd)}</b> · {units(current.units)}{picked < 0 ? <span className="muted"> · tocá una barra para ver otra semana</span> : null}</p>}
      <div className="ranking-weeks" aria-label="Ventas por semana">
        {series.rows.map((row, index) => (
          <button type="button" key={row.week} className={`ranking-week${index === shownAt ? " is-picked" : ""}`} aria-pressed={index === shownAt} aria-label={`Semana del ${fmtWeek(row.week)}: ${money(row.usd)}, ${units(row.units)}`} title={`Semana del ${fmtWeek(row.week)}: ${money(row.usd)} · ${units(row.units)}`} onClick={() => setPicked(index)}>
            <i style={{ height: `${max > 0 && values[index] > 0 ? Math.max(3, (values[index] / max) * 100) : 0}%` }} />
            <span>{fmtWeek(row.week)}</span>
          </button>
        ))}
      </div>
      {series.byCompany.length > 1 && <p className="muted small">Por razón social: {series.byCompany.map((row) => `${row.name} ${money(row.usd)}`).join(" · ")}</p>}
    </section>
  );
}

export function ProductRanking({ supabase, isAdmin = false }) {
  const [state, setState] = useState({ status: "loading", items: [], catalog: [] });
  const [reload, setReload] = useState(0);
  const [days, setDays] = useState(30);
  const [open, setOpen] = useState(null);
  const [level, setLevel] = useState("producto");
  const [measure, setMeasure] = useState("usd");
  const [channel, setChannel] = useState("");
  const [company, setCompany] = useState("");
  const [rubro, setRubro] = useState("");
  const [subrubro, setSubrubro] = useState("");
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!supabase?.from) { setState({ status: "offline", items: [], catalog: [] }); return undefined; }
    let alive = true;
    loadRanking(supabase)
      .then((data) => {
        if (!alive) return;
        setState({ status: "ready", items: data.items, catalog: data.catalog, complete: false });
        // Ya dibujado: el resto (90 días y 6 meses) en segundo plano.
        loadRankingRest(supabase, data.since, data.drafts)
          .then((rest) => { if (alive) setState((current) => ({ ...current, items: [...current.items, ...rest], complete: true })); })
          .catch(() => { if (alive) setState((current) => ({ ...current, complete: true, restFailed: true })); });
      })
      .catch((error) => {
        if (!alive) return;
        const missing = /contabilium_items|does not exist|PGRST205|42P01/i.test(`${error?.code || ""} ${error?.message || ""}`);
        setState({ status: missing ? "missing" : "error", items: [], catalog: [] });
      });
    return () => { alive = false; };
  }, [supabase, reload]);

  const index = useMemo(() => catalogIndex(state.catalog), [state.catalog]);
  // 01/12 (Felipe): lo eliminado en Stock (traslado, mano de obra, envío, ajuste…) no entra al ranking
  const [eliminados, setEliminados] = useState(new Set());
  useEffect(() => { cargarEliminados(supabase).then((r) => setEliminados(r.set)).catch(() => {}); }, [supabase]);
  const items = useMemo(() => sinEliminados(state.items, eliminados, "codigo"), [state.items, eliminados]);
  // 03/12: lo marcado como «No es producto» en Stock → Clasificar tampoco entra (además de la lista fija de non-product.mjs).
  const [marked, setMarked] = useState(null);
  useEffect(() => { loadNonProductMarks(supabase).then(setMarked).catch(() => {}); }, [supabase]);
  const result = useMemo(() => rankItems(items, { days, level, measure, channel, company, rubro, subrubro, query, catalog: index, marked }), [items, days, level, measure, channel, company, rubro, subrubro, query, index, marked]);
  // 6/12 (Felipe): por páginas (1 · 2 · 3 …). Las barras se miden contra el primero de TODA la lista, no de la página.
  const paged = usePaged(result.rows, RANK_PAGE, [days, level, measure, channel, company, rubro, subrubro, query].join("|"));
  const shown = paged.rows;
  const allWidths = useMemo(() => barWidths(result.rows, measure), [result.rows, measure]);
  const widths = allWidths.slice((paged.page - 1) * RANK_PAGE, (paged.page - 1) * RANK_PAGE + shown.length);
  const fmt = measure === "unidades" ? units : money;

  if (state.status === "loading") return <div className="ml-skeleton" role="status" aria-label="Cargando"><i /><i /><i /></div>;
  if (state.status === "offline") return <OfflineNotice what="El ranking" />;
  if (state.status === "missing" || state.status === "error") return (
    <section className="panel">
      <p className="muted">{state.status === "missing" ? "Todavía no está la tabla de renglones de Contabilium (falta aplicar la migración contabilium_items)." : "No se pudieron leer las ventas. Probá de nuevo en un rato."}</p>
    </section>
  );

  const periodLabel = PERIODS.find(([value]) => value === days)?.[1] || "";
  return (
    <section className="panel ranking">
      <div className="panel-head"><div><span className="eyebrow">Ventas de Contabilium</span><h2>Ranking de {LEVELS.find(([key]) => key === level)?.[1].toLowerCase()}</h2>
        <p className="muted small">{periodLabel}: {money(result.totalNet)} · {units(result.totalUnits)}{result.noUsd ? ` ${result.noUsd} renglones todavía sin el dólar calculado.` : ""}</p></div></div>
      {isAdmin && <SyncButton onDone={() => { forget("ranking:items"); setReload((value) => value + 1); }} />}
      {state.items.length === 0 ? <p className="muted">Todavía no hay renglones leídos de Contabilium. Se traen solos de madrugada{isAdmin ? " o con «Traer renglones ahora»" : ""}.</p> : <>
        <div className="ranking-filters">
          <div className="segmented" role="tablist" aria-label="Período">
            {PERIODS.map(([value, label]) => <button key={value} type="button" role="tab" aria-selected={days === value} className={days === value ? "selected" : ""} onClick={() => setDays(value)}>{label}</button>)}
          </div>
          <div className="segmented" role="tablist" aria-label="Qué se ordena">
            {LEVELS.map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={level === key} className={level === key ? "selected" : ""} onClick={() => setLevel(key)}>{label}</button>)}
          </div>
          <div className="segmented" role="tablist" aria-label="Canal">
            {CHANNELS.map(([key, label]) => <button key={key || "todo"} type="button" role="tab" aria-selected={channel === key} className={channel === key ? "selected" : ""} onClick={() => setChannel(key)}>{label}</button>)}
          </div>
          <div className="segmented" role="tablist" aria-label="Medida">
            {MEASURES.map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={measure === key} className={measure === key ? "selected" : ""} onClick={() => setMeasure(key)}>{label}</button>)}
          </div>
        </div>
        <div className="ranking-filters">
          <select value={company} onChange={(event) => setCompany(event.target.value)} aria-label="Razón social"><option value="">Todas las razones sociales</option>{result.options.companies.map((item) => <option key={item} value={item}>{item}</option>)}</select>
          <select value={rubro} onChange={(event) => { setRubro(event.target.value); setSubrubro(""); }} aria-label="Rubro"><option value="">Todos los rubros</option>{result.options.rubros.map((item) => <option key={item} value={item}>{item}</option>)}</select>
          <select value={subrubro} onChange={(event) => setSubrubro(event.target.value)} aria-label="Subrubro"><option value="">Todos los subrubros</option>{result.options.subrubros.map((item) => <option key={item} value={item}>{item}</option>)}</select>
          <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar SKU o producto" aria-label="Buscar en el ranking" />
        </div>
        {days > RANKING_FIRST_DAYS && !state.complete ? <div className="ml-skeleton" role="status" aria-label={`Cargando ${periodLabel}`}><i /><i /><i /></div> : result.rows.length === 0 ? <p className="muted">{state.restFailed && days > RANKING_FIRST_DAYS ? "No se pudieron leer las ventas más viejas. Probá de nuevo en un rato." : "No hay ventas con ese filtro en el período."}</p> : <>
          <ol className="ranking-bars" aria-label={`Ranking por ${measure === "unidades" ? "unidades" : "facturado"}`}>
            {shown.map((row, position) => (
              <li key={row.key} className={`ranking-bar${open === row.key ? " is-open" : ""}`} role="button" tabIndex={0} onClick={() => setOpen(open === row.key ? null : row.key)} onKeyDown={(event) => { if (event.key === "Enter") setOpen(open === row.key ? null : row.key); }} title={`${row.label}: ${money(row.net)} · ${units(row.units)}${row.credits ? ` · ${row.credits} nota(s) de crédito` : ""}`}>
                <span className="ranking-pos">{row.rank}</span>
                <span className="ranking-name"><strong>{row.label}</strong>{level === "producto" && <span className="muted small"> {row.sku}{row.rubro ? ` · ${row.rubro}` : ""}</span>}{level === "subrubro" && <span className="muted small"> {row.rubro}</span>}</span>
                <span className="ranking-track" aria-hidden="true"><i style={{ width: `${widths[position]}%` }} /></span>
                <span className="ranking-value">{fmt(measure === "unidades" ? row.units : row.net)} <span className="muted small">{Math.round(row.share * 1000) / 10}%</span></span>
              </li>
            ))}
          </ol>
          <Pager paged={paged} label={level === "producto" ? "productos" : level === "rubro" ? "rubros" : "subrubros"} />
          {open && <WeeklyChart items={state.items} rowKey={open} level={level} days={days} company={company} channel={channel} catalog={index} label={result.rows.find((row) => row.key === open)?.label || ""} onClose={() => setOpen(null)} />}
          <p className="small">
                        <button type="button" className="secondary" onClick={() => download(rankingCsv(result.rows, level), `ranking-${level}-${days}d.csv`)}>Descargar CSV</button>
          </p>
        </>}
      </>}
    </section>
  );
}
