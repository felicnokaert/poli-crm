import { useMemo, useState } from "react";
import { CalendarPlus, ChevronLeft, ChevronRight, Pencil, X } from "lucide-react";
import { FRIO, TIPOS, dmy, promiseDate } from "./produccion.mjs";
import {
  TURNO_ESTADOS, TURNO_FILTROS, dayLabel, filterTurnos, monthLabel, monthWeeks, shiftMonth, turnoDates, turnoRow, turnosFrom, turnosOn, weekOf,
} from "./mostrador-turnos.mjs";
import { addDays } from "./produccion.mjs";

// Calendario de turnos de Imperpur (11/12). El MISMO componente lo usan Mostrador (Ezequiel: carga el turno y ve si va
// en fecha) y Producción (pestaña «Calendario»: ve lo que viene y abre el trabajo en el tablero). Un turno es un trabajo
// de produccion_ordenes: no hay dos listas. Ezequiel no ve consumos ni costos; las etapas las mueve Producción.
// Todos los componentes son de módulo (nunca uno adentro de otro).
const VISTAS = [["mes", "Mes"], ["semana", "Semana"], ["lista", "Lista"]];

export function TurnoState({ estado }) {
  const info = TURNO_ESTADOS[estado] || TURNO_ESTADOS.sinFecha;
  return <span className={`turno-state is-${info.tone}`}>{info.label}</span>;
}

function TurnoCard({ turno, canEdit, onUpdate, onOpenJob }) {
  const [editing, setEditing] = useState(false);
  const [inicio, setInicio] = useState(turno.start);
  const [fin, setFin] = useState(turno.orden.fecha_prometida || "");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const result = turnoDates({ inicio, fin });
    if (result.error) { setMsg(result.error); return; }
    setBusy(true);
    try { await onUpdate(turno.orden, result.patch); setEditing(false); setMsg(""); }
    catch (failure) { setMsg(`No se guardó: ${failure?.message || failure}`); }
    finally { setBusy(false); }
  };
  const aplicacion = turno.orden.tipo === "aplicacion";
  return (
    <article className={`turno-card tone-${TURNO_ESTADOS[turno.estado]?.tone || "neutral"}`}>
      <header>
        <strong>{turno.titulo}</strong>
        <TurnoState estado={turno.estado} />
      </header>
      <p className="small">{turno.que}{turno.orden.tipo === "carrozado" && turno.orden.frio ? ` · ${turno.orden.frio === "congelado" ? "congelado" : "fresco"}` : ""}</p>
      <p className="small turno-range">{aplicacion ? "Arranca" : "Recibe"} <b>{dmy(turno.start)}</b> → termina <b>{turno.orden.fecha_prometida || turno.orden.estado === "terminado" ? dmy(turno.end) : "sin fecha"}</b></p>
      <p className="muted small">{turno.paso}{turno.atrasoPlan ? ` · con la carga de hoy terminaría el ${dmy(turno.calculada)}` : ""}</p>
      {turno.orden.ejemplo ? <span className="purchasing-chip">ejemplo</span> : null}
      {editing ? (
        <div className="turno-edit">
          <label className="field">{aplicacion ? "Arranca la aplicación" : "Recibe la camioneta"}<input type="date" value={inicio} onChange={(event) => setInicio(event.target.value)} /></label>
          <label className="field">Termina<input type="date" value={fin} onChange={(event) => setFin(event.target.value)} /></label>
          <div className="turno-actions">
            <button type="button" className="primary" disabled={busy} onClick={save}>{busy ? "Guardando…" : "Guardar fechas"}</button>
            <button type="button" className="secondary" onClick={() => { setEditing(false); setMsg(""); }}><X size={14} /> Cancelar</button>
          </div>
        </div>
      ) : (
        <div className="turno-actions">
          {canEdit && turno.estado !== "terminado" && turno.estado !== "cancelado" ? <button type="button" className="secondary" onClick={() => setEditing(true)}><Pencil size={14} /> Cambiar fechas</button> : null}
          {onOpenJob ? <button type="button" className="secondary" onClick={() => onOpenJob(turno.orden)}>Ver en el tablero</button> : null}
        </div>
      )}
      {msg ? <p className="form-warning small" role="alert">{msg}</p> : null}
    </article>
  );
}

function MonthGrid({ ym, turnos, today, selected, onPick }) {
  const weeks = monthWeeks(ym);
  return (
    <div className="turnos-month" role="grid" aria-label={`Turnos de ${monthLabel(ym)}`}>
      <div className="turnos-weekdays" role="row">{["lun", "mar", "mié", "jue", "vie", "sáb", "dom"].map((d) => <span key={d} role="columnheader">{d}</span>)}</div>
      {weeks.map((week) => (
        <div key={week[0]} className="turnos-week" role="row">
          {week.map((day) => {
            const items = turnosOn(turnos, day);
            const outside = day.slice(0, 7) !== ym;
            return (
              <button key={day} type="button" role="gridcell" aria-selected={selected === day} aria-label={`${dayLabel(day)}: ${items.length} trabajo${items.length === 1 ? "" : "s"}`}
                className={`turnos-day${outside ? " is-outside" : ""}${day === today ? " is-today" : ""}${selected === day ? " is-selected" : ""}`} onClick={() => onPick(day)}>
                <span className="turnos-daynum">{Number(day.slice(8, 10))}</span>
                <span className="turnos-chips">
                  {items.slice(0, 3).map((turno) => <span key={turno.id} className={`turnos-chip tone-${TURNO_ESTADOS[turno.estado]?.tone || "neutral"}${turno.start === day ? " is-start" : ""}`}>{String(turno.orden.cliente || "").split(/\s+/)[0]}</span>)}
                  {items.length > 3 ? <span className="turnos-more">+{items.length - 3}</span> : null}
                </span>
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

export function TurnoForm({ config, ordenes = [], today, draft = null, email = "", onSave, onCancel }) {
  const [form, setForm] = useState(() => ({ tipo: "carrozado", cliente: "", cliente_cuit: "", vehiculo: "", preset: "", frio: "fresco", m2: "", espesorMm: "", fecha_ingreso: "", fecha_prometida: "", notas: "", monto: "", origen: "", ...(draft || {}) }));
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const presets = config?.vehiculos || [];
  const aplicacion = form.tipo === "aplicacion";
  const realista = useMemo(() => {
    try {
      return promiseDate(ordenes, config, today, { tipo: form.tipo, tamano: presets.find((preset) => preset.id === form.preset)?.tamano || "mediano", fecha_ingreso: form.fecha_ingreso || today, m2: Number(form.m2) || 0, frio: form.frio });
    } catch { return null; }
  }, [ordenes, config, today, form.tipo, form.preset, form.fecha_ingreso, form.m2, form.frio, presets]);
  const save = async () => {
    const result = turnoRow({ ...form, fecha_calculada: realista?.fecha || "" }, config, { email });
    if (result.error) { setMsg(result.error); return; }
    setBusy(true);
    try { await onSave(result.row); }
    catch (failure) { setMsg(`No se guardó: ${failure?.message || failure}`); setBusy(false); }
  };
  return (
    <section className="panel turno-form" aria-label="Nuevo turno">
      <h3><CalendarPlus size={16} aria-hidden="true" /> Nuevo turno</h3>
      {form.origen ? <p className="muted small">Viene de {form.origen}.</p> : null}
      <div className="turno-form-grid">
        <label className="field">Qué es
          <select value={form.tipo} onChange={(event) => set("tipo", event.target.value)}>{TIPOS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select>
        </label>
        <label className="field">Cliente<input value={form.cliente} onChange={(event) => set("cliente", event.target.value)} /></label>
        {!aplicacion ? (
          <>
            <label className="field">Vehículo
              <input list="turno-vehiculos" value={form.vehiculo} onChange={(event) => { const value = event.target.value; const preset = presets.find((item) => item.label === value); setForm((current) => ({ ...current, vehiculo: value, preset: preset?.id || "" })); }} placeholder="Ej.: Renault Kangoo" />
              <datalist id="turno-vehiculos">{presets.filter((preset) => preset.id !== "otro").map((preset) => <option key={preset.id} value={preset.label} />)}</datalist>
            </label>
            <label className="field">Frío<select value={form.frio} onChange={(event) => set("frio", event.target.value)}>{FRIO.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
          </>
        ) : (
          <>
            <label className="field">m²<input inputMode="decimal" value={form.m2} onChange={(event) => set("m2", event.target.value)} /></label>
            <label className="field">Espesor (mm)<input inputMode="decimal" value={form.espesorMm} onChange={(event) => set("espesorMm", event.target.value)} placeholder="ej. 30" /></label>
          </>
        )}
        <label className="field">{aplicacion ? "Arranca la aplicación" : "Recibe la camioneta"}<input type="date" value={form.fecha_ingreso} onChange={(event) => set("fecha_ingreso", event.target.value)} /></label>
        <label className="field">Termina (lo que le decís al cliente)<input type="date" value={form.fecha_prometida} onChange={(event) => set("fecha_prometida", event.target.value)} /></label>
        <label className="field turno-wide">Nota para el taller<input value={form.notas} onChange={(event) => set("notas", event.target.value)} placeholder="Ej.: lleva puerta lateral, lo trae el chofer" /></label>
      </div>
      {realista?.fecha ? (
        <p className={`small ${form.fecha_prometida && form.fecha_prometida < realista.fecha ? "form-warning" : "muted"}`}>
          Con la carga de hoy del taller terminaría el <b>{dmy(realista.fecha)}</b> (con margen, {dmy(realista.sugerida)}).
          {form.fecha_prometida && form.fecha_prometida < realista.fecha ? " La fecha que pusiste es antes: avisale a Producción o corrila." : ""}
        </p>
      ) : null}
      <div className="turno-actions">
        <button type="button" className="primary" disabled={busy} onClick={save}>{busy ? "Guardando…" : "Guardar turno"}</button>
        <button type="button" className="secondary" onClick={onCancel}><X size={14} /> Cancelar</button>
      </div>
      {msg ? <p className="form-warning small" role="alert">{msg}</p> : null}
      <p className="muted small">El turno aparece igual en Producción, que lo arranca y marca cada etapa; acá ves si va en fecha.</p>
    </section>
  );
}

/**
 * ordenes/plan/config: de Producción. canCreate/canEdit: si puede cargar turnos y cambiar fechas.
 * onCreate(row), onUpdate(orden, patch): devuelven promesa (tiran error si no se guarda). onOpenJob: solo en Producción.
 */
export default function TurnosCalendar({ ordenes = [], plan = [], config, today, canCreate = false, canEdit = false, onCreate = null, onUpdate = null, onOpenJob = null, draft = null, onDraftUsed = null, email = "" }) {
  const [vista, setVista] = useState("mes");
  const [ym, setYm] = useState(today.slice(0, 7));
  const [anchor, setAnchor] = useState(today);
  const [selected, setSelected] = useState(today);
  const [estado, setEstado] = useState("activos");
  const [tipo, setTipo] = useState("");
  const [texto, setTexto] = useState("");
  const [creating, setCreating] = useState(Boolean(draft));
  const [flash, setFlash] = useState("");
  const all = useMemo(() => turnosFrom(ordenes, plan, config, today), [ordenes, plan, config, today]);
  const turnos = useMemo(() => filterTurnos(all, { estado, tipo, texto }), [all, estado, tipo, texto]);
  const counts = useMemo(() => ({ atrasados: all.filter((turno) => turno.estado === "atrasado").length, activos: filterTurnos(all, { estado: "activos" }).length }), [all]);
  const dayItems = turnosOn(turnos, selected);
  const card = (turno) => <TurnoCard key={turno.id} turno={turno} canEdit={canEdit && Boolean(onUpdate)} onUpdate={onUpdate} onOpenJob={onOpenJob} />;

  if (creating && canCreate) {
    return <TurnoForm config={config} ordenes={ordenes} today={today} draft={draft} email={email}
      onSave={async (row) => { await onCreate(row); setCreating(false); onDraftUsed?.(); setFlash(`Turno de ${row.cliente} guardado.`); if (row.fecha_ingreso) { setSelected(row.fecha_ingreso); setYm(row.fecha_ingreso.slice(0, 7)); setAnchor(row.fecha_ingreso); } }}
      onCancel={() => { setCreating(false); onDraftUsed?.(); }} />;
  }
  return (
    <div className="turnos content-stack">
      <div className="turnos-toolbar">
        <div className="segmented" role="tablist" aria-label="Vista del calendario">
          {VISTAS.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={vista === id} className={vista === id ? "selected" : ""} onClick={() => setVista(id)}>{label}</button>)}
        </div>
        {canCreate ? <button type="button" className="primary" onClick={() => { setCreating(true); setFlash(""); }}><CalendarPlus size={15} /> Nuevo turno</button> : null}
      </div>
      <p className="small turnos-summary">{counts.activos} trabajo{counts.activos === 1 ? "" : "s"} en curso o por venir{counts.atrasados ? <> · <b className="turnos-late">{counts.atrasados} atrasado{counts.atrasados === 1 ? "" : "s"}</b></> : null}</p>
      <div className="turnos-filters">
        <label className="field">Mostrar<select value={estado} onChange={(event) => setEstado(event.target.value)}>{TURNO_FILTROS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        <label className="field">Tipo<select value={tipo} onChange={(event) => setTipo(event.target.value)}><option value="">Carrozados y aplicaciones</option>{TIPOS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
        <label className="field">Buscar<input type="search" value={texto} onChange={(event) => setTexto(event.target.value)} placeholder="Cliente o vehículo" /></label>
      </div>
      {flash ? <p className="small" role="status">{flash}</p> : null}
      {vista === "mes" ? (
        <>
          <div className="turnos-nav">
            <button type="button" className="secondary" aria-label="Mes anterior" onClick={() => setYm((current) => shiftMonth(current, -1))}><ChevronLeft size={16} /></button>
            <strong>{monthLabel(ym)}</strong>
            <button type="button" className="secondary" aria-label="Mes siguiente" onClick={() => setYm((current) => shiftMonth(current, 1))}><ChevronRight size={16} /></button>
            <button type="button" className="secondary" onClick={() => { setYm(today.slice(0, 7)); setSelected(today); }}>Hoy</button>
          </div>
          <MonthGrid ym={ym} turnos={turnos} today={today} selected={selected} onPick={setSelected} />
          <h3 className="turnos-dayhead">{dayLabel(selected)}</h3>
          {dayItems.length ? <div className="turnos-cards">{dayItems.map(card)}</div> : <p className="muted small">Ningún trabajo ese día.</p>}
        </>
      ) : null}
      {vista === "semana" ? (
        <>
          <div className="turnos-nav">
            <button type="button" className="secondary" aria-label="Semana anterior" onClick={() => setAnchor((current) => addDays(current, -7))}><ChevronLeft size={16} /></button>
            <strong>Semana del {dmy(weekOf(anchor)[0])}</strong>
            <button type="button" className="secondary" aria-label="Semana siguiente" onClick={() => setAnchor((current) => addDays(current, 7))}><ChevronRight size={16} /></button>
            <button type="button" className="secondary" onClick={() => setAnchor(today)}>Hoy</button>
          </div>
          <div className="turnos-weeklist">
            {weekOf(anchor).map((day) => {
              const items = turnosOn(turnos, day);
              return (
                <section key={day} className={`turnos-weekday${day === today ? " is-today" : ""}`}>
                  <h4>{dayLabel(day)}</h4>
                  {items.length ? items.map((turno) => (
                    <button key={turno.id} type="button" className={`turnos-line tone-${TURNO_ESTADOS[turno.estado]?.tone || "neutral"}`} onClick={() => { setSelected(day); setYm(day.slice(0, 7)); setVista("mes"); }}>
                      <span>{turno.start === day ? (turno.orden.tipo === "aplicacion" ? "Arranca · " : "Entra · ") : turno.end === day ? "Termina · " : ""}{turno.titulo}</span>
                      <span className="muted small">{turno.que}</span>
                    </button>
                  )) : <p className="muted small">—</p>}
                </section>
              );
            })}
          </div>
        </>
      ) : null}
      {vista === "lista" ? (turnos.length ? <div className="turnos-cards">{turnos.map(card)}</div> : <p className="muted small">No hay trabajos con este filtro.</p>) : null}
      <p className="muted small turnos-legend">Verde: en fecha · Ámbar: justo (3 días hábiles o menos) · Rojo: atrasado o el taller no llega · Gris: sin fecha de fin.</p>
    </div>
  );
}
