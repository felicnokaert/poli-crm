// Personas de contacto DENTRO de cada empresa (6/12, Felipe: Empresas y Personas de contacto unificadas).
// Se ve al desplegar una empresa en Clientes → Empresas: nombre, rol, teléfonos y mails de cada persona, y se puede
// sumar, editar, marcar la principal y quitar sin abrir la ficha. Guarda con la misma función que la ficha (onSave).
import { useState } from "react";
import { Mail, Pencil, Phone, Plus, Star, Trash2, UserRound } from "lucide-react";
import { removeClientContact, setPrimaryClientContact, updateClientContact, withClientContact } from "./client-contacts.mjs";
import { peopleOf, personError, telHref } from "./client-people.mjs";

const EMPTY = { name: "", role: "", phone: "", email: "" };

function PersonForm({ value, onChange, onSubmit, onCancel, submitLabel, error }) {
  const set = (field) => (event) => onChange({ ...value, [field]: event.target.value });
  return (
    <form className="people-form" onSubmit={(event) => { event.preventDefault(); onSubmit(); }}>
      <input aria-label="Nombre" placeholder="Nombre y apellido" value={value.name} onChange={set("name")} />
      <input aria-label="Rol o cargo" placeholder="Rol (Compras, Dueño…)" value={value.role} onChange={set("role")} />
      <input aria-label="Teléfonos" placeholder="Teléfono (varios con /)" inputMode="tel" value={value.phone} onChange={set("phone")} />
      <input aria-label="Mails" placeholder="Mail (varios con /)" type="text" inputMode="email" value={value.email} onChange={set("email")} />
      {error ? <p className="form-warning people-form-error" role="alert">{error}</p> : null}
      <div className="people-form-actions">
        <button type="submit" className="primary">{submitLabel}</button>
        <button type="button" className="secondary" onClick={onCancel}>Cancelar</button>
      </div>
    </form>
  );
}

export default function ClientPeople({ client, highlight = [], onSave = null, onOpenClient = null }) {
  const people = peopleOf(client);
  const marked = new Set(highlight.map((person) => person.id));
  const [editingId, setEditingId] = useState("");
  const [draft, setDraft] = useState(EMPTY);
  const [adding, setAdding] = useState(false);
  const [confirmId, setConfirmId] = useState("");
  const [error, setError] = useState("");
  const canEdit = typeof onSave === "function";

  const startEdit = (person) => { setAdding(false); setError(""); setConfirmId(""); setEditingId(person.id); setDraft({ name: person.name, role: person.role, phone: person.phone || person.whatsappId || "", email: person.email }); };
  const startAdd = () => { setEditingId(""); setError(""); setConfirmId(""); setDraft(EMPTY); setAdding(true); };
  const close = () => { setEditingId(""); setAdding(false); setError(""); };
  const submit = () => {
    const problem = personError(draft);
    if (problem) { setError(problem); return; }
    const clean = Object.fromEntries(Object.entries(draft).map(([key, value]) => [key, String(value || "").trim()]));
    onSave(adding ? withClientContact(client, { ...clean, source: "Clientes" }) : updateClientContact(client, editingId, clean));
    close();
  };

  return (
    <div className="client-people" aria-label={`Personas de contacto de ${client.company}`}>
      {people.length ? (
        <ul className="people-list">
          {people.map((person) => (
            <li key={person.id} className={`people-card${marked.has(person.id) ? " is-match" : ""}`}>
              {editingId === person.id ? (
                <PersonForm value={draft} onChange={setDraft} onSubmit={submit} onCancel={close} submitLabel="Guardar" error={error} />
              ) : (
                <>
                  <div className="people-head">
                    <UserRound size={16} aria-hidden="true" />
                    <strong>{person.name || "Sin nombre"}</strong>
                    {person.role ? <span className="people-role">{person.role}</span> : null}
                    {person.primary ? <span className="people-primary">Principal</span> : null}
                    {person.commercialStatus === "non-commercial" ? <span className="people-role" title="Marcado como contacto no comercial">No comercial</span> : null}
                  </div>
                  <div className="people-ways">
                    {person.phones.map((phone) => <a key={phone} href={telHref(phone)} className="people-way"><Phone size={14} aria-hidden="true" />{phone}</a>)}
                    {person.emails.map((mail) => <a key={mail} href={`mailto:${mail}`} className="people-way"><Mail size={14} aria-hidden="true" />{mail}</a>)}
                    {!person.phones.length && !person.emails.length ? <span className="muted small">Sin teléfono ni mail</span> : null}
                  </div>
                  {canEdit ? (
                    confirmId === person.id ? (
                      <div className="people-actions" role="group" aria-label="Confirmar">
                        <span className="small">¿Quitar a {person.name || "esta persona"} de {client.company}?</span>
                        <button type="button" className="danger-link" onClick={() => { onSave(removeClientContact(client, person.id)); setConfirmId(""); }}>Sí, quitar</button>
                        <button type="button" className="secondary" onClick={() => setConfirmId("")}>No</button>
                      </div>
                    ) : (
                      <div className="people-actions">
                        <button type="button" className="secondary" onClick={() => startEdit(person)}><Pencil size={14} aria-hidden="true" /> Editar</button>
                        {!person.primary ? <button type="button" className="secondary" onClick={() => onSave(setPrimaryClientContact(client, person.id))}><Star size={14} aria-hidden="true" /> Hacer principal</button> : null}
                        <button type="button" className="danger-link" onClick={() => { setConfirmId(person.id); setEditingId(""); setAdding(false); }}><Trash2 size={14} aria-hidden="true" /> Quitar</button>
                      </div>
                    )
                  ) : null}
                </>
              )}
            </li>
          ))}
        </ul>
      ) : <p className="muted small">Todavía no hay personas cargadas en esta empresa.</p>}
      {adding ? <PersonForm value={draft} onChange={setDraft} onSubmit={submit} onCancel={close} submitLabel="Sumar persona" error={error} /> : null}
      <div className="people-footer">
        {canEdit && !adding ? <button type="button" className="secondary" onClick={startAdd}><Plus size={14} aria-hidden="true" /> Sumar persona</button> : null}
        {onOpenClient ? <button type="button" className="link-button" onClick={() => onOpenClient(client.id)}>Abrir la ficha de la empresa</button> : null}
      </div>
    </div>
  );
}
