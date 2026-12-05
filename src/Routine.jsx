import { useMemo, useState } from "react";
import { DayReview } from "./DayReview.jsx";
import { MAX_ROCKS, chosenRocks, rockCandidates, rockKey, sierraKey } from "./big-rocks.mjs";
import { planSummary, tasksForDay } from "./trello-plan-import.mjs";
import { PERSONAL_PURPOSE_KEY, PURPOSE_KEY, readPurpose, writePurpose } from "./purpose.mjs";
import { BookOpen, CheckCircle2, Circle, ArrowRight, Flame } from "lucide-react";
import {
  WEEKLY_TARGETS, hoursLabel, routineForDate, routineKey, routineProgress, routineStreak, weekDates,
} from "./routine.mjs";

const DAY_LABELS = ["Lun", "Mar", "Mié", "Jue", "Vie"];

// Propósito arriba de la Rutina: el de la empresa (opción 1 del bootcamp) y una línea personal opcional.
// 05/12 (hoja de ruta): también lo ve el resto del equipo. Para ellos el de la empresa es fijo (lo deciden Felipe y David)
// y el personal se guarda en SU espacio de trabajo (personalValue/onPersonalChange, viaja entre sus dispositivos).
// Felipe sigue como antes (en este navegador).
export function Purpose({ personalValue, onPersonalChange = null, canEditCompany = true }) {
  const store = typeof window !== "undefined" ? window.localStorage : null;
  const synced = typeof onPersonalChange === "function";
  const [company, setCompany] = useState(() => readPurpose(store));
  const [localPersonal, setPersonal] = useState(() => readPurpose(store, PERSONAL_PURPOSE_KEY, ""));
  const personal = synced ? String(personalValue || "") : localPersonal;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ company: "", personal: "" });
  const start = () => { setDraft({ company, personal }); setEditing(true); };
  const save = (event) => {
    event.preventDefault();
    if (canEditCompany) setCompany(writePurpose(store, PURPOSE_KEY, draft.company) || readPurpose(null));
    if (synced) onPersonalChange(draft.personal); else setPersonal(writePurpose(store, PERSONAL_PURPOSE_KEY, draft.personal));
    setEditing(false);
  };
  return (
    <div className="routine-purpose" role="region" aria-label="Propósito" style={{ borderLeft: "4px solid var(--brand, #ed1c24)", padding: "8px 12px", margin: "0 0 12px", background: "var(--surface-2, rgba(0,0,0,.03))", borderRadius: 8 }}>
      {editing ? (
        <form onSubmit={save} style={{ display: "grid", gap: 6 }}>
          {canEditCompany ? <label className="small muted">Propósito de Poliplast<input value={draft.company} onChange={(event) => setDraft({ ...draft, company: event.target.value })} maxLength={160} style={{ width: "100%" }} /></label> : <p className="small muted" style={{ margin: 0 }}>Propósito de Poliplast: {company}</p>}
          <label className="small muted">Mi propósito (opcional)<input value={draft.personal} onChange={(event) => setDraft({ ...draft, personal: event.target.value })} maxLength={160} placeholder="Por qué hago lo que hago" style={{ width: "100%" }} /></label>
          <span><button type="submit" className="primary">Guardar</button>{" "}<button type="button" className="ghost" onClick={() => setEditing(false)}>Cancelar</button></span>
        </form>
      ) : (
        <>
          <span className="eyebrow">Para qué trabajamos</span>
          <p style={{ margin: "2px 0", fontWeight: 600 }}>{company}</p>
          {personal && <p className="muted small" style={{ margin: "2px 0" }}>Mío: {personal}</p>}
          <button type="button" className="ghost" onClick={start}>{canEditCompany ? "Editar" : personal ? "Editar el mío" : "Sumar el mío"}</button>
        </>
      )}
    </div>
  );
}

// Las 3 piedras grandes del día y «afilar la sierra» de la semana (los 7 hábitos: primero lo importante).
// 05/12: también la usa el resto del equipo (cada uno con sus tareas y sus marcas). Las lecturas son de Felipe.
export function BigRocks({ date, planChecks, tasks, onToggle, onToggleTask, lecturas = true }) {
  const [pick, setPick] = useState("");
  const chosen = chosenRocks(date, planChecks, tasks);
  const candidates = rockCandidates(date, planChecks, tasks);
  const sierra = planChecks[sierraKey(date)] === true;
  return (
    <section className="panel big-rocks" aria-label="Piedras grandes">
      <h3>Las 3 piedras grandes de hoy</h3>
      <p className="muted small">Lo importante primero. Elegí hasta {MAX_ROCKS} tareas que, si las hacés, hacen que el día valga la pena, aunque no sean las más urgentes.</p>
      {chosen.length === 0 && <p className="muted">Todavía no elegiste ninguna.</p>}
      <ul>
        {chosen.map((task) => (
          <li key={task.id} className={task.done ? "done" : ""}>
            <label><input type="checkbox" checked={Boolean(task.done)} onChange={() => onToggleTask?.(task.id)} /> <span>{task.title}</span></label>{" "}
            <button type="button" className="link-button" onClick={() => onToggle(rockKey(date, task.id), false)}>Quitar</button>
          </li>
        ))}
      </ul>
      {chosen.length < MAX_ROCKS && candidates.length > 0 && (
        <div className="list-toolbar">
          <select value={pick} onChange={(event) => setPick(event.target.value)} aria-label="Elegir una piedra grande">
            <option value="">Elegir de mis tareas pendientes…</option>
            {candidates.map((task) => <option key={task.id} value={task.id}>{task.priority === "Alta" ? "★ " : ""}{task.title}{task.dueDate ? ` · ${task.dueDate}` : ""}</option>)}
          </select>
          <button type="button" className="secondary" disabled={!pick} onClick={() => { onToggle(rockKey(date, pick), true); setPick(""); }}>Sumar</button>
        </div>
      )}
      <div className="routine-block sierra">
        <button type="button" className="task-check" aria-pressed={sierra} aria-label={`${sierra ? "Desmarcar" : "Marcar"} afilar la sierra`} onClick={() => onToggle(sierraKey(date), !sierra)}>
          {sierra ? <CheckCircle2 size={22} /> : <Circle size={22} />}
        </button>
        <div>
          <strong>Afilar la sierra (esta semana)</strong>
          <p className="muted small">Una hora para vos: leer, capacitarte o mejorar tu método. Lo que te hace más efectivo sin que lo pida nadie.</p>
        </div>
      </div>
      {lecturas && <div className="routine-block sierra">
        <span className="task-check" aria-hidden="true"><BookOpen size={22} /></span>
        <div>
          <strong>Para leer: síntesis de 6 libros (Covey como marco)</strong>
          <p className="muted small">Hábitos Atómicos, El Poder de los Hábitos, Céntrate, Esencialismo, Lo Único y Principios, en un solo sistema. Se lee bien en el celular.</p>
          <p className="small" style={{ margin: "4px 0 0" }}>
            <a href="/lecturas/sintesis-6-libros.html" target="_blank" rel="noopener noreferrer">Leer</a>
            {" · "}
            <a href="/lecturas/sintesis-6-libros.pdf" target="_blank" rel="noopener noreferrer">Abrir el PDF</a>
          </p>
        </div>
      </div>}
    </section>
  );
}

export function Routine({ date, planChecks = {}, onToggle, onNavigate, tasks = [], onToggleTask, onImportPlan, plan = [], onPostpone }) {
  const [full, setFull] = useState(true);
  const day = useMemo(() => routineForDate(date), [date]);
  const progress = routineProgress(planChecks, date);
  const streak = routineStreak(planChecks, date);
  const blocks = day.blocks.filter((block) => full || !block.extra);
  const week = weekDates(date);
  return (
    <section className="panel routine">
      <div className="panel-head">
        <div>
          <span className="eyebrow">Hábitos diarios</span>
          <h2>Rutina de hoy</h2>
          <p>
            {day.weekend
              ? "Fin de semana: sin rutina. Descansá."
              : `${full ? hoursLabel(day.totalMinutes) : hoursLabel(day.baseMinutes)} de trabajo enfocado. Los bloques "extra" suman cuando hay tiempo.`}
          </p>
        </div>
        {!day.weekend && (
          <div className="segmented" role="group" aria-label="Tamaño de la rutina">
            <button type="button" className={full ? "selected" : ""} aria-pressed={full} onClick={() => setFull(true)}>Completa · {hoursLabel(day.totalMinutes)}</button>
            <button type="button" className={!full ? "selected" : ""} aria-pressed={!full} onClick={() => setFull(false)}>Base · {hoursLabel(day.baseMinutes)}</button>
          </div>
        )}
      </div>

      <Purpose />

      {!day.weekend && <BigRocks date={date} planChecks={planChecks} tasks={tasks} onToggle={onToggle} onToggleTask={onToggleTask} />}

      {!day.weekend && (
        <>
          <div className="routine-summary">
            <strong>{progress.done} de {progress.total} bloques</strong>
            <span className="muted small">{hoursLabel(progress.minutesDone)} hechas</span>
            {streak > 0 && <span className="routine-streak"><Flame size={14} /> {streak} {streak === 1 ? "día" : "días"} seguidos con la base cumplida</span>}
          </div>
          {day.specials.map((line) => <p key={line} className="form-notice">{line}</p>)}
          <div className="routine-list">
            {blocks.map((block) => {
              const checked = planChecks[routineKey(date, block.id)] === true;
              return (
                <article key={block.id} className={`routine-block${checked ? " done" : ""}${block.extra ? " extra" : ""}`}>
                  <button type="button" className="task-check" aria-pressed={checked} aria-label={`${checked ? "Desmarcar" : "Marcar"} ${block.title}`} onClick={() => onToggle(routineKey(date, block.id), !checked)}>
                    {checked ? <CheckCircle2 size={22} /> : <Circle size={22} />}
                  </button>
                  <div>
                    <strong>{block.start} · {block.title}</strong>
                    <span className="muted small">{block.minutes} min{block.extra ? " · extra" : ""}</span>
                    <p>{block.detail}</p>
                  </div>
                  {block.view && onNavigate && (
                    <button type="button" className="secondary" onClick={() => onNavigate(block.view)}>Ir <ArrowRight size={14} /></button>
                  )}
                </article>
              );
            })}
          </div>
        </>
      )}

      {onImportPlan && (() => {
        const sum = planSummary(plan, tasks);
        return (
          <div className="routine-plan">
            <div>
              <strong>Importar plan de Trello</strong>
              <span className="muted small">{sum.pending === 0 ? "Todas las tarjetas ya están en Tareas." : `${sum.pending} tarjetas para sumar a Tareas.`}</span>
            </div>
            <button type="button" className="primary" disabled={sum.pending === 0} onClick={onImportPlan}>{sum.pending === 0 ? "Importado" : "Importar"}</button>
          </div>
        );
      })()}

      {tasksForDay(tasks, date).length > 0 && (
        <div className="routine-today-tasks">
          <h3>Para hoy desde Trello</h3>
          {tasksForDay(tasks, date).map((task) => (
            <label key={task.id} className={task.done ? "done" : ""}>
              <input type="checkbox" checked={Boolean(task.done)} onChange={() => onToggleTask?.(task.id)} />
              <span>{task.title}</span>
              {task.trelloUrl && <a href={task.trelloUrl} target="_blank" rel="noreferrer">Trello</a>}
            </label>
          ))}
        </div>
      )}

      <DayReview date={date} planChecks={planChecks} tasks={tasks} onPostpone={onPostpone} onToggleTask={onToggleTask} />

      <div className="routine-week" aria-label="Semana">
        {week.map((item, index) => {
          const p = routineProgress(planChecks, item);
          const pct = p.baseTotal ? Math.round((p.baseDone / p.baseTotal) * 100) : 0;
          return (
            <div key={item} className={`routine-day${item === date ? " today" : ""}`}>
              <span>{DAY_LABELS[index]}</span>
              <strong>{pct}%</strong>
            </div>
          );
        })}
      </div>

      <details className="routine-targets">
        <summary><strong>Metas de la semana</strong> <span className="muted small">del Plan Comercial</span></summary>
        <ul>{WEEKLY_TARGETS.map(([label, value]) => <li key={label}><strong>{label}:</strong> {value}</li>)}</ul>
        <p className="muted small">Si la conversión queda por debajo del objetivo, no se bajan las metas: se sube el volumen de contactos.</p>
      </details>
    </section>
  );
}
