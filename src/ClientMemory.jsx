import { useCallback, useEffect, useMemo, useState } from "react";
import { MEMORY_KINDS, entriesFromClient, memoryLabel, memorySourceLabel, valueKey } from "./contact-memory.mjs";
import { resolverExpreso, unirFichaYParticular } from "./expresos.mjs";
import { addToMemory, loadExpresos, loadMemory, removeMemoryItem, restoreMemoryItem, updateMemoryValue } from "./contact-memory-data.js";

// «Memoria» de un cliente o proveedor (4/12, Felipe): todo lo que se usó con él (direcciones, expresos con su info
// particular, teléfonos, mails, contactos) SUMA solo desde Entregas, Mostrador, Compras y las notas. Acá se ve todo,
// se suma a mano y se borra lo que no va (con deshacer). No se escribe en Contabilium.
export function ClientMemory({ supabase, cuit = "", name = "", otherName = "", client = null, entityKind = "cliente", who = "" }) {
  const [state, setState] = useState({ loading: true, groups: null, missing: false, error: "" });
  const [expresos, setExpresos] = useState({ list: [], fichas: new Map() });
  const [filter, setFilter] = useState("todo");
  const [undo, setUndo] = useState(null);
  const [adding, setAdding] = useState(null);
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const entity = useMemo(() => ({ cuit, name, names: otherName ? [otherName] : [], entityKind }), [cuit, name, otherName, entityKind]);

  const reload = useCallback(async () => {
    const result = await loadMemory(supabase, entity);
    setState({ loading: false, groups: result.groups, missing: result.missing, error: result.error || "" });
    return result;
  }, [supabase, entity]);

  useEffect(() => {
    let alive = true;
    setState({ loading: true, groups: null, missing: false, error: "" });
    (async () => {
      const result = await loadMemory(supabase, entity);
      if (!alive) return;
      setState({ loading: false, groups: result.groups, missing: result.missing, error: result.error || "" });
      // Lo que ya está en la ficha (teléfono, mail, contactos) entra una vez, sin contar como uso ni revivir lo borrado.
      const seed = client ? entriesFromClient(client) : [];
      if (!result.missing && !result.error && seed.length) {
        const added = await addToMemory(supabase, entity, seed, "ficha", { manual: false, bump: false });
        if (alive && added.ok) {
          const again = await loadMemory(supabase, entity);
          if (alive) setState({ loading: false, groups: again.groups, missing: again.missing, error: again.error || "" });
        }
      }
      const exp = await loadExpresos(supabase);
      if (alive) setExpresos({ list: exp.expresos, fichas: exp.fichas });
    })();
    return () => { alive = false; };
  }, [supabase, entity, client?.id]);

  if (!supabase || (!cuit && !name)) return null;
  if (state.missing) {
    return (
      <section className="client-memory" aria-label="Memoria del cliente">
        <span className="eyebrow">Memoria del {entityKind}</span>
        <p className="muted small">La memoria (direcciones, expresos, teléfonos y mails que se usaron) se activa cuando se aplique en la base. Mientras tanto, todo sigue como siempre.</p>
      </section>
    );
  }

  const groups = state.groups;
  const counts = Object.fromEntries(MEMORY_KINDS.map((kind) => [kind.id, groups?.[kind.id]?.active.length || 0]));
  const total = Object.values(counts).reduce((sum, n) => sum + n, 0);
  const shown = MEMORY_KINDS.filter((kind) => filter === "todo" || filter === kind.id);

  async function remove(item) {
    setBusy(true);
    const result = await removeMemoryItem(supabase, item, who);
    if (result.ok) setUndo(item);
    await reload();
    setBusy(false);
  }
  async function restore(item) {
    setBusy(true);
    await restoreMemoryItem(supabase, item);
    setUndo(null);
    await reload();
    setBusy(false);
  }
  async function add(kind, value) {
    setBusy(true);
    const result = await addToMemory(supabase, entity, [{ kind, value }], "manual", { manual: true, bump: true });
    await reload();
    setBusy(false);
    const ok = result.ok && result.count > 0;
    if (ok) setAdding(null);
    return { ...result, ok };
  }
  async function saveEdit(item, value) {
    setBusy(true);
    await updateMemoryValue(supabase, item, value);
    setEditing(null);
    await reload();
    setBusy(false);
  }

  return (
    <section className="client-memory" aria-label={`Memoria del ${entityKind}`}>
      <div className="client-memory-head">
        <div>
          <span className="eyebrow">Memoria del {entityKind}</span>
          <strong>{state.loading ? "Cargando…" : total ? `${total} datos guardados` : "Todavía no hay datos guardados"}</strong>
        </div>
      </div>
      <p className="muted small">Se suma solo lo que se usa en Entregas, Mostrador, Compras y las notas. Borrá lo que no va: no toca Contabilium.</p>
      <div className="client-memory-filters" role="group" aria-label="Filtrar la memoria">
        <button type="button" className={filter === "todo" ? "memory-chip active" : "memory-chip"} aria-pressed={filter === "todo"} onClick={() => setFilter("todo")}>Todo ({total})</button>
        {MEMORY_KINDS.map((kind) => (
          <button key={kind.id} type="button" className={filter === kind.id ? "memory-chip active" : "memory-chip"} aria-pressed={filter === kind.id} onClick={() => setFilter(kind.id)}>{kind.label} ({counts[kind.id]})</button>
        ))}
      </div>
      {undo ? (
        <div className="client-memory-undo" role="status">
          <span>Borraste «{memoryLabel(undo)}».</span>
          <button type="button" className="secondary" disabled={busy} onClick={() => restore(undo)}>Deshacer</button>
        </div>
      ) : null}
      {state.error ? <p className="form-error small" role="alert">{state.error}</p> : null}
      {groups ? shown.map((kind) => (
        <MemoryKind
          key={kind.id}
          kind={kind}
          group={groups[kind.id]}
          expresos={expresos}
          busy={busy}
          adding={adding === kind.id}
          editingKey={editing}
          onStartAdd={() => setAdding(kind.id)}
          onCancelAdd={() => setAdding(null)}
          onAdd={add}
          onRemove={remove}
          onRestore={restore}
          onStartEdit={setEditing}
          onSaveEdit={saveEdit}
        />
      )) : null}
    </section>
  );
}

function MemoryKind({ kind, group, expresos, busy, adding, editingKey, onStartAdd, onCancelAdd, onAdd, onRemove, onRestore, onStartEdit, onSaveEdit }) {
  const [showRemoved, setShowRemoved] = useState(false);
  const active = group?.active || [];
  const removed = group?.removed || [];
  return (
    <div className="client-memory-kind">
      <div className="client-memory-kind-head">
        <h4>{kind.label}</h4>
        {!adding ? <button type="button" className="secondary" disabled={busy} onClick={onStartAdd}>+ Sumar {kind.one}</button> : null}
      </div>
      {adding ? <MemoryAddForm kind={kind.id} expresos={expresos.list} fichas={expresos.fichas} busy={busy} onAdd={onAdd} onCancel={onCancelAdd} /> : null}
      {active.length ? (
        <ul className="client-memory-list">
          {active.map((item, index) => (
            <li key={item.valueKey}>
              <div className="client-memory-item">
                <span className="client-memory-value">{memoryLabel(item)}{index === 0 && active.length > 1 ? <em className="client-memory-last"> último usado</em> : null}</span>
                <small className="muted">{memorySourceLabel(item)}</small>
                {item.kind === "expreso" ? <ExpresoParticular item={item} expresos={expresos} /> : null}
              </div>
              <div className="client-memory-actions">
                {item.kind === "expreso" && editingKey !== item.valueKey ? <button type="button" className="secondary" disabled={busy} onClick={() => onStartEdit(item.valueKey)}>Editar</button> : null}
                <button type="button" className="danger-link" disabled={busy} onClick={() => onRemove(item)}>Borrar</button>
              </div>
              {editingKey === item.valueKey ? <ExpresoParticularForm item={item} busy={busy} onSave={onSaveEdit} onCancel={() => onStartEdit(null)} /> : null}
            </li>
          ))}
        </ul>
      ) : !adding ? <p className="muted small">Sin {kind.label.toLowerCase()} guardados.</p> : null}
      {removed.length ? (
        <details className="client-memory-removed" open={showRemoved} onToggle={(event) => setShowRemoved(event.currentTarget.open)}>
          <summary>Borrados ({removed.length})</summary>
          <ul className="client-memory-list">
            {removed.map((item) => (
              <li key={item.valueKey}>
                <div className="client-memory-item"><span className="client-memory-value muted">{memoryLabel(item)}</span></div>
                <div className="client-memory-actions"><button type="button" className="secondary" disabled={busy} onClick={() => onRestore(item)}>Volver a sumar</button></div>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

/** Al elegir un expreso trae solo su ficha completa (se une por id o por nombre normalizado: «Expreso Brecia» = Brecia) + lo particular de ESTE cliente. */
function ExpresoParticular({ item, expresos }) {
  const expreso = resolverExpreso(item.value, expresos.list);
  const ficha = expreso ? expresos.fichas.get(expreso.id) || null : null;
  const { lineas } = unirFichaYParticular(expreso, ficha, item.value);
  if (!lineas.length) return null;
  const propias = lineas.filter((l) => l.de === "cliente");
  const generales = lineas.filter((l) => l.de === "expreso");
  return (
    <div className="client-memory-expreso small">
      {propias.length ? <span>Para este cliente: {propias.map((l) => `${l.etiqueta}: ${l.valor}`).join(" · ")}</span> : null}
      {generales.length ? <span className="muted">Del expreso: {generales.map((l) => `${l.etiqueta}: ${l.valor}`).join(" · ")}</span> : null}
    </div>
  );
}

/** Vista previa de la ficha del expreso elegido (se trae sola; lo particular del cliente se escribe abajo). */
function ExpresoPreview({ expreso, ficha }) {
  const { lineas } = unirFichaYParticular(expreso, ficha, {});
  if (!expreso) return null;
  if (!lineas.length) return <p className="muted small">{expreso.nombre} todavía no tiene ficha (se carga en Depósito → Stock → Expresos).</p>;
  return <p className="muted small">Ficha de {expreso.nombre}: {lineas.map((l) => `${l.etiqueta}: ${l.valor}`).join(" · ")}</p>;
}

function ExpresoParticularForm({ item, busy, onSave, onCancel }) {
  const [draft, setDraft] = useState({ sucursal: item.value.sucursal || "", horario: item.value.horario || "", telefono: item.value.telefono || "", nota: item.value.nota || "" });
  const set = (key) => (event) => setDraft((current) => ({ ...current, [key]: event.target.value }));
  return (
    <form className="client-memory-form" onSubmit={(event) => { event.preventDefault(); onSave(item, { ...item.value, ...draft }); }}>
      <label className="field">Sucursal / dónde lo despacha<input value={draft.sucursal} onChange={set("sucursal")} placeholder="Ej: Sucursal Barracas" /></label>
      <label className="field">Horario<input value={draft.horario} onChange={set("horario")} placeholder="Ej: lun-vie 8 a 13" /></label>
      <label className="field">Teléfono<input type="tel" value={draft.telefono} onChange={set("telefono")} /></label>
      <label className="field">Nota<input value={draft.nota} onChange={set("nota")} placeholder="Ej: despacho a cargo del cliente, va a su cuenta" /></label>
      <div className="client-memory-form-actions">
        <button type="button" className="secondary" onClick={onCancel}>Cancelar</button>
        <button type="submit" className="primary" disabled={busy}>Guardar</button>
      </div>
    </form>
  );
}

const EMPTY_FORMS = {
  direccion: { direccion: "", localidad: "", provincia: "", cp: "" },
  telefono: { telefono: "", nombre: "" },
  mail: { mail: "", nombre: "" },
  contacto: { nombre: "", rol: "", telefono: "", mail: "" },
  expreso: { expreso_id: "", nombre: "", sucursal: "", horario: "", nota: "" },
};
const FIELD_LABELS = { direccion: "Dirección", localidad: "Localidad", provincia: "Provincia", cp: "CP", telefono: "Teléfono", nombre: "Nombre", mail: "Mail", rol: "Rol (compras, pagos, recibe…)", sucursal: "Sucursal", horario: "Horario", nota: "Nota" };

function MemoryAddForm({ kind, expresos, fichas = new Map(), busy, onAdd, onCancel }) {
  const [draft, setDraft] = useState(EMPTY_FORMS[kind]);
  const [error, setError] = useState("");
  const fields = Object.keys(EMPTY_FORMS[kind]).filter((key) => key !== "expreso_id" && !(kind === "expreso" && key === "nombre"));
  async function submit(event) {
    event.preventDefault();
    const value = { ...draft };
    if (kind === "expreso") {
      // Elegido de la lista, o escrito a mano: si el nombre es el de uno ya cargado (aunque diga «Expreso» o «S.A.») se usa ese.
      const picked = expresos.find((item) => item.id === draft.expreso_id) || resolverExpreso({ nombre: draft.nombre }, expresos);
      if (picked) { value.nombre = picked.nombre; value.expreso_id = picked.id; }
      else delete value.expreso_id;
    }
    if (!valueKey(kind, value)) { setError(kind === "telefono" ? "El teléfono tiene que tener al menos 8 números." : kind === "mail" ? "Ese mail no parece válido." : "Completá el dato principal."); return; }
    const result = await onAdd(kind, value);
    setError(result?.ok ? "" : result?.error || "Revisá el dato: no parece válido.");
  }
  return (
    <form className="client-memory-form" onSubmit={submit}>
      {kind === "expreso" ? (
        <>
          <label className="field">Expreso
            <select value={draft.expreso_id} onChange={(event) => setDraft({ ...draft, expreso_id: event.target.value })}>
              <option value="">Otro (escribilo)</option>
              {expresos.filter((item) => item.activo !== false || item.es_empresa === false).map((item) => <option key={item.id} value={item.id}>{item.nombre}{item.es_empresa === false ? " (de clientes)" : ""}</option>)}
            </select>
          </label>
          {draft.expreso_id ? <ExpresoPreview expreso={expresos.find((item) => item.id === draft.expreso_id)} ficha={fichas.get(draft.expreso_id)} /> : null}
          {!draft.expreso_id ? <label className="field">Nombre del expreso<input value={draft.nombre} onChange={(event) => setDraft({ ...draft, nombre: event.target.value })} /></label> : null}
        </>
      ) : null}
      {fields.map((key) => (
        <label key={key} className="field">{FIELD_LABELS[key]}
          <input type={key === "mail" ? "email" : key === "telefono" ? "tel" : "text"} value={draft[key]} onChange={(event) => setDraft({ ...draft, [key]: event.target.value })} />
        </label>
      ))}
      {error ? <p className="form-error small" role="alert">{error}</p> : null}
      <div className="client-memory-form-actions">
        <button type="button" className="secondary" onClick={onCancel}>Cancelar</button>
        <button type="submit" className="primary" disabled={busy}>Sumar</button>
      </div>
    </form>
  );
}
