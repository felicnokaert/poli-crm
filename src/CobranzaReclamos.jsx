// Cobranzas con tono que sube (04/12, Felipe). Piezas de pantalla del registro de reclamos:
// - ReclamoPanel: dentro de Ventas → Deudores, mensaje sugerido según el nivel + «Copiar y registrar reclamo», anotar la
//   respuesta del cliente y prórroga / autorización de salida (queda registrado quién).
// - GestionesList / CobranzaHistorial: historial (Deudores y ficha del cliente).
// - FrenoAviso: aviso de «mercadería frenada» donde se cargan pedidos (Mostrador). Solo avisa, no bloquea.
// Nada se envía solo. Lógica en src/cobranza-reclamos.mjs, lecturas en src/cobranza-data.js.
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CalendarClock, Copy, MessageSquareText, ShieldCheck } from "lucide-react";
import { arToday } from "./ar-date.mjs";
import { money } from "./billing-view.mjs";
import {
  CANALES, FORMAS_PAGO, NIVELES, RESPUESTAS, addDays, canalLabel, cobranzaMessage, frenoFor, leerRespuesta, promesaAviso, reclamoComprobantes, respuestaLabel,
  resumenReclamos, textoFreno,
} from "./cobranza-reclamos.mjs";
import { insertGestion, loadFrenos, loadGestionesCliente, updateRespuesta } from "./cobranza-data.js";

const shortDate = (iso) => (iso ? `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}/${String(iso).slice(2, 4)}` : "");

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

/** 05/12: «Reclamos: N · última respuesta · próximo tono» (y si el despacho está bloqueado) en la fila del deudor. */
export function ReclamosResumen({ state }) {
  if (!state) return null;
  return (
    <small className="cobranza-resumen">
      {resumenReclamos(state)}
      {state.bloqueo ? <b className="cobranza-bloqueo-chip"> · despacho bloqueado</b> : null}
    </small>
  );
}

/** Chip con el nivel de reclamo (y cuántos reclamos y la última promesa). */
export function NivelChip({ state, compact = false }) {
  if (!state) return null;
  const info = NIVELES[state.nivel];
  return (
    <small className={`cobranza-chip nivel-${state.nivel}`} title={state.motivos.join(" · ")}>
      {compact ? `N${state.nivel}` : info.short}
      {state.reclamos ? ` · ${state.reclamos} ${state.reclamos === 1 ? "reclamo" : "reclamos"}` : ""}
      {state.promesa ? ` · promete ${shortDate(state.promesa.fecha_prometida)}` : state.incumplidas ? ` · ${state.incumplidas} sin cumplir` : ""}
    </small>
  );
}

function gestionTitle(g) {
  if (g.tipo === "prorroga") return `Prórroga hasta el ${shortDate(g.hasta)}${g.fidelizado ? " · cliente fidelizado" : ""}`;
  if (g.tipo === "autoriza_salida") return `Salida de mercadería autorizada hasta el ${shortDate(g.hasta)}`;
  return `Reclamo ${g.nivel ? `nivel ${g.nivel}` : ""}${g.canal ? ` por ${canalLabel(g.canal)}` : ""}`;
}

/** Historial de reclamos, respuestas, prórrogas y autorizaciones (más nuevo primero). */
export function GestionesList({ rows = [], showClient = false }) {
  if (!rows.length) return <p className="muted small">Sin reclamos registrados.</p>;
  return (
    <ol className="cobranza-history">
      {rows.map((g) => (
        <li key={g.id} className={`tipo-${g.tipo}`}>
          <div className="cobranza-history-head">
            <strong>{gestionTitle(g)}</strong>
            <small className="muted">{shortDate(g.created_at)} · {g.created_by_name || g.created_by}{showClient ? ` · ${g.cliente}` : ""}</small>
          </div>
          {g.tipo === "reclamo" && g.respuesta_tipo ? (
            <p className="small">
              <b>Respuesta:</b> {respuestaLabel(g.respuesta_tipo)}{g.respuesta ? ` — «${g.respuesta}»` : ""}
              {g.fecha_prometida ? ` · para el ${shortDate(g.fecha_prometida)}` : ""}
              {g.forma_pago ? ` · ${FORMAS_PAGO.find(([id]) => id === g.forma_pago)?.[1] || g.forma_pago}` : ""}
              {g.cheque_fecha ? ` (cheque al ${shortDate(g.cheque_fecha)})` : ""}
            </p>
          ) : null}
          {g.tipo !== "reclamo" && g.motivo ? <p className="small">{g.motivo}</p> : null}
          {g.tipo === "reclamo" && g.comprobantes?.length ? (
            <p className="small muted">{g.comprobantes.slice(0, 4).map((c) => `${c.tipo} ${c.numero}: ${money(c.pendiente, c.moneda)}`).join(" · ")}{g.comprobantes.length > 4 ? ` y ${g.comprobantes.length - 4} más` : ""}</p>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

const EMPTY_ANSWER = { respuesta_tipo: "sin_respuesta", respuesta: "", fecha_prometida: "", forma_pago: "", cheque_fecha: "" };

function AnswerFields({ value, onChange, oldest }) {
  const set = (key, v) => onChange({ ...value, [key]: v });
  // 05/12: lo que escribe en «sus palabras» propone el tipo y la fecha («te pago mañana» → promete, mañana).
  const setWords = (text) => {
    const next = { ...value, respuesta: text };
    const guess = leerRespuesta(text, arToday());
    if (guess && (!value.respuesta_tipo || value.respuesta_tipo === "sin_respuesta" || value.respuesta_tipo === guess.tipo || value.autoTipo)) {
      next.respuesta_tipo = guess.tipo;
      next.autoTipo = true;
      if (guess.fecha && (!value.fecha_prometida || value.autoFecha)) { next.fecha_prometida = guess.fecha; next.autoFecha = true; }
    }
    onChange(next);
  };
  const needsDate = value.respuesta_tipo === "promete_fecha" || value.respuesta_tipo === "pide_prorroga";
  const aviso = promesaAviso({ oldest, fechaPrometida: value.fecha_prometida, formaPago: value.forma_pago, chequeFecha: value.cheque_fecha });
  return (
    <div className="cobranza-fields">
      <label className="field">¿Qué respondió?
        <select value={value.respuesta_tipo} onChange={(event) => onChange({ ...value, respuesta_tipo: event.target.value, autoTipo: false })}>
          {RESPUESTAS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </label>
      <label className="field">En sus palabras (opcional)
        <input value={value.respuesta} maxLength={200} onChange={(event) => setWords(event.target.value)} placeholder="Ej: «te pago la semana que viene»" />
      </label>
      {value.autoTipo ? <p className="muted small cobranza-wide">Lo leímos de lo que escribiste: revisá el tipo{value.fecha_prometida ? " y la fecha" : ""} antes de guardar.</p> : null}
      {needsDate ? (
        <>
          <label className="field">Fecha que promete<input type="date" value={value.fecha_prometida} onChange={(event) => onChange({ ...value, fecha_prometida: event.target.value, autoFecha: false })} /></label>
          <label className="field">Cómo va a pagar
            <select value={value.forma_pago} onChange={(event) => set("forma_pago", event.target.value)}>
              <option value="">Sin dato</option>
              {FORMAS_PAGO.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
          {value.forma_pago === "cheque" ? <label className="field">Fecha de pago del cheque<input type="date" value={value.cheque_fecha} onChange={(event) => set("cheque_fecha", event.target.value)} /></label> : null}
        </>
      ) : null}
      {aviso ? <p className="form-notice small cobranza-wide">{aviso}</p> : null}
    </div>
  );
}

const answerPatch = (value) => ({
  respuesta_tipo: value.respuesta_tipo || null,
  respuesta: value.respuesta.trim() || null,
  fecha_prometida: value.fecha_prometida || null,
  forma_pago: value.forma_pago || null,
  cheque_fecha: value.forma_pago === "cheque" ? value.cheque_fecha || null : null,
});

/** Prórroga o autorización de salida: la carga el comercial, gerencia o David (queda registrado quién). */
function PermisoForm({ kind, onSave, onCancel, busy }) {
  const today = arToday();
  const [hasta, setHasta] = useState(addDays(today, kind === "prorroga" ? 15 : 3));
  const [motivo, setMotivo] = useState("");
  const [fidelizado, setFidelizado] = useState(false);
  return (
    <div className="cobranza-permiso">
      <p className="small">{kind === "prorroga"
        ? "Prórroga: le das más plazo al cliente. Mientras esté vigente el reclamo vuelve a ameno y la mercadería sale. Si vence sin pagar, cuenta como promesa incumplida."
        : "Autorizar salida: la deuda sigue y el reclamo también, pero se deja salir la mercadería hasta esa fecha."}</p>
      <div className="cobranza-fields">
        <label className="field">Hasta el<input type="date" min={today} value={hasta} onChange={(event) => setHasta(event.target.value)} /></label>
        <label className="field">Motivo<input value={motivo} maxLength={200} onChange={(event) => setMotivo(event.target.value)} placeholder={kind === "prorroga" ? "Ej: cliente de años, cobra a fin de mes" : "Ej: autorizó David, pedido urgente"} /></label>
        {kind === "prorroga" ? <label className="cobranza-check"><input type="checkbox" checked={fidelizado} onChange={(event) => setFidelizado(event.target.checked)} /> Cliente fidelizado</label> : null}
      </div>
      <div className="debtor-actions">
        <button type="button" className="primary" disabled={busy || !hasta || hasta < today} onClick={() => onSave({ hasta, motivo: motivo.trim() || null, fidelizado })}><ShieldCheck size={15} aria-hidden="true" /> {kind === "prorroga" ? "Guardar prórroga" : "Autorizar salida"}</button>
        <button type="button" className="secondary" onClick={onCancel}>Cancelar</button>
      </div>
    </div>
  );
}

/** Panel de reclamo dentro del desglose de un deudor. */
export function ReclamoPanel({ supabase, row, state, gestiones = [], missing = false, cuit = "", contact = "", sender = "", email = "", fullName = "", canAuthorize = false, onSaved }) {
  const [canal, setCanal] = useState("whatsapp");
  const [answer, setAnswer] = useState(EMPTY_ANSWER);
  const [lastAnswer, setLastAnswer] = useState(EMPTY_ANSWER);
  const [permiso, setPermiso] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const message = useMemo(() => cobranzaMessage(row, state, { contact, sender }), [row, state, contact, sender]);
  const pendingAnswer = state.ultima && (!state.ultima.respuesta_tipo || state.ultima.respuesta_tipo === "sin_respuesta") ? state.ultima : null;
  const info = NIVELES[state.nivel];
  const author = { created_by: String(email || "").toLowerCase(), created_by_name: fullName || email || null };
  const base = { company: row.company, cliente_id: String(row.clienteId), cliente: row.cliente, cuit: String(cuit || "").replace(/\D/g, "") || null };

  async function copyOnly() {
    setNotice((await copyText(message)) ? "Copiado: pegalo en WhatsApp. Si lo mandás, tocá «Registrar reclamo»." : "No se pudo copiar: seleccioná el texto del mensaje.");
  }
  async function register(copy) {
    if (copy) await copyText(message);
    if (missing) { setNotice("Copiado. El registro de reclamos todavía no está activado en la base: no quedó anotado."); return; }
    setBusy(true);
    const result = await insertGestion(supabase, { ...base, ...author, tipo: "reclamo", canal, nivel: state.nivel, comprobantes: reclamoComprobantes(row), ...answerPatch(answer) });
    setBusy(false);
    if (result.error) { setNotice(`No se pudo registrar: ${result.error}`); return; }
    setNotice(copy ? "Copiado y registrado. Pegalo en WhatsApp." : "Reclamo registrado.");
    setAnswer(EMPTY_ANSWER);
    onSaved?.(result.row);
  }
  async function saveAnswer() {
    setBusy(true);
    const result = await updateRespuesta(supabase, pendingAnswer.id, answerPatch(lastAnswer), email);
    setBusy(false);
    if (result.error) { setNotice(`No se pudo guardar: ${result.error}`); return; }
    setNotice("Respuesta anotada.");
    setLastAnswer(EMPTY_ANSWER);
    onSaved?.(result.row);
  }
  async function savePermiso(values) {
    setBusy(true);
    const result = await insertGestion(supabase, { ...base, ...author, tipo: permiso, ...values });
    setBusy(false);
    if (result.error) { setNotice(`No se pudo guardar: ${result.error}`); return; }
    setNotice(permiso === "prorroga" ? "Prórroga guardada." : "Salida autorizada.");
    setPermiso("");
    onSaved?.(result.row);
  }

  return (
    <section className={`cobranza-panel nivel-${state.nivel}`} aria-label="Reclamo de cobranza">
      <div className="cobranza-head">
        <MessageSquareText size={18} aria-hidden="true" />
        <div>
          <span className="eyebrow">Reclamo sugerido</span>
          <strong>{info.label}</strong>
          {state.motivos.length ? <small className="muted">{state.motivos.join(" · ")}</small> : <small className="muted">Primer aviso: en plazo hasta el {shortDate(state.vence)}.</small>}
        </div>
      </div>
      {state.frenada ? <p className="form-notice cobranza-freno"><AlertTriangle size={15} aria-hidden="true" /> Mercadería frenada: no debería salir nada nuevo hasta que pague, salvo autorización del comercial, gerencia o David.</p>
        : state.bloqueo ? <p className="form-notice cobranza-freno"><AlertTriangle size={15} aria-hidden="true" /> Despacho bloqueado: tiene facturas de más de 30 días. La mercadería no sale salvo que la autorice su comercial, gerencia o David (queda anotado quién).</p> : null}
      {missing ? <p className="form-notice small">Falta activar el registro de reclamos en la base: podés copiar el mensaje, pero todavía no queda anotado ni se cuentan los reclamos.</p> : null}
      <pre className="debtor-reminder">{message}</pre>
      {!missing && pendingAnswer ? (
        <details className="cobranza-answer">
          <summary>Anotar qué respondió al reclamo del {shortDate(pendingAnswer.created_at)}</summary>
          <AnswerFields value={lastAnswer} onChange={setLastAnswer} oldest={state.oldest} />
          <div className="debtor-actions"><button type="button" className="secondary" disabled={busy} onClick={saveAnswer}>Guardar respuesta</button></div>
        </details>
      ) : null}
      {!missing ? (
        <div className="cobranza-fields">
          <label className="field">Por dónde
            <select value={canal} onChange={(event) => setCanal(event.target.value)}>{CANALES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
          </label>
        </div>
      ) : null}
      {!missing ? <details className="cobranza-answer"><summary>Si ya te respondió (opcional)</summary><AnswerFields value={answer} onChange={setAnswer} oldest={state.oldest} /></details> : null}
      <div className="debtor-actions">
        <button type="button" className="primary" disabled={busy} onClick={() => register(true)}><Copy size={15} aria-hidden="true" /> Copiar para WhatsApp y registrar reclamo</button>
        <button type="button" className="secondary" onClick={copyOnly}><Copy size={15} aria-hidden="true" /> Solo copiar</button>
        {!missing && canal !== "whatsapp" ? <button type="button" className="secondary" disabled={busy} onClick={() => register(false)}>Registrar sin copiar</button> : null}
      </div>
      {canAuthorize && !missing && !permiso ? (
        <div className="debtor-actions">
          <button type="button" className="secondary" onClick={() => setPermiso("prorroga")}><CalendarClock size={15} aria-hidden="true" /> Dar prórroga</button>
          {state.nivel === 4 || state.bloqueo ? <button type="button" className="secondary" onClick={() => setPermiso("autoriza_salida")}><ShieldCheck size={15} aria-hidden="true" /> Autorizar salida de mercadería</button> : null}
        </div>
      ) : null}
      {permiso ? <PermisoForm kind={permiso} busy={busy} onSave={savePermiso} onCancel={() => setPermiso("")} /> : null}
      {notice ? <p className="small" role="status">{notice}</p> : null}
      {gestiones.length ? (
        <details className="cobranza-answer" open={gestiones.length <= 3}>
          <summary>Historial de reclamos ({gestiones.length})</summary>
          <GestionesList rows={gestiones} />
        </details>
      ) : null}
    </section>
  );
}

/** Historial de reclamos en la ficha del cliente. */
export function CobranzaHistorial({ supabase, client }) {
  const [state, setState] = useState({ rows: [], missing: false, loaded: false });
  const fichas = client?.contabilium?.fichas || [];
  const key = `${client?.cuit || ""}|${fichas.join(",")}`;
  useEffect(() => {
    let alive = true;
    if (!supabase) return undefined;
    (async () => {
      const result = await loadGestionesCliente(supabase, { cuit: client?.cuit, fichas });
      if (alive) setState({ rows: result.rows, missing: result.missing, loaded: true });
    })();
    return () => { alive = false; };
  }, [supabase, key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!supabase || !state.loaded || state.missing || !state.rows.length) return null;
  const ultimo = state.rows.find((g) => g.tipo === "reclamo");
  return (
    <section className="cobranza-ficha" aria-label="Reclamos de cobranza">
      <div className="cobranza-history-head">
        <span className="eyebrow">Cobranza · reclamos</span>
        {ultimo?.nivel ? <small className={`cobranza-chip nivel-${ultimo.nivel}`}>Último: {NIVELES[ultimo.nivel].short}</small> : null}
      </div>
      <GestionesList rows={state.rows} />
      <p className="muted small">Para reclamar de nuevo: Ventas → Deudores.</p>
    </section>
  );
}

/** Aviso de mercadería frenada al cargar un pedido (Mostrador). Solo avisa: hoy no bloquea. */
export function FrenoAviso({ supabase, cuit = "", cliente = "" }) {
  const [frenos, setFrenos] = useState([]);
  useEffect(() => {
    let alive = true;
    if (!supabase) return undefined;
    (async () => { const rows = await loadFrenos(supabase); if (alive) setFrenos(rows); })();
    return () => { alive = false; };
  }, [supabase]);
  const freno = useMemo(() => frenoFor(frenos, { cuit, cliente }), [frenos, cuit, cliente]);
  if (!freno) return null;
  return (
    <p className="form-notice cobranza-freno" role="alert">
      <AlertTriangle size={15} aria-hidden="true" /> <span>{textoFreno(freno)} Si ya pagó, que su comercial lo anote en Ventas → Deudores.</span>
    </p>
  );
}
