import { memo, Suspense, useEffect, useMemo, useState } from "react";
import { arToday } from "./ar-date.mjs";
import { GROUPS, groupCounts, taskGroup } from "./task-groups.mjs";
import { Bot, CheckCircle2, Download, Plus, Search, Upload, X } from "lucide-react";
import { formatDate } from "./utils.mjs";
import { Empty, Fact } from "./ui-primitives";
import { BigRocks, Purpose, Routine } from "./Routine.jsx";
import { MyRoutine } from "./MyRoutine.jsx";
import { setPurpose } from "./my-routine.mjs";
import { DayReview } from "./DayReview.jsx";
import { staleDailyPlanUpdates, trelloJsonSync } from "./trello-json-import.mjs";
import { batchStamps, closedBySystem } from "./day-review.mjs";
import { addDaysToToday, googleCalendarUrl, today, TRELLO_BOARD_URL, useModalEscape } from "./app-shared";
import { TASKS_TABS, visibleTabs } from "./screen-tabs.mjs";
import { Pager, usePaged } from "./Pager.jsx";
import { lazyNamed } from "./lazy-screens.jsx";
// 11/12 (velocidad): el tablero, el calendario y la Mesa de agentes se bajan aparte (antes iban en el arranque de la app
// aunque se abriera Inicio: ~250 kB). Se precargan en segundo plano igual que las pantallas, así que al tocar la
// pestaña ya están.
const TaskBoard = lazyNamed(() => import("./TaskBoard.jsx"), "TaskBoard");
const Calendar = lazyNamed(() => import("./Calendar.jsx"), "Calendar");
const AutomationMatrix = lazyNamed(() => import("./AutomationMatrix.jsx"), "AutomationMatrix", { preload: false });
const AgentDesk = lazyNamed(() => import("./AgentDesk.jsx"), "AgentDesk", { preload: false });
const loadingPart = <p className="muted">Cargando…</p>;

const NO_TASKS = [];

// Mismo patrón que clientsToCsv/salesToCsv (client-csv.mjs, sales-model.mjs):
// punto y coma como separador, BOM para que Excel/Sheets abran los acentos
// bien, y comillas solo cuando el valor las necesita.
function escapeTaskCsvCell(value) {
  const text = String(value ?? "");
  return /[;"\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function tasksToCsv(tasks = []) {
  const columns = [
    ["Acción", "title"], ["Empresa", "company"], ["Vencimiento", "dueDate"],
    ["Prioridad", "priority"], ["Estado", "statusLabel"], ["Por qué / contexto", "trigger"],
  ];
  const lines = [columns.map(([label]) => escapeTaskCsvCell(label)).join(";")];
  for (const task of tasks) {
    const row = { ...task, statusLabel: task.done ? "Completada" : "Pendiente" };
    lines.push(columns.map(([, key]) => escapeTaskCsvCell(row[key])).join(";"));
  }
  return `﻿${lines.join("\r\n")}`;
}

function exportTasksCsv(tasks, filter) {
  const blob = new Blob([tasksToCsv(tasks)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `tareas-${filter}-${today()}.csv`;
  anchor.click();
  URL.revokeObjectURL(url);
}

// Elegir "vencimiento" a mano abriendo el calendario es el paso más lento de
// crear o postergar una tarea. Estos atajos cubren los casos más comunes
// (hoy, mañana, en 3 días, en una semana) en un solo clic.
const DUE_DATE_SHORTCUTS = [
  ["Hoy", 0],
  ["Mañana", 1],
  ["+3 días", 3],
  ["+1 semana", 7],
];

function DueDateShortcuts({ value, onPick }) {
  return (
    <div className="due-date-shortcuts">
      {DUE_DATE_SHORTCUTS.map(([label, days]) => {
        const date = addDaysToToday(days);
        return (
          <button
            type="button"
            key={label}
            className={`due-date-shortcut${value === date ? " selected" : ""}`}
            onClick={() => onPick(date)}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

// El mensaje vacío importa especialmente en "Pendientes": es el estado al
// que un vendedor llega justo después de resolver su última tarea del día.
// Mostrarle "No hay tareas que coincidan con este filtro" ahí lee como un
// error o un callejón sin salida, cuando en realidad es la mejor noticia
// posible (está al día). Distinguimos ese caso de una búsqueda sin
// resultados y del estado realmente vacío (todavía no se creó ninguna tarea).
function taskListEmptyText({ items, filtered, filter, query }) {
  if (filtered.length) return undefined;
  if (query.trim()) return "No hay tareas que coincidan con tu búsqueda.";
  if (!items.length) return "Todavía no hay tareas. Creá la primera acción comercial.";
  if (filter === "pending") return "¡Estás al día! No tenés tareas pendientes.";
  if (filter === "done") return "Todavía no completaste ninguna tarea.";
  return "No hay tareas que coincidan con este filtro.";
}

function TrelloImport({ items, onImportTasks }) {
  const [message, setMessage] = useState("");
  const stale = useMemo(() => staleDailyPlanUpdates(items, arToday()), [items]);
  function closeStale() {
    if (!window.confirm(`Se van a marcar como hechas ${stale.length} tarjetas «Plan del día» de días anteriores. ¿Seguimos?`)) return;
    onImportTasks([], stale);
    setMessage(`Listo: se cerraron ${stale.length} planes del día viejos.`);
  }
  async function onFile(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const { added, updates, changed } = trelloJsonSync(await file.text(), items);
      if (added.length || updates.length) onImportTasks(added, updates);
      const parts = [added.length && `se sumaron ${added.length} tareas nuevas`, changed && `se actualizaron ${changed} que cambiaron en Trello`].filter(Boolean);
      setMessage(parts.length ? `Listo: ${parts.join(" y ")}.` : "No había tarjetas nuevas ni cambios.");
    } catch {
      setMessage("No pude leer ese archivo. Tiene que ser el JSON que exporta Trello.");
    }
  }
  return (
    <>
      <label className="secondary upload-button" title="En Trello: menú del tablero → Imprimir, exportar y compartir → Exportar como JSON">
        <Upload size={16} /> Importar tareas de Trello
        <input type="file" accept=".json,application/json" hidden onChange={onFile} />
      </label>
      {stale.length > 0 && (
        <button type="button" className="secondary" onClick={closeStale} title="Son las tarjetas «Plan del día» de días anteriores: el cron las crea todos los días y ya pasaron">
          Cerrar los {stale.length} planes del día viejos
        </button>
      )}
      {message && <div className="system-message">{message}</div>}
    </>
  );
}

function TasksBase({ items, onToggle, onOpen, onNew, planChecks, onTogglePlan, onNavigate, onImportPlan, onImportTasks, onAddEvent, onPostpone, onUpdateTask, personal = true, plan = [], automations, onAutomationsChange, myRoutine = null, onMyRoutineChange = null, supabase = null, allows, demo = false, isAdmin = false, canAutomations = false, allowsTab = null, board = null }) {
  // 5/12: la tarjeta «Prioridades del CEO» del Inicio abre directo la Mesa (sessionStorage poliplast-open-mesa).
  const openMesa = (() => { try { return window.sessionStorage.getItem("poliplast-open-mesa") === "1"; } catch { return false; } })();
  const [pickedTab, setTab] = useState(openMesa ? "automatizaciones" : "tareas");
  const [autoTab, setAutoTab] = useState(isAdmin ? "mesa" : "ideas");
  // 03/12 (Felipe: «sacá los candados»): Automatizaciones la ven los administradores y Felipe siempre, y a quien se la
  // tilden en «Qué ve» (canAutomations). La Mesa de agentes la filtra la base (cada uno ve los agentes que puede leer).
  const showAutomations = (personal && onAutomationsChange) || isAdmin || canAutomations;
  // 03/12: cada pestaña es un permiso de «Qué ve» (src/screen-tabs.mjs).
  const taskTabs = visibleTabs(TASKS_TABS, allowsTab).filter((item) => item.id !== "automatizaciones" || showAutomations);
  const tab = taskTabs.some((item) => item.id === pickedTab) ? pickedTab : taskTabs[0]?.id || "";
  // 11/12: Tareas arranca en el Tablero (como Trello); la Lista de siempre sigue al lado.
  const [mode, setMode] = useState(() => { try { return window.localStorage.getItem("poliplast-tasks-mode") || "tablero"; } catch { return "tablero"; } });
  const pickMode = (next) => { setMode(next); try { window.localStorage.setItem("poliplast-tasks-mode", next); } catch { /* sin almacenamiento */ } };
  const [filter, setFilter] = useState("pending");
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("all");
  // Revisión 7/12: ordenar y filtrar solo cuando cambian las tareas o el filtro (antes, en cada tecla y cada render).
  const filtered = useMemo(() => {
  const ordered = [...items].sort(
    (a, b) =>
      Number(a.done) - Number(b.done) ||
      (a.dueDate || "").localeCompare(b.dueDate || ""),
  );
  const stamps = batchStamps(items);
  return ordered.filter(
    (task) =>
      // Lo que el sistema cerró solo por vencido no figura como "hecho" (a Juan le aparecían
      // tareas completadas que nunca hizo, 16/10).
      !closedBySystem(task, stamps) &&
      (filter === "all" || (filter === "pending" ? !task.done : task.done)) &&
      (group === "all" || taskGroup(task, today()) === group) &&
      `${task.title || ""} ${task.company || ""} ${task.trigger || ""}`
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  }, [items, filter, group, query]);
  // 07/12 (revisión): «Completadas» y «Todas» pueden ser cientos con meses de historia → de a 50 por página.
  // Las pendientes se siguen viendo todas juntas.
  const paginate = filter !== "pending";
  const paged = usePaged(paginate ? filtered : NO_TASKS, 50, `${filter}|${group}|${query}`);
  const shown = paginate ? paged.rows : filtered;
  const counts = useMemo(() => groupCounts(items, today()), [items]);
  const tabs = (
    <div className="segmented routine-tabs" role="tablist" aria-label="Tareas y rutina">
      {taskTabs.map((item) => <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} className={tab === item.id ? "selected" : ""} onClick={() => setTab(item.id)}>{item.id === "rutina" && !(personal || onMyRoutineChange) ? "Cierre del día" : item.label}</button>)}
    </div>
  );
  if (tab === "rutina") {
    return (
      <div className="content-stack">
        {tabs}
        {/* 05/12 (hoja de ruta): cada uno tiene su Rutina con su propósito y sus 3 piedras grandes; lo de Felipe
            (rutina de bloques, lecturas, plan Trello, Automatizaciones) sigue siendo solo de él. */}
        {!personal && onMyRoutineChange && <section className="panel"><Purpose canEditCompany={false} personalValue={(myRoutine || {}).purpose || ""} onPersonalChange={(text) => onMyRoutineChange(setPurpose(myRoutine || {}, text))} /></section>}
        {!personal && onMyRoutineChange && <BigRocks date={today()} planChecks={planChecks || {}} tasks={items} onToggle={onTogglePlan} onToggleTask={onToggle} lecturas={false} />}
        {!personal && onMyRoutineChange && <MyRoutine date={today()} routine={myRoutine || {}} planChecks={planChecks || {}} onChange={onMyRoutineChange} onTogglePlan={onTogglePlan} />}
        {!personal && <section className="panel"><DayReview date={today()} planChecks={planChecks || {}} tasks={items} onPostpone={onPostpone} onToggleTask={onToggle} includeRoutine={false} /></section>}
        {personal && <Routine date={today()} planChecks={planChecks || {}} onToggle={onTogglePlan} onNavigate={onNavigate} tasks={items} onToggleTask={onToggle} plan={plan} onImportPlan={onImportPlan} onPostpone={onPostpone} />}
      </div>
    );
  }
  if (tab === "automatizaciones" && showAutomations) {
    // 3/12: la Mesa de agentes (administradores) y la matriz de ideas (Felipe) comparten la pestaña. A quien se la
    // tildan ve las dos (las Ideas son de su propio espacio de trabajo).
    const hasMesa = isAdmin || canAutomations;
    const hasIdeas = Boolean(onAutomationsChange) && (personal || (canAutomations && !isAdmin));
    const both = hasMesa && hasIdeas;
    const current = !hasMesa ? "ideas" : !hasIdeas ? "mesa" : autoTab;
    return (
      <div className="content-stack">
        {tabs}
        {both && (
          <div className="segmented" role="tablist" aria-label="Automatizaciones">
            <button type="button" role="tab" aria-selected={current === "mesa"} className={current === "mesa" ? "selected" : ""} onClick={() => setAutoTab("mesa")}>Mesa de agentes</button>
            <button type="button" role="tab" aria-selected={current === "ideas"} className={current === "ideas" ? "selected" : ""} onClick={() => setAutoTab("ideas")}>Ideas</button>
          </div>
        )}
        <Suspense fallback={loadingPart}>{current === "mesa" ? <AgentDesk supabase={supabase} automations={automations || {}} onAutomationsChange={onAutomationsChange} /> : <AutomationMatrix automations={automations || {}} onChange={onAutomationsChange} />}</Suspense>
      </div>
    );
  }
  if (tab !== "tareas" && tab !== "calendario") {
    return <div className="content-stack">{tabs}<p className="muted">No tenés pestañas de Tareas habilitadas. Pedíselo a un administrador.</p></div>;
  }
  if (tab === "calendario") {
    return (
      <div className="content-stack">
        {tabs}
        <Suspense fallback={loadingPart}><Calendar tasks={items} date={today()} onToggleTask={onToggle} onOpenTask={onOpen} onAddEvent={onAddEvent} supabase={supabase} allows={allows} demo={demo} isAdmin={isAdmin} /></Suspense>
      </div>
    );
  }
  const modeSwitch = board ? (
    <div className="segmented kb-mode" role="tablist" aria-label="Cómo ver las tareas">
      <button type="button" role="tab" aria-selected={mode === "tablero"} className={mode === "tablero" ? "selected" : ""} onClick={() => pickMode("tablero")}>Tablero</button>
      <button type="button" role="tab" aria-selected={mode === "lista"} className={mode === "lista" ? "selected" : ""} onClick={() => pickMode("lista")}>Lista</button>
    </div>
  ) : null;
  if (board && mode === "tablero") {
    return (
      <div className="content-stack">
        {tabs}
        {modeSwitch}
        <Suspense fallback={loadingPart}><TaskBoard tasks={items} planChecks={planChecks || {}} onTogglePlan={onTogglePlan} supabase={supabase} {...board} /></Suspense>
      </div>
    );
  }
  return (
    <div className="content-stack">
    {tabs}
    {modeSwitch}
    <section className="panel">
      <div className="panel-head">
        <h2 className="visually-hidden">Tareas comerciales</h2>
        <div className="panel-head-actions">
          {onImportTasks && <TrelloImport items={items} onImportTasks={onImportTasks} />}
          <button className="primary" type="button" onClick={onNew} title="Nueva tarea (n)">
            <Plus size={17} /> Nueva tarea
          </button>
        </div>
      </div>
      <div className="list-toolbar">
        <label className="search">
          <Search size={17} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar tarea…"
          />
        </label>
        <div className="segmented">
          <button
            className={filter === "pending" ? "selected" : ""}
            onClick={() => setFilter("pending")}
          >
            Pendientes
          </button>
          <button
            className={filter === "done" ? "selected" : ""}
            onClick={() => setFilter("done")}
          >
            Completadas
          </button>
          <button
            className={filter === "all" ? "selected" : ""}
            onClick={() => setFilter("all")}
          >
            Todas
          </button>
        </div>
        {/* 1/12 (revisión de UX): el grupo es un filtro con rótulo, no un tercer nivel de pestañas. */}
        <label className="filter-field task-group-filter"><span>Grupo</span>
          <select value={group} onChange={(event) => setGroup(event.target.value)}>
            <option value="all">Todos los grupos</option>
            {GROUPS.map((entry) => <option key={entry.key} value={entry.key}>{entry.label} · {counts[entry.key]}</option>)}
          </select>
        </label>
        {filtered.length > 0 && (
          <button
            className="secondary"
            type="button"
            onClick={() => exportTasksCsv(filtered, filter)}
            title="Exportar a CSV la lista de tareas visible con este filtro"
          >
            <Download size={15} /> Exportar CSV
          </button>
        )}
      </div>
      <TaskList
        items={shown}
        onToggle={onToggle}
        onPriority={onUpdateTask ? (task, priority) => onUpdateTask({ id: task.id, priority }) : null}
        onOpen={onOpen}
        emptyText={taskListEmptyText({ items, filtered, filter, query })}
      />
      {paginate ? <Pager paged={paged} label="tareas" /> : null}
    </section>
    </div>
  );
}

// Memoizado por el mismo motivo que Dashboard: App() re-renderiza seguido
// por estado ajeno a esta vista (sync, otras pantallas) y sus 4 props ya
// llegan estables via useCallback en App.jsx.
export const Tasks = memo(TasksBase);

// 1/12 (Felipe: «que cada uno decida si es alta o baja, simple»): tocar la etiqueta rota Alta → Media → Baja → Alta.
const PRIORITIES = ["Alta", "Media", "Baja"];
export const nextPriority = (current) => PRIORITIES[(PRIORITIES.indexOf(current || "Media") + 1) % PRIORITIES.length];

export function TaskList({
  items,
  onToggle,
  onOpen,
  onPriority = null,
  emptyText = "No hay tareas pendientes.",
}) {
  if (!items.length) return <Empty text={emptyText} />;
  const now = today();
  return items.map((task) => {
    const overdue = !task.done && task.dueDate && task.dueDate < now && task.kind !== "evento";
    return (
      <article className={`task-row ${task.done ? "done" : ""} ${overdue ? "overdue" : ""}`} key={task.id}>
        <button
          className="task-check"
          type="button"
          aria-label={
            task.done
              ? `Marcar ${task.title} como pendiente`
              : `Completar ${task.title}`
          }
          onClick={() => onToggle(task.id)}
        >
          {task.done && <CheckCircle2 size={18} />}
        </button>
        <button
          className="task-main"
          type="button"
          onClick={() => onOpen?.(task.id)}
        >
          <strong>
            {task.kind === "evento" && task.startTime ? `${task.startTime} · ` : ""}{task.title}
            {task.origin && (
              <span className="task-origin-badge" title={`Creada automáticamente por: ${task.origin}`}>
                <Bot size={11} /> {task.origin.replace(/^Automatización /i, "")}
              </span>
            )}
          </strong>
          <span>
            {task.company ? <>{task.company} ·{" "}</> : null}
            <span className={overdue ? "task-due-overdue" : undefined}>
              {overdue ? `Vencida · ${formatDate(task.dueDate)}` : formatDate(task.dueDate)}
            </span>
            {task.trigger ? ` · ${task.trigger}` : ""}
          </span>
        </button>
        {task.trelloUrl && <a className="task-trello" href={task.trelloUrl} target="_blank" rel="noreferrer">Trello</a>}
        {onPriority ? (
          <button
            type="button"
            className={`priority priority-toggle ${(task.priority || "Media").toLowerCase()}`}
            title="Tocá para cambiar la prioridad (Alta → Media → Baja)"
            aria-label={`Prioridad ${task.priority || "Media"} de ${task.title}. Tocá para cambiarla a ${nextPriority(task.priority)}`}
            onClick={() => onPriority(task, nextPriority(task.priority))}
          >
            {task.priority || "Media"}
          </button>
        ) : (
          <span className={`priority ${(task.priority || "Media").toLowerCase()}`}>
            {task.priority || "Media"}
          </span>
        )}
      </article>
    );
  });
}

export function TaskDetail({ task, client, onClose, onToggle, onSave, onOpenClient, onDelete }) {
  useModalEscape(onClose);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(task || {});
  useEffect(() => setDraft(task || {}), [task?.id]);
  if (!task) return null;
  function submit(event) {
    event.preventDefault();
    onSave({ ...draft, title: draft.title.trim() });
    setEditing(false);
  }
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <section className="modal interaction-detail">
        <div className="modal-head">
          <div>
            <span className="eyebrow">
              {task.origin ? `Automatización · ${task.origin.replace(/^Automatización /i, "")}` : "Tarea comercial"}
            </span>
            <h2>{task.title}</h2>
            <p>{task.company || "Sin empresa vinculada"}</p>
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="Cerrar tarea"
            onClick={onClose}
          >
            <X />
          </button>
        </div>
        {editing ? (
          <form onSubmit={submit}>
            <div className="form-grid">
              <label className="span-2">
                Acción
                <input
                  required
                  value={draft.title || ""}
                  onChange={(event) =>
                    setDraft({ ...draft, title: event.target.value })
                  }
                />
              </label>
              <label>
                Vencimiento
                <input
                  required
                  type="date"
                  value={draft.dueDate || ""}
                  onChange={(event) =>
                    setDraft({ ...draft, dueDate: event.target.value })
                  }
                />
                <DueDateShortcuts
                  value={draft.dueDate || ""}
                  onPick={(date) => setDraft({ ...draft, dueDate: date })}
                />
              </label>
              <label>
                Prioridad
                <select
                  value={draft.priority || "Media"}
                  onChange={(event) =>
                    setDraft({ ...draft, priority: event.target.value })
                  }
                >
                  <option>Alta</option>
                  <option>Media</option>
                  <option>Baja</option>
                </select>
              </label>
              <label className="span-2">
                Por qué hay que hacerla
                <input
                  value={draft.trigger || ""}
                  onChange={(event) =>
                    setDraft({ ...draft, trigger: event.target.value })
                  }
                />
              </label>
            </div>
            <div className="modal-actions">
              <button
                className="secondary"
                type="button"
                onClick={() => {
                  setDraft(task);
                  setEditing(false);
                }}
              >
                Cancelar
              </button>
              <button className="primary" type="submit">
                Guardar cambios
              </button>
            </div>
          </form>
        ) : (
          <>
            <div className="conversation-detail-grid">
              <Fact label="Vencimiento" value={formatDate(task.dueDate)} />
              <Fact label="Prioridad" value={task.priority || "Media"} />
              <Fact label="Cadencia" value={task.cadence || "Seguimiento"} />
              <Fact
                label="Estado"
                value={task.done ? "Completada" : "Pendiente"}
              />
            </div>
            {task.trigger && (
              <div className="detail-block">
                <span>Por qué aparece hoy</span>
                <p>{task.trigger}</p>
              </div>
            )}
            <div className="modal-actions">
              <button className="secondary" type="button" onClick={onClose}>
                Cerrar
              </button>
              {client && (
                <button
                  className="secondary"
                  type="button"
                  onClick={() => onOpenClient(client.id)}
                >
                  Ver cliente
                </button>
              )}
              <a
                className="secondary calendar-link"
                href={googleCalendarUrl(task)}
                target="_blank"
                rel="noreferrer"
              >
                Abrir en Google Calendar
              </a>
              {task.origin && (
                <a
                  className="secondary calendar-link"
                  href={TRELLO_BOARD_URL}
                  target="_blank"
                  rel="noreferrer"
                  title="El detalle y el historial de este hallazgo se actualizan en Trello, no acá."
                >
                  Ver en Trello
                </a>
              )}
              <button
                className="secondary"
                type="button"
                onClick={() => setEditing(true)}
              >
                Editar
              </button>
              <button
                className="primary"
                type="button"
                onClick={() => onToggle(task.id)}
              >
                {task.done ? "Marcar pendiente" : "Completar tarea"}
              </button>
              <button
                className="danger-link"
                type="button"
                onClick={() => onDelete(task.id)}
              >
                Eliminar tarea
              </button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

export function TaskForm({ form, setForm, clients, onClose, onSave }) {
  useModalEscape(onClose);
  const field = (name) => ({
    value: form[name] || "",
    onChange: (event) => setForm({ ...form, [name]: event.target.value }),
  });
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <form className="modal interaction-detail" onSubmit={onSave}>
        <div className="modal-head">
          <div>
            <span className="eyebrow">Agenda comercial</span>
            <h2>Nueva tarea</h2>
            <p>Definí una acción concreta, una fecha y por qué debe hacerse.</p>
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="Cerrar tarea"
            onClick={onClose}
          >
            <X />
          </button>
        </div>
        <div className="form-grid">
          <label>
            Cliente
            <select {...field("clientId")}>
              <option value="">Sin cliente vinculado</option>
              {clients.map((client) => (
                <option key={client.id} value={client.id}>
                  {client.company}
                </option>
              ))}
            </select>
          </label>
          {!form.clientId && (
            <label>
              Empresa / referencia
              <input {...field("company")} placeholder="Opcional" />
            </label>
          )}
          <label className="span-2">
            Acción
            <input
              required
              {...field("title")}
              placeholder="Ej. llamar para confirmar consumo mensual"
            />
          </label>
          <label>
            Vencimiento
            <input required type="date" {...field("dueDate")} />
            <DueDateShortcuts
              value={form.dueDate || ""}
              onPick={(date) => setForm({ ...form, dueDate: date })}
            />
          </label>
          <label>
            Prioridad
            <select {...field("priority")}>
              <option>Alta</option>
              <option>Media</option>
              <option>Baja</option>
            </select>
          </label>
          <label className="span-2">
            Por qué hay que hacerla
            <input
              {...field("trigger")}
              placeholder="Ej. pasaron 7 días desde la propuesta"
            />
          </label>
        </div>
        <div className="modal-actions">
          <button className="secondary" type="button" onClick={onClose}>
            Cancelar
          </button>
          <button className="primary" type="submit">
            Crear tarea
          </button>
        </div>
      </form>
    </div>
  );
}
