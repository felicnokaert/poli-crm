import { useState } from "react";
import { ChevronRight, Eye, EyeOff, X } from "lucide-react";
import { useDialogFocus } from "./use-dialog-focus.js";
import { hiddenSet } from "./menu-hidden.mjs";

// 06/12 (Felipe: «quiero usarlo tranquilo y sacarme módulos que no quiero ver»): «Mi menú». Cada persona elige qué
// pantallas y pestañas ve en SU menú. No cambia permisos ni lo que ven los demás (src/menu-hidden.mjs).
// choices = menuChoices(...): [[grupo, [{ id, label, tabs: [{ key, label }] }]]].

function Switch({ shown, label, onToggle, small = false }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={shown}
      className={`menu-switch${shown ? " is-on" : ""}${small ? " is-small" : ""}`}
      onClick={onToggle}
      aria-label={`${shown ? "Ocultar" : "Mostrar"} ${label}`}
    >
      {shown ? <Eye size={small ? 15 : 17} aria-hidden="true" /> : <EyeOff size={small ? 15 : 17} aria-hidden="true" />}
      <span>{shown ? "Se ve" : "Oculto"}</span>
    </button>
  );
}

function ModuleRow({ item, hidden, onToggle, open, onOpen }) {
  const shown = !hidden.has(item.id);
  const hiddenTabs = item.tabs.filter((tab) => hidden.has(tab.key)).length;
  return (
    <li className={`menu-custom-row${shown ? "" : " is-hidden"}`}>
      <div className="menu-custom-main">
        {item.tabs.length > 0 ? (
          <button type="button" className="menu-custom-name" aria-expanded={open} onClick={onOpen}>
            <ChevronRight size={16} className="menu-custom-caret" aria-hidden="true" />
            <span>{item.label}</span>
            <small>{hiddenTabs ? `${hiddenTabs} de ${item.tabs.length} pestañas ocultas` : `${item.tabs.length} pestañas`}</small>
          </button>
        ) : (
          <span className="menu-custom-name is-plain"><span>{item.label}</span></span>
        )}
        <Switch shown={shown} label={item.label} onToggle={() => onToggle(item.id)} />
      </div>
      {open && item.tabs.length > 0 && (
        <ul className="menu-custom-tabs">
          {item.tabs.map((tab) => (
            <li key={tab.key}>
              <span>{tab.label}</span>
              <Switch small shown={!hidden.has(tab.key)} label={`${tab.label} de ${item.label}`} onToggle={() => onToggle(tab.key)} />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

export default function MenuCustomizer({ open, onClose, choices = [], value, onToggle, onShowAll, isAdmin = false }) {
  const [expanded, setExpanded] = useState("");
  const ref = useDialogFocus(open, onClose);
  if (!open) return null;
  const hidden = hiddenSet(value);
  const total = choices.reduce((sum, [, items]) => sum + items.length + items.reduce((acc, item) => acc + item.tabs.length, 0), 0);
  const count = choices.reduce((sum, [, items]) => sum + items.filter((item) => hidden.has(item.id)).length + items.reduce((acc, item) => acc + item.tabs.filter((tab) => hidden.has(tab.key)).length, 0), 0);
  return (
    <div className="modal-backdrop menu-custom-backdrop" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="menu-custom" role="dialog" aria-modal="true" aria-labelledby="menu-custom-title" ref={ref} tabIndex={-1}>
        <header className="menu-custom-head">
          <div>
            <h2 id="menu-custom-title">Mi menú</h2>
            <p>Ocultá lo que no usás. Es solo tu vista: no cambia permisos ni lo que ven los demás.</p>
          </div>
          <button type="button" className="menu-custom-close" onClick={onClose} aria-label="Cerrar Mi menú"><X size={22} aria-hidden="true" /></button>
        </header>
        <div className="menu-custom-bar">
          <span role="status">{count ? `Tenés ${count} ${count === 1 ? "cosa oculta" : "cosas ocultas"} de ${total}.` : "Estás viendo todo lo que tenés permitido."}</span>
          <button type="button" className={isAdmin ? "primary" : "secondary"} onClick={onShowAll} disabled={!count}>Mostrar todo</button>
        </div>
        <div className="menu-custom-body">
          {choices.map(([group, items]) => (
            <section key={group} className="menu-custom-group">
              <h3>{group}</h3>
              <ul>
                {items.map((item) => (
                  <ModuleRow
                    key={item.id}
                    item={item}
                    hidden={hidden}
                    onToggle={onToggle}
                    open={expanded === item.id}
                    onOpen={() => setExpanded((current) => (current === item.id ? "" : item.id))}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
        <footer className="menu-custom-foot">
          <p>Inicio y Perfil quedan siempre. Lo oculto se vuelve a mostrar acá o desde Perfil → Mi menú.</p>
          <button type="button" className="primary" onClick={onClose}>Listo</button>
        </footer>
      </section>
    </div>
  );
}
