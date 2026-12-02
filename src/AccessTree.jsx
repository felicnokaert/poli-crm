import { accessAllows, moduleTree, personMark, toggleAccess } from "./team-access.mjs";

const PERSON_MARKS = { sumado: "sumado a mano", quitado: "quitado a mano" };

// «Qué ve» por familia (grupo del menú) → módulo → submódulos. Se usa para una PERSONA (person + onChange, como
// siempre) y para un PERFIL (allows + onToggle + mark, Equipo y cuentas → Perfiles). Los submódulos se ven siempre
// (apagados si el módulo está apagado) para que se sepa qué hay adentro.
export function AccessTree({ person, groups, onChange, allows, onToggle, mark, note }) {
  const tree = moduleTree(groups);
  const isOn = allows || ((module, child = "") => accessAllows(person, module, child));
  const toggle = onToggle || ((module, child = "") => onChange(toggleAccess(person, module, child)));
  const markOf = mark || ((module, child = "") => PERSON_MARKS[personMark(person, module, child)] || "");
  const badge = (text) => (text ? <span className={`access-mark ${/quitado/.test(text) ? "is-off" : "is-on"}`}>{text}</span> : null);
  return (
    <>
      <div className="team-access-modules">
        {tree.map(([group, items]) => (
          <fieldset key={group}>
            <legend>{group}</legend>
            {items.map((item) => {
              const on = isOn(item.id);
              return (
                <div key={item.id} className="team-access-module">
                  <div className="access-row"><label><input type="checkbox" checked={on} onChange={() => toggle(item.id)} /> {item.label}</label>{badge(markOf(item.id))}</div>
                  {item.children.length > 0 && (
                    <div className={`team-access-children${on ? "" : " is-off"}`}>
                      {item.children.map((child) => (
                        <div key={child} className="access-row"><label><input type="checkbox" disabled={!on} checked={on && isOn(item.id, child)} onChange={() => toggle(item.id, child)} /> {child}</label>{badge(markOf(item.id, child))}</div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </fieldset>
        ))}
      </div>
      <p className="muted small">{note || "Cómo queda la app, Equipo y cuentas y Avisos del equipo son solo de administradores. Perfil lo ve siempre cada uno. Por revisar e Historial están en pausa hasta que funcione WhatsApp."}</p>
    </>
  );
}
