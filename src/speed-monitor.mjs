// 12/12 (Felipe: «que cada pantalla traiga todo en menos de 1 o 2 segundos»). Medidor de velocidad REAL, desde el
// navegador de cada persona: cuánto tarda cada pantalla en terminar de traer sus datos y cuánto tarda cada guardado.
// Se instala una vez (installSpeedMonitor) envolviendo window.fetch: solo cuenta pedidos a la base (Supabase) y al
// servidor de la app (/api/). Al cambiar de pantalla (screenOpened) toma la hora y espera a que terminen los pedidos
// que arrancaron en los primeros 3 segundos (lo que sigue después es refresco o sondeo, no la carga). Cada medición
// se manda con registrar_velocidad() (un renglón por persona, día y pantalla) DESPUÉS de medir, para no ensuciar la
// medición. Si la función no existe en la base, se calla y no vuelve a intentar.

export const SLOW_MS = 2000; // la meta de Felipe: más de 2 s es lento
const START_WINDOW_MS = 3000; // pedidos que arrancan después de esto no cuentan para la carga de la pantalla
const MAX_MS = 30000; // si a los 30 s sigue sin terminar, se anota 30 s (y lenta)
const SETTLE_MS = 250; // espera sin pedidos antes de dar la carga por terminada

const SELF = /\/rpc\/(registrar_velocidad|registrar_uso)\b/;
const SAVE = /\/rest\/v1\/(workspace_states\b|rpc\/workspace_patch\b)/;

// ¿Este pedido es de los que cuentan? Solo base y servidor de la app; nada de fotos, mapas ni otros sitios.
export function kindOf(url, method = "GET") {
  const text = String(url || "");
  if (SELF.test(text)) return null;
  const m = String(method || "GET").toUpperCase();
  if (SAVE.test(text) && m !== "GET" && m !== "HEAD") return "save";
  if (/\/rest\/v1\/|\/storage\/v1\/object\/(?!public)|\/functions\/v1\//.test(text)) return "load";
  if (/^\/api\/|\/\/[^/]+\/api\//.test(text) && !/\/api\/(dolar|feriados)/.test(text)) return "load";
  return null;
}

// Estado de una medición en curso (puro, para probarlo sin navegador).
export function createTracker(now = () => Date.now()) {
  let current = null; // { screen, t0, pending:Set, lastEnd, count, slowest:{path, ms} }
  let nextId = 1;
  return {
    open(screen, startWindow = START_WINDOW_MS) {
      current = { screen: String(screen || ""), t0: now(), startWindow, pending: new Set(), lastEnd: 0, count: 0, slowest: null };
      return current;
    },
    start(path) {
      const id = nextId++;
      if (!current) return { id, tracked: false };
      const at = now();
      if (at - current.t0 > current.startWindow) return { id, tracked: false };
      current.pending.add(id);
      current.count += 1;
      return { id, tracked: true, at, screen: current.screen, path };
    },
    end(ticket) {
      if (!ticket?.tracked || !current || ticket.screen !== current.screen || !current.pending.has(ticket.id)) return;
      current.pending.delete(ticket.id);
      const at = now();
      current.lastEnd = at;
      const ms = at - ticket.at;
      if (!current.slowest || ms > current.slowest.ms) current.slowest = { path: shortPath(ticket.path), ms };
    },
    // Devuelve la medición terminada (y la cierra) o null si todavía hay pedidos pendientes.
    check(force = false) {
      if (!current) return null;
      const at = now();
      const elapsed = at - current.t0;
      const timedOut = elapsed >= MAX_MS;
      const idle = current.pending.size === 0 && elapsed >= Math.min(current.startWindow, START_WINDOW_MS) && (!current.lastEnd || at - current.lastEnd >= SETTLE_MS);
      if (!force && !timedOut && !idle) return null;
      const done = current;
      current = null;
      if (!done.count) return null; // pantalla que no pidió nada a la base: nada para medir
      const ms = done.pending.size ? (timedOut ? MAX_MS : elapsed) : Math.max(0, (done.lastEnd || done.t0) - done.t0);
      return { screen: done.screen, ms: Math.min(MAX_MS, Math.round(ms)), requests: done.count, slowest: done.slowest };
    },
    rename(screen) { if (current) current.screen = String(screen || ""); },
    get screen() { return current?.screen || ""; },
  };
}

// «/rest/v1/contabilium_items?select=…» → «contabilium_items». Nunca viaja la dirección completa (puede tener filtros).
export function shortPath(url) {
  const text = String(url || "");
  const rest = text.match(/\/rest\/v1\/(rpc\/)?([a-z0-9_]+)/i);
  if (rest) return (rest[1] ? "rpc/" : "") + rest[2];
  const api = text.match(/\/api\/([a-z0-9_-]+)/i);
  if (api) return "api/" + api[1];
  if (/\/storage\/v1\//.test(text)) return "archivos";
  return "otro";
}

// ---- Navegador ----
let installed = false;
let tracker = null;
let sender = null; // (payload) => Promise
let disabled = false;
let timer = null;
const queue = []; // mediciones hechas antes de tener sesión (la carga inicial)
export const BOOT_SCREEN = "arranque";

function scheduleCheck() {
  if (timer) return;
  timer = setTimeout(function tick() {
    timer = null;
    const result = tracker?.check();
    if (result) send(result);
    else if (tracker?.screen) timer = setTimeout(tick, 200);
  }, 200);
}

function send(m) {
  if (disabled || !m?.screen || m.screen === BOOT_SCREEN) return;
  if (!sender) { if (queue.length < 10) queue.push(m); return; }
  Promise.resolve()
    .then(() => sender({ p_pantalla: m.screen, p_ms: m.ms, p_pedidos: m.requests || 0, p_lento: m.slowest?.path || "" }))
    .then((res) => { if (res?.error && /registrar_velocidad|function|does not exist|PGRST202/i.test(String(res.error.message || res.error.code || ""))) disabled = true; })
    .catch(() => {});
}

// main.jsx lo instala apenas arranca la página (sin sesión todavía: lo medido queda en espera) y App.jsx le pasa
// cómo mandar cuando ya hay sesión.
export function installSpeedMonitor(sendFn = null) {
  if (sendFn && !sender) {
    sender = sendFn;
    for (const m of queue.splice(0)) send(m);
  }
  if (installed || typeof window === "undefined" || typeof window.fetch !== "function") return;
  installed = true;
  tracker = createTracker(() => (typeof performance !== "undefined" ? performance.now() : Date.now()));
  tracker.open(BOOT_SCREEN, 8000); // la primera pantalla se mide desde que se abrió la página
  const original = window.fetch.bind(window);
  window.fetch = function measuredFetch(input, init) {
    const url = typeof input === "string" ? input : input?.url || String(input || "");
    const method = init?.method || (typeof input === "object" && input?.method) || "GET";
    const kind = kindOf(url, method);
    if (!kind) return original(input, init);
    if (kind === "save") {
      const t0 = performance.now();
      return original(input, init).finally(() => {
        send({ screen: "guardado", ms: Math.min(MAX_MS, Math.round(performance.now() - t0)), requests: 1, slowest: { path: shortPath(url) } });
      });
    }
    const ticket = tracker.start(url);
    return original(input, init).finally(() => { tracker.end(ticket); if (ticket.tracked) scheduleCheck(); });
  };
}

// Al cambiar de pantalla: cierra la medición anterior (si quedó a medias se manda igual) y abre la nueva.
export function screenOpened(screen) {
  if (!tracker || !screen) return;
  if (tracker.screen === BOOT_SCREEN) { tracker.rename(screen); scheduleCheck(); return; }
  const previous = tracker.check(true);
  if (previous) send(previous);
  tracker.open(screen);
  scheduleCheck();
}
