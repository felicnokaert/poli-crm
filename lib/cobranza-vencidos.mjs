// Clientes con facturas de más de 30 días (05/12, Felipe: «la factura se abona entre 15 y 30 días; si no, la mercadería
// no sale salvo autorización del comercial, gerencia o David»). El servidor arma la lista con la MISMA cuenta de saldos
// que Facturación y Deudores (clientBalances: corte al 01/01/2026, notas de crédito aplicadas, sin Mercado Libre) y la
// guarda en crm_system_status key «cobranza-vencidos». La vista cobranza_frenos (migración 20261205_cobranza_bloqueo_despacho)
// la suma a los frenos por reclamo y saca a los que tienen prórroga o salida autorizada vigente. Entregas, Mostrador y
// los presupuestos SOLO AVISAN: nada se bloquea solo. Se refresca con las alertas (cada hora y en el cron de las 08:45).
import { clientBalances } from '../src/client-balances.mjs';
import { vencidosDespacho } from '../src/cobranza-reclamos.mjs';
import { loadCuits, loadSaldoRows } from './aviso-deudas.mjs';

export const VENCIDOS_KEY = 'cobranza-vencidos';
const MAX = 2000;

export async function refreshCobranzaVencidos(store, now = Date.now()) {
  const today = new Date(now - 3 * 3600000).toISOString().slice(0, 10); // día argentino
  const rows = await loadSaldoRows(store);
  const { clients } = clientBalances(rows, { today });
  const owing = clients.filter((client) => client.owes);
  const cuits = await loadCuits(store, owing).catch(() => new Map());
  const list = vencidosDespacho(owing, { cuits }).slice(0, MAX);
  await store.upsert('crm_system_status', [{
    key: VENCIDOS_KEY, ok: true, last_run_at: new Date(now).toISOString(),
    detail: { at: new Date(now).toISOString(), today, plazo: 30, clientes: list },
  }]);
  return { clientes: list.length };
}
