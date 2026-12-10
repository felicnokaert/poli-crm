import { Pager, usePaged } from "./Pager.jsx";
import { OfflineNotice } from "./StateNotice.jsx";
import { canSee } from "./module-access.mjs";
import { TACOS_STATE, TACOS_TARGET, tacosFor } from "./ml-tacos.mjs";
import { useEffect, useMemo, useState } from "react";
import { MlImprove } from "./MlImprove.jsx";
import { MlFixPanel } from "./MlFixPanel.jsx";
import { MlCompetition, MlTrends } from "./MlCompetition.jsx";
import { MlEconomics } from "./MlEconomics.jsx";
import { MlSku } from "./MlSku.jsx";
import { MlFull, useFullAvailable } from "./MlFull.jsx";
import { RefreshButton } from "./RefreshButton.jsx";
import { useLiveTables } from "./hooks/useLiveTables.js";
import { adminFetch } from "./admin-api.mjs";
import { ArrowDownRight, ArrowUpRight, Clapperboard, Eye, MessageCircleQuestion, PauseCircle, Percent, PlayCircle, Search, ShoppingBag, Store, Wallet } from "lucide-react";
import { ACCOUNT_COLORS, ML_ISSUES, ML_SORTS, ML_STATUS, accountTone, countQuestions, filterBoard, issueName, issuesOf, statusLabel, summarizeBoard, variantsWithoutSku } from "./ml-board.mjs";
import { AccountTag } from "./MlAccountTag.jsx";
import { CHART_METRICS, DailyChart } from "./DailyChart.jsx";
import { MEDAL, PERIODS, REPUTATION, change, combineMetrics, latestBySeller, periodStats } from "./ml-summary.mjs";
import { Empty } from "./ui-primitives";
import { descriptionGaps, faqText } from "./ml-faq.mjs";
import { MlAds } from "./MlAds.jsx";
import { MlQuestions } from "./MlQuestions.jsx";
import { MlAnalysis } from "./MlAnalysis.jsx";
import Reclamos from "./logistica/Reclamos.jsx";
import { ML_SECTIONS, ML_TABS } from "./screen-tabs.mjs";
import MlToday from "./MlToday.jsx";
import { readPages } from "./read-pages.mjs";

// Ventas → Mercado Libre (21/10): Resumen (como el de Mercado Libre: ventas, visitas, conversión, preguntas,
// reputación y qué atender, en 7/14/30 días contra el período anterior) y Publicaciones de las 3 cuentas.
// Solo muestra lo que se trajo de Mercado Libre (actualización diaria y Configuración → Datos y conexiones); no cambia nada allá.
const PAGE = 100;
let lastBoard = null;
const COLUMNS = "id,seller_id,title,permalink,status,price,currency,sold_quantity,available_quantity,pictures_count,health,thumbnail,description_length,item_updated_at,visits_7d,visits_30d,clips_count,sku,variation_skus,variations_count";
const money = (value, currency) => (typeof value === "number" ? value.toLocaleString("es-AR", { style: "currency", currency: currency || "ARS", maximumFractionDigits: 0 }) : "—");
const number = (value) => (typeof value === "number" ? value.toLocaleString("es-AR") : "—");
const percent = (value) => (typeof value === "number" ? `${(value * 100).toLocaleString("es-AR", { maximumFractionDigits: 2 })} %` : "—");
const dayLabel = (day) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;

const loadAll = (query) => readPages(query);

function Trend({ value }) {
  if (typeof value !== "number") return <small className="muted">sin comparación</small>;
  const up = value >= 0;
  return (
    <small className={`ml-trend ${up ? "up" : "down"}`}>
      {up ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
      {`${up ? "+" : ""}${(value * 100).toLocaleString("es-AR", { maximumFractionDigits: 0 })} % vs. período anterior`}
    </small>
  );
}

const LEAF_LABELS = { hoy: "Hoy", resumen: "Resumen", analisis: "Análisis", reclamos: "Reclamos", responder: "Preguntas sin responder", publicaciones: "Todas las publicaciones", preguntas: "Lo que preguntan", full: "Full", mejorar: "Qué mejorar", sku: "SKU", competencia: "Competencia", tendencias: "Tendencias", publicidad: "Publicidad" };

// Lo que más preguntan y no está en la descripción (consejo del asistente de Mercado Libre). Se calcula al
// tocar el botón: trae las preguntas y las descripciones de las activas con 3+ preguntas.
function FaqGaps({ supabase, items, seller, nickname }) {
  const [gaps, setGaps] = useState(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState("");
  async function look() {
    setBusy(true);
    try {
      const questions = await loadAll(() => supabase.from("ml_questions").select("item_id,question,answer").order("id"));
      const counts = {};
      for (const row of questions) counts[row.item_id] = (counts[row.item_id] || 0) + 1;
      const active = items.filter((item) => item.status === "active" && (!seller || item.seller_id === seller) && counts[item.id] >= 3);
      const descriptions = {};
      for (let index = 0; index < active.length; index += 100) {
        const { data } = await supabase.from("ml_items").select("id,description").in("id", active.slice(index, index + 100).map((item) => item.id));
        for (const row of data || []) descriptions[row.id] = row.description || "";
      }
      setGaps(descriptionGaps(active.map((item) => ({ ...item, description: descriptions[item.id] || "" })), questions));
    } catch { setGaps([]); }
    setBusy(false);
  }
  async function copy(gap) {
    try { await navigator.clipboard.writeText(faqText(gap)); setCopied(gap.id); setTimeout(() => setCopied(""), 1600); } catch { /* sin portapapeles */ }
  }
  return (
    <section className="panel">
      <div className="panel-head">
        <div><h2>Lo que preguntan y no está en la descripción</h2>
          <p className="muted small">Preguntas que se repiten (3+) y conviene sumar a la descripción.</p></div>
        <div className="panel-head-actions"><button type="button" className="secondary" disabled={busy || !supabase} onClick={look}>{busy ? "Revisando…" : gaps ? "Revisar de nuevo" : "Revisar publicaciones"}</button></div>
      </div>
      {gaps && gaps.length === 0 && <p className="muted">No encontré preguntas repetidas que falten en las descripciones.</p>}
      {gaps && gaps.length > 0 && (
        <ul className="ml-faq">
          {gaps.map((gap) => (
            <li key={gap.id}>
              <div><a href={gap.permalink} target="_blank" rel="noreferrer"><strong>{gap.title}</strong></a> <span className="muted small">{nickname?.[gap.seller_id] || ""}</span></div>
              <ul>{gap.missing.map((entry) => <li key={entry.key}><strong>{entry.label}</strong> <span className="muted small">({entry.asked} preguntas)</span>{entry.answer ? `: ${entry.answer}` : <span className="muted small"> · respondimos distinto: conviene definir una respuesta</span>}</li>)}</ul>
              {gap.missing.some((entry) => entry.answer) && <button type="button" className="link-button" onClick={() => copy(gap)}>{copied === gap.id ? "Copiado" : "Copiar texto para la descripción"}</button>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Summary({ accounts, metricsBySeller, seller, items, nickname, permalinks, isAdmin, session, onReload, supabase, ads = {}, canSeeAds = false }) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [period, setPeriod] = useState(7);
  const [metric, setMetric] = useState("amount");
  const [liveAds, setLiveAds] = useState({});
  useEffect(() => {
    let active = true;
    if (!supabase) return undefined;
    try {
      const query = supabase.from("crm_system_status").select("key,detail");
      if (typeof query?.like !== "function") return undefined;
      query.like("key", "ml-ads:%").then(({ data: rows }) => {
        if (!active || !rows) return;
        setLiveAds(Object.fromEntries(rows.map((row) => [String(row.key).replace("ml-ads:", ""), row.detail])));
      }, () => {});
    } catch { /* sin lectura en vivo: queda la tabla pegada */ }
    return () => { active = false; };
  }, [supabase]);
  const chosen = seller ? { [seller]: metricsBySeller[seller] } : metricsBySeller;
  const data = combineMetrics(Object.values(chosen).filter(Boolean));
  const stats = useMemo(() => periodStats(data?.days || [], period), [data, period]);
  const currency = data?.sales?.currency || "ARS";
  const salesKnown = Boolean(data?.sales);
  const takenAt = Object.values(chosen).map((value) => value?.to).filter(Boolean).sort().at(0);

  async function refresh() {
    setError("");
    for (const account of accounts) {
      setBusy(account.nickname || account.seller_id);
      try {
        const response = await adminFetch({ action: "mercadolibre", op: "metrics", sellerId: account.seller_id }, session?.access_token);
        const result = await response.json().catch(() => ({}));
        if (!response.ok || !result.ok) throw new Error(result.error || "No se pudo actualizar el resumen.");
      } catch (refreshError) { setError(`${account.nickname}: ${refreshError.message}`); }
    }
    setBusy("");
    onReload();
  }

  const { current, previous } = stats;
  // Por cuenta (cada una con su color): para apilar las barras del gráfico y para el cuadro "Por cuenta".
  const perAccount = accounts.filter((account) => !seller || account.seller_id === seller).map((account) => {
    const accountData = metricsBySeller[account.seller_id];
    const accountDays = new Map((accountData?.days || []).map((entry) => [entry.day, entry]));
    const name = account.nickname || String(account.seller_id);
    return {
      key: String(account.seller_id), name, tone: accountTone(name),
      values: stats.series.map((entry) => { const value = accountDays.get(entry.day)?.[metric]; return typeof value === "number" ? value : 0; }),
      total: periodStats(accountData?.days || [], period).current[metric],
    };
  });
  const stacked = perAccount.length > 1 ? perAccount : [];
  const grandTotal = perAccount.reduce((sum, row) => sum + (typeof row.total === "number" ? row.total : 0), 0);
  const chartFormat = (value) => (metric === "amount" ? money(value, currency) : number(value));
  return (
    <>
      <div className="ml-toolbar">
        <div className="segmented" role="tablist" aria-label="Período">
          {PERIODS.map(([key, label]) => (
            <button key={key} type="button" role="tab" aria-selected={period === key} className={period === key ? "selected" : ""} onClick={() => setPeriod(key)}>{label}</button>
          ))}
        </div>
        <RefreshButton onClick={isAdmin ? refresh : null} busy={Boolean(busy)} busyLabel={`Actualizando ${busy}…`} at={takenAt} />
      </div>
      {error && <div className="system-message error">{error}</div>}
      {!data && <Empty text="Todavía no hay resumen: se arma solo cada mañana." />}
      {data && (<>
        {data.ordersBlocked && (
          <div className="system-message error ml-permission">
            <strong>Mercado Libre no deja leer las ventas.</strong> Por eso no aparecen facturado, ventas ni conversión. Hay que darle a la aplicación el permiso de ventas en Mercado Libre Developers y después volver a conectar cada cuenta (las instrucciones te las pasó Claude).
          </div>
        )}
        <section className="metric-grid ml-metric-grid">
          <article className="metric-card"><Wallet size={20} /><span>Facturado</span><strong>{salesKnown ? money(current.amount, currency) : "—"}</strong>{salesKnown && <Trend value={change(current.amount, previous?.amount)} />}</article>
          <article className="metric-card"><ShoppingBag size={20} /><span>Ventas</span><strong>{salesKnown ? number(current.orders) : "—"}</strong>{salesKnown ? <small>{number(current.units)} unidades</small> : <small className="muted">falta permiso</small>}</article>
          <article className="metric-card"><Eye size={20} /><span>Visitas</span><strong>{number(current.visits)}</strong><Trend value={change(current.visits, previous?.visits)} /></article>
          <article className="metric-card"><Percent size={20} /><span>Conversión</span><strong>{salesKnown ? percent(current.conversion) : "—"}</strong><small className="muted">ventas / visitas</small></article>
          <article className={`metric-card ${data.questionsPending ? "is-urgent" : ""}`}><MessageCircleQuestion size={20} /><span>Preguntas sin responder</span><strong>{number(data.questionsPending)}</strong><small className="muted">ahora</small></article>
        </section>

        <section className="panel">
          <div className="panel-head">
            <div><span className="eyebrow">Últimos {period} días</span><h2>Día por día</h2></div>
            <div className="segmented" role="tablist" aria-label="Qué graficar">
              {CHART_METRICS.map(([key, label]) => (
                <button key={key} type="button" role="tab" aria-selected={metric === key} className={metric === key ? "selected" : ""} onClick={() => setMetric(key)}>{label}</button>
              ))}
            </div>
          </div>
          <div className={`ml-chart-layout ${stacked.length ? "has-accounts" : ""}`}>
            <DailyChart days={stats.series} metric={metric} currency={currency} stacks={stacked} tone={seller && perAccount[0] ? perAccount[0].tone : ""} previous={stats.previousSeries} periodLabel={period === 7 ? "semana anterior" : `${period} días anteriores`} />
            {stacked.length > 0 && (
              <aside className="ml-by-account" aria-label="Por cuenta">
                <span className="eyebrow">Por cuenta · {CHART_METRICS.find(([key]) => key === metric)?.[1].toLowerCase()}</span>
                {perAccount.map((row) => (
                  <div key={row.key} className="ml-by-account-row">
                    <div><AccountTag name={row.name} /><strong>{typeof row.total === "number" ? chartFormat(row.total) : "—"}</strong></div>
                    <div className="ml-share" aria-hidden="true"><i className={`acct-bar acct-${row.tone}`} style={{ width: `${grandTotal ? Math.max(2, Math.round(((row.total || 0) / grandTotal) * 100)) : 0}%` }} /></div>
                    <small className="muted">{grandTotal ? `${Math.round(((row.total || 0) / grandTotal) * 100)} % del total` : ""}</small>
                  </div>
                ))}
              </aside>
            )}
          </div>
          {data.partial && <p className="muted small">A alguna cuenta le falta un dato: el total puede quedar corto.</p>}
        </section>

        <section className="panel ml-tacos" aria-label="Publicidad (TACoS)">
          <div className="panel-head"><div><span className="eyebrow">Publicidad · objetivo menos de {Math.round(TACOS_TARGET * 100)} %</span><h2>TACoS</h2></div></div>
          <ul className="ml-tacos-list">
            {perAccount.map((row) => {
              const tacos = tacosFor({ sales30: salesKnown ? periodStats(metricsBySeller[row.key]?.days || [], 30).current.amount : null, report: canSeeAds ? ads?.[row.name] : null, live: liveAds[String(row.key)] });
              return (
                <li key={row.key} className={`ml-tacos-row ml-tacos-${tacos.state}${tacos.high ? " is-high" : ""}`}>
                  <AccountTag name={row.name} />
                  {tacos.tacos === null
                    ? <span className="muted small">{canSeeAds || tacos.live ? TACOS_STATE[tacos.state] : "Sin datos · falta conectar la API de Publicidad de Mercado Libre"}</span>
                    : <span><strong>{(tacos.tacos * 100).toLocaleString("es-AR", { maximumFractionDigits: 1 })} %</strong><small className="muted"> · invertiste {money(tacos.spend, currency)} sobre {money(tacos.sales, currency)} vendidos en 30 días · {tacos.live ? (tacos.state === "en-vivo-viejo" ? `lectura de hace ${tacos.ageDays} días` : "API de Publicidad") : tacos.state === "desactualizado" ? `datos de hace ${tacos.ageDays} días, volvé a pegarlos` : "estimado con la tabla pegada en Publicidad"}</small></span>}
                </li>
              );
            })}
          </ul>
          <p className="muted small">«Sin datos» no quiere decir que se gaste 0.</p>
        </section>
        <section className="panel">
          <div className="panel-head"><div><span className="eyebrow">Reputación</span><h2>Cómo está cada cuenta</h2></div></div>
          <div className="table-scroll"><table className="sales-history-table">
            <thead><tr><th>Cuenta</th><th>Color</th><th>Medalla</th><th>Reclamos</th><th>Demoras</th><th>Cancelaciones</th></tr></thead>
            <tbody>
              {accounts.filter((account) => !seller || account.seller_id === seller).map((account) => {
                const reputation = metricsBySeller[account.seller_id]?.reputation;
                const [label, tone] = REPUTATION[reputation?.level] || ["—", ""];
                return (
                  <tr key={account.seller_id}>
                    <td><AccountTag name={account.nickname} /></td>
                    <td>{tone ? <span className={`badge ${tone}`}>{label}</span> : label}</td>
                    <td>{MEDAL[reputation?.medal] || "—"}</td>
                    <td>{percent(reputation?.claims)}</td>
                    <td>{percent(reputation?.delayed)}</td>
                    <td>{percent(reputation?.cancellations)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table></div>
        </section>

        {data.topItems?.length > 0 && (
          <section className="panel">
            <div className="panel-head"><div><span className="eyebrow">Últimos 30 días</span><h2>Lo más vendido</h2></div></div>
            <div className="table-scroll"><table className="sales-history-table">
              <thead><tr><th>Publicación</th><th>Unidades</th><th>Facturado</th></tr></thead>
              <tbody>
                {data.topItems.map((item) => (
                  <tr key={item.id}>
                    <td>{permalinks[item.id] ? <a href={permalinks[item.id]} target="_blank" rel="noreferrer">{item.title}</a> : item.title}</td>
                    <td>{number(item.units)}</td>
                    <td>{money(item.amount, currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </section>
        )}
        {data.errors?.length > 0 && !data.ordersBlocked && <p className="muted small">No se pudo leer: {data.errors.join(" · ")}</p>}
      </>)}
    </>
  );
}

// Clip de una publicación (22/10, Felipe: "un botón que diga con clip"): Mercado Libre no deja leerlo, así que
// se marca a mano. Tocar cambia Sin revisar → Tiene → No tiene.
function ClipCell({ item, canEdit, onClip }) {
  const has = item.clips_count;
  const label = typeof has !== "number" ? "Sin revisar" : has > 0 ? "Tiene clip" : "No tiene";
  const tone = typeof has !== "number" ? "" : has > 0 ? "ok" : "warn";
  if (!canEdit) return <span className={`badge ${tone}`}>{label}</span>;
  return <button type="button" className={`badge ml-clip-toggle ${tone}`} title="Tocá para cambiar" onClick={() => onClip(item, !(has > 0))}>{label}</button>;
}

function Listings({ items, accounts, nickname, questionCounts, seller, issue, setIssue, canEdit = false, onClip }) {
  const [status, setStatus] = useState("active");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("vendidas");
  const ofSeller = useMemo(() => items.filter((item) => !seller || item.seller_id === seller), [items, seller]);
  const summary = useMemo(() => summarizeBoard(ofSeller), [ofSeller]);
  const shown = useMemo(() => filterBoard(items, { seller, status, issue, query, sort }, questionCounts), [items, seller, status, issue, query, sort, questionCounts]);
  const paged = usePaged(shown, 25, [seller, status, issue, query, sort].join("|"));
  const page = paged.rows;
  const lastUpdate = accounts.map((account) => account.last_refresh_at || account.last_sync_at).filter(Boolean).sort().at(-1);

  return (<>
    <section className="metric-grid">
      <article className="metric-card"><Store size={20} /><span>Publicaciones</span><strong>{summary.total}</strong></article>
      <article className="metric-card"><PlayCircle size={20} /><span>Activas</span><strong>{summary.byStatus.active || 0}</strong></article>
      <article className="metric-card"><PauseCircle size={20} /><span>Pausadas</span><strong>{summary.byStatus.paused || 0}</strong></article>
      <article className="metric-card"><Eye size={20} /><span>Visitas a activas (7 días)</span><strong>{number(summary.visits7)}</strong></article>
      {summary.clipsUnknown < (summary.byStatus.active || 0) && <article className="metric-card"><Clapperboard size={20} /><span>Activas sin clip</span><strong>{summary.issues["sin-clip"]}</strong></article>}
    </section>

    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>Publicaciones</h2>
          <RefreshButton at={lastUpdate} />
        </div>
        <label className="search"><Search size={17} /><input aria-label="Buscar publicación" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Ej.: espuma, MLA123…" /></label>
      </div>
      <div className="cleanup-filters ml-list-filters">
        <label>Estado
          <select value={status} onChange={(event) => setStatus(event.target.value)}>
            {[["", "Todos los estados"], ...ML_STATUS.filter(([key]) => summary.byStatus[key])].map(([key, label]) => <option key={key || "todos"} value={key}>{label}{key ? ` (${summary.byStatus[key]})` : ""}</option>)}
          </select>
        </label>
        <label>Qué les falta
          <select value={issue} onChange={(event) => setIssue(event.target.value)}>
            {[["", "Sin filtro"], ...ML_ISSUES.map((entry) => [entry[0], `${issueName(entry)} (${summary.issues[entry[0]]})`])].map(([key, label]) => <option key={key || "ninguno"} value={key}>{label}</option>)}
          </select>
        </label>
        <label>Ordenar por
          <select value={sort} onChange={(event) => setSort(event.target.value)}>
            {ML_SORTS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
      </div>
      <p className="muted small">Los números de «qué les falta» cuentan solo las activas.</p>

      {items.length > 0 && shown.length === 0 && <Empty text="No hay publicaciones con ese filtro." />}
      {page.length > 0 && (
        <div className="table-scroll"><table className="sales-history-table ml-board-table">
          <thead><tr><th>Publicación</th><th>Cuenta</th><th>Estado</th><th>Precio</th><th>Vendidas</th><th>Stock</th><th className="nowrap">Visitas 7 días</th><th className="nowrap">Visitas 30 días</th><th>Preguntas</th><th>Clip</th><th>Problemas</th></tr></thead>
          <tbody>
            {page.map((item) => (
              <tr key={item.id}>
                <td>
                  <a className="ml-board-title" href={item.permalink} target="_blank" rel="noreferrer">
                    {item.thumbnail && <img src={item.thumbnail} alt="" width="40" height="40" loading="lazy" />}
                    <span>{item.title}<small className="muted"> · {item.id}{item.sku ? ` · ${item.sku}` : Array.isArray(item.variation_skus) && item.variation_skus.length ? ` · SKU por variación (${item.variation_skus.length}${variantsWithoutSku(item) ? `, ${variantsWithoutSku(item)} sin SKU` : ''})` : ""}</small></span>
                  </a>
                </td>
                <td><AccountTag name={nickname[item.seller_id] || item.seller_id} /></td>
                <td data-label="Estado">{statusLabel(item.status)}</td>
                <td data-label="Precio">{money(item.price, item.currency)}</td>
                <td data-label="Vendidas">{item.sold_quantity ?? "—"}</td>
                <td data-label="Stock">{item.available_quantity ?? "—"}</td>
                <td data-label="Visitas 7 d">{number(item.visits_7d)}</td>
                <td data-label="Visitas 30 d">{number(item.visits_30d)}</td>
                <td data-label="Preguntas">{questionCounts[item.id] || 0}</td>
                <td data-label="Clip">{item.status === "active" ? <ClipCell item={item} canEdit={canEdit} onClip={onClip} /> : "—"}</td>
                <td className="ml-issues-cell">{issuesOf(item).map((found) => <span key={found.key} className="badge warn">{found.label}</span>)}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      <Pager paged={paged} label="publicaciones" />
    </section>
  </>);
}

export function MercadoLibreBoard({ supabase, session = null, isAdmin = false, canSeeAds = false, canSeeReclamos = false, hiddenTabs = null, allowsTab = null, email = "", ads = {}, onAdsChange = () => {} }) {
  // 02/12 (velocidad): lo último leído queda en memoria; al volver a entrar se ve en el acto y se refresca por detrás.
  const [accounts, setAccounts] = useState(() => (lastBoard?.supabase === supabase ? lastBoard.accounts : null) || []);
  const [items, setItems] = useState(() => (lastBoard?.supabase === supabase ? lastBoard.items : null) || null);
  const [metricRows, setMetricRows] = useState(() => (lastBoard?.supabase === supabase ? lastBoard.metricRows : null) || []);
  const [questionCounts, setQuestionCounts] = useState(() => (lastBoard?.supabase === supabase ? lastBoard.questionCounts : null) || {});
  useEffect(() => { if (items?.length && supabase) lastBoard = { supabase, accounts, items, metricRows, questionCounts }; }, [supabase, accounts, items, metricRows, questionCounts]);
  const [error, setError] = useState("");
  // Desde el Centro de mejoras se abre directo en Publicaciones filtradas (o en "Qué mejorar").
  const opened = useMemo(() => { try { const key = sessionStorage.getItem("poliplast-open-ml"); sessionStorage.removeItem("poliplast-open-ml"); return key || ""; } catch { return ""; } }, []);
  const toMejorar = opened === "calidad-ml" || opened === "experiencia-compra" || opened === "experiencia-categoria";
  // «tab:competencia» (alertas del chequeo diario) abre esa pestaña sin filtro.
  const openTab = opened.startsWith("tab:") ? opened.slice(4) : "";
  const [pickedTab, setTab] = useState(openTab || (opened ? (toMejorar ? "mejorar" : "publicaciones") : "hoy"));
  // 04/12: la campanita («Pregunta nueva en ML») abre Preguntas aunque la pantalla ya esté abierta.
  useEffect(() => {
    const onOpen = (event) => { if (event?.detail) { setTab(String(event.detail)); try { sessionStorage.removeItem("poliplast-open-ml"); } catch { /* sin almacenamiento */ } } };
    window.addEventListener("poliplast:ml-tab", onOpen);
    return () => window.removeEventListener("poliplast:ml-tab", onOpen);
  }, []);
  const [seller, setSeller] = useState("");
  const [issue, setIssue] = useState(opened && !openTab && !toMejorar ? opened : "");
  const [reload, setReload] = useState(0);
  const [notice, setNotice] = useState(null);
  useEffect(() => { if (!notice) return undefined; const timer = setTimeout(() => setNotice(null), 4000); return () => clearTimeout(timer); }, [notice]);
  // 03/12: Mercado Libre avisa solo (notificaciones) y el servidor actualiza la base en el minuto: la pantalla se recarga sola.
  useLiveTables(supabase, [{ table: "ml_notifications", event: "UPDATE" }, "ml_account_metrics"], () => setReload((value) => value + 1), { delay: 5000, minInterval: 60000, name: "ml-board" });
  const hasFull = useFullAvailable(supabase);

  async function markClip(item, has) {
    const before = item.clips_count;
    setItems((rows) => rows.map((row) => (row.id === item.id ? { ...row, clips_count: has ? 1 : 0 } : row)));
    const response = await adminFetch({ action: "mercadolibre", op: "clips", ids: [item.id], has }, session?.access_token).catch(() => null);
    if (!response?.ok) {
      setItems((rows) => rows.map((row) => (row.id === item.id ? { ...row, clips_count: before } : row)));
      setError("No se pudo guardar el clip. Probá de nuevo.");
    }
  }

  useEffect(() => {
    if (!supabase) { setItems([]); return; }
    (async () => {
      try {
        const [names, rows, questions, metrics] = await Promise.all([
          supabase.rpc("ml_account_names"),
          loadAll(() => supabase.from("ml_items").select(COLUMNS).order("id")),
          loadAll(() => supabase.from("ml_questions").select("item_id").order("id")),
          supabase.from("ml_account_metrics").select("seller_id,taken_on,data").order("taken_on", { ascending: false }).limit(60),
        ]);
        setAccounts(names.data || []);
        setItems(rows);
        setQuestionCounts(countQuestions(questions));
        setMetricRows(metrics.data || []);
      } catch {
        // Si ya hay algo en pantalla (lo último leído), se deja: no se reemplaza por un error.
        if (lastBoard?.supabase !== supabase) { setError("No se pudieron cargar los datos de Mercado Libre."); setItems([]); }
      }
    })();
  }, [supabase, reload]);

  const nickname = useMemo(() => Object.fromEntries(accounts.map((account) => [account.seller_id, account.nickname])), [accounts]);
  const permalinks = useMemo(() => Object.fromEntries((items || []).map((item) => [item.id, item.permalink])), [items]);
  const metricsBySeller = useMemo(() => Object.fromEntries(Object.entries(latestBySeller(metricRows)).map(([key, row]) => [key, row.data])), [metricRows]);

  // 24/10: 8 pestañas eran demasiadas; se agrupan en 4 (Felipe: "organizarlo mejor").
  // 30/11: «Qué mejorar» ya no es subpestaña (la lista está en Productos → Mejoras; se abre solo desde ahí).
  // 02/12: SKU usa el permiso de Publicaciones; «Dinero» es solo Publicidad (solo Felipe).
  // 03/12: secciones y permisos en src/screen-tabs.mjs (ML_SECTIONS); además del permiso por persona, el del perfil.
  const ML_PERMISSION_LABEL = Object.fromEntries(ML_TABS.map((item) => [item.id, item.que]));
  const tabGroups = ML_SECTIONS
    .filter((section) => section.key !== "dinero" || canSeeAds)
    .filter((section) => (section.gate ? canSeeReclamos : canSee(email, hiddenTabs, "mercadolibre", section.permission) && (!allowsTab || allowsTab(ML_PERMISSION_LABEL[section.permission]) !== false)))
    .map((section) => [section.key, section.label, section.leaves.filter((leaf) => (leaf !== "full" || hasFull) && (leaf !== "mejorar" || pickedTab === "mejorar"))]);
  const currentGroup = tabGroups.find(([, , leaves]) => leaves.includes(pickedTab)) || tabGroups[0] || ["", "", []];
  // Si la pestaña elegida no está permitida para esta cuenta, se muestra la primera que sí.
  const tab = currentGroup[2].includes(pickedTab) ? pickedTab : currentGroup[2][0] || "";

  return (
    <div className="content-stack ml-board">
      <section className="panel ml-board-head">
        <div className="ml-tabs" role="tablist" aria-label="Sección">
          {tabGroups.map(([key, label, leaves]) => {
            const active = leaves.includes(tab);
            return <button key={key} type="button" role="tab" aria-selected={active} className={active ? "selected" : ""} onClick={() => { if (!active) setTab(leaves[0]); }}>{label}</button>;
          })}
        </div>
        {currentGroup[2].length > 1 && (
          <div className="ml-subtabs" role="tablist" aria-label={currentGroup[1]}>
            {currentGroup[2].map((leaf) => <button key={leaf} type="button" role="tab" aria-selected={tab === leaf} className={tab === leaf ? "selected" : ""} onClick={() => setTab(leaf)}>{LEAF_LABELS[leaf]}</button>)}
          </div>
        )}
        <label className="ml-accounts-select">Cuenta
          <select value={String(seller)} onChange={(event) => setSeller(accounts.find((account) => String(account.seller_id) === event.target.value)?.seller_id ?? "")}>
            <option value="">Todas las cuentas</option>
            {accounts.map((account) => <option key={account.seller_id} value={account.seller_id}>{account.nickname || String(account.seller_id)}</option>)}
          </select>
        </label>
        <div className="ml-accounts" role="tablist" aria-label="Cuenta">
          <button type="button" role="tab" aria-selected={seller === ""} className={`ml-account-chip ${seller === "" ? "selected" : ""}`} onClick={() => setSeller("")}>Todas las cuentas</button>
          {accounts.map((account) => {
            const name = account.nickname || String(account.seller_id);
            return <button key={account.seller_id} type="button" role="tab" aria-selected={seller === account.seller_id} className={`ml-account-chip acct-${accountTone(name)} ${seller === account.seller_id ? "selected" : ""}`} onClick={() => setSeller(account.seller_id)}><i aria-hidden="true" />{name}</button>;
          })}
        </div>
      </section>
      {error && <div className="system-message error">{error}</div>}
      <div key={tab} className="ml-pane">
      {tab === "hoy" && <MlToday supabase={supabase} items={items || []} seller={seller} nickname={nickname} canSeeReclamos={canSeeReclamos} onOpen={setTab} />}
      {tab === "publicidad" && canSeeAds && <MlAds ads={ads} onSave={onAdsChange} accounts={accounts} session={session} supabase={supabase} seller={seller} />}
      {tab === "publicidad" && !canSeeAds && null}
      {tab === "responder" && <MlQuestions supabase={supabase} session={session} seller={seller} nickname={nickname} />}
      {tab === "reclamos" && notice && <div className={`system-message${notice.isError ? " error" : ""}`} role="status">{notice.message}</div>}
      {tab === "reclamos" && canSeeReclamos && <Reclamos avisar={(message, isError) => setNotice({ message, isError })} seller={seller} cuentas={nickname} />}
      {items && items.length > 0 && tab === "analisis" && <MlAnalysis supabase={supabase} seller={seller} nickname={nickname} />}
      {tab !== "hoy" && tab !== "publicidad" && tab !== "responder" && tab !== "reclamos" && items === null && <div className="ml-skeleton" role="status" aria-label="Cargando Mercado Libre"><i /><i /><i /><i /></div>}
      {tab !== "hoy" && tab !== "publicidad" && tab !== "responder" && tab !== "reclamos" && items && items.length === 0 && !error && (supabase ? <Empty text="Todavía no hay datos: conectá las cuentas en Configuración → Datos y conexiones → Mercado Libre." /> : <OfflineNotice what="Mercado Libre" />)}
      {items && items.length > 0 && tab === "resumen" && (
        <Summary ads={ads} canSeeAds={canSeeAds} accounts={accounts} metricsBySeller={metricsBySeller} seller={seller} items={items} nickname={nickname} permalinks={permalinks} isAdmin={isAdmin} session={session} supabase={supabase} onReload={() => setReload((value) => value + 1)} />
      )}
      {items && items.length > 0 && tab === "mejorar" && <p className="muted small">Detalle por publicación de la lista de Productos → Mejoras. <button type="button" className="secondary" onClick={() => setTab("publicaciones")}>Ver todas las publicaciones</button></p>}
      {items && items.length > 0 && tab === "mejorar" && isAdmin && session && <MlFixPanel session={session} nickname={nickname} />}
      {items && items.length > 0 && tab === "mejorar" && <MlImprove supabase={supabase} items={items} seller={seller} nickname={nickname} />}
      {items && items.length > 0 && tab === "sku" && <MlSku supabase={supabase} items={items} seller={seller} nickname={nickname} />}
      {items && items.length > 0 && tab === "preguntas" && <FaqGaps supabase={supabase} items={items} seller={seller} nickname={nickname} />}
      {items && items.length > 0 && tab === "full" && <MlFull seller={seller} nickname={nickname} supabase={supabase} />}
      {items && items.length > 0 && tab === "competencia" && <MlCompetition supabase={supabase} session={session} isAdmin={isAdmin} items={items} nickname={nickname} />}
      {items && items.length > 0 && tab === "tendencias" && <MlTrends supabase={supabase} session={session} isAdmin={isAdmin} items={items} />}
      {items && items.length > 0 && tab === "publicaciones" && <MlEconomics supabase={supabase} session={session} isAdmin={isAdmin} items={items} seller={seller} nickname={nickname} part="restock" />}
      {items && items.length > 0 && tab === "publicaciones" && (
        <Listings items={items} accounts={accounts} nickname={nickname} questionCounts={questionCounts} seller={seller} issue={issue} setIssue={setIssue} canEdit={isAdmin && Boolean(session)} onClip={markClip} />
      )}
      </div>
    </div>
  );
}
