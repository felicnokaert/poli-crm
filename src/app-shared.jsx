import { useEffect, useRef } from "react";
import { focusableIn, nextFocus } from "./use-dialog-focus.js";
import { COMMERCIAL_STAGES } from "./commercial-knowledge.mjs";
import { arToday, arAddDays } from "./ar-date.mjs";
import { accountPlatform, colorOf } from "./inbox-sources.mjs";

// Tablero maestro de Trello (ver ProjectBoardGateway en Dashboard.jsx): unica
// fuente de proyectos/prioridades del equipo, compartida acá tambien para el
// link "Ver en Trello" de las tareas de automatizacion en Tasks.jsx.
export const TRELLO_BOARD_URL = "https://trello.com/b/uSYz1qMF/ventas-grupo-poliplast";

export const CHANNELS = {
  general: {
    name: "WhatsApp General",
    number: "+54 9 11 5262-7555",
    profile: "POLIPLAST",
    color: "#0d7764",
    status: "Meta aprobado · app conectada",
    statusTone: "online",
  },
  penosil: {
    name: "WhatsApp Penosil",
    number: "+54 9 11 7155-8957",
    profile: "FOAM",
    color: "#d9792b",
    status: "Meta aprobado · conexión pendiente",
    statusTone: "offline",
  },
  juan: {
    name: "WhatsApp Juan",
    number: "+54 9 11 2189-7610",
    profile: "GRUPO POLIPLAST",
    color: "#5a3ea6",
    status: "Meta aprobado · app conectada",
    statusTone: "online",
  },
  call: { name: "Llamada", number: "", profile: "", color: "#3b6d9b" },
  email: { name: "Email", number: "", profile: "", color: "#6b5aa6" },
};

// Suma a CHANNELS los canales definidos en la tabla whatsapp_channels. Los
// historicos (general, penosil, juan) conservan su ficha de siempre; solo se
// agregan los que no existen todavia.
export function registerChannels(rows = []) {
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row?.channel_key) continue;
    // 11/12: empresa y plataforma (columnas company/platform; sin ellas se deducen en src/inbox-sources.mjs).
    const extra = {
      ...(row.company ? { company: row.company } : {}),
      platform: accountPlatform(row),
      ...(CHANNELS[row.channel_key] && row.color ? { color: row.color } : {}),
    };
    if (CHANNELS[row.channel_key]) {
      Object.assign(CHANNELS[row.channel_key], extra);
      continue;
    }
    CHANNELS[row.channel_key] = {
      name: row.label || row.channel_key,
      number: row.display_number || "",
      profile: "",
      color: colorOf(row.channel_key, row),
      status: "Configurado",
      statusTone: "waiting",
      ...extra,
    };
  }
}

export function profileInitials(nameOrEmail = "") {
  // 1/12: lo que va entre paréntesis («Felipe (prueba)») no cuenta y solo se toman letras (antes salía «F(»).
  const local = (String(nameOrEmail).split("@")[0] || "").replace(/\([^)]*\)/g, " ");
  const parts = local.split(/[\s._-]+/).map((part) => part.replace(/[^\p{L}\p{N}]/gu, "")).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return local.slice(0, 2).toUpperCase() || "?";
}

export const LEGACY_STAGE_MAP = {
  Nuevo: "Preparación",
  Contactado: "Apertura",
  Conversación: "Diagnóstico",
  Calificado: "Calificación",
  Propuesta: "Propuesta",
  Negociación: "Negociación",
  Ganado: "Posventa",
  Pausado: "Seguimiento",
  Perdido: "Seguimiento",
};
export const PIPELINE = COMMERCIAL_STAGES.map((stage) => stage.label);

export function commercialStage(stage) {
  return LEGACY_STAGE_MAP[stage] || (PIPELINE.includes(stage) ? stage : "Preparación");
}

export function commercialOutcome(record = {}) {
  if (record.outcome) return record.outcome;
  if (record.stage === "Ganado") return "Ganado";
  if (record.stage === "Perdido") return "Perdido";
  if (record.stage === "Pausado") return "Pausado";
  return "Abierto";
}

export const INTENTS = [
  "Información",
  "Precio / cotización",
  "Compra",
  "Consulta técnica",
  "Postventa",
  "Reclamo",
  "Recompra",
  "No comercial",
  "A confirmar",
];

export const initialState = {
  clients: [],
  interactions: [],
  tasks: [],
  inbox: [],
  opportunities: [],
  sales: [],
  dismissedInboxEventIds: [],
  ignoredWhatsAppContacts: [],
  boardLists: [],
  boardCards: [],
  boards: [],
  boardColumns: [],
  salesGoals: [],
  deletedRecordIds: {},
  planChecks: {},
  commercialMasterVersion: "",
  historyResetVersion: "",
};

export function today() {
  return arToday();
}

export function addDaysToToday(days) {
  return arAddDays(days);
}

export function longToday() {
  return new Intl.DateTimeFormat("es-AR", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date());
}

export function googleCalendarUrl(task) {
  const day = String(task?.dueDate || today());
  const parameters = new URLSearchParams({
    action: "TEMPLATE",
    text: task?.title || "Seguimiento comercial",
    details: [task?.company, task?.trigger].filter(Boolean).join(" · "),
  });
  if (task?.kind === "evento" && task?.startTime) {
    const compact = (time) => `${time.replace(":", "")}00`;
    const startHour = Number(task.startTime.slice(0, 2));
    const fallbackEnd = `${String(Math.min(startHour + 1, 23)).padStart(2, "0")}:${task.startTime.slice(3, 5)}`;
    const stamp = day.replaceAll("-", "");
    parameters.set("dates", `${stamp}T${compact(task.startTime)}/${stamp}T${compact(task.endTime || fallbackEnd)}`);
    parameters.set("ctz", "America/Argentina/Buenos_Aires");
    if (task.place) parameters.set("location", task.place);
    return `https://calendar.google.com/calendar/render?${parameters.toString()}`;
  }
  const start = day.replaceAll("-", "");
  const endDate = new Date(`${day}T12:00:00`);
  endDate.setDate(endDate.getDate() + 1);
  const end = endDate.toISOString().slice(0, 10).replaceAll("-", "");
  parameters.set("dates", `${start}/${end}`);
  return `https://calendar.google.com/calendar/render?${parameters.toString()}`;
}

// Ventanas modales (revisión 7/12): además de cerrar con Escape, el foco entra en la ventana al abrirla, Tab queda
// adentro, al cerrar vuelve al botón que la abrió y la ventana toma su título (h2) como nombre para lectores de
// pantalla. Si hay dos ventanas abiertas (la ficha y encima «Registrar conversación»), Escape cierra solo la de arriba.
let modalSeq = 0;
function topModal() {
  if (typeof document === "undefined") return null;
  const modals = document.querySelectorAll('[role="dialog"][aria-modal="true"]');
  if (modals.length) return modals[modals.length - 1];
  const dialogs = document.querySelectorAll('[role="dialog"]');
  return dialogs.length ? dialogs[dialogs.length - 1] : null;
}
export function useModalEscape(onClose) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const dialog = topModal();
    const previous = typeof document !== "undefined" ? document.activeElement : null;
    if (dialog) {
      if (!dialog.getAttribute("aria-label") && !dialog.getAttribute("aria-labelledby")) {
        const title = dialog.querySelector("h1, h2, h3");
        if (title) {
          if (!title.id) title.id = `modal-title-${++modalSeq}`;
          dialog.setAttribute("aria-labelledby", title.id);
        }
      }
      if (!dialog.contains(document.activeElement)) {
        const first = dialog.querySelector("[data-autofocus]") || focusableIn(dialog)[0];
        first?.focus?.({ preventScroll: true });
      }
    }
    const handleKey = (event) => {
      if (dialog && dialog.isConnected && topModal() !== dialog) return;
      if (event.key === "Escape") { closeRef.current?.(); return; }
      if (event.key !== "Tab" || !dialog || !dialog.isConnected) return;
      const target = nextFocus(focusableIn(dialog), document.activeElement, event.shiftKey);
      if (target) { event.preventDefault(); target.focus(); }
    };
    window.addEventListener("keydown", handleKey);
    return () => {
      window.removeEventListener("keydown", handleKey);
      if (previous && typeof previous.focus === "function" && document.contains(previous) && previous !== document.body) previous.focus({ preventScroll: true });
    };
  }, []);
}

export function blankInteraction() {
  return {
    company: "",
    contact: "",
    channel: "general",
    family: "Sin definir",
    intent: "A confirmar",
    summary: "",
    need: "",
    objection: "",
    temperature: "Tibio",
    stage: "Diagnóstico",
    outcome: "Abierto",
    nextAction: "",
    nextDate: today(),
    clientType: "Desconocido",
    industry: "Desconocida",
    fit: "A confirmar",
    urgency: "A confirmar",
    potential: "Hipótesis media",
    currentSupplier: "",
    decisionMaker: "",
    lossReason: "",
    repurchaseTrigger: "",
    repurchaseDate: "",
  };
}

export function blankTask() {
  return {
    clientId: "",
    company: "",
    title: "",
    dueDate: today(),
    priority: "Media",
    cadence: "Seguimiento",
    trigger: "",
  };
}

// Cotizador comercial: aplicación aparte (repo poliplast-cotizador, misma base). Se abre en otra
// pestaña; con ?cliente= llega con la empresa ya elegida. Cotizar nunca registra una venta.
// VITE_COTIZADOR_URL solo para probar en la compu con el cotizador local (npm run maqueta).
// El proyecto del cotizador en Vercel publica en poliplast-cotizador.vercel.app. La dirección
// cotizador-poliplast.vercel.app es de otra cuenta y sirve una versión vieja (pedía usuario y contraseña).
export const COTIZADOR_URL = import.meta.env?.VITE_COTIZADOR_URL || "https://poliplast-cotizador.vercel.app/";
export const COTIZADOR_ORIGIN = new URL(COTIZADOR_URL).origin;
export function cotizadorUrl(company = "", phone = "", { embed = false } = {}) {
  const params = new URLSearchParams();
  if (embed) params.set("embed", "1");
  if (String(company || "").trim()) params.set("cliente", String(company).trim());
  if (String(phone || "").trim()) params.set("telefono", String(phone).trim());
  const query = params.toString();
  return query ? `${COTIZADOR_URL}?${query}` : COTIZADOR_URL;
}

// Poli-Entregas: aplicación aparte (remitos, despachos y entregas; misma base). Usa rutas con hash.
// VITE_ENTREGAS_URL solo para probar con Entregas local. Entregas solo le habla a poli-crm.vercel.app y a
// localhost:5173 (Entregas/src/lib/embed.ts): si el CRM local corre en otro puerto, no recibe la sesión.
export const ENTREGAS_URL = import.meta.env?.VITE_ENTREGAS_URL || "https://poli-entregas.vercel.app/";
export const ENTREGAS_ORIGIN = new URL(ENTREGAS_URL).origin;
export const ENTREGAS_EMBED_URL = `${ENTREGAS_URL}?embed=1#/`;
