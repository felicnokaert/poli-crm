import { useEffect, useMemo, useRef, useState } from "react";
import { CHANNELS, initialState, registerChannels, today } from "../app-shared";
import {
  completeTasksThrough,
  loadKnownInboundEventIds,
  loadMyChannels,
  loadOnlineState,
  readWorkspaceRow,
  mergeWorkspaceState,
  onlineConfigured,
  saveOnlineState,
  supabase,
  workspaceStatesEqual,
} from "../online";
import { needsDismissedPrune, pruneDismissedInboxIds, pruneOldMergeLogs } from "../workspace.mjs";
import { resolveChannels } from "../user-channels.mjs";
import { isIgnoredWhatsAppContact } from "../whatsapp-threads.mjs";
import { findClientByWhatsApp } from "../client-contacts.mjs";

// De qué cuenta es la copia del espacio guardada en este navegador (la escribe
// App.jsx en "poliplast-sales-copilot-v1"). Si no coincide con la sesión, esa
// copia no se muestra ni se guarda en la base.
export const CACHE_OWNER_KEY = "poliplast-sales-copilot-v1-owner";
function cacheOwner() {
  try { return globalThis.localStorage?.getItem(CACHE_OWNER_KEY) ?? null; } catch { return null; }
}
function setCacheOwner(userId) {
  try {
    if (userId) globalThis.localStorage?.setItem(CACHE_OWNER_KEY, userId);
    else globalThis.localStorage?.removeItem(CACHE_OWNER_KEY);
  } catch { /* sin almacenamiento: se trabaja solo con lo de la base */ }
}

// El sufijo fuerza una única segunda pasada que también incluye las tareas
// antiguas sin fecha de vencimiento, usando su fecha de creación.
const TASKS_CLOSED_THROUGH = "2026-09-09.1";
const HISTORY_RESET_VERSION = "2026-09-03T16:00:00.000Z";

// Lógica pura de qué transformaciones aplicarle al estado recién cargado de
// Supabase antes de mostrarlo, extraída del efecto de carga para poder
// testearla sin mockear Supabase. No hace I/O: sólo decide el `nextState` y
// si hace falta re-guardarlo (el caller es quien llama a saveOnlineState).
// ¿Lo que quedó en pantalla al terminar de cargar es lo mismo que ya está guardado en la base? Si lo es, el
// guardado automático de después no hace falta. Ante cualquier duda (sin fila, cambios por reglas, error) → false.
export function alreadySaved({ next, stored, dirty }) {
  if (dirty || !stored || !next) return false;
  try { return workspaceStatesEqual(next, stored); } catch { return false; }
}

export function reconcileLoadedWorkspaceState({ state, statusEvents }) {
  let nextState = { ...initialState, ...state, inbox: state.inbox || [] };
  let dirty = false;
  if (nextState.historyResetVersion !== HISTORY_RESET_VERSION) {
    nextState = { ...nextState, interactions: [], historyResetVersion: HISTORY_RESET_VERSION };
    dirty = true;
  }
  if ((nextState.tasksClosedThrough || "") < TASKS_CLOSED_THROUGH) {
    nextState = completeTasksThrough(nextState, TASKS_CLOSED_THROUGH);
    dirty = true;
  }
  return { nextState, dirty, statusEvents: statusEvents || [] };
}

// "Por revisar" muestra solo mensajes de los canales de la cuenta. La carga ya
// los filtra; esto cubre lo que llega mezclado desde la base (un espacio que
// quedó con mensajes de otra cuenta antes del arreglo de remoteReady).
export function onlyMyChannels(state, channels = []) {
  const inbox = state?.inbox || [];
  const mine = inbox.filter((item) => channels.includes(item.channel));
  return mine.length === inbox.length ? state : { ...state, inbox: mine };
}

// Lógica pura de cómo un evento entrante de WhatsApp (INSERT en tiempo real)
// modifica el workspace: si corresponde ignorarlo, a qué cliente pertenece,
// si genera un recordatorio nuevo, y cómo queda el inbox/tasks resultante.
// Extraída del listener de Supabase para poder testearla con datos simples,
// sin abrir una conexión real de tiempo real.
export function applyInboundWhatsAppEvent(current, event) {
  if (current.inbox.some((item) => item.event_id === event.event_id)) return current;
  // Un mensaje que ya se eliminó del CRM no debe resucitar solo porque
  // llega por el canal de tiempo real - este chequeo faltaba acá aunque sí
  // se aplica al cargar la bandeja completa.
  if ((current.dismissedInboxEventIds || []).includes(event.event_id)) return current;
  const ignoredRule = isIgnoredWhatsAppContact(current.ignoredWhatsAppContacts || [], event);
  const client =
    findClientByWhatsApp(current.clients, event) ||
    current.clients.find(
      (item) =>
        event.customer_name &&
        item.company?.toLowerCase() === event.customer_name.toLowerCase(),
    );
  const taskTitle = "Revisar nuevo mensaje de WhatsApp";
  const hasReminder =
    client &&
    current.tasks.some(
      (item) => item.clientId === client.id && !item.done && item.title === taskTitle,
    );
  const reminder =
    !ignoredRule && event.direction === "inbound" && client && !hasReminder
      ? {
          id: crypto.randomUUID(),
          clientId: client.id,
          company: client.company,
          title: taskTitle,
          dueDate: today(),
          cadence: "Diaria",
          priority: "Media",
          done: false,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          trigger: `Nuevo mensaje recibido por ${CHANNELS[event.channel]?.name || "WhatsApp"}`,
        }
      : null;
  return {
    ...current,
    inbox: [
      {
        ...event,
        classification_status: ignoredRule ? "excluded" : event.classification_status || "pending",
        excludedCategory: ignoredRule?.category,
      },
      ...current.inbox,
    ],
    tasks: reminder ? [...current.tasks, reminder] : current.tasks,
  };
}

// Todo el ciclo de vida de la sincronización online con Supabase: sesión,
// carga inicial del workspace, guardado con debounce, tiempo real (mensajes
// entrantes de WhatsApp + cambios de otros usuarios) y el estado de
// "readiness" de los canales. Se extrajo de App() tal cual estaba - mismo
// comportamiento, mismos efectos, solo agrupados en un hook para que App()
// no cargue con las 21 piezas de estado sueltas.
export function useWorkspaceSync(data, setData) {
  const [session, setSession] = useState(null);
  // channelsForEmail siempre devuelve un array nuevo: memoizarlo por email
  // evita que Dashboard/Clients/Academy (que reciben myChannels como prop)
  // pierdan su React.memo cada vez que App() re-renderiza por otro motivo.
  const email = session?.user?.email;
  // Canales de la tabla whatsapp_channels (se cargan al iniciar sesion). Se
  // memoiza por contenido: para quien no cambia (Felipe: ['general'] antes y
  // despues) el array conserva su identidad y no re-renderiza nada de mas.
  const [channelRows, setChannelRows] = useState([]);
  const channelsKey = resolveChannels(email, channelRows).join(",");
  const myChannels = useMemo(() => (channelsKey ? channelsKey.split(",") : []), [channelsKey]);
  const channelsRef = useRef(myChannels);
  channelsRef.current = myChannels;
  const [authReady, setAuthReady] = useState(!onlineConfigured);
  // remoteReady es por cuenta: solo vale si lo que hay en pantalla se cargó de
  // la cuenta con la que se está guardando. Antes era un booleano suelto y, si
  // se iniciaba sesión con otra cuenta sin cerrar la anterior (otra pestaña,
  // un link de confirmación), se guardaba el espacio de la cuenta anterior
  // dentro del de la nueva: así le aparecieron a otras cuentas los chats, las
  // tareas y el plan de Trello de Felipe.
  const [loadedUserId, setLoadedUserId] = useState(null);
  const remoteReady = Boolean(session?.user?.id) && loadedUserId === session.user.id;
  const setRemoteReady = (ready) => { if (!ready) setLoadedUserId(null); };
  // 01/12 (velocidad, Felipe: «no podemos tardar 5 a 10 s»): si la copia de este navegador es de la MISMA cuenta,
  // la app se muestra al instante con ella mientras baja la de la base; al llegar se UNEN (mergeWorkspaceState,
  // respeta lo borrado). Hasta que llega lo remoto no se guarda nada (el guardado sigue esperando remoteReady).
  const [localUserId, setLocalUserId] = useState(null);
  const localReady = Boolean(session?.user?.id) && localUserId === session.user.id;
  const showingLocal = useRef(false);
  const [syncStatus, setSyncStatus] = useState(
    onlineConfigured ? "Conectando…" : "Modo local",
  );
  const [readiness, setReadiness] = useState(null);
  // Contadores que solo existen para poder reintentar a mano: incrementarlos
  // re-dispara el efecto de carga/guardado correspondiente sin duplicar la
  // lógica de arriba. Antes, si "Error de sincronización" aparecía, no había
  // ninguna forma de reintentar sin recargar toda la página.
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [saveAttempt, setSaveAttempt] = useState(0);
  const [outboundStatusEvents, setOutboundStatusEvents] = useState([]);
  // Último estado que se sabe igual a lo guardado en la base (el objeto exacto) y con qué «reintento».
  const savedRef = useRef({ data: null, attempt: -1 });
  const saveAttemptRef = useRef(0);
  saveAttemptRef.current = saveAttempt;

  useEffect(() => {
    if (!onlineConfigured) return undefined;
    supabase.auth.getSession().then(({ data: authData }) => {
      setSession(authData.session);
      setAuthReady(true);
    });
    const { data: listener } = supabase.auth.onAuthStateChange(
      (_event, nextSession) => {
        setSession(nextSession);
        setAuthReady(true);
      },
    );
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!onlineConfigured || !session?.user?.id) {
      setRemoteReady(false);
      setLocalUserId(null);
      // Sin sesión no queda en pantalla (ni en el navegador) el espacio de nadie.
      if (onlineConfigured && authReady && cacheOwner() !== null) {
        setCacheOwner(null);
        setData(initialState);
      }
      return undefined;
    }
    const userId = session.user.id;
    setRemoteReady(false);
    // Lo guardado en este navegador es de otra cuenta: se vacía antes de
    // mostrar nada, y se espera a lo que traiga la base para esta cuenta.
    showingLocal.current = cacheOwner() === userId;
    setLocalUserId(showingLocal.current ? userId : null);
    if (!showingLocal.current) {
      setCacheOwner(null);
      setData(initialState);
    }
    let active = true;
    // 2/12: lo que quedó en pantalla al cargar, para la limpieza de «mensajes descartados» de unos segundos después.
    let shown = null;
    let pruneTimer = null;
    setSyncStatus("Sincronizando…");
    // 11/12 (velocidad): el espacio de trabajo (el pedido más pesado) arranca YA, en paralelo con los canales.
    // Promise.resolve: el pedido de Supabase se dispara una sola vez (llamar .then dos veces lo repetiría).
    const stateRead = Promise.resolve(readWorkspaceRow(session.user.id));
    stateRead.catch(() => {}); // si falla, el error lo toma loadOnlineState (no queda «sin atender»)
    // Primero los canales (si falla o la tabla no existe, queda el mapa fijo
    // de siempre) y recien despues el estado, que filtra eventos por canal.
    loadMyChannels(session.user.email)
      .catch(() => [])
      .then((rows) => {
        if (!active) return null;
        registerChannels(rows);
        setChannelRows(rows);
        channelsRef.current = resolveChannels(session.user.email, rows);
        return loadOnlineState(session.user.id, channelsRef.current, { stateRead });
      })
      .then((loaded) => {
        if (!loaded || !active) return;
        const { nextState, dirty, statusEvents } = reconcileLoadedWorkspaceState(loaded);
        if (dirty) {
          saveOnlineState(session.user.id, session.user.email, nextState).catch(() => {});
        }
        // Con la copia local en pantalla, lo que se tocó mientras tanto no se pierde: se une con lo de la base.
        setData((current) => {
          // 2/12: los registros de fusiones viejos se sacan acá, DESPUÉS de unir con la copia de este navegador
          // (si no, la copia local los volvería a traer). Si cambió algo, el guardado de después lo sube una vez.
          const next = pruneOldMergeLogs(showingLocal.current
            ? onlyMyChannels(mergeWorkspaceState(current, nextState), channelsRef.current)
            : nextState);
          shown = next;
          // 02/12 (velocidad): si lo que quedó en pantalla es igual a lo guardado, no se vuelve a subir.
          if (alreadySaved({ next, stored: loaded.stored, dirty })) savedRef.current = { data: next, attempt: saveAttemptRef.current };
          return next;
        });
        setCacheOwner(userId);
        setOutboundStatusEvents(statusEvents);
        setLoadedUserId(userId);
        setSyncStatus("Sincronizado");
        // Descartes de mensajes que ya no existen: solo si la lista es muy larga, y sin frenar la apertura.
        pruneTimer = setTimeout(() => {
          if (!active || !needsDismissedPrune(shown)) return;
          loadKnownInboundEventIds()
            .then((ids) => { if (active) setData((current) => pruneDismissedInboxIds(current, ids)); })
            .catch(() => {});
        }, 6000);
      })
      .catch(() => active && setSyncStatus("Error al cargar"));

    const channel = supabase
      .channel("whatsapp-inbox")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "whatsapp_events" },
        ({ new: event }) => {
          if (
            event.direction !== "inbound" ||
            !channelsRef.current.includes(event.channel) ||
            ["unread_preview", "unread_notice"].includes(event.message_type)
          )
            return;
          setData((current) => applyInboundWhatsAppEvent(current, event));
        },
      )
      .subscribe();
    const workspaceChannel = supabase
      .channel("workspace-state")
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "workspace_states",
          filter: `workspace_key=eq.${session.user.id}`,
        },
        ({ new: row }) => {
          if (!row?.data) return;
          setData((current) => {
            const merged = onlyMyChannels(mergeWorkspaceState(current, row.data), channelsRef.current);
            return workspaceStatesEqual(current, merged) ? current : merged;
          });
          setSyncStatus(
            `Actualizado por ${row.updated_by_email || "el equipo"}`,
          );
        },
      )
      .subscribe();
    return () => {
      active = false;
      clearTimeout(pruneTimer);
      supabase.removeChannel(channel);
      supabase.removeChannel(workspaceChannel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.user?.id, authReady, loadAttempt]);

  useEffect(() => {
    if (!session?.access_token || syncStatus !== "Sincronizado") return;
    fetch("/api/readiness", {
      headers: { Authorization: `Bearer ${session.access_token}` },
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((result) => result && setReadiness(result))
      .catch(() => setReadiness(null));
  }, [session?.access_token, syncStatus]);

  useEffect(() => {
    if (!onlineConfigured || !remoteReady || !session?.user?.id)
      return undefined;
    // Nada cambió desde la última vez que se leyó o guardó: no se sube de nuevo (el espacio de Felipe pesa 4 MB
    // y antes se subía entero cada vez que se abría la app). «Reintentar» (saveAttempt) siempre guarda.
    if (savedRef.current.data === data && savedRef.current.attempt === saveAttempt) {
      setSyncStatus((current) => (current === "Guardando…" ? "Sincronizado" : current));
      return undefined;
    }
    setSyncStatus("Guardando…");
    const timer = setTimeout(() => {
      const userId = session.user.id;
      saveOnlineState(userId, session.user.email, data)
        .then((saved) => {
          if (cacheOwner() !== userId) return;
          if (!saved?.merged) savedRef.current = { data, attempt: saveAttempt };
          // Si mientras tanto el servidor (o otra pestaña) escribió algo, el
          // guardado lo unió con lo local en vez de pisarlo: lo mostramos.
          if (saved?.merged) {
            setData((current) => {
              const next = onlyMyChannels(mergeWorkspaceState(current, saved.data), channelsRef.current);
              return workspaceStatesEqual(current, next) ? current : next;
            });
          }
          setSyncStatus("Sincronizado");
        })
        .catch(() => setSyncStatus("Error de sincronización"));
    }, 1500); // 01/12: antes 700 ms; con 1,5 s se junta lo que se escribe seguido en un solo guardado
    return () => clearTimeout(timer);
  }, [data, remoteReady, session?.user?.id, saveAttempt]);

  // El guardado tiene un margen de 700ms (de arriba) antes de escribir a
  // Supabase - si alguien recarga o cierra la pestaña justo en ese margen
  // (ej. después de borrar varias conversaciones de "Por revisar"), ese
  // cambio nunca llega a guardarse y la próxima carga trae los datos viejos
  // sin ningún aviso. Esto avisa antes de irse mientras "Guardando…" está
  // en pantalla, para no perder ese cambio en silencio.
  useEffect(() => {
    function handleBeforeUnload(event) {
      if (syncStatus !== "Guardando…") return;
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [syncStatus]);

  return {
    session,
    myChannels,
    authReady,
    remoteReady,
    localReady,
    syncStatus,
    readiness,
    outboundStatusEvents,
    retryLoad: () => setLoadAttempt((n) => n + 1),
    retrySave: () => setSaveAttempt((n) => n + 1),
  };
}
