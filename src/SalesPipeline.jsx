// Ventas → Embudo (7/12, Felipe: «embudo de oportunidades como Pipedrive o HubSpot, pero automático»).
// Cada presupuesto del cotizador es una oportunidad; se marca GANADA sola cuando aparece la venta en Contabilium (mismo
// CUIT, 60 días, ≥ 70 % del monto) y se SUGIERE perdida tras 60 días sin movimiento. Lógica en src/opportunities.mjs.
// Cambios a mano (etapa, motivo, cierre esperado, nota, probabilidades) solo con la tabla oportunidades
// (migración 20261207_oportunidades.sql); sin ella el embudo funciona igual en modo automático y lo dice.
import { useEffect, useMemo, useState } from "react";
import { arToday } from "./ar-date.mjs";
import { money } from "./billing-view.mjs";
import { OfflineNotice } from "./StateNotice.jsx";
import {
  LOSS_REASONS, OPEN_STAGES, STAGES, STALE_DAYS, WIN_SHARE, WIN_WINDOW_DAYS, buildPipeline, bySeller, lossPareto, manualRow,
  monthForecast, monthGoal, opportunitiesFromCotice, opportunitiesFromQuotes, probabilitiesWith, stageLabel, stageTotals, visibleFor,
} from "./opportunities.mjs";
import { loadManual, loadPipelineQuotes, loadPipelineSales, loadTeam, saveManual, saveProbabilities } from "./opportunities-data.js";
import { defaultPick, resolvePeriod, sellerDirectory } from "./gerencia-model.mjs";
import { assignmentsMap } from "./gerencia-vendedores.mjs";
import { myIds, salesOf } from "./my-sales.mjs";
import { loadSellerConfig, loadVendedoresBoard } from "./my-sales-data.js";
import { loadSellerNames } from "./gerencia-data.js";

const usd = (value) => money(value, "USD");
const shortDate = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : "—");
const CARDS_SHOWN = 8;
const ALL = "";

function OppEditor({ opp, canEdit, busy, onSave }) {
  const [stage, setStage] = useState(opp.stage);
  const [reason, setReason] = useState(opp.lossReason && opp.lossReason !== "sin-motivo" ? opp.lossReason : "");
  const [close, setClose] = useState(opp.expectedClose);
  const [note, setNote] = useState(opp.note);
  if (!canEdit) return null;
  const submit = (event) => { event.preventDefault(); onSave({ stage, lossReason: reason, expectedClose: close, note }); };
  return (
    <form className="pipeline-editor" onSubmit={submit}>
      <label>Etapa
        <select value={stage} onChange={(event) => setStage(event.target.value)}>
          {STAGES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
      </label>
      {stage === "perdida" ? (
        <label>¿Por qué se perdió?
          <select value={reason} onChange={(event) => setReason(event.target.value)} required>
            <option value="">Elegí un motivo</option>
            {LOSS_REASONS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
      ) : (
        <label>Cierre esperado<input type="date" value={close} onChange={(event) => setClose(event.target.value)} /></label>
      )}
      <label className="pipeline-editor-note">Nota<input value={note} maxLength={1000} onChange={(event) => setNote(event.target.value)} placeholder="Qué pasó, qué sigue" /></label>
      <button type="submit" className="primary" disabled={busy}>{busy ? "Guardando…" : "Guardar"}</button>
    </form>
  );
}

function OppCard({ opp, open, onToggle, canEdit, busy, onSave, showSeller }) {
  return (
    <li className={`pipeline-card${opp.suggestLost ? " is-stale" : ""}`}>
      <button type="button" className="pipeline-card-head" onClick={onToggle} aria-expanded={open}>
        <strong>{opp.client || "Sin nombre"}</strong>
        <span className="pipeline-card-amount">{opp.amountUsd > 0 ? usd(opp.amountUsd) : "sin monto"}</span>
      </button>
      <p className="pipeline-card-meta">
        {opp.number ? <span>{opp.number}</span> : <span>«Coticé hoy»</span>}
        <span>{shortDate(opp.date)}</span>
        {opp.open ? <span>{opp.probability} %{opp.overdue ? " · cierre vencido" : ` · cierra ${shortDate(opp.expectedClose)}`}</span> : null}
        {showSeller && opp.ownerName ? <span>{opp.ownerName}</span> : null}
      </p>
      {opp.auto === "venta" ? <p className="pipeline-chip good">Ganada sola: {opp.wonSales.map((sale) => `${sale.tipo} ${sale.numero}`).join(", ")}</p> : null}
      {opp.stage === "perdida" ? <p className="pipeline-chip">Motivo: {LOSS_REASONS.find(([id]) => id === opp.lossReason)?.[1] || "sin cargar"}</p> : null}
      {opp.suggestLost ? <p className="pipeline-chip warn">{opp.idleDays} días sin movimiento: ¿se perdió?</p> : null}
      {opp.partialUsd > 0 ? <p className="pipeline-chip">Ya compró {usd(opp.partialUsd)} (falta para el {Math.round(WIN_SHARE * 100)} %)</p> : null}
      {opp.amountMissing ? <p className="pipeline-chip warn">Algún renglón en pesos sin dólar: no se suma</p> : null}
      {open ? (
        <div className="pipeline-card-body">
          {opp.note ? <p className="small">{opp.note}</p> : null}
          <OppEditor key={`${opp.id}|${opp.stage}|${opp.lastMove}`} opp={opp} canEdit={canEdit} busy={busy} onSave={onSave} />
          {!canEdit ? <p className="muted small">Se mueve solo: gana cuando aparece la venta en Contabilium.</p> : null}
        </div>
      ) : null}
    </li>
  );
}

function StageColumn({ stage, totals, list, openId, setOpenId, canEdit, busyId, onSave, showSeller }) {
  const [all, setAll] = useState(false);
  const shown = all ? list : list.slice(0, CARDS_SHOWN);
  return (
    <section className={`pipeline-col stage-${stage.id}`} aria-label={stage.label}>
      <header>
        <span className="pipeline-col-name">{stage.label}</span>
        <span className="pipeline-col-count">{totals.count}</span>
        <small>{usd(totals.usd)}{stage.open ? ` · pond. ${usd(totals.weighted)}` : ""}</small>
      </header>
      {list.length ? (
        <ul>
          {shown.map((opp) => <OppCard key={opp.id} opp={opp} open={openId === opp.id} onToggle={() => setOpenId(openId === opp.id ? "" : opp.id)} canEdit={canEdit} busy={busyId === opp.id} onSave={(change) => onSave(opp, change)} showSeller={showSeller} />)}
        </ul>
      ) : <p className="muted small pipeline-empty">Nada en esta etapa.</p>}
      {list.length > CARDS_SHOWN ? <button type="button" className="link-button" onClick={() => setAll(!all)}>{all ? "Ver menos" : `Ver las ${list.length}`}</button> : null}
    </section>
  );
}

function ProbabilitiesForm({ value, onSave, busy }) {
  const [draft, setDraft] = useState(() => Object.fromEntries(OPEN_STAGES.map((id) => [id, String(value[id])])));
  return (
    <form className="pipeline-probs" onSubmit={(event) => { event.preventDefault(); onSave(probabilitiesWith(draft)); }}>
      {OPEN_STAGES.map((id) => (
        <label key={id}>{stageLabel(id)}<span><input type="number" min="0" max="100" inputMode="numeric" value={draft[id]} onChange={(event) => setDraft({ ...draft, [id]: event.target.value })} /> %</span></label>
      ))}
      <button type="submit" className="secondary" disabled={busy}>Guardar probabilidades</button>
    </form>
  );
}

export default function SalesPipeline({ supabase = null, email = "", fullName = "", userId = "", seeAll = false, canEditProbabilities = false, clients = [], today = arToday() }) {
  const [state, setState] = useState({ loading: true, error: "", quotes: [], items: [], withoutItems: false, team: [], sales: [], salesError: "" });
  const [manual, setManual] = useState({ manual: {}, probabilities: {}, missing: true, error: "" });
  const [forecastData, setForecastData] = useState(null);
  const [seller, setSeller] = useState(ALL);
  const [openId, setOpenId] = useState("");
  const [busyId, setBusyId] = useState("");
  const [notice, setNotice] = useState("");
  const since = useMemo(() => new Date(Date.parse(`${today}T12:00:00Z`) - 400 * 86400000).toISOString().slice(0, 10), [today]);

  useEffect(() => {
    if (!supabase) return undefined;
    let alive = true;
    (async () => {
      const [quotes, team, marks] = await Promise.all([loadPipelineQuotes(supabase, `${since}T00:00:00Z`), loadTeam(supabase), loadManual(supabase)]);
      if (!alive) return;
      setManual(marks);
      const cuits = quotes.quotes.map((quote) => String(quote.client_cuit || "").replace(/\D/g, "")).filter((cuit) => cuit.length === 11);
      const names = [...quotes.quotes.filter((quote) => String(quote.client_cuit || "").replace(/\D/g, "").length !== 11).map((quote) => quote.client_name),
        ...clients.filter((client) => client?.lastQuotedAt && String(client.cuit || "").replace(/\D/g, "").length !== 11).map((client) => client.company)].filter(Boolean);
      const allCuits = [...cuits, ...clients.filter((client) => client?.lastQuotedAt).map((client) => String(client.cuit || "").replace(/\D/g, ""))];
      const sales = await loadPipelineSales(supabase, { cuits: allCuits, names, since });
      if (alive) setState({ loading: false, error: quotes.error, quotes: quotes.quotes, items: quotes.items, withoutItems: quotes.withoutItems, team, sales: sales.rows, salesError: sales.error });
    })();
    return () => { alive = false; };
  }, [supabase, since]); // eslint-disable-line react-hooks/exhaustive-deps

  // Pronóstico: lo facturado del mes (misma cuenta que Mis ventas) y el objetivo del mes.
  useEffect(() => {
    if (!supabase) return undefined;
    let alive = true;
    (async () => {
      try {
        const period = resolvePeriod(defaultPick("mes", today, 0), today);
        const [board, names, config] = await Promise.all([loadVendedoresBoard(supabase, period), loadSellerNames(supabase), loadSellerConfig(supabase)]);
        if (alive) setForecastData({ board, names, config, error: "" });
      } catch (failure) {
        if (alive) setForecastData({ board: null, names: { names: {}, emails: {} }, config: { overrides: {}, meses: {} }, error: failure?.message || String(failure) });
      }
    })();
    return () => { alive = false; };
  }, [supabase, today]);

  const pipeline = useMemo(() => {
    const fromQuotes = opportunitiesFromQuotes(state.quotes, state.items, state.team);
    const fromCotice = opportunitiesFromCotice(clients, fromQuotes, { ownerEmail: email, ownerName: fullName || email });
    return buildPipeline({ opportunities: [...fromQuotes, ...fromCotice], comprobantes: state.sales, manual: manual.manual, probabilities: manual.probabilities, today });
  }, [state, clients, email, fullName, manual, today]);
  const sellers = useMemo(() => bySeller(pipeline), [pipeline]);
  const visible = useMemo(() => visibleFor(pipeline, { email, userId, seeAll, seller }), [pipeline, email, userId, seeAll, seller]);
  const totals = useMemo(() => stageTotals(visible), [visible]);
  const pareto = useMemo(() => lossPareto(visible), [visible]);
  const forecast = useMemo(() => {
    if (!forecastData?.board) return null;
    const directory = sellerDirectory({ names: forecastData.names.names, emails: forecastData.names.emails, overrides: forecastData.config.overrides });
    const assignments = assignmentsMap(forecastData.board.assignments?.rows || []);
    const target = seeAll ? seller : email.toLowerCase();
    const ids = target
      ? (target === email.toLowerCase() ? myIds(email, { ...forecastData.names, fullName }) : new Set([...directory.values()].filter((entry) => entry.key === target).map((entry) => String(entry.id))))
      : new Set([...directory.values()].filter((entry) => entry.isSeller).map((entry) => String(entry.id)));
    const invoiced = salesOf(forecastData.board.rows, { ids, directory, assignments }).usd;
    return monthForecast({ pipeline: visible, invoicedUsd: invoiced, goalUsd: monthGoal(forecastData.config.meses, today.slice(0, 7), target), today });
  }, [forecastData, visible, seeAll, seller, email, fullName, today]);
  const stale = visible.filter((opp) => opp.suggestLost);
  const probs = probabilitiesWith(manual.probabilities);
  const canEdit = !manual.missing && Boolean(supabase);

  async function saveChange(opp, change) {
    const built = manualRow({ id: opp.id, ownerId: opp.ownerId, ...change }, userId);
    if (built.error) { setNotice(built.error); return; }
    setBusyId(opp.id); setNotice("");
    try {
      await saveManual(supabase, built.row);
      setManual((current) => ({ ...current, manual: { ...current.manual, [opp.id]: built.row } }));
      setNotice(`${opp.client || "Oportunidad"}: guardado.`);
      setOpenId("");
    } catch (failure) {
      setNotice(`No se pudo guardar: ${failure?.message || failure}`);
    } finally { setBusyId(""); }
  }
  async function saveProbs(next) {
    setBusyId("__probs"); setNotice("");
    try { await saveProbabilities(supabase, next, userId); setManual((current) => ({ ...current, probabilities: next })); setNotice("Probabilidades guardadas."); }
    catch (failure) { setNotice(`No se pudieron guardar: ${failure?.message || failure}`); }
    finally { setBusyId(""); }
  }

  if (!supabase) return <OfflineNotice what="El embudo de oportunidades" />;
  const byStage = (id) => visible.filter((opp) => opp.stage === id).sort((a, b) => (b.weighted - a.weighted) || (b.amountUsd - a.amountUsd) || b.date.localeCompare(a.date));
  return (
    <div className="content-stack sales-pipeline">
      <section className="panel">
        <div className="panel-head"><div><span className="eyebrow">Presupuestos · dólares sin IVA · últimos 13 meses</span><h2>Embudo de oportunidades</h2></div></div>
        <p className="muted small">Cada presupuesto es una oportunidad. Pasa a <strong>Ganada sola</strong> cuando en Contabilium aparece una factura o COT del mismo cliente (mismo CUIT) dentro de los {WIN_WINDOW_DAYS} días y cubre al menos el {Math.round(WIN_SHARE * 100)} % del monto. Con más de {STALE_DAYS} días sin movimiento te sugiere marcarla perdida. «Ponderado» = monto × probabilidad de la etapa.</p>
        {manual.missing ? <p className="form-notice">Modo automático: los cambios a mano (etapa, motivo de pérdida, cierre esperado y notas) se activan cuando se aplique la tabla de oportunidades. Mientras tanto la etapa sale del estado del presupuesto y de las ventas de Contabilium.</p> : null}
        {state.withoutItems ? <p className="form-notice">Ves los presupuestos de todos pero no sus renglones: los montos pueden figurar en 0 hasta que se aplique la tabla de oportunidades.</p> : null}
        {state.error ? <p className="form-notice">No se pudieron leer los presupuestos: {state.error}</p> : null}
        {state.salesError ? <p className="form-notice">No se pudieron leer todas las ventas de Contabilium: {state.salesError}</p> : null}
        {notice ? <p className="form-notice" role="status">{notice}</p> : null}
        {seeAll ? (
          <div className="billing-filters">
            <select value={seller} onChange={(event) => setSeller(event.target.value)} aria-label="Comercial">
              <option value={ALL}>Todo el equipo</option>
              {sellers.map((row) => <option key={row.key} value={row.key}>{row.name}</option>)}
            </select>
          </div>
        ) : null}
        {state.loading ? <div className="ml-skeleton" role="status" aria-label="Cargando"><i /><i /><i /></div> : (
          <div className="gerencia-kpi-grid">
            <article className="gerencia-kpi"><span>Abiertas</span><strong>{totals.open.count}</strong><div className="gerencia-kpi-sub"><small className="muted">{usd(totals.open.usd)}</small></div></article>
            <article className="gerencia-kpi"><span>Ponderado</span><strong>{usd(totals.open.weighted)}</strong><div className="gerencia-kpi-sub"><small className="muted">lo que se espera que entre</small></div></article>
            <article className={`gerencia-kpi${forecast?.goal && forecast.pct < 80 ? " is-warn" : ""}`}>
              <span>Pronóstico del mes</span>
              <strong>{forecast ? usd(forecast.forecast) : "—"}</strong>
              <div className="gerencia-kpi-sub">
                {forecast ? <small className="muted">facturado {usd(forecast.invoiced)} + ponderado {usd(forecast.weighted)}</small> : <small className="muted">{forecastData?.error ? "sin datos de ventas" : "calculando…"}</small>}
                {forecast?.goal ? <small><strong>{forecast.pct} %</strong> del objetivo ({usd(forecast.goal)}){forecast.gap ? ` · faltan ${usd(forecast.gap)}` : ""}</small> : forecast ? <small className="muted">sin objetivo cargado</small> : null}
              </div>
            </article>
            <article className={`gerencia-kpi${stale.length ? " is-warn" : ""}`}><span>Para revisar</span><strong>{stale.length}</strong><div className="gerencia-kpi-sub"><small className="muted">más de {STALE_DAYS} días sin movimiento</small></div></article>
          </div>
        )}
      </section>

      {!state.loading && !pipeline.length ? (
        <section className="panel"><p className="muted">Todavía no hay presupuestos guardados. Cuando armes uno en el Cotizador (o marques «Coticé hoy» en la ficha de un cliente), aparece acá como oportunidad.</p></section>
      ) : null}

      {!state.loading && pipeline.length ? (
        <div className="pipeline-board">
          {STAGES.map((stage) => <StageColumn key={stage.id} stage={stage} totals={totals.stages.find((row) => row.id === stage.id)} list={byStage(stage.id)} openId={openId} setOpenId={setOpenId} canEdit={canEdit} busyId={busyId} onSave={saveChange} showSeller={seeAll && !seller} />)}
        </div>
      ) : null}

      {seeAll && !seller && sellers.length ? (
        <section className="panel">
          <h3>Por comercial</h3>
          <div className="table-scroll"><table className="sales-history-table gerencia-table">
            <thead><tr><th scope="col">Comercial</th><th scope="col" className="num">Abiertas</th><th scope="col" className="num">Ponderado</th><th scope="col" className="num">Ganadas</th><th scope="col" className="num">Perdidas</th><th scope="col" className="num">% de cierre</th></tr></thead>
            <tbody>
              {sellers.map((row) => (
                <tr key={row.key}>
                  <td data-label="Comercial"><button type="button" className="link-button" onClick={() => setSeller(row.key)}>{row.name}</button>{row.stale ? <small className="muted"> · {row.stale} para revisar</small> : null}</td>
                  <td data-label="Abiertas" className="num">{row.open} · {usd(row.openUsd)}</td>
                  <td data-label="Ponderado" className="num">{usd(row.weighted)}</td>
                  <td data-label="Ganadas" className="num">{row.won} · {usd(row.wonUsd)}</td>
                  <td data-label="Perdidas" className="num">{row.lost}</td>
                  <td data-label="% de cierre" className="num">{row.rate === null ? "—" : `${row.rate} %`}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </section>
      ) : null}

      {!state.loading && pipeline.length ? (
        <section className="panel">
          <h3>Por qué perdemos</h3>
          {pareto.total ? (
            <ol className="pipeline-pareto">
              {pareto.rows.map((row) => (
                <li key={row.key}>
                  <span className="pipeline-pareto-label">{row.label}</span>
                  <span className="pipeline-pareto-bar" aria-hidden="true"><i style={{ width: `${Math.max(4, row.pct)}%` }} /></span>
                  <span className="pipeline-pareto-num">{row.count} · {row.pct} % <small className="muted">(acum. {row.cumulative} %) · {usd(row.usd)}</small></span>
                </li>
              ))}
            </ol>
          ) : <p className="muted small">Todavía no hay oportunidades perdidas.</p>}
          {pareto.rows.some((row) => row.key === "sin-motivo") ? <p className="muted small">«Sin motivo cargado» = no aceptadas en el Cotizador o cerradas sin elegir por qué.{manual.missing ? " Elegir el motivo se habilita con la tabla de oportunidades." : ""}</p> : null}
        </section>
      ) : null}

      {canEditProbabilities && !manual.missing ? (
        <section className="panel">
          <h3>Probabilidad por etapa</h3>
          <p className="muted small">Lo que se espera ganar de cada etapa. Vale para todo el equipo.</p>
          <ProbabilitiesForm key={JSON.stringify(probs)} value={probs} onSave={saveProbs} busy={busyId === "__probs"} />
        </section>
      ) : <p className="muted small">Probabilidades: Presupuestado {probs.presupuestado} %, En conversación {probs.conversacion} %, Negociación {probs.negociacion} %.</p>}
    </div>
  );
}
