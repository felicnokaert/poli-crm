// Casilla de la EMPRESA (03/12, Felipe): los mails automáticos de Grupo Poliplast (recibos, estado de cuenta, avisos de
// pedidos de Shopify) salen desde info@grupopoliplast.com.ar. Es una «cuenta compartida» que solo un administrador conecta
// (Felipe la autoriza una vez en la pantalla de Google con la clave de info@); queda en gmail_accounts como cualquier otra.
// Si no está conectada, NO se manda y se avisa (5/12: ya no cae en la casilla de Felipe ni de nadie).
// Los mails comerciales de cada vendedor (Bandeja de salida) siguen saliendo de su propia casilla: esto no los toca.

export const COMPANY_MAILBOX = 'info@grupopoliplast.com.ar';
export const companyMailbox = (environment = process.env) => String(environment.COMPANY_MAIL_FROM || COMPANY_MAILBOX).trim().toLowerCase();

const accountOf = async (store, email) => {
  if (!email) return null;
  try {
    const [row] = await store.select(`gmail_accounts?select=email,refresh_token,paused&email=eq.${encodeURIComponent(email)}`);
    return row?.refresh_token ? row : null;
  } catch { return null; }
};

/**
 * Desde qué casilla sale un mail automático: primero la de la empresa; si no está conectada (o está en pausa), la de respaldo.
 * Devuelve { account, from, empresa: bool, aviso } o { account: null, aviso } si no hay ninguna.
 */
export async function senderFor(store, { fallback = '', environment = process.env } = {}) {
  const empresa = companyMailbox(environment);
  const principal = await accountOf(store, empresa);
  if (principal && !principal.paused) return { account: principal, from: empresa, empresa: true, aviso: '' };
  // 5/12 (Felipe: «que info mande todos los mails; Felipe ya no manda ninguno»): sin respaldo. Solo se usa otra casilla
  // si se carga COMPANY_MAIL_FALLBACK=1 en Vercel (emergencia).
  const respaldo = environment.COMPANY_MAIL_FALLBACK === '1' ? String(fallback || '').trim().toLowerCase() : '';
  const otra = respaldo && respaldo !== empresa ? await accountOf(store, respaldo) : null;
  const motivo = principal?.paused ? `${empresa} está en pausa` : `${empresa} todavía no está conectada`;
  if (otra) return { account: otra, from: respaldo, empresa: false, aviso: `Salió desde ${respaldo} porque ${motivo}.` };
  return { account: null, from: '', empresa: false, aviso: `No hay casilla para mandarlo: ${motivo}${respaldo ? ` y ${respaldo} no tiene Gmail conectado` : ''}.` };
}
