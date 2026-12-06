import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { HelpCircle } from "lucide-react";
import { supabase } from "./online.js";
import { loadRecibosView } from "./recibos-direct.mjs";
import { Pager, serverPaged } from "./Pager.jsx";
import { accessAllows } from "./team-access.mjs";
import { COBROS_GROUPS, RECIBOS_TABS } from "./screen-tabs.mjs";
import { medioDePago } from "./cheque-format.mjs";
import { desconfirmarPago } from "./recibos-bandeja.mjs";
import { pestanasCobros } from "./cajas-acceso.mjs";

const RecibosBandeja = lazy(() => import("./RecibosBandeja.jsx"));
const CobrosCobranzas = lazy(() => import("./CobrosCobranzas.jsx"));
const CobrosRecibos = lazy(() => import("./CobrosRecibos.jsx"));
const CobrosCheques = lazy(() => import("./CobrosCheques.jsx"));
const CobrosTerceros = lazy(() => import("./CobrosTerceros.jsx"));
const CobrosCambio = lazy(() => import("./CobrosCambio.jsx"));
const CobrosCajas = lazy(() => import("./CobrosCajas.jsx").then((m) => ({ default: m.CobrosCajas })));
const CobrosSalidas = lazy(() => import("./CobrosCajas.jsx").then((m) => ({ default: m.CobrosSalidas })));
const CobrosCierre = lazy(() => import("./CobrosCajas.jsx").then((m) => ({ default: m.CobrosCierre })));
const CobrosPlanilla = lazy(() => import("./PlanillaCajas.jsx"));
const CobrosConciliacion = lazy(() => import("./CobrosConciliacion.jsx").then((m) => ({ default: m.CobrosConciliacion })));
const CobrosDiario = lazy(() => import("./CobrosConciliacion.jsx").then((m) => ({ default: m.CobrosDiario })));
const CobrosCuentas = lazy(() => import("./CobrosDatos.jsx").then((m) => ({ default: m.CobrosCuentas })));
const extra = (name) => lazy(() => import("./CobrosExtras.jsx").then((m) => ({ default: m[name] })));
const CobrosHoy = extra("CobrosHoy");
const CobrosEntrenamiento = extra("CobrosEntrenamiento");
const CobrosEnlaces = extra("CobrosEnlaces");
const CobrosDiagnostico = extra("CobrosDiagnostico");
const FaltaAlgo = extra("FaltaAlgo");

// Recibos NATIVO (28/11, Felipe: «todo tiene que ser parte de Poliplast App»): los datos de PoliRecibos se ven acá,
// con el diseño de la app. Desde el 02/12 se leen DIRECTO del esquema «recibos» de esta base con la sesión de la persona
// (src/recibos-direct.mjs; la RLS decide quién ve). Solo lectura.
// 03/12: «Por revisar» ya SUBE comprobantes, asigna cliente y confirma desde la app (src/RecibosBandeja.jsx); la lectura la
// hace la app con IA en su servidor (lib/recibos-lector.mjs, 03/12 noche; antes el motor de PoliRecibos con RECIBOS_API_KEY).
// 03/12 (Felipe: «chau a los links de PoliRecibos»): TODO lo que eran links está acá como pestañas propias que escriben el
// esquema «recibos» con la sesión de la persona: Cobranzas, Recibos, Cheques, Cajas, Salidas, Cierre, MASTIN y SERCOB,
// Diferencia de cambio, Resumen, Conciliación, Cruce con el diario, Cuentas y Pagos. La guía está en /guia/#cobros.
// 03/12 (tarde): también Hoy, Entrenamiento (+ «¿Falta algo?» al pie), Enlaces de carga (página pública /subir/?t=…),
// Diagnóstico de Contabilium — src/CobrosExtras.jsx. 04/12: sin «Claves de API» ni la lista de últimas correcciones.

const TAB_VIEWS = {
  bandeja: RecibosBandeja, cobranzas: CobrosCobranzas, recibos: CobrosRecibos, cheques: CobrosCheques, cajas: CobrosCajas, salidas: CobrosSalidas,
  cierre: CobrosCierre, planilla: CobrosPlanilla, terceros: CobrosTerceros, cambio: CobrosCambio, conciliacion: CobrosConciliacion, diario: CobrosDiario, cuentas: CobrosCuentas,
  hoy: CobrosHoy, entrenamiento: CobrosEntrenamiento, enlaces: CobrosEnlaces, diagnostico: CobrosDiagnostico,
};
const SOLO_ADMIN = ["entrenamiento"];
const FORMS = { transferencia: "Transferencia", efectivo: "Efectivo", cheque: "Cheque", echeq: "E-cheq", deposito: "Depósito", retencion: "Retenciones", tarjeta: "Tarjeta", mercadopago: "Mercado Pago" };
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

function Resumen({ client = supabase }) {
  const [range, setRange] = useState(() => ({ desde: `${arToday().slice(0, 7)}-01`, hasta: arToday() }));
  const state = useRecibos("resumen", range, true, client);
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

function Pagos({ client }) {
  const [estado, setEstado] = useState("pendiente");
  const [reload, setReload] = useState(0);
  const [aviso, setAviso] = useState("");
  const [tipo, setTipo] = useState("");
  const [page, setPage] = useState(1);
  const params = useMemo(() => ({ estado, tipo, page, pageSize: 25, reload }), [estado, tipo, page, reload]);
  // Deshacer una confirmación hecha por error (sin recibo ni cobranza): vuelve a «Por revisar».
  const deshacer = async (row) => {
    if (typeof window !== "undefined" && !window.confirm(`¿Volver a «Por revisar» el pago de ${row.cliente || "este cliente"} por ${money(row.importe, row.moneda)}?`)) return;
    try {
      const db = client?.schema?.("recibos");
      const { data } = await client.auth.getUser();
      const user = data?.user || null;
      const result = await desconfirmarPago(db, { pago: row, user, por: user?.user_metadata?.full_name || user?.email || "" });
      setAviso(result.ok ? "Listo: el pago volvió a «Por revisar»." : result.aviso);
      if (result.ok) setReload((n) => n + 1);
    } catch (error) { setAviso(`No se pudo: ${error?.message || error}`); }
  };
  const state = useRecibos("pagos", params, true, client);
  const total = state.data?.total || 0;
  const paged = serverPaged(page, total, 25, setPage);
  const pagos = state.data?.pagos || [];
  return (
    <>
      <div className="billing-filters">
        <select value={estado} onChange={(event) => { setEstado(event.target.value); setPage(1); }} aria-label="Estado"><option value="">Todos</option>{PAGO_STATES.map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select>
        <select value={tipo} onChange={(event) => { setTipo(event.target.value); setPage(1); }} aria-label="Forma de pago"><option value="">Todas las formas</option>{Object.entries(FORMS).filter(([id]) => id !== "retencion").map(([id, text]) => <option key={id} value={id}>{id === "cheque" ? "Cheques (físicos)" : id === "echeq" ? "E-cheqs" : text}</option>)}</select>
      </div>
      {aviso && <p className="form-notice" role="status">{aviso}</p>}
      <Status state={state}>
        {pagos.length === 0 ? <p className="muted">No hay pagos en ese estado.</p> : (
          <div className="table-scroll"><table className="billing-table">
            <thead><tr><th scope="col">Fecha</th><th scope="col">Cliente</th><th scope="col">Forma</th><th scope="col">Empresa</th><th scope="col">Estado</th><th scope="col" className="num">Importe</th></tr></thead>
            <tbody>{pagos.map((row) => (
              <tr key={row.id}>
                <td data-label="Fecha">{day(row.fecha_operacion)}</td>
                <td data-label="Cliente">{row.cliente || <span className="muted">Sin asignar</span>}</td>
                <td data-label="Forma" className="small">{medioDePago(row) || FORMS[row.tipo] || row.tipo || "—"}{row.cuenta_destino ? <><br /><span className="muted">{row.cuenta_destino.banco} {row.cuenta_destino.cbu || ""}</span></> : null}</td>
                <td data-label="Empresa" className="small">{row.empresa || "—"}</td>
                <td data-label="Estado" className="small">{label(PAGO_STATES, row.estado)}{row.estado === "confirmado" && !row.cobranza_id && client?.schema && <><br /><button type="button" className="secondary small" onClick={() => deshacer(row)}>Volver a revisar</button></>}</td>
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

// 05/12: donde una pestaña tiene «hermana» en otra pantalla, un acceso directo en vez de repetir números distintos.
// Resumen de Cobros (lo cobrado) ≠ Gerencia → Tesorería (la plata de cada cuenta). Se avisa cuál es cuál.
const OTRO_LUGAR = {
  // 6/12 (Felipe): la lista de clientes está en Vender → Clientes (con los filtros «Sin mail» y «Sin teléfono»); acá no se repite.
  cuentas: { destino: "clientes", texto: "Los clientes (mails, teléfonos, los que no tienen mail) están en", boton: "Vender → Clientes" },
  resumen: { destino: "tesoreria", texto: "Cuánta plata hay en cada cuenta está en", boton: "Gerencia → Administración → Tesorería" },
};

export function OtroLugar({ tab, onOpen }) {
  const item = OTRO_LUGAR[tab];
  if (!item || typeof onOpen !== "function" || !onOpen(item.destino, true)) return null;
  return <p className="muted small cobros-otro-lugar">{item.texto} <button type="button" className="link-button" onClick={() => onOpen(item.destino)}>{item.boton}</button>.</p>;
}

// onOpen(destino, soloConsulta): con soloConsulta = true devuelve si la persona puede ir; sin él, navega.
// 06/12: soloCajas = la persona tiene cajas asignadas (recibos.caja_accesos) sin Cobros completo: ve solo Cajas, Salidas,
// Cierre y Planilla, y solo sus cajas (lo filtra la base).
// esAdmin: «Entrenamiento» (lo que aprende el lector) es solo de administradores; a administración no le sirve (6/12, Felipe).
export default function RecibosNativo({ access = null, client = supabase, onOpen = null, soloCajas = false, esAdmin = false }) {
  const todas = RECIBOS_TABS.filter((item) => esAdmin || !SOLO_ADMIN.includes(item.id)).map((item) => [item.id, item.label]);
  const tabs = soloCajas ? pestanasCobros(todas, { soloCajas: true }) : todas.filter(([, text]) => !access || accessAllows(access, "recibos", text));
  const [tab, setTab] = useState(() => {
    try { const saved = sessionStorage.getItem("poliplast-cobros-tab"); if (tabs.some(([id]) => id === saved)) return saved; } catch { /* sin almacenamiento */ }
    return tabs[0]?.[0] || "resumen";
  });
  const elegir = (id) => { setTab(id); try { sessionStorage.setItem("poliplast-cobros-tab", id); } catch { /* sin almacenamiento */ } };
  // 05/12: dos grupos (Cobros · Cuentas) con sus partes; solo los que tienen alguna pestaña habilitada.
  const grupos = COBROS_GROUPS.map((group) => ({ ...group, tabs: group.ids.map((id) => tabs.find(([key]) => key === id)).filter(Boolean) })).filter((group) => group.tabs.length);
  const grupo = grupos.find((group) => group.tabs.some(([id]) => id === tab)) || grupos[0];
  const View = TAB_VIEWS[tab];
  // En el celular las pestañas se deslizan: la elegida queda a la vista.
  useEffect(() => {
    try { document.querySelector(".cobros-tabs .selected")?.scrollIntoView({ inline: "center", block: "nearest" }); } catch { /* sin scroll */ }
  }, [tab]);
  return (
    <div className="content-stack recibos-nativo">
      <section className="panel">
        <div className="cobros-head">
          <h2 className="visually-hidden">Cobros</h2>
          {grupos.length > 1 && (
            <div className="segmented cobros-grupos" role="tablist" aria-label="Grupos de Cobros">
              {grupos.map((group) => <button key={group.key} type="button" role="tab" aria-selected={grupo?.key === group.key} className={grupo?.key === group.key ? "selected" : ""} onClick={() => elegir(group.tabs[0][0])}>{group.label}</button>)}
            </div>
          )}
          <a className="cobros-ayuda" href="/guia/#cobros" target="_blank" rel="noreferrer" aria-label="Guía de Cobros" title="Cómo se usa Cobros"><HelpCircle size={20} aria-hidden="true" /></a>
        </div>
        {grupo && (
          <div className="segmented cobros-tabs" role="tablist" aria-label={`Partes de ${grupo.label}`}>
            {grupo.tabs.map(([id, text]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "selected" : ""} onClick={() => elegir(id)}>{text}</button>)}
          </div>
        )}
        {!tabs.length && <p className="muted">Tu usuario no tiene ninguna parte de Cobros habilitada. Pedísela a Felipe.</p>}
        <OtroLugar tab={tab} onOpen={onOpen} />
        {View && <Suspense fallback={<p className="muted">Cargando…</p>}><View client={client} soloCajas={soloCajas} irA={(id) => tabs.some(([k]) => k === id) && elegir(id)} /></Suspense>}
        {tab === "resumen" && <Resumen client={client} />}
        {tab === "pagos" && <Pagos client={client} />}
        {tabs.length > 0 && !soloCajas && <Suspense fallback={null}><FaltaAlgo client={client} pagina={`cobros:${tab}`} /></Suspense>}
      </section>
    </div>
  );
}
