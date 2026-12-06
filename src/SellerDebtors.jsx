// Ventas → Deudores (03/12, hoja de ruta: «Saldos por comercial: cada uno ve SUS deudores»).
// Misma cuenta que Facturación → Saldos y Gerencia → Saldos (clientBalances, src/client-balances.mjs); acá solo se reparte
// lo pendiente por el vendedor de cada comprobante (src/seller-balances.mjs). Solo lee: el recordatorio se copia, no se envía.
import { useEffect, useMemo, useState } from "react";
import { ExternalLink, Search } from "lucide-react";
import { arToday } from "./ar-date.mjs";
import { COMPANIES, companyLabel, money } from "./billing-view.mjs";
import { STALE_DAYS, clientBalances, formatCuit, plural } from "./client-balances.mjs";
import { NO_SELLER, SELLER_AGING, fichaFinder, itemUsd, ownersOf, sellerDebtors, sellerIdsFor, sellerName, sellerSummary, withOwners } from "./seller-balances.mjs";
import { sellerDirectory } from "./gerencia-model.mjs";
import { assignmentsMap } from "./gerencia-vendedores.mjs";
import { loadClientSellers } from "./gerencia-data.js";
import { loadSellerConfig } from "./my-sales-data.js";
import { NIVELES, cobranzaState, gestionKey, groupGestiones } from "./cobranza-reclamos.mjs";
import { loadGestiones } from "./cobranza-data.js";
import { NivelChip, ReclamoPanel, ReclamosResumen } from "./CobranzaReclamos.jsx";
import { loadLastPayments, loadSaldoCuits, loadSaldos, loadSellerNames } from "./seller-balances-data.js";
import { SaldosCorteNote } from "./BalanceDetail.jsx";
import { Pager, usePaged } from "./Pager.jsx";
import { OfflineNotice } from "./StateNotice.jsx";
import { AvisoChip, AvisoMotivo, useAvisoAnswers } from "./AvisoMotivo.jsx";
import { MailDeudaCliente } from "./MailDeudaCliente.jsx";
import { HealthChip } from "./ClientHealth.jsx";
import { useClientHealth } from "./hooks/useClientHealth.js";

const SIZE = 25;
const shortDate = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}` : "—");
const digits = (text) => String(text || "").replace(/\D/g, "");
const MINE = "mios";
// 4/12 (Felipe): en Deudores todo en DÓLARES (cada comprobante en pesos al dólar de ese comprobante, como Contabilium arma
// su cuenta corriente en U$S). Si un comprobante en pesos no trae dólar, se dice en vez de inventarlo.
const usdText = (value, partial = false) => `${money(value, "USD")}${partial ? " + sin dólar" : ""}`;
const ALL = "";

function DebtorDetail({ row, cuit, payment, fichaId, contact, sender, names, showSeller, onOpenClient, cobranza, gestiones, gestionesMissing, supabase, email, fullName, canAuthorize, onSaved, aviso, onAviso, onClientNote }) {
  return (
    <div className="balance-detail debtor-detail">
      <p className="small balance-detail-head">
        <span><b>CUIT:</b> {cuit ? formatCuit(cuit) : "sin dato"}</span>
        <span><b>Último pago:</b> {payment ? `${shortDate(payment.fecha)} · ${money(payment.importe, payment.moneda)}` : "no figura en Cobros"}</span>
        {row.usdEqPartial ? <span className="balance-warn">Falta el dólar de algún comprobante en pesos: no se suma.</span> : null}
      </p>
      {row.shared ? <p className="small balance-note">El cliente también debe comprobantes de otro comercial: en total debe {money(row.totalUsd, "USD")}.</p> : null}
      {row.hasFavor ? <p className="small balance-note good">Tiene saldo a favor ({money(row.favorUsd, "USD")}): ya se descontó de lo más viejo; lo que queda a favor puede usarse en la próxima compra.</p> : null}
      <div className="table-scroll"><table className="billing-table balance-items">
        <thead><tr><th scope="col">Comprobante</th><th scope="col">Fecha</th><th scope="col" className="num">Días</th>{showSeller ? <th scope="col">Comercial</th> : null}<th scope="col" className="num">Pendiente</th></tr></thead>
        <tbody>
          {row.items.map((item) => (
            <tr key={`${item.id}|${item.numero}`}>
              <td data-label="Comprobante"><strong>{item.tipo}</strong> {item.numero}{item.notes.length ? <small className="balance-note">{item.notes.join(" · ")}</small> : null}{item.stale ? <small className="balance-note warn">Saldo leído el {shortDate(item.syncedAt)}: puede estar cobrado</small> : null}</td>
              <td data-label="Fecha" className="small">{shortDate(item.fecha)}</td>
              <td data-label="Días" className={`num${item.days > 60 ? " billing-due" : ""}`}>{item.days}</td>
              {showSeller ? <td data-label="Comercial" className="small">{ownersOf(item).map((id) => sellerName(id, names)).join(", ")}{item.via === "ficha" ? <small className="muted"> · por la ficha (facturó {sellerName(item.vendedor || NO_SELLER, names)})</small> : null}</td> : null}
              <td data-label="Pendiente" className="num"><strong>{itemUsd(item) === null ? "sin dólar" : money(itemUsd(item), "USD")}</strong></td>
            </tr>
          ))}
        </tbody>
      </table></div>
      <div className="debtor-actions">
        {fichaId && onOpenClient ? <button type="button" className="secondary" onClick={() => onOpenClient(fichaId)}><ExternalLink size={15} aria-hidden="true" /> Ver ficha del cliente</button> : <span className="muted small">No está en la cartera todavía.</span>}
      </div>
      {/* 06/12: mail al cliente con el detalle de lo que debe (lo manda una persona; desde info@ con copia al comercial). */}
      <MailDeudaCliente keys={[row.key]} onLogged={(nota) => { if (fichaId) onClientNote?.(fichaId, nota); }} />
      {/* 04/12: aviso quincenal a comerciales: el motivo lo ve administración (Facturación → Respuestas de comerciales). */}
      <AvisoMotivo key={aviso?.at || "nuevo"} row={row} answer={aviso} onSaved={onAviso} />
      <ReclamoPanel supabase={supabase} row={row} state={cobranza} gestiones={gestiones} missing={gestionesMissing} cuit={cuit} contact={contact} sender={sender} email={email} fullName={fullName} canAuthorize={canAuthorize} onSaved={onSaved} />
    </div>
  );
}

export default function SellerDebtors({ supabase = null, email = "", fullName = "", seeAll = false, appClients = [], onOpenClient = null, onClientNote = null }) {
  const today = arToday();
  const [state, setState] = useState({ rows: [], loading: true, error: "" });
  const [sellerInfo, setSellerInfo] = useState({ names: {}, emails: {} });
  // 5/12: quién es comercial y el/los vendedor/es de la ficha de cada cliente (misma regla que el aviso quincenal).
  const [owners, setOwners] = useState({ overrides: {}, assignments: [], cuits: new Map() });
  const [cuits, setCuits] = useState(null);
  const [payments, setPayments] = useState(() => new Map());
  const [seller, setSeller] = useState(seeAll ? null : MINE); // null = todavía no se eligió
  const [company, setCompany] = useState("");
  const [aging, setAging] = useState("");
  const [text, setText] = useState("");
  const [order, setOrder] = useState("saldo");
  const [open, setOpen] = useState("");
  const [nivel, setNivel] = useState("");
  const [gestiones, setGestiones] = useState({ rows: [], missing: false });
  useEffect(() => {
    let alive = true;
    if (!supabase) return undefined;
    (async () => { const result = await loadGestiones(supabase); if (alive) setGestiones({ rows: result.rows, missing: result.missing }); })();
    return () => { alive = false; };
  }, [supabase]);
  const grouped = useMemo(() => groupGestiones(gestiones.rows), [gestiones.rows]);
  const savedGestion = (saved) => { if (saved) setGestiones((current) => ({ ...current, rows: [saved, ...current.rows.filter((g) => g.id !== saved.id)] })); };
  useEffect(() => {
    let alive = true;
    if (!supabase) return undefined;
    (async () => {
      try {
        const [rows, info] = await Promise.all([loadSaldos(supabase), loadSellerNames(supabase)]);
        if (!alive) return;
        setSellerInfo(info);
        setState({ rows, loading: false, error: "" });
      } catch (failure) {
        if (alive) setState({ rows: [], loading: false, error: failure?.message || String(failure) });
      }
      try { const map = await loadLastPayments(supabase); if (alive) setPayments(map); } catch { /* sin Cobros */ }
    })();
    return () => { alive = false; };
  }, [supabase]);
  const rawBalances = useMemo(() => clientBalances(state.rows, { today }), [state.rows, today]);
  // CUIT de todos los que deben (para las claves «cuit:<11>» de la ficha) y los vendedores de la ficha.
  useEffect(() => {
    let alive = true;
    if (!supabase || state.loading) return undefined;
    (async () => {
      const owing = rawBalances.clients.filter((client) => (client.items || []).some((item) => !item.credit && item.pendiente > 0 && !item.ml));
      const [conf, assigned, cuitMap] = await Promise.all([
        loadSellerConfig(supabase),
        loadClientSellers(supabase),
        owing.length ? loadSaldoCuits(supabase, owing).catch(() => new Map()) : Promise.resolve(new Map()),
      ]);
      if (alive) setOwners({ overrides: conf.overrides || {}, assignments: assigned.rows || [], cuits: cuitMap });
    })();
    return () => { alive = false; };
  }, [supabase, state.loading, rawBalances]);
  const balances = useMemo(() => {
    const directory = sellerDirectory({ names: sellerInfo.names, emails: sellerInfo.emails, overrides: owners.overrides });
    return { ...rawBalances, clients: withOwners(rawBalances.clients, { directory, assignments: assignmentsMap(owners.assignments), cuits: owners.cuits }) };
  }, [rawBalances, sellerInfo, owners]);
  const myIds = useMemo(() => sellerIdsFor(email, { ...sellerInfo, fullName }), [email, sellerInfo, fullName]);
  const summary = useMemo(() => (seeAll ? sellerSummary(balances.clients, sellerInfo.names) : []), [seeAll, balances, sellerInfo]);
  // Administradores, Gerencia y Jefe de ventas arrancan en «los míos» si tienen número de vendedor; si no, en todos.
  const pick = seller ?? (myIds.size ? MINE : ALL);
  const debtors = useMemo(() => sellerDebtors(balances.clients, pick === MINE ? myIds : pick === ALL ? null : new Set([pick])), [balances, pick, myIds]);
  useEffect(() => {
    let alive = true;
    if (!supabase || !debtors.list.length) return undefined;
    loadSaldoCuits(supabase, debtors.list).then((map) => { if (alive) setCuits(map); }).catch(() => {});
    return () => { alive = false; };
  }, [supabase, debtors]);
  const findFicha = useMemo(() => fichaFinder(appClients), [appClients]);
  // 05/12: Salud del cliente de cada deudor (misma cuenta que la ficha y Empresas).
  const health = useClientHealth(supabase, appClients, { enabled: Boolean(supabase && appClients.length) });
  const avisoKeys = useMemo(() => debtors.list.map((row) => row.key), [debtors]);
  const [avisos, saveAviso] = useAvisoAnswers(avisoKeys, Boolean(supabase));
  // Nivel de reclamo de cada deudor (cobranza-reclamos.mjs): atraso + reclamos + promesas incumplidas − prórrogas.
  const states = useMemo(() => new Map(debtors.list.map((row) => [row.key, cobranzaState(row, grouped.get(gestionKey(row.company, row.clienteId)) || [], today)])), [debtors, grouped, today]);
  const levelCounts = useMemo(() => {
    const counts = { 1: 0, 2: 0, 3: 0, 4: 0, vencidas: 0, bloqueo: 0 };
    for (const state of states.values()) { counts[state.nivel] += 1; if (state.incumplidas) counts.vencidas += 1; if (state.bloqueo) counts.bloqueo += 1; }
    return counts;
  }, [states]);
  const filtered = useMemo(() => {
    const words = text.trim().toLowerCase();
    const list = debtors.list.filter((row) => (!company || row.company === company)
      && (!aging || row.aging[aging] > 0)
      && (!nivel || (nivel === "vencidas" ? states.get(row.key)?.incumplidas > 0 : nivel === "bloqueo" ? Boolean(states.get(row.key)?.bloqueo) : String(states.get(row.key)?.nivel) === nivel))
      && (!words || row.cliente.toLowerCase().includes(words) || (digits(words).length >= 4 && digits(cuits?.get(row.key)).includes(digits(words)))));
    if (order === "dias") return [...list].sort((a, b) => b.days - a.days);
    if (order === "nivel") return [...list].sort((a, b) => (states.get(b.key)?.nivel || 0) - (states.get(a.key)?.nivel || 0) || b.usdEq - a.usdEq);
    return list;
  }, [debtors, company, aging, nivel, text, order, cuits, states]);
  const paged = usePaged(filtered, SIZE, `${pick}|${company}|${aging}|${nivel}|${text}|${order}`);
  if (!supabase) return <OfflineNotice what="Los saldos de tus clientes" />;
  const totals = debtors.totals;
  const mineMissing = pick === MINE && !myIds.size && !state.loading;
  const sender = String(fullName || "").trim().split(/\s+/)[0] || "";
  return (
    <section className="panel debtors">
      <div className="panel-head"><div><span className="eyebrow">Datos de Contabilium</span><h2>{seeAll ? "Deudores por comercial" : "Mis deudores"}</h2></div></div>
      <p className="muted small">Clientes que deben comprobantes {seeAll ? "de cada comercial" : "tuyos"} en Contabilium (facturas, notas de débito y COT), ya descontadas sus notas de crédito y pagos de más: es la misma cuenta que Facturación → Saldos. De quién es cada deuda: del comercial que figura en el comprobante; si lo facturó alguien que no es comercial (por ejemplo POLIOCHO 0003) o salió sin vendedor, del comercial cargado en la ficha del cliente (la misma regla que el aviso cada 15 días). Todo en dólares: lo facturado en pesos se pasa al dólar de cada comprobante. Lo de Mercado Libre no cuenta. Tocá un cliente para ver qué debe, copiar el reclamo para WhatsApp y anotar qué respondió (la app no envía nada). El tono sube solo: ameno al principio; más firme si pasan los 30 días, si se reclamó varias veces o si no cumplió lo que prometió.</p>
      <SaldosCorteNote />
      {seeAll ? (
        <div className="billing-filters">
          <select value={pick} onChange={(event) => { setSeller(event.target.value); setOpen(""); }} aria-label="Comercial">
            {myIds.size ? <option value={MINE}>Los míos</option> : null}
            <option value={ALL}>Todos los comerciales</option>
            {summary.map((entry) => <option key={entry.id} value={entry.id}>{entry.name} · {plural(entry.clientes, "cliente", "clientes")}</option>)}
          </select>
        </div>
      ) : null}
      {mineMissing ? <p className="form-notice">Tu cuenta todavía no está unida a un vendedor de Contabilium. Pedile a un administrador que cargue tu mail en Datos → Contabilium → Vendedores.</p> : null}
      <div className="metric-grid billing-totals balance-cards">
        <article className="metric-card"><span>Por cobrar (en dólares)</span><strong>{money(totals.usdEq, "USD")}</strong><small>{plural(totals.clientes, "cliente", "clientes")}{totals.partial ? " · falta el dólar de algún comprobante en pesos" : ""}</small></article>
      </div>
      <div className="debtor-aging" role="group" aria-label="Antigüedad de la deuda">
        {SELLER_AGING.map(([key, label]) => (
          <button key={key} type="button" className={`debtor-aging-chip aging-${key}${aging === key ? " selected" : ""}`} aria-pressed={aging === key} onClick={() => setAging(aging === key ? "" : key)}>
            <span>{label}</span><strong>{money(totals.aging[key], "USD")}</strong><small>{plural(totals.agingCount[key], "cliente", "clientes")}</small>
          </button>
        ))}
      </div>
      {totals.stale ? <p className="form-notice balance-stale-note">⚠ {plural(totals.stale, "saldo no se volvió a leer", "saldos no se volvieron a leer")} de Contabilium en los últimos {STALE_DAYS} días: pueden estar ya cobrados. Están marcados en el desglose.</p> : null}
      <div className="billing-filters">
        <label className="search"><Search size={15} aria-hidden="true" /><input value={text} onChange={(event) => setText(event.target.value)} placeholder="Buscar cliente o CUIT" aria-label="Buscar cliente o CUIT" /></label>
        <select value={company} onChange={(event) => setCompany(event.target.value)} aria-label="Empresa"><option value="">Todas las empresas</option>{COMPANIES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
        <select value={order} onChange={(event) => setOrder(event.target.value)} aria-label="Orden"><option value="saldo">Mayor saldo primero</option><option value="dias">Más viejo primero</option><option value="nivel">Reclamo más serio primero</option></select>
        <select value={nivel} onChange={(event) => setNivel(event.target.value)} aria-label="Nivel de reclamo">
          <option value="">Todos los niveles</option>
          {[1, 2, 3, 4].map((n) => <option key={n} value={String(n)}>{NIVELES[n].short} · {levelCounts[n]}</option>)}
          <option value="vencidas">Promesas vencidas · {levelCounts.vencidas}</option>
          <option value="bloqueo">Despacho bloqueado (más de 30 días) · {levelCounts.bloqueo}</option>
        </select>
      </div>
      {state.error ? <p className="form-notice">No se pudo leer: {state.error}</p> : state.loading ? <div className="ml-skeleton" role="status" aria-label="Cargando"><i /><i /><i /></div> : filtered.length === 0 ? <p className="muted">{debtors.list.length ? "Nada con esos filtros." : mineMissing ? "" : "Nadie te debe nada. ¡Bien!"}</p> : (
        <ul className="balance-list">
          {paged.rows.map((row) => {
            const cuit = cuits?.get(row.key) || "";
            const isOpen = open === row.key;
            const fichaId = findFicha(row, cuit);
            const ficha = fichaId ? appClients.find((client) => client.id === fichaId) : null;
            const contact = ficha?.contacts?.find((item) => item?.name)?.name || ficha?.contactName || "";
            return (
              <li key={row.key} className={isOpen ? "is-open" : ""}>
                <button type="button" className="balance-row" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? "" : row.key)}>
                  <span className="balance-who"><strong>{row.cliente}</strong><small>{companyLabel(row.company)}{seeAll && pick !== MINE ? ` · ${row.sellers.map((id) => sellerName(id, sellerInfo.names)).join(", ")}` : ""}</small></span>
                  <span className="balance-meta">
                    <small>{plural(row.count, "comprobante", "comprobantes")}</small>
                    <small className={row.days > 60 ? "billing-due" : ""}>más viejo: {row.days} días</small>
                    <HealthChip health={fichaId ? health.index.get(fichaId) : null} />
                    <NivelChip state={states.get(row.key)} />
                    <ReclamosResumen state={states.get(row.key)} />
                    <AvisoChip answer={avisos[row.key]} />
                    {row.stale ? <small className="balance-warn" title="Hay saldos que no se volvieron a leer de Contabilium en los últimos días">⚠ sin verificar</small> : null}
                  </span>
                  <span className="balance-amounts"><strong>{usdText(row.usdEq, row.usdEqPartial)}</strong></span>
                  <span className="balance-chevron" aria-hidden="true">{isOpen ? "▾" : "▸"}</span>
                </button>
                {isOpen ? <DebtorDetail row={row} cuit={cuit} payment={payments.get(digits(cuit))} fichaId={fichaId} contact={contact} sender={sender} names={sellerInfo.names} showSeller={seeAll && pick !== MINE && row.sellers.length > 1} onOpenClient={onOpenClient} cobranza={states.get(row.key)} gestiones={grouped.get(gestionKey(row.company, row.clienteId)) || []} gestionesMissing={gestiones.missing} supabase={supabase} email={email} fullName={fullName} canAuthorize onSaved={savedGestion} aviso={avisos[row.key] || null} onAviso={saveAviso} onClientNote={onClientNote} /> : null}
              </li>
            );
          })}
        </ul>
      )}
      <Pager paged={paged} label="clientes" />
    </section>
  );
}
