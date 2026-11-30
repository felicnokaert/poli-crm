import { accessAllows, moduleTree, toggleAccess } from "./team-access.mjs";

// «Qué ve» de una persona (30/11): por familia (grupo del menú) → módulo → submódulos. Lo usan Configuración →
// Equipo y cuentas y Datos → Equipo y cuentas, así las dos muestran lo mismo. Los submódulos se ven siempre
// (apagados si el módulo está apagado) para que se sepa qué hay adentro.
export function AccessTree({ person, groups, onChange }) {
  const tree = moduleTree(groups);
  return (
    <>
      <div className="team-access-modules">
        {tree.map(([group, items]) => (
          <fieldset key={group}>
            <legend>{group}</legend>
            {items.map((item) => {
              const on = accessAllows(person, item.id);
              return (
                <div key={item.id} className="team-access-module">
                  <label><input type="checkbox" checked={on} onChange={() => onChange(toggleAccess(person, item.id))} /> {item.label}</label>
                  {item.children.length > 0 && (
                    <div className={`team-access-children${on ? "" : " is-off"}`}>
                      {item.children.map((child) => (
                        <label key={child}><input type="checkbox" disabled={!on} checked={on && accessAllows(person, item.id, child)} onChange={() => onChange(toggleAccess(person, item.id, child))} /> {child}</label>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </fieldset>
        ))}
      </div>
      <p className="muted small">Cómo queda la app, Equipo y cuentas y Avisos del equipo son solo de administradores. Perfil lo ve siempre cada uno. Por revisar e Historial están en pausa hasta que funcione WhatsApp.</p>
    </>
  );
}
