// Producción (7/12, Felipe: «los carrozados de Imperpur tienen que salir en ~10 días, no en 1 o 2 meses»).
// Tablero por etapas con tope de trabajos en curso, «kit completo» antes de arrancar, fecha prometida calculada por la
// carga real (Plan), políticas ante imprevistos y números. Dos tipos en el mismo tablero: Carrozado y Aplicación de espuma.
// Pensado para cualquier empresa: etapas, tiempos, tope y políticas se editan en «Políticas» (crm_system_status
// 'produccion-config'). Lógica pura: src/produccion.mjs · datos: src/produccion-data.js · base: 20261207_produccion.sql.
// Sin la base (sin sesión o sin la migración) funciona en modo prueba en este navegador con trabajos «ejemplo».
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { arToday } from "./ar-date.mjs";
import { PRODUCCION_TABS, visibleTabs } from "./screen-tabs.mjs";
import { demoStore, loadCosts, onlineStore } from "./produccion-data.js";
import TurnosCalendar from "./TurnosCalendar.jsx";
import { loadDollarRate } from "./profit-data.js";
import {
  DELAY_REASONS, ESTADOS, FRIO, TAMANOS, TIPOS, VEHICLE_PRESETS,
  MATERIALS, computeRecipe, espesorFor, estimatedHours, recipeSkus, withEspesor,
  advance, canStart, clientMessage, daysInStage, dmy, dueTone, estimateAplicacion, jobTitle,
  kitFor, kitStatus, mergeConfig, metrics, ordenRow, presetById, promiseDate, reasonLabel, simulateUrgent,
  stageDays, stageName, stagesFor, stagesOf, startPatch, tamanoLabel, tipoLabel, boardAlerts, planSchedule,
} from "./produccion.mjs";

const TONE_CLASS = { green: "is-ok", amber: "is-bajo", red: "is-critico", neutral: "" };
const TONE_TEXT = { green: "a tiempo", amber: "justo", red: "atrasado", neutral: "sin fecha" };
const fmt = (value, digits = 1) => Number(value || 0).toLocaleString("es-AR", { maximumFractionDigits: digits });

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

function ModeNotice({ mode, missing, onReset }) {
  if (mode === "online") return null;
  return (
    <div className="prod-notice" role="status">
      <strong>{missing ? "Falta aplicar la migración (pedir OK a Felipe)." : "Modo prueba."}</strong>{" "}
      {missing
        ? "Mientras tanto podés probar el módulo con trabajos de ejemplo: lo que cargues queda solo en este navegador."
        : "Sin conexión a la base: lo que cargues queda solo en este navegador. Los trabajos marcados «ejemplo» son inventados."}
      {onReset ? <> <button type="button" className="danger-link" onClick={onReset}>Volver al ejemplo</button></> : null}
    </div>
  );
}

function DueChip({ tone, fecha }) {
  return <span className={`purchasing-chip ${TONE_CLASS[tone] || ""}`} title={TONE_TEXT[tone]}>{fecha ? dmy(fecha) : "sin fecha prometida"}</span>;
}

function JobCard({ orden, config, today, planRow, selected, onOpen }) {
  const tone = dueTone(orden, today, planRow?.fin, config);
  const dias = daysInStage(orden, today, config);
  const estandar = orden.etapa ? stageDays(config, orden, orden.etapa) : 0;
  const kit = kitStatus(orden, config);
  return (
    <button type="button" className={`prod-card tone-${tone}${selected ? " is-selected" : ""}`} onClick={() => onOpen(orden.id)} aria-pressed={selected}>
      <span className="prod-card-title">{orden.numero ? `#${orden.numero} ` : ""}{orden.tipo === "aplicacion" ? `Aplicación ${fmt(orden.m2, 0)} m²` : orden.vehiculo}</span>
      <span className="prod-card-client">{orden.cliente}</span>
      <span className="prod-card-meta">
        {orden.tipo === "carrozado" && orden.frio ? <span className="purchasing-chip">{orden.frio === "congelado" ? "Congelado" : "Fresco"}</span> : null}
        {orden.prioridad === "urgente" ? <span className="purchasing-chip is-critico">Urgente</span> : null}
        {orden.ejemplo ? <span className="purchasing-chip">ejemplo</span> : null}
        {orden.estado === "espera" && !kit.ok ? <span className="purchasing-chip is-bajo">Kit {kit.hechos}/{kit.total}</span> : null}
      </span>
      {orden.estado === "en_curso" ? <span className={`prod-card-days${dias > estandar ? " is-over" : ""}`}>{dias} {dias === 1 ? "día" : "días"} en la etapa (estándar {fmt(estandar)})</span> : null}
      <span className="prod-card-due">Prometido: <DueChip tone={tone} fecha={orden.fecha_prometida} />{planRow?.fin ? <small> · calculado {dmy(planRow.fin)}</small> : null}</span>
    </button>
  );
}

function Board({ ordenes, config, today, plan, tipo, selectedId, onOpen }) {
  const planById = useMemo(() => new Map(plan.map((row) => [row.id, row])), [plan]);
  const mine = ordenes.filter((orden) => (orden.tipo === "aplicacion" ? "aplicacion" : "carrozado") === tipo && (orden.estado === "espera" || orden.estado === "en_curso"));
  const columns = [{ id: "__espera", nombre: "En espera (kit y turno)" }, ...stagesFor(config, tipo)];
  return (
    <div className="prod-board-wrap">
      <div className="prod-board">
        {columns.map((column) => {
          const items = mine.filter((orden) => (column.id === "__espera" ? orden.estado === "espera" : orden.estado === "en_curso" && orden.etapa === column.id));
          return (
            <section key={column.id} className="prod-column" aria-label={column.nombre}>
              <header><span>{column.nombre}</span><b>{items.length}</b></header>
              {column.responsable ? <small className="muted">Responsable: {column.responsable}</small> : null}
              {items.map((orden) => <JobCard key={orden.id} orden={orden} config={config} today={today} planRow={planById.get(orden.id)} selected={selectedId === orden.id} onOpen={onOpen} />)}
              {!items.length ? <p className="muted small prod-empty">—</p> : null}
            </section>
          );
        })}
      </div>
    </div>
  );
}

function KitList({ orden, config, onToggle, busy }) {
  const kit = orden.kit || {};
  return (
    <fieldset className="prod-kit">
      <legend>Kit completo (antes de arrancar)</legend>
      {kitFor(config, orden.tipo).map((item) => (
        <label key={item.id} className="prod-check">
          <input type="checkbox" checked={Boolean(kit[item.id])} disabled={busy || orden.estado !== "espera"} onChange={(event) => onToggle(item.id, event.target.checked)} />
          <span>{item.label}</span>
        </label>
      ))}
    </fieldset>
  );
}

// Receta guardada en el trabajo: se puede corregir cantidades, costos y precio de venta y guardarla.
function JobRecipe({ orden, config, costs, rate, onSave }) {
  const [overrides, setOverrides] = useState(() => ({ cantidades: orden.receta?.cantidades || {}, costos: orden.receta?.costos || {} }));
  const [venta, setVenta] = useState(() => (orden.monto ? String(orden.monto) : ""));
  const [state, setState] = useState("");
  const medidas = orden.medidas || {};
  const recipe = computeRecipe({ ...medidas, puertaLateral: Boolean(medidas.puertaLateral) }, orden.frio || "fresco", withEspesor(config, orden.frio || "fresco", orden.espesor_mm), { costs, rate, overrides, venta, carasPrfv: Number(medidas.carasPrfv) || (orden.tamano === "caja" ? 2 : 1), horas: estimatedHours(config, orden) });
  const save = async () => {
    setState("Guardando…");
    try {
      await onSave({ receta: { ...overrides, resultado: recipe ? { costo: recipe.costo, costoM2: recipe.costoM2, sinCosto: recipe.sinCosto, planchas: recipe.planchas, horas: recipe.horas, at: new Date().toISOString() } : null }, monto: Number(String(venta).replace(",", ".")) || null });
      setState("Receta guardada.");
    } catch (failure) { setState(`No se pudo guardar: ${failure.message || failure}`); }
  };
  return (
    <details className="prod-more">
      <summary>Receta y costo{orden.receta?.resultado?.costo ? ` · ${usd(orden.receta.resultado.costo)}` : ""}</summary>
      {!medidas.confirmadas ? <p className="small"><span className="purchasing-chip is-bajo">medidas a confirmar</span></p> : null}
      <RecipePanel recipe={recipe} overrides={overrides} onChange={setOverrides} />
      <div className="prod-advance-row">
        <label className="prod-field">Precio de venta (USD sin IVA)<input value={venta} onChange={(event) => setVenta(event.target.value)} inputMode="decimal" /></label>
        <button type="button" className="secondary" onClick={save}>Guardar receta</button>
        {state ? <span className="small" role="status">{state}</span> : null}
      </div>
    </details>
  );
}

function JobDetail({ orden, config, today, planRow, eventos, ordenes, isAdmin, canApproveUrgent, who, costs, rate, actions, onClose }) {
  const [reason, setReason] = useState("");
  const [nota, setNota] = useState("");
  const [override, setOverride] = useState("");
  const [needsReason, setNeedsReason] = useState(null);
  const [urgentWhy, setUrgentWhy] = useState("");
  const [cancelWhy, setCancelWhy] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const stages = stagesOf(config, orden);
  const index = stages.findIndex((stage) => stage.id === orden.etapa);
  const next = stages[index + 1];
  const start = canStart(orden, ordenes, config, { isAdmin, motivo: override });
  const lastMotivo = eventos.find((evento) => evento.motivo)?.motivo || "";
  const message = clientMessage(orden, config, { fechaCalculada: planRow?.fin || "", motivo: lastMotivo });
  const run = async (fn, done = "") => {
    setBusy(true); setNote("");
    try { await fn(); if (done) setNote(done); } catch (failure) { setNote(`No se pudo: ${failure.message || failure}`); }
    setBusy(false);
  };
  const doAdvance = () => run(async () => {
    const result = advance(orden, config, { today, quien: who, motivo: reason, nota });
    if (result.error) throw new Error(result.error);
    if (result.needsReason) { setNeedsReason(result); return; }
    await actions.apply(orden, result.patch, result.evento);
    setReason(""); setNota(""); setNeedsReason(null);
  });
  const doStart = () => run(async () => {
    if (!start.ok) throw new Error(start.problemas.join(" "));
    const result = startPatch(orden, config, { quien: who, override: start.override ? override.trim() : null });
    await actions.apply(orden, result.patch, result.evento);
    setOverride("");
  });
  return (
    <section className="panel prod-detail" aria-label="Detalle del trabajo">
      <div className="prod-detail-head">
        <div>
          <h3>{jobTitle(orden)}</h3>
          <p className="muted small">{tipoLabel(orden.tipo)}{orden.tamano ? ` · ${tamanoLabel(orden.tamano)}` : ""}{orden.frio ? ` · ${orden.frio === "congelado" ? "Congelado" : "Fresco"}` : ""}{orden.espesor_mm ? ` · ${orden.espesor_mm} mm` : ""} · {ESTADOS[orden.estado] || orden.estado}{orden.etapa ? `: ${stageName(config, orden.etapa)}` : ""}</p>
        </div>
        <button type="button" className="secondary" onClick={onClose}>Cerrar</button>
      </div>
      <div className="prod-facts">
        <span>Vehículo: <b>{orden.fecha_ingreso ? dmy(orden.fecha_ingreso) : "sin fecha"}</b></span>
        <span>Prometido: <DueChip tone={dueTone(orden, today, planRow?.fin, config)} fecha={orden.fecha_prometida} /></span>
        <span>Calculado con la carga de hoy: <b>{planRow?.fin ? dmy(planRow.fin) : "—"}</b></span>
        {orden.estimacion?.planchas ? <span>Planchas: <b>{orden.estimacion.planchas}</b> de {orden.estimacion.espesorMm} mm (estimado)</span> : null}
        {orden.estimacion?.kg ? <span>Mezcla: <b>{fmt(orden.estimacion.kg, 0)} kg</b> (estimado)</span> : null}
      </div>
      {orden.kit_override ? <p className="small prod-warn">Arrancó sin kit completo: {orden.kit_override.motivo} ({orden.kit_override.por})</p> : null}
      {orden.notas ? <p className="small prod-notes">{orden.notas}</p> : null}

      {orden.estado === "espera" ? (
        <>
          <KitList orden={orden} config={config} busy={busy} onToggle={(id, value) => run(() => actions.apply(orden, { kit: { ...(orden.kit || {}), [id]: value } }, null))} />
          {!start.ok || start.override ? (
            <div className="prod-warn">
              {start.problemas.map((line) => <p key={line} className="small">{line}</p>)}
              {isAdmin ? (
                <label className="prod-field">Excepción de administrador (motivo, obligatorio)
                  <input value={override} onChange={(event) => setOverride(event.target.value)} placeholder="Por qué arranca igual" />
                </label>
              ) : <p className="small muted">Solo un administrador puede arrancarlo así, con el motivo escrito.</p>}
            </div>
          ) : null}
          <div className="prod-actions">
            <button type="button" className="primary" disabled={busy || !start.ok} onClick={doStart}>{start.override ? "Arrancar igual (excepción)" : "Arrancar producción"}</button>
          </div>
        </>
      ) : null}

      {orden.estado === "en_curso" ? (
        <div className="prod-advance">
          {needsReason ? <p className="small prod-warn">Esta etapa llevó {needsReason.dias} días y el estándar es {fmt(needsReason.estandar)}: elegí el motivo de la demora.</p> : null}
          <div className="prod-advance-row">
            <label className="prod-field">Motivo de demora {needsReason ? "(obligatorio)" : "(si hubo)"}
              <select value={reason} onChange={(event) => setReason(event.target.value)}>
                <option value="">—</option>
                {DELAY_REASONS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
              </select>
            </label>
            <label className="prod-field">Nota (quién, qué pasó)
              <input value={nota} onChange={(event) => setNota(event.target.value)} />
            </label>
          </div>
          <div className="prod-actions">
            <button type="button" className="primary" disabled={busy || (needsReason && !reason)} onClick={doAdvance}>{next ? `Pasar a «${next.nombre}»` : "Marcar entregado"}</button>
          </div>
        </div>
      ) : null}

      {orden.tipo === "carrozado" ? <JobRecipe orden={orden} config={config} costs={costs} rate={rate} onSave={(patch) => actions.apply(orden, patch, null)} /> : null}

      {(orden.estado === "espera" || orden.estado === "en_curso") ? (
        <details className="prod-more">
          <summary>Urgente o cancelar</summary>
          {orden.prioridad !== "urgente" ? (
            canApproveUrgent ? (
              <div className="prod-advance-row">
                <label className="prod-field">Marcar urgente (OK de gerencia: motivo)
                  <input value={urgentWhy} onChange={(event) => setUrgentWhy(event.target.value)} placeholder="Antes, mirá en Plan a quién atrasa" />
                </label>
                <button type="button" className="secondary" disabled={busy || urgentWhy.trim().length < 5} onClick={() => run(() => actions.apply(orden, { prioridad: "urgente", urgente_ok: { por: who, motivo: urgentWhy.trim(), at: new Date().toISOString() } }, { orden_id: orden.id, tipo: "urgente", etapa: orden.etapa, quien: who, nota: urgentWhy.trim() }), "Marcado urgente.")}>Marcar urgente</button>
              </div>
            ) : <p className="small muted">Un urgente lo aprueba gerencia (política).</p>
          ) : <p className="small">Urgente{orden.urgente_ok?.por ? ` (aprobó ${orden.urgente_ok.por})` : ""}.</p>}
          <div className="prod-advance-row">
            <label className="prod-field">Cancelar el trabajo (motivo)
              <input value={cancelWhy} onChange={(event) => setCancelWhy(event.target.value)} />
            </label>
            <button type="button" className="danger-link" disabled={busy || cancelWhy.trim().length < 3} onClick={() => run(() => actions.apply(orden, { estado: "cancelado", cancelado_motivo: cancelWhy.trim() }, { orden_id: orden.id, tipo: "cancelado", etapa: orden.etapa, quien: who, nota: cancelWhy.trim() }))}>Cancelar</button>
          </div>
        </details>
      ) : null}

      <div className="prod-message">
        <strong>Mensaje para el cliente</strong>
        <p className="small muted">Con el estado y la fecha reales. Se copia; la app no envía nada.</p>
        <textarea readOnly value={message} rows={4} />
        <button type="button" className="secondary" onClick={async () => setMsg((await copyText(message)) ? "Copiado." : "No se pudo copiar: seleccionalo a mano.")}>Copiar para WhatsApp o mail</button>
        {msg ? <span className="small muted"> {msg}</span> : null}
      </div>

      {eventos.length ? (
        <div className="prod-history">
          <strong>Historial</strong>
          <ul>
            {eventos.slice(0, 20).map((evento) => (
              <li key={evento.id || `${evento.tipo}-${evento.etapa}-${evento.fin || evento.inicio}`} className="small">
                {dmy(evento.fin || evento.inicio || evento.created_at)} · {evento.tipo === "etapa" ? `Terminó ${stageName(config, evento.etapa)}` : evento.tipo === "arranque" ? "Arrancó" : evento.tipo === "urgente" ? "Urgente" : evento.tipo === "cancelado" ? "Cancelado" : evento.tipo === "alta" ? "Alta" : evento.tipo}
                {evento.motivo ? ` · demora: ${reasonLabel(evento.motivo)}` : ""}{evento.nota ? ` · ${evento.nota}` : ""}{evento.quien ? ` (${evento.quien})` : ""}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {note ? <p className="small" role="status">{note}</p> : null}
    </section>
  );
}

const usd = (value) => (value == null ? "—" : `USD ${Number(value).toLocaleString("es-AR", { maximumFractionDigits: 2 })}`);

// Receta de materiales con costo (7/12, Felipe). Cantidades y costos unitarios editables por trabajo; lo vacío vuelve
// al cálculo. `overrides` = { cantidades, costos }; `onChange` recibe los overrides nuevos (sin onChange: solo lectura).
function RecipePanel({ recipe, overrides = {}, onChange = null }) {
  if (!recipe) return <p className="small muted">Cargá largo, ancho y alto para calcular la receta.</p>;
  const setOverride = (group, id) => (event) => onChange?.({ ...overrides, [group]: { ...(overrides[group] || {}), [id]: event.target.value } });
  return (
    <div className="prod-recipe">
      <strong>Receta de materiales (estimada, a confirmar con el taller)</strong>
      <p className="small">
        Paredes {fmt(recipe.areas.paredes)} m² · techo {fmt(recipe.areas.techo)} m² · piso {fmt(recipe.areas.piso)} m² · puertas {fmt(recipe.areas.puertas)} m² · <b>caja {fmt(recipe.total)} m²</b>
      </p>
      <p className="small">
        <b>{recipe.planchas} planchas</b> de {recipe.espesorMm} mm ({fmt(recipe.placaM2)} m² cada una). Acomodo por cara: {recipe.enteras} enteras y {recipe.cortes} cortes · sobran unos {fmt(recipe.retazosM2)} m² de retazos.
      </p>
      <div className="prod-table-wrap">
        <table className="prod-table prod-recipe-table">
          <thead><tr><th scope="col">Material</th><th scope="col">Cantidad</th><th scope="col">USD por unidad</th><th scope="col">Costo</th><th scope="col">De dónde</th></tr></thead>
          <tbody>
            {recipe.items.map((item) => (
              <tr key={item.id} className={item.sinCosto ? "is-missing" : ""}>
                <td>{item.label}</td>
                <td>{onChange ? <input className="prod-num" aria-label={`Cantidad de ${item.label}`} value={overrides.cantidades?.[item.id] ?? ""} placeholder={String(item.calculada)} onChange={setOverride("cantidades", item.id)} inputMode="decimal" /> : fmt(item.cantidad, 2)} <small className="muted">{item.unidad}</small></td>
                <td>{onChange ? <input className="prod-num" aria-label={`Costo de ${item.label}`} value={overrides.costos?.[item.id] ?? ""} placeholder={item.unitario == null ? "cargar" : String(item.unitario)} onChange={setOverride("costos", item.id)} inputMode="decimal" /> : usd(item.unitario)}</td>
                <td>{item.costo == null ? <span className="purchasing-chip is-bajo">sin costo</span> : usd(item.costo)}</td>
                <td className="small muted">{item.fuente}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="prod-recipe-total">
        <span>Costo de materiales: <b>{usd(recipe.costo)}</b></span>
        <span>Por m² de caja: <b>{usd(recipe.costoM2)}</b></span>
        {recipe.horas != null ? <span>Horas de taller estimadas: <b>{fmt(recipe.horas)}</b></span> : null}
        {recipe.venta ? <span>Margen sobre la venta: <b>{usd(recipe.margen)}</b> ({recipe.margenPct} %)</span> : null}
      </div>
      {recipe.sinCosto ? <p className="small prod-warn">Faltan {recipe.sinCosto} costo(s): el total y el margen todavía no son reales. Cargá el SKU del material en Ajustes o el costo a mano.</p> : null}
    </div>
  );
}

const blankForm = () => ({ tipo: "carrozado", cliente: "", cliente_cuit: "", preset: "kangoo", vehiculo: "Renault Kangoo", tamano: "chico", frio: "fresco", equipo_frio: false, largo: "1,8", ancho: "1,2", alto: "1,2", medidasConfirmadas: false, carasPrfv: 1, puertaLateral: false, espesorMm: "", m2: "", fecha_ingreso: "", fecha_prometida: "", motivoPromesa: "", monto: "", notas: "", kit: {}, receta: { cantidades: {}, costos: {} } });

function NewJob({ config, ordenes, today, who, costs, rate, onSave, onCancel = null }) {
  const [form, setForm] = useState(blankForm);
  const [state, setState] = useState({ busy: false, error: "", ok: "" });
  const set = (key) => (event) => { const value = event.target.type === "checkbox" ? event.target.checked : event.target.value; setForm((current) => ({ ...current, [key]: value })); };
  const pickPreset = (event) => {
    const preset = presetById(event.target.value, config);
    setForm((current) => ({ ...current, preset: preset?.id || "", vehiculo: preset && preset.id !== "otro" ? preset.label : "", tamano: preset?.tamano || current.tamano, largo: preset?.largo ? String(preset.largo).replace(".", ",") : "", ancho: preset?.ancho ? String(preset.ancho).replace(".", ",") : "", alto: preset?.alto ? String(preset.alto).replace(".", ",") : "", carasPrfv: preset?.carasPrfv || 1, medidasConfirmadas: false }));
  };
  const estimate = form.tipo === "carrozado"
    ? null
    : estimateAplicacion({ m2: form.m2, espesorMm: form.espesorMm }, config);
  const draft = { tipo: form.tipo, tamano: form.tamano, frio: form.frio, equipo_frio: form.equipo_frio, m2: Number(String(form.m2).replace(",", ".")) || 0, espesor_mm: Number(form.espesorMm) || 0, fecha_ingreso: form.fecha_ingreso || today };
  const recipe = form.tipo === "carrozado"
    ? computeRecipe({ largo: form.largo, ancho: form.ancho, alto: form.alto, puertaLateral: form.puertaLateral }, form.frio, withEspesor(config, form.frio, form.espesorMm), { costs, rate, overrides: form.receta, venta: form.monto, carasPrfv: form.carasPrfv, horas: estimatedHours(config, draft) })
    : null;
  const promise = promiseDate(ordenes, config, today, draft);
  const save = async () => {
    const built = ordenRow({ ...form, receta: { ...form.receta, resultado: recipe }, fecha_calculada: promise?.fecha || "" }, config, { email: who });
    if (built.error) { setState({ busy: false, error: built.error, ok: "" }); return; }
    setState({ busy: true, error: "", ok: "" });
    try {
      await onSave(built.row);
      setForm(blankForm());
      setState({ busy: false, error: "", ok: "Trabajo cargado: quedó «En espera» en el Tablero hasta tener el kit completo." });
    } catch (failure) { setState({ busy: false, error: `No se pudo guardar: ${failure.message || failure}`, ok: "" }); }
  };
  const early = form.fecha_prometida && promise?.fecha && form.fecha_prometida < promise.fecha;
  return (
    <section className="panel prod-form" aria-label="Nuevo trabajo">
      <div className="prod-form-head">
        <h3>Nuevo trabajo</h3>
        {onCancel ? <button type="button" className="secondary" onClick={onCancel}>← Volver al tablero</button> : null}
      </div>
      <div className="prod-grid">
        <label className="prod-field">Tipo
          <select value={form.tipo} onChange={set("tipo")}>{TIPOS.map((tipo) => <option key={tipo.id} value={tipo.id}>{tipo.label}</option>)}</select>
        </label>
        <label className="prod-field">Cliente
          <input value={form.cliente} onChange={set("cliente")} placeholder="Nombre o razón social" />
        </label>
        <label className="prod-field">CUIT (opcional)
          <input value={form.cliente_cuit} onChange={set("cliente_cuit")} inputMode="numeric" />
        </label>
        {form.tipo === "carrozado" ? (
          <>
            <label className="prod-field">Vehículo
              <select value={form.preset} onChange={pickPreset}>{(config.vehiculos || VEHICLE_PRESETS).map((preset) => <option key={preset.id} value={preset.id}>{preset.label}</option>)}</select>
            </label>
            {form.preset === "otro" ? <label className="prod-field">Modelo<input value={form.vehiculo} onChange={set("vehiculo")} /></label> : null}
            <label className="prod-field">Tamaño (para los tiempos)
              <select value={form.tamano} onChange={set("tamano")}>{TAMANOS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select>
            </label>
            <label className="prod-field">Uso
              <select value={form.frio} onChange={set("frio")}>{FRIO.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select>
            </label>
            <label className="prod-check"><input type="checkbox" checked={form.equipo_frio} onChange={set("equipo_frio")} /> <span>Lleva equipo de frío</span></label>
          </>
        ) : (
          <>
            <label className="prod-field">m² a aplicar<input value={form.m2} onChange={set("m2")} inputMode="decimal" /></label>
            <label className="prod-field">Espesor (mm)<input value={form.espesorMm} onChange={set("espesorMm")} inputMode="numeric" /></label>
          </>
        )}
      </div>
      {form.tipo === "carrozado" ? (
        <fieldset className="prod-kit">
          <legend>Medidas internas (m) {form.medidasConfirmadas ? "" : <span className="purchasing-chip is-bajo">a confirmar</span>}</legend>
          <div className="prod-grid">
            <label className="prod-field">Largo<input value={form.largo} onChange={set("largo")} inputMode="decimal" /></label>
            <label className="prod-field">Ancho<input value={form.ancho} onChange={set("ancho")} inputMode="decimal" /></label>
            <label className="prod-field">Alto<input value={form.alto} onChange={set("alto")} inputMode="decimal" /></label>
            <label className="prod-field">Espesor de plancha (mm)<input value={form.espesorMm} onChange={set("espesorMm")} inputMode="numeric" placeholder={String(espesorFor(config, form.frio))} /></label>
          </div>
          <label className="prod-check"><input type="checkbox" checked={form.medidasConfirmadas} onChange={set("medidasConfirmadas")} /> <span>Medidas tomadas o escaneadas (ya no son de referencia)</span></label>
          <label className="prod-check"><input type="checkbox" checked={form.puertaLateral} onChange={set("puertaLateral")} /> <span>Puerta lateral</span></label>
        </fieldset>
      ) : null}
      {form.tipo === "carrozado" ? <RecipePanel recipe={recipe} overrides={form.receta} onChange={(receta) => setForm((current) => ({ ...current, receta }))} /> : null}
      {estimate ? (
        <div className="prod-estimate">
          <strong>Estimado</strong>
          <ul className="small"><li><b>{fmt(estimate.kg, 0)} kg</b> de mezcla (con pérdidas) · {fmt(estimate.diasAplicacion)} día(s) de aplicación por cuadrilla</li></ul>
        </div>
      ) : null}
      <div className="prod-grid">
        <label className="prod-field">Llega el vehículo / la obra está lista
          <input type="date" value={form.fecha_ingreso} onChange={set("fecha_ingreso")} />
        </label>
        <div className="prod-promise">
          <span className="small muted">Fecha realista con la carga de hoy</span>
          <b>{promise ? dmy(promise.fecha) : "—"}</b>
          {promise?.sugerida ? <span className="small">Para prometer (con colchón de {promise.colchon} días): <b>{dmy(promise.sugerida)}</b></span> : null}
          {promise ? <span className="small muted">{promise.enFila} trabajo(s) adelante · {fmt(promise.dias)} días de trabajo</span> : null}
        </div>
        <label className="prod-field">Fecha prometida al cliente
          <input type="date" value={form.fecha_prometida} onChange={set("fecha_prometida")} />
        </label>
      </div>
      {early ? (
        <label className="prod-field prod-warn">Es antes de la fecha realista. ¿Por qué? (si no, corregila)
          <input value={form.motivoPromesa} onChange={set("motivoPromesa")} />
        </label>
      ) : null}
      <fieldset className="prod-kit">
        <legend>Kit completo (se puede completar después)</legend>
        {kitFor(config, form.tipo).map((item) => (
          <label key={item.id} className="prod-check">
            <input type="checkbox" checked={Boolean(form.kit[item.id])} onChange={(event) => setForm((current) => ({ ...current, kit: { ...current.kit, [item.id]: event.target.checked } }))} />
            <span>{item.label}</span>
          </label>
        ))}
      </fieldset>
      <div className="prod-grid">
        <label className="prod-field">Precio de venta (USD sin IVA, opcional)<input value={form.monto} onChange={set("monto")} inputMode="decimal" /></label>
        <label className="prod-field prod-span">Notas<input value={form.notas} onChange={set("notas")} /></label>
      </div>
      {state.error ? <p className="small prod-error" role="alert">{state.error}</p> : null}
      {state.ok ? <p className="small" role="status">{state.ok}</p> : null}
      <div className="prod-actions"><button type="button" className="primary" disabled={state.busy} onClick={save}>{state.busy ? "Guardando…" : "Cargar trabajo"}</button></div>
    </section>
  );
}

function PlanView({ ordenes, config, today, plan }) {
  const [sim, setSim] = useState({ tipo: "carrozado", tamano: "mediano", frio: "fresco", m2: "", espesor: "" });
  const set = (key) => (event) => setSim((current) => ({ ...current, [key]: event.target.value }));
  const job = { tipo: sim.tipo, tamano: sim.tamano, frio: sim.frio, m2: Number(String(sim.m2).replace(",", ".")) || 0, espesor_mm: Number(sim.espesor) || 0 };
  const normal = promiseDate(ordenes, config, today, job);
  const urgent = simulateUrgent(ordenes, config, today, job);
  return (
    <>
      <section className="panel" aria-label="Fila de trabajo">
        <h3>Fila con la carga de hoy</h3>
        <p className="muted small">Calculado con el tope de {config.limiteParalelo} carrozados a la vez ({config.aplicacion?.cuadrillas || 1} cuadrilla de aplicación) y los tiempos estándar de cada etapa. Un trabajo no arranca antes de que llegue el vehículo.</p>
        <div className="prod-table-wrap">
          <table className="prod-table">
            <thead><tr><th scope="col">Trabajo</th><th scope="col">Estado</th><th scope="col">Arranca</th><th scope="col">Sale</th><th scope="col">Prometido</th><th scope="col">Cómo viene</th></tr></thead>
            <tbody>
              {plan.map((row) => {
                const tone = dueTone(row.orden, today, row.fin, config);
                return (
                  <tr key={row.id}>
                    <td>{jobTitle(row.orden)}{row.orden.prioridad === "urgente" ? " · urgente" : ""}</td>
                    <td>{ESTADOS[row.orden.estado]}{row.orden.etapa ? `: ${stageName(config, row.orden.etapa)}` : ""}</td>
                    <td>{dmy(row.inicio)}</td>
                    <td><b>{dmy(row.fin)}</b></td>
                    <td>{row.orden.fecha_prometida ? dmy(row.orden.fecha_prometida) : "—"}</td>
                    <td><span className={`purchasing-chip ${TONE_CLASS[tone]}`}>{row.atraso > 0 ? `${row.atraso} día(s) tarde` : TONE_TEXT[tone]}</span></td>
                  </tr>
                );
              })}
              {!plan.length ? <tr><td colSpan={6} className="muted">No hay trabajos en espera ni en producción.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </section>
      <section className="panel" aria-label="Antes de prometer">
        <h3>Antes de prometer una fecha</h3>
        <div className="prod-grid">
          <label className="prod-field">Tipo<select value={sim.tipo} onChange={set("tipo")}>{TIPOS.map((tipo) => <option key={tipo.id} value={tipo.id}>{tipo.label}</option>)}</select></label>
          {sim.tipo === "carrozado" ? (
            <>
              <label className="prod-field">Tamaño<select value={sim.tamano} onChange={set("tamano")}>{TAMANOS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
              <label className="prod-field">Uso<select value={sim.frio} onChange={set("frio")}>{FRIO.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
            </>
          ) : (
            <>
              <label className="prod-field">m²<input value={sim.m2} onChange={set("m2")} inputMode="decimal" /></label>
              <label className="prod-field">Espesor (mm)<input value={sim.espesor} onChange={set("espesor")} inputMode="numeric" /></label>
            </>
          )}
        </div>
        <div className="prod-sim">
          <div>
            <span className="small muted">Si entra a la fila normal</span>
            <b>{normal ? dmy(normal.fecha) : "—"}</b>
            {normal?.sugerida ? <span className="small">Prometé el <b>{dmy(normal.sugerida)}</b> (con colchón)</span> : null}
          </div>
          <div>
            <span className="small muted">Si entra como urgente (pide OK de gerencia)</span>
            <b>{urgent.fecha ? dmy(urgent.fecha) : "—"}</b>
            {urgent.atrasa.length ? (
              <ul className="small">
                {urgent.atrasa.map((row) => <li key={row.id}>Atrasa {row.dias} día(s) a {jobTitle(row.orden)} ({dmy(row.antes)} → {dmy(row.fin)}){row.orden.fecha_prometida && row.fin > row.orden.fecha_prometida ? " · rompe lo prometido" : ""}</li>)}
              </ul>
            ) : <span className="small">No atrasa a nadie.</span>}
          </div>
        </div>
      </section>
    </>
  );
}

function PolicyEditor({ policy, onChange, onRemove }) {
  return (
    <div className={`prod-policy${policy.activa === false ? " is-off" : ""}`}>
      <label className="prod-field">Si pasa…<input value={policy.si} onChange={(event) => onChange({ ...policy, si: event.target.value })} /></label>
      <label className="prod-field">…hacemos<textarea rows={2} value={policy.hacemos} onChange={(event) => onChange({ ...policy, hacemos: event.target.value })} /></label>
      <div className="prod-actions">
        <label className="prod-check"><input type="checkbox" checked={policy.activa !== false} onChange={(event) => onChange({ ...policy, activa: event.target.checked })} /> <span>Vigente</span></label>
        <button type="button" className="danger-link" onClick={onRemove}>Quitar</button>
      </div>
    </div>
  );
}

const RECIPE_FIELDS = [
  ["espesorMm", "Espesor de plancha (mm)"], ["prfvSolape", "Solape de PRFV (0,1 = 10 %)"], ["adhesivoKgM2", "Adhesivo (kg/m²)"],
  ["resinaKgM2", "Resina del piso (kg/m²)"], ["fibraGm2", "Fibra (g/m² por capa)"], ["capasFibra", "Capas de fibra"],
  ["gelcoatKgM2", "Gelcoat (kg/m²)"], ["separacionListonM", "Separación de listones (m)"], ["burleteM", "Burlete (m por m de borde de puerta)"], ["herrajesPorPuerta", "Herrajes por puerta (juegos)"],
];
const PRESET_FIELDS = [["largo", "Largo"], ["ancho", "Ancho"], ["alto", "Alto"]];

// Receta por tipo de frío, plancha, SKUs de cada material y presets de vehículos (Ajustes de Producción).
function RecipeSettings({ draft, setDraft }) {
  const setRecipe = (frio, key) => (event) => setDraft((current) => ({ ...current, recetas: { ...current.recetas, [frio]: { ...current.recetas[frio], [key]: event.target.value } } }));
  const setObj = (group, key) => (event) => setDraft((current) => ({ ...current, [group]: { ...current[group], [key]: event.target.value } }));
  const setPreset = (id, key) => (event) => setDraft((current) => ({ ...current, vehiculos: current.vehiculos.map((item) => (item.id === id ? { ...item, [key]: event.target.value } : item)) }));
  return (
    <>
      <section className="panel" aria-label="Receta de materiales">
        <h3>Receta de materiales</h3>
        <p className="muted small">Consumos por tipo de frío. Valores de partida <b>a confirmar con el taller</b>.</p>
        <div className="prod-grid">
          <label className="prod-field">Plancha: largo (m)<input value={draft.placa.largo} onChange={setObj("placa", "largo")} inputMode="decimal" /></label>
          <label className="prod-field">Plancha: ancho (m)<input value={draft.placa.ancho} onChange={setObj("placa", "ancho")} inputMode="decimal" /></label>
          <label className="prod-field">Desperdicio (0,1 = 10 %)<input value={draft.desperdicio} onChange={(event) => setDraft((current) => ({ ...current, desperdicio: event.target.value }))} inputMode="decimal" /></label>
          <label className="prod-field">Fenólico: largo (m)<input value={draft.fenolico.largo} onChange={setObj("fenolico", "largo")} inputMode="decimal" /></label>
          <label className="prod-field">Fenólico: ancho (m)<input value={draft.fenolico.ancho} onChange={setObj("fenolico", "ancho")} inputMode="decimal" /></label>
          <label className="prod-field">Dólar para costos en pesos (0 = BNA del día)<input value={draft.tipoCambio} onChange={(event) => setDraft((current) => ({ ...current, tipoCambio: event.target.value }))} inputMode="decimal" /></label>
        </div>
        <div className="prod-table-wrap">
          <table className="prod-table">
            <thead><tr><th scope="col">Consumo</th>{FRIO.map((item) => <th key={item.id} scope="col">{item.label}</th>)}</tr></thead>
            <tbody>
              {RECIPE_FIELDS.map(([key, label]) => (
                <tr key={key}><td>{label}</td>{FRIO.map((item) => <td key={item.id}><input className="prod-num" aria-label={`${label}, ${item.label}`} value={draft.recetas[item.id]?.[key] ?? ""} onChange={setRecipe(item.id, key)} inputMode="decimal" /></td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="panel" aria-label="Costo de cada material">
        <h3>Costo de cada material</h3>
        <p className="muted small">El SKU de cada material sale del costo cargado en la app (compra, Contabilium o a mano). Sin SKU o sin costo, se carga a mano en cada trabajo y queda marcado «sin costo».</p>
        <div className="prod-grid">
          {MATERIALS.map((material) => <label key={material.id} className="prod-field">{material.label} (SKU)<input value={draft.materialSkus[material.id] || ""} onChange={setObj("materialSkus", material.id)} /></label>)}
        </div>
      </section>
      <section className="panel" aria-label="Vehículos">
        <h3>Vehículos (medidas internas de referencia)</h3>
        <p className="muted small">Medidas típicas para arrancar el cálculo; en cada trabajo quedan «a confirmar» hasta medir o escanear.</p>
        <div className="prod-table-wrap">
          <table className="prod-table">
            <thead><tr><th scope="col">Vehículo</th><th scope="col">Tamaño</th>{PRESET_FIELDS.map(([, label]) => <th key={label} scope="col">{label} (m)</th>)}<th scope="col">Caras de PRFV</th></tr></thead>
            <tbody>
              {draft.vehiculos.map((item) => (
                <tr key={item.id}>
                  <td><input aria-label={`Nombre de ${item.label}`} value={item.label} onChange={setPreset(item.id, "label")} /></td>
                  <td><select aria-label={`Tamaño de ${item.label}`} value={item.tamano} onChange={setPreset(item.id, "tamano")}>{TAMANOS.map((size) => <option key={size.id} value={size.id}>{size.label}</option>)}</select></td>
                  {PRESET_FIELDS.map(([key, label]) => <td key={key}><input className="prod-num" aria-label={`${label} de ${item.label}`} value={item[key]} onChange={setPreset(item.id, key)} inputMode="decimal" /></td>)}
                  <td><input className="prod-num" aria-label={`Caras de PRFV de ${item.label}`} value={item.carasPrfv} onChange={setPreset(item.id, "carasPrfv")} inputMode="numeric" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button type="button" className="secondary" onClick={() => setDraft((current) => ({ ...current, vehiculos: [...current.vehiculos, { id: `v-${Date.now()}`, label: "Vehículo nuevo", tamano: "mediano", largo: 0, ancho: 0, alto: 0, carasPrfv: 1 }] }))}>+ Sumar vehículo</button>
      </section>
    </>
  );
}

// 9/12 (Felipe): precios de los presupuestos de obra (Ventas → Presupuestos → Presupuesto de obra). Carrozados: precios
// FINALES con IVA en USD; espuma como servicio: USD sin IVA por m² o m³. Se guardan con «Guardar cambios».
function ObraPriceSettings({ draft, setDraft }) {
  const obra = draft.obra || {};
  const setObra = (key) => (event) => setDraft((current) => ({ ...current, obra: { ...current.obra, [key]: event.target.value } }));
  const setItem = (index, key) => (event) => setDraft((current) => ({ ...current, obra: { ...current.obra, carrozadoLista: current.obra.carrozadoLista.map((item, at) => (at === index ? { ...item, [key]: event.target.value } : item)) } }));
  const setTier = (index, key) => (event) => setDraft((current) => ({ ...current, obra: { ...current.obra, carrozadoLargos: current.obra.carrozadoLargos.map((item, at) => (at === index ? { ...item, [key]: event.target.value } : item)) } }));
  return (
    <section className="panel" aria-label="Precios de los presupuestos de obra">
      <h3>Precios de los presupuestos de obra</h3>
      <p className="muted small">Los usa Ventas → Presupuestos → «Presupuesto de obra». Carrozados: precios <b>finales con IVA</b> en USD (al dólar oficial billete BNA). Espuma: USD <b>sin IVA</b> por m² o por m³. Un valor en 0 queda «a cargar» en cada presupuesto.</p>
      <div className="prod-table-wrap">
        <table className="prod-table">
          <thead><tr><th scope="col">Vehículo (lista)</th><th scope="col">Precio final USD</th><th scope="col">Tamaño (para la fecha)</th></tr></thead>
          <tbody>
            {(obra.carrozadoLista || []).map((item, index) => (
              <tr key={item.id}>
                <td><input aria-label={`Nombre de ${item.label}`} value={item.label} onChange={setItem(index, "label")} /></td>
                <td><input className="prod-num" aria-label={`Precio de ${item.label}`} value={item.precio} onChange={setItem(index, "precio")} inputMode="decimal" /></td>
                <td><select aria-label={`Tamaño de ${item.label}`} value={item.tamano} onChange={setItem(index, "tamano")}>{TAMANOS.map((size) => <option key={size.id} value={size.id}>{size.label}</option>)}</select></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button type="button" className="secondary" onClick={() => setDraft((current) => ({ ...current, obra: { ...current.obra, carrozadoLista: [...(current.obra.carrozadoLista || []), { id: `veh-${Date.now()}`, label: "Vehículo nuevo", precio: 0, tamano: "mediano" }] } }))}>+ Sumar vehículo a la lista</button>
      <div className="prod-table-wrap">
        <table className="prod-table">
          <thead><tr><th scope="col">Sprinter / Transit / Daily / Boxer: largo hasta (m)</th><th scope="col">Precio final USD</th></tr></thead>
          <tbody>
            {(obra.carrozadoLargos || []).map((item, index) => (
              <tr key={index}>
                <td><input className="prod-num" aria-label={`Largo hasta, tramo ${index + 1}`} value={item.hasta} onChange={setTier(index, "hasta")} inputMode="decimal" /></td>
                <td><input className="prod-num" aria-label={`Precio, tramo ${index + 1}`} value={item.precio} onChange={setTier(index, "precio")} inputMode="decimal" /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">El largo se mide del chapón de atrás hasta el final del carrozado. Más largo que el último tramo, u otra caja: regla de tres por largo con esta escala (sale «estimado»).</p>
      <div className="prod-grid">
        <label className="prod-field">Puerta con herraje galvanizado (USD final)<input value={obra.puertaGalvanizado ?? ""} onChange={setObra("puertaGalvanizado")} inputMode="decimal" /></label>
        <label className="prod-field">Puerta con herraje inoxidable (USD final)<input value={obra.puertaInoxidable ?? ""} onChange={setObra("puertaInoxidable")} inputMode="decimal" /></label>
        <label className="prod-field">Otro adicional por congelado (USD final; 0 = no va: se cobra la puerta hermética)<input value={obra.congeladoAdicional ?? ""} onChange={setObra("congeladoAdicional")} inputMode="decimal" /></label>
        <label className="prod-field">Caja fuera de lista: USD final por m² (0 = regla de tres)<input value={obra.cajaPrecioM2 ?? ""} onChange={setObra("cajaPrecioM2")} inputMode="decimal" /></label>
        <label className="prod-field">Espuma: USD por m² sin IVA<input value={obra.espumaPrecioM2 ?? ""} onChange={setObra("espumaPrecioM2")} inputMode="decimal" /></label>
        <label className="prod-field">Espuma: el precio por m² es para (mm)<input value={obra.espumaEspesorBaseMm ?? ""} onChange={setObra("espumaEspesorBaseMm")} inputMode="decimal" /></label>
        <label className="prod-field">Espuma: obras de más de (m²; 0 = a confirmar)<input value={obra.espumaUmbralM2 ?? ""} onChange={setObra("espumaUmbralM2")} inputMode="decimal" /></label>
        <label className="prod-field">Espuma: USD por m² sin IVA en esas obras<input value={obra.espumaPrecioM2Mayor ?? ""} onChange={setObra("espumaPrecioM2Mayor")} inputMode="decimal" /></label>
        <label className="prod-field">Espuma: USD por m³ sin IVA (0 = a cargar)<input value={obra.espumaPrecioM3 ?? ""} onChange={setObra("espumaPrecioM3")} inputMode="decimal" /></label>
        <label className="prod-field">Grupo electrógeno por obra (sin IVA; combustible aparte)<input value={obra.grupoElectrogeno ?? ""} onChange={setObra("grupoElectrogeno")} inputMode="decimal" /></label>
        <label className="prod-field">Moneda del grupo electrógeno<select value={obra.grupoMoneda || "USD"} onChange={setObra("grupoMoneda")}><option value="USD">USD</option><option value="ARS">Pesos</option></select></label>
      </div>
    </section>
  );
}

function PoliciesView({ config, canEdit, onSave }) {
  const [draft, setDraft] = useState(config);
  const [state, setState] = useState("");
  useEffect(() => { setDraft(config); }, [config]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(config);
  const setNum = (key) => (event) => setDraft((current) => ({ ...current, [key]: event.target.value }));
  const setTime = (size, stage) => (event) => setDraft((current) => ({ ...current, tiempos: { ...current.tiempos, [size]: { ...(current.tiempos[size] || {}), [stage]: event.target.value } } }));
  const setStage = (id, key) => (event) => setDraft((current) => ({ ...current, etapas: current.etapas.map((stage) => (stage.id === id ? { ...stage, [key]: event.target.value } : stage)) }));
  const save = async () => {
    setState("Guardando…");
    try {
      const clean = mergeConfig({ ...draft, tiempos: Object.fromEntries(Object.entries(draft.tiempos).map(([size, times]) => [size, Object.fromEntries(Object.entries(times).map(([k, v]) => [k, Number(String(v).replace(",", ".")) || 0]))])) });
      await onSave(clean);
      setState("Guardado.");
    } catch (failure) { setState(`No se pudo guardar: ${failure.message || failure}`); }
  };
  const sizes = [...TAMANOS.map((item) => item.id)];
  return (
    <>
      <section className="panel" aria-label="Políticas">
        <h3>Políticas: «si pasa X, hacemos Y»</h3>
        <p className="muted small">Las reglas de la planta ante imprevistos, escritas de antemano para que no haya que discutirlas cada vez. Propuesta inicial a charlar con el equipo.</p>
        {draft.politicas.map((policy) => (
          <PolicyEditor key={policy.id} policy={policy}
            onChange={(next) => setDraft((current) => ({ ...current, politicas: current.politicas.map((item) => (item.id === policy.id ? next : item)) }))}
            onRemove={() => setDraft((current) => ({ ...current, politicas: current.politicas.filter((item) => item.id !== policy.id) }))} />
        ))}
        <button type="button" className="secondary" onClick={() => setDraft((current) => ({ ...current, politicas: [...current.politicas, { id: `p-${Date.now()}`, si: "", hacemos: "", activa: true }] }))}>+ Sumar política</button>
      </section>
      <section className="panel" aria-label="Tiempos y límites">
        <h3>Tiempos y límites</h3>
        <p className="muted small">Días hábiles de trabajo por etapa (estimados: ajustalos con «Números», que muestra lo que tardó de verdad).</p>
        <div className="prod-grid">
          <label className="prod-field">Tope de carrozados a la vez<input value={draft.limiteParalelo} onChange={setNum("limiteParalelo")} inputMode="numeric" /></label>
          <label className="prod-field">Colchón para prometer (0,3 = 30 %)<input value={draft.colchonPct} onChange={setNum("colchonPct")} inputMode="decimal" /></label>
          <label className="prod-field">Aviso si una etapa se pasa (días)<input value={draft.avisoDemoraDias} onChange={setNum("avisoDemoraDias")} inputMode="numeric" /></label>
          <label className="prod-field">Congelado tarda (factor)<input value={draft.factorCongelado} onChange={setNum("factorCongelado")} inputMode="decimal" /></label>
          <label className="prod-field">Horas de taller por día<input value={draft.horasDia} onChange={setNum("horasDia")} inputMode="decimal" /></label>
          <label className="prod-field">Personas por carrozado<input value={draft.personasPorTrabajo} onChange={setNum("personasPorTrabajo")} inputMode="decimal" /></label>
          <label className="prod-field">Cuadrillas de aplicación<input value={draft.aplicacion.cuadrillas} onChange={(event) => setDraft((current) => ({ ...current, aplicacion: { ...current.aplicacion, cuadrillas: event.target.value } }))} inputMode="numeric" /></label>
          <label className="prod-field">kg por día por cuadrilla<input value={draft.aplicacion.rendimientoKgDia} onChange={(event) => setDraft((current) => ({ ...current, aplicacion: { ...current.aplicacion, rendimientoKgDia: event.target.value } }))} inputMode="numeric" /></label>
        </div>
        <div className="prod-table-wrap">
          <table className="prod-table">
            <thead><tr><th scope="col">Etapa</th><th scope="col">Responsable</th>{sizes.map((size) => <th key={size} scope="col">{tamanoLabel(size)}</th>)}</tr></thead>
            <tbody>
              {stagesFor(draft, "carrozado").map((stage) => (
                <tr key={stage.id}>
                  <td><input aria-label={`Nombre de ${stage.nombre}`} value={stage.nombre} onChange={setStage(stage.id, "nombre")} /></td>
                  <td><input aria-label={`Responsable de ${stage.nombre}`} value={stage.responsable || ""} onChange={setStage(stage.id, "responsable")} /></td>
                  {sizes.map((size) => <td key={size}><input className="prod-num" aria-label={`${stage.nombre}, ${tamanoLabel(size)}`} value={draft.tiempos[size]?.[stage.id] ?? ""} onChange={setTime(size, stage.id)} inputMode="decimal" /></td>)}
                </tr>
              ))}
              {stagesFor(draft, "aplicacion").map((stage) => (
                <tr key={stage.id}>
                  <td><input aria-label={`Nombre de ${stage.nombre}`} value={stage.nombre} onChange={setStage(stage.id, "nombre")} /></td>
                  <td><input aria-label={`Responsable de ${stage.nombre}`} value={stage.responsable || ""} onChange={setStage(stage.id, "responsable")} /></td>
                  <td colSpan={sizes.length}>{stage.id === "aplicacion" ? <span className="small muted">Sale de los kg ÷ kg por día</span> : <input className="prod-num" aria-label={`${stage.nombre}, aplicación`} value={draft.tiempos.aplicacion?.[stage.id] ?? ""} onChange={setTime("aplicacion", stage.id)} inputMode="decimal" />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <RecipeSettings draft={draft} setDraft={setDraft} />
      <ObraPriceSettings draft={draft} setDraft={setDraft} />
      <div className="prod-actions prod-sticky">
        {canEdit ? <button type="button" className="primary" disabled={!dirty} onClick={save}>Guardar cambios</button> : <span className="small muted">Solo un administrador o Gerencia guarda cambios.</span>}
        {dirty ? <button type="button" className="secondary" onClick={() => setDraft(config)}>Descartar</button> : null}
        {state ? <span className="small" role="status">{state}</span> : null}
      </div>
    </>
  );
}

function NumbersView({ ordenes, eventos, config }) {
  const data = metrics(ordenes, eventos, config);
  const max = Math.max(1, ...data.pareto.map((item) => item.count));
  return (
    <>
      <div className="prod-kpis">
        <div className="panel"><span className="small muted">Entregados a tiempo</span><b>{data.aTiempoPct == null ? "—" : `${data.aTiempoPct} %`}</b><small className="muted">{data.conPromesa} con fecha prometida</small></div>
        <div className="panel"><span className="small muted">En producción</span><b>{data.enCurso}</b><small className="muted">tope {config.limiteParalelo}</small></div>
        <div className="panel"><span className="small muted">En espera</span><b>{data.enEspera}</b></div>
        <div className="panel"><span className="small muted">Entregados</span><b>{data.entregados}</b></div>
      </div>
      <section className="panel" aria-label="Días de entrada a salida">
        <h3>Días de entrada a salida (promedio)</h3>
        {data.leadTime.length ? <ul className="small">{data.leadTime.map((item) => <li key={item.key}>{item.key}: <b>{fmt(item.dias)} días hábiles</b> ({item.count})</li>)}</ul> : <p className="muted small">Todavía no hay trabajos entregados.</p>}
      </section>
      <section className="panel" aria-label="Días por etapa">
        <h3>Días por etapa (real)</h3>
        {data.etapas.length ? (
          <div className="prod-table-wrap">
            <table className="prod-table">
              <thead><tr><th scope="col">Etapa</th><th scope="col">Promedio real</th><th scope="col">Veces</th></tr></thead>
              <tbody>{data.etapas.map((item) => <tr key={item.id}><td>{item.nombre}</td><td><b>{fmt(item.promedio)}</b> días</td><td>{item.count}</td></tr>)}</tbody>
            </table>
          </div>
        ) : <p className="muted small">Se llena a medida que los trabajos pasan de etapa.</p>}
      </section>
      <section className="panel" aria-label="Motivos de demora">
        <h3>Motivos de demora (Pareto)</h3>
        <p className="muted small">Atacá primero los de arriba: suelen explicar la mayoría de los atrasos.</p>
        {data.pareto.length ? (
          <ul className="prod-pareto">
            {data.pareto.map((item) => (
              <li key={item.id}>
                <span>{item.label}</span>
                <span className="prod-bar"><i style={{ width: `${Math.round((item.count / max) * 100)}%` }} /></span>
                <b>{item.count}</b><small className="muted">{item.pct} % · acum. {item.acumulado} %</small>
              </li>
            ))}
          </ul>
        ) : <p className="muted small">Todavía no se anotaron demoras.</p>}
      </section>
    </>
  );
}

function Alerts({ alerts }) {
  if (!alerts.length) return null;
  return (
    <ul className="prod-alerts">
      {alerts.map((alert, index) => <li key={`${alert.id || "a"}-${index}`} className={`prod-alert tone-${alert.tone}`}>{alert.text}</li>)}
    </ul>
  );
}

export function Produccion({ supabase = null, email = "", isAdmin = false, canApproveUrgent = false, canEditConfig = false, allowsTab = null }) {
  const today = arToday();
  const tabs = visibleTabs(PRODUCCION_TABS, allowsTab);
  const [tab, setTab] = useState(() => tabs[0]?.id || "tablero");
  const [tipo, setTipo] = useState("carrozado");
  const [selectedId, setSelectedId] = useState("");
  // 9/12 (Felipe): «Nuevo trabajo» ya no es pestaña: es un botón del Tablero que abre el formulario (como «Nuevo presupuesto»).
  const [creating, setCreating] = useState(false);
  const [flash, setFlash] = useState("");
  const [data, setData] = useState({ loading: true, ordenes: [], eventos: [], config: mergeConfig(null), error: "", missing: false });
  const storeRef = useRef(null);
  const [mode, setMode] = useState(supabase ? "online" : "demo");
  if (!storeRef.current || storeRef.current.mode !== mode) storeRef.current = mode === "online" && supabase ? onlineStore(supabase) : demoStore(today);
  const who = String(email || "").split("@")[0] || "yo";

  const load = useCallback(async () => {
    try {
      const result = await storeRef.current.load();
      if (result.missing) {
        setData((current) => ({ ...current, missing: true }));
        setMode("demo");
        return;
      }
      setData((current) => ({ ...current, loading: false, ordenes: result.ordenes, eventos: result.eventos, config: result.config, error: "" }));
    } catch (failure) {
      setData((current) => ({ ...current, loading: false, error: failure.message || String(failure) }));
    }
  }, [mode]);
  useEffect(() => { load(); }, [load]);

  const [costs, setCosts] = useState({});
  const [rate, setRate] = useState(0);
  const skuKey = recipeSkus(data.config).join(",");
  useEffect(() => {
    let alive = true;
    if (mode !== "online" || !supabase) return undefined;
    (async () => {
      try {
        const [found, dollar] = await Promise.all([loadCosts(supabase, skuKey ? skuKey.split(",") : []), loadDollarRate()]);
        if (alive) { setCosts(found); setRate(dollar); }
      } catch { /* sin costos: se cargan a mano */ }
    })();
    return () => { alive = false; };
  }, [mode, supabase, skuKey]);
  const rateUsed = Number(data.config.tipoCambio) > 0 ? Number(data.config.tipoCambio) : rate;
  const plan = useMemo(() => planSchedule(data.ordenes, data.config, today), [data.ordenes, data.config, today]);
  const alerts = useMemo(() => boardAlerts(data.ordenes, data.config, today, plan), [data.ordenes, data.config, today, plan]);
  const selected = data.ordenes.find((orden) => orden.id === selectedId) || null;
  const actions = {
    apply: async (orden, patch, evento) => {
      const saved = await storeRef.current.updateOrden(orden.id, patch);
      const savedEvent = evento ? await storeRef.current.insertEvento(evento) : null;
      setData((current) => ({ ...current, ordenes: current.ordenes.map((item) => (item.id === orden.id ? { ...item, ...(saved || patch) } : item)), eventos: savedEvent ? [savedEvent, ...current.eventos] : current.eventos }));
    },
  };
  const addOrden = async (row) => {
    const saved = await storeRef.current.insertOrden(row);
    const evento = await storeRef.current.insertEvento({ orden_id: saved.id, tipo: "alta", etapa: null, quien: who, nota: row.fecha_prometida ? `Prometido ${dmy(row.fecha_prometida)} (calculado ${dmy(row.fecha_calculada)})` : null });
    setData((current) => ({ ...current, ordenes: [...current.ordenes, saved], eventos: [evento, ...current.eventos] }));
  };
  const saveConfig = async (config) => {
    await storeRef.current.saveConfig(config);
    setData((current) => ({ ...current, config }));
  };
  const resetDemo = mode === "demo" ? () => { storeRef.current.reset?.(); setSelectedId(""); load(); } : null;

  if (data.error) return <section className="panel"><h2>Producción</h2><p className="prod-error">No se pudo leer: {data.error}</p><button type="button" className="secondary" onClick={load}>Reintentar</button></section>;
  const eventosDe = (id) => data.eventos.filter((evento) => evento.orden_id === id);
  return (
    <div className="prod-screen">
      <div className="prod-head">
        <div>
          <p className="muted small">Carrozados y aplicación de espuma: qué hay en cada etapa, qué fecha se puede prometer y por qué se atrasa.</p>
        </div>
        <div className="segmented prod-tabs" role="tablist" aria-label="Producción">
          {tabs.map((item) => <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} className={tab === item.id ? "selected" : ""} onClick={() => { setTab(item.id); setCreating(false); }}>{item.label}</button>)}
        </div>
      </div>
      <ModeNotice mode={mode} missing={data.missing} onReset={resetDemo} />
      {data.loading ? <p className="muted" role="status">Cargando…</p> : null}
      {!data.loading && tab === "tablero" && creating ? (
        <NewJob config={data.config} ordenes={data.ordenes} today={today} who={who} costs={costs} rate={rateUsed}
          onSave={async (row) => { await addOrden(row); setCreating(false); setFlash("Trabajo cargado: quedó «En espera» hasta tener el kit completo."); }}
          onCancel={() => setCreating(false)} />
      ) : null}
      {!data.loading && tab === "tablero" && !creating ? (
        <>
          <Alerts alerts={alerts} />
          <div className="prod-filter">
            {TIPOS.map((item) => <button key={item.id} type="button" className={tipo === item.id ? "secondary is-on" : "secondary"} aria-pressed={tipo === item.id} onClick={() => { setTipo(item.id); setSelectedId(""); }}>{item.label}</button>)}
            <button type="button" className="primary prod-new" onClick={() => { setCreating(true); setFlash(""); setSelectedId(""); }}><Plus size={16} /> Nuevo trabajo</button>
          </div>
          {flash ? <p className="small" role="status">{flash}</p> : null}
          <Board ordenes={data.ordenes} config={data.config} today={today} plan={plan} tipo={tipo} selectedId={selectedId} onOpen={(id) => setSelectedId((current) => (current === id ? "" : id))} />
          {selected ? (
            <JobDetail key={selected.id} orden={selected} config={data.config} today={today} planRow={plan.find((row) => row.id === selected.id)} eventos={eventosDe(selected.id)} ordenes={data.ordenes}
              isAdmin={isAdmin} canApproveUrgent={canApproveUrgent} who={who} costs={costs} rate={rateUsed} actions={actions} onClose={() => setSelectedId("")} />
          ) : <p className="muted small">Tocá una tarjeta para ver el kit, pasarla de etapa o armar el mensaje para el cliente.</p>}
        </>
      ) : null}
      {!data.loading && tab === "calendario" ? (
        <TurnosCalendar ordenes={data.ordenes} plan={plan} config={data.config} today={today} canEdit email={email}
          onUpdate={(orden, patch) => actions.apply(orden, patch, { orden_id: orden.id, tipo: "turno", etapa: orden.etapa || null, quien: who, nota: `Fechas del turno: ${dmy(patch.fecha_ingreso)} → ${patch.fecha_prometida ? dmy(patch.fecha_prometida) : "sin fecha"}` })}
          onOpenJob={(orden) => { setTab("tablero"); setTipo(orden.tipo === "aplicacion" ? "aplicacion" : "carrozado"); setSelectedId(orden.id); setCreating(false); }} />
      ) : null}
      {!data.loading && tab === "plan" ? <PlanView ordenes={data.ordenes} config={data.config} today={today} plan={plan} /> : null}
      {!data.loading && tab === "politicas" ? <PoliciesView config={data.config} canEdit={canEditConfig || mode === "demo"} onSave={saveConfig} /> : null}
      {!data.loading && tab === "numeros" ? <NumbersView ordenes={data.ordenes} eventos={data.eventos} config={data.config} /> : null}
    </div>
  );
}

export default Produccion;
