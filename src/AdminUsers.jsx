import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, UserX, Users } from "lucide-react";
import { useConfirm } from "./ConfirmDialog";
import { NAV_GROUPS } from "./AppSidebar.jsx";
import { AccessTree } from "./AccessTree.jsx";
import { changesCount, overrideChanges, overridesFromRows } from "./team-access.mjs";
import { ROLES, ROLES_PENDING_DB } from "./poliplast-app-plan.mjs";
import { RoleProfiles } from "./RoleProfiles.jsx";
import { useRoleAccess } from "./role-access-store.js";
import { CajasAccesoEditor } from "./CajasAccesoEditor.jsx";
import AppUsage from "./AppUsage.jsx";
import AppSpeed from "./AppSpeed.jsx";

const fmt = (iso) => (iso ? new Date(iso).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" }) : "—");
const DAY = 86400000;

// Equipo y cuentas (24/10): quién se registró, cuándo entró por última vez y qué ve cada persona. Un solo panel:
// cada fila tiene "Qué ve" (módulos y submódulos, por defecto todo) y "Borrar". Solo para administradores.
export function AdminUsers({ supabase, session, adminEmails = [] }) {
  const confirm = useConfirm();
  const [users, setUsers] = useState(null);
  const [rows, setRows] = useState([]);
  const [roles, setRoles] = useState({});
  const [open, setOpen] = useState("");
  const [message, setMessage] = useState("");
  const [busyId, setBusyId] = useState("");
  const [showProfiles, setShowProfiles] = useState(false);
  const roleStore = useRoleAccess({ online: Boolean(supabase?.from), supabase, email: session?.user?.email || "" });

  async function load() {
    const { data, error } = await supabase.rpc("admin_list_users");
    if (error) { setMessage("No se pudo cargar la lista de usuarios."); setUsers([]); return; }
    setUsers(data || []);
    if (supabase.from) {
      const access = await supabase.from("module_access").select("email, module, allowed");
      if (access.error) setMessage("Falta crear la tabla de permisos (module_access): pedile a Claude que la aplique.");
      else setRows(access.data || []);
      const roleRows = await supabase.from("app_user_roles").select("email, role");
      if (!roleRows.error) setRoles(Object.fromEntries((roleRows.data || []).map((row) => [String(row.email).toLowerCase(), row.role])));
    }
  }
  useEffect(() => { load(); }, []);

  const isAdmin = (user) => adminEmails.includes(String(user.email || "").toLowerCase());
  const lower = (email) => String(email || "").toLowerCase();
  // Lo mismo que Configuración → Equipo y cuentas: rol + lo sumado o sacado a mano (module_access true/false).
  const personOf = (user) => ({ email: lower(user.email), role: roles[lower(user.email)] || "", overrides: overridesFromRows(rows.filter((row) => lower(row.email) === lower(user.email))) });
  const summary = useMemo(() => {
    const list = users || [];
    const now = Date.now();
    return {
      total: list.length,
      unconfirmed: list.filter((user) => !user.confirmed).length,
      idle: list.filter((user) => user.last_sign_in_at && now - Date.parse(user.last_sign_in_at) > 30 * DAY).length,
      never: list.filter((user) => !user.last_sign_in_at).length,
    };
  }, [users]);

  async function remove(user) {
    const ok = await confirm({
      title: "Borrar usuario",
      message: `Se borra el acceso de ${user.email}${user.name ? ` (${user.name})` : ""}. Ya no va a poder entrar. Sus datos guardados no se tocan. ¿Seguro?`,
      confirmLabel: "Borrar usuario",
      danger: true,
    });
    if (!ok) return;
    setBusyId(user.id); setMessage("");
    try {
      const response = await fetch("/api/admin-users", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session?.access_token}` }, body: JSON.stringify({ userId: user.id }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "No se pudo borrar.");
      setMessage(`Se borró a ${user.email}.`);
      await load();
    } catch (error) {
      setMessage(error.message || "No se pudo borrar.");
    }
    setBusyId("");
  }

  // El tilde cambia al instante; si el servidor lo rechaza se vuelve atrás y se avisa.
  async function saveAccess(user, next) {
    const email = lower(user.email);
    const before = rows;
    const { upserts, deletes } = overrideChanges(personOf(user).overrides, next.overrides);
    setMessage("");
    setRows([...rows.filter((row) => lower(row.email) !== email), ...Object.entries(next.overrides).map(([module, allowed]) => ({ email, module, allowed }))]);
    try {
      if (upserts.length) {
        const { error } = await supabase.from("module_access").upsert(upserts.map((row) => ({ email, ...row, updated_at: new Date().toISOString() })), { onConflict: "email,module" });
        if (error) throw error;
      }
      if (deletes.length) {
        const { error } = await supabase.from("module_access").delete().eq("email", email).in("module", deletes);
        if (error) throw error;
      }
    } catch {
      setRows(before);
      setMessage("No se pudo guardar el cambio; quedó como estaba.");
    }
  }
  const resetAccess = (user) => saveAccess(user, { ...personOf(user), overrides: {} });

  // Perfil (rol) de cada persona: Comercial, Jefe de depósito, Expedición, Administrativo o Administrador.
  // Cambiar el perfil borra lo sumado o sacado a mano (arranca limpio de lo del perfil), igual que en Configuración.
  async function changeRole(user, role) {
    const email = lower(user.email);
    const person = personOf(user);
    if (role === person.role) return;
    if (changesCount(person) > 0) {
      const ok = await confirm({ title: "Cambiar el perfil", message: `${user.name || email} tiene ${changesCount(person)} cambio(s) hechos a mano en «Qué ve». Al cambiar el perfil se borran y ve lo del perfil nuevo. ¿Seguro?`, confirmLabel: "Cambiar perfil" });
      if (!ok) return;
    }
    const beforeRoles = roles;
    setRoles({ ...roles, [email]: role });
    setMessage("");
    const { error } = await supabase.from("app_user_roles").upsert({ email, role, full_name: user.name || "", updated_at: new Date().toISOString() }, { onConflict: "email" });
    if (error) {
      setRoles(beforeRoles);
      // 1/12: Gerencia y Jefe de ventas necesitan que la base acepte los perfiles nuevos (cambio que aprueba Felipe).
      setMessage(ROLES_PENDING_DB.has(role) ? `La base todavía no acepta el perfil «${ROLES.find((item) => item.id === role)?.label}»: falta aplicar un cambio que aprueba Felipe. Mientras tanto se puede probar con «Ver la app como».` : "No se pudo guardar el perfil; quedó como estaba.");
      return;
    }
    if (changesCount(person) > 0) await saveAccess(user, { ...person, role, overrides: {} });
    setMessage(`${user.name || email} ahora es ${ROLES.find((item) => item.id === role)?.label}.`);
  }

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <span className="eyebrow">Solo para Felipe</span>
          <h2><Users size={18} /> Equipo y cuentas {users ? `(${users.length})` : ""}</h2>
          <p>Quién se registró en la app y qué ve cada persona. En "Qué ve" tildás o destildás módulos y submódulos, ordenados por familia como en el menú . Cada persona tiene un perfil y arranca viendo lo de ese perfil (lo que ve cada perfil se cambia en «Perfiles»); encima se le puede sumar o sacar algo a mano. Ojo: el perfil «Administrador» ve todos los módulos, pero las funciones de administrador de verdad (Precios y condiciones, borrar usuarios, conexiones, Por revisar) siguen siendo solo de los administradores fijos. Esto oculta pantallas y pestañas; los datos delicados además los protege la base.</p>
        </div>
      </div>
      {supabase?.from && <AppUsage supabase={supabase} users={users || []} />}
      {supabase?.from && <AppSpeed supabase={supabase} users={users || []} />}
      <button type="button" className="secondary" aria-expanded={showProfiles} onClick={() => setShowProfiles(!showProfiles)}>
        {showProfiles ? <ChevronDown size={14} /> : <ChevronRight size={14} />} Perfiles: qué ve cada uno
      </button>
      {showProfiles && <RoleProfiles groups={NAV_GROUPS} changes={roleStore.changes} onSave={roleStore.save} people={Object.values(roles).map((role) => ({ role }))} />}
      {message && <div className="system-message">{message}</div>}
      {users === null && <p className="muted">Cargando…</p>}
      {users && users.length === 0 && !message && <p className="muted">No hay usuarios para mostrar.</p>}
      {users && users.length > 0 && (
        <p className="muted small">
          {summary.total} cuentas
          {summary.unconfirmed ? ` · ${summary.unconfirmed} por confirmar su mail` : ""}
          {summary.never ? ` · ${summary.never} nunca ingresaron` : ""}
          {summary.idle ? ` · ${summary.idle} sin ingresar hace más de 30 días` : ""}.
        </p>
      )}
      {users && users.length > 0 && (
        <div className="admin-users">
          {users.map((user) => {
            const admin = isAdmin(user);
            const person = personOf(user);
            const changes = admin ? 0 : changesCount(person);
            const roleLabel = ROLES.find((role) => role.id === person.role)?.label;
            const expanded = open === user.id && !admin;
            return (
              <article key={user.id} className="admin-user-card">
                <div className="admin-user-row">
                  <div>
                    <strong>{user.name || "(sin nombre cargado)"}</strong>
                    <span className="muted small">{user.email}</span>
                    <span className="muted small">Se registró el {fmt(user.created_at)} · último ingreso {fmt(user.last_sign_in_at)}{user.confirmed ? "" : " · mail sin confirmar"}</span>
                  </div>
                  {admin ? <span className="pill ok">Administrador</span> : (
                    <div className="admin-user-actions">
                      <select aria-label={`Perfil de ${user.name || user.email}`} value={person.role} onChange={(event) => changeRole(user, event.target.value)}>
                        {!person.role && <option value="">Sin perfil (ve todo menos lo nuevo)</option>}
                        {ROLES.map((role) => <option key={role.id} value={role.id}>{role.label}{ROLES_PENDING_DB.has(role.id) ? " (falta habilitarlo en la base)" : ""}</option>)}
                      </select>
                      <button type="button" className="secondary" aria-expanded={expanded} onClick={() => setOpen(expanded ? "" : user.id)}>
                        {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />} Qué ve{changes ? ` (${changes} cambio${changes === 1 ? "" : "s"} a mano)` : " (lo del perfil)"}
                      </button>
                      <button type="button" className="secondary" disabled={busyId === user.id} onClick={() => remove(user)}><UserX size={14} /> Borrar</button>
                    </div>
                  )}
                </div>
                {expanded && (
                  <div className="admin-user-access">
                    <AccessTree person={person} groups={NAV_GROUPS} onChange={(next) => saveAccess(user, next)} />
                    {supabase?.schema && <CajasAccesoEditor supabase={supabase} email={user.email} por={session?.user?.email || ""} />}
                    {changes > 0 && <button type="button" className="ghost" onClick={() => resetAccess(user)}>{roleLabel ? `Volver a lo del perfil (${roleLabel})` : "Restablecer: sin cambios a mano"}</button>}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
