import { useEffect, useMemo, useState } from "react";
import { adminFetch } from "./admin-api.mjs";
import { MAIL_DOMAIN, MAX_RECIPIENTS, REGLA_DIAS_HABILES, isCompanyMail } from "./mail-alerts.mjs";

// Configuración → Datos → Conexiones → «Avisos por mail» (5/12, Felipe: «que se pueda configurar quiénes quieren las
// alertas y a qué mails van, uno o varios»). Todos salen desde info@. Solo administradores (lo verifica el servidor).
const when = (iso) => { try { return new Date(iso).toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); } catch { return ""; } };
const same = (a = [], b = []) => a.length === b.length && a.every((item, index) => item === b[index]);

export function AlertRow({ alert, team, busy, onSave, onReset, onTest }) {
  const [activo, setActivo] = useState(alert.activo);
  const [para, setPara] = useState(alert.para);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState("");
  // 05/12 (testeo): al guardar OTRO aviso llega la lista entera de nuevo (objetos nuevos). Antes eso borraba lo que se
  // estaba cambiando acá sin guardar. Ahora solo se vuelve a lo del servidor si cambió ESTE aviso.
  const serverKey = `${alert.activo ? 1 : 0}|${(alert.para || []).join(",")}`;
  useEffect(() => { setActivo(alert.activo); setPara(alert.para || []); }, [serverKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = activo !== alert.activo || !same(para, alert.para);
  const options = team.filter((person) => !para.includes(person.email));
  const nameOf = (email) => team.find((person) => person.email === email)?.name || "";

  function add(raw) {
    const email = String(raw || "").trim().toLowerCase();
    setError("");
    if (!email) return;
    const full = email.includes("@") ? email : `${email}@${MAIL_DOMAIN}`;
    if (!isCompanyMail(full)) { setError(`Solo mails @${MAIL_DOMAIN}.`); return; }
    if (para.includes(full)) { setTyped(""); return; }
    if (para.length >= MAX_RECIPIENTS) { setError(`Como mucho ${MAX_RECIPIENTS}.`); return; }
    setPara([...para, full]);
    setTyped("");
  }
  function save() {
    if (activo && !para.length) { setError("Prendido sin nadie: sumá al menos un mail o apagalo."); return; }
    onSave(alert.id, { activo, para });
  }

  return (
    <li className="mail-alert">
      <div className="mail-alert-head">
        <label className="mail-alert-switch">
          <input type="checkbox" checked={activo} disabled={busy} onChange={(event) => setActivo(event.target.checked)} />
          <strong>{alert.name}</strong>
        </label>
        <span className={`mail-alert-state ${activo ? "on" : "off"}`}>{activo ? "Prendido" : "Apagado"}</span>
      </div>
      <p className="muted small">{alert.description}</p>
      <div className="mail-alert-chips" aria-label={`Destinatarios de ${alert.name}`}>
        {!para.length && <span className="muted small">Nadie todavía.</span>}
        {para.map((email) => (
          <span className="mail-chip" key={email} title={email}>
            {nameOf(email) ? `${nameOf(email)} · ` : ""}{email.replace(`@${MAIL_DOMAIN}`, "@")}
            <button type="button" aria-label={`Sacar ${email}`} disabled={busy} onClick={() => setPara(para.filter((item) => item !== email))}>×</button>
          </span>
        ))}
      </div>
      <div className="mail-alert-add">
        <select aria-label="Sumar a alguien del equipo" value="" disabled={busy || !options.length} onChange={(event) => add(event.target.value)}>
          <option value="">{options.length ? "+ Sumar a alguien del equipo" : "Ya están todos"}</option>
          {options.map((person) => <option key={person.email} value={person.email}>{person.name ? `${person.name} (${person.email})` : person.email}</option>)}
        </select>
        <form onSubmit={(event) => { event.preventDefault(); add(typed); }}>
          <input type="text" aria-label="Escribir otro mail" placeholder={`otro mail @${MAIL_DOMAIN}`} value={typed} disabled={busy} onChange={(event) => setTyped(event.target.value)} />
          <button type="submit" className="secondary" disabled={busy || !typed.trim()}>Sumar</button>
        </form>
      </div>
      {error && <p className="mail-alert-error small" role="alert">{error}</p>}
      <div className="mail-alert-foot">
        <span className="muted small">
          {alert.configurado ? `Cambiado${alert.por ? ` por ${alert.por.split("@")[0]}` : ""}${alert.at ? ` el ${when(alert.at)}` : ""}.` : "Como siempre (sin cambios)."}
          {alert.configurado && alert.porDefecto?.length ? ` De siempre: ${alert.porDefecto.join(", ")}.` : ""}
        </span>
        <span className="mail-alert-actions">
          {alert.prueba && onTest && <button type="button" className="secondary" disabled={busy} onClick={() => onTest(alert.id)}>Mandarme una prueba</button>}
          {alert.configurado && <button type="button" className="ghost" disabled={busy} onClick={() => onReset(alert.id)}>Volver a lo de siempre</button>}
          <button type="button" className="primary" disabled={busy || !dirty} onClick={save}>Guardar</button>
        </span>
      </div>
    </li>
  );
}

export function MailAlerts({ supabase }) {
  const [alerts, setAlerts] = useState(null);
  const [team, setTeam] = useState([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function call(body) {
    setBusy(true); setMessage("");
    try {
      const response = await adminFetch({ action: "automation-pause", ...body });
      const data = await response.json().catch(() => null);
      if (!response.ok || data?.error) { setMessage(data?.error || "No se pudo."); return false; }
      setAlerts(data.alerts || []);
      return true;
    } catch { setMessage("Sin conexión con el servidor."); return false; } finally { setBusy(false); }
  }
  useEffect(() => { call({ op: "mail-alerts" }); /* eslint-disable-next-line */ }, []);
  useEffect(() => {
    if (!supabase?.rpc) return undefined;
    let alive = true;
    Promise.resolve(supabase.rpc("admin_list_users")).then(({ data }) => {
      if (!alive) return;
      const list = (data || []).map((user) => ({ email: String(user.email || "").toLowerCase(), name: user.name || "" })).filter((person) => isCompanyMail(person.email));
      setTeam(list.sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email)));
    }).catch(() => {});
    return () => { alive = false; };
  }, [supabase]);

  // 05/12: prueba de la rendición de caja del Mostrador: llega solo a quien la toca, con [PRUEBA].
  async function test(id) {
    if (id !== "cierre-mostrador") return;
    setBusy(true); setMessage("");
    try {
      const response = await adminFetch({ action: "automation-pause", op: "cierre-mostrador-prueba" });
      const data = await response.json().catch(() => null);
      setMessage(response.ok && data?.ok ? `Prueba enviada a ${data.para}.` : (data?.error || "No se pudo mandar la prueba."));
    } catch { setMessage("Sin conexión con el servidor."); } finally { setBusy(false); }
  }

  const prendidos = useMemo(() => (alerts || []).filter((alert) => alert.activo).length, [alerts]);

  return (
    <section className="panel mail-alerts">
      <div className="panel-head"><div><span className="eyebrow">Salen desde info@</span><h2>Avisos por mail</h2>
        <p className="muted small">Elegí quién recibe cada aviso automático: uno o varios mails del equipo. {alerts ? `${prendidos} de ${alerts.length} prendidos.` : ""}</p>
        <p className="small mail-alert-rule"><b>{REGLA_DIAS_HABILES}</b></p>
      </div></div>
      {message && <p className="mail-alert-error small" role="alert">{message}</p>}
      {!alerts && !message && <p className="muted small">Cargando…</p>}
      {alerts && (
        <ul className="mail-alert-list">
          {alerts.map((alert) => (
            <AlertRow key={alert.id} alert={alert} team={team} busy={busy}
              onSave={(id, value) => call({ op: "mail-alerts-save", config: { [id]: value } })}
              onReset={(id) => call({ op: "mail-alerts-save", config: {}, reset: [id] })}
              onTest={test} />
          ))}
        </ul>
      )}
      <p className="muted small">El aviso de deudas a cada comercial no cambia: acá solo se elige quién recibe una copia. Si info@ no está conectada, no sale ningún aviso.</p>
    </section>
  );
}
