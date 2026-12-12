import { useState } from "react";
import { ROLES } from "./poliplast-app-plan.mjs";
import { changesCount, newPerson, setRole } from "./team-access.mjs";
import { AccessTree } from "./AccessTree.jsx";
import { RoleProfiles } from "./RoleProfiles.jsx";
import { useConfirm } from "./ConfirmDialog";
import { isChannelAdmin } from "./user-channels.mjs";
import AppUsage from "./AppUsage.jsx";
import AppSpeed from "./AppSpeed.jsx";

// Poliplast App (prueba, 25/11): Equipo y cuentas. Felipe (administrador) crea cuentas con mail y rol, y a cada
// persona le suma o le saca módulos y submódulos. En la prueba se guarda en este navegador.
export function TeamAccess({ team, onChange, onRemove = null, me = "", groups, onViewAs, rolesTable = true, status = "local", roleChanges = null, onSaveRoles = null, onConfirm = null, supabase = null }) {
  const [open, setOpen] = useState("");
  const [tab, setTab] = useState("personas");
  const [busy, setBusy] = useState("");
  const confirm = useConfirm();
  // 2/12 (Felipe): ✕ para borrar cuentas que no se usan. Nunca a un administrador ni a uno mismo.
  const canRemove = (person) => Boolean(onRemove) && person.role !== "admin" && !isChannelAdmin(person.email) && person.email !== String(me).toLowerCase();
  const remove = async (person) => {
    const ok = await confirm({
      title: "Borrar cuenta",
      message: `Se borra la cuenta de ${person.name || person.email} (${person.email}). Ya no va a poder entrar y sale de esta lista. Lo que cargó (conteos, ventas, tareas) no se toca. ¿Seguro?`,
      confirmLabel: "Borrar cuenta",
      danger: true,
    });
    if (!ok) return;
    setBusy(person.email); setMessage("");
    const result = await onRemove(person);
    setBusy("");
    setMessage(result?.ok ? `Se borró la cuenta de ${person.email}.` : `No se borró: ${result?.error || "error"}`);
  };
  // 9/12 (Felipe): quien se registró con un mail sin casilla (Marcos) avisa y se confirma desde acá.
  const confirmar = async (person) => {
    const ok = await confirm({ title: "Confirmar mail", message: `Confirmás el mail de ${person.name || person.email} sin que toque el link. Hacelo solo si esa persona te avisó que se registró con ese mail.`, confirmLabel: "Confirmar mail" });
    if (!ok) return;
    setBusy(person.email); setMessage("");
    const result = await onConfirm(person);
    setBusy("");
    setMessage(result?.ok ? `Listo: ${person.email} ya puede entrar${person.role ? "" : ". Elegile un perfil para que vea algo más que su Perfil"}.` : `No se confirmó: ${result?.error || "error"}`);
  };
  const [form, setForm] = useState({ email: "", name: "", role: "comercial" });
  const [message, setMessage] = useState("");
  const commit = async (next) => {
    const result = await onChange(next);
    if (result && !result.ok) setMessage(`No se guardó: ${result.error}`);
  };
  const update = (email, change) => commit(team.map((person) => (person.email === email ? change(person) : person)));
  const add = (event) => {
    event.preventDefault();
    const result = newPerson(form);
    if (result.error) return setMessage(result.error);
    if (team.some((person) => person.email === result.person.email)) return setMessage("Esa persona ya está en la lista.");
    commit([...team, result.person]);
    setForm({ email: "", name: "", role: "comercial" });
    setMessage(`Listo: ${result.person.email} queda con el perfil ${ROLES.find((role) => role.id === result.person.role)?.label}. Cuando se registre con ese mail, entra viendo eso.`);
  };
  return (
    <section className="panel team-access">
      <span className="eyebrow">Solo administradores</span>
      <h2>Equipo y cuentas</h2>
      <p className="muted small">Cada persona tiene un perfil (lo que ve por defecto) y encima le podés sumar o sacar módulos y submódulos. Solo pueden entrar mails @grupopoliplast.com.ar. «Ver como» te muestra el menú como lo ve esa persona.</p>
      {onSaveRoles && (
        <div className="team-tabs" role="group" aria-label="Equipo y cuentas">
          <button type="button" className="secondary" aria-pressed={tab === "personas"} onClick={() => setTab("personas")}>Personas</button>
          <button type="button" className="secondary" aria-pressed={tab === "perfiles"} onClick={() => setTab("perfiles")}>Perfiles</button>
          {supabase?.from && <button type="button" className="secondary" aria-pressed={tab === "uso"} onClick={() => setTab("uso")}>Uso de la app</button>}
        </div>
      )}
      {tab === "uso" && supabase?.from ? <><AppUsage supabase={supabase} users={team} abiertoDeEntrada /><AppSpeed supabase={supabase} users={team} abiertoDeEntrada /></> : onSaveRoles && tab === "perfiles" ? <RoleProfiles groups={groups} changes={roleChanges || {}} onSave={onSaveRoles} people={team} /> : (<>
      {status === "local" && <p className="muted small">Versión de prueba: lo que cambies queda guardado en este navegador.</p>}
      {status === "cargando" && <p className="muted small">Cargando el equipo…</p>}
      {!rolesTable && <p className="demo-msg" role="status">Falta crear la tabla de roles en la base (pendiente de tu OK). Mientras tanto se guarda lo que sumás o sacás a cada uno, pero no el rol ni las cuentas nuevas.</p>}
      <form className="team-access-add" onSubmit={add}>
        <label>Mail<input type="email" value={form.email} placeholder="nombre@grupopoliplast.com.ar" onChange={(event) => setForm({ ...form, email: event.target.value })} /></label>
        <label>Nombre<input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
        <label>Perfil<select value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value })}>{ROLES.map((role) => <option key={role.id} value={role.id}>{role.label}</option>)}</select></label>
        <button type="submit" className="primary">Crear cuenta</button>
      </form>
      {message && <p className="demo-msg" role="status">{message}</p>}
      <ul className="team-access-list">
        {team.map((person) => {
          const changes = changesCount(person);
          const isOpen = open === person.email;
          return (
            <li key={person.email}>
              <div className="team-access-row">
                <div>
                  <strong>{person.name}</strong> <span className="muted small">{person.email}</span>
                  <div className="muted small">{!person.registered ? "Todavía no se registró" : person.confirmed === false ? <span className="team-unconfirmed">Se registró · mail sin confirmar</span> : "Registrada"}{changes ? ` · ${changes} cambio${changes === 1 ? "" : "s"} a mano` : ""}</div>
                </div>
                <div className="team-access-actions">
                  <select aria-label={`Perfil de ${person.name}`} value={person.role} disabled={person.email === "felipe@grupopoliplast.com.ar"} onChange={(event) => update(person.email, (current) => setRole(current, event.target.value))}>
                    {ROLES.map((role) => <option key={role.id} value={role.id}>{role.label}</option>)}
                  </select>
                  {person.role !== "admin" && <button type="button" className="secondary" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? "" : person.email)}>{isOpen ? "Cerrar" : "Qué ve"}</button>}
                  {onConfirm && person.registered && person.confirmed === false && <button type="button" className="primary" disabled={busy === person.email} onClick={() => confirmar(person)}>Confirmar mail</button>}
                  {onViewAs && <button type="button" className="secondary" onClick={() => onViewAs(person)}>Ver como</button>}
                  {canRemove(person) && <button type="button" className="secondary team-access-remove" aria-label={`Borrar la cuenta de ${person.name || person.email}`} title="Borrar cuenta" disabled={busy === person.email} onClick={() => remove(person)}>✕</button>}
                </div>
              </div>
              {isOpen && (
                <div>
                  <AccessTree person={person} groups={groups} onChange={(next) => update(person.email, () => next)} />
                  {changes > 0 && <button type="button" className="secondary" onClick={() => update(person.email, (current) => setRole(current, current.role))}>Volver a lo del perfil</button>}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      </>)}
    </section>
  );
}
