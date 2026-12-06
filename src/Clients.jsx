import { memo, useEffect, useMemo, useState } from "react";
import { MERGE_UNDO_DAYS, canUndoMerge, mergeUndoDaysLeft } from "./workspace.mjs";
import { Search } from "lucide-react";
import { formatDate } from "./utils.mjs";
import { Empty } from "./ui-primitives";
import { clientContacts } from "./client-contacts.mjs";
import { applyDuplicateReviewDecisions, detectDuplicateClientCandidates } from "./duplicate-candidates.mjs";
import { canonicalFamily } from "./families.mjs";
import { PURCHASE_STATES, clientPurchaseState, lacksPhoneAndEmail } from "./contabilium-clients.mjs";
import { arToday } from "./ar-date.mjs";
import { HEALTH_FILTERS, matchesHealth } from "./client-health.mjs";
import { HealthChip } from "./ClientHealth.jsx";

function ClientsBase({ health = null, clients, query, setQuery, onNewClient, onOpenClient, onMergeClients, mergeLogs = [], onUndoMerge, duplicateReviewDecisions = [], onMarkNotDuplicate, onPostponeDuplicate, searchInputRef }) {
  const [family, setFamily] = useState("Todas");
  const [portfolio, setPortfolio] = useState("Todos");
  const [contact, setContact] = useState("Todos");
  const [review, setReview] = useState("Por validar");
  const [purchases, setPurchases] = useState("Todas");
  const [healthFilter, setHealthFilter] = useState("");
  const healthIndex = health?.index;
  const [showDuplicates, setShowDuplicates] = useState(false);
  const today = arToday();
  const [page, setPage] = useState(1);
  const pageSize = 50;
  const duplicateCandidates = useMemo(
    // Las empresas del directorio del equipo (las trae cada uno, o quedaron de una copia) las depura
    // Felipe en su cuenta: al resto no se le piden "posibles duplicados" que no son suyos.
    () => applyDuplicateReviewDecisions(detectDuplicateClientCandidates(clients.filter((client) => client.source !== "Directorio del equipo" && !client.virtual)), duplicateReviewDecisions),
    [clients, duplicateReviewDecisions],
  );
  const duplicateCounts = duplicateCandidates.reduce(
    (counts, candidate) => ({ ...counts, [candidate.confidence]: counts[candidate.confidence] + 1 }),
    { high: 0, medium: 0, low: 0 },
  );
  const families = [
    "Todas",
    ...new Set(clients.map((client) => canonicalFamily(client.family) || "Sin definir")),
  ];
  const visible = clients.filter(
    (client) =>
      (!healthFilter || matchesHealth(healthIndex?.get(client.id), healthFilter)) &&
      (family === "Todas" || (canonicalFamily(client.family) || "Sin definir") === family) &&
      (portfolio === "Todos" ||
        (portfolio === "Activos"
          ? client.pipelineActive !== false
          : client.pipelineActive === false)) &&
      (contact === "Todos" ||
        (contact === "Con contacto"
          ? Boolean(client.phone || client.email || client.contact)
          : contact === "Sin mail"
            ? !String(client.email || "").trim()
            : contact === "Sin teléfono"
              ? !String(client.phone || "").trim()
              : contact === "Sin mail ni teléfono"
            ? lacksPhoneAndEmail(client)
            : !client.phone && !client.email && !client.contact)) &&
      (purchases === "Todas" ||
        (purchases === "12m"
          ? ["activo-6m", "activo-12m"].includes(clientPurchaseState(client, today))
          : purchases === "sin"
            ? !client.contabilium?.ultimaCompra
            : clientPurchaseState(client, today) === purchases)) &&
      (review === "Todos" ||
        (review === "Por validar" &&
          (!client.sourceType || client.sourceType === "A confirmar")) ||
        (review === "Clientes" &&
          ["Cliente histórico", "Cliente activo"].includes(
            client.sourceType,
          )) ||
        (review === "Prospectos" &&
          [
            "Relevamiento activo",
            "Prospecto de inteligencia comercial",
          ].includes(client.sourceType)) ||
        (review === "Descartados" && client.sourceType === "No corresponde")),
  );
  // Con un filtro de salud, el peor primero.
  if (healthFilter && healthFilter !== "sin") visible.sort((a, b) => (healthIndex?.get(a.id)?.score ?? 101) - (healthIndex?.get(b.id)?.score ?? 101));
  const pages = Math.max(1, Math.ceil(visible.length / pageSize));
  const safePage = Math.min(page, pages);
  const paged = visible.slice((safePage - 1) * pageSize, safePage * pageSize);
  useEffect(() => setPage(1), [query, family, portfolio, contact, review, purchases, healthFilter]);
  // 3/12 (Felipe): las empresas sin mail ni teléfono se avisan para completarlas; no se bloquea nada.
  const withoutContact = useMemo(() => clients.filter((client) => !client.virtual && lacksPhoneAndEmail(client)).length, [clients]);
  const fromContabilium = useMemo(() => clients.filter((client) => client.contabilium?.ultimaCompra).length, [clients]);
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <span className="eyebrow">
            Cartera unificada · {visible.length} visibles
          </span>
          <h2>Empresas y prospectos</h2>
          <p>
            Revisá manualmente la cartera; dentro de cada ficha podés editar
            su tipo de registro.
          </p>
        </div>
        <label className="search">
          <Search size={17} />
          <input
            ref={searchInputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Empresa, CUIT, contacto, teléfono…"
            aria-label="Buscar empresa, CUIT, contacto o teléfono"
            title="Presioná / para buscar"
          />
        </label>
      </div>
      <div className="client-filters">
        {/* 1/12: cada filtro con su rótulo visible. */}
        <label className="filter-field"><span>Revisión</span>
        <select value={review} onChange={(e) => setReview(e.target.value)}>
          <option>Por validar</option>
          <option>Clientes</option>
          <option>Prospectos</option>
          <option>Descartados</option>
          <option>Todos</option>
        </select></label>
        <label className="filter-field"><span>Cartera</span>
        <select
          value={portfolio}
          onChange={(e) => setPortfolio(e.target.value)}
        >
          <option value="Todos">Todas</option>
          <option value="Activos">En seguimiento</option>
          <option value="En cartera">Sin seguimiento</option>
        </select></label>
        <label className="filter-field"><span>Familia</span>
        <select value={family} onChange={(e) => setFamily(e.target.value)}>
          {families.map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select></label>
        <label className="filter-field"><span>Datos de contacto</span>
        <select value={contact} onChange={(e) => setContact(e.target.value)}>
          <option>Todos</option>
          <option>Con contacto</option>
          <option>Sin mail</option>
          <option>Sin teléfono</option>
          <option>Sin mail ni teléfono</option>
        </select></label>
        <label className="filter-field"><span>Compras (Contabilium)</span>
        <select value={purchases} onChange={(e) => { setPurchases(e.target.value); if (e.target.value !== "Todas") setReview("Todos"); }}>
          <option value="Todas">Todas</option>
          <option value="activo-6m">Últimos 6 meses</option>
          <option value="12m">Últimos 12 meses</option>
          <option value="activo-12m">Hace 6 a 12 meses</option>
          <option value="perdido">Perdidos (más de 12 meses)</option>
          <option value="sin">Sin compras registradas</option>
        </select></label>
        {/* 05/12: Salud del cliente (verde / amarillo / rojo, y los grandes que bajan). */}
        <label className="filter-field"><span>Salud del cliente</span>
        <select value={healthFilter} onChange={(e) => { setHealthFilter(e.target.value); if (e.target.value) setReview("Todos"); }} disabled={health?.status !== "ready"} title={health?.status === "loading" ? "Calculando…" : ""}>
          {HEALTH_FILTERS.map(([value, label]) => (
            <option key={value} value={value}>{label}{value && value !== "sin" && health?.counts ? ` · ${health.counts[value] ?? 0}` : ""}</option>
          ))}
        </select></label>
        <button
          type="button"
          className={`duplicate-toggle ${showDuplicates ? "selected" : ""}`}
          onClick={() => setShowDuplicates(!showDuplicates)}
        >
          Posibles duplicados · {duplicateCandidates.length}
        </button>
      </div>
      {withoutContact > 0 && contact !== "Sin mail ni teléfono" && (
        <div className="form-notice client-contact-notice">
          <span>{withoutContact === 1 ? "1 empresa de tu cartera no tiene" : `${withoutContact} empresas de tu cartera no tienen`} ni mail ni teléfono. Completalos cuando puedas (al dar de alta una nueva ya se piden).</span>
          <button type="button" className="secondary" onClick={() => { setContact("Sin mail ni teléfono"); setReview("Todos"); }}>Ver cuáles</button>
        </div>
      )}
      {fromContabilium === 0 && purchases !== "Todas" && (
        <p className="muted small">Todavía no llegaron los datos de compras de Contabilium (se leen solos al abrir la app; «Diferencias con Contabilium» muestra el estado).</p>
      )}
      {showDuplicates && (
        <div className="duplicate-review">
          <div className="duplicate-summary">
            <div><strong>{duplicateCounts.high}</strong><span>Confianza alta</span></div>
            <div><strong>{duplicateCounts.medium}</strong><span>Confianza media</span></div>
            <div><strong>{duplicateCounts.low}</strong><span>Revisar nombre</span></div>
          </div>
          <p className="duplicate-note">
            Son sugerencias de revisión. La app no fusiona ni modifica ninguna ficha automáticamente.
          </p>
          <div className="duplicate-list">
            {duplicateCandidates.map((candidate) => {
              const [left, right] = candidate.clientIds.map((id) => clients.find((client) => client.id === id));
              if (!left || !right) return null;
              return (
                <article className="duplicate-card" key={candidate.id}>
                  <span className={`duplicate-confidence ${candidate.confidence}`}>
                    {candidate.confidence === "high" ? "Alta" : candidate.confidence === "medium" ? "Media" : "Baja"}
                  </span>
                  <div className="duplicate-pair">
                    <button type="button" onClick={() => onOpenClient(left.id)}>
                      <strong>{left.company}</strong>
                      <span>{left.contact || left.phone || left.email || "Sin contacto"} · {left.temperature || "Sin temperatura"}</span>
                    </button>
                    <span>posible coincidencia</span>
                    <button type="button" onClick={() => onOpenClient(right.id)}>
                      <strong>{right.company}</strong>
                      <span>{right.contact || right.phone || right.email || "Sin contacto"} · {right.temperature || "Sin temperatura"}</span>
                    </button>
                  </div>
                  <div className="duplicate-signals">
                    {candidate.signals.map((signal) => <span key={signal.type}>{signal.label}</span>)}
                  </div>
                  <div className="duplicate-actions">
                    <button type="button" onClick={() => onMergeClients(left.id, right.id)}>
                      Fusionar, quedarse con "{left.company}"
                    </button>
                    <button type="button" onClick={() => onMergeClients(right.id, left.id)}>
                      Fusionar, quedarse con "{right.company}"
                    </button>
                    <button
                      type="button"
                      className="duplicate-action-secondary"
                      onClick={() => onMarkNotDuplicate?.(candidate)}
                    >
                      No son duplicados
                    </button>
                    <button
                      type="button"
                      className="duplicate-action-secondary"
                      onClick={() => onPostponeDuplicate?.(candidate)}
                    >
                      Postergar
                    </button>
                  </div>
                </article>
              );
            })}
            {!duplicateCandidates.length && <Empty text="No se detectaron posibles duplicados." />}
          </div>
          {mergeLogs.filter((log) => canUndoMerge(log)).length > 0 && (
            <div className="merge-log-list">
              <p className="duplicate-note">Fusiones recientes · se pueden deshacer durante {MERGE_UNDO_DAYS} días</p>
              {mergeLogs
                .filter((log) => canUndoMerge(log))
                .slice(-8)
                .reverse()
                .map((log) => {
                  const survivor = clients.find((client) => client.id === log.clienteSobrevivienteId);
                  const mergedName = log.snapshotAntes?.merged?.company || "ficha eliminada";
                  return (
                    <div className="merge-log-row" key={log.id}>
                      <span>
                        "{mergedName}" se fusionó dentro de "{survivor?.company || log.snapshotAntes?.survivor?.company || "ficha"}"
                        {log.fecha ? ` · ${formatDate(log.fecha)}` : ""}
                        {` · queda${mergeUndoDaysLeft(log) === 1 ? "" : "n"} ${mergeUndoDaysLeft(log)} día${mergeUndoDaysLeft(log) === 1 ? "" : "s"} para deshacer`}
                      </span>
                      <button type="button" onClick={() => onUndoMerge(log.id)}>
                        Deshacer
                      </button>
                    </div>
                  );
                })}
            </div>
          )}
        </div>
      )}
      {paged.length ? (
        <>
          <div className="client-table">
            {/* 4/12 (QA por rol): cada columna con su título (la última decía «A confirmar» sin explicar qué). */}
            <div className="client-table-head" aria-hidden="true">
              <span />
              <span>Empresa</span>
              <span>Familia</span>
              <span>Temperatura</span>
              <span>Clasificación</span>
              <span>Salud</span>
            </div>
            {paged.map((client) => (
              <button
                className="client-row"
                onClick={() => onOpenClient(client.id)}
                key={client.id}
              >
                <div className="avatar">
                  {client.company.slice(0, 2).toUpperCase()}
                </div>
                <div>
                  <strong>{client.company}{client.virtual ? <small className="ctb-row-chip" title="Viene de Contabilium: pasa a tu cartera cuando anotás algo">de Contabilium</small> : null}</strong>
                  <span>
                    {client.contact ||
                      client.phone ||
                      client.email ||
                      "Datos de contacto pendientes"}
                  </span>
                </div>
                <span>
                  {client.family}
                  {clientPurchaseState(client, today) ? <small className={`purchase-chip ${clientPurchaseState(client, today)}`} title={PURCHASE_STATES[clientPurchaseState(client, today)]}>{clientPurchaseState(client, today) === "perdido" ? "Perdido" : clientPurchaseState(client, today) === "activo-6m" ? "Compra ≤ 6 m" : "Compra 6-12 m"}</small> : null}
                </span>
                <span
                  className={`temp ${(client.temperature || "Tibio").toLowerCase()}`}
                >
                  {client.temperature || "Tibio"}
                </span>
                <strong>{client.sourceType || "A confirmar"}</strong>
                <span className="client-health-cell">{healthIndex?.get(client.id) ? <HealthChip health={healthIndex.get(client.id)} compact /> : health?.status === "loading" ? <small className="muted">…</small> : null}</span>
              </button>
            ))}
          </div>
          {pages > 1 && <div className="pagination">
            <button
              disabled={safePage === 1}
              onClick={() => setPage(safePage - 1)}
            >
              Anterior
            </button>
            <span>
              Página {safePage} de {pages}
            </span>
            <button
              disabled={safePage === pages}
              onClick={() => setPage(safePage + 1)}
            >
              Siguiente
            </button>
          </div>}
        </>
      ) : query.trim() ? (
        <div className="client-search-empty" role="status">
          <p>No encontré «{query.trim()}». Probá con otro nombre o CUIT.</p>
          {onNewClient && <button type="button" className="primary" onClick={() => onNewClient(query.trim())}>Nueva empresa</button>}
        </div>
      ) : (
        <Empty
          text={
            clients.length
              ? "No hay empresas que coincidan con estos filtros."
              : "Todavía no hay empresas. Los clientes de Contabilium se suman solos al abrir la app."
          }
        />
      )}
    </section>
  );
}

// Memoizado: App() re-renderiza seguido por motivos ajenos a esta vista
// (sync, otras pantallas), y detectar duplicados/candidatos es trabajo real.
export const Clients = memo(ClientsBase);

export function Contacts({ clients, query, setQuery, onOpenClient, searchInputRef }) {
  const rows = clients.flatMap((client) =>
    clientContacts(client).map((contact) => ({
      ...contact,
      clientId: client.id,
      company: client.company,
      family: client.family || "Sin definir",
    })),
  );
  const normalizedQuery = query.trim().toLocaleLowerCase("es-AR");
  const visible = rows.filter(
    (item) =>
      !normalizedQuery ||
      `${item.company} ${item.name} ${item.role} ${item.phone} ${item.email} ${item.family}`
        .toLocaleLowerCase("es-AR")
        .includes(normalizedQuery),
  );
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <span className="eyebrow">
            Directorio unificado · {visible.length} contactos
          </span>
          <h2>Personas y números</h2>
          <p>
            Una empresa puede tener varios contactos. Cada WhatsApp se vincula a
            su empresa sin duplicarla.
          </p>
        </div>
        <label className="search">
          <Search size={17} />
          <input
            ref={searchInputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Persona, empresa, teléfono o email…"
            aria-label="Buscar persona, empresa, teléfono o email"
            title="Presioná / para buscar"
          />
        </label>
      </div>
      {visible.length ? (
        <div className="client-table">
          {visible.map((item) => (
            <button
              className="client-row"
              onClick={() => onOpenClient(item.clientId)}
              key={`${item.clientId}-${item.id}`}
            >
              <div className="avatar">
                {(item.name || item.company).slice(0, 2).toUpperCase()}
              </div>
              <div>
                <strong>{item.name || "Contacto sin nombre"}</strong>
                <span>
                  {item.phone || item.email || "Datos pendientes"}
                  {item.role ? ` · ${item.role}` : ""}
                </span>
              </div>
              <span>{item.company}</span>
              <span>{item.family}</span>
              <strong>{item.primary ? "Principal" : "Adicional"}</strong>
            </button>
          ))}
        </div>
      ) : (
        <Empty text="Todavía no hay contactos que coincidan con la búsqueda." />
      )}
    </section>
  );
}
