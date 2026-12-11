// Ventas → «Ventas 0003» (11/12, Felipe: «Ventas POLIOCHO 0003: lo factura todo una persona, por eso sale sin vendedor.
// Que se pueda asignar el vendedor real a esas ventas»). La ven administradores, Gerencia, Jefe de ventas y Administrativo
// (si tiene Ventas tildado). Lógica pura: src/ventas-0003.mjs; lecturas: src/ventas-0003-data.js.
import { useEffect, useMemo, useState } from "react";
import { arToday } from "./ar-date.mjs";
import { money } from "./billing-view.mjs";
import { periodOptions } from "./gerencia-model.mjs";
import { loadSellerNames } from "./gerencia-data.js";
import { Pager, usePaged } from "./Pager.jsx";
import { OfflineNotice } from "./StateNotice.jsx";
import { assignVentas, loadVentas0003 } from "./ventas-0003-data.js";
import { ESTADOS, filterRows, itemsOf, normalizeRows, pairedCredit, planBySuggestion, sellerChoices, sellerName, suggestionReason, summarize } from "./ventas-0003.mjs";

const fmtDate = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}` : "");

export default function Ventas0003({ supabase = null, today = arToday() }) {
  const months = useMemo(() => periodOptions("mes", today).slice(0, 12), [today]);
  const [month, setMonth] = useState(months[0]?.value || "");
  const [estado, setEstado] = useState("sin");
  const [texto, setTexto] = useState("");
  const [state, setState] = useState({ loading: true, rows: [], missing: false, error: "" });
  const [names, setNames] = useState({ names: {}, emails: {} });
  const [selected, setSelected] = useState(() => new Set());
  const [bulkSeller, setBulkSeller] = useState("");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [reload, setReload] = useState(0);
  const period = months.find((item) => item.value === month) || months[0];

  useEffect(() => {
    if (!supabase) return undefined;
    let alive = true;
    (async () => { const info = await loadSellerNames(supabase); if (alive) setNames(info); })();
    return () => { alive = false; };
  }, [supabase]);

  useEffect(() => {
    if (!supabase || !period) return undefined;
    let alive = true;
    setState((current) => ({ ...current, loading: true, error: "" }));
    (async () => {
      const result = await loadVentas0003(supabase, { from: period.from, to: period.to });
      if (alive) setState({ loading: false, rows: normalizeRows(result.rows), missing: result.missing, error: result.error });
    })();
    return () => { alive = false; };
  }, [supabase, period?.from, period?.to, reload]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { setSelected(new Set()); }, [month, estado, texto]);

  const choices = useMemo(() => sellerChoices(names), [names]);
  const visible = useMemo(() => filterRows(state.rows, { estado, texto }), [state.rows, estado, texto]);
  const totals = useMemo(() => summarize(state.rows), [state.rows]);
  const paged = usePaged(visible, 25, `${month}|${estado}|${texto}`);
  const nameOf = (id) => sellerName(id, names.names);

  async function run(label, jobs) {
    setBusy(label); setMsg("");
    try {
      let changed = 0;
      for (const [items, vendedor] of jobs) changed += await assignVentas(supabase, items, vendedor);
      setMsg(changed ? `Listo: ${changed} ${changed === 1 ? "venta cambiada" : "ventas cambiadas"}. Ya cuenta en Mis ventas, Gerencia y Deudores.` : "No había nada para cambiar.");
      setSelected(new Set());
      setReload((n) => n + 1);
    } catch (failure) {
      const text = failure?.message || String(failure);
      setMsg(/permiso/i.test(text) ? "No se guardó: asignan administradores, Gerencia, Jefe de ventas y Administrativo." : `No se pudo guardar: ${text}`);
    }
    setBusy("");
  }
  const assignOne = (row, vendedor) => run(row.key, [[[{ company: row.company, id: row.id }], vendedor]]);
  const toggle = (key) => setSelected((current) => { const next = new Set(current); if (next.has(key)) next.delete(key); else next.add(key); return next; });
  const pageKeys = paged.rows.map((row) => row.key);
  const allPage = pageKeys.length > 0 && pageKeys.every((key) => selected.has(key));
  const togglePage = () => setSelected((current) => { const next = new Set(current); for (const key of pageKeys) { if (allPage) next.delete(key); else next.add(key); } return next; });
  const plan = planBySuggestion(visible, selected);
  const planCount = plan.reduce((sum, group) => sum + group.items.length, 0);

  if (!supabase) return <OfflineNotice what="Las ventas 0003" />;
  return (
    <section className="panel ventas-0003">
      <div className="panel-head">
        <div><span className="eyebrow">Contabilium · POLIOCHO punto de venta 0003 · dólares sin IVA</span><h2>Ventas 0003 sin vendedor</h2></div>
        <div className="billing-filters">
          <select value={month} onChange={(event) => setMonth(event.target.value)} aria-label="Mes">
            {months.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
          <select value={estado} onChange={(event) => setEstado(event.target.value)} aria-label="Estado">
            {ESTADOS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
          <input type="search" value={texto} onChange={(event) => setTexto(event.target.value)} placeholder="Cliente o número" aria-label="Buscar cliente o número" />
        </div>
      </div>
      <p className="muted small">Lo del punto de venta 0003 lo factura una persona que no es comercial (o sale sin vendedor). Acá elegís quién la vendió de verdad: desde ese momento la venta cuenta para ese comercial en Mis ventas, Gerencia → Por vendedor, Explorar, Deudores y el aviso de deudas, y deja de repartirse por la ficha del cliente. Sin asignar, sigue el reparto por la ficha como hasta ahora. Nada se cambia en Contabilium.</p>
      {state.missing ? <p className="form-notice">Falta aplicar el cambio en la base (migración 20261211_ventas_vendedor). Hasta entonces lo de 0003 se sigue repartiendo por la ficha del cliente y no se puede asignar venta por venta.</p> : null}
      {state.error ? <p className="form-notice">No se pudo leer: {state.error}</p> : null}
      {msg ? <p className="form-warning small" role="status">{msg}</p> : null}
      {state.missing || state.error ? null : state.loading ? <div className="ml-skeleton" role="status" aria-label="Cargando"><i /><i /><i /></div> : (
        <>
          <p className="small"><strong>{totals.sinAsignar}</strong> sin asignar ({money(totals.sinAsignarUsd, "USD")}) · {totals.asignadas} asignadas · {totals.conSugerencia} sin asignar con sugerencia.</p>
          {selected.size ? (
            <div className="billing-filters ventas-0003-bulk" role="group" aria-label="Asignar las seleccionadas">
              <span className="small"><strong>{selected.size}</strong> seleccionadas</span>
              {planCount ? <button type="button" className="primary small" disabled={Boolean(busy)} onClick={() => run("bulk-sug", plan.map((group) => [group.items, group.vendedor]))}>Usar la sugerida en {planCount}</button> : null}
              <select value={bulkSeller} onChange={(event) => setBulkSeller(event.target.value)} aria-label="Comercial para las seleccionadas">
                <option value="">Elegí un comercial…</option>
                {choices.map((choice) => <option key={choice.id} value={choice.id}>{choice.name}</option>)}
              </select>
              <button type="button" className="secondary small" disabled={!bulkSeller || Boolean(busy)} onClick={() => run("bulk", [[itemsOf(visible, selected), bulkSeller]])}>Asignar a las {selected.size}</button>
              <button type="button" className="ghost small" onClick={() => setSelected(new Set())}>Limpiar</button>
            </div>
          ) : null}
          {visible.length === 0 ? <p className="muted">{state.rows.length ? "Nada con esos filtros." : "No hay ventas 0003 sin comercial en este mes."}</p> : (
            <>
              <div className="table-scroll">
                <table className="billing-table">
                  <thead><tr>
                    <th scope="col"><input type="checkbox" checked={allPage} onChange={togglePage} aria-label="Elegir todas las de esta página" /></th>
                    <th scope="col">Fecha</th><th scope="col">Comprobante</th><th scope="col">Cliente</th><th scope="col">USD sin IVA</th><th scope="col">Vendedor</th><th scope="col">Sugerido</th>
                  </tr></thead>
                  <tbody>
                    {paged.rows.map((row) => {
                      const pair = pairedCredit(state.rows, row);
                      return (
                        <tr key={row.key}>
                          <td data-label="Elegir"><input type="checkbox" checked={selected.has(row.key)} onChange={() => toggle(row.key)} aria-label={`Elegir ${row.numero}`} /></td>
                          <td data-label="Fecha">{fmtDate(row.fecha)}</td>
                          <td data-label="Comprobante">{row.tipo} {row.numero}{pair ? <small className="muted"> · anula {pair.tipo} {pair.numero}</small> : null}</td>
                          <td data-label="Cliente">{row.cliente}</td>
                          <td data-label="USD sin IVA" className="num">{money(row.usd, "USD")}</td>
                          <td data-label="Vendedor">
                            <select value={row.asignado ? row.vendedor : ""} disabled={Boolean(busy)} onChange={(event) => assignOne(row, event.target.value)} aria-label={`Vendedor de ${row.numero}`}>
                              <option value="">{row.asignado ? "Quitar (vuelve a la ficha)" : `${nameOf(row.original)} (sin asignar)`}</option>
                              {choices.map((choice) => <option key={choice.id} value={choice.id}>{choice.name}</option>)}
                            </select>
                            {row.asignado && row.asignadoPor ? <small className="muted"> · {row.origen === "mastin-pedido" ? "pedido MAS TIN" : row.asignadoPor.split("@")[0]}</small> : null}
                          </td>
                          <td data-label="Sugerido">{row.sugerido ? (
                            row.asignado && row.vendedor === row.sugerido ? <span className="badge ok">{nameOf(row.sugerido)}</span> : (
                              <button type="button" className="secondary small" disabled={Boolean(busy)} title={suggestionReason(row.sugeridoPor)} onClick={() => assignOne(row, row.sugerido)}>Usar {nameOf(row.sugerido)}</button>
                            )
                          ) : <span className="muted small">Sin dato</span>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Pager paged={paged} label="ventas" />
              <p className="muted small">La sugerencia es el comercial de la ficha del cliente; si no tiene, el que más le facturó en los últimos 24 meses. Una nota de crédito que anula una factura conviene asignarla al mismo comercial.</p>
            </>
          )}
        </>
      )}
    </section>
  );
}
