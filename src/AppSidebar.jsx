import { Boxes, Building2, Calculator, ChevronRight, Menu, X, ClipboardList, Database, GraduationCap, Inbox, LayoutDashboard, MapPin, MessageCircle, ReceiptText, Search, ShoppingBag, Store, Truck, UserCog, Tags, PackageSearch, FlaskConical, Receipt, FileText, ShoppingCart, Map as MapIcon, Users, MessageSquareWarning, PanelLeftClose, PanelLeftOpen, Warehouse, Box, Briefcase, Wallet, IdCard, Radar, FilePen, ShoppingBasket, Factory } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { filterNav } from "./module-access.mjs";
import { navForAccess } from "./team-access.mjs";
import { PIN_MAX, countUse, pinToggle, pinsFull, quickAccessIds, readQuick, saveQuick } from "./quick-access.mjs";
import { Star } from "lucide-react";
import { useDialogFocus } from "./use-dialog-focus.js";
import { withRrhh } from "./rrhh-nav.mjs";
import { withMostrador } from "./mostrador-nav.mjs";
import { withCajasNav } from "./cajas-acceso.mjs";
import { badgeText } from "./ml-question-rules.mjs";
import { applyMenuHidden, hiddenCount } from "./menu-hidden.mjs";
import { Container, Cylinder, Fingerprint, SlidersHorizontal } from "lucide-react";

// 3/12: RRHH no está en NAV_GROUPS (no es un permiso por perfil: lo decide la base). Se suma con la prop «rrhh».
export const RRHH_ITEM = ["rrhh", "RRHH", IdCard];
// 4/12: Mostrador tampoco está en NAV_GROUPS (solo administradores y Ezequiel; src/mostrador-nav.mjs). Prop «mostrador».
export const MOSTRADOR_ITEM = ["mostrador", "Mostrador", ShoppingBasket];
// 6/12: quien tiene cajas asignadas sin Cobros completo ve «Cajas» (la parte de cajas de Cobros). Prop «cajas».
export const CAJAS_ITEM = ["recibos", "Cajas", Wallet];

// Menú lateral de Poliplast App. 1/12 (revisión de UX, Felipe autorizó): de 26 entradas en 7 grupos a ~15 en 6:
// Inicio · Vender · Productos y canales · Depósito · Administración · Aprender. Lo de configuración (Perfil, Datos,
// Equipo y cuentas, Avisos del equipo, Cómo queda la app) va al menú del perfil (las iniciales, arriba a la derecha).
// Los ids NO cambian: los permisos por módulo y submódulo (module_access, roles) y las pantallas guardadas siguen igual.
// Mapa, Conteo y Dosificado siguen existiendo como módulos (y como permisos), pero en el menú se entra por
// Clientes y por Stock (pestañas arriba de la pantalla, ver SECTION_TABS).
export const PROFILE_GROUP = "Configuración";
export const NAV_GROUPS = [
  // Inicio va suelto arriba (27/11, Felipe: «que no sea un menú»): el grupo no muestra título ni se pliega.
  ["Inicio", [
    ["dashboard", "Inicio", LayoutDashboard],
  ]],
  // 02/12 (Felipe): Gerencia (Juan y David) tiene su lugar propio: una pantalla que JUNTA lo que sirve para gerencia
  // (Resumen, Ventas, Administración, Compras y stock, Canales online, Reclamos). Lo original sigue en su lugar.
  ["Gerencia", [
    ["gerencia", "Tablero de gerencia", Briefcase],
  ]],
  ["Vender", [
    ["clients", "Clientes", Building2],
    ["quoter", "Presupuestos", Calculator],
    ["sales", "Ventas", ReceiptText],
    // 07/12 (Felipe): MAS TIN, módulo propio (pedidos de sistemas de Poliocho, facturas 0003 con su vendedor, remitos).
    ["mastin", "MAS TIN", Container],
    ["tasks", "Tareas", ClipboardList],
    ["prospecting", "Prospección", Search],
    ["map", "Mapa", MapPin],
    ["inbox", "Por revisar", Inbox],
    ["conversations", "Historial", MessageCircle],
  ]],
  ["Productos y canales", [
    // 03/12 (Felipe: «un solo RADAR»): oportunidades de Mercado Libre, Shopify y venta directa en un solo lugar.
    ["radar", "RADAR", Radar],
    ["productos", "Productos", Boxes],
    ["mercadolibre", "Mercado Libre", Store],
    ["shopify", "Shopify", ShoppingBag],
  ]],
  ["Depósito", [
    ["entregas", "Entregas", Truck],
    ["etiquetas", "Etiquetas", Tags],
    ["stock", "Stock", Warehouse],
    ["conteo", "Conteo", PackageSearch],
    ["dosificado", "Dosificado", FlaskConical],
    // 06/12 (Felipe: «Expedición: todo lo que necesita en su menú»): quien no ve Stock (Expedición) tiene Tambores y
    // máquinas como entrada propia; quien ve Stock lo encuentra como pestaña de Stock (MENU_PARENT), igual que Conteo.
    ["tambores", "Tambores y máquinas", Cylinder],
    // 7/12 (Felipe): la pantalla de fichar del equipo (PIN + cara) adentro de la app, para Expedición.
    ["fichar", "Fichar", Fingerprint],
    // 07/12 (Felipe): Producción de carrozados (Imperpur) y aplicación de espuma: tablero, plan y políticas.
    // Va en Depósito (no un grupo nuevo: unificar antes que sumar). De fábrica: administradores y Gerencia.
    ["produccion", "Producción", Factory],
  ]],
  ["Administración", [
    ["recibos", "Cobros", Receipt],
    ["facturacion", "Facturación", FileText],
    ["compras", "Compras", ShoppingCart],
    ["gastos", "Pagos", Wallet], // 11/12 (Felipe): «Gastos» pasa a llamarse «Pagos» (gastos + pagos a proveedores)
    // 04/12 (Felipe: «reemplazar Nitro PDF»): editor de PDF que corre en el navegador (src/PdfEditor.jsx).
    ["pdf", "Editor de PDF", FilePen],
  ]],
  ["Aprender", [
    ["academy", "Academia", GraduationCap],
  ]],
  [PROFILE_GROUP, [
    ["profile", "Perfil", UserCog],
    ["team", "Equipo y cuentas", Users],
    ["avisos", "Avisos del equipo", MessageSquareWarning],
    ["settings", "Datos y conexiones", Database],
    ["plan", "Cómo queda la app", MapIcon],
  ]],
];

// Pantallas que no tienen entrada propia en el menú: se abren como pestaña de otra (y su entrada queda marcada).
export const MENU_PARENT = { map: "clients", prospecting: "sales", conteo: "stock", dosificado: "stock", tambores: "stock", expresos: "stock" };
export const MENU_HIDDEN = new Set(Object.keys(MENU_PARENT));
// Pestañas de sección (arriba de la pantalla): [id, rótulo]. Se muestran las que la persona puede ver, si son 2 o más.
export const SECTION_TABS = {
  clients: [["clients", "Empresas y contactos"], ["map", "Mapa"]],
  // 11/12 (Felipe: «prospección es parte de ventas, más organizado»): Prospección va como pestaña de Ventas.
  sales: [["sales", "Ventas"], ["prospecting", "Prospección"]],
  // 03/12 (Felipe): «Tambores y máquinas» va acá (Expedición la ve junto a Contar y Dosificar), no en el Inicio.
  stock: [["stock", "Productos"], ["conteo", "Contar"], ["dosificado", "Dosificar"], ["tambores", "Tambores y máquinas"], ["expresos", "Expresos"]],
  // 06/12 (Felipe): «Expresos» = la ficha de cada expreso de Entregas (sucursales, horarios, contacto) a mano en Depósito.
};
export const sectionOf = (view) => SECTION_TABS[MENU_PARENT[view] || view] ? (MENU_PARENT[view] || view) : null;
// Grupos del menú lateral, sin las pantallas que son pestaña de otra. 02/12 (Felipe: «Configuración no aparece más»):
// la configuración vuelve al menú, al final (también sigue en el menú del perfil).
// 02/12 (Felipe: «a Expedición no le aparecen Conteo ni Dosificado»): una pestaña de otra pantalla (Conteo y Dosificado son
// pestañas de Stock) se esconde del menú SOLO si esa persona ve la pantalla madre; si no la ve, va como entrada propia.
export function menuGroups(groups = []) {
  const visible = new Set(groups.flatMap(([, items]) => items.map(([id]) => id)));
  return groups
    .map(([name, items]) => [name, items.filter(([id]) => !(MENU_HIDDEN.has(id) && visible.has(MENU_PARENT[id])))])
    .filter(([, items]) => items.length > 0);
}

export const NAV_ITEMS = NAV_GROUPS.flatMap(([, items]) => items);
// Grupos que no se pliegan ni muestran título (Inicio).
export const SOLO_GROUPS = ["Inicio"];

// Atajos de la barra inferior del celular (con nombre, no solo ícono). Lo demás está en "Menú".
// 1/12 (Felipe: «que lo que desee el usuario de acceso rápido le aparezca abajo»): Inicio siempre; después hasta 3 de
// su Acceso rápido (las fijadas con la estrella primero, después las más usadas); si faltan, se completa con estas.
const QUICK_IDS = ["dashboard", "tasks", "sales", "clients"];
const TABBAR_SLOTS = PIN_MAX; // 02/12: la barra muestra todas las fijadas (Inicio + 4 + Menú)
const SHORT_LABELS = { "Clientes y contactos": "Clientes", "Mercado Libre": "M. Libre", "Datos y conexiones": "Datos", "Depósito 3D": "3D", "Presupuestos": "Presup.", "Prospección": "Prospec.", "Facturación": "Factur.", "Tablero de gerencia": "Gerencia", "Editor de PDF": "PDF" };
export const shortLabel = (label = "") => SHORT_LABELS[label] || (label.length > 10 ? label.split(" ")[0] : label);
// 4/12 (QA por perfil): de fábrica, cada perfil arranca con lo suyo en la barra (administración con Cobros y
// Facturación; gerencia con Gerencia). Lo fijado con ⭐ sigue mandando; lo más usado viene después.
const ROLE_TABBAR = { administrativo: ["recibos", "facturacion"], gerencia: ["gerencia"] };
export const roleTabbarIds = (role = "") => ROLE_TABBAR[role] || [];
export function tabbarIds(quickIds = [], allowedIds = [], { pins = [], role = "" } = {}) {
  const allowedSet = new Set(allowedIds);
  const picked = [];
  const pinned = quickIds.filter((id) => pins.includes(id));
  // 02/12 (informe nocturno): si el perfil no ve Tareas/Ventas/Clientes (Expedición, depósito), se completa con lo que sí ve.
  for (const id of [...pinned, ...roleTabbarIds(role), ...quickIds, ...QUICK_IDS.slice(1), ...allowedIds]) {
    if (id === "dashboard" || !allowedSet.has(id) || picked.includes(id)) continue;
    picked.push(id);
    if (picked.length === TABBAR_SLOTS) break;
  }
  return [...(allowedSet.has("dashboard") ? ["dashboard"] : []), ...picked];
}

export function AppSidebar({ view, onSelect, collapsedNavGroups, setCollapsedNavGroups, narrowScreen, overdueTaskCount, inboxSignalCount, email = "", denied = null, previewRole = "admin", previewAccess = null, previewName = "", onPreviewRole = null, mini = false, onToggleMini = null, rrhh = false, mostrador = false, cajas = false, mlQuestionCount = 0, menuHidden = null, onCustomizeMenu = null }) {
  // 06/12: «Mi menú» saca lo que la persona ocultó para sí (no es un permiso). La pantalla abierta se sigue marcando.
  const baseGroups = applyMenuHidden(withCajasNav(withMostrador(withRrhh(navForAccess(filterNav(NAV_GROUPS, email, denied), previewAccess || { role: previewRole }), rrhh, RRHH_ITEM), mostrador, MOSTRADOR_ITEM), cajas, CAJAS_ITEM), menuHidden);
  const hiddenN = hiddenCount(menuHidden);
  // 1/12: la pantalla marcada en el menú (Mapa marca Clientes; Conteo y Dosificado marcan Stock).
  const allowedForActive = new Set(baseGroups.flatMap(([, items]) => items.map(([id]) => id)));
  const activeId = MENU_PARENT[view] && allowedForActive.has(MENU_PARENT[view]) ? MENU_PARENT[view] : view;
  const accountItems = baseGroups.find(([name]) => name === PROFILE_GROUP)?.[1] || [];
  // Acceso rápido (26/11): lo que más usás (se cuenta solo) y lo que fijás con la estrella. Se guarda en este equipo.
  const [quick, setQuick] = useState(() => readQuick());
  const allowedItems = baseGroups.filter(([name]) => name !== PROFILE_GROUP).flatMap(([, items]) => items);
  const quickIds = quickAccessIds(quick, allowedItems.map(([id]) => id));
  const quickItems = quickIds.map((id) => allowedItems.find(([itemId]) => itemId === id)).filter(Boolean);
  // Inicio queda primero, arriba de Acceso rápido.
  const visibleGroups = menuGroups(baseGroups);
  const soloGroups = visibleGroups.filter(([name]) => SOLO_GROUPS.includes(name));
  const restGroups = visibleGroups.filter(([name]) => !SOLO_GROUPS.includes(name));
  // 28/11 (Felipe: «recordá lo de acceso rápido»): el grupo se ve siempre; vacío, explica cómo fijar.
  const groups = [...soloGroups, ...(quickItems.length || !mini ? [["Acceso rápido", quickItems]] : []), ...restGroups];
  const [pinFullMsg, setPinFullMsg] = useState("");
  const allowedIdSet = new Set(allowedItems.map(([itemId]) => itemId));
  const togglePin = (id) => {
    // 02/12: las fijadas que esta persona ya no ve (Conteo, Mapa…) no ocupan lugar: se limpian antes de contar.
    const cleaned = { ...quick, pins: (quick.pins || []).filter((pin) => allowedIdSet.has(pin)) };
    if (pinsFull(cleaned, id)) { setPinFullMsg(`Ya tenés ${PIN_MAX} fijadas: quitá una para sumar otra.`); return; }
    setPinFullMsg("");
    setQuick((current) => { const next = pinToggle({ ...current, pins: (current.pins || []).filter((pin) => allowedIdSet.has(pin)) }, id); saveQuick(next); return next; });
  };
  useEffect(() => { if (view && view !== "plan") setQuick((current) => { const next = countUse(current, view); saveQuick(next); return next; }); }, [view]);
  const [sheet, setSheet] = useState(false);
  // Menú minimizado: el nombre aparece al pasar el mouse (cartelito fijo, no lo corta el desplazamiento del menú).
  const [tip, setTip] = useState(null);
  const showTip = (event, label) => { if (!mini) return; const rect = event.currentTarget.getBoundingClientRect(); setTip({ label, top: rect.top + rect.height / 2, left: rect.right + 10 }); };
  const allowed = allowedItems;
  const tabbar = tabbarIds(quickIds, allowed.map(([id]) => id), { pins: quick.pins || [], role: previewAccess?.role || previewRole }).map((id) => allowed.find(([itemId]) => itemId === id)).filter(Boolean);
  // 6/12 (Felipe): Mercado Libre muestra cuántas preguntas hay sin responder, como el número de Tareas.
  const badgeFor = (id) => (id === "tasks" ? overdueTaskCount : id === "inbox" ? inboxSignalCount : id === "mercadolibre" ? mlQuestionCount : 0);
  const pick = (id) => { setSheet(false); onSelect(id); };
  // 1/12: el menú del celular es una ventana accesible (foco adentro, Tab no se escapa, Escape cierra).
  const sheetRef = useDialogFocus(sheet, () => setSheet(false));
  // Al entrar a una pantalla se abre su sección; después se puede cerrar igual (23/10, Felipe: "Canales online
  // no deja minimizarlo": antes la sección donde estabas parado quedaba siempre abierta y el botón no hacía nada).
  useEffect(() => {
    const group = activeId === MOSTRADOR_ITEM[0] ? "Vender" : NAV_GROUPS.find(([, items]) => items.some(([id]) => id === activeId))?.[0];
    if (group) setCollapsedNavGroups((current) => (current.includes(group) ? NAV_GROUPS.map(([name]) => name).filter((name) => name !== group) : current));
  }, [activeId, setCollapsedNavGroups]);
  // Sin barra de desplazamiento (27/11, Felipe): si lo abierto no entra en el alto de la pantalla, se cierran solos
  // los grupos que no son el de la pantalla actual (primero Acceso rápido), de a uno, hasta que entre.
  const navRef = useRef(null);
  useLayoutEffect(() => {
    const nav = navRef.current;
    if (!nav || narrowScreen || mini || nav.clientHeight === 0) return;
    if (nav.scrollHeight <= nav.clientHeight + 1) return;
    const activeGroup = groups.find(([name, items]) => name !== "Acceso rápido" && items.some(([id]) => id === activeId))?.[0];
    const open = groups.map(([name]) => name).filter((name) => !SOLO_GROUPS.includes(name) && !collapsedNavGroups.includes(name));
    const candidate = open.find((name) => name === "Acceso rápido" && activeGroup) || open.find((name) => name !== activeGroup && name !== "Acceso rápido");
    if (candidate) setCollapsedNavGroups((current) => (current.includes(candidate) ? current : [...current, candidate]));
  });
  useEffect(() => {
    const onResize = () => setCollapsedNavGroups((current) => [...current]);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [setCollapsedNavGroups]);
  return (
  <aside className="sidebar">
    <div className="brand">
      <img
        className="brand-logo"
        src="/poliplast-logo.png"
        alt="Grupo Poliplast"
      />
      <img className="brand-iso" src="/poliplast-isotipo-blanco.png" alt="" aria-hidden="true" />
      {onToggleMini && (
        <button type="button" className="nav-mini-toggle" onClick={onToggleMini} aria-pressed={mini} aria-label={mini ? "Abrir el menú" : "Minimizar el menú"} title={mini ? "Abrir el menú" : "Minimizar el menú"}>
          {mini ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
        </button>
      )}
    </div>
    <nav ref={navRef}>
      {groups.map(([group, items]) => {
        // En el celular los títulos de sección no se muestran, así que nunca se colapsa.
        // Minimizado: se ven todos los íconos (sin títulos de grupo, con una línea entre grupos).
        const solo = SOLO_GROUPS.includes(group);
        const collapsed = !solo && collapsedNavGroups.includes(group) && !narrowScreen && !mini;
        return (
          <div className={`nav-group ${collapsed ? "collapsed" : ""}${solo ? " nav-solo" : ""}`} key={group}>
            {!solo && <button
              type="button"
              className="nav-group-title"
              data-tour-items={items.map(([id]) => id).join(" ")}
              data-tour-label={group}
              aria-expanded={!collapsed}
              onClick={() =>
                // Acordeón (26/11, Felipe): al abrir un grupo se cierran los demás.
                setCollapsedNavGroups((current) =>
                  current.includes(group)
                    ? groups.map(([name]) => name).filter((name) => name !== group && name !== "Acceso rápido" && !SOLO_GROUPS.includes(name))
                    : [...current, group],
                )
              }
            >
              <ChevronRight size={12} className="nav-group-caret" />
              {group}
              {collapsed && <span className="nav-group-count">{items.length}</span>}
            </button>}
            {!collapsed && group === "Acceso rápido" && pinFullMsg && <p className="nav-hint" role="status">{pinFullMsg}</p>}
            {!collapsed && group === "Acceso rápido" && items.length === 0 && (
              <p className="nav-hint">Tocá la <Star size={11} /> de cualquier pantalla para fijarla acá. Lo que más usás aparece solo.</p>
            )}
            {!collapsed &&
              items.map(([id, label, Icon]) => {
                const pinned = (quick.pins || []).includes(id);
                // 1/12: la estrella es un botón propio, al lado (antes era un botón dentro de otro y no se alcanzaba con el teclado).
                return (
                <div className={`nav-item${mini || id === "dashboard" ? "" : " has-pin"}`} key={id}>
                <button
                  type="button"
                  className={activeId === id ? "active" : ""}
                  aria-current={activeId === id ? "page" : undefined}
                  data-tour={`nav:${id}`}
                  onClick={() => onSelect(id)}
                  aria-label={mini ? label : undefined}
                  onMouseEnter={(event) => showTip(event, label)}
                  onMouseLeave={() => setTip(null)}
                  onFocus={(event) => showTip(event, label)}
                  onBlur={() => setTip(null)}
                >
                  <Icon size={19} aria-hidden="true" /> <span className="nav-label">{label}</span>
                  {id === "tasks" && overdueTaskCount > 0 && (
                    <span className="nav-badge" aria-label={`${overdueTaskCount} tareas vencidas`}>
                      {overdueTaskCount}
                    </span>
                  )}
                  {id === "mercadolibre" && mlQuestionCount > 0 && (
                    <span className="nav-badge" aria-label={`${mlQuestionCount} ${mlQuestionCount === 1 ? "pregunta" : "preguntas"} de Mercado Libre sin responder`}>
                      {badgeText(mlQuestionCount)}
                    </span>
                  )}
                  {id === "inbox" && inboxSignalCount > 0 && (
                    <span className="nav-badge" aria-label={`${inboxSignalCount} leads calientes o cotizaciones frías sin atender`}>
                      {inboxSignalCount}
                    </span>
                  )}
                </button>
                {/* 3/12 (Felipe): Inicio es fijo (siempre primero), no se marca como favorito */}
                {!mini && id !== "dashboard" && (
                  <button
                    type="button"
                    className={`nav-pin${pinned ? " is-pinned" : ""}`}
                    aria-pressed={pinned}
                    aria-label={pinned ? `Sacar ${label} de Acceso rápido` : `Fijar ${label} en Acceso rápido`}
                    title={pinned ? "Sacar de Acceso rápido" : "Fijar en Acceso rápido"}
                    onClick={() => togglePin(id)}
                  ><Star size={13} aria-hidden="true" /></button>
                )}
                </div>
                );
              })}
          </div>
        );
      })}
      {onCustomizeMenu && !mini && (
        <button type="button" className="nav-customize" onClick={onCustomizeMenu}>
          <SlidersHorizontal size={15} aria-hidden="true" /> <span>Personalizar menú</span>
          {hiddenN > 0 && <span className="nav-customize-count">{hiddenN} oculto{hiddenN === 1 ? "" : "s"}</span>}
        </button>
      )}
      {onCustomizeMenu && mini && (
        <button type="button" className="nav-customize is-mini" onClick={onCustomizeMenu} aria-label="Personalizar menú" title="Personalizar menú">
          <SlidersHorizontal size={17} aria-hidden="true" />
        </button>
      )}
    </nav>
    {mini && tip && createPortal(<div className="nav-tip" role="tooltip" style={{ top: tip.top, left: tip.left }}>{tip.label}</div>, document.body)}
    {/* 1/12: «Ver como», el estado y los links legales pasaron al menú del perfil (arriba a la derecha). */}
    <nav className="mobile-tabbar" aria-label="Accesos rápidos">
      {tabbar.map(([id, label, Icon]) => (
        <button key={id} type="button" data-tour={`nav:${id}`} className={activeId === id ? "active" : ""} onClick={() => pick(id)} aria-current={activeId === id ? "page" : undefined}>
          <Icon size={21} /><span>{shortLabel(label)}</span>
          {badgeFor(id) > 0 && <b className="nav-badge" aria-label={`${badgeFor(id)} pendientes`}>{badgeText(badgeFor(id))}</b>}
        </button>
      ))}
      <button type="button" className={!tabbar.some(([id]) => id === activeId) ? "active" : ""} onClick={() => setSheet(true)} aria-haspopup="dialog" data-tour="menu">
        <Menu size={21} /><span>Menú</span>
        {/* 02/12: sin el número de «Por revisar» (está en pausa: confundía). */}
      </button>
    </nav>
    {sheet && (
      <div className="mobile-sheet" role="dialog" aria-modal="true" aria-label="Menú de la app" ref={sheetRef} tabIndex={-1}>
        <div className="mobile-sheet-head">
          <strong>¿Adónde vas?</strong>
          <button type="button" onClick={() => setSheet(false)} aria-label="Cerrar menú"><X size={22} /> Cerrar</button>
        </div>
        <p className="mobile-sheet-tip" role="status">{pinFullMsg || `Tocá la ⭐ de una pantalla para tenerla en la barra de abajo (hasta ${PIN_MAX}).`}</p>
        <div className="mobile-sheet-body">
          {[...groups].filter(([, items]) => items.length > 0).map(([group, items]) => (
            <section key={group}>
              <h3>{group}</h3>
              <div className="mobile-sheet-list">
                {items.map(([id, label, Icon]) => (
                  <div key={id} className="mobile-sheet-row">
                    <button type="button" className={activeId === id ? "active" : ""} aria-current={activeId === id ? "page" : undefined} onClick={() => pick(id)}>
                      <Icon size={22} aria-hidden="true" /><span>{label}</span>
                      {badgeFor(id) > 0 && <b className="nav-badge">{badgeText(badgeFor(id))}</b>}
                    </button>
                    {id !== "dashboard" && group !== "Tu cuenta" && <button type="button" className={`mobile-sheet-pin${(quick.pins || []).includes(id) ? " is-pinned" : ""}`} aria-pressed={(quick.pins || []).includes(id)} aria-label={(quick.pins || []).includes(id) ? `Sacar ${label} de la barra de abajo` : `Poner ${label} en la barra de abajo`} onClick={() => togglePin(id)}><Star size={18} /></button>}
                  </div>
                ))}
              </div>
            </section>
          ))}
          {onCustomizeMenu && (
            <button type="button" className="mobile-sheet-customize" onClick={() => { setSheet(false); onCustomizeMenu(); }}>
              <SlidersHorizontal size={20} aria-hidden="true" /> <span>Personalizar menú</span>
              {hiddenN > 0 && <small>{hiddenN} oculto{hiddenN === 1 ? "" : "s"}</small>}
            </button>
          )}
        </div>
      </div>
    )}
  </aside>
  );
}
