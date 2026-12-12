import { Suspense, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { installSpeedMonitor, screenOpened } from "./speed-monitor.mjs";
import { useComisionesAccess } from "./hooks/useComisionesAccess";
import { OfflineNotice } from "./StateNotice.jsx";
import { puedeEditarPlano3D } from "./logistica/plano3d-editores.mjs";
import { puedeEditarExpresos } from "./expresos.mjs";
import { useConfirm } from "./ConfirmDialog";
import { Splash, PoliplastMark } from "./ui-primitives";
import { lazyNamed, preloadScreens } from "./lazy-screens.jsx";
import { StockRedirect } from "./StockRedirect.jsx";
import {
  blankInteraction,
  blankTask,
  commercialOutcome,
  commercialStage,
  initialState,
  today,
} from "./app-shared";
import { Tasks, TaskDetail, TaskForm } from "./Tasks";
import { WhatsAppDerivations } from "./WhatsAppDerivations";
// Cada pantalla se baja aparte y se precarga en segundo plano (ver lazy-screens.jsx): al tocar una pestaña ya está
// en el navegador y se muestra en el acto. `{ preload: false }` = pesada u ocasional: va en la segunda tanda.
const Comisiones = lazyNamed(() => import("./Comisiones.jsx"), "default", { preload: false });
const TechnicalDocumentsAdmin = lazyNamed(() => import("./TechnicalDocuments"), "TechnicalDocumentsAdmin", { preload: false });
const MapaCobertura = lazyNamed(() => import("./MapaCobertura"), "MapaCobertura", { preload: false });
const LOGISTICS_NATIVE = new Set(["dosificado", "conteo", "etiquetas"]);
// 03/12 (Felipe): quién ve Stock → «Tambores y máquinas»: es el permiso «tambores» (Expedición, depósito, Gerencia y
// administradores de fábrica; se ajusta en «Qué ve»).
const Facturacion = lazyNamed(() => import("./Facturacion.jsx"), "default", { preload: false });
const Compras = lazyNamed(() => import("./Compras.jsx"), "default", { preload: false });
const Mostrador = lazyNamed(() => import("./Mostrador.jsx"), "default", { preload: false }); // 4/12: Vender → Mostrador (módulo propio)
const SellerDebtors = lazyNamed(() => import("./SellerDebtors.jsx"), "default", { preload: false }); // 3/12: Ventas → Deudores
const MySales = lazyNamed(() => import("./MySales.jsx"), "default", { preload: false }); // 5/12: Ventas → Mis ventas (Contabilium)
const SalesPipeline = lazyNamed(() => import("./SalesPipeline.jsx"), "default", { preload: false }); // 7/12: Ventas → Embudo
const Ventas0003 = lazyNamed(() => import("./Ventas0003.jsx"), "default", { preload: false }); // 11/12: Ventas → Ventas 0003 (asignar vendedor)
const Gastos = lazyNamed(() => import("./Gastos.jsx"), "default", { preload: false });
const PdfEditor = lazyNamed(() => import("./PdfEditor.jsx"), "default", { preload: false }); // 04/12: Editor de PDF (reemplaza Nitro)
// 3/12 (Felipe): RRHH (legajos, organigrama, vacaciones, indumentaria). Lo ven solo Felipe y los lectores de RRHH.
const Rrhh = lazyNamed(() => import("./Rrhh.jsx"), "Rrhh", { preload: false });
const Mastin = lazyNamed(() => import("./Mastin.jsx"), "default", { preload: false }); // 07/12: MAS TIN (pedidos de sistemas, facturas 0003, remitos)
const Produccion = lazyNamed(() => import("./Produccion.jsx"), "Produccion", { preload: false }); // 07/12: Fábrica → Producción (carrozados)
const RunningOutPanel = lazyNamed(() => import("./Compras.jsx"), "RunningOutPanel", { preload: false });
// 01/12: Depósito 3D (Three.js) se baja recién al entrar a la pantalla: no pesa en el arranque.
const Deposito3D = lazyNamed(() => import("./logistica/Deposito3D.jsx"), "Deposito3D", { preload: false });
const RecibosNativo = lazyNamed(() => import("./RecibosNativo.jsx"), "default", { preload: false });
const EntregasNativa = lazyNamed(() => import("./EntregasNativa"), "default", { preload: false });
const TableroDeposito = lazyNamed(() => import("./EntregasNativa"), "TableroDeposito", { preload: false });
const Expresos = lazyNamed(() => import("./Expresos.jsx"), "Expresos", { preload: false });
const DosificadoNativo = lazyNamed(() => import("./logistica/LogisticaNativo.jsx"), "DosificadoNativo", { preload: false });
const FicharApp = lazyNamed(() => import("./FicharApp.jsx"), "default", { preload: false });
const ConteoNativo = lazyNamed(() => import("./logistica/LogisticaNativo.jsx"), "ConteoNativo", { preload: false });
const EtiquetasNativa = lazyNamed(() => import("./logistica/LogisticaNativo.jsx"), "EtiquetasNativa", { preload: false });
// Único de los cinco named exports de Academy.jsx que se usa acá - los
// otros (CommercialKnowledge, Coach, QuickReplies, Training) son internos,
// consumidos solo por el propio <Academy> - así que separarla en su propio
// chunk no arrastra nada que este archivo necesite.
const ImprovementCenter = lazyNamed(() => import("./ImprovementCenter"), "ImprovementCenter", { preload: false });
const ProductHub = lazyNamed(() => import("./ProductHub"), "ProductHub", { preload: false });
// 02/12: Gerencia junta pantallas que ya existen; cada parte se baja recién al abrir su pestaña.
const Gerencia = lazyNamed(() => import("./Gerencia.jsx"), "Gerencia", { preload: false });
// 02/12 v2 (Felipe: «lo más resumido posible, números»): cada pestaña de Gerencia es su propio archivo.
const GerenciaResumen = lazyNamed(() => import("./Gerencia.jsx"), "GerenciaResumen", { preload: false });
const GerenciaVendedores = lazyNamed(() => import("./Gerencia.jsx"), "GerenciaVendedores", { preload: false });
const GerenciaSaldos = lazyNamed(() => import("./GerenciaAdmin.jsx"), "GerenciaSaldos", { preload: false });
const GerenciaTesoreria = lazyNamed(() => import("./GerenciaAdmin.jsx"), "GerenciaTesoreria", { preload: false });
const GerenciaTerceros = lazyNamed(() => import("./GerenciaAdmin.jsx"), "GerenciaTerceros", { preload: false });
const GerenciaStock = lazyNamed(() => import("./GerenciaStock.jsx"), "GerenciaStock", { preload: false });
const GerenciaCanales = lazyNamed(() => import("./GerenciaCanales.jsx"), "GerenciaCanales", { preload: false });
const MlProfit = lazyNamed(() => import("./MlEconomics.jsx"), "MlProfit", { preload: false });
// 03/12: RADAR (Mercado Libre, Shopify y venta directa en un solo lugar, src/radar.mjs): módulo propio y resumen en Gerencia → Canales.
const Radar = lazyNamed(() => import("./Radar.jsx"), "Radar", { preload: false });
const RadarResumen = lazyNamed(() => import("./Radar.jsx"), "RadarResumen", { preload: false });
const GerenciaEquipo = lazyNamed(() => import("./GerenciaEquipo.jsx"), "GerenciaEquipo", { preload: false });
// 07/12: Gerencia → Explorar (el gerente arma su propia vista; src/explore.mjs).
const GerenciaExplorar = lazyNamed(() => import("./GerenciaExplorar.jsx"), "GerenciaExplorar", { preload: false });
const PriceAdmin = lazyNamed(() => import("./PriceAdmin.jsx"), "PriceAdmin", { preload: false });
const ProductRanking = lazyNamed(() => import("./ProductRanking.jsx"), "ProductRanking", { preload: false });
const GerenciaMastin = lazyNamed(() => import("./GerenciaMastin.jsx"), "GerenciaMastin", { preload: false });
const ShopifyBoard = lazyNamed(() => import("./ShopifyBoard"), "ShopifyBoard", { preload: false });
const MercadoLibreBoard = lazyNamed(() => import("./MercadoLibreBoard"), "MercadoLibreBoard", { preload: false });
const Academy = lazyNamed(() => import("./Academy"), "Academy", { preload: false });
import { LoginScreen } from "./Login";
import { MfaChallenge, useMfaGate } from "./MfaPanel.jsx";
import { canSeeWeeklySummary } from "./weekly-summary.mjs";
import { CONDICIONES_TAB, GERENCIA_TAB_KEY, gerenciaTabsFor, roleSees } from "./gerencia-tabs.mjs";
import { ErrorBoundary } from "./ErrorBoundary.jsx";
const DataSettings = lazyNamed(() => import("./DataSettings"), "DataSettings", { preload: false });
import { InteractionDetail } from "./Interactions";
import { Dashboard } from "./Dashboard";
import { useCronStatus } from "./hooks/useCronStatus";
import { useWhatsAppHealth } from "./hooks/useWhatsAppHealth";
import { shouldShowWelcome } from "./weekly-targets.mjs";
import { TOUR_ROLE_LABELS, readTourSeen, saveTourSeen, shouldAutoShowTour, tourRoleOf, tourSteps } from "./quick-tour.mjs";
import {
  onlineConfigured,
  supabase,
} from "./online";
import { makeRequestsApi } from "./prospect-requests.mjs";
import { planTasks } from "./trello-plan-import.mjs";
import { toggleCardDone } from "./boards.mjs";
import { applyTrelloUpdates } from "./trello-json-import.mjs";
import { mlCallbackParams } from "./ml-callback.mjs";
import { CHANNEL_ADMINS, isChannelAdmin, noteMyRole } from "./user-channels.mjs";
import { readTheme } from "./theme.mjs";
import { canSeeRapypMap, ownsFelipeTools } from "./personal-tools.mjs";
const Sales = lazyNamed(() => import("./Sales"), "default");
// Vistas y modales que no se ven al abrir la app (la entrada es Hoy/dashboard):
// cada una va a su propio chunk y se baja al entrar por primera vez. Login,
// Dashboard, Tasks e Interactions quedan estáticos porque Dashboard y
// ClientDetail los comparten (TaskList, InteractionRow).

const Clients = lazyNamed(() => import("./Clients"), "Clients");
const Prospeccion = lazyNamed(() => import("./Prospeccion"), "Prospeccion");
const ClientEmails = lazyNamed(() => import("./ClientEmails.jsx"), "ClientEmails", { preload: false });
const ClientsDataTools = lazyNamed(() => import("./ClientsDataTools.jsx"), "ClientsDataTools", { preload: false });
const WeeklyTargets = lazyNamed(() => import("./WeeklyTargets.jsx"), "WeeklyTargets", { preload: false });
const Conversations = lazyNamed(() => import("./Conversations"), "Conversations", { preload: false });
const WhatsAppInbox = lazyNamed(() => import("./WhatsAppInbox"), "WhatsAppInbox", { preload: false });
const Profile = lazyNamed(() => import("./Settings"), "Profile");
const TestCleanupPanel = lazyNamed(() => import("./Settings"), "TestCleanupPanel", { preload: false });
const InteractionForm = lazyNamed(() => import("./InteractionForm"), "InteractionForm");
const InboxDraftModal = lazyNamed(() => import("./InboxComponents"), "InboxDraftModal");
const ClientDetail = lazyNamed(() => import("./ClientDetail"), "ClientDetail");
const CommandPalette = lazyNamed(() => import("./CommandPalette"), "CommandPalette");
const ShortcutsHelp = lazyNamed(() => import("./ShortcutsHelp"), "ShortcutsHelp");
const QuickTour = lazyNamed(() => import("./QuickTour.jsx"), "QuickTour");
import {
  clientSearchText,
  withClientContact,
} from "./client-contacts.mjs";
import { shouldCreateFollowup } from "./followup-policy.mjs";
import { useWorkspaceSync } from "./hooks/useWorkspaceSync";
import { useSharedNotesSync } from "./hooks/useSharedNotesSync";
import { useSelectedRecords } from "./hooks/useSelectedRecords";
import { postponeTask } from "./day-review.mjs";
import { useNavGroups } from "./hooks/useNavGroups";
import { useSalesActions } from "./hooks/useSalesActions";
import { useInboxActions } from "./hooks/useInboxActions";
import { useRapypClients } from "./hooks/useRapypClients";
import { useClientesCompras } from "./hooks/useClientesCompras";
import { useClientHealth } from "./hooks/useClientHealth.js";
import { useClientSellers } from "./hooks/useClientSellers.js";
import { contabiliumView, contactRequirementError, ensureReferencedClients, materialize } from "./contabilium-clients.mjs";
import { arToday } from "./ar-date.mjs";
import { useClientActions } from "./hooks/useClientActions";
import { AppSidebar, MOSTRADOR_ITEM, NAV_GROUPS, NAV_ITEMS, PROFILE_GROUP, RRHH_ITEM, SECTION_TABS, sectionOf } from "./AppSidebar.jsx";
import { hiddenSet, menuChoices, showAll, toggleHidden } from "./menu-hidden.mjs";
import { withRrhh } from "./rrhh-nav.mjs";
import { withMostrador } from "./mostrador-nav.mjs";
import MenuCustomizer from "./MenuCustomizer.jsx";
import { SectionTabs } from "./SectionTabs.jsx";
// 11/12 (velocidad): la ayuda «?» (con todos sus textos) se baja recién al tocarla.
const ScreenHelp = lazyNamed(() => import("./ScreenHelp.jsx"), "ScreenHelp", { preload: false });
import { selectedTabTexts } from "./screen-help-alias.mjs";
import { FUTURE_MODULES, PREVIEW_ROLE_KEY, ROLES } from "./poliplast-app-plan.mjs";
import { PENDING_ROLE, accessAllows, ficheroPermitido } from "./team-access.mjs";
import { CLIENTS_TABS, MAP_TABS, RADAR_TABS, visibleTabs } from "./screen-tabs.mjs";
import { useMyAccess, useTeamStore } from "./team-store.js";
import { useRrhhAccess } from "./rrhh-data.js";
import { useMisCajas } from "./hooks/useMisCajas.js";
import { soloCajas as tieneSoloCajas } from "./cajas-acceso.mjs";
import { useRoleAccess } from "./role-access-store.js";
import { TeamAccess } from "./TeamAccess.jsx";
import { DemoModule } from "./DemoModules.jsx";
// 07/12 (revisión global): el cotizador se baja aparte (antes iba en el arranque: ~100 kB que no se usan en Inicio).
const QuoteBuilder = lazyNamed(() => import("./QuoteBuilder.jsx"), "QuoteBuilder");
// 07/12 (revisión global): Stock se baja aparte (arrastraba precios, costos y cotizador al arranque); se precarga igual.
const StockHub = lazyNamed(() => import("./StockHub.jsx"), "StockHub");
import { myClientsWithoutEmail } from "./client-emails.mjs";
import { businessDaysFromToday } from "./quote-model.mjs";
import { AppReports, ReportProblem } from "./ReportProblem.jsx";
import { NotificationBell } from "./NotificationBell.jsx";
import { buildNotifications } from "./notifications.mjs";
import { useOpsAlerts } from "./hooks/useOpsAlerts.js";
import { useEntregasEvents } from "./hooks/useEntregasEvents.js";
import { useReclamosRecientes } from "./hooks/useReclamosRecientes.js";
import { useMlPendingQuestions } from "./hooks/useMlPendingQuestions.js";
import { useMostradorPending } from "./hooks/useMostradorPending.js";
import { useNotifySounds } from "./hooks/useNotifySounds.js";
import { questionBadgeCount, questionNews } from "./ml-question-rules.mjs";
import { useStockMinimo } from "./hooks/useStockMinimo.js";
import { abrirStockFiltro } from "./BajoMinimoResumen.jsx";
import { applyPrefs, cleanPrefs, entregasNews, reclamosNews, shopifyOrderNews, stockMinimoNews, mostradorNews } from "./notification-prefs.mjs";
import { useShopifyOrderEvents } from "./hooks/useShopifyOrderEvents.js";
import { adminFetch } from "./admin-api.mjs";
import { EntregasEmbed } from "./MaquetaFrame.jsx";
import { ExpeditionChip, ExpeditionGate, readExpeditionWho, saveExpeditionWho, useExpeditionOperators } from "./ExpeditionGate.jsx";
import { AppPlanOverview, ModulePreview } from "./ModulePreview.jsx";
import { isDemoMode, isPreviewSite, withDemoData } from "./demo-mode.mjs";
import { canSee as canSeeModule, firstAllowedView } from "./module-access.mjs";
import { canAssignSales, canSeeAllSales } from "./ventas-0003.mjs";
import { canUploadStockPhoto } from "./stock-photos.mjs";
import { useModuleAccess } from "./hooks/useModuleAccess.js";
import { AppTopbar } from "./AppTopbar.jsx";
import { AssistantButton } from "./AssistantButton.jsx";
import { entriesFromNote } from "./contact-memory.mjs";
import { addToMemory } from "./contact-memory-data.js";
import { defaultExpeditionWho, isExpedicionEmail } from "./expedicion-accounts.mjs";

// "Registrar conversación" solo tiene sentido donde se sigue a un cliente
// puntual, no en todos los módulos.
// Referencia estable para props tipo array que suelen venir undefined (ej.
// data.mergeLogs / data.duplicateReviewDecisions antes de la primera fusión):
// usar "|| []" inline crearía un array nuevo en cada render de App() y
// rompería el React.memo de <Clients>, que recibe estas props.
const EMPTY_ARRAY = [];

const LOG_CONVERSATION_VIEWS = ["conversations"];

const STORAGE_KEY = "poliplast-sales-copilot-v1";
// Mismos 6 grupos que arma navGroups más abajo - repetidos acá porque hacen
// falta antes de que el componente pueda armar navGroups (son el estado
// inicial "todo colapsado").
const NAV_GROUP_NAMES = ["Inicio", "Gerencia", "Vender", "Productos y canales", "Depósito", "Administración", "Aprender"];

function loadState() {
  let state = initialState;
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY));
    state = stored ? { ...initialState, ...stored, inbox: stored.inbox || [] } : initialState;
    // Poliplast App: los datos INVENTADOS de la prueba nunca se mezclan con una cuenta real.
    if (onlineConfigured && stored?.demo) state = initialState;
  } catch { /* copia local rota: arranca vacío */ }
  // Poliplast App (prueba): en el link de prueba se cargan datos inventados la primera vez.
  return isDemoMode({ online: onlineConfigured }) ? withDemoData(state) : state;
}

const VIEW_KEY = "poliplast-current-view";
const SAVED_VIEWS = new Set(["dashboard", "conversations", "inbox", "tasks", "sales", "clients", "prospecting", "mercadolibre", "shopify", "mejoras", "productos", "radar", "academy", "quoter", "entregas", "map", "techdocs", "profile", "settings", "plan", "team", "avisos", "etiquetas", "conteo", "dosificado", "recibos", "facturacion", "compras", "gastos", "stock", "deposito3d", "gerencia", "tambores", "fichar", "expresos", "fichero", "rrhh", "pdf", "mostrador", "produccion", "mastin"]);
function readSavedView() {
  try {
    // 07/12: un link compartido de Gerencia → Explorar («#explorar=…») abre esa pestaña con la vista.
    if (/[#&]explorar=/.test(window.location.hash || "")) { sessionStorage.setItem(GERENCIA_TAB_KEY, "explorar/explorar"); return "gerencia"; }
    const saved = sessionStorage.getItem(VIEW_KEY);
    return SAVED_VIEWS.has(saved) ? saved : "dashboard";
  } catch { return "dashboard"; }
}

export default function App() {
  const [narrowScreen, setNarrowScreen] = useState(() => typeof window !== "undefined" && window.matchMedia?.("(max-width: 760px)").matches);
  useEffect(() => {
    const query = window.matchMedia?.("(max-width: 760px)");
    if (!query) return undefined;
    const onChange = (event) => setNarrowScreen(event.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  const prospectRequests = useMemo(() => makeRequestsApi(supabase), []);
  const confirm = useConfirm();
  const [data, setData] = useState(loadState);
  const {
    session,
    myChannels,
    authReady,
    remoteReady,
    localReady,
    syncStatus,
    readiness,
    outboundStatusEvents,
    retryLoad,
    retrySave,
  } = useWorkspaceSync(data, setData);
  // 01/12 (velocidad): la precarga de pantallas espera a que lleguen los datos (antes competía con ellos desde los 2,5 s)
  // y solo baja las de uso diario. Sin conexión lenta ni ahorro de datos.
  const preloadDone = useRef(false);
  useEffect(() => {
    if (preloadDone.current || (session && !remoteReady)) return undefined;
    const saveData = navigator.connection?.saveData || /2g/.test(navigator.connection?.effectiveType || "");
    if (saveData) return undefined;
    const timer = setTimeout(() => { preloadDone.current = true; preloadScreens(); }, 4000);
    return () => clearTimeout(timer);
  }, [session, remoteReady]);
  const cronStatus = useCronStatus(session);
  const whatsappHealth = useWhatsAppHealth(session);
  // 23/10: lo que anota cada uno se comparte para que el asistente y el resumen aprendan de todo el equipo.
  useSharedNotesSync(onlineConfigured && session ? supabase : null, session?.user?.email, String(session?.user?.user_metadata?.full_name || ""), data, Boolean(remoteReady));
  // Al volver de autorizar Mercado Libre se abre Configuración → Datos y conexiones → Mercado Libre para terminar la conexión.
  // Al recargar (F5) se queda en el módulo donde estaba (21/10, pedido de Felipe). Se guarda por pestaña:
  // una pestaña nueva arranca en Inicio.
  const [pickedView, setView] = useState(() => (mlCallbackParams() ? "settings" : readSavedView()));
  const deniedModules = useModuleAccess(supabase, session?.user?.email, Boolean(onlineConfigured && session));
  // Si a esta cuenta le quitaron la pantalla (guardada o abierta desde un atajo), cae en la primera que sí puede ver.
  // Poliplast App (prueba): «Ver como» un rol. Solo filtra el menú en este navegador; no cambia permisos.
  const [previewRole, setPreviewRole] = useState(() => { try { return localStorage.getItem(PREVIEW_ROLE_KEY) || "admin"; } catch { return "admin"; } });
  // Equipo y cuentas (prueba): roles y módulos de cada persona, guardados en este navegador.
  const signedEmail = session?.user?.email || "";
  // 3/12 (seguridad): si la persona activó la verificación en dos pasos, después de la contraseña pide el código.
  const mfaGate = useMfaGate(onlineConfigured ? supabase : null, session);
  // 02/12: lo que ve cada perfil lo puede cambiar el administrador (Equipo y cuentas → Perfiles).
  const roleStore = useRoleAccess({ online: Boolean(onlineConfigured && session), supabase, email: signedEmail });
  const myAccessRaw = useMyAccess({ online: Boolean(onlineConfigured && session), supabase, email: signedEmail });
  // 03/12 (sin candados): Felipe (owner) ve siempre lo que antes era «solo Felipe»; al resto se le tilda (OWNER_KEYS).
  const ownerTools = ownsFelipeTools(signedEmail, onlineConfigured);
  // 7/12: ya leída la base, una cuenta sin perfil (se registró sola) queda «pendiente» hasta que un administrador le asigne uno.
  const accountPending = Boolean(onlineConfigured && session && myAccessRaw.loaded && !myAccessRaw.role && !isChannelAdmin(signedEmail));
  const myAccess = useMemo(() => ({ ...myAccessRaw, ...(accountPending ? { role: PENDING_ROLE } : {}), roleChanges: roleStore.changes, owner: ownerTools }), [myAccessRaw, accountPending, roleStore.changes, ownerTools]);
  // 30/11: el perfil «Administrador» (Equipo y cuentas) también es administrador en toda la app.
  noteMyRole(signedEmail, myAccess.role);
  const isAdminUser = !onlineConfigured || isChannelAdmin(signedEmail);
  const teamStore = useTeamStore({ online: Boolean(onlineConfigured && session), supabase, isAdmin: isAdminUser, accessToken: session?.access_token || "" });
  const team = teamStore.team;
  const accessFor = (value) => {
    if (String(value).startsWith("person:")) return { ...(team.find((person) => `person:${person.email}` === value) || { role: "comercial" }), roleChanges: roleStore.changes };
    // 03/12: mirando «como Administrador» un administrador ve lo suyo (lo que le tildaron de lo que era «solo Felipe»).
    if ((value || "admin") === "admin") return { role: "admin", overrides: myAccess.overrides || {}, roleChanges: roleStore.changes, owner: ownerTools };
    return { role: value, overrides: {}, roleChanges: roleStore.changes };
  };
  // Lo que se ve: el administrador puede «ver como» un rol o una persona; el resto ve lo suyo (rol + cambios).
  // 04/12 (Felipe: «Comisiones únicamente en Gerencia, en su tablero»): Gerencia → Ventas → Comisiones.
  const comisionesAllowed = useComisionesAccess(onlineConfigured && session ? supabase : null, signedEmail, myAccess.role || "");
  const previewAccessBase = useMemo(() => (isAdminUser ? accessFor(previewRole) : myAccess), [isAdminUser, previewRole, team, myAccess, roleStore.changes, ownerTools]);
  // 06/12 (Felipe): «Mi menú». Lo que cada uno oculta para sí (data.menuHidden) se aplica a su propia vista; mirando
  // «como» otro perfil no cuenta (se ve lo que ve ese perfil).
  const ownView = !isAdminUser || previewRole === "admin";
  const menuHiddenIds = useMemo(() => (ownView && !isExpedicionEmail(signedEmail) ? hiddenSet(data.menuHidden) : new Set()), [ownView, data.menuHidden, signedEmail]);
  const previewAccess = useMemo(() => (menuHiddenIds.size ? { ...previewAccessBase, menuHidden: menuHiddenIds } : previewAccessBase), [previewAccessBase, menuHiddenIds]);
  const [menuCustomOpen, setMenuCustomOpen] = useState(false);
  const toggleMenuHidden = useCallback((key) => setData((current) => ({ ...current, menuHidden: toggleHidden(current.menuHidden, key) })), []);
  const showWholeMenu = useCallback(() => setData((current) => ({ ...current, menuHidden: showAll() })), []);
  // Inicio adaptable: una tarjeta aparece si la persona ve su módulo y el rol que se está mirando también.
  // 02/12: «entregas-parciales» es el submódulo de Entregas (la tarjeta de pendientes viejos de Inicio).
  // 03/12 (Felipe): «Tambores y máquinas» es una pestaña de Stock (no del Inicio). La ven Expedición, depósito, Gerencia y
  // administradores (no es un módulo del menú ni de permisos: va por rol).
  // Stock con «Ver como»: el administrador ve lo del perfil que está mirando
  const stockAccess = isAdminUser ? previewAccess : myAccess;
  const stockAdmin = isAdminUser && (previewAccess?.role || "admin") === "admin";
  const allowsHomeModule = useCallback((module) => (module === "entregas-parciales" ? canSeeModule(session?.user?.email, deniedModules, "entregas") && accessAllows(previewAccess, "entregas", "Entregas parciales") : canSeeModule(session?.user?.email, deniedModules, module) && accessAllows(previewAccess, module)), [session?.user?.email, deniedModules, previewAccess]);
  const pickPreviewRole = (role) => {
    setPreviewRole(role);
    try { localStorage.setItem(PREVIEW_ROLE_KEY, role); } catch { /* sin almacenamiento */ }
    if (!accessAllows(accessFor(role), view)) setView("dashboard");
  };
  const demo = isDemoMode({ online: onlineConfigured });
  // Conteo/Dosificado/Cortes sin PIN: el servidor firma persona, depósito y si es administrador de Logística.
  const conteoFirma = useCallback(({ persona, deposito }) => adminFetch({ action: "app-firma", persona, deposito })
    .then((response) => (response.ok ? response.json() : null)).then((body) => body?.firma || null).catch(() => null), []);
  // Link de prueba (con tus datos reales o con datos inventados): módulos de otras apps desde el mismo link.
  const previewSite = isPreviewSite();
  // Si a esta cuenta le quitaron la pantalla (por permiso o por su rol), cae en la primera que sí puede ver.
  // 3/12: RRHH lo decide la base (puede_ver_rrhh); al «ver como» otro perfil, un administrador no lo ve.
  const rrhhAccess = useRrhhAccess(onlineConfigured && session ? supabase : null, signedEmail);
  // 03/12: además del perfil/«Qué ve» (rrhh), que la base lo deje.
  const canRrhh = rrhhAccess.ok && (isAdminUser ? previewRole === "admin" : accessAllows(myAccess, "rrhh"));
  // 03/12 (Felipe: «el Fichero que lo tengan habilitado Felipe y Diego nomás; que esté en RRHH»): pestaña RRHH → Fichero.
  // Felipe siempre y a quien se lo tilden en «Qué ve» (rrhh.fichero; ficheroPermitido). Los lectores de RRHH NO lo ven
  // solos. Quien tiene el tilde pero no es lector de RRHH entra a RRHH y ve solo esa pestaña (sin legajos ni sueldos).
  // La base (puede_ver_fichero) y el servidor (lib/fichero.mjs) vuelven a fijarse lo mismo.
  const puedeFichero = ficheroPermitido(previewAccess);
  const veRrhh = canRrhh || puedeFichero;
  // 4/12 (Felipe): Mostrador es su propia entrada del menú (Vender). 06/12: además de administradores y Ezequiel, lo ve
  // quien tenga el tilde Mostrador en «Qué ve» (module_access sales.mostrador, el mismo que mira la base).
  const veMostrador = accessAllows({ email: isAdminUser ? "" : signedEmail, ...previewAccess }, "mostrador");
  // 06/12 (Felipe: «las cajas las ve quien esté habilitado»): quien tiene cajas asignadas (recibos.caja_accesos) sin Cobros
  // completo ve una entrada «Cajas» = Cobros con solo Cajas, Salidas, Cierre y Planilla (src/cajas-acceso.mjs).
  const misCajas = useMisCajas(onlineConfigured && session && !isExpedicionEmail(signedEmail) ? supabase : null, signedEmail);
  const cobrosCompleto = canSeeModule(signedEmail, deniedModules, "recibos") && accessAllows(previewAccess, "recibos");
  // 06/12: Poli en vivo lee solo lo que la persona ve en el menú (src/assistant-live.mjs); el servidor vuelve a filtrar.
  const liveAccess = useMemo(() => ({ email: signedEmail, fullName: data.profileName || "", userId: session?.user?.id || null, role: previewAccess?.role || (isAdminUser ? "admin" : ""), allows: (module) => (module === "recibos" ? cobrosCompleto : allowsHomeModule(module)) }), [signedEmail, data.profileName, session?.user?.id, previewAccess?.role, isAdminUser, cobrosCompleto, allowsHomeModule]);
  const veSoloCajas = !cobrosCompleto && !isAdminUser && tieneSoloCajas(misCajas);
  // 06/12 (Felipe: «en modo administrador quiero ver absolutamente todo»): Tambores y máquinas se esconde a Gerencia (lo
  // tiene en su tablero) pero no al administrador.
  const viewAllowed = (id) => (id === "tambores" && previewAccess.role !== "admin" && accessAllows(previewAccess, "gerencia") ? false : id === "rrhh" ? veRrhh : id === "mostrador" ? veMostrador : id === "fichero" ? false : id === "recibos" ? cobrosCompleto || veSoloCajas : canSeeModule(signedEmail, deniedModules, id) && accessAllows(previewAccess, id));
  // 05/12: Cobros → Clientes / Resumen tienen un acceso a su «hermana» (Facturación → Saldos, Gerencia → Tesorería).
  // abrirDesdeCobros(destino, true) solo pregunta si la persona puede ir; sin el segundo argumento, navega.
  const abrirDesdeCobros = (destino, soloConsulta = false) => {
    const target = destino === "saldos" ? "facturacion" : destino === "tesoreria" ? "gerencia" : destino === "clientes" ? "clients" : "";
    if (!target || !viewAllowed(target)) return false;
    if (destino === "saldos" && !accessAllows(previewAccess, "facturacion", "Saldos")) return false;
    if (soloConsulta) return true;
    try {
      if (destino === "saldos") sessionStorage.setItem("poliplast-open-facturacion", "Saldos");
      else sessionStorage.setItem(GERENCIA_TAB_KEY, "administracion/tesoreria");
    } catch { /* abre igual */ }
    setView(target);
    return true;
  };
  // 03/12 (Felipe: «que lo que sumás aparezca en Qué ve»): cada pestaña de una pantalla es un permiso (src/screen-tabs.mjs).
  const tabAllowed = (module, label) => viewAllowed(module) && accessAllows(previewAccess, module, label);
  const allowsTabOf = (module) => (label) => tabAllowed(module, label);
  // 03/12: RADAR. Canales = pestañas con permiso (Mercado Libre, Shopify, Venta directa). openRadar lleva a la pantalla
  // donde se resuelve cada oportunidad (con la pestaña o el filtro ya elegido, como hace «Qué atender hoy»).
  const radarTabs = RADAR_TABS.filter((tab) => tab.que);
  const openRadar = (go = {}) => {
    const store = (key, value) => { try { sessionStorage.setItem(key, value); } catch { /* sin almacenamiento: abre la pantalla igual */ } };
    if (go.view === "prospecting" && !viewAllowed("prospecting")) {
      if (go.clientId) { setView("clients"); setSelectedClientId(go.clientId); }
      return;
    }
    if (!go.view || !viewAllowed(go.view)) return;
    if (go.view === "shopify") store("poliplast-open-shopify", go.issue || `tab:${go.tab || "mejorar"}`);
    if (go.view === "mercadolibre" && go.tab) store("poliplast-open-ml", `tab:${go.tab}`);
    if (go.view === "productos" && go.filter) store("poliplast-open-productos", go.filter);
    if (go.view === "prospecting" && go.queue) store("poliplast-queue-view", go.queue);
    setView(go.view);
  };
  // 06/12: Academia → Mercado Libre abre la pantalla real de cada lección (misma memoria que usan el RADAR y las alertas).
  const openFromAcademy = (go = {}) => {
    if (!go.view || !viewAllowed(go.view)) return;
    try {
      if (go.view === "productos" && go.productosTab) sessionStorage.setItem("poliplast-productos-tab", go.productosTab);
      if (go.view === "gerencia" && go.gerenciaTab) sessionStorage.setItem(GERENCIA_TAB_KEY, go.gerenciaTab);
    } catch { /* sin almacenamiento: abre la pantalla igual */ }
    if (go.view === "mercadolibre") { openRadar(go); return; }
    setView(go.view);
  };
  const canOpenFromAcademy = (go = {}) => Boolean(go.view) && viewAllowed(go.view);
  const view = viewAllowed(pickedView) ? pickedView : (viewAllowed("dashboard") ? "dashboard" : firstAllowedView(signedEmail, deniedModules));
  // 1/12 (revisión de UX): la configuración va al menú del perfil (las iniciales) y «Ver como» también.
  const profileItems = (NAV_GROUPS.find(([name]) => name === PROFILE_GROUP)?.[1] || [])
    .filter(([id]) => id !== "profile" && viewAllowed(id))
    .map(([id, label, Icon]) => ({ id, label, Icon, onClick: () => setView(id) }));
  const viewAs = isAdminUser ? { value: previewRole, onChange: pickPreviewRole, options: [...ROLES.map((role) => [role.id, role.label]), ...(previewRole.startsWith("person:") ? [[previewRole, previewAccess.name || "Persona"]] : [])] } : null;
  const section = sectionOf(view);
  // «Mi menú»: una pantalla que la persona ocultó tampoco aparece como pestaña de su sección (salvo la que está abierta).
  const sectionTabs = section ? SECTION_TABS[section].filter(([id]) => viewAllowed(id) && (id === view || !menuHiddenIds.has(id))) : [];
  const menuChoiceList = useMemo(() => menuChoices(withRrhh(withMostrador(NAV_GROUPS, veMostrador, MOSTRADOR_ITEM), veRrhh, RRHH_ITEM), {
    allowsView: viewAllowed,
    allowsTab: (module, label) => accessAllows(previewAccessBase, module, label),
    extra: Object.entries(SECTION_TABS).flatMap(([parent, tabs]) => tabs.filter(([id]) => id !== parent).map(([id, label]) => [parent, id, label])),
  }), [menuCustomOpen, previewAccessBase, veMostrador, veRrhh, deniedModules]); // eslint-disable-line react-hooks/exhaustive-deps
  // 30/11: Base técnica vive dentro de Academia (pestaña «Fichas técnicas») y el Centro de mejoras dentro de
  // Productos (pestaña «Mejoras»); los enlaces viejos llevan ahí.
  useEffect(() => {
    // 02/12 (Felipe): el Depósito 3D es una pestaña de Stock; la vista vieja guardada lleva ahí.
    if (pickedView === "deposito3d") {
      try { sessionStorage.setItem("poliplast-stock-tab", "deposito3d"); } catch { /* abre Stock igual */ }
      setView("stock");
    } else if (pickedView === "techdocs") {
      try { sessionStorage.setItem("poliplast-academy-section", "technical"); } catch { /* abre Academia igual */ }
      setView("academy");
    } else if (pickedView === "fichero") {
      // 03/12: el Fichero pasó a ser una pestaña de RRHH; la vista vieja guardada lleva ahí.
      try { localStorage.setItem("poliplast-rrhh-tab", "fichero"); } catch { /* abre RRHH igual */ }
      setView("rrhh");
    } else if (pickedView === "mejoras") {
      try { sessionStorage.setItem("poliplast-productos-tab", "mejoras"); } catch { /* abre Productos igual */ }
      setView("productos");
    } else if (pickedView === "stock") {
      // 02/12 (Gerencia v3): Condiciones se mudó de Stock a Gerencia → Condiciones; la pestaña vieja guardada lleva ahí.
      let tab = "";
      try { tab = sessionStorage.getItem("poliplast-stock-tab") || ""; } catch { /* sin almacenamiento */ }
      if (tab === "condiciones") {
        try { sessionStorage.removeItem("poliplast-stock-tab"); sessionStorage.setItem(GERENCIA_TAB_KEY, CONDICIONES_TAB); } catch { /* abre Gerencia igual */ }
        setView("gerencia");
      }
    }
  }, [pickedView]);
  useEffect(() => { try { sessionStorage.setItem(VIEW_KEY, view); } catch { /* sin almacenamiento */ } }, [view]);
  // 9/12 (Felipe): uso de la app por módulo. Una vez por pantalla, por día y por pestaña del navegador (directo a la base).
  useEffect(() => {
    if (!onlineConfigured || !session?.user?.email || demo || !view) return;
    const key = `poliplast-uso:${new Date().toISOString().slice(0, 10)}:${view}`;
    try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, "1"); } catch { /* sin almacenamiento: registra igual */ }
    Promise.resolve(supabase.rpc("registrar_uso", { p_modulo: String(view) })).catch(() => {});
  }, [view, session?.user?.email, demo]);
  // 12/12 (Felipe: «cada pantalla en 1 o 2 segundos»): cuánto tarda de verdad cada pantalla en traer sus datos.
  useEffect(() => {
    if (!onlineConfigured || !session?.user?.email || demo) return;
    installSpeedMonitor((params) => supabase.rpc("registrar_velocidad", params));
  }, [session?.user?.email, demo]);
  useEffect(() => { if (view) screenOpened(String(view)); }, [view]);
  // Cuenta de expedición (compartida): antes de usar la app se elige quién es y el depósito.
  // 30/11 (Felipe): «¿Quién sos?» SOLO para la cuenta compartida de expedición; el resto firma con su nombre (o el de su mail).
  const logisticaMe = useMemo(() => {
    const full = String(session?.user?.user_metadata?.full_name || "").trim();
    if (full) return full;
    const local = String(signedEmail || "").split("@")[0].replace(/[._-]+/g, " ").trim();
    return local ? local.replace(/\b\w/g, (c) => c.toUpperCase()) : "";
  }, [session?.user?.user_metadata?.full_name, signedEmail]);
  const isExpedition = previewAccess.role === "expedicion" || isExpedicionEmail(signedEmail);
  // 3/12 (Felipe): la cartera se alimenta sola de Contabilium (clientes_compras), sin importar CSV. Nunca borra ni pisa
  // lo comercial; las diferencias fiscales se revisan en Empresas → Directorio e importar.
  // 3/12 (ajuste): NO se copian al espacio de trabajo; Empresas muestra la unión de la cartera + los de Contabilium
  // leídos en vivo. Una fila «de Contabilium» se guarda en la cartera recién cuando alguien la usa.
  const clientesCompras = useClientesCompras(onlineConfigured && session ? supabase : null, Boolean(onlineConfigured && session && remoteReady && !isExpedition && viewAllowed("clients")));
  const ctbView = useMemo(
    () => contabiliumView(data.clients || EMPTY_ARRAY, clientesCompras.rows, { deletedIds: data.deletedRecordIds?.clients || EMPTY_ARRAY, today: arToday() }),
    [data.clients, clientesCompras.rows, data.deletedRecordIds],
  );
  // Si una tarea / conversación / venta quedó apuntando a una fila «de Contabilium», esa empresa pasa a la cartera.
  useEffect(() => {
    if (!ctbView.virtualById.size) return;
    setData((current) => ensureReferencedClients(current, ctbView.virtualById));
  }, [ctbView, data.tasks, data.interactions, data.opportunities, data.sales]);
  // 02/12 (Felipe: «al poner Ver como Expedición no nos deja cambiar a otro módulo»): el «¿Quién sos?» tapaba TODAS las
  // pantallas y parecía trabado. Ahora solo lo pide la cuenta real de expedición; un administrador que mira «como»
  // Expedición entra con su propio nombre (y puede elegir otro con «Cambiar»).
  const isExpeditionAccount = isExpedicionEmail(signedEmail) || (!isAdminUser && myAccess.role === "expedicion");
  // «Mi menú» no va en la cuenta compartida de expedición (lo que oculta uno se le ocultaría a todos) ni mirando otro perfil.
  const canCustomizeMenu = ownView && !isExpeditionAccount;
  const [expeditionWhoSaved, setExpeditionWhoState] = useState(readExpeditionWho);
  const [choosingWho, setChoosingWho] = useState(false);
  // 7/12 (Felipe): la cuenta de Braian (Mar del Plata; antes expedicion2@) arranca como Braian en Mar del Plata sin preguntar; «Cambiar»
  // deja elegir otro. La de Villa Domínico (la usan 5) sigue preguntando «¿quién sos?».
  const expeditionDefault = isExpeditionAccount && !choosingWho ? defaultExpeditionWho(signedEmail) : null;
  const expeditionWho = expeditionWhoSaved || expeditionDefault || (isExpedition && !isExpeditionAccount && !choosingWho ? { who: logisticaMe || "Administrador", deposit: "Villa Domínico", preview: true } : null);
  const expeditionOperators = useExpeditionOperators(onlineConfigured && session ? supabase : null);
  const setExpeditionWho = (value) => { setChoosingWho(!value); setExpeditionWhoState(value); saveExpeditionWho(value); };
  // 02/12 (Felipe: «la bienvenida le dice a todos lo mismo»): guía rápida por perfil (src/quick-tour.mjs). Se abre sola
  // la primera vez (y cuando cambia el perfil o la versión de la guía) y desde «?» → «Ver guía rápida».
  const tourRole = isAdminUser ? (previewAccess.role || "admin") : (myAccess.role || "");
  const tourAllows = useCallback((module, child = "") => viewAllowed(module) && (!child || accessAllows(previewAccess, module, child)), [previewAccess, signedEmail, deniedModules]); // eslint-disable-line react-hooks/exhaustive-deps
  const [tour, setTour] = useState(null);
  const openTour = useCallback(async () => {
    const { hasTourTarget } = await import("./QuickTour.jsx");
    const steps = tourSteps(tourRole, tourAllows, { hasTarget: hasTourTarget });
    if (steps.length) setTour({ steps, role: tourRole });
  }, [tourRole, tourAllows]);
  const closeTour = useCallback(() => { setTour((current) => { if (current) saveTourSeen(signedEmail, current.role); return null; }); }, [signedEmail]);
  const tourReady = (!onlineConfigured || Boolean(session && (isAdminUser || myAccess.loaded))) && !(isExpedition && !expeditionWho);
  useEffect(() => {
    if (!tourReady || tour || !shouldAutoShowTour(readTourSeen(signedEmail), tourRole)) return undefined;
    const timer = setTimeout(openTour, 1200);
    return () => clearTimeout(timer);
  }, [tourReady, tourRole, signedEmail]); // eslint-disable-line react-hooks/exhaustive-deps
  // Campanita (26/11): tareas vencidas o de hoy, alertas abiertas y, para administradores, avisos del equipo.
  const opsAlerts = useOpsAlerts(onlineConfigured && session ? supabase : null);
  const [teamReports, setTeamReports] = useState([]);
  useEffect(() => {
    if (!onlineConfigured || !session || !isAdminUser) return undefined;
    let alive = true;
    const load = () => adminFetch({ action: "app-report", op: "list" }).then((response) => response.json()).then((body) => { if (alive) setTeamReports(body.items || []); }).catch(() => {});
    load();
    // 11/12 (consumo de Vercel): con la pestaña escondida no pregunta cada 5 min.
    const timer = setInterval(() => { if (document.visibilityState !== "hidden") load(); }, 5 * 60000);
    return () => { alive = false; clearInterval(timer); };
  }, [session, isAdminUser]);
  // Clientes de la cartera sin mail (27/11): el conteo va en la pestaña y en la campanita.
  // 02/12 (Felipe): los avisos de clientes sin mail o teléfono van a administración y al comercial de esa cartera
  // (cada uno ve los de sus clientes); no a gerencia, depósito ni expedición.
  const clientAlertsRole = ['admin', 'administrativo', 'comercial', 'jefe_ventas'].includes(previewAccess?.role || 'comercial');
  const clientsWithoutEmail = useMemo(() => myClientsWithoutEmail(data.clients || []).length, [data.clients]);
  const clientsWithoutPhone = useMemo(() => (data.clients || []).filter((client) => client && !client.deleted && !client.archived && !String(client.phone || client.whatsapp || '').replace(/\D/g, '') && !(client.contacts || []).some((contact) => String(contact?.phone || '').replace(/\D/g, ''))).length, [data.clients]);
  // 30/11: cada uno elige qué avisos recibe (data.notificationPrefs); de Entregas, sus pedidos o todos.
  const notifyPrefs = useMemo(() => cleanPrefs(data.notificationPrefs, { entregasDefault: isExpedition ? "todos" : "mios" }), [data.notificationPrefs, isExpedition]);
  const entregasEvents = useEntregasEvents(onlineConfigured && session ? supabase : null, accessAllows(previewAccess, "entregas") && !notifyPrefs.off.includes("Entregas"));
  // 02/12: avisos de «Pedidos con problemas» a quien ve Etiquetas → Reclamos (nunca a Expedición ni a los preparadores).
  const veReclamos = !isExpedition && accessAllows(previewAccess, "etiquetas", "Reclamos");
  const reclamosRows = useReclamosRecientes(onlineConfigured && session ? supabase : null, veReclamos && !notifyPrefs.off.includes("Reclamos"));
  // 04/12: preguntas de Mercado Libre sin responder → campanita (grupo «Mercado Libre»), a quien ve ML → Preguntas.
  // 9/12 (Felipe, caso Marcos): una cuenta PROPIA con perfil Expedición y Mercado Libre tildado a mano recibe las preguntas
  // (campanita con sonido y vibración). Las cuentas compartidas de expedición nunca.
  const mlTildadoAMano = Boolean(previewAccess.overrides?.["mercadolibre.preguntas"] || previewAccess.overrides?.mercadolibre);
  const vePreguntasMl = (!isExpedition || (!isExpedicionEmail(signedEmail) && mlTildadoAMano)) && tabAllowed("mercadolibre", "Preguntas (responder)") && canSeeModule(signedEmail, deniedModules, "mercadolibre", "preguntas");
  // 6/12 (Felipe): el número del menú se ve aunque la campanita de Mercado Libre esté apagada.
  const mlPending = useMlPendingQuestions(onlineConfigured && session ? supabase : null, vePreguntasMl);
  const mlQuestionCount = vePreguntasMl ? questionBadgeCount(mlPending.rows) : 0;
  // 02/12: pedidos de Shopify que cambiaron (despachado, retirado, entregado, cancelado) → campanita, grupo Alertas.
  const veShopify = !isExpedition && accessAllows(previewAccess, "shopify");
  const shopifyOrderEvents = useShopifyOrderEvents(onlineConfigured && session ? supabase : null, veShopify && !notifyPrefs.off.includes("Alertas"));
  // 02/12: stock mínimo de tambores y máquinas → Gerencia, administradores (Diego incluido). Nunca Expedición.
  const veMinimos = !isExpedition && ["admin", "gerencia"].includes(previewAccess.role || "admin");
  // 05/12 (Felipe): pedidos trabados de Entregas (crm_alerts entregas-*) → Diego (depósito), expedición y administradores.
  const veTrabados = isExpedition || ["admin", "deposito", "expedicion"].includes(previewAccess.role || "admin");
  const bajosMinimo = useStockMinimo(onlineConfigured && session ? supabase : null, veMinimos);
  // 05/12 (Felipe): pedidos de Mostrador sin responder → depósito y expedición (Braian) y administradores. La base decide qué filas ve.
  const veMostradorAviso = isExpedition || ["admin", "deposito", "expedicion"].includes(previewAccess.role || "admin");
  const mostradorPendientes = useMostradorPending(onlineConfigured && session ? supabase : null, veMostradorAviso && !notifyPrefs.off.includes("Mostrador"));
  const notificationItems = useMemo(() => applyPrefs(buildNotifications({ tasks: data.tasks || [], alerts: opsAlerts || [], reports: teamReports, noEmail: clientAlertsRole ? clientsWithoutEmail : 0, noPhone: clientAlertsRole ? clientsWithoutPhone : 0, today: today(), allows: (module) => accessAllows(previewAccess, module), entregasTrabados: veTrabados, extra: [...entregasNews(entregasEvents, { email: signedEmail, userId: session?.user?.id || "", scope: notifyPrefs.entregas }), ...(veReclamos ? reclamosNews(reclamosRows, { enMercadoLibre: accessAllows(previewAccess, "mercadolibre") }) : []), ...(vePreguntasMl && !notifyPrefs.off.includes("Mercado Libre") ? questionNews(mlPending.rows, { nickname: mlPending.nickname }) : []), ...(veShopify ? shopifyOrderNews(shopifyOrderEvents) : []), ...(veMinimos ? stockMinimoNews(bajosMinimo, today()) : []), ...(veMostradorAviso ? mostradorNews(mostradorPendientes) : [])] }), notifyPrefs), [data.tasks, opsAlerts, teamReports, previewAccess, clientsWithoutEmail, clientsWithoutPhone, clientAlertsRole, entregasEvents, signedEmail, notifyPrefs, veReclamos, reclamosRows, vePreguntasMl, mlPending, veShopify, shopifyOrderEvents, veMinimos, bajosMinimo, veTrabados, veMostradorAviso, mostradorPendientes]);
  // 05/12: sonido y vibración de los avisos nuevos que cada uno eligió (campanita → «Qué quiero recibir»).
  useNotifySounds(notificationItems, { read: data.notificationsRead || EMPTY_ARRAY, sounds: notifyPrefs.sounds, enabled: Boolean(session) });
  const markNotificationsRead = useCallback((ids) => setData((current) => ({ ...current, notificationsRead: [...new Set([...(current.notificationsRead || []), ...ids])].slice(-600) })), []);
  const setHomeLayout = useCallback((layout) => setData((current) => ({ ...current, homeLayout: layout })), []);
  const [mapTab, setMapTab] = useState("aplicadores");
  // Empresa con la que se abre el cotizador (desde "Cotizar" en la ficha); null = cotización libre.
  const [quoterClient, setQuoterClient] = useState(null);
  const [collapsedNavGroups, setCollapsedNavGroups] = useNavGroups(NAV_GROUP_NAMES);
  const [showForm, setShowForm] = useState(false);
  const [showShortcutsHelp, setShowShortcutsHelp] = useState(false);
  const [screenHelpTab, setScreenHelpTab] = useState(undefined); // 05/12: «?» de la pantalla (undefined = cerrado)
  const [showPalette, setShowPalette] = useState(false);
  const [showReport, setShowReport] = useState(false);
  // Menú minimizable (Felipe 26/11): solo íconos, con el nombre al pasar el mouse. Se recuerda en este equipo.
  const [navMini, setNavMini] = useState(() => { try { return localStorage.getItem("poliplast-app-nav-mini") === "1"; } catch { return false; } });
  const toggleNavMini = () => setNavMini((current) => { const next = !current; try { localStorage.setItem("poliplast-app-nav-mini", next ? "1" : "0"); } catch { /* sin almacenamiento */ } return next; });
  const [theme, setTheme] = useState(readTheme);
  const [clientsTab, setClientsTab] = useState("empresas");
  const [showTaskForm, setShowTaskForm] = useState(false);
  const [taskForm, setTaskForm] = useState(blankTask);
  const [editingInteractionId, setEditingInteractionId] = useState(null);
  const [form, setForm] = useState(blankInteraction);
  const [interactionContactError, setInteractionContactError] = useState("");
  const [inboxDraft, setInboxDraft] = useState(null);
  const [query, setQuery] = useState("");
  const {
    selectedInteractionId,
    setSelectedInteractionId,
    selectedClientId,
    setSelectedClientId,
    selectedTaskId,
    setSelectedTaskId,
  } = useSelectedRecords();
  // 05/12: Salud del cliente (semáforo) para Empresas y la ficha. Solo lee cuando se mira Empresas o una ficha.
  const clientHealth = useClientHealth(onlineConfigured && session ? supabase : null, ctbView.list, { enabled: !isExpedition && (view === "clients" || Boolean(selectedClientId)) });
  // 7/12: vendedor de cada empresa para el filtro de Clientes (solo se lee al abrir Clientes).
  const clientSellers = useClientSellers(onlineConfigured && session ? supabase : null, ctbView.list, { enabled: !isExpedition && view === "clients" });
  const openTaskForm = useCallback(() => setShowTaskForm(true), []);
  const searchInputRef = useRef(null);
  const hasOpenModal =
    showForm ||
    showTaskForm ||
    showShortcutsHelp ||
    screenHelpTab !== undefined ||
    showPalette ||
    Boolean(inboxDraft) ||
    Boolean(selectedInteractionId) ||
    Boolean(selectedClientId) ||
    Boolean(selectedTaskId);

  useEffect(() => {
    function handleGlobalShortcut(event) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setShowPalette(true);
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = document.activeElement;
      const isTyping =
        ["INPUT", "TEXTAREA", "SELECT"].includes(target?.tagName) ||
        target?.isContentEditable;
      if (event.key === "/" && !isTyping) {
        if (searchInputRef.current) {
          event.preventDefault();
          searchInputRef.current.focus();
        }
        return;
      }
      if (event.key === "n" && !isTyping && !hasOpenModal) {
        event.preventDefault();
        openTaskForm();
      }
    }
    window.addEventListener("keydown", handleGlobalShortcut);
    return () => window.removeEventListener("keydown", handleGlobalShortcut);
  }, [hasOpenModal, openTaskForm]);

  // 01/12 (velocidad): la copia local (hasta 4,5 MB) ya no se escribe en cada tecla: espera 1 s sin cambios y se fuerza
  // al cerrar o esconder la pestaña. Con try/catch: si el navegador no tiene lugar, la app sigue igual (la copia buena está en la base).
  const latestData = useRef(data);
  latestData.current = data;
  useEffect(() => {
    const write = () => { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(latestData.current)); } catch { /* sin lugar */ } };
    const timer = setTimeout(write, 1000);
    const flush = () => { clearTimeout(timer); write(); };
    const onHide = () => { if (document.visibilityState === "hidden") flush(); };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onHide);
    return () => { clearTimeout(timer); window.removeEventListener("pagehide", flush); document.removeEventListener("visibilitychange", onHide); };
  }, [data]);

  // Lo que el asistente puede leer de tu espacio de trabajo (21/10): tareas, ventas, historial y prospectos.
  const assistantWorkspace = useMemo(() => ({
    // 11/12 (Felipe: «lo personal lo veo solo yo»): las tarjetas de tableros personales y las archivadas nunca van al asistente.
    tasks: (data.tasks || EMPTY_ARRAY).filter((task) => !task.private && !task.archived),
    sales: data.sales || EMPTY_ARRAY,
    interactions: data.interactions || EMPTY_ARRAY,
    prospects: data.prospects || EMPTY_ARRAY,
  }), [data.tasks, data.sales, data.interactions, data.prospects]);

  // Lo que el asistente propone y la persona confirma (22/10): crear una tarea o anotar en la ficha de un
  // cliente. Mandar mensajes no existe: el CRM solo recibe.
  const assistantAction = useCallback((action) => {
    const input = action?.input || {};
    const stamp = new Date().toISOString();
    const plainName = (value) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
    const findClient = (clients, name) => {
      const wanted = plainName(name);
      if (!wanted) return null;
      return clients.find((client) => plainName(client.company) === wanted)
        || clients.find((client) => plainName(client.company).includes(wanted) || wanted.includes(plainName(client.company)));
    };
    if (action?.kind === "crear_tarea") {
      if (!String(input.titulo || "").trim()) return { ok: false, error: "Falta qué hay que hacer." };
      const dueDate = /^\d{4}-\d{2}-\d{2}$/.test(String(input.fecha || "")) ? input.fecha : today();
      setData((current) => {
        const client = findClient(current.clients || [], input.empresa);
        return { ...current, tasks: [...(current.tasks || []), {
          ...blankTask(), id: crypto.randomUUID(), clientId: client?.id || "", company: client?.company || String(input.empresa || "").trim() || "Sin empresa",
          title: String(input.titulo).trim(), dueDate, priority: ["Alta", "Media", "Baja"].includes(input.prioridad) ? input.prioridad : "Media",
          source: "asistente", done: false, createdAt: stamp, updatedAt: stamp,
        }] };
      });
      return { ok: true };
    }
    if (action?.kind === "anotar_en_cliente") {
      const client = findClient(data.clients || [], input.empresa);
      if (!client) return { ok: false, error: `No encontré "${input.empresa}" en la cartera.` };
      const line = `${today().split("-").reverse().join("/")}: ${String(input.nota || "").trim()}`;
      setData((current) => ({ ...current, clients: (current.clients || []).map((item) => (item.id === client.id
        ? { ...item, notes: [String(item.notes || "").trim(), line].filter(Boolean).join("\n"), updatedAt: stamp } : item)) }));
      return { ok: true };
    }
    return { ok: false, error: "Esa acción no existe." };
  }, [data.clients]);

  const metrics = useMemo(() => {
    const now = today();
    const weekAgo = new Date();
    weekAgo.setDate(weekAgo.getDate() - 7);
    const recent = data.interactions.filter(
      (item) => new Date(item.createdAt) >= weekAgo,
    );
    return {
      clients: data.clients.length,
      contacts: recent.length,
      effective: recent.filter((item) => item.need || item.contact).length,
      proposals: (data.opportunities || []).filter((item) =>
        ["Cotización", "Negociación"].includes(item.stage),
      ).length,
      wins: (data.opportunities || []).filter((item) => item.stage === "Ganada")
        .length,
      overdue: data.tasks.filter((task) => !task.done && task.kind !== "evento" && task.dueDate < now)
        .length,
      dueToday: data.tasks.filter((task) => !task.done && task.dueDate === now)
        .length,
    };
  }, [data]);

  // Memoizado: es la prop `clients` de <Clients>, que ahora está envuelto en
  // React.memo - sin esto se calculaba un array nuevo en cada render de
  // App() (ej. al tipear en el buscador de otra pantalla, o al tick de
  // syncStatus) y el memo nunca evitaba nada.
  // 11/12 (velocidad, celular): el texto de búsqueda de cada empresa se arma UNA vez (antes en cada tecla, para miles
  // de empresas) y el filtro va «diferido»: lo que se escribe aparece al instante y la lista se acomoda apenas puede.
  const deferredQuery = useDeferredValue(query);
  const searchingClients = Boolean(deferredQuery);
  const clientSearchIndex = useMemo(() => (searchingClients ? ctbView.list.map((client) => [client, clientSearchText(client).toLowerCase()]) : null), [ctbView, searchingClients]);
  const filteredClients = useMemo(() => {
    const needle = deferredQuery.toLowerCase();
    return needle && clientSearchIndex ? clientSearchIndex.filter(([, text]) => text.includes(needle)).map(([client]) => client) : ctbView.list;
  }, [ctbView, clientSearchIndex, deferredQuery]);

  function saveInteraction(event) {
    event.preventDefault();
    const stamp = new Date().toISOString();
    const editingInteraction = editingInteractionId
      ? data.interactions.find((item) => item.id === editingInteractionId)
      : null;
    // 3/12: también las filas «de Contabilium» (si se usa una, pasa a la cartera con su id fijo).
    const existing =
      ctbView.list.find(
        (client) => client.id === editingInteraction?.clientId,
      ) ||
      ctbView.list.find(
        (client) =>
          client.company.toLowerCase() === form.company.trim().toLowerCase(),
      );
    const fromContabilium = existing?.virtual ? materialize(existing, stamp) : null;
    // 3/12 (Felipe): una empresa nueva se da de alta con al menos un teléfono o un mail.
    if (!existing && !editingInteraction) {
      const contactError = contactRequirementError({ phone: form.clientPhone, email: form.clientEmail });
      if (contactError) { setInteractionContactError(contactError); return; }
    }
    setInteractionContactError("");
    const clientId = existing?.id || crypto.randomUUID();
    const client = {
      id: clientId,
      company: form.company.trim(),
      contact: form.contact.trim(),
      family: form.family,
      currentIntent: form.intent,
      temperature: existing?.temperature || form.temperature || "Tibio",
      stage: commercialStage(form.stage),
      outcome: form.outcome || commercialOutcome(existing),
      clientType: form.clientType,
      industry: form.industry,
      fit: form.fit,
      urgency: form.urgency,
      potential: form.potential,
      currentSupplier: form.currentSupplier,
      decisionMaker: form.decisionMaker,
      lossReason: form.lossReason,
      repurchaseTrigger: form.repurchaseTrigger,
      repurchaseDate: form.repurchaseDate,
      pipelineActive: true,
      lastContact: today(),
      updatedAt: stamp,
    };
    const { clientPhone: _clientPhone, clientEmail: _clientEmail, ...formData } = form;
    const interaction = {
      ...editingInteraction,
      ...formData,
      stage: commercialStage(form.stage),
      temperature: existing?.temperature || form.temperature || "Tibio",
      id: editingInteraction?.id || crypto.randomUUID(),
      clientId,
      createdAt: editingInteraction?.createdAt || stamp,
      updatedAt: stamp,
    };
    const tasks =
      !editingInteraction && shouldCreateFollowup(form)
        ? [
            ...data.tasks,
            {
              id: crypto.randomUUID(),
              clientId,
              company: client.company,
              title: form.nextAction.trim(),
              dueDate: form.nextDate,
              cadence: "Diaria",
              priority: (existing?.temperature || form.temperature) === "Caliente" ? "Alta" : "Media",
              done: false,
              createdAt: stamp,
              updatedAt: stamp,
            },
          ]
        : data.tasks;
    setData({
      ...data,
      clients: fromContabilium
        ? [...data.clients, { ...fromContabilium, ...client }]
        : existing
        ? data.clients.map((item) =>
            item.id === clientId ? { ...item, ...client } : item,
          )
        : [...data.clients, withClientContact({ ...client, source: "Alta en la app", createdAt: stamp }, { name: form.contact.trim(), phone: String(form.clientPhone || "").trim(), email: String(form.clientEmail || "").trim(), source: "Alta en la app" })],
      interactions: editingInteraction
        ? data.interactions.map((item) =>
            item.id === interaction.id ? interaction : item,
          )
        : [interaction, ...data.interactions],
      tasks,
    });
    // 4/12: lo que se anotó (contacto, teléfono, mail y lo escrito en el texto) suma solo a la memoria del cliente.
    if (onlineConfigured && session) {
      const memoryEntries = entriesFromNote(form);
      const target = fromContabilium || existing || client;
      if (memoryEntries.length) void addToMemory(supabase, { cuit: target.cuit || "", name: target.legalName || client.company }, memoryEntries, "nota", { bump: true });
    }
    setForm(blankInteraction());
    setEditingInteractionId(null);
    setShowForm(false);
  }

  const editInteraction = useCallback((interaction) => {
    setForm({ ...blankInteraction(), ...interaction });
    setEditingInteractionId(interaction.id);
    setSelectedInteractionId(null);
    setShowForm(true);
  }, [setSelectedInteractionId]);

  function closeInteractionForm() {
    setInteractionContactError("");
    setForm(blankInteraction());
    setEditingInteractionId(null);
    setShowForm(false);
  }

  function startClientInteraction(client) {
    setForm({
      ...blankInteraction(),
      company: client.company,
      contact: client.contact || "",
      family: client.family || "Sin definir",
      temperature: client.temperature || "Tibio",
      stage: commercialStage(client.stage),
      clientType: client.clientType || "Desconocido",
      industry: client.industry || "Desconocida",
      fit: client.fit || "A confirmar",
      urgency: client.urgency || "A confirmar",
      potential: client.potential || "Hipótesis media",
      currentSupplier: client.currentSupplier || "",
      decisionMaker: client.decisionMaker || "",
      repurchaseTrigger: client.repurchaseTrigger || "",
      repurchaseDate: client.repurchaseDate || "",
    });
    setSelectedClientId(null);
    setShowForm(true);
  }

  function startClientTask(client) {
    setTaskForm({
      ...blankTask(),
      clientId: client.id,
      company: client.company,
    });
    setSelectedClientId(null);
    setShowTaskForm(true);
  }

  const dismissWelcome = useCallback(() => {
    setData((current) => ({ ...current, welcomeDismissed: true }));
  }, [setData]);
  const openNewInteractionForm = useCallback(() => setShowForm(true), []);
  // 4/12 (QA por rol): la búsqueda de Clientes sin resultados ofrece dar de alta la empresa (se crea al registrar la conversación).
  const openNewCompany = useCallback((name) => { setForm({ ...blankInteraction(), company: name || "" }); setShowForm(true); }, []);

  const addEvent = useCallback((form) => {
    const stamp = new Date().toISOString();
    setData((current) => ({
      ...current,
      tasks: [...(current.tasks || []), {
        id: crypto.randomUUID(), clientId: "", company: form.company || "", title: form.title, dueDate: form.date,
        startTime: form.startTime, endTime: form.endTime || "", place: form.place || "", kind: "evento",
        cadence: "Única", priority: "Media", done: false, createdAt: stamp, updatedAt: stamp,
      }],
    }));
  }, []);

  // El plan Trello de Felipe se descarga solo en su cuenta (ver el efecto que llena trelloPlan).
  const [trelloPlan, setTrelloPlan] = useState([]);
  const importTrelloPlan = useCallback(() => {
    setData((current) => {
      const added = planTasks(trelloPlan, current.tasks);
      return added.length ? { ...current, tasks: [...(current.tasks || []), ...added] } : current;
    });
  }, [trelloPlan]);
  const importTrelloTasks = useCallback((added, updates = []) => {
    setData((current) => ({ ...current, tasks: [...applyTrelloUpdates(current.tasks || [], updates), ...added] }));
  }, []);

  const postponeTaskTo = useCallback((id, toDate) => {
    setData((current) => ({
      ...current,
      tasks: current.tasks.map((task) => (task.id === id ? postponeTask(task, toDate) : task)),
    }));
  }, []);

  const togglePlanCheck = useCallback((key, value) => {
    setData((current) => ({ ...current, planChecks: { ...(current.planChecks || {}), [key]: value } }));
  }, []);

  // 11/12: completar una tarjeta que se repite crea la próxima (boards.mjs toggleCardDone), desde cualquier pantalla.
  const toggleTask = useCallback((id) => {
    setData((current) => ({
      ...current,
      tasks: toggleCardDone(current.tasks || [], id, { columns: current.boardColumns || [] }),
    }));
  }, []);

  const {
    saveSale,
    saveSales,
    deleteSale,
    deleteSales,
    saveSalesGoal,
    deleteSalesGoal,
    saveBusinessUnit,
    deleteBusinessUnit,
  } = useSalesActions(data, setData, confirm);

  const {
    classifyInbox,
    archiveInbox,
    excludeInboxContact,
    restoreCommercialContact,
    restoreInbox,
    deleteInbox,
    batchClassifyInbox,
    batchArchiveInbox,
    batchExcludeInbox,
    batchDeleteInbox,
    deleteLegacyInbox,
    deleteAllLegacyInbox,
    openInboxDraft,
    openInboxContact,
    confirmInboxDraft,
  } = useInboxActions({ data, setData, confirm, session, inboxDraft, setInboxDraft, setSelectedClientId });

  const {
    deleteClient,
    mergeClient,
    undoMerge,
    markNotDuplicate,
    postponeDuplicate,
    deleteInteraction,
    deleteTask,
    updateClient,
    setClientType,
    applyClientLocations,
  } = useClientActions({ data, setData, confirm, session });
  // InteractionDetail está memoizado con memo(): estos tres handlers antes se
  // creaban inline en el JSX (nueva función en cada render de App()), lo que
  // anulaba el memo apenas se abría el modal.
  const closeInteractionDetail = useCallback(
    () => setSelectedInteractionId(null),
    [setSelectedInteractionId],
  );
  const openClientFromInteraction = useCallback(
    (clientId) => {
      setSelectedInteractionId(null);
      setSelectedClientId(clientId);
    },
    [setSelectedInteractionId, setSelectedClientId],
  );
  const deleteInteractionFromDetail = useCallback(
    async (id) => {
      if (await deleteInteraction(id)) setSelectedInteractionId(null);
    },
    [deleteInteraction, setSelectedInteractionId],
  );

  function updateTask(updatedTask) {
    const stamp = new Date().toISOString();
    setData((current) => ({
      ...current,
      tasks: current.tasks.map((task) =>
        task.id === updatedTask.id
          ? { ...task, ...updatedTask, updatedAt: stamp }
          : task,
      ),
    }));
  }

  function saveManualTask(event) {
    event.preventDefault();
    const stamp = new Date().toISOString();
    const client = data.clients.find((item) => item.id === taskForm.clientId);
    const task = {
      ...taskForm,
      id: crypto.randomUUID(),
      company: client?.company || taskForm.company.trim() || "Sin empresa",
      done: false,
      createdAt: stamp,
      updatedAt: stamp,
    };
    setData((current) => ({ ...current, tasks: [...current.tasks, task] }));
    setTaskForm(blankTask());
    setShowTaskForm(false);
  }

  const isFelipeTools = ownsFelipeTools(session?.user?.email, onlineConfigured);
  const seesRapyp = canSeeRapypMap(session?.user?.email, onlineConfigured);
  // 03/12: cada mapa es un permiso de «Qué ve» (Mapa → Aplicadores / Ventas / Prospectos) además de sus reglas propias.
  // 03/12 (sin candados): Prospectos ya no es «solo Felipe»: oculto de fábrica, se tilda en «Qué ve» (lo decide allowsTabOf).
  const mapTabs = visibleTabs(MAP_TABS, allowsTabOf("map")).filter((tab) => tab.id !== "aplicadores" || seesRapyp).map((tab) => [tab.id, tab.label]);
  const shownMapTab = mapTabs.some(([key]) => key === mapTab) ? mapTab : mapTabs[0]?.[0] || "";
  const clientsTabs = visibleTabs(CLIENTS_TABS, allowsTabOf("clients"));
  const shownClientsTab = clientsTabs.some((tab) => tab.id === clientsTab) ? clientsTab : clientsTabs[0]?.id || "";
  const companyMapClients = useRapypClients({ session, seesRapyp, isFelipeTools, clients: data.clients });
  useEffect(() => {
    if (!isFelipeTools) return undefined;
    let active = true;
    import("./trello-plan.mjs").then((module) => active && setTrelloPlan(module.TRELLO_PLAN)).catch(() => {});
    return () => { active = false; };
  }, [isFelipeTools]);
  // Señal única y barata para el ícono de "Tareas": tareas vencidas
  // (mismo criterio que overdueTasks en Dashboard.jsx).
  const overdueTaskCount = data.tasks.filter(
    (task) => !task.done && task.kind !== "evento" && task.dueDate && task.dueDate < today(),
  ).length;
  // Hot leads + cotizaciones frías en el ícono de "Por revisar": reutiliza
  // `dailySignals` (ya calculado y cacheado por el cron diario, ver
  // daily-maintenance.mjs) en vez de correr findStaleHotLeads/findColdQuotes
  // acá - eso repetiría en cada render del sidebar (montado siempre) un
  // cálculo pensado para correr una vez por día. Si dailySignals no existe
  // todavía o quedó de un día anterior (nadie abrió el CRM y el cron no
  // corrió), no se muestra nada en vez de mostrar un número viejo o
  // engañoso - mismo criterio de "sin confirmar antes que inventar" que el
  // resto del sistema de señales.
  const signalsAreFreshForBadge = data.dailySignals && String(data.dailySignals.calculatedAt || "").slice(0, 10) === today();
  const inboxSignalCount = signalsAreFreshForBadge
    ? (data.dailySignals.hotLeadsCount || 0) + (data.dailySignals.coldQuotesCount || 0)
    : 0;

  // Estas 3 pantallas (login/carga/error) tienen que decidirse ACÁ, después
  // de que TODOS los hooks de arriba (useState/useCallback/useMemo/
  // useEffect) ya se llamaron sin excepción - un early return más arriba,
  // antes de definir el resto de los hooks, hace que React vea una
  // cantidad distinta de hooks entre el render "cargando" y el render
  // "listo" y crashea con "Rendered more hooks than during the previous
  // render" (pantalla en blanco en producción, sin ningún error de
  // servidor porque el crash es 100% del lado del navegador). Las reglas
  // de hooks de React exigen que se llamen siempre, en el mismo orden, sin
  // importar en qué rama de código termine el componente.
  if (!authReady) return <Splash text="Preparando acceso seguro…" />;
  if (onlineConfigured && !session) return <LoginScreen />;
  if (onlineConfigured && session && mfaGate.needed) return <MfaChallenge supabase={supabase} email={signedEmail} onDone={mfaGate.recheck} />;
  // Mientras se descarga el workspace inicial de Supabase no había ningún
  // indicio visual - se veía la app vacía (o con datos locales viejos de
  // otro dispositivo) y parecía colgada. Si falla, se ofrece reintentar en
  // vez de dejar al usuario mirando una pantalla en blanco para siempre.
  // 01/12: con la copia local de esta misma cuenta se entra al instante (se sincroniza por detrás).
  if (onlineConfigured && session && !remoteReady && !localReady) {
    if (syncStatus === "Error al cargar") {
      return (
        <div className="login-shell" role="alert">
          <section className="login-card splash-card">
            <PoliplastMark />
            <h1>No se pudo cargar tu información</h1>
            <p>Revisá tu conexión e intentá de nuevo.</p>
            <button className="primary" onClick={retryLoad}>
              Reintentar
            </button>
          </section>
        </div>
      );
    }
    return <Splash text="Cargando tu información…" />;
  }

  return (
    <div className={`app-shell${navMini && !narrowScreen ? " nav-mini" : ""} densa`}>
      {/* 07/12 (accesibilidad): con teclado, el primer Tab ofrece saltar el menú e ir directo a la pantalla. */}
      <a className="skip-link" href="#contenido">Saltar al contenido</a>
      <AppSidebar
        view={view}
        onSelect={(id) => { if (id === "quoter") setQuoterClient(null); setView(id); }}
        collapsedNavGroups={collapsedNavGroups}
        setCollapsedNavGroups={setCollapsedNavGroups}
        narrowScreen={narrowScreen}
        overdueTaskCount={overdueTaskCount}
        inboxSignalCount={inboxSignalCount}
        email={session?.user?.email}
        denied={deniedModules}
        previewRole={previewRole}
        previewAccess={previewAccess}
        previewName={previewAccess.name || ""}
        onPreviewRole={pickPreviewRole}
        mini={navMini && !narrowScreen}
        onToggleMini={narrowScreen ? null : toggleNavMini}
        rrhh={veRrhh}
        mostrador={veMostrador}
        cajas={veSoloCajas}
        mlQuestionCount={mlQuestionCount}
        menuHidden={canCustomizeMenu ? data.menuHidden : null}
        onCustomizeMenu={canCustomizeMenu ? () => setMenuCustomOpen(true) : null}
      />
      <MenuCustomizer open={menuCustomOpen} onClose={() => setMenuCustomOpen(false)} choices={menuChoiceList} value={data.menuHidden} onToggle={toggleMenuHidden} onShowAll={showWholeMenu} isAdmin={isAdminUser} />

      <main id="contenido" tabIndex={-1}>
        <AppTopbar
          title={(view === "recibos" && veSoloCajas ? "Cajas" : "") || NAV_ITEMS.find(([id]) => id === view)?.[1] || (view === "tambores" ? "Tambores y máquinas" : view === "expresos" ? "Expresos" : view === "rrhh" ? "RRHH" : view === "mostrador" ? "Mostrador" : undefined)}
          compact={view !== "dashboard"}
          hideLocalInfo={isExpedition || previewAccess.role === "deposito"}
          myChannels={myChannels}
          primaryChannel={data.primaryChannel}
          readiness={readiness}
          syncStatus={syncStatus}
          onRetrySave={retrySave}
          theme={theme}
          onThemeChange={setTheme}
          onOpenPalette={() => setShowPalette(true)}
          onOpenShortcuts={() => setShowShortcutsHelp(true)}
          onExplain={() => setScreenHelpTab(selectedTabTexts())}
          onReport={() => setShowReport(true)}
          notifications={<NotificationBell items={notificationItems} prefs={notifyPrefs} onPrefs={(next) => setData((current) => ({ ...current, notificationPrefs: cleanPrefs(next) }))} read={data.notificationsRead || EMPTY_ARRAY} onRead={markNotificationsRead} onNavigate={(item) => { if (item.taskId) setSelectedTaskId(item.taskId); else { if (item.entregasHash) { try { if (view === "entregas") window.location.hash = item.entregasHash; else window.history.replaceState(null, "", item.entregasHash); } catch { /* sin historial */ } } if (item.clientsTab) setClientsTab(item.clientsTab); if (item.etqTab) { try { sessionStorage.setItem("poliplast-etq-tab", item.etqTab); } catch { /* sin almacenamiento */ } } if (item.stockStatus) abrirStockFiltro(item.stockStatus); if (item.shopifyTab) { try { sessionStorage.setItem("poliplast-open-shopify", `tab:${item.shopifyTab}`); } catch { /* sin almacenamiento */ } } if (item.mlTab) { try { sessionStorage.setItem("poliplast-open-ml", `tab:${item.mlTab}`); window.dispatchEvent(new CustomEvent("poliplast:ml-tab", { detail: item.mlTab })); } catch { /* sin almacenamiento */ } } setView(item.view); } }} />}
          profileLabel={data.profileName || session?.user?.email || ""}
          onOpenProfile={() => setView("profile")}
          profileItems={profileItems}
          viewAs={viewAs}
          online={Boolean(onlineConfigured)}
          onLogConversation={LOG_CONVERSATION_VIEWS.includes(view) ? () => setShowForm(true) : null}
        />
        {previewSite && onlineConfigured && typeof window !== "undefined" && window.__poliplastReadOnly && (
          <div className="readonly-strip" role="status">
            <span><b>Link de prueba · solo lectura.</b> Ves los datos reales y al día; lo que toques acá no se guarda en ningún lado.</span>
            <button type="button" className="danger-link" onClick={() => { try { localStorage.removeItem(STORAGE_KEY); } catch { /* sin almacenamiento */ } window.location.reload(); }}>Descartar lo que toqué</button>
          </div>
        )}
        {/* 02/12 (Felipe): mirando «como» otro perfil, una franja fija avisa y permite cambiar o volver con un toque. */}
        {viewAs && previewRole !== "admin" && (
          <div className="viewas-strip" role="status">
            <span>Estás viendo la app como <b>{viewAs.options.find(([value]) => value === previewRole)?.[1] || "otro perfil"}</b>.</span>
            <select aria-label="Ver la app como" value={previewRole} onChange={(event) => pickPreviewRole(event.target.value)}>
              {viewAs.options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            <button type="button" className="primary" onClick={() => pickPreviewRole("admin")}>Volver a mi vista</button>
          </div>
        )}
        {isExpedition && <ExpeditionChip value={expeditionWho} onChange={setExpeditionWho} />}
        {!(isExpedition && !expeditionWho) && (view === "conteo" || view === "dosificado" || view === "tambores" || view === "expresos") && sectionTabs.length > 1 && <SectionTabs tabs={sectionTabs} value={view} onChange={setView} />}
        {isExpedition && !expeditionWho ? <ExpeditionGate operators={expeditionOperators} onPick={setExpeditionWho} /> : (
        <ErrorBoundary key={view} view={view}>
        <div className="view-enter">
        {/* 28/11 (Felipe: «una sola app»): Dosificado, Conteo y Etiquetas son pantallas propias de la app (sin iframe). */}
        {view === "dosificado" && <Suspense fallback={<Splash text="Cargando dosificado…" />}><DosificadoNativo access={previewAccess} who={isExpedition ? expeditionWho : null} me={logisticaMe} getFirma={onlineConfigured && session ? conteoFirma : null} /></Suspense>}
        {view === "deposito3d" && <StockRedirect onGo={() => { try { sessionStorage.setItem("poliplast-stock-tab", "deposito3d"); } catch { /* sin almacenamiento */ } setView("stock"); }} />}
        {view === "expresos" && <Suspense fallback={<Splash text="Cargando expresos…" />}>{onlineConfigured && session ? <Expresos supabase={supabase} canEdit={!isExpedition && puedeEditarExpresos({ role: previewAccess.role, email: signedEmail })} /> : <p className="muted">Necesita conexión con la base.</p>}</Suspense>}
        {view === "fichar" && <Suspense fallback={<Splash text="Cargando el fichero…" />}>{onlineConfigured && session ? <FicharApp deposito={isExpedition ? expeditionWho?.deposit || "" : ""} /> : <p className="muted">Fichar necesita conexión con la base.</p>}</Suspense>}
        {view === "tambores" && <Suspense fallback={<Splash text="Cargando tambores…" />}>{onlineConfigured && session ? <GerenciaStock supabase={supabase} deposito={isExpedition ? expeditionWho?.deposit || "" : ""} /> : <p className="muted">Necesita conexión con la base.</p>}</Suspense>}
        {view === "conteo" && <Suspense fallback={<Splash text="Cargando conteo…" />}><ConteoNativo access={previewAccess} who={isExpedition ? expeditionWho : null} me={logisticaMe} getFirma={onlineConfigured && session ? conteoFirma : null} /></Suspense>}
        {view === "etiquetas" && <Suspense fallback={<Splash text="Cargando etiquetas…" />}><EtiquetasNativa access={previewAccess} who={isExpedition ? expeditionWho : null} me={logisticaMe} email={signedEmail} getFirma={onlineConfigured && session ? conteoFirma : null} /></Suspense>}
        {view === "recibos" && !demo && <Suspense fallback={<Splash text="Cargando recibos…" />}><RecibosNativo access={previewAccess} onOpen={abrirDesdeCobros} soloCajas={veSoloCajas} esDueno={(!onlineConfigured || CHANNEL_ADMINS.includes(String(signedEmail || "").trim().toLowerCase())) && (previewAccess?.role || "admin") === "admin"} /></Suspense>}
        {view === "facturacion" && !demo && <Suspense fallback={<Splash text="Cargando facturación…" />}><Facturacion supabase={onlineConfigured && session ? supabase : null} access={previewAccess} /></Suspense>}
        {view === "compras" && !demo && <Suspense fallback={<Splash text="Cargando compras…" />}><Compras supabase={onlineConfigured && session ? supabase : null} access={previewAccess} who={data.profileName || String(session?.user?.email || "").split("@")[0]} /></Suspense>}
        {(view === "facturacion" || view === "compras") && demo && <DemoModule key={view} id={view} access={previewAccess} />}
        {view === "mastin" && <Suspense fallback={<Splash text="Cargando MAS TIN…" />}><Mastin supabase={onlineConfigured && session && !demo ? supabase : null} email={signedEmail} esAdmin={isAdminUser} allowsTab={allowsTabOf("mastin")} clients={data.clients || []} /></Suspense>}
        {view === "produccion" && <Suspense fallback={<Splash text="Cargando producción…" />}><Produccion supabase={onlineConfigured && session && !demo ? supabase : null} email={signedEmail} isAdmin={isAdminUser} canApproveUrgent={isAdminUser || myAccess.role === "gerencia"} canEditConfig={isAdminUser || myAccess.role === "gerencia"} allowsTab={allowsTabOf("produccion")} /></Suspense>}
        {view === "gastos" && <Suspense fallback={<Splash text="Cargando gastos…" />}><Gastos supabase={onlineConfigured && session && !demo ? supabase : null} who={String(session?.user?.email || "")} isAdmin={isChannelAdmin(session?.user?.email)} canCategorias={tabAllowed("gastos", "Categorías")} allowsTab={allowsTabOf("gastos")} /></Suspense>}
        {view === "recibos" && demo && <DemoModule key={view} id={view} access={previewAccess} />}
        {view === "pdf" && <Suspense fallback={<Splash text="Cargando el editor de PDF…" />}><PdfEditor /></Suspense>}
        {FUTURE_MODULES[view] && !LOGISTICS_NATIVE.has(view) && (demo ? <DemoModule key={view} id={view} access={previewAccess} /> : <ModulePreview id={view} />)}
        {view === "mostrador" && veMostrador && <Suspense fallback={<Splash text="Cargando mostrador…" />}><Mostrador supabase={onlineConfigured && session ? supabase : null} clients={data.clients || EMPTY_ARRAY} sellerName={data.profileName || ""} email={signedEmail} userId={session?.user?.id || null} /></Suspense>}
        {view === "rrhh" && veRrhh && <Suspense fallback={<Splash text="Cargando RRHH…" />}><Rrhh supabase={supabase} ficheroOnline={Boolean(onlineConfigured && session)} email={signedEmail} allowsTab={isAdminUser ? null : allowsTabOf("rrhh")} fichero={puedeFichero} soloFichero={!canRrhh} ficheroOwner={ownerTools} esAdmin={isAdminUser} onNavigate={setView} /></Suspense>}
        {view === "avisos" && isAdminUser && <AppReports online={Boolean(onlineConfigured && session)} />}
        {view === "team" && isAdminUser && <TeamAccess team={team} roleChanges={roleStore.changes} onSaveRoles={roleStore.save} onChange={teamStore.save} onRemove={teamStore.remove} onConfirm={teamStore.confirmMail} supabase={onlineConfigured ? supabase : null} me={signedEmail} rolesTable={teamStore.rolesTable} status={teamStore.status} groups={NAV_GROUPS} onViewAs={(person) => pickPreviewRole(`person:${person.email}`)} />}
        {view === "plan" && <AppPlanOverview groups={NAV_GROUPS} role={previewRole} onRole={pickPreviewRole} onResetDemo={demo ? () => { if (window.confirm("¿Volver a cargar los datos de prueba? Se pierde lo que tocaste en la prueba.")) { setData((current) => withDemoData(current, { force: true })); } } : null} />}

        {view === "dashboard" && (
          <Dashboard
            session={session}
            metrics={metrics}
            tasks={data.tasks}
            interactions={data.interactions}
            clients={data.clients}
            sales={data.sales || EMPTY_ARRAY}
            inbox={data.inbox || EMPTY_ARRAY}
            myChannels={myChannels}
            weeklyTargets={data.weeklyTargets}
            planChecks={data.planChecks}
            showRoutine={isFelipeTools}
            showWelcome={shouldShowWelcome(data)}
            welcomeName={isExpedition && expeditionWho ? expeditionWho.who : data.profileName}
            onDismissWelcome={dismissWelcome}
            tourRole={tourRole}
            onOpenTour={openTour}
            onNewInteraction={openNewInteractionForm}
            dailySignals={data.dailySignals}
            cronStatus={cronStatus}
            whatsappHealth={whatsappHealth}
            supabase={onlineConfigured && session ? supabase : null}
            prospects={data.prospects || EMPTY_ARRAY}
            showWeekly={canSeeWeeklySummary(session?.user?.email)}
            isAdmin={isChannelAdmin(session?.user?.email)}
            entregasTodos={["admin", "gerencia", "jefe_ventas"].includes(previewAccess?.role || "")}
            allowsModule={(module) => (module === "cajas" ? cobrosCompleto || veSoloCajas : allowsHomeModule(module))}
            renderTablero={onlineConfigured && session ? () => <Suspense fallback={<Splash text="Cargando el tablero…" />}><TableroDeposito supabase={supabase} deposito={isExpedition ? expeditionWho?.deposit || "" : ""} /></Suspense> : null}
            homeLayout={data.homeLayout}
            onHomeLayout={isExpedition ? null : setHomeLayout}
            onToggle={toggleTask}
            onOpenTask={setSelectedTaskId}
            onOpenInteraction={setSelectedInteractionId}
            onOpenEvent={openInboxDraft}
            onNavigate={setView}
          />
        )}
        {view === "conversations" && (
          <Suspense fallback={<Splash text="Cargando conversaciones…" />}>
            <Conversations
              items={data.interactions}
              clients={data.clients}
              onOpen={setSelectedInteractionId}
              onOpenClient={setSelectedClientId}
            />
          </Suspense>
        )}
        {view === "inbox" && (
          <Suspense fallback={<Splash text="Cargando bandeja…" />}>
            {onlineConfigured && session && (
              <WhatsAppDerivations
                supabase={supabase}
                firstName={String(session.user?.user_metadata?.full_name || "").trim().split(/\s+/)[0]}
                isAdmin={isChannelAdmin(session?.user?.email)}
                done={data.derivationsDone}
                onDone={(id) => setData((current) => ({ ...current, derivationsDone: [...new Set([...(current.derivationsDone || []), id])].slice(-300) }))}
                onTask={(item) => {
                  const stamp = new Date().toISOString();
                  setData((current) => ({ ...current, tasks: [...(current.tasks || []), {
                    ...blankTask(), id: crypto.randomUUID(), company: item.name || "Sin empresa",
                    title: `Contestar a ${item.name || `WhatsApp …${String(item.wa).slice(-4)}`} (lo derivó el asistente a ${item.to})`,
                    priority: "Alta", source: "derivacion-whatsapp", done: false, createdAt: stamp, updatedAt: stamp,
                  }] }));
                }}
              />
            )}
            <WhatsAppInbox
              items={data.inbox}
              statusEvents={outboundStatusEvents}
              clients={data.clients}
              whatsappHealth={myChannels.includes("general") ? whatsappHealth : null}
              onNavigate={setView}
              myChannels={myChannels}
              onClassify={classifyInbox}
              onDraft={openInboxDraft}
              onOpen={openInboxContact}
              onArchive={archiveInbox}
              onRestore={restoreInbox}
              onDelete={deleteInbox}
              onDeleteLegacy={deleteLegacyInbox}
              onDeleteAllLegacy={deleteAllLegacyInbox}
              onExclude={excludeInboxContact}
              onRestoreCommercial={restoreCommercialContact}
              onBatchClassify={batchClassifyInbox}
              onBatchArchive={batchArchiveInbox}
              onBatchExclude={batchExcludeInbox}
              onBatchDelete={batchDeleteInbox}
            />
          </Suspense>
        )}
        {view === "tasks" && (
          <Tasks
            items={data.tasks}
            onToggle={toggleTask}
            onOpen={setSelectedTaskId}
            onNew={openTaskForm}
            planChecks={data.planChecks}
            onTogglePlan={togglePlanCheck}
            onNavigate={setView}
            onImportPlan={isFelipeTools ? importTrelloPlan : undefined}
            onImportTasks={importTrelloTasks}
            plan={trelloPlan}
            onPostpone={postponeTaskTo}
            onUpdateTask={updateTask}
            personal={isFelipeTools}
            onAddEvent={addEvent}
            supabase={onlineConfigured && session ? supabase : null}
            allows={allowsHomeModule}
            demo={demo}
            isAdmin={isAdminUser}
            canAutomations={tabAllowed("tasks", "Automatizaciones")}
            allowsTab={allowsTabOf("tasks")}
            automations={data.automations}
            onAutomationsChange={(next) => setData((current) => ({ ...current, automations: next }))}
            myRoutine={data.myRoutine}
            onMyRoutineChange={(next) => setData((current) => ({ ...current, myRoutine: next }))}
            board={{
              boards: data.boards || EMPTY_ARRAY,
              columns: data.boardColumns || EMPTY_ARRAY,
              clients: data.clients || EMPTY_ARRAY,
              prospects: data.prospects || EMPTY_ARRAY,
              setData,
              onDeleteTask: deleteTask,
              onOpenClient: (id) => { setView("clients"); setSelectedClientId(id); },
              onOpenProspect: () => setView("prospecting"),
              email: signedEmail,
              name: data.profileName || String(session?.user?.user_metadata?.full_name || ""),
            }}
          />
        )}
        {view === "sales" && (
          <Suspense fallback={<Splash text="Cargando ventas…" />}>
            <Sales
              items={data.sales || EMPTY_ARRAY}
              goals={data.salesGoals || EMPTY_ARRAY}
              businessUnits={data.businessUnits}
              clients={data.clients || EMPTY_ARRAY}
              commissionFloor={data.commissionFloor}
              onChangeCommissionFloor={(commissionFloor) => setData((current) => ({ ...current, commissionFloor }))}
              onSaveGoal={saveSalesGoal}
              onDeleteGoal={deleteSalesGoal}
              onSaveBusinessUnit={saveBusinessUnit}
              onDeleteBusinessUnit={deleteBusinessUnit}
              onSave={saveSale}
              onSaveMany={saveSales}
              onDelete={deleteSale}
              onDeleteMany={deleteSales}
              settingsExtra={<WeeklyTargets data={data} setData={setData} />}
              supabase={onlineConfigured && session ? supabase : null}
              appClients={ctbView.list}
              onOpenClient={(id) => { setView("clients"); setSelectedClientId(id); }}
              allowsTab={allowsTabOf("sales")}
              misVentas={<Suspense fallback={<Splash text="Cargando tus ventas…" />}><MySales supabase={onlineConfigured && session ? supabase : null} email={signedEmail} fullName={data.profileName || ""} seeAll={canSeeAllSales(previewAccess?.role)} manualSales={data.sales || EMPTY_ARRAY} usdRate={Number(data.commissionFloor?.fallbackRate) || 0} appClients={ctbView.list} onOpenClient={(id) => { setView("clients"); setSelectedClientId(id); }} onSaveSale={saveSale} /></Suspense>}
              embudo={<Suspense fallback={<Splash text="Cargando el embudo…" />}><SalesPipeline supabase={onlineConfigured && session ? supabase : null} email={signedEmail} fullName={data.profileName || ""} userId={session?.user?.id || ""} seeAll={canSeeAllSales(previewAccess?.role)} canEditProbabilities={["admin", "jefe_ventas"].includes(previewAccess?.role || "")} clients={data.clients || EMPTY_ARRAY} /></Suspense>}
              ventas0003={canAssignSales(previewAccess?.role) ? <Suspense fallback={<Splash text="Cargando ventas 0003…" />}><Ventas0003 supabase={onlineConfigured && session ? supabase : null} /></Suspense> : null}
              deudores={<Suspense fallback={<Splash text="Cargando deudores…" />}><SellerDebtors supabase={onlineConfigured && session ? supabase : null} email={signedEmail} fullName={data.profileName || ""} seeAll={canSeeAllSales(previewAccess?.role)} appClients={ctbView.list} onOpenClient={(id) => { setView("clients"); setSelectedClientId(id); }} onClientNote={(id, line) => { const client = ctbView.list.find((item) => item.id === id); if (client) updateClient({ ...client, notes: [String(client.notes || "").trim(), line].filter(Boolean).join("\n") }); }} /></Suspense>}
            />
          </Suspense>
        )}
        {(view === "clients" || view === "map") && (
          // 1/12: el Mapa es una pestaña más de Clientes (ya no tiene entrada propia en el menú).
          <div className="segmented routine-tabs" role="tablist" aria-label="Clientes" style={{ marginBottom: 12, width: "fit-content" }}>
            {[...visibleTabs(CLIENTS_TABS, allowsTabOf("clients")).map((tab) => [tab.id, tab.id === "sinmail" && clientsWithoutEmail ? `${tab.label} · ${clientsWithoutEmail}` : tab.label]), ...(viewAllowed("map") ? [["mapa", "Mapa"]] : [])].map(([key, label]) => {
              const selected = key === "mapa" ? view === "map" : view === "clients" && shownClientsTab === key;
              return <button key={key} type="button" role="tab" aria-selected={selected} className={selected ? "selected" : ""} onClick={() => { if (key === "mapa") setView("map"); else { setClientsTab(key); setView("clients"); } }}>{label}</button>;
            })}
          </div>
        )}
        {view === "clients" && shownClientsTab === "directorio" && (
          <Suspense fallback={<Splash text="Cargando…" />}>
            <ClientsDataTools data={data} setData={setData} supabase={supabase} session={session} online={Boolean(onlineConfigured && session)} clientesCompras={clientesCompras} viewClients={ctbView.list} isAdmin={isAdminUser} />
          </Suspense>
        )}
        {view === "clients" && shownClientsTab === "sinmail" && (
          <Suspense fallback={<Splash text="Cargando…" />}>
            <ClientEmails
              clients={data.clients}
              supabase={onlineConfigured && session ? supabase : null}
              isAdmin={isAdminUser}
              onOpenClient={setSelectedClientId}
              onSaveEmail={(id, email) => { const client = (data.clients || []).find((item) => item.id === id); if (client) updateClient({ ...client, email }); }}
              vendorNames={data.contabiliumVendors || {}}
              onVendorNames={(next) => setData((current) => ({ ...current, contabiliumVendors: next }))}
            />
          </Suspense>
        )}
        {view === "clients" && shownClientsTab === "empresas" && (
          <Suspense fallback={<Splash text="Cargando clientes…" />}>
            <Clients
              clients={filteredClients}
              query={query}
              setQuery={setQuery}
              searchInputRef={searchInputRef}
              onOpenClient={setSelectedClientId}
              onMergeClients={mergeClient}
              mergeLogs={data.mergeLogs || EMPTY_ARRAY}
              onUndoMerge={undoMerge}
              duplicateReviewDecisions={data.duplicateReviewDecisions || EMPTY_ARRAY}
              onMarkNotDuplicate={markNotDuplicate}
              onPostponeDuplicate={postponeDuplicate}
              onNewClient={openNewCompany}
              onSaveClient={updateClient}
              health={clientHealth}
              sellers={clientSellers}
            />
          </Suspense>
        )}
        {view === "prospecting" && (
          <Suspense fallback={<Splash text="Cargando prospección…" />}>
            <Prospeccion data={data} setData={setData} userEmail={session?.user?.email} session={session} onOpenClient={setSelectedClientId} requests={prospectRequests} supabase={supabase} />
          </Suspense>
        )}
        {view === "mercadolibre" && (
          <Suspense fallback={<Splash text="Cargando Mercado Libre…" />}>
            <MercadoLibreBoard canSeeReclamos={veReclamos} allowsTab={allowsTabOf("mercadolibre")} hiddenTabs={deniedModules} email={session?.user?.email} supabase={supabase} session={session} isAdmin={isChannelAdmin(session?.user?.email)} canSeeAds={isFelipeTools || tabAllowed("mercadolibre", "Publicidad")} ads={data.mlAds || {}} onAdsChange={(next) => setData((current) => ({ ...current, mlAds: next }))} />
          </Suspense>
        )}
        {/* 02/12 (testeo del orquestador): con «Ver como», Stock muestra lo de ese perfil (Clasificar, Se termina, precios) */}
        {view === "stock" && <Suspense fallback={<Splash text="Cargando stock…" />}><StockHub onOpenCompras={tabAllowed("compras", "Qué comprar") ? () => { try { sessionStorage.setItem("poliplast-open-compras", "necesidades"); } catch { /* abre Compras igual */ } setView("compras"); } : null} canClasificar={accessAllows(stockAccess, "stock", "Clasificar")} allowsTab={(label) => accessAllows(stockAccess, "stock", label)} deposito3d={viewAllowed("deposito3d") ? <Suspense fallback={<Splash text="Cargando el depósito…" />}><Deposito3D supabase={onlineConfigured && session ? supabase : null} deposito={isExpedition ? expeditionWho?.deposit || "" : ""} puedeEditar={!isExpedition && (previewAccess.role || "admin") === "admin" && puedeEditarPlano3D(session?.user?.email)} quien={logisticaMe} /></Suspense> : null} getFirma={onlineConfigured && session && !isExpedition ? conteoFirma : null} persona={logisticaMe} sectionLinks={sectionTabs.filter(([id]) => id !== "stock").map(([id, label]) => [id, label, () => setView(id)])} supabase={onlineConfigured && session ? supabase : null} isAdmin={stockAdmin} productosKits={(stockAdmin || accessAllows(stockAccess, "stock", "Productos y kits")) && onlineConfigured && session ? <Suspense fallback={<Splash text="Cargando productos y kits…" />}><div className="stock-productos-kits"><h3>Productos de Conteo</h3><ConteoNativo access={previewAccess} me={logisticaMe} getFirma={conteoFirma} pantalla="productos" /><h3>Kits de Dosificado</h3><DosificadoNativo access={previewAccess} me={logisticaMe} getFirma={conteoFirma} soloKits /></div></Suspense> : null} canRanking={stockAdmin || accessAllows(stockAccess, "productos")} canPrices={stockAdmin || accessAllows(stockAccess, "quoter", "Precios y condiciones")} who={String(session?.user?.email || "")} clients={data.clients} runningOut={onlineConfigured && session && (stockAdmin || (accessAllows(stockAccess, "compras") && accessAllows(stockAccess, "stock", "Se termina (columna y filtro)"))) ? <Suspense fallback={<p className="muted">Cargando…</p>}><RunningOutPanel supabase={supabase} /></Suspense> : null} /></Suspense>}
        {view === "gerencia" && (() => {
          const live = onlineConfigured && session ? supabase : null;
          const wait = (text, node) => <Suspense fallback={<Splash text={text} />}>{node}</Suspense>;
          const offline = <OfflineNotice what="Gerencia" />;
          // Resumen: cada número si el PERFIL incluye el módulo de donde sale (03/12: lo que se saca a mano por persona
          // solo cambia el menú; a David se le sacaron Ventas, Facturación… del menú y Gerencia le quedaba vacía).
          const sees = (module) => roleSees(previewAccess, module);
          // 03/12: RADAR de los canales que el PERFIL ve (radar.ml / radar.shopify / radar.directa); «Ver todo» abre el módulo.
          const radarCanales = sees("radar") ? radarTabs.filter((tab) => roleSees(previewAccess, "radar", tab.que)).map((tab) => tab.id) : [];
          const radarVerTodo = viewAllowed("radar") ? () => setView("radar") : null;
          const renderers = {
            resumen: () => wait("Cargando…", <GerenciaResumen supabase={live} show={{ ventas: sees("sales"), saldos: sees("facturacion"), tesoreria: sees("recibos") }} />),
            vendedores: () => wait("Cargando ventas…", <GerenciaVendedores supabase={live} />),
            ranking: () => wait("Cargando ranking…", <ProductRanking supabase={live} isAdmin={stockAdmin} />),
            "mastin-historico": () => wait("Cargando histórico…", <GerenciaMastin supabase={live} />),
            comisiones: () => (live ? <Suspense fallback={<Splash text="Cargando comisiones…" />}><Comisiones supabase={live} email={String(session?.user?.email || "")} /></Suspense> : offline),
            saldos: () => (demo ? <DemoModule id="facturacion" access={previewAccess} /> : wait("Cargando saldos…", <GerenciaSaldos supabase={live} />)),
            tesoreria: () => (demo ? <DemoModule id="recibos" access={previewAccess} /> : wait("Cargando tesorería…", <GerenciaTesoreria supabase={live} onOpenCobros={viewAllowed("recibos") ? (tab) => { try { sessionStorage.setItem("poliplast-cobros-tab", tab); } catch { /* abre igual */ } setView("recibos"); } : null} />)),
            terceros: () => (demo ? <DemoModule id="recibos" access={previewAccess} /> : wait("Cargando…", <GerenciaTerceros supabase={live} />)),
            tambores: () => (live ? wait("Cargando tambores…", <GerenciaStock supabase={live} titulo="Stock" />) : offline),
            canales: () => (live ? (
              <>
                {wait("Cargando canales…", <GerenciaCanales supabase={live} conGastos={sees("gastos")} />)}
                {/* 03/12: RADAR (las 5 mejores de los canales que ve el perfil); «Ver todo» abre el módulo RADAR. */}
                {radarCanales.length ? wait("Cargando RADAR…", <RadarResumen supabase={live} clients={data.clients} canales={radarCanales} onVerTodo={radarVerTodo} onGo={openRadar} />) : null}
              </>
            ) : offline),
            "ganancia-ml": () => (live ? wait("Cargando ganancia…", <MlProfit supabase={live} session={session} isAdmin={isChannelAdmin(session?.user?.email)} />) : offline),
            explorar: () => (live ? wait("Cargando Explorar…", <GerenciaExplorar supabase={live} sees={sees} />) : offline),
            equipo: () => (live ? wait("Cargando equipo…", <GerenciaEquipo supabase={live} />) : offline),
            // 02/12 v3: Condiciones (antes en Stock), con el mismo permiso de precios.
            condiciones: () => (live ? wait("Cargando condiciones…", <PriceAdmin supabase={live} who={String(session?.user?.email || "")} clients={data.clients} sections={["motor", "pagos", "minimos", "lote"]} initialSection="motor" />) : offline),
          };
          const canPricesHere = stockAdmin || accessAllows(previewAccess, "quoter", "Precios y condiciones");
          return wait("Cargando gerencia…", <Gerencia tabs={gerenciaTabsFor(previewAccess, viewAllowed, { canPrices: canPricesHere, canComisiones: comisionesAllowed })} renderers={renderers} />);
        })()}
        {view === "radar" && (
          <Suspense fallback={<Splash text="Cargando RADAR…" />}>
            <Radar supabase={onlineConfigured && session ? supabase : null} clients={data.clients} canales={radarTabs.filter((tab) => tabAllowed("radar", tab.que)).map((tab) => tab.id)} onGo={openRadar} />
          </Suspense>
        )}
        {view === "productos" && (
          <Suspense fallback={<Splash text="Cargando Productos…" />}>
            <ProductHub allowsTab={allowsTabOf("productos")} supabase={supabase} isAdmin={isChannelAdmin(session?.user?.email)} userEmail={session?.user?.email || ""} improvements={viewAllowed("productos") && accessAllows(previewAccess, "productos", "Mejoras") ? <Suspense fallback={<Splash text="Cargando mejoras…" />}><ImprovementCenter supabase={supabase} session={session} isAdmin={isChannelAdmin(session?.user?.email)} onOpen={setView} /></Suspense> : null} />
          </Suspense>
        )}
        {view === "shopify" && (
          <Suspense fallback={<Splash text="Cargando Shopify…" />}>
            <ShopifyBoard allowsTab={allowsTabOf("shopify")} hiddenTabs={deniedModules} email={session?.user?.email} supabase={supabase} session={session} isAdmin={isChannelAdmin(session?.user?.email)} />
          </Suspense>
        )}
        {view === "academy" && (
          <Suspense fallback={<Splash text="Cargando academia…" />}>
            <Academy
              myChannels={myChannels}
              interactions={data.interactions}
              data={data}
              setData={setData}
              supabase={supabase}
              userEmail={session?.user?.email}
              allowsTab={allowsTabOf("academy")}
              onOpenScreen={openFromAcademy}
              canOpenScreen={canOpenFromAcademy}
              technical={viewAllowed("academy") && accessAllows(previewAccess, "academy", "Fichas técnicas") ? <Suspense fallback={<Splash text="Cargando fichas técnicas…" />}><TechnicalDocumentsAdmin session={session} /></Suspense> : null}
            />
          </Suspense>
        )}
        {/* 28/11 (Felipe: «ponelo en producción»): el cotizador es nativo para todos (antes, iframe del cotizador aparte). */}
        {view === "quoter" && (
          <Suspense fallback={<Splash text="Cargando cotizador…" />}>
          <QuoteBuilder
            supabase={onlineConfigured && session ? supabase : null}
            clients={data.clients}
            initialClient={quoterClient}
            sellerName={data.profileName || ""}
            userId={session?.user?.id || ""}
            isAdmin={isAdminUser}
            canPrices={isAdminUser || accessAllows(myAccess, "quoter", "Precios y condiciones")}
            allowsTab={allowsTabOf("quoter")}
            who={String(session?.user?.email || "")}
            onOpenClient={setSelectedClientId}
            canMostrador={veMostrador}
            onOpenMostrador={veMostrador ? () => setView("mostrador") : null}
            photo={{ who: logisticaMe || data.profileName || "", email: String(session?.user?.email || ""), canUpload: canUploadStockPhoto({ isAdmin: isAdminUser, role: previewAccess.role || "", isExpedition }) }}
            onFollowUp={({ number, client }) => setData((current) => ({ ...current, tasks: [...(current.tasks || []), { ...blankTask(), id: crypto.randomUUID(), company: client || "Sin empresa", clientId: (current.clients || []).find((item) => String(item.company || "").toLowerCase() === String(client || "").toLowerCase())?.id || "", title: `Seguimiento de cotización ${number}${client ? ` · ${client}` : ""}`, dueDate: businessDaysFromToday(2), priority: "Media", source: "quote-followup", quoteNumber: number, done: false, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }] }))}
            onCloseFollowUp={(number) => setData((current) => ({ ...current, tasks: (current.tasks || []).map((task) => (task.source === "quote-followup" && task.quoteNumber === number && !task.done ? { ...task, done: true, completedAt: new Date().toISOString(), updatedAt: new Date().toISOString() } : task)) }))}
            onQuoted={(clientId) => setData((current) => ({ ...current, clients: current.clients.map((client) => (client.id === clientId ? { ...client, lastQuotedAt: today(), updatedAt: new Date().toISOString() } : client)) }))}
          />
          </Suspense>
        )}
        {/* 28/11 (Felipe: «una sola app, no una adentro de otra»): Entregas es una pantalla NATIVA (sin iframe). */}
        {view === "entregas" && !demo && (
          <Suspense fallback={<Splash text="Cargando entregas…" />}>
            <EntregasNativa supabase={onlineConfigured && session ? supabase : null} access={previewAccess} deposito={isExpedition ? expeditionWho?.deposit || "" : ""} persona={isExpedition && !expeditionWho?.preview ? expeditionWho?.who || "" : ""} email={signedEmail} esAdmin={isAdminUser} readOnly={Boolean(typeof window !== "undefined" && window.__poliplastReadOnly)} />
          </Suspense>
        )}
        {view === "entregas" && demo && <EntregasEmbed base="/entregas-maqueta/" access={previewAccess} who={isExpedition ? expeditionWho : null} />}
        {view === "map" && (
          <>
            {/* 4/12 (QA por rol): con un solo mapa no se muestra la barra de pestañas. */}
            {mapTabs.length > 1 && (
              <div className="segmented" role="tablist" aria-label="Tipo de mapa" style={{ marginBottom: 12, width: "fit-content", maxWidth: "100%", overflowX: "auto" }}>
                {mapTabs.map(([key, label]) => (
                  <button key={key} type="button" role="tab" aria-selected={shownMapTab === key} className={shownMapTab === key ? "selected" : ""} onClick={() => setMapTab(key)}>{label}</button>
                ))}
              </div>
            )}
            <Suspense fallback={<Splash text="Cargando mapa…" />}>
              {shownMapTab === "aplicadores" && <MapaCobertura key="aplicadores" clients={companyMapClients} onSetClientType={setClientType} onApplyLocations={applyClientLocations} userEmail={session?.user?.email} />}
              {shownMapTab === "ventas" && <MapaCobertura key="ventas" modo="ventas" clients={companyMapClients} onSetClientType={setClientType} onApplyLocations={applyClientLocations} userEmail={session?.user?.email} />}
              {shownMapTab === "prospectos" && <MapaCobertura key="prospectos" modo="prospectos" prospects={data.prospects || []} clients={[]} onSetClientType={setClientType} onApplyLocations={applyClientLocations} userEmail={session?.user?.email} />}
            </Suspense>
          </>
        )}
        {view === "profile" && accountPending && (
          <p className="form-notice" role="status"><b>Tu cuenta está creada.</b> Falta que un administrador (Felipe) te asigne un perfil; mientras tanto solo ves tu Perfil. Avisale y volvé a entrar.</p>
        )}
        {view === "profile" && (
          <Suspense fallback={<Splash text="Cargando perfil…" />}>
            <Profile data={data} setData={setData} session={session} onCustomizeMenu={canCustomizeMenu ? () => setMenuCustomOpen(true) : null} />
          </Suspense>
        )}
        {view === "settings" && (
          <Suspense fallback={<Splash text="Cargando datos…" />}>
            <DataSettings
              data={data}
              setData={setData}
              session={session}
              syncStatus={syncStatus}
              myChannels={myChannels}
              /* "Pruebas de desarrollo": herramienta de prueba, solo para Felipe (16/10). */
              devPanel={(!onlineConfigured || isChannelAdmin(session?.user?.email)) ? <TestCleanupPanel data={data} setData={setData} session={session} /> : null}
              memberView={(previewAccess.role || "admin") !== "admin"}
            />
          </Suspense>
        )}
        </div>
        </ErrorBoundary>
        )}
        <ReportProblem open={showReport} onClose={() => setShowReport(false)} view={view} viewLabel={NAV_ITEMS.find(([id]) => id === view)?.[1] || view} name={isExpedition && expeditionWho ? `${expeditionWho.who} (expedición)` : data.profileName || ""} online={Boolean(onlineConfigured && session)} />
      </main>

      <Suspense fallback={null}>
      {showForm && (
        <InteractionForm
          form={form}
          setForm={setForm}
          newCompany={!editingInteractionId && Boolean(form.company.trim()) && !ctbView.list.some((client) => client.company.toLowerCase() === form.company.trim().toLowerCase())}
          contactError={interactionContactError}
          myChannels={myChannels}
          editing={Boolean(editingInteractionId)}
          onClose={closeInteractionForm}
          onSave={saveInteraction}
        />
      )}
      {showTaskForm && (
        <TaskForm
          form={taskForm}
          setForm={setTaskForm}
          clients={data.clients}
          onClose={() => {
            setTaskForm(blankTask());
            setShowTaskForm(false);
          }}
          onSave={saveManualTask}
        />
      )}
      {inboxDraft && (
        <InboxDraftModal
          draft={inboxDraft}
          setDraft={setInboxDraft}
          onClose={() => setInboxDraft(null)}
          onConfirm={confirmInboxDraft}
        />
      )}
      {selectedInteractionId && (
        <InteractionDetail
          interaction={data.interactions.find(
            (item) => item.id === selectedInteractionId,
          )}
          client={data.clients.find(
            (item) =>
              item.id ===
              data.interactions.find(
                (entry) => entry.id === selectedInteractionId,
              )?.clientId,
          )}
          onClose={closeInteractionDetail}
          onEdit={editInteraction}
          onOpenClient={openClientFromInteraction}
          onDelete={deleteInteractionFromDetail}
        />
      )}
      {selectedClientId && (
        <ClientDetail
          client={ctbView.list.find((item) => item.id === selectedClientId)}
          interactions={data.interactions.filter(
            (item) => item.clientId === selectedClientId,
          )}
          tasks={data.tasks.filter(
            (item) => item.clientId === selectedClientId,
          )}
          sales={data.sales}
          onClose={() => setSelectedClientId(null)}
          onQuote={viewAllowed("quoter") ? (client) => { setQuoterClient({ company: client.company || client.legalName || "", phone: client.phone || "" }); setSelectedClientId(null); setView("quoter"); } : null}
          onOpenInteraction={setSelectedInteractionId}
          onNewInteraction={startClientInteraction}
          onNewTask={startClientTask}
          onOpenTask={setSelectedTaskId}
          onToggleTask={toggleTask}
          onSave={updateClient}
          onDelete={deleteClient}
          supabase={supabase}
          allClients={data.clients}
          canAssignSellers={isAdminUser || ["admin", "jefe_ventas"].includes(myAccess.role || "")}
          signedEmail={signedEmail}
          health={clientHealth}
        />
      )}
      {selectedTaskId && (
        <TaskDetail
          task={data.tasks.find((item) => item.id === selectedTaskId)}
          client={data.clients.find(
            (item) =>
              item.id ===
              data.tasks.find((task) => task.id === selectedTaskId)?.clientId,
          )}
          onClose={() => setSelectedTaskId(null)}
          onToggle={(taskId) => {
            toggleTask(taskId);
            setSelectedTaskId(null);
          }}
          onSave={updateTask}
          onOpenClient={(clientId) => {
            setSelectedTaskId(null);
            setSelectedClientId(clientId);
          }}
          onDelete={async (id) => {
            if (await deleteTask(id)) setSelectedTaskId(null);
          }}
        />
      )}
      {onlineConfigured && session && <AssistantButton supabase={supabase} liveAccess={liveAccess} isAdmin={isChannelAdmin(session?.user?.email)} clients={data.clients || EMPTY_ARRAY} workspace={assistantWorkspace} onAction={assistantAction} rapypClients={seesRapyp ? companyMapClients : null} firstName={String(session.user?.user_metadata?.full_name || "").trim().split(/\s+/)[0]} />}
      {showPalette && (
        <CommandPalette
          clients={data.clients || []}
          tasks={data.tasks || []}
          prospects={data.prospects || []}
          onClose={() => setShowPalette(false)}
          onPick={(item) => {
            setShowPalette(false);
            if (item.kind === "empresa") setSelectedClientId(item.id);
            else if (item.kind === "tarea") setSelectedTaskId(item.id);
            else setView("prospecting");
          }}
        />
      )}
      {screenHelpTab !== undefined && <Suspense fallback={null}><ScreenHelp view={view} tabTexts={screenHelpTab} onClose={() => setScreenHelpTab(undefined)} /></Suspense>}
      {showShortcutsHelp && (
        <ShortcutsHelp onClose={() => setShowShortcutsHelp(false)} onTour={() => { setShowShortcutsHelp(false); openTour(); }} />
      )}
      {tour && (
        <QuickTour
          steps={tour.steps}
          roleLabel={TOUR_ROLE_LABELS[tour.role] || TOUR_ROLE_LABELS[tourRoleOf(tour.role)] || ""}
          name={(isExpedition && expeditionWho ? expeditionWho.who : String(data.profileName || session?.user?.user_metadata?.full_name || "")).trim().split(/\s+/)[0]}
          preview={previewSite}
          onClose={closeTour}
        />
      )}
      </Suspense>
    </div>
  );
}

