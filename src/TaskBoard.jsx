// 11/12 (Felipe: «que Tareas sea idéntica a Trello, para mi vida; que me ayude a usarla»). Tablero con listas y
// tarjetas que se arrastran (mouse y dedo), etiquetas, vencimiento, checklist, descripción, comentarios, repetir,
// vínculo a clientes y prospectos, y el empujón del día («Che Felipe, hoy tenés…»). Lógica pura en boards.mjs.
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Archive, Bell, CalendarDays, Check, CheckSquare, ChevronLeft, ChevronRight, Clock, Lock, MessageSquare,
  MoreHorizontal, Plus, Repeat, Search, Tag, Trash2, User, X, AlignLeft, ListChecks, Unlock,
} from "lucide-react";
import {
  addComment, archiveLegacy, boardColumnsOf, boardIdOf, boardView, checklistProgress, dailyNudge, dueState, ensureBoards,
  LABEL_COLORS, legacyCount, listIdOf, liveBoards, moveCard, newCard, nudgeTitle, posForIndex, posventaCards, REPEATS,
  shortDate, toggleCardDone, WORK_BOARD, addDays,
} from "./boards.mjs";
import { arToday } from "./ar-date.mjs";
import { useModalEscape } from "./app-shared";

const uid = () => globalThis.crypto.randomUUID();
const stampNow = () => new Date().toISOString();
const DUE_TEXT = { overdue: "Vencida", today: "Hoy", soon: "", later: "", done: "Hecha" };

function labelStyle(color) {
  return { background: LABEL_COLORS[color] || LABEL_COLORS.gris };
}

// ---------- Arrastrar (mouse y dedo) ----------
// Con mouse arranca al moverse 5 px; con el dedo, al mantener apretado 220 ms (así el dedo puede desplazar la pantalla).
function useCardDrag({ onDrop }) {
  const [drag, setDrag] = useState(null);
  const state = useRef(null);
  const boardRef = useRef(null);

  const target = useCallback((x, y, id) => {
    const el = document.elementFromPoint(x, y);
    const list = el?.closest?.("[data-list-id]");
    if (!list) return null;
    const cards = [...list.querySelectorAll("[data-card-id]")].filter((node) => node.dataset.cardId !== id);
    let index = cards.length;
    for (let i = 0; i < cards.length; i += 1) {
      const box = cards[i].getBoundingClientRect();
      if (y < box.top + box.height / 2) { index = i; break; }
    }
    return { listId: list.dataset.listId, index };
  }, []);

  useEffect(() => {
    if (!drag) return undefined;
    let raf = 0;
    const scroll = () => {
      const s = state.current;
      const board = boardRef.current;
      if (s && board) {
        const box = board.getBoundingClientRect();
        if (s.x > box.right - 60) board.scrollLeft += 14;
        else if (s.x < box.left + 60) board.scrollLeft -= 14;
      }
      raf = requestAnimationFrame(scroll);
    };
    raf = requestAnimationFrame(scroll);
    return () => cancelAnimationFrame(raf);
  }, [drag]);

  // Los movimientos se escuchan en la ventana: la tarjeta que se arrastra deja la lista (se ve el fantasma), así que
  // no puede recibirlos ella.
  const onPointerDown = useCallback((event, card, onTap) => {
    if (event.button !== undefined && event.button !== 0) return;
    if (event.target.closest("button, a, input, textarea, select")) return;
    const box = event.currentTarget.getBoundingClientRect();
    const touch = event.pointerType === "touch";
    const s = { id: card.id, startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY, dx: event.clientX - box.left, dy: event.clientY - box.top, w: box.width, h: box.height, active: false, timer: 0, moved: false };
    state.current = s;
    const start = () => {
      if (state.current !== s || s.active) return;
      s.active = true;
      if (touch && navigator.vibrate) navigator.vibrate(12);
      setDrag({ id: card.id, card, x: s.x, y: s.y, dx: s.dx, dy: s.dy, w: s.w, h: s.h, over: target(s.x, s.y, card.id) });
    };
    const cleanup = () => {
      window.clearTimeout(s.timer);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("touchmove", block);
      if (state.current === s) state.current = null;
    };
    const block = (ev) => { if (s.active) ev.preventDefault(); };
    function move(ev) {
      s.x = ev.clientX; s.y = ev.clientY;
      if (!s.active) {
        if (Math.abs(s.x - s.startX) + Math.abs(s.y - s.startY) > 6) {
          s.moved = true;
          if (touch) { cleanup(); return; } // con el dedo, mover antes de tiempo es desplazar la pantalla
          start();
        }
        return;
      }
      setDrag((current) => (current ? { ...current, x: s.x, y: s.y, over: target(s.x, s.y, s.id) } : current));
    }
    function up(ev) {
      const wasActive = s.active;
      const moved = s.moved;
      cleanup();
      if (!wasActive) { if (!moved) onTap?.(); return; }
      const over = target(ev.clientX, ev.clientY, s.id);
      setDrag(null);
      if (over) onDrop(s.id, over);
    }
    function cancel() { cleanup(); setDrag(null); }
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("touchmove", block, { passive: false });
    if (touch) s.timer = window.setTimeout(start, 220);
  }, [onDrop, target]);

  return { drag, boardRef, onPointerDown };
}

// ---------- Tarjeta (vista en la lista) ----------
const BoardCard = memo(function BoardCard({ card, board, today, clientName, onOpen, onToggle, drag }) {
  const due = dueState(card, today);
  const progress = checklistProgress(card);
  const labels = (card.labels || []).map((id) => board?.labels?.find((item) => item.id === id)).filter(Boolean);
  const dragging = drag.drag?.id === card.id;
  return (
    <article
      className={`kb-card${card.done ? " done" : ""}${dragging ? " placeholder" : ""}`}
      data-card-id={card.id}
      onPointerDown={(event) => drag.onPointerDown(event, card, () => onOpen(card.id))}
      onKeyDown={(event) => { if (event.key === "Enter") onOpen(card.id); }}
      tabIndex={0}
      aria-label={`Tarjeta ${card.title}`}
    >
      {labels.length > 0 && (
        <div className="kb-card-labels">
          {labels.map((item) => <span key={item.id} className="kb-label-pill" style={labelStyle(item.color)} title={item.name}>{item.name}</span>)}
        </div>
      )}
      <div className="kb-card-title">
        <button type="button" className={`kb-check${card.done ? " on" : ""}`} aria-label={card.done ? `Reabrir ${card.title}` : `Completar ${card.title}`} onClick={() => onToggle(card.id)}>
          {card.done && <Check size={12} strokeWidth={3} />}
        </button>
        <span>{card.title}</span>
      </div>
      {(card.dueDate || progress.total || card.description || (card.comments || []).length || card.repeat || clientName || card.private) && (
        <div className="kb-badges">
          {card.dueDate && (
            <span className={`kb-badge due-${due}`} title={`Vence ${card.dueDate}`}>
              <Clock size={12} /> {DUE_TEXT[due] ? `${DUE_TEXT[due]} · ` : ""}{shortDate(card.dueDate)}
            </span>
          )}
          {card.repeat && <span className="kb-badge" title="Se repite"><Repeat size={12} /></span>}
          {card.description && <span className="kb-badge" title="Tiene descripción"><AlignLeft size={12} /></span>}
          {(card.comments || []).length > 0 && <span className="kb-badge" title="Comentarios"><MessageSquare size={12} /> {card.comments.length}</span>}
          {progress.total > 0 && (
            <span className={`kb-badge${progress.done === progress.total ? " complete" : ""}`} title="Checklist">
              <CheckSquare size={12} /> {progress.done}/{progress.total}
            </span>
          )}
          {clientName && <span className="kb-badge kb-client" title="Cliente o prospecto"><User size={12} /> {clientName}</span>}
        </div>
      )}
    </article>
  );
});

// ---------- Agregar tarjeta (al pie de la lista) ----------
function QuickAdd({ onAdd, label = "Añadir una tarjeta" }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const ref = useRef(null);
  useEffect(() => { if (open) ref.current?.focus(); }, [open]);
  if (!open) return <button type="button" className="kb-add" onClick={() => setOpen(true)}><Plus size={15} /> {label}</button>;
  const submit = () => {
    const clean = text.trim();
    if (clean) onAdd(clean);
    setText("");
    ref.current?.focus();
  };
  return (
    <div className="kb-add-form">
      <textarea
        ref={ref}
        rows={2}
        value={text}
        placeholder="Escribí y apretá Enter…"
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); submit(); }
          if (event.key === "Escape") { setOpen(false); setText(""); }
        }}
      />
      <div className="kb-add-actions">
        <button type="button" className="primary" onClick={submit}>Añadir</button>
        <button type="button" className="icon-button" aria-label="Cancelar" onClick={() => { setOpen(false); setText(""); }}><X size={16} /></button>
      </div>
    </div>
  );
}

// ---------- Lista ----------
function BoardList({ list, index, total, board, today, cards, clientsName, onOpen, onToggle, onAdd, onRename, onMoveList, onArchiveList, drag }) {
  const [menu, setMenu] = useState(false);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(list.name);
  useEffect(() => setName(list.name), [list.name]);
  const over = drag.drag?.over?.listId === list.id ? drag.drag.over.index : null;
  const visible = cards.filter((card) => card.id !== drag.drag?.id);
  return (
    <section className={`kb-list${list.role === "done" ? " kb-list-done" : ""}`} data-list-id={list.id} aria-label={`Lista ${list.name}`}>
      <header className="kb-list-head">
        {editing ? (
          <input
            autoFocus
            value={name}
            onChange={(event) => setName(event.target.value)}
            onBlur={() => { setEditing(false); if (name.trim() && name.trim() !== list.name) onRename(name.trim()); }}
            onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); if (event.key === "Escape") { setName(list.name); setEditing(false); } }}
          />
        ) : (
          <h3 onClick={() => setEditing(true)} title="Tocá para cambiar el nombre">{list.name}<span className="kb-count">{cards.length}</span></h3>
        )}
        <div className="kb-menu-wrap">
          <button type="button" className="icon-button" aria-label={`Opciones de la lista ${list.name}`} onClick={() => setMenu((value) => !value)}><MoreHorizontal size={16} /></button>
          {menu && (
            <div className="kb-menu" role="menu" onMouseLeave={() => setMenu(false)}>
              <button type="button" onClick={() => { setMenu(false); setEditing(true); }}>Cambiar nombre</button>
              {index > 0 && <button type="button" onClick={() => { setMenu(false); onMoveList(-1); }}><ChevronLeft size={14} /> Mover a la izquierda</button>}
              {index < total - 1 && <button type="button" onClick={() => { setMenu(false); onMoveList(1); }}><ChevronRight size={14} /> Mover a la derecha</button>}
              {list.role !== "inbox" && list.role !== "done" && <button type="button" onClick={() => { setMenu(false); onArchiveList(); }}><Archive size={14} /> Archivar la lista</button>}
            </div>
          )}
        </div>
      </header>
      <div className="kb-cards">
        {visible.map((card, i) => (
          <div key={card.id}>
            {over === i && <div className="kb-drop" style={{ height: drag.drag.h }} />}
            <BoardCard card={card} board={board} today={today} clientName={clientsName(card)} onOpen={onOpen} onToggle={onToggle} drag={drag} />
          </div>
        ))}
        {over !== null && over >= visible.length && <div className="kb-drop" style={{ height: drag.drag.h }} />}
        {!visible.length && over === null && list.role === "inbox" && <p className="kb-empty">Anotá acá lo que se te cruce. Después lo ordenás.</p>}
      </div>
      <QuickAdd onAdd={onAdd} />
    </section>
  );
}

// ---------- Detalle de la tarjeta ----------
function Section({ icon: Icon, title, children, action }) {
  return (
    <section className="kb-section">
      <h4><Icon size={16} /> {title}{action}</h4>
      {children}
    </section>
  );
}

function PeoplePicker({ clients, prospects, value, onPick }) {
  const [query, setQuery] = useState("");
  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    const rows = [
      ...clients.filter((item) => String(item.company || "").toLowerCase().includes(q)).slice(0, 6).map((item) => ({ kind: "cliente", id: item.id, name: item.company })),
      ...prospects.filter((item) => String(item.name || item.company || "").toLowerCase().includes(q)).slice(0, 4).map((item) => ({ kind: "prospecto", id: item.id, name: item.name || item.company })),
    ];
    return rows;
  }, [clients, prospects, query]);
  return (
    <div className="kb-picker">
      {value && <p className="kb-linked"><User size={14} /> {value} <button type="button" className="danger-link" onClick={() => onPick(null)}>Quitar</button></p>}
      <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar cliente o prospecto…" aria-label="Buscar cliente o prospecto" />
      {results.length > 0 && (
        <ul>
          {results.map((row) => (
            <li key={`${row.kind}-${row.id}`}><button type="button" onClick={() => { onPick(row); setQuery(""); }}>{row.name} <small>{row.kind}</small></button></li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function CardDetail({ card, boards, columns, clients, prospects, onChange, onClose, onDelete, onOpenClient, onOpenProspect, today }) {
  useModalEscape(onClose);
  const board = boards.find((item) => item.id === boardIdOf(card, boards));
  const lists = boardColumnsOf(columns, board?.id);
  const [title, setTitle] = useState(card.title);
  const [desc, setDesc] = useState(card.description || "");
  const [comment, setComment] = useState("");
  const [newItem, setNewItem] = useState("");
  const [showLabels, setShowLabels] = useState(false);
  useEffect(() => { setTitle(card.title); setDesc(card.description || ""); }, [card.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = (patch) => onChange({ ...card, ...patch, updatedAt: stampNow() });
  const progress = checklistProgress(card);
  const client = clients.find((item) => item.id === card.clientId);
  const prospect = prospects.find((item) => item.id === card.prospectId);
  const linked = client?.company || prospect?.name || prospect?.company || (card.company && card.company !== "Sin empresa" ? card.company : "");
  const due = dueState(card, today);
  const move = (boardId, listId) => {
    const targetLists = boardColumnsOf(columns, boardId);
    const toList = listId || targetLists.find((item) => item.role === "inbox")?.id || targetLists[0]?.id;
    onChange(moveCard(card, { boardId, listId: toList, pos: Date.now() }, { boards, columns }));
  };
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={`Tarjeta ${card.title}`} onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="modal kb-detail">
        <div className="kb-detail-head">
          <textarea
            className="kb-detail-title"
            rows={1}
            value={title}
            aria-label="Título de la tarjeta"
            onChange={(event) => setTitle(event.target.value)}
            onBlur={() => { if (title.trim() && title.trim() !== card.title) save({ title: title.trim() }); else setTitle(card.title); }}
            onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); } }}
          />
          <button type="button" className="icon-button" aria-label="Cerrar" onClick={onClose}><X /></button>
        </div>
        <p className="kb-detail-where">
          en el tablero <select value={board?.id || ""} onChange={(event) => move(event.target.value, "")} aria-label="Tablero">{liveBoards(boards).map((item) => <option key={item.id} value={item.id}>{item.private ? "🔒 " : ""}{item.name}</option>)}</select>
          {" "}lista <select value={listIdOf(card, lists)} onChange={(event) => move(board.id, event.target.value)} aria-label="Lista">{lists.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
          {board?.private && <span className="kb-private"><Lock size={12} /> Solo lo ves vos</span>}
        </p>
        <div className="kb-detail-grid">
          <div className="kb-detail-main">
            <div className="kb-detail-row">
              {(card.labels || []).length > 0 && (
                <div>
                  <span className="kb-mini">Etiquetas</span>
                  <div className="kb-card-labels big">
                    {(card.labels || []).map((id) => board?.labels?.find((item) => item.id === id)).filter(Boolean).map((item) => <span key={item.id} className="kb-label-pill" style={labelStyle(item.color)}>{item.name}</span>)}
                  </div>
                </div>
              )}
              <div>
                <span className="kb-mini">Vencimiento</span>
                <div className="kb-due">
                  <label className={`kb-due-done${card.done ? " on" : ""}`}><input type="checkbox" checked={Boolean(card.done)} onChange={() => save(card.done ? { done: false, completedAt: null } : { done: true, completedAt: stampNow() })} /> {card.done ? "Hecha" : "Marcar hecha"}</label>
                  <input type="date" value={card.dueDate || ""} onChange={(event) => save({ dueDate: event.target.value })} aria-label="Fecha de vencimiento" />
                  {due && due !== "later" && due !== "done" && <span className={`kb-badge due-${due}`}>{DUE_TEXT[due] || "Pronto"}</span>}
                </div>
                <div className="kb-due-quick">
                  {[["Hoy", 0], ["Mañana", 1], ["+3 días", 3], ["+1 semana", 7]].map(([text, days]) => <button key={text} type="button" onClick={() => save({ dueDate: addDays(today, days) })}>{text}</button>)}
                  {card.dueDate && <button type="button" onClick={() => save({ dueDate: "" })}>Sin fecha</button>}
                </div>
              </div>
            </div>

            <Section icon={AlignLeft} title="Descripción">
              <textarea
                className="kb-desc"
                rows={desc ? 4 : 2}
                value={desc}
                placeholder="Agregá más detalle: qué hay que hacer, teléfonos, links…"
                onChange={(event) => setDesc(event.target.value)}
                onBlur={() => { if (desc !== (card.description || "")) save({ description: desc }); }}
              />
              {card.trigger && card.trigger !== desc && <p className="kb-trigger">{card.trigger}</p>}
            </Section>

            <Section icon={ListChecks} title="Checklist" action={progress.total ? <span className="kb-progress-text">{Math.round((progress.done / progress.total) * 100)}%</span> : null}>
              {progress.total > 0 && <div className="kb-progress"><i style={{ width: `${(progress.done / progress.total) * 100}%` }} className={progress.done === progress.total ? "complete" : ""} /></div>}
              <ul className="kb-checklist">
                {(card.checklist || []).map((item) => (
                  <li key={item.id} className={item.done ? "done" : ""}>
                    <label>
                      <input type="checkbox" checked={Boolean(item.done)} onChange={() => save({ checklist: card.checklist.map((row) => (row.id === item.id ? { ...row, done: !row.done } : row)) })} />
                      <span>{item.text}</span>
                    </label>
                    <button type="button" className="icon-button" aria-label={`Borrar ${item.text}`} onClick={() => save({ checklist: card.checklist.filter((row) => row.id !== item.id) })}><X size={14} /></button>
                  </li>
                ))}
              </ul>
              <form className="kb-inline-form" onSubmit={(event) => { event.preventDefault(); const text = newItem.trim(); if (!text) return; save({ checklist: [...(card.checklist || []), { id: uid(), text, done: false }] }); setNewItem(""); }}>
                <input value={newItem} onChange={(event) => setNewItem(event.target.value)} placeholder="Añadir un elemento…" aria-label="Nuevo elemento del checklist" />
                <button type="submit" className="secondary">Añadir</button>
              </form>
            </Section>

            <Section icon={MessageSquare} title="Comentarios y actividad">
              <form className="kb-inline-form" onSubmit={(event) => { event.preventDefault(); if (!comment.trim()) return; onChange(addComment(card, comment)); setComment(""); }}>
                <input value={comment} onChange={(event) => setComment(event.target.value)} placeholder="Escribí un comentario: qué te dijo, qué quedó…" aria-label="Nuevo comentario" />
                <button type="submit" className="secondary">Guardar</button>
              </form>
              <ul className="kb-comments">
                {[...(card.comments || [])].reverse().map((item) => (
                  <li key={item.id}>
                    <p>{item.text}</p>
                    <small>{new Date(item.at).toLocaleString("es-AR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</small>
                  </li>
                ))}
                <li className="kb-created"><small>Creada {card.createdAt ? new Date(card.createdAt).toLocaleDateString("es-AR") : ""}{card.origin ? ` · ${card.origin}` : card.source === "posventa" ? " · automática de posventa" : ""}</small></li>
              </ul>
            </Section>
          </div>

          <aside className="kb-detail-side">
            <span className="kb-mini">Añadir a la tarjeta</span>
            <button type="button" className="kb-side-btn" onClick={() => setShowLabels((value) => !value)}><Tag size={15} /> Etiquetas</button>
            {showLabels && (
              <div className="kb-label-picker">
                {(board?.labels || []).map((item) => {
                  const on = (card.labels || []).includes(item.id);
                  return (
                    <button key={item.id} type="button" className={`kb-label-option${on ? " on" : ""}`} style={labelStyle(item.color)} onClick={() => save({ labels: on ? card.labels.filter((id) => id !== item.id) : [...(card.labels || []), item.id] })}>
                      {item.name} {on && <Check size={13} />}
                    </button>
                  );
                })}
              </div>
            )}
            <label className="kb-side-field"><span><Repeat size={14} /> Repetir</span>
              <select value={card.repeat || ""} onChange={(event) => save({ repeat: event.target.value, dueDate: card.dueDate || (event.target.value ? today : "") })}>
                {REPEATS.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
              </select>
            </label>
            <label className="kb-side-field"><span>Prioridad</span>
              <select value={card.priority || "Media"} onChange={(event) => save({ priority: event.target.value })}>
                <option>Alta</option><option>Media</option><option>Baja</option>
              </select>
            </label>
            {!board?.private && (
              <>
                <span className="kb-mini">Cliente o prospecto</span>
                <PeoplePicker
                  clients={clients}
                  prospects={prospects}
                  value={linked}
                  onPick={(row) => save(row ? (row.kind === "cliente" ? { clientId: row.id, prospectId: "", company: row.name } : { prospectId: row.id, clientId: "", company: row.name }) : { clientId: "", prospectId: "", company: "" })}
                />
                {client && onOpenClient && <button type="button" className="kb-side-btn" onClick={() => onOpenClient(client.id)}><User size={15} /> Abrir la ficha</button>}
                {prospect && onOpenProspect && <button type="button" className="kb-side-btn" onClick={() => onOpenProspect(prospect.id)}><User size={15} /> Ver en Prospección</button>}
              </>
            )}
            <span className="kb-mini">Acciones</span>
            <button type="button" className="kb-side-btn" onClick={() => { save({ archived: true, archivedAt: stampNow() }); onClose(); }}><Archive size={15} /> Archivar</button>
            <button type="button" className="kb-side-btn danger" onClick={async () => { if (await onDelete(card.id)) onClose(); }}><Trash2 size={15} /> Eliminar</button>
          </aside>
        </div>
      </section>
    </div>
  );
}

// ---------- «Che Felipe» ----------
function Nudge({ nudge, name, onOpen, onToHoy, hoyListName, onDismiss }) {
  const [open, setOpen] = useState(true);
  return (
    <section className={`kb-nudge${nudge.calm ? " calm" : ""}`} aria-label="Lo de hoy">
      <div className="kb-nudge-head">
        <Bell size={18} />
        <p><strong>{nudgeTitle(nudge, name)}</strong></p>
        <div className="kb-nudge-actions">
          {nudge.items.length > 0 && <button type="button" className="secondary" onClick={() => setOpen((value) => !value)}>{open ? "Ocultar" : "Ver"}</button>}
          {onToHoy && <button type="button" className="primary" onClick={onToHoy}>Pasar lo de hoy a «{hoyListName}»</button>}
          <button type="button" className="icon-button" aria-label="Listo por hoy" title="Listo por hoy" onClick={onDismiss}><X size={16} /></button>
        </div>
      </div>
      {open && nudge.items.length > 0 && (
        <ul>
          {nudge.items.map(({ task, why }) => (
            <li key={task.id}><button type="button" onClick={() => onOpen(task.id)}>{task.title}</button> <small>{why}</small></li>
          ))}
          {nudge.more > 0 && <li><small>y {nudge.more} más</small></li>}
        </ul>
      )}
    </section>
  );
}

// ---------- Tablero completo ----------
export function TaskBoard({ tasks = [], boards = [], columns = [], clients = [], prospects = [], setData, onDeleteTask, onOpenClient, onOpenProspect, supabase = null, email = "", name = "", planChecks = {}, onTogglePlan }) {
  const today = arToday();
  const [boardId, setBoardId] = useState(() => { try { return window.localStorage.getItem("poliplast-board") || WORK_BOARD; } catch { return WORK_BOARD; } });
  const [openId, setOpenId] = useState(null);
  const [filter, setFilter] = useState({ query: "", label: "", due: "" });
  const [boardMenu, setBoardMenu] = useState(false);
  const live = liveBoards(boards);
  const current = live.find((item) => item.id === boardId) || live[0] || null;

  // Los tableros de fábrica (Trabajo y Personal) la primera vez.
  useEffect(() => {
    if (!boards.length) setData((state) => ensureBoards(state));
  }, [boards.length, setData]);
  useEffect(() => { try { if (current) window.localStorage.setItem("poliplast-board", current.id); } catch { /* sin almacenamiento */ } }, [current]);

  const update = useCallback((fn) => setData((state) => fn(state)), [setData]);
  const saveCard = useCallback((card) => update((state) => {
    const exists = (state.tasks || []).some((item) => item.id === card.id);
    return { ...state, tasks: exists ? state.tasks.map((item) => (item.id === card.id ? card : item)) : [...(state.tasks || []), card] };
  }), [update]);
  const toggle = useCallback((id) => update((state) => {
    const task = (state.tasks || []).find((item) => item.id === id);
    if (!task) return state;
    // Igual que App.toggleTask: lo repetido nace de nuevo (boards.mjs toggleCardDone).
    return { ...state, tasks: toggleCardDoneSafe(state, id) };
  }), [update]);

  // Posventa automática: pedidos entregados o despachados del vendedor en los últimos 10 días.
  const posventaRan = useRef(false);
  useEffect(() => {
    const work = boards.find((item) => item.id === WORK_BOARD);
    if (posventaRan.current || !supabase || !email || !work || work.rules?.posventa === false || !columns.length) return;
    posventaRan.current = true;
    (async () => {
      try {
        const { data, error } = await supabase.from("entregas_pedidos")
          .select("id,codigo,n_remito,cliente,cuit,telefono,estado,estado_desde,fecha_entrega,fecha_despacho")
          .eq("vendedor_email", email).in("estado", ["entregado", "despachado"]).gte("estado_desde", `${addDays(today, -12)}T00:00:00Z`).limit(200);
        if (error || !data?.length) return;
        update((state) => {
          const cards = posventaCards(data, { tasks: state.tasks || [], deletedIds: state.deletedRecordIds?.tasks || [], clients: state.clients || [], today, columns: state.boardColumns || [] });
          return cards.length ? { ...state, tasks: [...(state.tasks || []), ...cards] } : state;
        });
      } catch { /* sin Entregas: no pasa nada */ }
    })();
  }, [boards, columns.length, email, supabase, today, update]);

  const clientsById = useMemo(() => new Map(clients.map((item) => [item.id, item])), [clients]);
  const prospectsById = useMemo(() => new Map(prospects.map((item) => [item.id, item])), [prospects]);
  const clientsName = useCallback((card) => clientsById.get(card.clientId)?.company || prospectsById.get(card.prospectId)?.name || "", [clientsById, prospectsById]);
  const view = useMemo(() => (current ? boardView({ boards, columns, tasks, boardId: current.id, today, filter, clientsById }) : null), [boards, columns, tasks, current, today, filter, clientsById]);
  const nudge = useMemo(() => dailyNudge({ tasks: tasks.filter((task) => boardIdOf(task, boards) === current?.id), boards, columns, today }), [tasks, boards, columns, today, current]);
  const nudgeKey = `tablero-nudge:${today}:${current?.id || ""}`;
  const legacy = useMemo(() => (current?.id === WORK_BOARD ? legacyCount(tasks) : 0), [tasks, current]);

  const onDrop = useCallback((id, over) => {
    update((state) => {
      const task = (state.tasks || []).find((item) => item.id === id);
      const column = (state.boardColumns || []).find((item) => item.id === over.listId);
      if (!task || !column) return state;
      const vista = boardView({ boards: state.boards, columns: state.boardColumns, tasks: state.tasks, boardId: column.boardId, today, clientsById: null });
      const cards = vista.lists.find((item) => item.column.id === column.id)?.cards || [];
      const pos = posForIndex(cards, over.index, id);
      const moved = moveCard(task, { boardId: column.boardId, listId: column.id, pos }, { boards: state.boards, columns: state.boardColumns });
      return { ...state, tasks: state.tasks.map((item) => (item.id === id ? moved : item)) };
    });
  }, [today, update]);
  const drag = useCardDrag({ onDrop });

  const addCard = (list, title, cards) => {
    saveCard(newCard({ title, boardId: current.id, listId: list.id, cards, boards, columns, extra: { company: "" } }));
  };
  const saveColumn = (column) => update((state) => ({ ...state, boardColumns: (state.boardColumns || []).map((item) => (item.id === column.id ? { ...column, updatedAt: stampNow() } : item)) }));
  const moveList = (index, delta) => {
    const lists = view.lists.map((item) => item.column);
    const other = lists[index + delta];
    const mine = lists[index];
    if (!other) return;
    const stamp = stampNow();
    update((state) => ({ ...state, boardColumns: state.boardColumns.map((item) => (item.id === mine.id ? { ...item, order: other.order, updatedAt: stamp } : item.id === other.id ? { ...item, order: mine.order, updatedAt: stamp } : item)) }));
  };
  const addList = (listName) => {
    const stamp = stampNow();
    const lists = view.lists.map((item) => item.column);
    const done = lists.find((item) => item.role === "done");
    const order = done ? (done.order || lists.length) - 0.5 : lists.length + 1;
    update((state) => ({ ...state, boardColumns: [...(state.boardColumns || []), { id: uid(), boardId: current.id, name: listName, order, role: "", createdAt: stamp, updatedAt: stamp }] }));
  };
  const addBoard = () => {
    const boardName = window.prompt("Nombre del tablero nuevo (por ejemplo «Proyectos», «Casa», «Viaje»):");
    if (!boardName?.trim()) return;
    const isPrivate = window.confirm("¿Es un tablero personal? (Aceptar = personal: no se vincula a clientes y nunca va al asistente)");
    const stamp = stampNow();
    const id = uid();
    const lists = [["Anotado", "inbox"], ["Para hacer", ""], ["Haciendo", ""], ["Hecho", "done"]].map(([listName, role], i) => ({ id: uid(), boardId: id, name: listName, order: i + 1, role, createdAt: stamp, updatedAt: stamp }));
    const colors = ["verde", "amarillo", "naranja", "rojo", "violeta", "azul"];
    update((state) => ({
      ...state,
      boards: [...(state.boards || []), { id, name: boardName.trim().slice(0, 60), private: isPrivate, order: (state.boards || []).length + 1, color: "#7c3aed", labels: colors.map((color) => ({ id: `${id}-${color}`, color, name: "" })), rules: {}, createdAt: stamp, updatedAt: stamp }],
      boardColumns: [...(state.boardColumns || []), ...lists],
    }));
    setBoardId(id);
  };
  const saveBoard = (patch) => update((state) => ({ ...state, boards: state.boards.map((item) => (item.id === current.id ? { ...item, ...patch, updatedAt: stampNow() } : item)) }));
  const toHoy = () => {
    const hoy = view.lists.find((item) => /^hoy$/i.test(item.column.name));
    if (!hoy) return;
    const ids = new Set(nudge.items.filter(({ task }) => ["overdue", "today"].includes(dueState(task, today))).map(({ task }) => task.id));
    update((state) => ({ ...state, tasks: state.tasks.map((task, i) => (ids.has(task.id) ? moveCard(task, { boardId: current.id, listId: hoy.column.id, pos: Date.now() + i }, { boards: state.boards, columns: state.boardColumns }) : task)) }));
  };
  const startFresh = () => {
    if (!window.confirm(`Se van a archivar las ${legacy} tareas viejas que no están en ningún tablero (las importadas de Trello y las de antes). No se borra nada: quedan archivadas. ¿Seguimos?`)) return;
    update((state) => ({ ...state, tasks: archiveLegacy(state.tasks || []).tasks }));
  };

  if (!current || !view) return <p className="muted">Armando tus tableros…</p>;
  const openCard = tasks.find((item) => item.id === openId);
  const hoyList = view.lists.find((item) => /^hoy$/i.test(item.column.name));
  const showNudge = !planChecks[nudgeKey];
  const canToHoy = hoyList && nudge.items.some(({ task }) => ["overdue", "today"].includes(dueState(task, today)) && listIdOf(task, view.lists.map((item) => item.column)) !== hoyList.column.id);

  return (
    <div className="kb-wrap" style={{ "--kb-board": current.color || "#2563eb" }}>
      <div className="kb-boardbar">
        <div className="kb-board-tabs" role="tablist" aria-label="Tableros">
          {live.map((item) => (
            <button key={item.id} type="button" role="tab" aria-selected={item.id === current.id} className={item.id === current.id ? "selected" : ""} onClick={() => setBoardId(item.id)} style={{ "--kb-dot": item.color }}>
              <i />{item.private && <Lock size={12} />} {item.name}
            </button>
          ))}
          <button type="button" className="kb-board-new" onClick={addBoard}><Plus size={14} /> Tablero</button>
        </div>
        <div className="kb-filters">
          <label className="search"><Search size={15} /><input value={filter.query} onChange={(event) => setFilter({ ...filter, query: event.target.value })} placeholder="Buscar tarjetas…" aria-label="Buscar tarjetas" /></label>
          <select value={filter.label} onChange={(event) => setFilter({ ...filter, label: event.target.value })} aria-label="Filtrar por etiqueta">
            <option value="">Todas las etiquetas</option>
            {(current.labels || []).filter((item) => item.name).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
          <select value={filter.due} onChange={(event) => setFilter({ ...filter, due: event.target.value })} aria-label="Filtrar por vencimiento">
            <option value="">Cualquier fecha</option>
            <option value="vencidas">Vencidas</option>
            <option value="hoy">Para hoy (y vencidas)</option>
            <option value="semana">Próximos 3 días</option>
            <option value="sinfecha">Sin fecha</option>
          </select>
          <div className="kb-menu-wrap">
            <button type="button" className="secondary" onClick={() => setBoardMenu((value) => !value)}><MoreHorizontal size={15} /> Tablero</button>
            {boardMenu && (
              <div className="kb-menu kb-board-menu" role="menu">
                <button type="button" onClick={() => { const next = window.prompt("Nombre del tablero", current.name); if (next?.trim()) saveBoard({ name: next.trim().slice(0, 60) }); setBoardMenu(false); }}>Cambiar nombre</button>
                <button type="button" onClick={() => { saveBoard({ private: !current.private }); setBoardMenu(false); }}>{current.private ? <><Unlock size={14} /> Pasar a tablero de trabajo</> : <><Lock size={14} /> Hacerlo personal</>}</button>
                <div className="kb-menu-colors">{Object.entries(LABEL_COLORS).map(([key, color]) => <button key={key} type="button" aria-label={`Color ${key}`} style={{ background: color }} onClick={() => saveBoard({ color })} />)}</div>
                <p className="kb-mini">Nombres de las etiquetas</p>
                {(current.labels || []).map((item) => (
                  <label key={item.id} className="kb-label-edit"><i style={labelStyle(item.color)} /><input defaultValue={item.name} placeholder="(sin nombre)" onBlur={(event) => saveBoard({ labels: current.labels.map((row) => (row.id === item.id ? { ...row, name: event.target.value.trim().slice(0, 30) } : row)) })} /></label>
                ))}
                {current.id === WORK_BOARD && (
                  <>
                    <p className="kb-mini">Automático</p>
                    <label className="kb-rule"><input type="checkbox" checked={current.rules?.posventa !== false} onChange={(event) => saveBoard({ rules: { ...(current.rules || {}), posventa: event.target.checked } })} /> Cuando se entrega un pedido mío, crear una tarjeta de posventa a los 3 días hábiles</label>
                  </>
                )}
                {current.id === WORK_BOARD && legacy > 0 && <button type="button" onClick={() => { setBoardMenu(false); startFresh(); }}><Archive size={14} /> Empezar de cero (archivar {legacy} tareas viejas)</button>}
                {live.length > 1 && current.id !== WORK_BOARD && <button type="button" className="danger" onClick={() => { if (window.confirm(`¿Archivar el tablero «${current.name}»? Las tarjetas no se borran.`)) { saveBoard({ archived: true }); setBoardId(WORK_BOARD); } setBoardMenu(false); }}><Archive size={14} /> Archivar el tablero</button>}
                <button type="button" onClick={() => setBoardMenu(false)}>Cerrar</button>
              </div>
            )}
          </div>
        </div>
      </div>

      {current.private && <p className="kb-private-note"><Lock size={13} /> Tablero personal: lo ves solo vos. Ningún administrador, la Gerencia ni el asistente lo pueden leer.</p>}
      {showNudge && (
        <Nudge
          nudge={nudge}
          name={name}
          onOpen={setOpenId}
          hoyListName={hoyList?.column.name}
          onToHoy={canToHoy ? toHoy : null}
          onDismiss={() => onTogglePlan?.(nudgeKey, true)}
        />
      )}
      {filter.query || filter.label || filter.due ? <p className="kb-filter-note">Filtrando: {view.hidden} {view.hidden === 1 ? "tarjeta oculta" : "tarjetas ocultas"}. <button type="button" className="danger-link" onClick={() => setFilter({ query: "", label: "", due: "" })}>Quitar filtros</button></p> : null}

      <div className="kb-board" ref={drag.boardRef}>
        {view.lists.map(({ column, cards }, index) => (
          <BoardList
            key={column.id}
            list={column}
            index={index}
            total={view.lists.length}
            board={current}
            today={today}
            cards={cards}
            clientsName={clientsName}
            onOpen={setOpenId}
            onToggle={toggle}
            onAdd={(title) => addCard(column, title, cards)}
            onRename={(listName) => saveColumn({ ...column, name: listName.slice(0, 60) })}
            onMoveList={(delta) => moveList(index, delta)}
            onArchiveList={() => { if (cards.length && !window.confirm(`La lista tiene ${cards.length} tarjetas: van a pasar a la primera lista. ¿Archivar?`)) return; saveColumn({ ...column, archived: true }); }}
            drag={drag}
          />
        ))}
        <div className="kb-list kb-list-new"><QuickAdd label="Añadir otra lista" onAdd={addList} /></div>
      </div>

      {drag.drag && (
        <div className="kb-card kb-ghost" style={{ left: drag.drag.x - drag.drag.dx, top: drag.drag.y - drag.drag.dy, width: drag.drag.w }} aria-hidden="true">
          <div className="kb-card-title"><span>{drag.drag.card.title}</span></div>
        </div>
      )}

      {openCard && (
        <CardDetail
          card={openCard}
          boards={boards}
          columns={columns}
          clients={clients}
          prospects={prospects}
          today={today}
          onChange={saveCard}
          onClose={() => setOpenId(null)}
          onDelete={onDeleteTask}
          onOpenClient={onOpenClient}
          onOpenProspect={onOpenProspect}
        />
      )}
      <p className="kb-help"><CalendarDays size={13} /> Arrastrá las tarjetas entre listas (en el celular, mantené apretado y mové). Lo que pasa a «Hecho» se completa solo. Las tarjetas con fecha también aparecen en el Inicio y en el Calendario.</p>
    </div>
  );
}

function toggleCardDoneSafe(state, id) {
  return toggleCardDone(state.tasks || [], id, { columns: state.boardColumns || [] });
}
