import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { RECIBOS_TABS } from "./screen-tabs.mjs";
import { AlertTriangle, ExternalLink } from "lucide-react";
import { supabase } from "./online.js";
import { loadRecibosView } from "./recibos-direct.mjs";
import { Pager, usePaged } from "./Pager.jsx";
import { RECIBOS_LINKS, RECIBOS_URL } from "./poliplast-app-plan.mjs";
import { accessAllows } from "./team-access.mjs";

const RecibosBandeja = lazy(() => import("./RecibosBandeja.jsx"));

// Recibos NATIVO (28/11, Felipe: «todo tiene que ser parte de Poliplast App»): los datos de PoliRecibos se ven acá,
// con el diseño de la app. Desde el 02/12 se leen DIRECTO del esquema «recibos» de esta base con la sesión de la persona
// (src/recibos-direct.mjs; la RLS decide quién ve). Solo lectura.
// 03/12: «Por revisar» ya SUBE comprobantes, asigna cliente y confirma desde la app (src/RecibosBandeja.jsx); la lectura la
// hace el motor de PoliRecibos por la API (RECIBOS_API_KEY). Armar la cobranza o emitir recibos todavía se hace en PoliRecibos.

// 03/12: pestañas y permisos en src/screen-tabs.mjs.
const TABS = RECIBOS_TABS.map((tab) => [tab.id, tab.label]);
const FORMS = { transferencia: "Transferencia", efectivo: "Efectivo", cheque: "Cheque", echeq: "E-cheq", deposito: "Depósito", retencion: "Retenciones", tarjeta: "Tarjeta", mercadopago: "Mercado Pago" };
const CHEQUE_STATES = [["en_cartera", "En cartera"], ["depositado", "Depositado"], ["endosado", "Endosado"], ["acreditado", "Acreditado"], ["rechazado", "Rechazado"]];
const PAGO_STATES = [["pendiente", "Pendiente"], ["confirmado", "Confirmado"], ["recibo_emitido", "Recibo emitido"]];
const ars = (value) => `$ ${Math.round(Number(value) || 0).toLocaleString("es-AR")}`;
const usd = (value) => `USD ${(Number(value) || 0).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const money = (value, currency) => (currency === "USD" ? usd(value) : ars(value));
const day = (iso) => (iso ? `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}/${String(iso).slice(2, 4)}` : "—");
const label = (list, id) => list.find(([key]) => key === id)?.[1] || String(id || "—").replace(/_/g, " ");
const arToday = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);

export function useRecibos(view, params, enabled = true, client = supabase) {
  const [state, setState] = useState({ loading: true, data: null, error: "", code: "" });
  const key = JSON.stringify(params || {});
  useEffect(() => {
    if (!enabled) return undefined;
    let alive = true;
    setState((current) => ({ ...current, loading: true, error: "" }));
    loadRecibosView(client, view, JSON.parse(key), arToday())
      .then((data) => { if (alive) setState({ loading: false, data, error: "", code: "" }); })
      .catch((failure) => { if (alive) setState({ loading: false, data: null, error: String(failure?.message || failure), code: failure?.code || "" }); });
    return () => { alive = false; };
  }, [view, key, enabled, client]);
  return state;
}

function Status({ state, children }) {
  if (state.loading && !state.data) return <p className="muted">Cargando…</p>;
  if (state.error) return state.code === "sin_permiso"
    ? <p className="muted">Tu usuario no tiene permiso para ver Cobros. Pedíselo a Felipe.</p>
    : state.code === "sin_base"
      ? <p className="muted">Sin conexión a la base: los cobros se ven con la app en línea.</p>
      : <p className="form-notice">No se pudo leer Recibos: {state.error}</p>;
  return children;
}

function Resumen() {
  const [range, setRange] = useState(() => ({ desde: `${arToday().slice(0, 7)}-01`, hasta: arToday() }));
  const state = useRecibos("resumen", range);
  const empresas = (state.data?.empresas || []).filter((row) => row.empresa);
  const total = empresas.filter((row) => !row.tercero).reduce((acc, row) => ({ ars: acc.ars + (row.cobrado?.ars || 0), usd: acc.usd + (row.cobrado?.usd || 0), n: acc.n + (row.cobrado?.cantidad || 0), pend: acc.pend + (row.pendientes?.cantidad || 0), pendArs: acc.pendArs + (row.pendientes?.ars || 0) }), { ars: 0, usd: 0, n: 0, pend: 0, pendArs: 0 });
  return (
    <>
      <div className="billing-filters">
        <label className="small">Desde <input type="date" value={range.desde} onChange={(event) => setRange((current) => ({ ...current, desde: event.target.value }))} /></label>
        <label className="small">Hasta <input type="date" value={range.hasta} onChange={(event) => setRange((current) => ({ ...current, hasta: event.target.value }))} /></label>
      </div>
      <Status state={state}>
        <div className="metric-grid">
          <article className="metric-card"><span>Cobrado</span><strong>{ars(total.ars)}</strong><small>{total.usd ? `+ ${usd(total.usd)} · ` : ""}{total.n} cobros</small></article>
          <article className="metric-card"><span>Pendientes de confirmar</span><strong>{total.pend}</strong><small>{ars(total.pendArs)}</small></article>
        </div>
        <div className="recibos-empresas">
          {empresas.map((row) => (
            <article key={row.empresa} className="recibos-empresa">
              <h3>{row.nombre || row.empresa}{row.tercero ? <span className="muted small"> · cuenta de terceros</span> : null}</h3>
              <p><b>{ars(row.cobrado?.ars)}</b>{row.cobrado?.usd ? <> + <b>{usd(row.cobrado.usd)}</b></> : null} <span className="muted small">· {row.cobrado?.cantidad || 0} cobros · {row.recibos_emitidos || 0} recibos</span></p>
              {(row.por_forma_de_pago || []).length > 0 && <ul className="recibos-formas small">{row.por_forma_de_pago.map((item) => <li key={item.forma}><span>{FORMS[item.forma] || item.forma}</span><span>{ars(item.ars)} <span className="muted">({item.cantidad})</span></span></li>)}</ul>}
              {row.pendientes?.cantidad ? <p className="quote-warn small">{row.pendientes.cantidad} pendientes por {ars(row.pendientes.ars)}</p> : null}
              {row.retenciones?.ars ? <p className="muted small">Retenciones {ars(row.retenciones.ars)}</p> : null}
              {row.salidas?.ars || row.salidas?.usd ? <p className="muted small">Salidas {ars(row.salidas.ars)}{row.salidas.usd ? ` + ${usd(row.salidas.usd)}` : ""}</p> : null}
            </article>
          ))}
          {!empresas.length && <p className="muted">Sin movimientos en ese período.</p>}
        </div>
      </Status>
    </>
  );
}

function Cheques() {
  const [estado, setEstado] = useState("en_cartera");
  const state = useRecibos("cheques", { estado });
  const cheques = state.data?.cheques || [];
  const paged = usePaged(cheques, 25, estado);
  const vencidos = cheques.filter((row) => row.alerta === "vencido").length;
  const pronto = cheques.filter((row) => row.alerta === "vence_pronto").length;
  const totalArs = cheques.reduce((sum, row) => sum + (Number(row.importe) || 0), 0);
  return (
    <>
      <div className="billing-filters">
        <select value={estado} onChange={(event) => setEstado(event.target.value)} aria-label="Estado"><option value="">Todos</option>{CHEQUE_STATES.map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select>
        {cheques.length > 0 && <span className="small">{cheques.length} cheques · {ars(totalArs)}</span>}
        {vencidos > 0 && <span className="purchasing-chip is-sin-stock"><AlertTriangle size={12} /> {vencidos} vencidos sin depositar</span>}
        {pronto > 0 && <span className="purchasing-chip is-bajo">{pronto} vencen en 3 días</span>}
      </div>
      <Status state={state}>
        {cheques.length === 0 ? <p className="muted">No hay cheques en ese estado.</p> : (
          <div className="table-scroll"><table className="billing-table">
            <thead><tr><th>Cobro</th><th>Cheque</th><th>Cliente</th><th>Empresa</th><th>Estado</th><th className="num">Importe</th></tr></thead>
            <tbody>{paged.rows.map((row) => (
              <tr key={row.id}>
                <td data-label="Cobro">{day(row.fecha_pago)}{row.alerta ? <><br /><span className={`purchasing-chip ${row.alerta === "vencido" ? "is-sin-stock" : "is-bajo"}`}>{row.alerta === "vencido" ? `Venció hace ${Math.abs(row.dias_para_cobro)} d` : `En ${row.dias_para_cobro} d`}</span></> : null}</td>
                <td data-label="Cheque">{row.electronico ? "E-cheq" : "Cheque"} {row.numero || ""}<br /><span className="muted small">{row.banco || ""}{row.librador ? ` · ${row.librador}` : ""}</span></td>
                <td data-label="Cliente">{row.cliente || "—"}</td>
                <td data-label="Empresa" className="small">{row.empresa || "—"}</td>
                <td data-label="Estado" className="small">{label(CHEQUE_STATES, row.estado)}{row.endosado_a ? ` a ${row.endosado_a}` : ""}</td>
                <td data-label="Importe" className="num">{ars(row.importe)}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
        {cheques.length > 0 && <Pager paged={paged} label="cheques" />}
      </Status>
    </>
  );
}

function Cajas() {
  const state = useRecibos("cajas", {});
  const cajas = state.data?.cajas || [];
  return (
    <Status state={state}>
      {cajas.length === 0 ? <p className="muted">No hay cajas activas.</p> : (
        <div className="recibos-grid">
          {cajas.map((row) => (
            <article key={row.id} className="recibos-card recibos-caja">
              <span className="muted small">{row.empresa || "Sin empresa"} · {row.tipo || "caja"}</span>
              <strong>{row.nombre}</strong>
              <span className={`recibos-saldo${Number(row.saldo) < 0 ? " is-negative" : ""}`}>{money(row.saldo, row.moneda)}</span>
              <span className="muted small">{row.movimientos || 0} movimientos{row.ultimo_movimiento ? ` · último ${day(row.ultimo_movimiento)}` : ""}</span>
            </article>
          ))}
        </div>
      )}
    </Status>
  );
}

function Pagos() {
  const [estado, setEstado] = useState("pendiente");
  const [page, setPage] = useState(1);
  const params = useMemo(() => ({ estado, page, pageSize: 25 }), [estado, page]);
  const state = useRecibos("pagos", params);
  const total = state.data?.total || 0;
  const pages = Math.max(1, Math.ceil(total / 25));
  const paged = { page, pages, total, from: total ? (page - 1) * 25 + 1 : 0, to: Math.min(total, page * 25), setPage };
  const pagos = state.data?.pagos || [];
  return (
    <>
      <div className="billing-filters">
        <select value={estado} onChange={(event) => { setEstado(event.target.value); setPage(1); }} aria-label="Estado"><option value="">Todos</option>{PAGO_STATES.map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select>
      </div>
      <Status state={state}>
        {pagos.length === 0 ? <p className="muted">No hay pagos en ese estado.</p> : (
          <div className="table-scroll"><table className="billing-table">
            <thead><tr><th>Fecha</th><th>Cliente</th><th>Forma</th><th>Empresa</th><th>Estado</th><th className="num">Importe</th></tr></thead>
            <tbody>{pagos.map((row) => (
              <tr key={row.id}>
                <td data-label="Fecha">{day(row.fecha_operacion)}</td>
                <td data-label="Cliente">{row.cliente || <span className="muted">Sin asignar</span>}</td>
                <td data-label="Forma" className="small">{FORMS[row.tipo] || row.tipo || "—"}{row.cuenta_destino ? <><br /><span className="muted">{row.cuenta_destino.banco} {row.cuenta_destino.cbu || ""}</span></> : null}</td>
                <td data-label="Empresa" className="small">{row.empresa || "—"}</td>
                <td data-label="Estado" className="small">{label(PAGO_STATES, row.estado)}</td>
                <td data-label="Importe" className="num">{money(row.importe, row.moneda)}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
        {total > 0 && <Pager paged={paged} label="pagos" />}
      </Status>
    </>
  );
}

export default function RecibosNativo({ access = null }) {
  const tabs = TABS.filter(([, text]) => !access || accessAllows(access, "recibos", text));
  const [tab, setTab] = useState(() => tabs[0]?.[0] || "resumen");
  const showLinks = !access || accessAllows(access, "recibos", "Accesos a PoliRecibos");
  const links = RECIBOS_LINKS;
  return (
    <div className="content-stack recibos-nativo">
      <section className="panel">
        <h2 className="visually-hidden">Cobros</h2>
        <div className="segmented" role="tablist" aria-label="Recibos">
          {tabs.map(([id, text]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "selected" : ""} onClick={() => setTab(id)}>{text}</button>)}
        </div>
        {tab === "bandeja" && <Suspense fallback={<p className="muted">Cargando…</p>}><RecibosBandeja /></Suspense>}
        {tab === "resumen" && <Resumen />}
        {tab === "cheques" && <Cheques />}
        {tab === "cajas" && <Cajas />}
        {tab === "pagos" && <Pagos />}
      </section>
      {showLinks && <details className="panel recibos-acciones">
        <summary>Armar la cobranza, emitir recibos y lo que todavía está en PoliRecibos</summary>
        <p className="muted small">Subir comprobantes, asignar el cliente y confirmar ya se hace en «Por revisar». Lo demás, por ahora, en PoliRecibos (se abre en otra pestaña, con tu mail de la empresa). Se van a ir pasando a la app.</p>
        <div className="recibos-grid">
          {links.map(([name, path, text]) => (
            <a key={path} className="recibos-card" href={`${RECIBOS_URL}${path}`} target="_blank" rel="noreferrer">
              <strong>{name} <ExternalLink size={13} aria-hidden="true" /></strong>
              <span className="muted small">{text}</span>
            </a>
          ))}
        </div>
      </details>}
    </div>
  );
}
