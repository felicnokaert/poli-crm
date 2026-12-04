// Facturación → Reporte de saldos (04/12, Felipe: «tiene que coincidir TODO»; «proveedores en pesos → a USD»).
// Se sube el Excel de saldos que baja Contabilium (clientes o proveedores, de cada empresa). Clientes: se compara con la
// cuenta de la app y se explica cada diferencia. Proveedores: en dólares, con lo que parece pesos pasado al dólar BNA del
// día del reporte (estimado). Nunca escribe en Contabilium. Lógica en src/saldos-reporte.mjs.
import { useEffect, useMemo, useRef, useState } from "react";
import { Search, Upload } from "lucide-react";
import { companyLabel, money } from "./billing-view.mjs";
import { clientBalances, formatCuit, plural } from "./client-balances.mjs";
import { loadSaldoCuits, loadSaldos } from "./balances-data.js";
import { CAUSAS, compareClientes, proveedoresView } from "./saldos-reporte.mjs";
import { dollarFor, loadLatestReports, readReportFile, saveReport } from "./saldos-reporte-data.js";
import { adminFetch } from "./admin-api.mjs";
import { arToday } from "./ar-date.mjs";

const shortDate = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "—");
const usd = (value) => (value === null || value === undefined ? "—" : money(value, "USD"));
const reportKey = (report) => `${report.tipo}|${report.company}|${report.fecha}`;

/** Reportes guardados + los que se suben en esta visita (los subidos ganan). */
export function useSaldosReportes(supabase) {
  const [state, setState] = useState({ reports: [], missing: false, loading: true, error: "" });
  useEffect(() => {
    let alive = true;
    loadLatestReports(supabase).then((result) => { if (alive) setState({ ...result, loading: false, error: result.error || "" }); });
    return () => { alive = false; };
  }, [supabase]);
  return [state, setState];
}

/** Saldos de la app + CUIT de cada cliente (la misma lectura de Facturación → Saldos). */
export function useAppSaldos(supabase) {
  const [state, setState] = useState({ rows: [], cuits: new Map(), loading: true, error: "" });
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const rows = await loadSaldos(supabase);
        const cuits = await loadSaldoCuits(supabase, clientBalances(rows, { corte: false }).clients).catch(() => new Map());
        if (alive) setState({ rows, cuits, loading: false, error: "" });
      } catch (failure) { if (alive) setState({ rows: [], cuits: new Map(), loading: false, error: failure.message || String(failure) }); }
    })();
    return () => { alive = false; };
  }, [supabase]);
  return state;
}

export default function SaldosReporte({ supabase, canSave = false }) {
  const [saved, setSaved] = useSaldosReportes(supabase);
  const app = useAppSaldos(supabase);
  const [picked, setPicked] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [dollars, setDollars] = useState({});
  const fileRef = useRef(null);
  const reports = saved.reports;
  const current = reports.find((report) => reportKey(report) === picked) || reports[0] || null;
  useEffect(() => {
    if (!current || current.tipo !== "proveedores" || dollars[current.fecha] !== undefined) return;
    dollarFor(current.fecha).then((value) => setDollars((prev) => ({ ...prev, [current.fecha]: value })));
  }, [current, dollars]);

  async function upload(files) {
    const list = [...(files || [])];
    if (!list.length) return;
    setBusy("Leyendo…");
    const messages = [];
    const added = [];
    for (const file of list) {
      const { meta, rows, error } = await readReportFile(file);
      if (error) { messages.push(`${file.name}: ${error}`); continue; }
      if (!meta.tipo || !meta.company) { messages.push(`${file.name}: no reconozco la empresa o el tipo por el nombre del archivo (tiene que decir Saldos_Clientes_13619_AAAAMMDD o Saldos_Proveedores_…).`); continue; }
      added.push({ ...meta, fecha: meta.fecha || arToday(), rows, fileName: file.name, saved: false });
    }
    if (added.length) {
      setSaved((prev) => ({ ...prev, reports: [...added, ...prev.reports.filter((report) => !added.some((item) => item.tipo === report.tipo && item.company === report.company))] }));
      setPicked(reportKey(added[0]));
      messages.unshift(`${plural(added.length, "reporte leído", "reportes leídos")}: ${added.map((report) => `${report.tipo} ${companyLabel(report.company)} (${report.rows.length} filas)`).join(", ")}.`);
    }
    setNotice(messages.join(" "));
    setBusy("");
  }

  async function save(report) {
    setBusy("Guardando…");
    try {
      await saveReport(supabase, report, report.tipo === "proveedores" ? dollars[report.fecha] : null);
      setSaved((prev) => ({ ...prev, reports: prev.reports.map((item) => (item === report ? { ...item, saved: true } : item)) }));
      setNotice(`Guardado: ${report.tipo} de ${companyLabel(report.company)} del ${shortDate(report.fecha)}. Lo ve administración.`);
    } catch (failure) {
      setNotice(`No se pudo guardar: ${failure.message || failure}. Igual se compara sin guardar.`);
    }
    setBusy("");
  }

  return (
    <section className="panel saldos-reporte">
      <p className="muted small">Contabilium no da el saldo por cliente ni por proveedor por la API (ni los recibos). Para que coincida TODO, bajá de Contabilium el reporte de <strong>saldos de clientes</strong> o de <strong>proveedores</strong> de cada empresa (Excel) y subilo acá. La empresa sale del número del archivo: 13619 Poliplast, 15080 Foam Factory, 86486 Comarg, 57900 Poliocho. No se escribe nada en Contabilium.</p>
      <div className="saldos-reporte-upload">
        <input ref={fileRef} type="file" accept=".xlsx,.csv" multiple hidden onChange={(event) => { upload(event.target.files); event.target.value = ""; }} aria-label="Subir reporte de saldos de Contabilium" />
        <button type="button" className="primary" disabled={Boolean(busy)} onClick={() => fileRef.current?.click()}><Upload size={15} /> Subir reporte de Contabilium</button>
        {busy ? <span className="muted small">{busy}</span> : null}
      </div>
      {notice ? <p className="form-notice">{notice}</p> : null}
      {saved.missing && !saved.loading ? <p className="muted small">Todavía no se pueden guardar los reportes (falta aplicar la migración 20261204_contabilium_saldos_reporte.sql): se comparan sin guardar, solo en esta pantalla.</p> : null}
      {reports.length ? (
        <div className="segmented small saldos-reporte-picks" role="tablist" aria-label="Reporte">
          {reports.map((report) => (
            <button key={reportKey(report)} type="button" role="tab" aria-selected={current === report} className={current === report ? "selected" : ""} onClick={() => setPicked(reportKey(report))}>
              {report.tipo === "clientes" ? "Clientes" : "Proveedores"} · {companyLabel(report.company)} · {shortDate(report.fecha)}{report.saved ? "" : " (sin guardar)"}
            </button>
          ))}
        </div>
      ) : saved.loading ? <p className="muted">Buscando reportes guardados…</p> : <p className="muted">Todavía no hay ningún reporte. Subí uno para empezar.</p>}
      {current && !current.saved && canSave && !saved.missing ? <p className="small"><button type="button" className="secondary" disabled={Boolean(busy)} onClick={() => save(current)}>Guardar este reporte</button> <span className="muted">Reemplaza el del mismo día; lo ve administración.</span></p> : null}
      {current?.tipo === "clientes" ? <ClientesVsApp report={current} app={app} canReread={canSave} /> : null}
      {current?.tipo === "proveedores" ? <Proveedores report={current} dolar={dollars[current.fecha]} /> : null}
    </section>
  );
}

function ClientesVsApp({ report, app, canReread }) {
  const [causa, setCausa] = useState("dif");
  const [text, setText] = useState("");
  const [open, setOpen] = useState("");
  const [reread, setReread] = useState({});
  const result = useMemo(() => compareClientes({ report: report.rows, appRows: app.rows, company: report.company, fecha: report.fecha, cuits: app.cuits, today: arToday() }), [report, app]);
  if (app.loading) return <p className="muted">Leyendo los saldos de la app…</p>;
  if (app.error) return <p className="form-notice">No se pudieron leer los saldos de la app: {app.error}</p>;
  const { totals } = result;
  const words = text.trim().toLowerCase();
  const shown = result.list.filter((row) => (causa === "dif" ? !row.causas.includes("coincide") : causa === "todos" ? true : row.causas.includes(causa))
    && (!words || row.nombre.toLowerCase().includes(words) || (words.replace(/\D/g, "").length >= 4 && row.cuit.includes(words.replace(/\D/g, "")))));
  async function relee(row) {
    setReread((prev) => ({ ...prev, [row.key]: "Leyendo de Contabilium…" }));
    try {
      const response = await adminFetch({ action: "contabilium", op: "saldos-refresh", company: report.company, clienteIds: row.clienteIds });
      const body = await response.json().catch(() => ({}));
      setReread((prev) => ({ ...prev, [row.key]: response.ok ? `Releídos ${body.leidos ?? 0}; cambiaron ${body.cambiaron ?? 0}.${body.cambiaron ? " Recargá la página para ver el saldo nuevo." : " Contabilium da el mismo saldo por comprobante: la diferencia es un cobro sin imputar."}` : body.error || "No se pudo leer." }));
    } catch (failure) { setReread((prev) => ({ ...prev, [row.key]: failure.message || "No se pudo leer." })); }
  }
  return (
    <div className="saldos-compare">
      <div className="metric-grid billing-totals balance-cards">
        <article className="metric-card"><span>Según Contabilium</span><strong>{usd(totals.xl)}</strong><small>{shortDate(report.fecha)}</small></article>
        <article className="metric-card"><span>Según la app</span><strong>{usd(totals.app)}</strong><small>hoy, con el corte al 01/01/2026</small></article>
        <article className="metric-card"><span>Diferencia</span><strong>{usd(totals.diferencia)}</strong><small>{totals.coinciden} de {totals.clientes} coinciden</small></article>
      </div>
      <p className="muted small">En dólares, como el reporte: lo que está en pesos va al dólar de cada comprobante (igual que Contabilium). La app no ignora los pesos: los clientes solo en pesos coinciden igual que los demás.</p>
      <div className="segmented small saldos-causas" role="tablist" aria-label="Causa">
        <button type="button" role="tab" aria-selected={causa === "dif"} className={causa === "dif" ? "selected" : ""} onClick={() => setCausa("dif")}>Con diferencia ({totals.clientes - totals.coinciden})</button>
        {Object.entries(CAUSAS).filter(([id]) => id !== "coincide" && totals.porCausa[id]).map(([id, info]) => (
          <button key={id} type="button" role="tab" aria-selected={causa === id} className={causa === id ? "selected" : ""} onClick={() => setCausa(id)}>{info.label} ({totals.porCausa[id]})</button>
        ))}
        <button type="button" role="tab" aria-selected={causa === "todos"} className={causa === "todos" ? "selected" : ""} onClick={() => setCausa("todos")}>Todos ({totals.clientes})</button>
      </div>
      {CAUSAS[causa] ? <p className="small saldos-causa-texto">{CAUSAS[causa].texto}</p> : null}
      <div className="billing-filters">
        <label className="search"><Search size={15} /><input value={text} onChange={(event) => setText(event.target.value)} placeholder="Buscar cliente o CUIT" aria-label="Buscar cliente o CUIT" /></label>
      </div>
      {shown.length === 0 ? <p className="muted">Nada con ese filtro.</p> : (
        <div className="table-scroll"><table className="billing-table saldos-compare-table">
          <thead><tr><th scope="col">Cliente</th><th scope="col" className="num">Contabilium</th><th scope="col" className="num">App</th><th scope="col" className="num">Diferencia</th><th scope="col">Por qué</th></tr></thead>
          <tbody>
            {shown.slice(0, 200).map((row) => (
              <FragmentRow key={row.key} row={row} open={open === row.key} onToggle={() => setOpen(open === row.key ? "" : row.key)} canReread={canReread} reread={reread[row.key]} onReread={() => relee(row)} />
            ))}
          </tbody>
        </table></div>
      )}
      {shown.length > 200 ? <p className="muted small">Se muestran los primeros 200 (las diferencias más grandes primero).</p> : null}
    </div>
  );
}

function FragmentRow({ row, open, onToggle, canReread, reread, onReread }) {
  return (
    <>
      <tr className={open ? "is-open" : ""}>
        <td data-label="Cliente"><button type="button" className="link-button" aria-expanded={open} onClick={onToggle}>{row.nombre}</button>{row.cuit ? <small className="muted"> · {formatCuit(row.cuit)}</small> : null}</td>
        <td data-label="Contabilium" className="num">{usd(row.xl)}</td>
        <td data-label="App" className="num">{usd(row.app)}</td>
        <td data-label="Diferencia" className="num"><strong>{usd(row.diferencia)}</strong></td>
        <td data-label="Por qué">{row.causas.map((causa) => <span key={causa} className={`badge ${CAUSAS[causa]?.tone === "bad" ? "bad" : CAUSAS[causa]?.tone === "warn" ? "warn" : "ok"}`}>{CAUSAS[causa]?.label || causa}</span>)}</td>
      </tr>
      {open ? (
        <tr className="saldos-compare-detail"><td colSpan={5}>
          {row.causas.map((causa) => <p key={causa} className="small">{CAUSAS[causa]?.texto}</p>)}
          {row.delDia ? <p className="small muted">Del día del reporte en adelante: {usd(row.delDia)}.</p> : null}
          {row.ajustes.length ? <p className="small muted">Notas de crédito de ajuste: {row.ajustes.join(", ")} ({usd(row.ajuste)}).</p> : null}
          {row.resto ? <p className="small"><strong>Queda sin explicar por la app: {usd(row.resto)}</strong> (lo que Contabilium descuenta por un cobro que la app no ve).</p> : null}
          {row.items.length ? (
            <ul className="small saldos-items">{row.items.map((item) => <li key={`${item.tipo}${item.numero}`}>{item.tipo} {item.numero} · {shortDate(item.fecha)} · {money(item.pendiente, item.moneda)} ({usd(item.usd)})</li>)}</ul>
          ) : <p className="small muted">La app no tiene comprobantes con saldo de este cliente.</p>}
          {canReread && row.clienteIds.length ? <p className="small"><button type="button" className="secondary" onClick={onReread}>Volver a leer de Contabilium</button> <span className="muted">{reread || "Relee el saldo de cada comprobante de este cliente (solo lectura)."}</span></p> : null}
        </td></tr>
      ) : null}
    </>
  );
}

function Proveedores({ report, dolar }) {
  const [onlyPesos, setOnlyPesos] = useState(false);
  const [text, setText] = useState("");
  const view = useMemo(() => proveedoresView(report.rows, { dolar: dolar?.rate || 0 }), [report, dolar]);
  const words = text.trim().toLowerCase();
  const shown = view.list.filter((row) => (!onlyPesos || row.estimado) && (!words || row.razonSocial.toLowerCase().includes(words)));
  return (
    <div className="saldos-proveedores">
      <div className="metric-grid billing-totals balance-cards">
        <article className="metric-card"><span>Les debemos</span><strong>{usd(view.totals.debemos)}</strong><small>{companyLabel(report.company)}</small></article>
        <article className="metric-card"><span>A nuestro favor</span><strong>{usd(view.totals.aFavor)}</strong><small>anticipos y notas de crédito</small></article>
        <article className="metric-card"><span>Parecen pesos</span><strong>{view.totals.estimados}</strong><small>pasados a dólares (estimado)</small></article>
      </div>
      <p className="form-notice small"><span>El reporte de Contabilium dice «U$S» en todas las filas, pero los saldos de bancos, Mercado Libre, MAS TIN y de proveedores locales con más de USD 50.000 son pesos. Esos se pasan a dólares con el dólar BNA {dolar ? <>del {shortDate(dolar.fecha)} (${dolar.rate.toLocaleString("es-AR")}{dolar.exacto ? "" : ", el último guardado antes del reporte"})</> : "del día del reporte (todavía no lo leí)"} y quedan marcados <strong>estimado</strong>.</span></p>
      <details className="small saldos-como">
        <summary>¿Por qué estimado? ¿Cómo tener el dólar del día de cada gasto?</summary>
        <p>El reporte trae un solo saldo por proveedor, sin las fechas de sus comprobantes, así que no se puede saber de qué día es cada gasto. Para pasar cada gasto al dólar BNA del día en que se generó hace falta el detalle por comprobante: en Contabilium, la cuenta corriente del proveedor (sus facturas, notas y pagos con fecha) exportada a Excel. La API de Contabilium no lo da (probado el 03/12: compras, pagos y cuenta corriente de proveedores dan 404). Con ese Excel, la app puede convertir comprobante por comprobante; es el próximo paso si administración lo puede bajar.</p>
      </details>
      <div className="billing-filters">
        <label className="search"><Search size={15} /><input value={text} onChange={(event) => setText(event.target.value)} placeholder="Buscar proveedor" aria-label="Buscar proveedor" /></label>
        <label className="check-inline small"><input type="checkbox" checked={onlyPesos} onChange={(event) => setOnlyPesos(event.target.checked)} /> Solo los que parecen pesos</label>
      </div>
      <div className="table-scroll"><table className="billing-table">
        <thead><tr><th scope="col">Proveedor</th><th scope="col" className="num">Según el reporte</th><th scope="col" className="num">En dólares</th><th scope="col">Nota</th></tr></thead>
        <tbody>
          {shown.map((row) => (
            <tr key={`${row.razonSocial}|${row.nroDoc}`}>
              <td data-label="Proveedor">{row.razonSocial}{row.nroDoc ? <small className="muted"> · {formatCuit(row.nroDoc)}</small> : null}</td>
              <td data-label="Según el reporte" className="num">{row.enPesos ? money(row.saldo, "ARS") : money(row.saldo, "USD")}</td>
              <td data-label="En dólares" className="num"><strong>{usd(row.usd)}</strong></td>
              <td data-label="Nota">{row.estimado ? <span className="badge warn" title={row.motivo}>Parece pesos · estimado</span> : null}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
      <p className="muted small">{plural(view.totals.proveedores, "proveedor", "proveedores")} con saldo. Positivo = les debemos; negativo = a nuestro favor.</p>
    </div>
  );
}

