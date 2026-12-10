// Vuelta de Mercado Libre después de autorizar: ML vuelve a https://poli-crm.vercel.app/?code=TG-...&state=ml-... (dirección
// registrada en la app de ML) y vercel.json la pasa a https://app.grupopoliplast.com.ar/ con el mismo code y state.
export function mlCallbackParams(search = globalThis.location?.search || '') {
  const params = new URLSearchParams(search);
  const code = params.get('code') || '';
  const state = params.get('state') || '';
  return code && state.startsWith('ml-') ? { code, state } : null;
}
