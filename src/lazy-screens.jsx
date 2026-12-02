// Pantallas que se bajan aparte (cada una en su archivo) y se precargan en segundo plano.
// 02/12 (Felipe: «que cada módulo no tarde más de 1 o 2 segundos en abrir»):
// - Si la pantalla YA está bajada (precargada o abierta antes), se muestra en el acto. Antes React mostraba igual
//   la «P» de carga la primera vez y la dejaba 0,3 s aunque el archivo ya estuviera en el navegador.
// - La precarga va en dos tandas: primero las de uso diario y, cuando terminan, las pesadas u ocasionales
//   (Entregas, Etiquetas, Mercado Libre, Datos…), de a una y solo en los ratos libres del navegador.
import { lazy, useState } from "react";

const SOON = [];
const LATER = [];

// 02/12 (Diego vio «No se pudo cargar EtiquetasNativa» justo durante una publicación): si la página ya se recargó hace
// menos de 30 s (la publicación todavía se está terminando de copiar), en vez de mostrar el error se ESPERA: se reintenta
// sola cada 5 s hasta 90 s mientras se ve «Cargando…», y después se recarga una vez más. El error solo queda si nada anduvo.
export const ESPERAR = "esperar-publicacion";
const RELOAD_KEY = "poliplast-reload-for-new-version";
function ultimaRecarga() {
  try { return Number(sessionStorage.getItem(RELOAD_KEY) || 0); } catch { return 0; }
}
function recargar() {
  try { sessionStorage.setItem(RELOAD_KEY, String(Date.now())); } catch { /* sin almacenamiento */ }
  window.location.reload();
  return new Promise(() => {});
}
function reloadOnceForNewVersion(name, { despuesDeEsperar = false } = {}) {
  const hace = Date.now() - ultimaRecarga();
  if (hace > 30000) return recargar();
  if (!despuesDeEsperar) return ESPERAR;
  throw new Error(`No se pudo cargar ${name}: hay una versión nueva de la app. Recargá la página.`);
}

// `preload: false` = pantalla pesada o de uso ocasional: va en la segunda tanda.
export function lazyNamed(loader, name, { preload = true, retryMs = 400, onGiveUp = reloadOnceForNewVersion, esperaMs = 5000, esperaTotalMs = 90000 } = {}) {
  let ready = null;
  const take = (module) => {
    if (module && module[name]) ready = module[name];
    return ready;
  };
  // Precarga silenciosa: si falla (sin señal, publicación nueva) no hace nada; se reintenta al abrir la pantalla.
  const warm = () => (ready ? Promise.resolve(ready) : Promise.resolve().then(loader).then(take).catch(() => null));
  // Tras una publicación nueva la parte pedida puede llegar vacía: se reintenta una vez y, si sigue sin venir,
  // se recarga la página una sola vez para tomar la versión nueva.
  const Lazy = lazy(async () => {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        if (take(await loader())) return { default: ready };
      } catch { /* se reintenta */ }
      await new Promise((resolve) => setTimeout(resolve, retryMs));
    }
    const decision = await onGiveUp(name);
    if (decision !== ESPERAR) return decision;
    const hasta = Date.now() + esperaTotalMs;
    while (Date.now() < hasta) {
      await new Promise((resolve) => setTimeout(resolve, esperaMs));
      try { if (take(await loader())) return { default: ready }; } catch { /* sigue esperando */ }
    }
    return onGiveUp(name, { despuesDeEsperar: true });
  });
  function Screen(props) {
    // Se decide UNA vez por apertura: si cambiara a mitad de camino, la pantalla se volvería a montar y perdería lo escrito.
    const [Direct] = useState(() => ready);
    return Direct ? <Direct {...props} /> : <Lazy {...props} />;
  }
  Screen.displayName = `Screen(${name})`;
  Screen.preload = warm;
  (preload ? SOON : LATER).push(warm);
  return Screen;
}

const idle = (fn) => (globalThis.requestIdleCallback || ((callback) => setTimeout(callback, 200)))(fn);

function runQueue(list, gapMs = 0) {
  const queue = [...new Set(list)];
  return new Promise((resolve) => {
    const next = () => {
      const warm = queue.shift();
      if (!warm) { resolve(); return; }
      warm().finally(() => (gapMs ? setTimeout(() => idle(next), gapMs) : idle(next)));
    };
    next();
  });
}

// Baja en segundo plano las pantallas de uso diario y después el resto. Devuelve una promesa (para las pruebas).
// Las pesadas esperan un rato y van con una pausa entre una y otra: así no le sacan señal a los datos de la
// pantalla que la persona acaba de abrir (medido con 4G lento: sin la espera, Productos tardaba más en llenarse).
export function preloadScreens({ laterDelayMs = 8000, laterGapMs = 400 } = {}) {
  return runQueue(SOON)
    .then(() => new Promise((resolve) => setTimeout(resolve, laterDelayMs)))
    .then(() => runQueue(LATER, laterGapMs));
}
