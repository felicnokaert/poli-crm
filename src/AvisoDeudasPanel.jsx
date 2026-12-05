// Facturación → Respuestas de comerciales (04/12, Felipe: aviso quincenal a comerciales). Arriba, solo administradores:
// vista previa de lo que recibiría cada comercial, «Mandar prueba a mí» y el interruptor del envío automático cada 15 días.
// Abajo, para administración: lo que contestó cada comercial («¿por qué no pagó?»). Servidor: lib/aviso-deudas.mjs.
import { useEffect, useMemo, useState } from "react";
import { adminFetch } from "./admin-api.mjs";
import { money } from "./billing-view.mjs";
import { plural } from "./client-balances.mjs";
import { AVISO_DIAS, MOTIVOS, fechaCorta } from "./aviso-deudas.mjs";
import { sellerOptions, sellerRowsToSave } from "./ClientSellers.jsx";
import { forget } from "./read-pages.mjs";

const when = (iso) => (iso ? new Date(iso).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" }) : "");

async function call(body) {
  const response = await adminFetch({ action: "aviso-deudas", ...body });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(json.error || json.run?.error || "No se pudo.");
  return json;
}

function RunLine({ run }) {
  const ok = run.results?.filter((row) => row.ok).length || 0;
  const bad = run.results?.filter((row) => !row.ok) || [];
  return (
    <li className="small">
      {when(run.at)} · {run.auto ? "automático" : run.by} · {run.prueba ? `PRUEBA a ${run.to}` : "a los comerciales"} · {run.error ? <span className="balance-warn">{run.error}</span> : `${plural(ok, "mail", "mails")}`}
      {bad.length ? <span className="balance-warn"> · falló: {bad.map((row) => `${row.email} (${row.error})`).join(", ")}</span> : null}
    </li>
  );
}

// 5/12 (testeo): los clientes con deuda que no tienen comercial (POLIOCHO 0003, sin vendedor) se asignan acá mismo, de a
// uno, sin entrar a cada ficha. Guarda en cliente_vendedores (lo mismo que «Vendedor» de la ficha del cliente).
function SinComercial({ supabase, list = [], total = 0, onSaved }) {
  const [names, setNames] = useState({});
  const [picked, setPicked] = useState({});
  const [done, setDone] = useState({});
  const [msg, setMsg] = useState("");
  useEffect(() => {
    if (!supabase?.from) return undefined;
    let alive = true;
    supabase.from("crm_system_status").select("detail").eq("key", "contabilium-vendedores").maybeSingle().then(({ data }) => { if (alive) setNames(data?.detail?.names || {}); });
    return () => { alive = false; };
  }, [supabase]);
  const options = sellerOptions(names);
  const save = async (row) => {
    const vendedor = picked[row.key];
    if (!vendedor || !row.keys?.length) return;
    setMsg("");
    try {
      const rows = sellerRowsToSave(row.keys, [{ vendedor, pct: "" }], { cliente: row.cliente, who: "" });
      const { error: delError } = await supabase.from("cliente_vendedores").delete().in("cliente_key", row.keys);
      if (delError) throw delError;
      const { error } = await supabase.from("cliente_vendedores").insert(rows);
      if (error) throw error;
      forget("gerencia:");
      setDone((current) => ({ ...current, [row.key]: names[vendedor] || vendedor }));
      onSaved?.();
    } catch (error) {
      setMsg(/row-level|permission|policy|42501/i.test(`${error?.code || ""} ${error?.message || ""}`) ? "No se guardó: solo administradores y el Jefe de ventas asignan vendedores." : `No se pudo guardar: ${error?.message || error}`);
    }
  };
  if (!list.length) return null;
  const hechos = Object.keys(done).length;
  return (
    <div className="aviso-sin-comercial">
      <p className="small"><strong>Sin comercial: {total}</strong> (de mayor a menor deuda). Elegí el comercial de cada uno y tocá «Asignar»: queda en su ficha y desde el próximo aviso le llega a esa persona.{hechos ? ` Asignados ahora: ${hechos}.` : ""}</p>
      {msg ? <p className="form-warning small">{msg}</p> : null}
      <div className="table-scroll">
        <table className="billing-table">
          <thead><tr><th scope="col">Cliente</th><th scope="col">Empresa</th><th scope="col">Debe</th><th scope="col">Comercial</th></tr></thead>
          <tbody>
            {list.map((row) => (
              <tr key={row.key}>
                <td>{row.cliente}</td>
                <td>{row.company}</td>
                <td className="num">{money(row.usd, "USD")}{row.partial ? " + $" : ""}</td>
                <td>{done[row.key] ? <span className="badge ok">{done[row.key]}</span> : (
                  <span className="aviso-asignar">
                    <select value={picked[row.key] || ""} onChange={(event) => setPicked((current) => ({ ...current, [row.key]: event.target.value }))} aria-label={`Comercial de ${row.cliente}`}>
                      <option value="">Elegí…</option>
                      {options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                    </select>
                    <button type="button" className="secondary small" disabled={!picked[row.key] || !row.keys?.length} onClick={() => save(row)}>Asignar</button>
                  </span>
                )}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function AdminCard({ status, onStatus, supabase = null }) {
  const [preview, setPreview] = useState(null);
  const [mail, setMail] = useState(null);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  async function run(label, body, then) {
    setBusy(label); setMsg("");
    try { const json = await call(body); then?.(json); } catch (failure) { setMsg(failure.message); }
    setBusy("");
  }
  return (
    <article className="admin-question">
      <header><h3>Aviso quincenal a comerciales</h3>{status.enabled ? <span className="badge ok">Automático prendido</span> : <span className="badge warn">Automático apagado</span>}</header>
      <p className="small">Los días {AVISO_DIAS.join(" y ")} de cada mes (09:30) cada comercial recibe UN mail desde info@ con todos sus clientes con saldo pendiente, por empresa y comprobante (sin productos). En la app elige por qué no pagó cada uno y lo ves acá abajo. Nunca se manda a clientes.</p>
      {status.testTo ? <p className="form-notice small">Modo prueba: todos los mails van a {status.testTo} (AVISO_DEUDAS_PRUEBA_A en Vercel).</p> : null}
      <div className="admin-question-actions">
        <button type="button" className="secondary" disabled={Boolean(busy)} onClick={() => run("preview", { op: "preview" }, (json) => { setPreview(json); setMail(null); })}>{busy === "preview" ? "Calculando…" : "Vista previa"}</button>
        <button type="button" className="secondary" disabled={Boolean(busy)} onClick={() => { if (window.confirm("Te llegan a tu casilla los mails de todos los comerciales, con «[PRUEBA]» en el asunto. ¿Mandar?")) run("prueba", { op: "send", prueba: true }, (json) => { setMsg(`Listo: ${plural(json.run?.results?.filter((row) => row.ok).length || 0, "mail de prueba", "mails de prueba")} a ${json.run?.to}.`); onStatus(); }); }}>{busy === "prueba" ? "Mandando…" : "Mandar prueba a mí"}</button>
        <label className="small"><input type="checkbox" checked={status.enabled} disabled={Boolean(busy)} onChange={(event) => { const enabled = event.target.checked; if (!enabled || window.confirm("Desde ahora, los días 1 y 16 cada comercial recibe su mail. ¿Prender?")) run("config", { op: "config", enabled }, () => onStatus()); }} /> Envío automático cada 15 días</label>
      </div>
      {msg ? <p className="form-notice small">{msg}</p> : null}
      {preview ? (
        <div className="aviso-preview">
          <p className="small"><strong>Al {fechaCorta(preview.today)}:</strong> {plural(preview.sellers.length, "comercial recibiría", "comerciales recibirían")} su mail.{preview.unassigned.clients ? ` ${plural(preview.unassigned.clients, "cliente queda", "clientes quedan")} sin comercial (${money(preview.unassigned.usd, "USD")}): asignales el comercial en la lista de abajo.` : ""}</p>
          <ul className="admin-question-answers">
            {preview.sellers.map((seller) => (
              <li key={seller.email}>
                <strong>{seller.name}</strong> <span className="muted small">{seller.email}</span> · {plural(seller.clients, "cliente", "clientes")} · {money(seller.usd, "USD")} · {plural(seller.answered, "con motivo", "con motivo")}
                <span className="muted small"> · {seller.companies.map((row) => `${row.label} ${row.clients}`).join(" · ")}</span>{" "}
                <button type="button" className="link-button" disabled={Boolean(busy)} onClick={() => run(`mail:${seller.email}`, { op: "preview", seller: seller.email }, (json) => setMail(json.mail))}>{busy === `mail:${seller.email}` ? "Armando…" : "Ver mail"}</button>
              </li>
            ))}
          </ul>
          <SinComercial supabase={supabase} list={preview.unassigned.list} total={preview.unassigned.clients} />
        </div>
      ) : null}
      {mail ? (
        <div className="aviso-mail">
          <p className="small"><strong>Asunto:</strong> {mail.subject} <button type="button" className="link-button" onClick={() => setMail(null)}>Cerrar</button></p>
          {/* El HTML lo arma el servidor con todo escapado (src/aviso-deudas.mjs avisoMail): se muestra tal cual saldría, en blanco. */}
          <div className="aviso-mail-body" style={{ maxHeight: 520, overflow: "auto", border: "1px solid #ddd", background: "#fff", color: "#242424", borderRadius: 8, padding: 12 }} dangerouslySetInnerHTML={{ __html: mail.html }} />
        </div>
      ) : null}
      {status.runs?.length ? <details className="small"><summary>Últimos envíos</summary><ul>{status.runs.map((row) => <RunLine key={row.at} run={row} />)}</ul></details> : null}
    </article>
  );
}

export default function AvisoDeudasPanel({ supabase = null }) {
  const [state, setState] = useState({ loading: true, error: "", answers: [], admin: false, enabled: false, runs: [], testTo: "" });
  const [seller, setSeller] = useState("");
  const [reason, setReason] = useState("");
  const [text, setText] = useState("");
  const load = () => call({ op: "answers" })
    .then((json) => setState({ loading: false, error: "", answers: json.answers || [], admin: Boolean(json.admin), enabled: Boolean(json.enabled), runs: json.runs || [], testTo: json.testTo || "" }))
    .catch((failure) => setState((prev) => ({ ...prev, loading: false, error: failure.message })));
  useEffect(() => { load(); }, []);
  const sellers = useMemo(() => [...new Map(state.answers.map((row) => [row.by, row.byName || row.by])).entries()], [state.answers]);
  const list = useMemo(() => {
    const words = text.trim().toLowerCase();
    return state.answers.filter((row) => (!seller || row.by === seller) && (!reason || row.reason === reason) && (!words || String(row.cliente || "").toLowerCase().includes(words)));
  }, [state.answers, seller, reason, text]);
  if (state.loading) return <p className="muted">Cargando respuestas…</p>;
  if (state.error) return <p className="form-notice">{state.error}</p>;
  return (
    <section className="panel admin-questions">
      {state.admin ? <AdminCard status={state} onStatus={load} supabase={supabase} /> : null}
      <h3>Respuestas de los comerciales</h3>
      <p className="muted small">Por qué no pagó cada cliente, según su comercial (lo eligen en Ventas → Deudores). La más nueva primero.</p>
      <div className="billing-filters">
        <input value={text} onChange={(event) => setText(event.target.value)} placeholder="Buscar cliente" aria-label="Buscar cliente" />
        <select value={seller} onChange={(event) => setSeller(event.target.value)} aria-label="Comercial"><option value="">Todos los comerciales</option>{sellers.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
        <select value={reason} onChange={(event) => setReason(event.target.value)} aria-label="Motivo"><option value="">Todos los motivos</option>{MOTIVOS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
      </div>
      {list.length === 0 ? <p className="muted">{state.answers.length ? "Nada con esos filtros." : "Todavía no respondió nadie."}</p> : (
        <div className="table-scroll"><table className="billing-table">
          <thead><tr><th scope="col">Cliente</th><th scope="col">Motivo</th><th scope="col">Nota</th><th scope="col">Comercial</th><th scope="col">Cuándo</th></tr></thead>
          <tbody>{list.map((row) => (
            <tr key={row.key}>
              <td data-label="Cliente"><strong>{row.cliente || row.key}</strong><small className="muted"> {row.company}</small></td>
              <td data-label="Motivo">{row.label}{row.date ? ` · paga el ${fechaCorta(row.date)}` : ""}{row.prev?.reason ? <small className="muted"> (antes: {MOTIVOS.find(([id]) => id === row.prev.reason)?.[1]})</small> : null}</td>
              <td data-label="Nota" className="small">{row.note || "—"}</td>
              <td data-label="Comercial" className="small">{row.byName || row.by}</td>
              <td data-label="Cuándo" className="small">{when(row.at)}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </section>
  );
}
