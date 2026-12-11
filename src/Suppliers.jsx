// Compras → Proveedores, Comparar y Buscar nuevos (4/12, Felipe: «Compras súper inteligente: los principales
// proveedores por la CANTIDAD de compras (fidelización), sus condiciones y si nos conviene; comparar; buscar nuevos»).
// La lógica está en src/suppliers.mjs; la lectura y el guardado en src/supplier-store.js. Nada contacta a un proveedor.
import { useEffect, useMemo, useState } from "react";
import { Copy, ExternalLink, MapPin, Plus, Search, Sparkles, Star, X } from "lucide-react";
import { Pager, usePaged } from "./Pager.jsx";
import { ESTADOS, PERIODS, supplierScore, currencyLabel, compareSuppliers, conditionsText, filterSuppliers, hasConditions, poliSearchPrompt, prospectFromResult, rankSuppliers, supplierSearchLinks, supplierSearchTerms, supplierVerdict } from "./suppliers.mjs";
import { payTermsFields } from "./supplier-pay-terms.mjs";
import { cachedDirectory, fetchDirectory, loadSupplierBook, mirroredDirectory, rememberDirectory, saveSupplierProfile } from "./supplier-store.js";
import ContabiliumTraerTodo from "./ContabiliumTraerTodo.jsx";
import { supplierKey } from "./purchase-match.mjs";
import { listSupplierCodes } from "./purchase-store.js";
import { ClientMemory } from "./ClientMemory.jsx";
import { COMPANIES, companyLabel } from "./purchase-orders.mjs";

const SCORE_TONE = { verde: "is-ok", amarillo: "is-bajo", rojo: "is-sin-stock" };

const day = (iso) => (iso ? `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}/${String(iso).slice(2, 4)}` : "—");
const money = (value, currency) => (currency === "ARS" ? `$ ${Math.round(Number(value) || 0).toLocaleString("es-AR")}` : `USD ${(Number(value) || 0).toLocaleString("es-AR", { maximumFractionDigits: 2 })}`);
const totalsText = (totals = {}) => ["USD", "ARS"].filter((currency) => totals[currency] > 0).map((currency) => money(totals[currency], currency)).join(" + ") || "—";
const estadoLabel = (id) => ESTADOS.find(([key]) => key === id)?.[1] || id;
// 11/12 (Felipe: «el desplegable decía Proveedores y parecía el título»): rótulo visible y opciones claras.
export const SHOW_OPTIONS = [["", "Todos"], ["activo", "Solo proveedores"], ["prospecto", "Solo prospectos"], ["descartado", "Descartados"]];
const LOYALTY_TONE = { clave: "is-ok", frecuente: "is-ok", ocasional: "", esporadico: "is-bajo", nuevo: "is-bajo" };

/** Libreta de proveedores (se recarga cuando cambian las órdenes). */
export function useSupplierBook(supabase, orders) {
  const [state, setState] = useState({ book: [], loading: true, error: "", profilesReady: true, costsVisible: false, payments: 0 });
  const [directory, setDirectory] = useState(() => cachedDirectory());
  const [dollar, setDollar] = useState(0);
  const reload = async (dir = directory) => {
    if (!supabase || orders?.loading) return;
    try { const data = await loadSupplierBook(supabase, { orders, directory: dir }); setState({ ...data, loading: false, error: "" }); }
    catch (failure) { setState((current) => ({ ...current, loading: false, error: failure.message || String(failure) })); }
  };
  useEffect(() => { reload(); }, [supabase, orders]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let alive = true;
    (async () => {
      try { const response = await fetch("/api/dolar"); const body = response.ok ? await response.json() : null; if (alive && Number(body?.rate) > 0) setDollar(Number(body.rate)); }
      catch { /* sin dólar: se comparan solo costos en la misma moneda */ }
    })();
    return () => { alive = false; };
  }, []);
  const loadDirectory = async () => { const saved = await fetchDirectory(supabase); setDirectory(saved); await reload(saved); return saved; };
  // 11/12: después de «Traer todo de Contabilium», la lista guardada en la base (sin volver a llamar a Contabilium).
  const refreshFromBase = async () => { const saved = await mirroredDirectory(supabase); if (saved) { rememberDirectory(saved); setDirectory(saved); } await reload(saved || directory); };
  const save = async (fields) => { const row = await saveSupplierProfile(supabase, fields); await reload(); return row; };
  return { ...state, directory, dollar, reload, loadDirectory, refreshFromBase, save };
}

// --- Proveedores ---

export function SupplierList({ data, supabase = null, who = "" }) {
  const [text, setText] = useState("");
  const [months, setMonths] = useState(12);
  const [estado, setEstado] = useState("activo");
  const [conditions, setConditions] = useState("");
  const [empresa, setEmpresa] = useState("");
  const [openKey, setOpenKey] = useState("");
  const [adding, setAdding] = useState(false);
  const ranked = useMemo(() => rankSuppliers(data.book, { dollar: data.dollar, months }), [data.book, data.dollar, months]);
  const list = useMemo(() => filterSuppliers(ranked, { text, estado, withConditions: conditions, empresa }), [ranked, text, estado, conditions, empresa]);
  const paged = usePaged(list, 20, `${text}|${estado}|${conditions}|${months}|${empresa}`);
  const counts = useMemo(() => ({
    activos: ranked.filter((supplier) => supplier.estado === "activo").length,
    conCompras: ranked.filter((supplier) => supplier.orders).length,
    sinCondiciones: ranked.filter((supplier) => supplier.estado === "activo" && !hasConditions(supplier.profile)).length,
    prospectos: ranked.filter((supplier) => supplier.estado === "prospecto").length,
    contabilium: ranked.filter((supplier) => supplier.inContabilium).length,
  }), [ranked]);
  const directory = data.directoryUsed || data.directory;
  const periodName = PERIODS.find(([value]) => value === months)?.[1].toLowerCase() || "12 meses";
  const position = new Map(ranked.filter((supplier) => supplier.period.orders).map((supplier, index) => [supplier.key, index + 1]));

  return (
    <section className="panel suppliers">
      <div className="purchase-head">
        <div><h2>Proveedores</h2><p className="muted small">Ordenados por <b>cantidad de compras</b> del período que elijas (fidelización) y después por monto. Pesos y dólares se muestran por separado. Las compras salen de las órdenes de compra (sin borradores ni prácticas); las condiciones (forma y plazo de pago, mínimo, flete) las carga Compras en cada ficha. También están todos los proveedores de Contabilium de las 4 empresas{directory?.rows?.length ? ` (${directory.rows.length}, traídos el ${new Date(directory.at).toLocaleDateString("es-AR")})` : ""}: filtrá por empresa.</p></div>
        <span className="purchase-actions">
          <button type="button" className="primary" onClick={() => setAdding((value) => !value)}><Plus size={16} /> Agregar proveedor</button>
        </span>
      </div>
      <ContabiliumTraerTodo compact onDone={() => data.refreshFromBase?.()} />
      {!data.profilesReady && <p className="form-notice">Falta aplicar la migración de proveedores: la lista se arma con las órdenes de compra, pero todavía no se pueden guardar condiciones ni prospectos.</p>}
      {adding && <SupplierForm initial={{ estado: "activo", origen: "manual" }} isNew existingKeys={new Set(data.book.map((supplier) => supplier.key))} disabled={!data.profilesReady} onCancel={() => setAdding(false)} onSave={async (fields) => { await data.save(fields); setAdding(false); setOpenKey(supplierKey(fields.name)); setEstado(fields.estado || ""); }} />}
      <div className="metric-grid suppliers-counts">
        <button type="button" className={`metric-card purchasing-state${estado === "activo" && !conditions ? " selected" : ""}`} onClick={() => { setEstado("activo"); setConditions(""); }}><span>Proveedores</span><strong>{counts.activos}</strong></button>
        <div className="metric-card"><span>Con compras</span><strong>{counts.conCompras}</strong></div>
        <button type="button" className={`metric-card purchasing-state${conditions === "sin" ? " selected" : ""}`} onClick={() => { setEstado("activo"); setConditions(conditions === "sin" ? "" : "sin"); }}><span>Sin condiciones cargadas</span><strong>{counts.sinCondiciones}</strong></button>
        <button type="button" className={`metric-card purchasing-state${estado === "prospecto" ? " selected" : ""}`} onClick={() => { setEstado("prospecto"); setConditions(""); }}><span>Prospectos</span><strong>{counts.prospectos}</strong></button>
      </div>
      <div className="billing-filters">
        <label className="search"><Search size={15} /><input value={text} onChange={(event) => setText(event.target.value)} placeholder="Proveedor, CUIT, producto o rubro" aria-label="Buscar proveedor" /></label>
        <label className="supplier-filter-label">Mostrar<select value={estado} onChange={(event) => setEstado(event.target.value)}>{SHOW_OPTIONS.map(([id, label]) => <option key={id || "todos"} value={id}>{label}</option>)}</select></label>
        <select value={months} onChange={(event) => setMonths(Number(event.target.value))} aria-label="Período">{PERIODS.map(([value, label]) => <option key={value} value={value}>{value ? `Últimos ${label}` : "Todo el historial"}</option>)}</select>
        <select value={empresa} onChange={(event) => setEmpresa(event.target.value)} aria-label="Empresa"><option value="">Todas las empresas</option>{COMPANIES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}<option value="sin">Sin empresa (solo en la app)</option></select>
        <select value={conditions} onChange={(event) => setConditions(event.target.value)} aria-label="Condiciones"><option value="">Con y sin condiciones</option><option value="con">Con condiciones</option><option value="sin">Sin condiciones</option></select>
      </div>
      {data.error ? <p className="form-notice">No se pudo leer: {data.error}</p> : data.loading ? <p className="muted">Armando la lista…</p> : list.length === 0 ? (
        <p className="muted">{data.book.length ? "Nadie con ese filtro." : "Todavía no hay proveedores: tocá «Traer todo de Contabilium» (trae los proveedores de las 4 empresas), cargá órdenes de compra o «Agregar proveedor»."}</p>
      ) : (
        <ul className="purchase-list">
          {paged.rows.map((supplier) => {
            const open = openKey === supplier.key;
            return (
              <li key={supplier.key} className={open ? "is-open" : ""}>
                <button type="button" className="purchase-row supplier-row" onClick={() => setOpenKey(open ? "" : supplier.key)} aria-expanded={open}>
                  <span className="purchase-main"><strong>{position.get(supplier.key) ? <span className="supplier-rank">{position.get(supplier.key)}</span> : null}{supplier.name}</strong><span className="muted small">{[supplier.cuit && `CUIT ${supplier.cuit}`, supplier.ciudad, supplier.estado !== "activo" && estadoLabel(supplier.estado)].filter(Boolean).join(" · ") || "Sin CUIT"}</span></span>
                  <span className="purchase-meta">
                    {(() => { const score = supplierScore(supplier); return score.score != null ? <span className={`purchasing-chip ${SCORE_TONE[score.tone]}`} title={score.reasons.join(" ")}>Puntaje {score.score}</span> : null; })()}
                    <span className={`purchasing-chip ${LOYALTY_TONE[supplier.loyalty.id] || ""}`}>{supplier.loyalty.label}</span>
                    {supplier.companies?.length > 0 && <span className="purchasing-chip">{supplier.companies.map(companyLabel).map((label) => label.split(" ")[0]).join(" · ")}</span>}
                    {supplier.onTimePct != null && <span className={`purchasing-chip ${supplier.onTimePct >= 80 ? "is-ok" : supplier.onTimePct < 60 ? "is-sin-stock" : "is-bajo"}`}>A tiempo {supplier.onTimePct} %</span>}
                    {supplier.completePct != null && <span className={`purchasing-chip ${supplier.completePct >= 90 ? "is-ok" : supplier.completePct < 70 ? "is-sin-stock" : "is-bajo"}`}>Completo {supplier.completePct} %</span>}
                    {supplier.invoiceOpenDiffs > 0 && <span className="purchasing-chip is-sin-stock">Factura con diferencias</span>}
                    {!hasConditions(supplier.profile) && supplier.estado === "activo" && <span className="purchasing-chip is-bajo">Sin condiciones</span>}
                    {supplier.overdue?.length > 0 && <span className="purchasing-chip is-sin-stock">{supplier.overdue.length} atrasada{supplier.overdue.length === 1 ? "" : "s"}</span>}
                    {currencyLabel(supplier.currencies) && <span className="purchasing-chip">{currencyLabel(supplier.currencies)}</span>}
                  </span>
                  <span className="purchase-eta small"><b>{supplier.period.orders}</b> compra{supplier.period.orders === 1 ? "" : "s"} en {periodName} · {supplier.orders} en total<br /><span className="muted">{supplier.lastDay ? `Última ${day(supplier.lastDay)}` : "Sin compras"}{supplier.period.costKnown ? ` · ${totalsText(supplier.period.totals)}` : ""}</span>{supplier.period.top.length > 0 && <><br /><span className="muted supplier-top">Más comprado: {supplier.period.top.map((product) => product.sku || product.name).join(", ")}</span></>}</span>
                </button>
                {open && <SupplierCard supplier={supplier} data={data} supabase={supabase} who={who} />}
              </li>
            );
          })}
        </ul>
      )}
      {list.length > 20 && <Pager paged={paged} label="proveedores" />}
    </section>
  );
}

function SupplierCard({ supplier, data, supabase = null, who = "" }) {
  const [editing, setEditing] = useState(false);
  const [codes, setCodes] = useState([]);
  useEffect(() => {
    let alive = true;
    if (supabase) listSupplierCodes(supabase, supplier.key).then((rows) => { if (alive) setCodes(rows); }, () => {});
    return () => { alive = false; };
  }, [supabase, supplier.key]);
  const profile = supplier.profile || {};
  const conditions = conditionsText(profile);
  const verdict = supplierVerdict(supplier);
  return (
    <div className="purchase-detail supplier-card">
      {(() => { const score = supplierScore(supplier); return (
        <div className={`supplier-verdict is-${score.tone === "rojo" ? "revisar" : score.tone === "verde" ? "conviene" : "sin-datos"}`}>
          <strong>Puntaje del proveedor: {score.score != null ? `${score.score} / 100 · ${score.label}` : score.label}</strong>
          <ul className="small">{score.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
        </div>
      ); })()}
      {supplier.companies?.length > 0 && <p className="small"><b>Cargado en Contabilium de:</b> {supplier.companies.map(companyLabel).join(", ")}</p>}
      <div className={`supplier-verdict is-${verdict.id}`}>
        <strong>¿Nos conviene? {verdict.label}</strong>
        <ul className="small">{verdict.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
      </div>
      <div className="metric-grid supplier-stats">
        <div className="metric-card"><span>Compras (12 m / total)</span><strong>{supplier.orders12} / {supplier.orders}</strong></div>
        <div className="metric-card"><span>Cada cuánto le compramos</span><strong>{supplier.everyDays != null ? `${supplier.everyDays} días` : "—"}</strong></div>
        <div className="metric-card"><span>Plazo real de entrega</span><strong>{supplier.leadDays != null ? `${supplier.leadDays} días` : "—"}</strong></div>
        <div className="metric-card"><span>Tarda en confirmar</span><strong>{supplier.confirmDays != null ? `${supplier.confirmDays} días` : "—"}</strong></div>
        <div className="metric-card"><span>Entregas a tiempo</span><strong>{supplier.onTimePct != null ? `${supplier.onTimePct} %` : "—"}</strong></div>
        <div className="metric-card"><span>Pedidos completos</span><strong>{supplier.completePct != null ? `${supplier.completePct} %` : "—"}</strong></div>
        <div className="metric-card"><span>Facturas con diferencias</span><strong>{supplier.invoices ? `${supplier.invoiceDiffs} de ${supplier.invoices}` : "—"}</strong></div>
        <div className="metric-card"><span>Recibido sin pagar</span><strong>{supplier.unpaid ? `${supplier.unpaid} orden${supplier.unpaid === 1 ? "" : "es"}` : "—"}</strong></div>
      </div>
      <p className="small muted">{supplier.loyalty.note ? `${supplier.loyalty.label}: ${supplier.loyalty.note}. ` : ""}{supplier.costKnown ? `Total comprado: ${totalsText(supplier.totals)}. ` : data.costsVisible ? "" : "Los montos se ven con el permiso de costos. "}{supplier.measured ? `Plazo y cumplimiento medidos en ${supplier.measured} entrega${supplier.measured === 1 ? "" : "s"} (pedido → primera recepción).` : "Plazo y cumplimiento: aparecen cuando se reciba mercadería de una orden con fecha de pedido y fecha estimada."}{supplier.payments ? ` Pagos en Cobros: ${supplier.payments}${supplier.lastPayment ? ` (último ${day(supplier.lastPayment)})` : ""}.` : ""}{supplier.invoices ? ` Facturas comparadas con la orden: ${supplier.invoices}${supplier.invoiceOpenDiffs ? `, ${supplier.invoiceOpenDiffs} con diferencias sin resolver` : ""}.` : " Las diferencias de factura aparecen al usar «Comparar con la factura del proveedor» en cada orden."}{supplier.noInvoice ? ` ${supplier.noInvoice} orden${supplier.noInvoice === 1 ? "" : "es"} pagada${supplier.noInvoice === 1 ? "" : "s"} o recibida${supplier.noInvoice === 1 ? "" : "s"} sin factura.` : ""}</p>
      {supplier.overdue?.length > 0 && (
        <p className="form-notice small"><b>Órdenes atrasadas:</b> {supplier.overdue.slice(0, 5).map((row) => `${row.number ? `#${row.number}` : "orden"} (esperada ${day(row.eta)}, ${row.days} día${row.days === 1 ? "" : "s"} tarde)`).join(" · ")}</p>
      )}
      {currencyLabel(supplier.currencies) && <p className="small"><b>Nos factura en:</b> {[supplier.currencies.USD && `dólares (${supplier.currencies.USD} orden${supplier.currencies.USD === 1 ? "" : "es"})`, supplier.currencies.ARS && `pesos (${supplier.currencies.ARS} orden${supplier.currencies.ARS === 1 ? "" : "es"})`].filter(Boolean).join(" y ")}.</p>}
      <h4>Condiciones</h4>
      {editing ? (
        <SupplierForm initial={{ supplier_key: supplier.key, name: supplier.name, cuit: supplier.cuit, telefono: supplier.telefono, email: supplier.email, ciudad: supplier.ciudad, ...profile, estado: supplier.estado, origen: supplier.origen }} disabled={!data.profilesReady} onCancel={() => setEditing(false)} onSave={async (fields) => { await data.save(fields); setEditing(false); }} />
      ) : (
        <>
          <p className="small">{conditions || <span className="muted">Sin cargar. Preguntale forma y plazo de pago, mínimo, flete y descuentos, y cargalos acá.</span>}</p>
          {(profile.rubro || profile.productos) && <p className="small"><b>Vende:</b> {[profile.rubro, profile.productos].filter(Boolean).join(" · ")}</p>}
          {(supplier.telefono || supplier.email || profile.contacto || profile.web) && <p className="small"><b>Contacto:</b> {[profile.contacto, supplier.telefono, supplier.email, profile.web].filter(Boolean).join(" · ")}</p>}
          {profile.notas && <p className="small supplier-notes">{profile.notas}</p>}
          <span className="purchase-actions"><button type="button" className="secondary" onClick={() => setEditing(true)} disabled={!data.profilesReady} title={data.profilesReady ? "" : "Falta aplicar la migración de proveedores"}>Editar ficha y condiciones</button></span>
          <PayTermsBox supplier={supplier} data={data} onCorrect={() => setEditing(true)} />
        </>
      )}
      <h4>Productos que le compramos</h4>
      {supplier.products.length ? (
        <div className="table-scroll"><table className="billing-table">
          <thead><tr><th scope="col">Producto</th><th scope="col" className="num">Veces</th><th scope="col" className="num">Cantidad</th><th scope="col" className="num">Último costo</th><th scope="col">Última compra</th></tr></thead>
          <tbody>{supplier.products.slice(0, 30).map((product) => (
            <tr key={`${product.sku}|${product.name}`}>
              <td data-label="Producto"><strong>{product.sku || "Sin SKU"}</strong>{product.name ? <><br /><span className="muted small">{product.name}</span></> : null}</td>
              <td data-label="Veces" className="num">{product.times}</td>
              <td data-label="Cantidad" className="num">{product.quantity.toLocaleString("es-AR")} {product.unit}</td>
              <td data-label="Último costo" className="num">{product.lastCost != null ? money(product.lastCost, product.currency) : "—"}</td>
              <td data-label="Última compra">{day(product.lastDay)}</td>
            </tr>
          ))}</tbody>
        </table></div>
      ) : <p className="muted small">Todavía no hay órdenes de compra a este proveedor.</p>}
      {codes.length > 0 && (
        <details className="supplier-codes">
          <summary>Sus códigos vinculados a nuestros SKU ({codes.length})</summary>
          <ul className="small">{codes.slice(0, 60).map((row) => <li key={row.supplier_code}><b>{row.supplier_code}</b> → {row.sku}{row.name ? <span className="muted"> · {row.name}</span> : null}</li>)}</ul>
          <p className="muted small">Se vinculan solos al subir el comprobante de compra («Subir comprobante de compra»).</p>
        </details>
      )}
      {supabase && (
        <details className="supplier-memory">
          <summary>Memoria del proveedor</summary>
          <ClientMemory supabase={supabase} cuit={supplier.cuit || ""} name={supplier.name} entityKind="proveedor" who={who} />
        </details>
      )}
    </div>
  );
}

/**
 * 11/12: «Cómo le pagamos», detectado con lo que hay (Contabilium, pagos de la app y facturas leídas). Solo propone:
 * «Confirmar» guarda forma y plazo en la ficha; «Corregir» abre la ficha. Si la ficha ya dice otra cosa, no se pisa.
 */
export function PayTermsBox({ supplier, data, onCorrect }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const guess = supplier.payTerms;
  const status = supplier.payTermsStatus;
  if (!guess) return <p className="muted small supplier-payterms-empty">Cómo le pagamos: todavía no hay datos para detectarlo (aparece cuando haya pagos cargados en la app, facturas leídas con sus condiciones o comprobantes de Contabilium).</p>;
  const loaded = conditionsText({ pago_forma: supplier.profile?.pago_forma, pago_dias: supplier.profile?.pago_dias }).replace(/^Pago: /, "");
  const confirm = async () => {
    setSaving(true); setError("");
    try { await data.save({ supplier_key: supplier.key, name: supplier.name, ...payTermsFields(guess) }); }
    catch (failure) { setError(failure.message || String(failure)); }
    setSaving(false);
  };
  return (
    <div className={`supplier-payterms is-${status}`}>
      <strong>Cómo le pagamos (detectado): {guess.text || "sin forma clara"}</strong>
      <p className="small">
        {guess.formaLabel ? <>Lo más frecuente: <b>{guess.formaLabel}</b> ({guess.formCount} de {guess.formsWithData}){guess.others.length ? <span className="muted"> · también {guess.others.join(", ")}</span> : null}. </> : null}
        {guess.dias != null ? <>Plazo promedio: <b>{guess.dias === 0 ? "contado" : `${guess.dias} días`}</b> ({guess.daysSamples} dato{guess.daysSamples === 1 ? "" : "s"}). </> : "Sin datos de plazo. "}
        <span className="muted">Sale de: {guess.origin.join(", ")}.</span>
      </p>
      {guess.texts.length > 0 && <p className="small muted">Leído: {guess.texts.map((text) => `«${text}»`).join(" · ")}</p>}
      {status === "coincide" && <p className="small">Coincide con lo cargado en la ficha ({loaded}).</p>}
      {status === "difiere" && <p className="small"><b>Ojo:</b> En la ficha dice «{loaded}» y los datos muestran otra cosa. No se cambió nada: elegí cuál vale.</p>}
      {status !== "coincide" && (
        <span className="purchase-actions">
          <button type="button" className="primary" disabled={saving || !data.profilesReady} onClick={confirm}>{saving ? "Guardando…" : status === "difiere" ? "Usar lo detectado" : "Confirmar"}</button>
          <button type="button" className="secondary" disabled={!data.profilesReady} onClick={onCorrect}>{status === "difiere" ? "Corregir a mano" : "Corregir"}</button>
        </span>
      )}
      {error && <p className="form-notice small">{error}</p>}
    </div>
  );
}

const EMPTY = { name: "", cuit: "", rubro: "", contacto: "", telefono: "", email: "", web: "", ciudad: "", pago_forma: "", pago_dias: "", minimo: "", flete: "", descuentos: "", entrega_dias: "", productos: "", notas: "", estado: "activo", origen: "manual" };

function SupplierForm({ initial = {}, isNew = false, existingKeys = new Set(), disabled = false, onSave, onCancel }) {
  const [draft, setDraft] = useState(() => ({ ...EMPTY, ...Object.fromEntries(Object.entries(initial).map(([key, value]) => [key, value ?? ""])) }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = (key) => (event) => setDraft((current) => ({ ...current, [key]: event.target.value }));
  const field = (key, label, props = {}) => <label className={props.wide ? "span-all" : ""}>{label}{props.area ? <textarea rows={3} value={draft[key]} onChange={set(key)} /> : <input value={draft[key]} onChange={set(key)} inputMode={props.numeric ? "numeric" : undefined} placeholder={props.placeholder || ""} />}</label>;
  const submit = async (event) => {
    event.preventDefault();
    if (!draft.name.trim()) { setError("Poné el nombre del proveedor."); return; }
    if (isNew && existingKeys.has(supplierKey(draft.name))) { setError("Ese proveedor ya está en la lista: buscalo y editá su ficha."); return; }
    setSaving(true); setError("");
    try { await onSave(draft); } catch (failure) { setError(failure.message || String(failure)); setSaving(false); }
  };
  return (
    <form className="purchase-form supplier-form" onSubmit={submit}>
      {field("name", "Proveedor")}
      {field("cuit", "CUIT")}
      <label>Estado<select value={draft.estado} onChange={set("estado")}>{ESTADOS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      {field("rubro", "Rubro")}
      {field("pago_forma", "Forma de pago", { placeholder: "Transferencia, cheque, e-cheq…" })}
      {field("pago_dias", "Plazo de pago (días)", { numeric: true, placeholder: "0 = contado" })}
      {field("minimo", "Mínimo de compra", { placeholder: "USD 1.000, 1 pallet…" })}
      {field("flete", "Flete", { placeholder: "A cargo de ellos, nuestro, CIF…" })}
      {field("descuentos", "Descuentos", { placeholder: "5 % pago contado…" })}
      {field("entrega_dias", "Entrega prometida (días)", { numeric: true })}
      {field("contacto", "Persona de contacto")}
      {field("telefono", "Teléfono")}
      {field("email", "Mail")}
      {field("web", "Web")}
      {field("ciudad", "Ciudad")}
      {field("productos", "Qué nos vende / qué ofrece", { wide: true })}
      {field("notas", "Notas (cómo es su producto, calidad, trato)", { wide: true, area: true })}
      {error && <p className="form-notice span-all">{error}</p>}
      <span className="purchase-actions span-all">
        <button type="submit" className="primary" disabled={saving || disabled}>{saving ? "Guardando…" : "Guardar"}</button>
        <button type="button" className="ghost" onClick={onCancel}>Cancelar</button>
      </span>
    </form>
  );
}

// --- Comparar proveedores ---

export function CompareSuppliers({ data }) {
  const [query, setQuery] = useState("");
  const options = useMemo(() => {
    const seen = new Map();
    for (const supplier of data.book) for (const product of supplier.products) { const label = product.sku || product.name; if (label && !seen.has(label)) seen.set(label, product.name); }
    return [...seen.entries()].slice(0, 400);
  }, [data.book]);
  const result = useMemo(() => compareSuppliers(data.book, query, { dollar: data.dollar }), [data.book, query, data.dollar]);
  const reco = result.recommendation;
  return (
    <section className="panel suppliers">
      <h2>Comparar proveedores</h2>
      <p className="muted small">Escribí un SKU o un producto: aparecen los proveedores que nos lo vendieron (último costo, plazo real, cumplimiento y condiciones) y los que tienen ese producto anotado en su ficha. {data.dollar ? `Los costos en pesos se pasan a dólares con el BNA ($ ${Math.round(data.dollar).toLocaleString("es-AR")}).` : ""}</p>
      <label className="search"><Search size={15} /><input list="supplier-products" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="SKU o producto (ej.: resina epoxi)" aria-label="Producto a comparar" /></label>
      <datalist id="supplier-products">{options.map(([label, name]) => <option key={label} value={label}>{name}</option>)}</datalist>
      {!query.trim() ? <p className="muted small">Tip: probá con un producto que se compre a más de un proveedor.</p> : !result.rows.length ? (
        <p className="muted">Nadie nos vendió eso todavía ni lo tiene en su ficha. Probá en «Buscar nuevos».</p>
      ) : (
        <>
          {reco && (
            <div className="supplier-reco">
              <strong><Star size={15} /> Conviene: {reco.name}</strong>
              <ul className="small">{reco.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
              <p className="muted small">Es una sugerencia con lo que hay cargado: la decisión es de Compras.</p>
            </div>
          )}
          <div className="table-scroll"><table className="billing-table">
            <thead><tr><th scope="col">Proveedor</th><th scope="col" className="num">Último costo</th><th scope="col" className="num">Plazo real</th><th scope="col" className="num">A tiempo</th><th scope="col">Condiciones</th><th scope="col" className="num">Compras 12 m</th><th scope="col">Última</th></tr></thead>
            <tbody>{result.rows.map((row) => (
              <tr key={row.key} className={reco?.key === row.key ? "is-reco" : ""}>
                <td data-label="Proveedor"><strong>{row.name}</strong>{row.product ? <><br /><span className="muted small">{row.product.sku} {row.product.name}</span></> : <><br /><span className="muted small">{row.estado === "prospecto" ? "Prospecto: " : ""}sin historial (lo dice su ficha)</span></>}</td>
                <td data-label="Último costo" className="num">{row.lastCost != null ? <>{money(row.lastCost, row.currency)}{row.currency === "ARS" && row.costUsd != null ? <><br /><span className="muted small">≈ USD {row.costUsd.toFixed(2)}</span></> : null}{row.trend != null && Math.abs(row.trend) >= 5 ? <><br /><span className={`small ${row.trend > 0 ? "is-up" : "is-down"}`}>{row.trend > 0 ? "▲" : "▼"} {Math.abs(row.trend)} %</span></> : null}</> : "—"}</td>
                <td data-label="Plazo real" className="num">{row.leadDays != null ? `${row.leadDays} días` : row.promisedDays != null ? <span className="muted">prometido {row.promisedDays}</span> : "—"}</td>
                <td data-label="A tiempo" className="num">{row.onTimePct != null ? `${row.onTimePct} %` : "—"}</td>
                <td data-label="Condiciones" className="small">{row.conditions || <span className="muted">sin cargar</span>}</td>
                <td data-label="Compras 12 m" className="num">{row.orders12}</td>
                <td data-label="Última">{day(row.lastDay)}</td>
              </tr>
            ))}</tbody>
          </table></div>
        </>
      )}
    </section>
  );
}

// --- Buscar proveedores nuevos ---

const ZONES = [
  ["caba", "CABA y GBA", -34.6037, -58.3816, "Buenos Aires"],
  ["rosario", "Rosario", -32.9442, -60.6505, "Santa Fe"],
  ["cordoba", "Córdoba", -31.4201, -64.1888, "Córdoba"],
  ["mendoza", "Mendoza", -32.8895, -68.8458, "Mendoza"],
  ["mdq", "Mar del Plata", -38.0055, -57.5426, "Buenos Aires"],
];

async function prospeccion(supabase, body) {
  const { data: { session } = {} } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error("Sin sesión.");
  const response = await fetch("/api/prospeccion", { method: "POST", headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(json.error || `Error ${response.status}`);
  return json;
}

/** Buscar a mano: links a buscadores públicos (la app no lee esas páginas ni usa APIs pagas). */
function ManualSearch({ product, zone }) {
  const links = supplierSearchLinks(product, zone);
  const terms = supplierSearchTerms(product);
  if (!links.length) return <p className="muted small">Escribí un producto o rubro: te armo las búsquedas para hacer a mano en Google, Maps, Mercado Libre y más.</p>;
  return (
    <div className="supplier-manual">
      <strong className="small">Buscar a mano</strong>
      <p className="muted small">Se abren en otra pestaña; la app no lee esas páginas. Lo que te sirva, guardalo como prospecto con «Agregar proveedor» en Proveedores. Probá también: {terms.map((term) => `«${term}»`).join(", ")}.</p>
      <ul className="supplier-manual-links">{links.map((link) => <li key={link.id}><a href={link.url} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} aria-hidden="true" /> {link.label}</a></li>)}</ul>
    </div>
  );
}

export function SupplierSearch({ supabase, data }) {
  const [product, setProduct] = useState("");
  const [zone, setZone] = useState("caba");
  const [sources, setSources] = useState(null);
  const [state, setState] = useState({ busy: false, results: [], error: "", source: "", searched: "" });
  const [saved, setSaved] = useState({});
  const [note, setNote] = useState("");
  useEffect(() => {
    let alive = true;
    (async () => { try { const body = await prospeccion(supabase, { action: "sources" }); if (alive) setSources(body.sources || []); } catch { if (alive) setSources(["OpenStreetMap"]); } })();
    return () => { alive = false; };
  }, [supabase]);
  const known = useMemo(() => new Set(data.book.map((supplier) => supplier.key)), [data.book]);
  const google = Boolean(sources?.includes("Google Maps"));
  const search = async (event) => {
    event?.preventDefault();
    const rubros = supplierSearchTerms(product);
    if (!rubros.length) return;
    const [, zoneName, lat, lon, province] = ZONES.find(([id]) => id === zone) || ZONES[0];
    setState({ busy: true, results: [], error: "", source: "", searched: product.trim() }); setNote("");
    try {
      const body = await prospeccion(supabase, { lat, lon, rubros, radiusKm: 30, zoneName, province, family: "", source: google ? "Google Maps" : "OpenStreetMap" });
      setState({ busy: false, results: body.results || [], error: "", source: body.source || "", searched: product.trim() });
    } catch (failure) { setState({ busy: false, results: [], error: failure.message || String(failure), source: "", searched: product.trim() }); }
  };
  const keep = async (result) => {
    const row = prospectFromResult(result, state.searched);
    if (!row.supplier_key) return;
    setSaved((current) => ({ ...current, [row.supplier_key]: "guardando" }));
    try { await data.save(row); setSaved((current) => ({ ...current, [row.supplier_key]: "ok" })); }
    catch (failure) { setSaved((current) => ({ ...current, [row.supplier_key]: "" })); setNote(failure.message || String(failure)); }
  };
  const askPoli = async () => {
    const question = poliSearchPrompt(product, ZONES.find(([id]) => id === zone)?.[1] || "");
    if (!question) return;
    try { await navigator.clipboard?.writeText(question); } catch { /* sin portapapeles */ }
    window.dispatchEvent(new CustomEvent("poliplast:open-assistant", { detail: { question } }));
    setNote("Le dejé la pregunta escrita a Poli (también quedó copiada): revisala y apretá Enter. Lo que te pase, guardalo acá como prospecto con «Agregar proveedor» en Proveedores.");
  };
  return (
    <section className="panel suppliers">
      <h2>Buscar proveedores nuevos</h2>
      <p className="muted small">Como en Prospección, pero para encontrar quién nos venda: busca fabricantes, distribuidores y proveedores de un producto en la zona. Se guardan como <b>prospectos de proveedor</b>; la app nunca los contacta sola.</p>
      <form className="billing-filters" onSubmit={search}>
        <label className="search"><Search size={15} /><input value={product} onChange={(event) => setProduct(event.target.value)} placeholder="Producto o rubro (ej.: resina poliéster, isocianato)" aria-label="Producto o rubro" /></label>
        <select value={zone} onChange={(event) => setZone(event.target.value)} aria-label="Zona">{ZONES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
        <button type="submit" className="primary" disabled={!product.trim() || state.busy}><MapPin size={16} /> {state.busy ? "Buscando…" : "Buscar en el mapa"}</button>
        <button type="button" className="secondary" disabled={!product.trim()} onClick={askPoli}><Sparkles size={16} /> Buscar con Poli</button>
      </form>
      <ManualSearch product={product} zone={ZONES.find(([id]) => id === zone)?.[1] || ""} />
      <p className="muted small">{sources == null ? "Viendo qué buscadores hay…" : google ? "Busca en Google Maps (comparte el tope diario de búsquedas con Prospección)." : "Busca en OpenStreetMap (gratis; encuentra menos empresas que Google Maps). «Buscar con Poli» usa lo que sabe el asistente."}</p>
      {state.error && <p className="form-notice">No se pudo buscar: {state.error}</p>}
      {!state.busy && state.searched && !state.error && !state.results.length && <p className="muted">No apareció nada en {state.source || "el mapa"}. Probá con otra palabra (ej.: el nombre químico) o con «Buscar con Poli».</p>}
      {state.results.length > 0 && (
        <ul className="purchase-list supplier-results">
          {state.results.slice(0, 40).map((result) => {
            const key = supplierKey(result.company);
            const status = known.has(key) ? "ya" : saved[key];
            return (
              <li key={`${result.company}|${result.address}`} className="supplier-result">
                <div className="purchase-main"><strong>{result.company}</strong><span className="muted small">{[result.rubro, result.address || result.city].filter(Boolean).join(" · ")}</span><span className="small">{[result.phone, result.website].filter(Boolean).join(" · ") || <span className="muted">Sin teléfono ni web en el mapa</span>}{result.rating ? ` · ${String(result.rating).replace(".", ",")} ★ (${result.reviews || 0})` : ""}</span></div>
                <button type="button" className="secondary" disabled={!data.profilesReady || status === "ya" || status === "ok" || status === "guardando"} onClick={() => keep(result)}>{status === "ya" ? "Ya está en la lista" : status === "ok" ? "Guardado" : status === "guardando" ? "Guardando…" : "Guardar como prospecto"}</button>
              </li>
            );
          })}
        </ul>
      )}
      {!data.profilesReady && state.results.length > 0 && <p className="form-notice">Para guardar prospectos falta aplicar la migración de proveedores.</p>}
      {note && <p className="form-notice">{note} <button type="button" className="ghost" onClick={() => setNote("")} aria-label="Cerrar aviso"><X size={14} /></button></p>}
      <p className="muted small"><Copy size={12} /> Antes de contactar a un prospecto, cargá en su ficha qué conviene preguntarle: precio, mínimo, plazo de entrega, forma de pago y flete.</p>
    </section>
  );
}
