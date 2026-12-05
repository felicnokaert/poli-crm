import { CustomerBasePanel } from "./CustomerBasePanel.jsx";
import { BcraStatus } from "./BcraStatus.jsx";
import { CobranzaHistorial } from "./CobranzaReclamos.jsx";
import { ClientMemory } from "./ClientMemory.jsx";
import { ClientSellers } from "./ClientSellers.jsx";
import { PURCHASE_STATES, clientPurchaseState, ivaLabel } from "./contabilium-clients.mjs";
import { arToday } from "./ar-date.mjs";
import { MissingEmailNotice } from "./ClientEmails.jsx";
import { useEffect, useState } from "react";
import { ExternalLink, FileText, MessageCircle, MessageSquarePlus, Phone, X } from "lucide-react";
import { lastPurchaseFact, quickContactLinks, splitFacts } from "./client-quick.mjs";
import { formatDate } from "./utils.mjs";
import { Empty, Fact } from "./ui-primitives";
import { InteractionRow } from "./Interactions";
import { TaskList } from "./Tasks";
import { ClientTechnicalSuggestions } from "./ClientTechnicalSuggestions.jsx";
import {
  clientContacts,
  removeClientContact,
  setPrimaryClientContact,
  updateClientContact,
  withClientContact,
} from "./client-contacts.mjs";
import { canonicalFamily, FAMILIES } from "./families.mjs";
import { lastPurchaseForClient } from "./client-purchase-history.mjs";
import { buildCommercialGuidance } from "./commercial-guidance.mjs";
import { PIPELINE, commercialOutcome, commercialStage, cotizadorUrl as buildCotizadorUrl, useModalEscape } from "./app-shared";

export function ClientDetail({
  onQuote,
  client,
  interactions,
  tasks,
  sales,
  onClose,
  onOpenInteraction,
  onNewInteraction,
  onNewTask,
  onOpenTask,
  onToggleTask,
  onSave,
  onDelete,
  supabase,
  allClients,
  canAssignSellers = false,
  signedEmail = "",
}) {
  useModalEscape(onClose);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(client || {});
  const [newContact, setNewContact] = useState({ name: "", role: "", phone: "", email: "" });
  useEffect(() => {
    // Algunas fichas importadas tienen `family` en mayúsculas o con una
    // variante distinta a FAMILIES (ej. "CARROZADOS", "POLIURETANOS") - sin
    // esto, el <select> de abajo no encontraba ninguna opción para
    // seleccionar y guardar sin tocar este campo podía pisarlo con el
    // primer valor de la lista sin que nadie lo notara.
    setDraft(client ? { ...client, family: canonicalFamily(client.family) } : {});
  }, [client?.id]);
  if (!client) return null;
  const latest = interactions[0];
  const detectedPurchase = lastPurchaseForClient(client, sales || []);
  const nextTask = tasks
    .filter((item) => !item.done)
    .sort((a, b) => (a.dueDate || "").localeCompare(b.dueDate || ""))[0];
  const field = (name) => ({
    value: draft[name] || "",
    onChange: (event) => setDraft({ ...draft, [name]: event.target.value }),
  });
  function submit(event) {
    event.preventDefault();
    onSave({
      ...draft,
      company: draft.company.trim(),
      contact: draft.contact?.trim() || "",
      stage: commercialStage(draft.stage),
      outcome: commercialOutcome(draft),
    });
    setEditing(false);
  }
  const contacts = clientContacts(draft);
  // Link minimo hacia el cotizador (app separada, ver docs/ADR-001 en el
  // repo del cotizador) - todavia no hay una API compartida entre ambos,
  // asi que solo pasamos empresa/telefono por query string para precargar
  // el formulario del lado del cotizador cuando ese lado los lea. Si el
  // cotizador no los consume todavia, el link simplemente abre su home sin
  // romper nada.
  const primaryContact = clientContacts(client).find((item) => item.primary) || clientContacts(client)[0];
  const cotizadorUrl = buildCotizadorUrl(client.company || client.legalName, client.phone || primaryContact?.phone || primaryContact?.whatsappId);
  const guidance = buildCommercialGuidance({ client, interactions });
  const quick = quickContactLinks(client, clientContacts(client));
  const lastPurchase = lastPurchaseFact({ detected: detectedPurchase, contabiliumDate: client.contabilium?.ultimaCompra, manual: client.lastPurchase });
  // 4/12 (QA por rol): los datos sin cargar van juntos en un bloque plegable, no 15 recuadros «A confirmar».
  const facts = splitFacts([
    { label: "Tipo", value: client.sourceType },
    { label: "CUIT", value: client.cuit },
    ...(client.ivaCondition ? [{ label: "Condición de IVA", value: `${client.ivaCondition} · ${ivaLabel(client.ivaCondition)}` }] : []),
    ...(client.fiscalAddress ? [{ label: "Domicilio fiscal", value: client.fiscalAddress }] : []),
    ...(client.contabilium?.ultimaCompra ? [{ label: "Compras (Contabilium)", value: `${PURCHASE_STATES[clientPurchaseState(client, arToday())] || ""} · ${client.contabilium.compras12m} en 12 meses · ${(client.contabilium.empresas || []).join(", ")}` }] : []),
    { label: "Teléfono", value: client.phone },
    { label: "Email", value: client.email },
    { label: "Familia", value: client.family },
    { label: "Ubicación", value: [client.city, client.province].filter(Boolean).join(", ") },
    { label: "Última compra", value: lastPurchase.value },
    { label: "Compras", value: client.totalPurchases },
    { label: "Producto principal", value: client.mainProduct },
    { label: "Producto potencial", value: client.productPotential },
    { label: "Proveedor actual", value: client.currentSupplier },
    { label: "Aplica PU/Poliurea", value: client.puApplicationType },
    { label: "Máquina / pistola", value: client.machine },
    { label: "Zonas de trabajo", value: client.workZones },
    { label: "Sistemas PU/mes", value: client.systemsPerMonth },
    { label: "Decisor", value: client.decisionMaker },
    { label: "Fuente", value: client.source },
    { label: "Recompra", value: client.repurchaseDate ? `${formatDate(client.repurchaseDate)} · ${client.repurchaseTrigger || "sin motivo anotado"}` : client.repurchaseTrigger },
    ...(client.lossReason ? [{ label: "Motivo de pausa/pérdida", value: client.lossReason }] : []),
  ]);
  function changeContact(contactId, fieldName, value) {
    setDraft((current) => updateClientContact(current, contactId, { [fieldName]: value }));
  }
  function addContact() {
    if (!newContact.name.trim() && !newContact.phone.trim() && !newContact.email.trim()) return;
    setDraft((current) => withClientContact(current, newContact));
    setNewContact({ name: "", role: "", phone: "", email: "" });
  }
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <section className="modal client-detail">
        <div className="modal-head">
          <div>
            <span className="eyebrow">Ficha comercial editable</span>
            <h2>{client.company}</h2>
            <p>
              {client.contact || "Contacto pendiente"} ·{" "}
              {client.temperature || "Tibio"} ·{" "}
              {client.pipelineActive === false
                ? "En cartera"
                : client.stage || "Nuevo"}
            </p>
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="Cerrar ficha"
            onClick={onClose}
          >
            <X />
          </button>
        </div>
        {!editing && (
          <div className="client-quick-actions" aria-label="Acciones rápidas">
            {quick.call ? <a className="secondary" href={quick.call} title={`Llamar al ${quick.callLabel}`}><Phone size={16} aria-hidden="true" /> Llamar</a> : null}
            {quick.whatsapp ? <a className="secondary" href={quick.whatsapp} target="_blank" rel="noreferrer"><MessageCircle size={16} aria-hidden="true" /> WhatsApp</a> : null}
            {onQuote ? (
              <button type="button" className="secondary" onClick={() => onQuote(client)} title="Abre el cotizador con esta empresa elegida. Al guardar la cotización se marca sola la fecha de «Coticé hoy» (no es una venta).">
                <FileText size={16} aria-hidden="true" /> Cotizar
              </button>
            ) : (
              <a className="secondary" href={cotizadorUrl} target="_blank" rel="noreferrer" title="Abre el cotizador en otra pestaña con esta empresa elegida.">
                <ExternalLink size={16} aria-hidden="true" /> Cotizar
              </a>
            )}
            <button className="primary" type="button" onClick={() => onNewInteraction(client)}>
              <MessageSquarePlus size={16} aria-hidden="true" /> Registrar conversación
            </button>
          </div>
        )}
        <div className="review-controls">
          <span>
            Clasificación: <strong>{client.sourceType || "A confirmar"}</strong>
          </span>
          <div>
            <button type="button" className="secondary" onClick={() => onSave({ ...client, sourceType: "Cliente activo" })}>
              Es cliente
            </button>
            <button type="button" className="secondary" onClick={() => onSave({ ...client, sourceType: "Prospecto de inteligencia comercial" })}>
              Es prospecto
            </button>
            <button type="button" className="secondary" onClick={() => onSave({ ...client, sourceType: "No corresponde" })}>
              No corresponde
            </button>
          </div>
        </div>
        <CustomerBasePanel supabase={supabase} client={client} allClients={allClients} />
        <div className="review-controls">
          <span>
            Última cotización:{" "}
            <strong>{client.lastQuotedAt ? formatDate(client.lastQuotedAt) : "Sin registrar"}</strong>
          </span>
          <div>
            <button
              type="button"
              className="secondary"
              onClick={() => onSave({ ...client, lastQuotedAt: new Date().toISOString() })}
              title="Guarda solo la fecha, no el presupuesto en sí - para saber cuándo hacer seguimiento sin tener que adjuntar nada de Contabilium"
            >
              Marqué que coticé hoy
            </button>

          </div>
        </div>
        {!editing && (
          <div className="commercial-guidance">
            <div className="commercial-guidance-head">
              <div><span className="eyebrow">Sugerencias para vender</span><h3>Cómo avanzar con esta cuenta</h3></div>
              <span className="guidance-stage">{guidance.stage.label}</span>
            </div>
            <div className="guidance-grid">
              <article><span>Objetivo de etapa</span><strong>{guidance.stage.objective}</strong><p>{guidance.stage.advanceWhen}</p></article>
              <article><span>Perfil sugerido</span><strong>{guidance.playbook?.label || "Pendiente de definir"}</strong><p>{guidance.playbook?.motivation || "Completá la familia o industria para recomendar un playbook."}</p></article>
              <article><span>{guidance.objection ? "Objeción detectada" : "Próxima pregunta"}</span><strong>{guidance.objection?.label || guidance.nextQuestion}</strong>{(() => { const hint = guidance.objection ? guidance.objection.explore : guidance.playbook?.nextStep || "Conseguir contexto antes de recomendar."; return hint && hint !== (guidance.objection?.label || guidance.nextQuestion) ? <p>{hint}</p> : null; })()}</article>
            </div>
            {guidance.objection && <div className="guidance-response"><strong>Respuesta a construir con E-C-E-R-A</strong><p>{guidance.objection.response}</p><small>Escuchar → Confirmar → Explorar → Responder → Acordar. No enviar automáticamente.</small></div>}
            {!!guidance.crossSellFamilies.length && <p className="guidance-cross-sell"><strong>Venta cruzada posible:</strong> {guidance.crossSellFamilies.join(" · ")}. Confirmar necesidad antes de ofrecer.</p>}
            <details><summary>Por qué aparece esta sugerencia</summary><ul>{guidance.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul><p>Fuente: {guidance.source}</p></details>
          </div>
        )}
        {!editing && client && <ClientTechnicalSuggestions key={client.id} client={client} boughtProducts={lastPurchaseForClient(client, sales || [])?.products || []} />}
        {editing ? (
          <form onSubmit={submit}>
            <div className="form-grid">
              <label>
                Empresa
                <input required {...field("company")} />
              </label>
              <label>
                Razón social
                <input {...field("legalName")} />
              </label>
              <label>
                CUIT
                <input {...field("cuit")} />
              </label>
              <div className="span-2 contact-editor">
                <div className="contact-editor-head">
                  <div>
                    <strong>Personas y medios de contacto</strong>
                    <p>Todos pertenecen a esta misma empresa. Elegí cuál se muestra como contacto principal.</p>
                  </div>
                </div>
                <div className="contact-editor-list">
                  {contacts.map((contact) => (
                    <div className="contact-editor-row" key={contact.id}>
                      <input aria-label="Nombre del contacto" placeholder="Nombre" value={contact.name} onChange={(event) => changeContact(contact.id, "name", event.target.value)} />
                      <input aria-label="Cargo del contacto" placeholder="Cargo / área" value={contact.role} onChange={(event) => changeContact(contact.id, "role", event.target.value)} />
                      <input aria-label="Teléfono del contacto" placeholder="Teléfono" value={contact.phone || contact.whatsappId} onChange={(event) => changeContact(contact.id, "phone", event.target.value)} />
                      <input aria-label="Email del contacto" placeholder="Email" type="email" value={contact.email} onChange={(event) => changeContact(contact.id, "email", event.target.value)} />
                      <select aria-label="Clasificación comercial del contacto" value={contact.nonCommercialCategory || ""} onChange={(event) => {
                        const category = event.target.value;
                        setDraft((current) => updateClientContact(current, contact.id, { nonCommercialCategory: category, commercialStatus: category ? "non-commercial" : "commercial" }));
                      }}>
                        <option value="">Contacto comercial</option>
                        <option>Equipo interno</option>
                        <option>Familiar / personal</option>
                        <option>Proveedor / colaborador</option>
                        <option>Otro no comercial</option>
                      </select>
                      <button className={contact.primary ? "primary contact-primary" : "secondary contact-primary"} type="button" onClick={() => setDraft((current) => setPrimaryClientContact(current, contact.id))}>
                        {contact.primary ? "Principal" : "Hacer principal"}
                      </button>
                      <button className="text-danger" type="button" onClick={() => setDraft((current) => removeClientContact(current, contact.id))}>Quitar</button>
                    </div>
                  ))}
                  <div className="contact-editor-row new-contact">
                    <input aria-label="Nombre del contacto nuevo" placeholder="Nueva persona" value={newContact.name} onChange={(event) => setNewContact({ ...newContact, name: event.target.value })} />
                    <input aria-label="Cargo del contacto nuevo" placeholder="Cargo / área" value={newContact.role} onChange={(event) => setNewContact({ ...newContact, role: event.target.value })} />
                    <input aria-label="Teléfono del contacto nuevo" placeholder="Teléfono" value={newContact.phone} onChange={(event) => setNewContact({ ...newContact, phone: event.target.value })} />
                    <input aria-label="Email del contacto nuevo" placeholder="Email" type="email" value={newContact.email} onChange={(event) => setNewContact({ ...newContact, email: event.target.value })} />
                    <span className="contact-classification-placeholder">Comercial</span>
                    <button className="secondary" type="button" onClick={addContact}>Agregar contacto</button>
                  </div>
                </div>
              </div>
              <label className="span-2">
                Sitio web
                <input {...field("website")} />
              </label>
              <label>
                Provincia
                <input {...field("province")} />
              </label>
              <label>
                Ciudad
                <input {...field("city")} />
              </label>
              <label>
                Familia
                <select {...field("family")}>
                  {FAMILIES.map((item) => (
                    <option key={item}>{item}</option>
                  ))}
                </select>
              </label>
              <label>
                Tipo de cliente (mapa)
                {/* Marca a la persona como aplicador/inyección/etc.: el mapa de cobertura
                    (Cartera > Mapa) le pone pin y lo cuenta en el alcance según su
                    Provincia y Ciudad. "Automático" usa lo que compra (ver client-type.mjs). */}
                <select
                  value={draft.tipoCliente || ""}
                  onChange={(event) => setDraft({ ...draft, tipoCliente: event.target.value })}
                >
                  <option value="">Automático (según lo que compra)</option>
                  <option value="aplicador">Aplicador</option>
                  <option value="inyeccion">Inyección</option>
                  <option value="fabricante">Fabricante</option>
                  <option value="no_aplica">Compra y no aplica</option>
                  <option value="otro">Otro</option>
                </select>
              </label>
              <label>
                Tipo de registro
                <select {...field("sourceType")}>
                  <option>Cliente histórico</option>
                  <option>Relevamiento activo</option>
                  <option>Prospecto de inteligencia comercial</option>
                  <option>Cliente activo</option>
                  <option>A confirmar</option>
                  <option>No corresponde</option>
                </select>
              </label>
              <label>
                Temperatura
                <select {...field("temperature")}>
                  <option>Frío</option>
                  <option>Tibio</option>
                  <option>Caliente</option>
                </select>
              </label>
              <label>
                Etapa
                <select value={commercialStage(draft.stage)} onChange={(event) => setDraft({ ...draft, stage: event.target.value })}>
                  {PIPELINE.map((item) => (
                    <option key={item}>{item}</option>
                  ))}
                </select>
              </label>
              <label>
                Resultado
                <select value={commercialOutcome(draft)} onChange={(event) => setDraft({ ...draft, outcome: event.target.value })}>
                  <option>Abierto</option>
                  <option>Ganado</option>
                  <option>Perdido</option>
                  <option>Pausado</option>
                </select>
              </label>
              <label>
                Prioridad
                <input {...field("priority")} />
              </label>
              <label>
                Proveedor actual
                <input {...field("currentSupplier")} />
              </label>
              <label>
                Decisor / quién aprueba
                <input {...field("decisionMaker")} />
              </label>
              <label>
                Producto principal
                <input {...field("mainProduct")} />
              </label>
              <label>
                Producto a ofrecer
                <input {...field("productPotential")} />
              </label>
              <label>
                Aplica poliuretano / poliurea
                <select {...field("puApplicationType")}>
                  <option value="">No aplica</option>
                  <option>Poliuretano</option>
                  <option>Poliurea</option>
                  <option>Ambos</option>
                </select>
              </label>
              <label>
                Máquina / pistola
                <input {...field("machine")} placeholder="Ej: Fusion AP, Gasper" />
              </label>
              <label>
                Zonas de trabajo
                <input {...field("workZones")} placeholder="Ej: Tandil, sur de Bs As" />
              </label>
              <label>
                Sistemas PU por mes
                <input {...field("systemsPerMonth")} placeholder="Conjuntos de 470kg poliol+isocianato" />
              </label>
              <label>
                Última compra (manual, no se toca sola)
                <input {...field("lastPurchase")} placeholder="Ej: en efectivo en el local, sin factura" />
              </label>
              <label>
                Total de compras
                <input {...field("totalPurchases")} />
              </label>
              <label>
                Fecha estimada de recompra
                <input type="date" {...field("repurchaseDate")} />
              </label>
              <label className="span-2">
                Disparador de recompra
                <input {...field("repurchaseTrigger")} />
              </label>
              <label className="span-2">
                Observaciones
                <textarea {...field("notes")} />
              </label>
              {["Pausado", "Perdido"].includes(commercialOutcome(draft)) && (
                <label className="span-2">
                  Motivo de {commercialOutcome(draft).toLowerCase()}
                  <input required {...field("lossReason")} />
                </label>
              )}
            </div>
            <div className="modal-actions">
              <button
                className="secondary"
                type="button"
                onClick={() => {
                  setDraft(client);
                  setEditing(false);
                }}
              >
                Cancelar
              </button>
              <button className="primary" type="submit">
                Guardar cambios
              </button>
            </div>
          </form>
        ) : (
          <>
            <div className="call-brief">
              <article>
                <span>Última conversación</span>
                <strong>{latest?.summary || "Sin resumen registrado"}</strong>
                <p>{latest?.need || "Necesidad a confirmar"}</p>
              </article>
              <article>
                <span>Próximo paso</span>
                <strong>
                  {nextTask?.title ||
                    client.nextAction ||
                    "Sin seguimiento pendiente"}
                </strong>
                <p>
                  {nextTask
                    ? formatDate(nextTask.dueDate)
                    : client.nextDate
                      ? formatDate(client.nextDate)
                      : "Definir en el próximo contacto"}
                </p>
              </article>
            </div>
            <MissingEmailNotice client={client} supabase={supabase} onSave={onSave} />
            <ClientSellers supabase={supabase} client={client} canEdit={canAssignSellers} who={signedEmail} />
            <BcraStatus cuit={client.cuit} supabase={supabase} />
            <CobranzaHistorial supabase={supabase} client={client} />
            <ClientMemory supabase={supabase} cuit={client.cuit || ""} name={client.legalName || client.company || ""} otherName={client.legalName ? client.company || "" : ""} client={client} />
            <div className="client-facts">
              {facts.filled.map((fact) => <Fact key={fact.label} label={fact.label} value={fact.value} />)}
            </div>
            {facts.missing.length > 0 && (
              <details className="client-facts-missing">
                <summary>Datos por completar ({facts.missing.length})</summary>
                <p className="muted small">{facts.missing.map((fact) => fact.label).join(" · ")}. Cargalos con «Editar ficha».</p>
              </details>
            )}
            {clientContacts(client).length > 0 && (
              <div className="detail-block">
                <span>Personas y medios de contacto</span>
                <div className="contact-summary-list">
                  {clientContacts(client).map((contact) => (
                    <div className="contact-summary" key={contact.id}>
                      <strong>{contact.name || "Persona sin nombre"}{contact.primary ? " · Principal" : ""}</strong>
                      <p>{[contact.role, contact.phone || contact.whatsappId, contact.email].filter(Boolean).join(" · ") || "Datos pendientes"}</p>
                      {contact.nonCommercialCategory && <span className="contact-status">No comercial · {contact.nonCommercialCategory}</span>}
                    </div>
                  ))}
                </div>
              </div>
            )}
            {client.notes && (
              <div className="detail-block">
                <span>Observaciones</span>
                <p>{client.notes}</p>
              </div>
            )}
            <div className="modal-actions client-actions">
              <button className="secondary" type="button" onClick={onClose}>
                Cerrar
              </button>
              <button
                className="secondary"
                type="button"
                onClick={() => setEditing(true)}
              >
                Editar ficha
              </button>
              <button
                className="secondary"
                type="button"
                onClick={() =>
                  onSave({
                    ...client,
                    pipelineActive: client.pipelineActive === false,
                  })
                }
              >
                {/* "En seguimiento" reemplaza a Cuentas activas (sacada del menú el 16/10): de esta marca
                    dependen las tareas automáticas de "Retomar contacto". */}
                {client.pipelineActive === false
                  ? "Marcar en seguimiento"
                  : "Dejar de seguir"}
              </button>
              <button
                className="secondary"
                type="button"
                onClick={() => onNewTask(client)}
              >
                Nueva tarea
              </button>
            </div>
            {onOpenTask && (
              <div className="history">
                <h3>Tareas de esta empresa</h3>
                <TaskList
                  items={tasks}
                  onToggle={onToggleTask}
                  onOpen={(id) => {
                    onClose();
                    onOpenTask(id);
                  }}
                  emptyText="Sin tareas registradas para esta empresa."
                />
              </div>
            )}
            <div className="history">
              <h3>Historial</h3>
              {interactions.length ? (
                interactions.map((item) => (
                  <InteractionRow
                    item={item}
                    expanded
                    key={item.id}
                    liveTemperature={client.temperature}
                    onOpen={(id) => {
                      onClose();
                      onOpenInteraction(id);
                    }}
                  />
                ))
              ) : (
                <Empty text="Sin conversaciones registradas." />
              )}
            </div>
            {onDelete && (
              <div className="client-danger-zone">
                <span>Borra la ficha de la app. No toca Contabilium.</span>
                <button
                  className="danger-link"
                  type="button"
                  onClick={async () => {
                    if (await onDelete(client.id)) onClose();
                  }}
                >
                  Eliminar cliente
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
