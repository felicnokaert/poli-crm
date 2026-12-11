// Administración → Gastos (02/12, Felipe: «pasar de ganancia bruta a ganancia neta»). Cada gasto con su ticket o factura
// (foto o PDF, la IA lee fecha, proveedor, CUIT, total e IVA), categoría, empresa, depósito, medio de pago y caja.
// Lo ven y cargan administradores, Gerencia y Administrativo (lo protege la base: is_poliplast_gastos). El tablero suma
// en USD sin IVA (pesos ÷ dólar BNA del día de carga) por categoría, empresa, depósito y mes, contra el mes anterior.
// Lógica pura: src/gastos.mjs · datos: src/gastos-data.js · lector: lib/expense-reader.mjs.
import { useEffect, useMemo, useRef, useState } from "react";
import { FileUp, X } from "lucide-react";
import { adminFetch } from "./admin-api.mjs";
import { arToday } from "./ar-date.mjs";
import { money } from "./billing-view.mjs";
import { OfflineNotice } from "./StateNotice.jsx";
import { shrinkImage, toBase64 } from "./ReadSupplierDoc.jsx";
import { CATEGORIAS_BASE, DEPOSITOS, EMPRESAS, MEDIOS_PAGO, empresaName, gastoRow, parseAmount, gastoUsd, gastosTablero, previousMonth, slugCategoria } from "./gastos.mjs";
import { comprobanteUrl, insertGasto, listCajas, listCategorias, listGastos, saveCategoria, updateGasto, uploadComprobante } from "./gastos-data.js";
import { loadDollarRate } from "./profit-data.js";
import { IVA_RATES, gastoImpuestos, gastoTaxes, ivaFromTotal } from "./cost-taxes.mjs";
import { GASTOS_TABS, visibleTabs } from "./screen-tabs.mjs";
import CobrosPagosProveedor from "./CobrosPagosProveedor.jsx";
import FileDrop from "./FileDrop.jsx";
import { useCobros, useLoad } from "./CobrosParts.jsx";
import { listarCajas } from "./cobros-data.mjs";

const MAX_READ_BYTES = 3 * 1024 * 1024;
const usd = (value) => `USD ${Math.round(Number(value) || 0).toLocaleString("es-AR")}`;
const dmy = (day) => String(day || "").slice(0, 10).split("-").reverse().join("/");
const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const monthLabel = (mes) => `${MONTHS[Number(mes.slice(5, 7)) - 1]} ${mes.slice(0, 4)}`;
const blankForm = (today) => ({ fecha: today, empresa: "POLIPLAST", deposito: "", categoria: "", proveedor: "", cuit: "", numero: "", descripcion: "", moneda: "ARS", total: "", iva: "", medio_pago: "", caja: "", comprobante_tipo: "", leido_ia: false, iva_alicuota: "", credito_fiscal: true, percepcion_iva: "", percepcion_iibb: "", imp_interno: "" });
const decimal = (value) => (value != null ? String(value).replace(".", ",") : "");

function Change({ value }) {
  if (value == null) return <small className="muted">sin mes anterior</small>;
  // En gastos, subir es malo.
  return <small className={value > 0 ? "gerencia-down" : value < 0 ? "gerencia-up" : "muted"}>{value > 0 ? "▲ +" : value < 0 ? "▼ " : ""}{value} %</small>;
}

function GastoForm({ supabase, who, categorias, cajas, rate, onSaved, onClose }) {
  const today = arToday();
  const [form, setForm] = useState(() => blankForm(today));
  const [file, setFile] = useState(null);
  const [state, setState] = useState({ busy: "", error: "", note: "" });
  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
  const pick = async (chosen) => {
    if (!chosen) return;
    const ready = await shrinkImage(chosen);
    setFile(ready);
    if (ready.size > MAX_READ_BYTES) { setState({ busy: "", error: "", note: "El archivo pesa más de 3 MB: se guarda igual, pero la IA no lo lee. Completá los datos a mano." }); return; }
    setState({ busy: "Leyendo el ticket con IA…", error: "", note: "" });
    try {
      const response = await adminFetch({ action: "expense-read", file: await toBase64(ready), mime: ready.type || "application/pdf", name: chosen.name });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body.ok) throw new Error(body.error || `El servidor respondió ${response.status}.`);
      const r = body.reading;
      // Solo completa lo que está vacío: lo que la persona ya escribió manda.
      setForm((current) => ({
        ...current,
        fecha: r.date || current.fecha, proveedor: current.proveedor || r.supplier, cuit: current.cuit || r.cuit, numero: current.numero || r.number,
        descripcion: current.descripcion || r.detail, moneda: r.currency || current.moneda,
        total: current.total || (r.total != null ? String(r.total).replace(".", ",") : ""), iva: current.iva || (r.iva != null ? String(r.iva).replace(".", ",") : ""),
        categoria: current.categoria || (categorias.some((cat) => cat.id === r.category) ? r.category : ""), comprobante_tipo: r.kind, leido_ia: true,
        // 07/12: impuestos leídos. Ticket o factura B/C: el IVA no se recupera (es costo).
        iva_alicuota: current.iva_alicuota || r.ivaRate || "", percepcion_iva: current.percepcion_iva || decimal(r.percepcionIva ?? null),
        percepcion_iibb: current.percepcion_iibb || decimal(r.percepcionIibb ?? null), imp_interno: current.imp_interno || decimal(r.impInterno ?? null),
        credito_fiscal: r.kind === "ticket" || r.letter === "B" || r.letter === "C" ? false : current.credito_fiscal,
      }));
      setState({ busy: "", error: "", note: "Leído con IA: revisá los datos antes de guardar." });
    } catch (failure) {
      setState({ busy: "", error: "", note: `No se pudo leer con IA (${failure.message || failure}). Completá los datos a mano.` });
    }
  };
  const save = async () => {
    const built = gastoRow({ ...form, comprobante_path: file ? "pendiente" : null }, { email: who, tc: rate, categorias });
    if (built.error) { setState({ busy: "", error: built.error, note: state.note }); return; }
    setState({ busy: "Guardando…", error: "", note: "" });
    try {
      const path = file ? await uploadComprobante(supabase, file, form.fecha) : null;
      const saved = await insertGasto(supabase, { ...built.row, comprobante_path: path, comprobante_tipo: path ? built.row.comprobante_tipo : null });
      onSaved(saved);
    } catch (failure) { setState({ busy: "", error: `No se pudo guardar: ${failure.message || failure}`, note: "" }); }
  };
  const activas = categorias.filter((cat) => cat.activa !== false);
  // 07/12: costo real y crédito fiscal del gasto, en vivo.
  const impuestos = gastoImpuestos(form);
  const taxes = gastoTaxes({ total: parseAmount(form.total) || 0, iva: parseAmount(form.iva) || 0, impuestos: impuestos || undefined });
  const setAlicuota = (event) => {
    const value = event.target.value;
    setForm((current) => {
      const otros = (parseAmount(current.percepcion_iva) || 0) + (parseAmount(current.percepcion_iibb) || 0) + (parseAmount(current.imp_interno) || 0);
      const iva = !current.iva && value && current.total ? ivaFromTotal(current.total, value, otros) : null;
      return { ...current, iva_alicuota: value, ...(iva != null && iva > 0 ? { iva: decimal(iva) } : {}) };
    });
  };
  return (
    <section className="panel gastos-form" aria-label="Cargar gasto">
      <div className="purchase-head">
        <div><h3>Cargar gasto</h3><p className="muted small">Subí la foto o el PDF del ticket o factura: la IA completa los datos y vos los revisás.</p></div>
        <button type="button" className="secondary" onClick={onClose} aria-label="Cerrar"><X size={16} /></button>
      </div>
      <FileDrop onFiles={(files) => pick(files[0])} disabled={Boolean(state.busy)}><label className="secondary purchase-read-file"><FileUp size={16} /> {file ? "Cambiar ticket o factura" : "Subir ticket o factura (foto o PDF)"}<input type="file" accept="application/pdf,image/*" hidden disabled={Boolean(state.busy)} onChange={(event) => { pick(event.target.files?.[0]); event.target.value = ""; }} /></label> <span className="muted small recibos-soltar-tip">o arrastralo acá</span></FileDrop>
      {file ? <p className="small">{file.name} <button type="button" className="danger-link" onClick={() => setFile(null)}>Quitar</button></p> : <p className="small"><span className="purchasing-chip is-sin-stock">Sin comprobante</span> <span className="muted">Se puede guardar igual, pero queda marcado en rojo.</span></p>}
      {state.busy && <p className="muted" role="status">{state.busy}</p>}
      {state.note && <p className="muted small">{state.note}</p>}
      <div className="purchase-form">
        <label>Fecha<input type="date" value={form.fecha} max={today} onChange={set("fecha")} /></label>
        <label>Empresa<select value={form.empresa} onChange={set("empresa")}>{EMPRESAS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        <label>Depósito o sucursal<select value={form.deposito} onChange={set("deposito")}><option value="">Sin depósito</option>{DEPOSITOS.map((name) => <option key={name} value={name}>{name}</option>)}</select></label>
        <label>Categoría<select value={form.categoria} onChange={set("categoria")}><option value="">Elegí…</option>{activas.map((cat) => <option key={cat.id} value={cat.id}>{cat.nombre}</option>)}</select></label>
        <label>Total pagado<input inputMode="decimal" value={form.total} onChange={set("total")} placeholder="Con IVA" /></label>
        <label>IVA<input inputMode="decimal" value={form.iva} onChange={set("iva")} placeholder="Si figura" /></label>
        <label>Alícuota de IVA<select value={form.iva_alicuota} onChange={setAlicuota}><option value="">Sin dato</option>{IVA_RATES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        <label className="purchase-paid cost-check"><input type="checkbox" checked={form.credito_fiscal} onChange={(event) => setForm((current) => ({ ...current, credito_fiscal: event.target.checked }))} /> El IVA es crédito fiscal (factura A)</label>
        <label>Moneda<select value={form.moneda} onChange={set("moneda")}><option value="ARS">Pesos</option><option value="USD">USD</option></select></label>
        <label>Medio de pago<select value={form.medio_pago} onChange={set("medio_pago")}><option value="">Elegí…</option>{MEDIOS_PAGO.map((name) => <option key={name} value={name}>{name}</option>)}</select></label>
        <label>Caja<input list="gastos-cajas" value={form.caja} onChange={set("caja")} placeholder="Opcional" /><datalist id="gastos-cajas">{cajas.map((name) => <option key={name} value={name} />)}</datalist></label>
        <label>Proveedor<input value={form.proveedor} onChange={set("proveedor")} /></label>
        <label>CUIT<input inputMode="numeric" value={form.cuit} onChange={set("cuit")} /></label>
        <label>Número<input value={form.numero} onChange={set("numero")} placeholder="Del ticket o factura" /></label>
        <label className="span-all">Detalle<input value={form.descripcion} onChange={set("descripcion")} placeholder="Qué se compró o pagó" /></label>
      </div>
      <details className="purchase-envio" open={Boolean(form.percepcion_iva || form.percepcion_iibb || form.imp_interno)}>
        <summary>Percepciones e impuesto interno</summary>
        <div className="purchase-form">
          <label>Percepción de IVA<input inputMode="decimal" value={form.percepcion_iva} onChange={set("percepcion_iva")} placeholder="Si figura" /></label>
          <label>Percepción de IIBB<input inputMode="decimal" value={form.percepcion_iibb} onChange={set("percepcion_iibb")} placeholder="Todas las provincias" /></label>
          <label>Impuesto interno<input inputMode="decimal" value={form.imp_interno} onChange={set("imp_interno")} placeholder="Si figura" /></label>
        </div>
      </details>
      {taxes.total > 0 && <p className="small cost-gasto-line"><b>Costo real {money(taxes.costoReal, form.moneda)}</b> <span className="muted">· crédito fiscal {money(taxes.credito, form.moneda)}{form.credito_fiscal ? "" : " (el IVA queda como costo)"}</span></p>}
      {form.categoria === "sueldos" && <p className="muted small">Sueldos y cargas: solo el total del mes, sin detalle por persona.</p>}
      {state.error && <p className="form-notice">{state.error}</p>}
      <p><button type="button" className="primary" disabled={Boolean(state.busy)} onClick={save}>Guardar gasto</button></p>
    </section>
  );
}

function GastosLista({ supabase, rows, categorias, rate, onChange }) {
  const [error, setError] = useState("");
  const catName = useMemo(() => Object.fromEntries(categorias.map((cat) => [cat.id, cat.nombre])), [categorias]);
  const open = async (path) => {
    setError("");
    try { const url = await comprobanteUrl(supabase, path); if (url) window.open(url, "_blank", "noopener"); } catch (failure) { setError(`No se pudo abrir: ${failure.message || failure}`); }
  };
  const anular = async (row) => {
    if (!window.confirm(row.anulado ? "¿Volver a contar este gasto?" : "¿Anular este gasto? Deja de sumar en el tablero.")) return;
    try { onChange(await updateGasto(supabase, row.id, { anulado: !row.anulado })); } catch (failure) { setError(`No se pudo cambiar: ${failure.message || failure}`); }
  };
  if (!rows.length) return <p className="muted">No hay gastos cargados en este mes.</p>;
  return (
    <>
      {error && <p className="form-notice">{error}</p>}
      <div className="table-scroll"><table className="sales-history-table gerencia-table gastos-table">
        <thead><tr><th scope="col">Fecha</th><th scope="col">Categoría</th><th scope="col">Empresa</th><th scope="col">Detalle</th><th scope="col" className="num">Total</th><th scope="col">Comprobante</th><th scope="col"></th></tr></thead>
        <tbody>{rows.map((row) => {
          const neto = gastoUsd(row, rate);
          return (
            <tr key={row.id} className={row.anulado ? "is-anulado" : ""}>
              <td data-label="Fecha">{dmy(row.fecha)}</td>
              <td data-label="Categoría">{catName[row.categoria] || row.categoria}</td>
              <td data-label="Empresa">{empresaName(row.empresa)}{row.deposito ? <div className="muted small">{row.deposito}</div> : null}</td>
              <td data-label="Detalle">{row.proveedor || row.descripcion || "—"}{row.proveedor && row.descripcion ? <div className="muted small">{row.descripcion}</div> : null}<div className="muted small">{[row.medio_pago, row.caja, row.cargado_por ? row.cargado_por.split("@")[0] : ""].filter(Boolean).join(" · ")}</div></td>
              <td data-label="Total" className="num">{money(row.total, row.moneda)}<div className="muted small">{neto == null ? "sin dólar" : `${usd(neto)} costo real`}{row.impuestos?.credito_fiscal === false ? " · IVA sin crédito" : ""}</div></td>
              <td data-label="Comprobante">{row.comprobante_path ? <button type="button" className="secondary small" onClick={() => open(row.comprobante_path)}>Ver {row.comprobante_tipo === "factura" ? "factura" : "ticket"}</button> : <span className="purchasing-chip is-sin-stock">Sin comprobante</span>}</td>
              <td data-label="">{row.anulado ? <span className="muted small">Anulado </span> : null}<button type="button" className="danger-link" onClick={() => anular(row)}>{row.anulado ? "Volver a contar" : "Anular"}</button></td>
            </tr>
          );
        })}</tbody>
      </table></div>
    </>
  );
}

function TablaGrupo({ title, rows }) {
  if (!rows.length) return null;
  return (
    <>
    <h3 className="gastos-subtitle">Por {title.toLowerCase()}</h3>
    <div className="table-scroll"><table className="sales-history-table gerencia-table">
      <thead><tr><th scope="col">{title}</th><th scope="col" className="num">Este mes</th><th scope="col" className="num">Mes anterior</th><th scope="col" className="num">Cambio</th></tr></thead>
      <tbody>{rows.map((row) => <tr key={row.id || "-"}><td data-label={title}>{row.label}</td><td data-label="Este mes" className="num">{usd(row.usd)}</td><td data-label="Mes anterior" className="num">{usd(row.antes)}</td><td data-label="Cambio" className="num"><Change value={row.cambio} /></td></tr>)}</tbody>
    </table></div>
    </>
  );
}

export function GastosTablero({ tablero }) {
  const max = Math.max(1, ...tablero.meses.map((row) => row.usd));
  return (
    <section className="panel">
      <div className="panel-head"><div><span className="eyebrow">USD sin IVA · {monthLabel(tablero.mes)} contra {monthLabel(previousMonth(tablero.mes))}</span><h2>Tablero de gastos</h2></div></div>
      <div className="gerencia-kpi-grid">
        <article className="gerencia-kpi"><span>Gastos del mes</span><strong>{usd(tablero.total)}</strong><div className="gerencia-kpi-sub"><Change value={tablero.cambio} /></div></article>
        <article className="gerencia-kpi"><span>Cargados</span><strong>{tablero.cantidad}</strong></article>
        <article className={`gerencia-kpi${tablero.sinComprobante ? " is-bad" : ""}`}><span>Sin comprobante</span><strong>{tablero.sinComprobante}</strong></article>
      </div>
      {tablero.sinDolar > 0 && <p className="muted small">{tablero.sinDolar} gasto{tablero.sinDolar === 1 ? "" : "s"} en pesos sin dólar del día: no suman hasta tener el dólar.</p>}
      <div className="gastos-meses" aria-label="Últimos 6 meses">
        {tablero.meses.map((row) => <div key={row.mes} className="gastos-mes"><span className="gastos-mes-bar" style={{ height: `${Math.max(2, Math.round((row.usd / max) * 100))}%` }} /><small>{monthLabel(row.mes)}</small><small className="muted">{usd(row.usd)}</small></div>)}
      </div>
      <TablaGrupo title="Categoría" rows={tablero.porCategoria} />
      <TablaGrupo title="Empresa" rows={tablero.porEmpresa} />
      <TablaGrupo title="Depósito" rows={tablero.porDeposito} />
    </section>
  );
}

function Categorias({ supabase, categorias, onChange }) {
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const add = async () => {
    const nombre = name.trim();
    const id = slugCategoria(nombre);
    if (!id) return;
    if (categorias.some((cat) => cat.id === id)) { setError("Esa categoría ya existe."); return; }
    try { await saveCategoria(supabase, { id, nombre, orden: (categorias.length + 1) * 10, activa: true }); setName(""); setError(""); onChange(); } catch (failure) { setError(`No se pudo guardar: ${failure.message || failure}`); }
  };
  const toggle = async (cat) => {
    try { await saveCategoria(supabase, { id: cat.id, nombre: cat.nombre, orden: cat.orden, activa: cat.activa === false }); onChange(); } catch (failure) { setError(`No se pudo guardar: ${failure.message || failure}`); }
  };
  return (
    <section className="panel">
      <div className="panel-head"><div><h2>Categorías</h2><p className="muted small">Solo administradores. Una categoría apagada deja de aparecer al cargar, pero sus gastos siguen sumando.</p></div></div>
      <ul className="gastos-cats">{categorias.map((cat) => <li key={cat.id}><span className={cat.activa === false ? "muted" : ""}>{cat.nombre}</span> <button type="button" className="danger-link" onClick={() => toggle(cat)}>{cat.activa === false ? "Prender" : "Apagar"}</button></li>)}</ul>
      <div className="purchase-form"><label>Nueva categoría<input value={name} onChange={(event) => setName(event.target.value)} placeholder="Ej. Seguros" /></label></div>
      {error && <p className="form-notice">{error}</p>}
      <p><button type="button" className="secondary" disabled={!name.trim()} onClick={add}>Agregar categoría</button></p>
    </section>
  );
}

const lastMonths = (today, count = 12) => { const out = []; let cursor = today.slice(0, 7); for (let i = 0; i < count; i += 1) { out.push(cursor); cursor = previousMonth(cursor); } return out; };

// 11/12 (Felipe: «lo de pago debería ir en orden de pago»): los pagos a proveedores (antes solo en Cobros → Salidas)
// también se cargan acá, con el mismo formulario y la misma base (esquema recibos): caja, cheque propio, comprobante y las
// órdenes de compra que cancela (quedan «Pagado» en Compras).
function PagosProveedores({ supabase, mes }) {
  const { db, user, client } = useCobros(supabase);
  const cajas = useLoad(() => listarCajas(db), "cajas-pagos", !!db);
  if (!db) return <section className="panel"><p className="muted">Los pagos a proveedores necesitan la base de Cobros.</p></section>;
  return (
    <section className="panel">
      <CobrosPagosProveedor db={db} client={client} user={user} cajas={cajas.data || []} mes={mes} onSaved={() => cajas.reload()} startOpen />
    </section>
  );
}

export default function Gastos({ supabase = null, who = "", isAdmin = false, canCategorias = false, allowsTab = null }) {
  const today = arToday();
  const [mes, setMes] = useState(today.slice(0, 7));
  const [pickedTab, setTab] = useState("lista");
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState("");
  const [state, setState] = useState({ loading: true, rows: [], missing: false, error: "", categorias: CATEGORIAS_BASE, cajas: [], rate: 0 });
  const tick = useRef(0);
  const [reload, setReload] = useState(0);
  // Se leen 6 meses para atrás (el tablero compara meses y dibuja los últimos 6).
  const from = `${lastMonths(mes, 7)[6]}-01`;
  useEffect(() => {
    if (!supabase?.from) return undefined;
    let alive = true;
    const run = ++tick.current;
    Promise.all([listGastos(supabase, from), listCategorias(supabase), listCajas(supabase), loadDollarRate()])
      .then(([gastos, categorias, cajas, rate]) => { if (alive && run === tick.current) setState({ loading: false, rows: gastos.rows, missing: gastos.missing, error: "", categorias, cajas, rate }); })
      .catch((failure) => { if (alive) setState((current) => ({ ...current, loading: false, error: failure?.message || String(failure) })); });
    return () => { alive = false; };
  }, [supabase, from, reload]);
  const tablero = useMemo(() => gastosTablero(state.rows, mes, { rate: state.rate, categorias: state.categorias }), [state.rows, mes, state.rate, state.categorias]);
  const delMes = useMemo(() => state.rows.filter((row) => String(row.fecha).slice(0, 7) === mes), [state.rows, mes]);
  if (!supabase) return <OfflineNotice what="Pagos" />;
  if (state.loading) return <section className="panel"><div className="ml-skeleton" role="status" aria-label="Cargando gastos"><i /><i /><i /></div></section>;
  if (state.missing) return <section className="panel"><h2>Gastos</h2><p className="muted">Falta crear las tablas de gastos en la base (migración 20261202_gastos.sql). Cuando se aplique, esta pantalla anda sola.</p></section>;
  if (state.error) return <section className="panel"><p className="form-notice">No se pudo leer: {state.error}</p></section>;
  const onSaved = (row) => { setAdding(false); setState((current) => ({ ...current, rows: [row, ...current.rows] })); setNotice(row?.impuestosSinGuardar ? "Gasto guardado. Los impuestos (alícuota, percepciones) todavía no se guardan: falta aplicar la migración 20261207 en la base." : ""); };
  const onChange = (row) => setState((current) => ({ ...current, rows: current.rows.map((item) => (item.id === row.id ? row : item)) }));
  // 03/12: pestañas y permisos en src/screen-tabs.mjs (GASTOS_TABS). Categorías: administradores siempre y a quien se la
  // tilden en «Qué ve» (canCategorias; la base vuelve a fijarse: migración 20261203_sin_candados.sql).
  const seesCategorias = isAdmin || canCategorias;
  const tabs = visibleTabs(GASTOS_TABS, allowsTab).filter((item) => item.id !== "categorias" || seesCategorias).map((item) => [item.id, item.label]);
  const tab = tabs.some(([id]) => id === pickedTab) ? pickedTab : tabs[0]?.[0] || "";
  return (
    <div className="content-stack gerencia gastos">
      <section className="panel gerencia-head">
        <div className="purchase-head">
          <div><span className="eyebrow">Administración</span><h2>Pagos</h2><p className="muted small">Lo que sale: cada gasto con su ticket o factura y los pagos a proveedores (órdenes de pago). Ganancia neta = ganancia bruta − gastos (Gerencia → Canales).</p></div>
          {!adding && tab !== "proveedores" && <button type="button" className="primary" onClick={() => setAdding(true)}>+ Cargar gasto</button>}
        </div>
        <div className="gastos-toolbar">
          <div className="segmented" role="tablist" aria-label="Gastos">{tabs.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "selected" : ""} onClick={() => setTab(id)}>{label}</button>)}</div>
          {tab !== "categorias" && tab !== "proveedores" && <label className="gastos-mes-pick">Mes<select value={mes} onChange={(event) => setMes(event.target.value)}>{lastMonths(today).map((value) => <option key={value} value={value}>{monthLabel(value)}</option>)}</select></label>}
        </div>
      </section>
      {notice && <p className="form-notice" role="status">{notice}</p>}
      {adding && <GastoForm supabase={supabase} who={who} categorias={state.categorias} cajas={state.cajas} rate={state.rate} onSaved={onSaved} onClose={() => setAdding(false)} />}
      {tab === "lista" && (
        <section className="panel">
          <div className="panel-head"><div><h2>{monthLabel(mes)}: {tablero.cantidad} gasto{tablero.cantidad === 1 ? "" : "s"} · {usd(tablero.total)} sin IVA</h2>{tablero.sinComprobante > 0 && <p className="small"><span className="purchasing-chip is-sin-stock">{tablero.sinComprobante} sin comprobante</span></p>}</div></div>
          <GastosLista supabase={supabase} rows={delMes} categorias={state.categorias} rate={state.rate} onChange={onChange} />
        </section>
      )}
      {tab === "proveedores" && <PagosProveedores supabase={supabase} mes={mes} />}
      {tab === "tablero" && <GastosTablero tablero={tablero} />}
      {tab === "categorias" && seesCategorias && <Categorias supabase={supabase} categorias={state.categorias} onChange={() => setReload((n) => n + 1)} />}
    </div>
  );
}
