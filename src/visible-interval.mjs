// 11/12 (Felipe pasó a Vercel Pro: «bajemos todo lo que haga gastar de más»): un refresco periódico que NO consulta con
// la pestaña escondida o el celular con la pantalla apagada. Al volver, si ya pasó el intervalo, consulta enseguida, así
// lo que se ve es igual que antes. Devuelve la función para cortarlo (para el return de un useEffect).
export function everyVisible(fn, ms, { doc = globalThis.document, now = () => Date.now() } = {}) {
  let last = now();
  const hidden = () => Boolean(doc) && doc.visibilityState === 'hidden';
  const run = () => { last = now(); try { fn(); } catch { /* lo maneja quien llama */ } };
  const timer = setInterval(() => { if (!hidden()) run(); }, ms);
  const onVisible = () => { if (!hidden() && now() - last >= ms) run(); };
  doc?.addEventListener?.('visibilitychange', onVisible);
  return () => { clearInterval(timer); doc?.removeEventListener?.('visibilitychange', onVisible); };
}
