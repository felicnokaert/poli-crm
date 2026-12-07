// 7/12: con la app abierta desde antes de una publicación, el celular seguía usando la versión vieja (a Felipe le
// mostraba el fichero viejo dentro de Depósito → Fichar y se registró ahí). Ahora la app mira cada tanto si hay una
// versión nueva: si vuelve de estar en segundo plano 2 minutos o más, se recarga sola; si está en uso, avisa con
// «Actualizar» para no perder lo que se está escribiendo.

/** El archivo principal de la app que nombra un index.html publicado ("/assets/index-abc123.js"), o "". */
export function mainScriptOf(html = '') {
  const m = String(html).match(/<script[^>]+src="([^"]*\/assets\/index-[^"]+\.js)"/);
  return m ? m[1] : '';
}

/** El archivo principal con el que arrancó esta pestaña. */
export function currentMainScript(doc = globalThis.document) {
  const el = doc?.querySelector?.('script[type="module"][src*="/assets/index-"]');
  if (!el) return '';
  try { return new URL(el.getAttribute('src'), doc.baseURI).pathname; } catch { return el.getAttribute('src') || ''; }
}

/** true si el index publicado nombra otro archivo principal (hay versión nueva). */
export function isNewVersion(current, published) {
  return Boolean(current && published && current !== published);
}

const VOLVER_MS = 2 * 60 * 1000;
const CADA_MS = 10 * 60 * 1000;

export function installVersionCheck({ win = globalThis.window, doc = globalThis.document } = {}) {
  const actual = currentMainScript(doc);
  if (!actual || !win?.fetch) return () => {}; // en desarrollo no hay /assets/index-*.js
  let ocultaDesde = 0;
  let avisado = false;
  let mirando = false;

  const avisar = () => {
    if (avisado) return;
    avisado = true;
    const box = doc.createElement('div');
    box.className = 'version-toast';
    box.setAttribute('role', 'status');
    const texto = doc.createElement('span');
    texto.textContent = 'Hay una versión nueva de la app.';
    const boton = doc.createElement('button');
    boton.type = 'button';
    boton.className = 'primary';
    boton.textContent = 'Actualizar';
    boton.addEventListener('click', () => win.location.reload());
    box.append(texto, boton);
    doc.body.append(box);
  };

  const mirar = async (volvio = false) => {
    if (mirando) return;
    mirando = true;
    try {
      const res = await win.fetch(`/index.html?v=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) return;
      const publicada = mainScriptOf(await res.text());
      if (!isNewVersion(actual, publicada)) return;
      if (volvio) win.location.reload();
      else avisar();
    } catch { /* sin conexión: se vuelve a mirar después */ } finally { mirando = false; }
  };

  const onVisible = () => {
    if (doc.visibilityState === 'hidden') { ocultaDesde = Date.now(); return; }
    const volvio = ocultaDesde && Date.now() - ocultaDesde >= VOLVER_MS;
    ocultaDesde = 0;
    mirar(Boolean(volvio));
  };
  doc.addEventListener('visibilitychange', onVisible);
  const timer = win.setInterval(() => { if (doc.visibilityState !== 'hidden') mirar(false); }, CADA_MS);
  return () => { doc.removeEventListener('visibilitychange', onVisible); win.clearInterval(timer); };
}
