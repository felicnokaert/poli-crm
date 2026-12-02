import { useState } from "react";
import { AccessTree } from "./AccessTree.jsx";
import { useConfirm } from "./ConfirmDialog";
import { accessAllows, editableRoles, roleAccess, roleChangesCount, roleMark, roleModuleCount, resetRole, toggleRoleAccess } from "./team-access.mjs";

const MARKS = { sumado: "sumado (no es de fábrica)", quitado: "quitado (no es de fábrica)" };

// 02/12 (Felipe): Equipo y cuentas → Perfiles. Por perfil, qué módulos y submódulos ve; cada persona arranca de su
// perfil y encima se le puede sumar o sacar algo. El Administrador ve todo siempre (no se edita).
export function RoleProfiles({ groups, changes, onSave, people = [] }) {
  const [open, setOpen] = useState("");
  const [message, setMessage] = useState("");
  const confirm = useConfirm();
  const commit = async (next) => {
    setMessage("");
    const result = await onSave(next);
    if (result && !result.ok) setMessage(`No se guardó: ${result.error}`);
  };
  const reset = async (role) => {
    const ok = await confirm({ title: "Volver a lo de fábrica", message: `«${role.label}» vuelve a ver lo de fábrica. Lo sumado o sacado a cada persona no se toca. ¿Seguro?`, confirmLabel: "Volver a lo de fábrica" });
    if (ok) commit(resetRole(changes, role.id));
  };
  return (
    <div className="role-profiles">
      <p className="muted small">Tildá qué ve cada perfil. Les cambia a todas las personas con ese perfil (salvo lo que les cambiaste a mano).</p>
      {message && <p className="demo-msg" role="status">{message}</p>}
      <ul className="role-profiles-list">
        <li>
          <div className="role-profiles-row">
            <div><strong>Administrador</strong> <span className="muted small">Ve todo, siempre.</span></div>
          </div>
        </li>
        {editableRoles().map((role) => {
          const count = roleChangesCount(changes, role.id);
          const isOpen = open === role.id;
          const using = people.filter((person) => person.role === role.id).length;
          return (
            <li key={role.id}>
              <div className="role-profiles-row">
                <div>
                  <strong>{role.label}</strong>
                  <div className="muted small">{roleModuleCount(groups, role.id, changes)} módulos · {using} persona{using === 1 ? "" : "s"}{count ? ` · ${count} cambio${count === 1 ? "" : "s"} sobre lo de fábrica` : " · como de fábrica"}</div>
                </div>
                <div className="team-access-actions">
                  <button type="button" className="secondary" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? "" : role.id)}>{isOpen ? "Cerrar" : "Qué ve"}</button>
                  {count > 0 && <button type="button" className="secondary" onClick={() => reset(role)}>Volver a lo de fábrica</button>}
                </div>
              </div>
              {isOpen && (
                <AccessTree
                  groups={groups}
                  allows={(module, child = "") => accessAllows(roleAccess(role.id, changes), module, child)}
                  onToggle={(module, child = "") => commit(toggleRoleAccess(changes, role.id, module, child))}
                  mark={(module, child = "") => MARKS[roleMark(changes, role.id, module, child)] || ""}
                  note="Perfil lo ve siempre cada uno. Lo que es solo de administradores no se puede dar desde un perfil."
                />
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
