// Facturación → Preguntas (04/12, Felipe): dudas para administración (Juan Manuel) con su respuesta. Lo ven y responden
// los administradores y quien tenga Facturación; Felipe ve las respuestas acá mismo. Cada pregunta de saldos trae el
// cuadro en vivo que la explica. Servidor: lib/admin-questions.mjs (crm_system_status, sin migración).
import { useEffect, useMemo, useState } from "react";
import { adminFetch } from "./admin-api.mjs";
import { companyLabel, money } from "./billing-view.mjs";
import { plural } from "./client-balances.mjs";
import { compareClientes, corteResumen, notasDeAjuste } from "./saldos-reporte.mjs";
import { useAppSaldos, useSaldosReportes } from "./SaldosReporte.jsx";
import { arToday } from "./ar-date.mjs";
import { SALDOS_DESDE } from "./saldos-corte.mjs";

const shortDate = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "—");
const when = (iso) => (iso ? new Date(iso).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "");
const usd = (value) => money(value || 0, "USD");

export default function AdminQuestions({ supabase }) {
  const [state, setState] = useState({ questions: [], admin: false, loading: true, error: "" });
  const app = useAppSaldos(supabase);
  const [saved] = useSaldosReportes(supabase);
  const comparisons = useMemo(() => saved.reports.filter((report) => report.tipo === "clientes").map((report) => ({ report, result: compareClientes({ report: report.rows, appRows: app.rows, company: report.company, fecha: report.fecha, cuits: app.cuits, today: arToday() }) })), [saved.reports, app]);
  async function call(body) {
    const response = await adminFetch({ action: "admin-questions", ...body });
    const json = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(json.error || "No se pudo.");
    setState({ questions: json.questions || [], admin: Boolean(json.admin), loading: false, error: "" });
  }
  useEffect(() => { call({ op: "list" }).catch((failure) => setState((prev) => ({ ...prev, loading: false, error: failure.message }))); }, []);
  if (state.loading) return <p className="muted">Cargando preguntas…</p>;
  if (state.error) return <p className="form-notice">{state.error}</p>;
  const pending = state.questions.filter((question) => !question.respuesta && !question.cerrada).length;
  return (
    <section className="panel admin-questions">
      <p className="muted small">Dudas para administración sobre saldos y cuentas. Cada una trae los números en vivo. Respondé acá: Felipe ve la respuesta. {pending ? <strong>{plural(pending, "pregunta sin responder", "preguntas sin responder")}.</strong> : "Todas respondidas."}</p>
      {state.questions.map((question) => (
        <QuestionCard key={question.id} question={question} admin={state.admin} onCall={call} data={<QuestionData kind={question.datos} app={app} comparisons={comparisons} reportsLoading={saved.loading} />} />
      ))}
      {state.admin ? <NewQuestion onCall={call} /> : null}
    </section>
  );
}

function QuestionCard({ question, admin, onCall, data }) {
  const [texto, setTexto] = useState("");
  const [fecha, setFecha] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function send(body) {
    setBusy(true); setError("");
    try { await onCall(body); setTexto(""); setFecha(""); } catch (failure) { setError(failure.message); }
    setBusy(false);
  }
  return (
    <article className={`admin-question${question.cerrada ? " is-closed" : ""}`}>
      <header>
        <h3>{question.titulo}</h3>
        {question.cerrada ? <span className="badge ok">Cerrada</span> : question.respuesta ? <span className="badge ok">Respondida</span> : <span className="badge warn">Sin responder</span>}
      </header>
      {question.texto ? <p className="small">{question.texto}</p> : null}
      {question.datos ? data : null}
      <p className="admin-question-ask"><strong>{question.pregunta}</strong></p>
      {question.respuestas.length ? (
        <ul className="admin-question-answers">
          {question.respuestas.map((answer, index) => (
            <li key={`${answer.at}${index}`}><span className="muted small">{answer.by} · {when(answer.at)}</span>{answer.fecha ? <span className="small"> · Fecha propuesta: <strong>{shortDate(answer.fecha)}</strong></span> : null}{answer.texto ? <p>{answer.texto}</p> : null}</li>
          ))}
        </ul>
      ) : null}
      {!question.cerrada ? (
        <form className="admin-question-form" onSubmit={(event) => { event.preventDefault(); send({ op: "answer", id: question.id, texto, fecha }); }}>
          <textarea value={texto} onChange={(event) => setTexto(event.target.value)} rows={3} placeholder={question.respuesta ? "Agregar algo a la respuesta…" : "Tu respuesta…"} aria-label={`Respuesta: ${question.titulo}`} />
          {question.campoFecha ? <label className="small">Otra fecha (opcional) <input type="date" value={fecha} onChange={(event) => setFecha(event.target.value)} /></label> : null}
          <div className="admin-question-actions">
            <button type="submit" className="primary" disabled={busy || (!texto.trim() && !fecha)}>{busy ? "Guardando…" : "Responder"}</button>
            {admin ? <button type="button" className="secondary" disabled={busy} onClick={() => send({ op: "close", id: question.id })}>Cerrar pregunta</button> : null}
          </div>
          {error ? <p className="form-notice">{error}</p> : null}
        </form>
      ) : admin ? <button type="button" className="secondary" onClick={() => send({ op: "reopen", id: question.id })}>Volver a abrir</button> : null}
    </article>
  );
}

function NewQuestion({ onCall }) {
  const [titulo, setTitulo] = useState("");
  const [pregunta, setPregunta] = useState("");
  const [error, setError] = useState("");
  return (
    <details className="admin-question-new">
      <summary>Agregar una pregunta</summary>
      <form onSubmit={async (event) => { event.preventDefault(); setError(""); try { await onCall({ op: "ask", titulo, pregunta }); setTitulo(""); setPregunta(""); } catch (failure) { setError(failure.message); } }}>
        <input value={titulo} onChange={(event) => setTitulo(event.target.value)} placeholder="Título" aria-label="Título de la pregunta" />
        <textarea value={pregunta} onChange={(event) => setPregunta(event.target.value)} rows={3} placeholder="¿Qué le querés preguntar a administración?" aria-label="Pregunta" />
        <button type="submit" className="primary">Agregar</button>
        {error ? <p className="form-notice">{error}</p> : null}
      </form>
    </details>
  );
}

function QuestionData({ kind, app, comparisons, reportsLoading }) {
  if (app.loading) return <p className="muted small">Calculando con los saldos de la app…</p>;
  if (app.error) return <p className="form-notice small">No se pudieron leer los saldos: {app.error}</p>;
  if (kind === "corte") return <CorteData rows={app.rows} comparisons={comparisons} />;
  if (kind === "notas-ajuste") return <NotasAjusteData rows={app.rows} />;
  if (kind === "cobros") return <CobrosData comparisons={comparisons} loading={reportsLoading} />;
  return null;
}

function CorteData({ rows, comparisons }) {
  const resumen = useMemo(() => corteResumen(rows, { today: arToday() }), [rows]);
  const abiertos = comparisons.flatMap(({ report, result }) => result.list.filter((row) => row.causas.includes("corte")).map((row) => ({ ...row, company: report.company })));
  const deudaAbierta = abiertos.filter((row) => row.xl - row.app > 0).reduce((sum, row) => sum + (row.xl - row.app), 0);
  return (
    <div className="admin-question-data">
      <div className="table-scroll"><table className="billing-table">
        <thead><tr><th scope="col">Empresa</th><th scope="col" className="num">Clientes con ajuste</th><th scope="col" className="num">Comprobantes</th><th scope="col" className="num">Saldo SIN el corte</th><th scope="col" className="num">Saldo CON el corte</th><th scope="col" className="num">Diferencia</th></tr></thead>
        <tbody>
          {resumen.map((row) => (
            <tr key={row.company}>
              <td data-label="Empresa">{companyLabel(row.company)}{row.masViejo ? <small className="muted"> · desde {shortDate(row.masViejo)}</small> : null}</td>
              <td data-label="Clientes con ajuste" className="num">{row.clientesAjustados}</td>
              <td data-label="Comprobantes" className="num">{row.comprobantes}</td>
              <td data-label="Saldo SIN el corte" className="num">{usd(row.sinCorteUsd)}</td>
              <td data-label="Saldo CON el corte" className="num">{usd(row.conCorteUsd)}</td>
              <td data-label="Diferencia" className="num"><strong>{usd(row.conCorteUsd - row.sinCorteUsd)}</strong></td>
            </tr>
          ))}
        </tbody>
      </table></div>
      <p className="muted small">Saldo neto de todos los clientes en dólares (deudas menos saldos a favor; los pesos al dólar de cada comprobante). El corte deja en cero lo de antes del {shortDate(SALDOS_DESDE)}: deudas viejas y también saldos a favor viejos. En pesos y dólares: {resumen.map((row) => `${companyLabel(row.company)} compensa deudas por ${money(row.deuda.USD, "USD")} + ${money(row.deuda.ARS, "ARS")} y saldos a favor por ${money(row.favor.USD, "USD")} + ${money(row.favor.ARS, "ARS")}`).join("; ")}.</p>
      {comparisons.length ? (
        abiertos.length ? (
          <p className="small">Según el reporte de Contabilium, {plural(abiertos.length, "cliente sigue", "clientes siguen")} con saldo de antes del corte (deuda abierta ≈ {usd(deudaAbierta)}): {abiertos.map((row) => `${row.nombre} (${usd(row.xl - row.app)})`).join(", ")}.</p>
        ) : <p className="small">Según el reporte de Contabilium, ningún cliente sigue con saldo de antes del corte.</p>
      ) : <p className="muted small">Medido el 04/12 en Poliplast: Contabilium todavía muestra ≈ USD 507 de deuda de antes del corte (Maximiliano Zavaleta, Aero Surf, Laura Giménez). Subí el reporte de clientes en «Reporte de saldos» para verlo al día.</p>}
    </div>
  );
}

function NotasAjusteData({ rows }) {
  const list = useMemo(() => notasDeAjuste(rows), [rows]);
  if (!list.length) return <p className="small">Hoy no hay notas de crédito de ajuste sin aplicar.</p>;
  return (
    <div className="table-scroll admin-question-data"><table className="billing-table">
      <thead><tr><th scope="col">Cliente</th><th scope="col">Nota de crédito</th><th scope="col" className="num">En pesos</th><th scope="col" className="num">Dólar</th><th scope="col" className="num">En dólares</th></tr></thead>
      <tbody>
        {list.map((row) => (
          <tr key={`${row.company}${row.numero}`}>
            <td data-label="Cliente">{row.cliente} <small className="muted">· {companyLabel(row.company)}</small></td>
            <td data-label="Nota de crédito">{row.tipo} {row.numero} · {shortDate(row.fecha)}{row.antesDelCorte ? <small className="muted"> (antes del corte: la app ya no la cuenta)</small> : null}</td>
            <td data-label="En pesos" className="num">{money(row.pesos, "ARS")}</td>
            <td data-label="Dólar" className="num">{row.tc.toLocaleString("es-AR")}</td>
            <td data-label="En dólares" className="num">{usd(row.usd)}</td>
          </tr>
        ))}
      </tbody>
    </table></div>
  );
}

function CobrosData({ comparisons, loading }) {
  if (loading) return <p className="muted small">Buscando el reporte de clientes…</p>;
  const rows = comparisons.flatMap(({ report, result }) => result.list.filter((row) => row.causas.includes("a-cuenta")).map((row) => ({ ...row, company: report.company, fecha: report.fecha })));
  const favor = comparisons.reduce((sum, { result }) => sum + result.list.filter((row) => row.causas.includes("a-favor")).length, 0);
  if (!comparisons.length) return <p className="muted small">La lista se actualiza sola cuando se guarda un reporte de clientes en «Reporte de saldos».</p>;
  if (!rows.length) return <p className="small">Con el último reporte, no quedan cobros parciales sin imputar.{favor ? ` Hay ${plural(favor, "cliente", "clientes")} con saldo a favor en Contabilium que la app no ve.` : ""}</p>;
  return (
    <div className="table-scroll admin-question-data"><table className="billing-table">
      <thead><tr><th scope="col">Cliente</th><th scope="col" className="num">Facturas con saldo (app)</th><th scope="col" className="num">Contabilium</th><th scope="col" className="num">Cobro sin imputar</th></tr></thead>
      <tbody>
        {rows.map((row) => (
          <tr key={`${row.company}${row.key}`}>
            <td data-label="Cliente">{row.nombre} <small className="muted">· {companyLabel(row.company)} · reporte del {shortDate(row.fecha)}</small></td>
            <td data-label="Facturas con saldo (app)" className="num">{usd(row.app - row.delDia)}</td>
            <td data-label="Contabilium" className="num">{usd(row.xl)}</td>
            <td data-label="Cobro sin imputar" className="num"><strong>{usd(-row.resto)}</strong></td>
          </tr>
        ))}
      </tbody>
    </table></div>
  );
}
