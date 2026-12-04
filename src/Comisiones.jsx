// Ventas → Comisiones (antes Gerencia → Comisiones; 4/12 pasó a Ventas como última pestaña) (3/12, Felipe: «hasta que la factura no esté abonada no se paga la comisión»).
// Tres partes: Liquidación del mes (por persona: facturado, cobrado, pendiente, arrastre y a pagar, con aprobar y
// marcar pagada), Esquemas (cómo cobra cada uno; lo define gerencia) e Historial. Lo ven felipe@, juan@, david@,
// el perfil Gerencia y los lectores de RRHH; nunca comerciales. Lógica: src/commissions.mjs.
import { useEffect, useMemo, useState } from "react";
import { OfflineNotice } from "./StateNotice.jsx";
import { arToday } from "./ar-date.mjs";
import { money } from "./billing-view.mjs";
import { CHANNELS, RULE_FIELDS, SCHEME_TYPES, cobradoPct, defaultSchemes, isCommercialScheme, frozenLines, frozenSummary, historyRows, liquidate, liquidationCsv, mergeSchemes, monthLabel, normalizeScheme, paidKeys, payrollCsv, recentMonths } from "./commissions.mjs";
import { approveLiquidation, loadAccess, loadLiquidationLines, loadLiquidations, loadSales, loadSchemes, loadSellerNames, saveScheme, setLiquidationState } from "./commissions-data.js";

const usd = (value) => money(value, "USD");
const day = (iso) => (iso ? `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}/${String(iso).slice(2, 4)}` : "—");
const STATE = { cobrado: ["Cobrado", "is-ok"], parcial: ["Cobro parcial", "is-warn"], pendiente: ["Pendiente", "is-bad"] };
const LIQ_STATE = { aprobada: ["Aprobada · a pagar", "is-warn"], pagada: ["Pagada", "is-ok"] };

function download(name, text) {
  const url = URL.createObjectURL(new Blob(["﻿" + text], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url; link.download = name;
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const esc = (text) => String(text ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
/** Hoja para imprimir o guardar como PDF (detalle para explicarle a la persona). */
function printSheet({ nombre, period, totals, lines, frozen = null }) {
  const win = window.open("", "_blank");
  if (!win) return false;
  const row = (line) => `<tr><td>${esc(line.estado === "paga" ? "Se paga" : "Pendiente")}</td><td>${esc(line.origen === "mes" ? "Del mes" : "Arrastre")}</td><td>${esc(line.company)}</td><td>${esc(line.tipo)} ${esc(line.numero)}</td><td>${esc(day(line.fecha))}</td><td>${esc(line.cliente)}</td><td class="n">${esc(usd(line.base))}</td><td class="n">${esc(usd(line.comision))}</td></tr>`;
  win.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Comisión ${esc(nombre)} ${esc(period)}</title><style>
    body{font:13px/1.4 system-ui,sans-serif;color:#111;margin:24px}h1{font-size:18px;margin:0 0 4px}p{margin:2px 0}
    table{width:100%;border-collapse:collapse;margin-top:12px}th,td{border-bottom:1px solid #ddd;padding:4px 6px;text-align:left}.n{text-align:right;white-space:nowrap}
    .tot{margin-top:12px;font-size:14px}.tot strong{font-size:16px}</style></head><body>
    <h1>Comisión de ${esc(nombre)} · ${esc(monthLabel(period))}</h1>
    <p>Base: venta neta sin IVA en USD. La comisión se paga cuando la factura está cobrada; lo pendiente pasa al mes siguiente.</p>
    ${frozen ? `<p>Aprobada por ${esc(frozen.by)} el ${esc(day(frozen.at))}${frozen.paid ? ` · pagada el ${esc(day(frozen.paid))}` : ""}.</p>` : "<p>Borrador sin aprobar.</p>"}
    <div class="tot"><p>A pagar este mes: <strong>${esc(usd(totals.aPagar))}</strong></p><p>Comisión que queda pendiente de cobro: ${esc(usd(totals.comisionPendiente))}</p></div>
    <table><thead><tr><th>Estado</th><th>Origen</th><th>Empresa</th><th>Comprobante</th><th>Fecha</th><th>Cliente</th><th class="n">Base USD</th><th class="n">Comisión</th></tr></thead><tbody>${lines.map(row).join("")}</tbody></table>
    <script>window.onload=function(){window.print()}<\/script></body></html>`);
  win.document.close();
  return true;
}

const upsertScheme = (list, scheme) => (list.some((item) => item.persona === scheme.persona) ? list.map((item) => (item.persona === scheme.persona ? scheme : item)) : [...list, scheme]);

function Chip({ tone, children }) { return <span className={`comis-chip ${tone}`}>{children}</span>; }

export default function Comisiones({ supabase = null, email = "", today = arToday() }) {
  const [part, setPart] = useState("mes");
  const [period, setPeriod] = useState(() => recentMonths(today, 2)[1]); // el mes anterior: el que se liquida
  const [state, setState] = useState({ loading: true, error: "" });
  const [access, setAccess] = useState({ access: null, missing: true });
  const [schemes, setSchemes] = useState([]);
  const [schemesMissing, setSchemesMissing] = useState(false);
  const [sales, setSales] = useState(null);
  const [liqs, setLiqs] = useState({ liquidaciones: [], lineas: [], missing: true });
  const [productividad, setProductividad] = useState({});
  const [open, setOpen] = useState("");
  const [notice, setNotice] = useState("");
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!supabase) return undefined;
    let alive = true;
    (async () => {
      setState({ loading: true, error: "" });
      try {
        const [who, names, saved, liq] = await Promise.all([loadAccess(supabase, email), loadSellerNames(supabase), loadSchemes(supabase), loadLiquidations(supabase)]);
        if (!alive) return;
        setAccess(who);
        setSchemesMissing(saved.missing);
        setSchemes(mergeSchemes(saved.rows, defaultSchemes(names.names, names.emails)));
        setLiqs(liq);
        setState({ loading: false, error: saved.error || "" });
      } catch (failure) { if (alive) setState({ loading: false, error: failure?.message || String(failure) }); }
    })();
    return () => { alive = false; };
  }, [supabase, email, tick]);

  // 4/12 (Felipe): sin quien no es comercial (Nahuel, Francisco).
  const active = useMemo(() => schemes.filter((scheme) => scheme.activo && isCommercialScheme(scheme)), [schemes]);
  const from = useMemo(() => {
    const starts = active.filter((scheme) => scheme.tipo === "ventas").map((scheme) => scheme.desde).filter((month) => month <= period);
    return `${starts.length ? starts.sort()[0] : period}-01`;
  }, [active, period]);

  useEffect(() => {
    if (!supabase) return undefined;
    let alive = true;
    setSales(null);
    loadSales(supabase, { from, period })
      .then((data) => { if (alive) setSales(data); })
      .catch((failure) => { if (alive) setSales({ error: failure?.message || String(failure), comprobantes: [], items: [] }); });
    return () => { alive = false; };
  }, [supabase, from, period, tick]);

  const current = useMemo(() => new Map(liqs.liquidaciones.filter((liq) => liq.periodo === period && liq.estado !== "anulada").map((liq) => [liq.persona, liq])), [liqs, period]);
  const rows = useMemo(() => {
    if (!sales || sales.error) return [];
    return active.map((scheme) => {
      const result = liquidate({ scheme, period, comprobantes: sales.comprobantes, items: sales.items, paid: paidKeys(liqs.lineas, liqs.liquidaciones, scheme.persona, period), productividad: productividad[scheme.persona] || 0 });
      const frozen = current.get(scheme.persona);
      return { ...result, nombre: scheme.nombre || scheme.persona, persona: scheme.persona, tipo: scheme.tipo, frozen, estado: frozen?.estado || "" };
    });
  }, [active, sales, liqs, period, productividad, current]);

  if (!supabase) return <OfflineNotice what="Las comisiones" />;
  if (state.loading) return <section className="panel"><div className="ml-skeleton" role="status" aria-label="Cargando"><i /><i /><i /></div></section>;
  if (!access.access) return <section className="panel"><p className="muted">Comisiones lo ven solo gerencia y RRHH.</p></section>;
  const canEdit = access.access === "gerencia";
  const canSave = canEdit && !schemesMissing;

  async function approve(row) {
    if (!window.confirm(`¿Aprobar la liquidación de ${row.nombre} de ${monthLabel(period)} por ${usd(row.totals.aPagar)}? Queda congelada y pasa a «a pagar».`)) return;
    try {
      await approveLiquidation(supabase, { persona: row.persona, nombre: row.nombre, period, totals: row.totals, resumen: frozenSummary(row), lines: frozenLines(row, row.persona) });
      setNotice(`Liquidación de ${row.nombre} aprobada.`); setTick((n) => n + 1);
    } catch (failure) { setNotice(`No se pudo aprobar: ${failure?.message || failure}`); }
  }
  async function changeState(row, estado, ask) {
    if (ask && !window.confirm(ask)) return;
    try { await setLiquidationState(supabase, row.frozen.id, estado); setNotice(estado === "pagada" ? `${row.nombre}: marcada pagada.` : `${row.nombre}: ${estado}.`); setTick((n) => n + 1); }
    catch (failure) { setNotice(`No se pudo: ${failure?.message || failure}`); }
  }

  const totals = rows.reduce((acc, row) => ({ facturado: acc.facturado + row.totals.facturado, cobrado: acc.cobrado + row.totals.cobradoMes, arrastre: acc.arrastre + row.totals.arrastre, pendiente: acc.pendiente + row.totals.pendienteMes, aPagar: acc.aPagar + (row.frozen ? Number(row.frozen.monto_usd) || 0 : row.totals.aPagar), stale: acc.stale + row.totals.stale }), { facturado: 0, cobrado: 0, arrastre: 0, pendiente: 0, aPagar: 0, stale: 0 });
  const zeroPct = active.filter((scheme) => scheme.tipo === "ventas" && !scheme.pct && !scheme.reglas.length);

  return (
    <div className="content-stack comisiones">
      <section className="panel gerencia-head">
        <div className="segmented small" role="tablist" aria-label="Comisiones">
          {[["mes", "Liquidación del mes"], ["esquemas", "Esquemas"], ["historial", "Historial"]].map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={part === id} className={part === id ? "selected" : ""} onClick={() => setPart(id)}>{label}</button>)}
        </div>
        {schemesMissing ? <p className="form-notice">Simulación: las tablas de Comisiones todavía no están en la base (falta aplicar la migración con OK de Felipe). Se calcula todo, pero no se guardan esquemas, aprobaciones ni pagos.</p> : null}
        {access.access === "rrhh" ? <p className="muted small">Ves Comisiones como RRHH: podés consultar y marcar lo aprobado como pagado. Los esquemas los define gerencia.</p> : null}
        {notice ? <p className="form-notice" role="status">{notice}</p> : null}
        {state.error ? <p className="form-notice">No se pudo leer: {state.error}</p> : null}
      </section>

      {part === "mes" && (
        <>
          <section className="panel">
            <div className="comis-toolbar">
              <label className="comis-field"><span>Mes a liquidar</span>
                <select value={period} onChange={(event) => { setPeriod(event.target.value); setOpen(""); }}>{recentMonths(today, 12).map((month) => <option key={month} value={month}>{monthLabel(month)}</option>)}</select>
              </label>
              <button type="button" className="secondary" disabled={!rows.length} onClick={() => download(`comisiones-a-pagar-${period}.csv`, payrollCsv(rows, period))}>Descargar «a pagar» (CSV)</button>
            </div>
            <p className="muted small">Base: venta neta sin IVA en USD de Contabilium (FC, ND y COT suman; NC y NCT restan; sin impuesto interno, fletes ni intereses). Se paga lo <strong>cobrado</strong> (saldo 0) del mes, más lo cobrado de meses anteriores que estaba pendiente. Lo no cobrado pasa al mes siguiente.</p>
            {!sales ? <div className="ml-skeleton" role="status" aria-label="Cargando"><i /><i /></div> : sales.error ? <p className="form-notice">No se pudieron leer las ventas: {sales.error}</p> : (
              <>
                <div className="gerencia-kpi-grid">
                  <article className="gerencia-kpi"><span>Facturado del mes</span><strong>{usd(totals.facturado)}</strong></article>
                  <article className="gerencia-kpi"><span>Cobrado del mes</span><strong>{usd(totals.cobrado)}</strong>{cobradoPct({ facturado: totals.facturado, cobradoMes: totals.cobrado }) != null ? <div className="gerencia-kpi-sub"><small>{cobradoPct({ facturado: totals.facturado, cobradoMes: totals.cobrado })} % de lo facturado</small></div> : null}{totals.arrastre ? <div className="gerencia-kpi-sub"><small>+ {usd(totals.arrastre)} de meses anteriores</small></div> : null}</article>
                  <article className={`gerencia-kpi${totals.pendiente ? " is-bad" : ""}`}><span>Pendiente de cobro</span><strong>{usd(totals.pendiente)}</strong></article>
                  <article className="gerencia-kpi"><span>Comisiones a pagar</span><strong>{usd(totals.aPagar)}</strong></article>
                </div>
                {totals.stale ? <p className="form-notice">{totals.stale} comprobante(s) pendientes con «saldo sin verificar»: su saldo no se releyó de Contabilium hace más de 3 días. Puede que ya estén cobrados.</p> : null}
                {zeroPct.length ? <p className="form-notice">Sin % cargado: {zeroPct.map((scheme) => scheme.nombre).join(", ")}. Su comisión da 0 hasta que gerencia complete el esquema (pestaña Esquemas).</p> : null}
                <div className="table-scroll"><table className="sales-history-table gerencia-table comis-table">
                  <thead><tr><th scope="col">Persona</th><th scope="col" className="num">Facturado</th><th scope="col" className="num">Cobrado del mes</th><th scope="col" className="num">Arrastre cobrado</th><th scope="col" className="num">Pendiente</th><th scope="col" className="num" title="Qué parte de lo que facturó en el mes ya está cobrada">% cobrado</th><th scope="col" className="num">A pagar</th><th scope="col">Estado</th></tr></thead>
                  <tbody>{rows.map((row) => {
                    const [label, tone] = LIQ_STATE[row.estado] || ["Sin aprobar", "is-muted"];
                    return (
                      <tr key={row.persona} className={open === row.persona ? "is-open" : ""}>
                        <td data-label="Persona"><button type="button" className="comis-link" aria-expanded={open === row.persona} onClick={() => setOpen(open === row.persona ? "" : row.persona)}>{row.nombre}</button><small className="muted"> {SCHEME_TYPES.find(([id]) => id === row.tipo)?.[1]}</small></td>
                        <td data-label="Facturado" className="num">{usd(row.totals.facturado)}</td>
                        <td data-label="Cobrado del mes" className="num">{usd(row.totals.cobradoMes)}</td>
                        <td data-label="Arrastre cobrado" className="num">{usd(row.totals.arrastre)}</td>
                        <td data-label="Pendiente" className={`num${row.totals.pendienteMes > 0 ? " gerencia-down" : ""}`}>{usd(row.totals.pendienteMes)}</td>
                        <td data-label="% cobrado" className="num">{cobradoPct(row.totals) == null ? "—" : `${cobradoPct(row.totals)} %`}</td>
                        <td data-label="A pagar" className="num"><strong>{usd(row.frozen ? row.frozen.monto_usd : row.totals.aPagar)}</strong></td>
                        <td data-label="Estado"><Chip tone={tone}>{label}</Chip></td>
                      </tr>
                    );
                  })}</tbody>
                </table></div>
              </>
            )}
          </section>
          {open && rows.find((row) => row.persona === open) ? (
            <PersonDetail key={`${open}-${period}`} supabase={supabase} row={rows.find((row) => row.persona === open)} period={period} canEdit={canEdit && !liqs.missing} canPay={!liqs.missing}
              productividad={productividad[open] || ""} onProductividad={(value) => setProductividad((currentMap) => ({ ...currentMap, [open]: value }))}
              onApprove={approve} onState={changeState} onClose={() => setOpen("")} />
          ) : null}
        </>
      )}

      {part === "esquemas" && <Schemes schemes={schemes} canEdit={canEdit} canSave={canSave} who={email}
        onSaved={(scheme) => { setSchemes((list) => upsertScheme(list, { ...scheme, saved: true })); setTick((n) => n + 1); }}
        onLocal={(scheme) => setSchemes((list) => upsertScheme(list, scheme))}
        save={(scheme) => saveScheme(supabase, scheme, email)} />}

      {part === "historial" && <History supabase={supabase} liqs={liqs} canEdit={canEdit} onState={async (liq, estado) => { try { await setLiquidationState(supabase, liq.id, estado); setTick((n) => n + 1); } catch (failure) { setNotice(`No se pudo: ${failure?.message || failure}`); } }} />}
    </div>
  );
}

function LinesTable({ lines, empty }) {
  if (!lines.length) return <p className="muted small">{empty}</p>;
  return (
    <div className="table-scroll"><table className="sales-history-table gerencia-table comis-table">
      <thead><tr><th scope="col">Comprobante</th><th scope="col">Cliente</th><th scope="col">Fecha</th><th scope="col" className="num">Base USD</th><th scope="col" className="num">Comisión</th><th scope="col">Cobro</th></tr></thead>
      <tbody>{lines.map((line) => {
        const [label, tone] = STATE[line.state] || (line.estado === "paga" ? STATE.cobrado : STATE.pendiente);
        return (
          <tr key={`${line.company}|${line.id || line.comprobante_id}`}>
            <td data-label="Comprobante"><strong>{line.tipo} {line.numero}</strong> <small className="muted">{line.company}{line.origen === "arrastre" ? ` · de ${monthLabel(String(line.fecha).slice(0, 7))}` : ""}</small></td>
            <td data-label="Cliente">{line.cliente || "—"}</td>
            <td data-label="Fecha">{day(line.fecha)}</td>
            <td data-label="Base USD" className={`num${Number(line.base ?? line.base_usd) < 0 ? " gerencia-down" : ""}`}>{usd(line.base ?? line.base_usd)}</td>
            <td data-label="Comisión" className="num">{usd(line.comision ?? line.comision_usd)}{line.floorOk === false ? <small className="muted"> (bajo el piso)</small> : null}</td>
            <td data-label="Cobro"><Chip tone={tone}>{label}{line.state === "parcial" ? ` ${line.paidPct} %` : ""}</Chip>{line.stale ? <Chip tone="is-warn">saldo sin verificar</Chip> : null}</td>
          </tr>
        );
      })}</tbody>
    </table></div>
  );
}

function PersonDetail({ supabase, row, period, canEdit, canPay, productividad, onProductividad, onApprove, onState, onClose }) {
  const [frozenLinesState, setFrozenLines] = useState(null);
  useEffect(() => {
    if (!row.frozen) return undefined;
    let alive = true;
    loadLiquidationLines(supabase, row.frozen.id).then((data) => { if (alive) setFrozenLines(data.map((line) => ({ ...line, id: line.comprobante_id, base: Number(line.base_usd), comision: Number(line.comision_usd), state: line.estado === "paga" ? "cobrado" : "pendiente" }))); }).catch(() => { if (alive) setFrozenLines([]); });
    return () => { alive = false; };
  }, [supabase, row.frozen]);
  const frozen = row.frozen;
  const paidLines = frozen ? (frozenLinesState || []).filter((line) => line.estado === "paga") : row.lines;
  const pendingLines = frozen ? (frozenLinesState || []).filter((line) => line.estado !== "paga") : row.pending;
  const totals = frozen ? { ...row.totals, aPagar: Number(frozen.monto_usd) || 0, comisionPendiente: Number(frozen.pendiente_usd) || 0 } : row.totals;
  const frozenInfo = frozen ? { by: frozen.aprobada_por, at: frozen.aprobada_at, paid: frozen.pagada_at } : null;
  return (
    <section className="panel comis-detail" aria-label={`Detalle de ${row.nombre}`} ref={(node) => { if (node && !node.dataset.shown) { node.dataset.shown = "1"; node.scrollIntoView?.({ behavior: "smooth", block: "start" }); } }}>
      <div className="panel-head">
        <div><span className="eyebrow">{monthLabel(period)}</span><h2>{row.nombre}</h2></div>
        <button type="button" className="secondary" onClick={onClose}>Cerrar</button>
      </div>
      {frozen ? <p className="muted small">Aprobada por {frozen.aprobada_por} el {day(frozen.aprobada_at)}{frozen.pagada_at ? ` · pagada el ${day(frozen.pagada_at)} (${frozen.pagada_por})` : " · falta pagar"}. Lo que se ve es lo congelado al aprobar.</p> : null}
      <div className="gerencia-kpi-grid">
        <article className="gerencia-kpi"><span>A pagar</span><strong>{usd(totals.aPagar)}</strong><div className="gerencia-kpi-sub"><small>del mes {usd(row.totals.comisionMes)}</small><small>arrastre {usd(row.totals.comisionArrastre)}</small>{totals.fijo ? <small>fijo {usd(totals.fijo)}</small> : null}{totals.productividad ? <small>productividad {usd(totals.productividad)}</small> : null}</div></article>
        <article className={`gerencia-kpi${totals.comisionPendiente ? " is-bad" : ""}`}><span>Comisión que queda pendiente</span><strong>{usd(totals.comisionPendiente)}</strong><div className="gerencia-kpi-sub"><small>se paga cuando se cobre</small></div></article>
      </div>
      {row.tipo === "productividad" && !frozen ? (
        <label className="comis-field"><span>Productividad del mes (USD, la carga gerencia)</span><input type="number" min="0" step="0.01" inputMode="decimal" value={productividad} onChange={(event) => onProductividad(event.target.value)} disabled={!canEdit} /></label>
      ) : null}
      {row.noLines.length && !frozen ? <p className="form-notice">{row.noLines.length} comprobante(s) todavía sin renglones en la copia de Contabilium (no se pueden calcular): {row.noLines.slice(0, 5).map((comp) => `${comp.tipo} ${comp.numero}`).join(", ")}{row.noLines.length > 5 ? "…" : ""}. Se suman cuando se copien.</p> : null}
      {Object.entries(row.floorMonths).some(([, floor]) => !floor.alcanzado) && !frozen ? <p className="form-notice">No llegó al piso en: {Object.entries(row.floorMonths).filter(([, floor]) => !floor.alcanzado).map(([month, floor]) => `${monthLabel(month)} (${usd(floor.facturado)})`).join(", ")}. Esos meses no comisionan.</p> : null}
      <h3 className="comis-h3">Se paga este mes ({paidLines.length})</h3>
      {frozen && !frozenLinesState ? <div className="ml-skeleton" role="status" aria-label="Cargando"><i /></div> : <LinesTable lines={paidLines} empty="Nada cobrado para pagar este mes." />}
      <h3 className="comis-h3">Queda pendiente de cobro ({pendingLines.length})</h3>
      {frozen && !frozenLinesState ? null : <LinesTable lines={pendingLines} empty="No queda nada pendiente." />}
      <div className="comis-actions">
        <button type="button" className="secondary" onClick={() => download(`comision-${row.nombre.replace(/\W+/g, "-")}-${period}.csv`, liquidationCsv({ ...row, totals, lines: paidLines.map((line) => ({ ...line, estado: "paga" })), pending: pendingLines.map((line) => ({ ...line, estado: "pendiente" })) }, row.nombre))}>Descargar detalle (CSV)</button>
        <button type="button" className="secondary" onClick={() => { if (!printSheet({ nombre: row.nombre, period, totals, lines: [...paidLines.map((line) => ({ ...line, estado: "paga" })), ...pendingLines.map((line) => ({ ...line, estado: "pendiente" }))], frozen: frozenInfo })) window.alert("El navegador bloqueó la ventana para imprimir."); }}>Imprimir o guardar PDF</button>
        {!frozen && canEdit ? <button type="button" className="primary" onClick={() => onApprove(row)}>Aprobar liquidación</button> : null}
        {frozen?.estado === "aprobada" && canPay ? <button type="button" className="primary" onClick={() => onState(row, "pagada", `¿Marcar como pagada la comisión de ${row.nombre} (${usd(frozen.monto_usd)})?`)}>Marcar pagada</button> : null}
        {frozen && canEdit ? <button type="button" className="danger-link" onClick={() => onState(row, "anulada", `¿Anular la liquidación aprobada de ${row.nombre}? Lo que se había pagado con ella vuelve a quedar sin pagar y se puede aprobar de nuevo.`)}>Anular</button> : null}
      </div>
    </section>
  );
}

function Schemes({ schemes, canEdit, canSave, save, onSaved, onLocal, who }) {
  const [editing, setEditing] = useState("");
  const sellerOptions = useMemo(() => {
    const map = new Map();
    for (const scheme of schemes) for (const id of scheme.vendedores) if (!map.has(id)) map.set(id, scheme.nombre);
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1], "es"));
  }, [schemes]);
  return (
    <section className="panel">
      <div className="panel-head"><div><h2>Esquema de cada persona</h2><p className="muted small">Lo define gerencia (Juan y David). Comerciales: % de la venta cobrada. Operarios y administración: productividad que se carga a mano cada mes, o un monto fijo.</p></div>
        {canEdit ? <button type="button" className="secondary" onClick={() => setEditing("__nuevo")}>+ Persona</button> : null}</div>
      {editing === "__nuevo" ? <SchemeForm scheme={normalizeScheme({ tipo: "productividad" })} isNew sellerOptions={sellerOptions} canSave={canSave} who={who} save={save} onSaved={(scheme) => { setEditing(""); onSaved(scheme); }} onLocal={(scheme) => { setEditing(""); onLocal(scheme); }} onCancel={() => setEditing("")} /> : null}
      <div className="comis-schemes">
        {schemes.map((scheme) => editing === scheme.persona ? (
          <SchemeForm key={scheme.persona} scheme={scheme} sellerOptions={sellerOptions} canSave={canSave} who={who} save={save} onSaved={(next) => { setEditing(""); onSaved(next); }} onLocal={(next) => { setEditing(""); onLocal(next); }} onCancel={() => setEditing("")} />
        ) : (
          <article key={scheme.persona} className={`comis-scheme${scheme.activo ? "" : " is-off"}`}>
            <div><strong>{scheme.nombre || scheme.persona}</strong> <small className="muted">{scheme.persona.startsWith("cb:") ? `sin cuenta · vendedor ${scheme.persona.slice(3)}` : scheme.persona}</small></div>
            <p className="small">{SCHEME_TYPES.find(([id]) => id === scheme.tipo)?.[1]}{scheme.tipo === "ventas" ? ` · ${String(scheme.pct).replace(".", ",")} %${scheme.reglas.length ? ` (+${scheme.reglas.length} regla${scheme.reglas.length > 1 ? "s" : ""})` : ""}` : ""}{scheme.piso_usd ? ` · piso ${usd(scheme.piso_usd)}` : ""}{scheme.monto_fijo_usd ? ` · fijo ${usd(scheme.monto_fijo_usd)}` : ""}{scheme.excluir_canales.length ? ` · sin ${scheme.excluir_canales.join(", ")}` : ""}{scheme.excluir_servicios ? " · sin servicios" : ""}{scheme.excluir_clientes.length ? ` · sin ${scheme.excluir_clientes.length} cliente(s)` : ""} · desde {monthLabel(scheme.desde)}</p>
            <div className="comis-chips">{scheme.saved ? null : <Chip tone="is-muted">sin guardar</Chip>}{scheme.activo ? null : <Chip tone="is-muted">inactivo</Chip>}{scheme.ver_propio ? <Chip tone="is-ok">ve lo suyo</Chip> : null}</div>
            {canEdit ? <button type="button" className="secondary" onClick={() => setEditing(scheme.persona)}>Editar</button> : null}
          </article>
        ))}
      </div>
    </section>
  );
}

function SchemeForm({ scheme, isNew = false, sellerOptions, canSave, save, onSaved, onLocal, onCancel }) {
  const [draft, setDraft] = useState(() => ({ ...scheme, reglas: scheme.reglas.map((rule) => ({ ...rule })) }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (patch) => setDraft((current) => ({ ...current, ...patch }));
  async function submit(event) {
    event.preventDefault();
    const clean = normalizeScheme(draft);
    if (!clean.persona) { setError("Falta el mail de la persona."); return; }
    if (!canSave) { onLocal(clean); return; }
    setBusy(true); setError("");
    try { await save(clean); onSaved(clean); } catch (failure) { setError(failure?.message || String(failure)); setBusy(false); }
  }
  const toggle = (list, value) => (list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);
  return (
    <form className="comis-form" onSubmit={submit}>
      <div className="comis-form-grid">
        <label className="comis-field"><span>Nombre</span><input value={draft.nombre} onChange={(event) => set({ nombre: event.target.value })} /></label>
        <label className="comis-field"><span>Mail (o cb:número si no tiene cuenta)</span><input value={draft.persona} disabled={!isNew} onChange={(event) => set({ persona: event.target.value })} /></label>
        <label className="comis-field"><span>Cómo cobra</span><select value={draft.tipo} onChange={(event) => set({ tipo: event.target.value })}>{SCHEME_TYPES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        <label className="comis-field"><span>Desde (primer mes que cuenta)</span><input type="month" value={draft.desde} onChange={(event) => set({ desde: event.target.value })} /></label>
        {draft.tipo === "ventas" ? <label className="comis-field"><span>% sobre la venta cobrada (sin IVA)</span><input type="number" min="0" max="100" step="0.01" inputMode="decimal" value={draft.pct} onChange={(event) => set({ pct: event.target.value })} /></label> : null}
        {draft.tipo === "ventas" ? <label className="comis-field"><span>Piso mensual (USD facturado; 0 = sin piso)</span><input type="number" min="0" step="1" inputMode="decimal" value={draft.piso_usd} onChange={(event) => set({ piso_usd: event.target.value })} /></label> : null}
        <label className="comis-field"><span>Monto fijo mensual (USD; 0 = no)</span><input type="number" min="0" step="1" inputMode="decimal" value={draft.monto_fijo_usd} onChange={(event) => set({ monto_fijo_usd: event.target.value })} /></label>
      </div>
      {draft.tipo === "ventas" ? (
        <>
          <fieldset className="comis-fieldset"><legend>Vendedor en Contabilium (IDVendedor)</legend>
            <div className="comis-checks">{sellerOptions.map(([id, name]) => <label key={id}><input type="checkbox" checked={draft.vendedores.includes(id)} onChange={() => set({ vendedores: toggle(draft.vendedores, id) })} /> {name} <small className="muted">{id}</small></label>)}</div>
          </fieldset>
          <fieldset className="comis-fieldset"><legend>No cuentan estos canales</legend>
            <div className="comis-checks">{CHANNELS.map(([id, label]) => <label key={id}><input type="checkbox" checked={draft.excluir_canales.includes(id)} onChange={() => set({ excluir_canales: toggle(draft.excluir_canales, id) })} /> {label}</label>)}</div>
          </fieldset>
          <div className="comis-checks"><label><input type="checkbox" checked={draft.excluir_servicios} onChange={(event) => set({ excluir_servicios: event.target.checked })} /> No cuentan la mano de obra ni los servicios</label></div>
          <label className="comis-field"><span>Clientes que no comisionan (parte del nombre, separados por coma; ej. empresas del grupo)</span><input value={Array.isArray(draft.excluir_clientes) ? draft.excluir_clientes.join(", ") : draft.excluir_clientes} onChange={(event) => set({ excluir_clientes: event.target.value })} placeholder="MAS TIN, Imperpur" /></label>
          <fieldset className="comis-fieldset"><legend>% distinto por empresa, familia o canal (opcional)</legend>
            {draft.reglas.map((rule, index) => (
              <div key={index} className="comis-rule">
                <select aria-label="Campo" value={rule.campo} onChange={(event) => set({ reglas: draft.reglas.map((item, i) => (i === index ? { ...item, campo: event.target.value } : item)) })}>{RULE_FIELDS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
                <input aria-label="Valor" placeholder="POLIPLAST, Poliuretano, ml…" value={rule.valor} onChange={(event) => set({ reglas: draft.reglas.map((item, i) => (i === index ? { ...item, valor: event.target.value } : item)) })} />
                <input aria-label="%" type="number" min="0" max="100" step="0.01" inputMode="decimal" value={rule.pct} onChange={(event) => set({ reglas: draft.reglas.map((item, i) => (i === index ? { ...item, pct: event.target.value } : item)) })} />
                <button type="button" className="danger-link" onClick={() => set({ reglas: draft.reglas.filter((_, i) => i !== index) })}>Quitar</button>
              </div>
            ))}
            <button type="button" className="secondary" onClick={() => set({ reglas: [...draft.reglas, { campo: "empresa", valor: "", pct: draft.pct }] })}>+ Regla</button>
          </fieldset>
        </>
      ) : null}
      <div className="comis-checks">
        <label><input type="checkbox" checked={draft.activo} onChange={(event) => set({ activo: event.target.checked })} /> Activo</label>
        <label><input type="checkbox" checked={draft.ver_propio} onChange={(event) => set({ ver_propio: event.target.checked })} /> Que la persona vea su propia liquidación (solo lo suyo)</label>
      </div>
      <label className="comis-field"><span>Nota</span><input value={draft.nota} onChange={(event) => set({ nota: event.target.value })} /></label>
      {error ? <p className="form-notice">{error}</p> : null}
      {!canSave ? <p className="muted small">Sin las tablas en la base, el cambio vale solo mientras tengas abierta la pantalla (simulación).</p> : null}
      <div className="comis-actions"><button type="submit" className="primary" disabled={busy}>{busy ? "Guardando…" : canSave ? "Guardar esquema" : "Usar en la simulación"}</button><button type="button" className="secondary" onClick={onCancel}>Cancelar</button></div>
    </form>
  );
}

function History({ supabase, liqs, canEdit, onState }) {
  const [persona, setPersona] = useState("");
  const [open, setOpen] = useState(null);
  const [lines, setLines] = useState(null);
  const rows = useMemo(() => historyRows(liqs.liquidaciones), [liqs]);
  const people = useMemo(() => [...new Map(rows.map((row) => [row.persona, row.nombre])).entries()], [rows]);
  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    setLines(null);
    loadLiquidationLines(supabase, open.id).then((data) => { if (alive) setLines(data); }).catch(() => { if (alive) setLines([]); });
    return () => { alive = false; };
  }, [supabase, open]);
  if (liqs.missing) return <section className="panel"><p className="muted">El historial aparece cuando se aplique la migración de Comisiones y se apruebe la primera liquidación.</p></section>;
  const shown = rows.filter((row) => !persona || row.persona === persona);
  return (
    <section className="panel">
      <div className="comis-toolbar">
        <label className="comis-field"><span>Persona</span><select value={persona} onChange={(event) => setPersona(event.target.value)}><option value="">Todas</option>{people.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
      </div>
      {!shown.length ? <p className="muted">Todavía no hay liquidaciones aprobadas.</p> : (
        <div className="table-scroll"><table className="sales-history-table gerencia-table comis-table">
          <thead><tr><th scope="col">Persona</th><th scope="col">Mes</th><th scope="col" className="num">Pagado / a pagar</th><th scope="col" className="num">Quedó pendiente</th><th scope="col">Estado</th><th scope="col">Detalle</th></tr></thead>
          <tbody>{shown.map((row) => {
            const [label, tone] = LIQ_STATE[row.estado] || [row.estado, "is-muted"];
            return (
              <tr key={row.id}>
                <td data-label="Persona"><strong>{row.nombre}</strong></td>
                <td data-label="Mes">{monthLabel(row.periodo)}</td>
                <td data-label="Pagado / a pagar" className="num">{usd(row.monto)}</td>
                <td data-label="Quedó pendiente" className="num">{usd(row.pendiente)}</td>
                <td data-label="Estado"><Chip tone={tone}>{label}</Chip><small className="muted"> {row.pagadaAt ? `pagó ${row.pagadaPor} el ${day(row.pagadaAt)}` : `aprobó ${row.aprobadaPor} el ${day(row.aprobadaAt)}`}</small></td>
                <td data-label="Detalle"><button type="button" className="secondary" onClick={() => setOpen(open?.id === row.id ? null : row)}>{open?.id === row.id ? "Ocultar" : "Ver"}</button>{canEdit && row.estado === "pagada" ? <button type="button" className="danger-link" onClick={() => { if (window.confirm("¿Volver a «a pagar»?")) onState(row, "aprobada"); }}>Deshacer pago</button> : null}</td>
              </tr>
            );
          })}</tbody>
        </table></div>
      )}
      {open ? (
        <div className="comis-detail">
          <h3 className="comis-h3">{open.nombre} · {monthLabel(open.periodo)}</h3>
          {!lines ? <div className="ml-skeleton" role="status" aria-label="Cargando"><i /></div> : <LinesTable lines={lines.map((line) => ({ ...line, id: line.comprobante_id, base: Number(line.base_usd), comision: Number(line.comision_usd), state: line.estado === "paga" ? "cobrado" : "pendiente" }))} empty="Sin detalle." />}
        </div>
      ) : null}
    </section>
  );
}
