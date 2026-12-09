// Tesorería → «Proyección de caja a 13 semanas» en el servidor (07/12). Lee con la clave del servidor (SOLO lectura de
// cajas, cheques, órdenes de compra, compromisos, gastos y la copia de Contabilium) y arma los movimientos esperados con
// la lógica pura de src/caja-proyeccion.mjs. La única escritura es la foto semanal (crm_system_status
// 'caja-proyeccion-historial', últimas 26): la guarda un ADMINISTRADOR al abrir la pantalla, como mucho una por semana.
// action 'caja-proyeccion' (op read): administradores y Gerencia, igual que «Qué hacer con la plata».
import { db } from './mercadolibre.mjs';
import { serviceHeaders } from './corporate-auth.mjs';
import { scopeFor } from './assistant-scope.mjs';
import { arToday } from '../src/ar-date.mjs';
import { vistaCajas } from '../src/recibos-direct.mjs';
import { GRUPOS, grupoDe } from '../src/tesoreria.mjs';
import { clientBalances } from '../src/client-balances.mjs';
import { disponibleDe, readCompromisos } from './tesoreria-inversiones.mjs';
import { sueldosParaCaja } from './rrhh-sueldos.mjs';
import {
  OPCIONES_BASE, PROYECCION_KEY, SEMANAS, addDays, categoriasCubiertas, diasDePago, entradasDeClientes, eventosCheques,
  eventosDiferidos, eventosManuales, eventosOrdenes, fotoDe, lunes, proyectarCaja, ritmoGastos, ritmoVentas, sumarFoto,
} from '../src/caja-proyeccion.mjs';

const plain = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

const PAGE = 1000;

async function recibos(environment, http, path) {
  const response = await http(`${environment.SUPABASE_URL}/rest/v1/${path}`, { headers: serviceHeaders(environment, { 'Accept-Profile': 'recibos' }) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

/** Lee todas las páginas (PostgREST corta en 1000). `path` tiene que traer su propio order para que las páginas no se pisen. */
export async function readAll(store, path, { max = 20000 } = {}) {
  const out = [];
  for (let offset = 0; offset < max; offset += PAGE) {
    const rows = await store.select(`${path}&limit=${PAGE}&offset=${offset}`);
    out.push(...(rows || []));
    if (!rows || rows.length < PAGE) break;
  }
  return out;
}

export async function readHistorial(store) {
  const rows = await store.select(`crm_system_status?select=detail&key=eq.${PROYECCION_KEY}`).catch(() => []);
  const list = rows?.[0]?.detail?.semanas;
  return Array.isArray(list) ? list : [];
}

const SALDO_COLS = 'company,id,numero,cliente_id,cliente,tipo,fecha,total,saldo,moneda,tc,synced_at,asociado,vendedor,origen';

/** Todo lo que necesita la proyección. Cada lectura es tolerante: si falla, queda en `errores` y se sigue sin eso. */
export async function loadProyeccion(store, environment = process.env, http = fetch, { today = arToday() } = {}) {
  const errores = [];
  const soft = async (nombre, fn) => { try { return await fn(); } catch (error) { errores.push(`${nombre}: ${String(error?.message || error).slice(0, 120)}`); return null; } };
  const hasta = addDays(lunes(today), SEMANAS * 7 - 1);
  const [cajas, saldos, unidades, movs, cheques, ordenes, manuales, deudas, pagadas, ventas, gastos, historial, sueldos] = await Promise.all([
    soft('cajas', () => recibos(environment, http, 'cajas?select=id,nombre,tipo,moneda,unidad_id,saldo_inicial,activa&activa=eq.true')),
    soft('saldos de cajas', () => recibos(environment, http, 'saldos_cajas?select=caja_id,saldo,movimientos,ultimo_movimiento')),
    soft('unidades', () => recibos(environment, http, 'unidades_negocio?select=id,codigo')),
    soft('pagos diferidos', () => recibos(environment, http, `movimientos_caja?select=caja_id,fecha,importe,concepto,contraparte,descripcion&fecha=gt.${today}&fecha=lte.${hasta}&importe=lt.0&limit=1000`)),
    soft('cheques', () => recibos(environment, http, 'cheques?select=id,nro,banco,fecha_pago,importe,estado,librador_nombre,pago:pagos(cliente_texto,cliente:clientes(razon_social))&estado=eq.en_cartera&limit=1000')),
    soft('órdenes de compra', () => store.select('purchase_orders?select=id,number,supplier,status,paid,is_test,eta,ordered_at,currency&paid=eq.false&status=in.(pedida,en_camino,recibida_parcial,recibida)&limit=500')),
    soft('compromisos', () => readCompromisos(store)),
    soft('saldos de clientes', () => readAll(store, `contabilium_comprobantes?select=${SALDO_COLS}&or=(saldo.gt.0.5,saldo.lt.-0.5)&order=company,id`)),
    soft('historia de cobros', () => readAll(store, `contabilium_comprobantes?select=company,cliente_id,cliente,tipo,numero,fecha,saldo,synced_at,origen&saldo=eq.0&fecha=gte.${addDays(today, -365)}&or=(tipo.like.FC*,tipo.like.COT*,tipo.like.ND*)&order=company,id`)),
    soft('ventas', () => readAll(store, `contabilium_comprobantes?select=company,tipo,numero,fecha,total,moneda,origen&fecha=gte.${addDays(today, -56)}&fecha=lt.${today}&order=company,id`)),
    soft('gastos', () => store.select(`gastos?select=fecha,moneda,total,anulado,categoria,caja&fecha=gte.${addDays(today, -84)}&limit=5000`)),
    readHistorial(store),
    soft('sueldos', () => sueldosParaCaja(store, http, { today, hasta })),
  ]);

  const vista = cajas ? vistaCajas(cajas, saldos || [], unidades || []).cajas : [];
  const { disponible } = disponibleDe(vista);
  const propios = new Set(GRUPOS.filter((g) => g.propio).map((g) => g.id));
  const cajasPropias = vista.filter((caja) => propios.has(grupoDe(caja)));
  const monedaDe = new Map(cajasPropias.map((caja) => [caja.id, caja.moneda]));
  // 07/12: cada caja con su grupo, para ver la proyección por caja (los gastos traen el NOMBRE de la caja).
  const grupoDeCaja = new Map(cajasPropias.map((caja) => [caja.id, grupoDe(caja)]));
  const grupoDeNombre = new Map(cajasPropias.map((caja) => [plain(caja.nombre), grupoDe(caja)]));
  const saldoPorGrupo = {};
  for (const caja of cajasPropias) {
    const g = grupoDe(caja);
    saldoPorGrupo[g] = saldoPorGrupo[g] || { ARS: 0, USD: 0 };
    if (caja.saldo != null) saldoPorGrupo[g][caja.moneda === 'USD' ? 'USD' : 'ARS'] = r2(saldoPorGrupo[g][caja.moneda === 'USD' ? 'USD' : 'ARS'] + Number(caja.saldo));
  }

  const ids = (ordenes || []).map((row) => row.id).filter(Boolean);
  const items = ids.length ? (await soft('renglones de órdenes', () => store.select(`purchase_order_items?select=order_id,quantity,unit_cost&order_id=in.(${ids.slice(0, 300).join(',')})`))) || [] : [];
  const dias = diasDePago(pagadas || []);
  const clientes = deudas ? entradasDeClientes(clientBalances(deudas, { today }).clients, dias, today) : { eventos: [], atrasado: { ARS: 0, USD: 0 } };
  const ocs = eventosOrdenes(ordenes || [], items, today);
  // Sueldos calculados por RRHH (solo totales por empresa). Si hay, no se cuentan los compromisos de tipo «Sueldos» ni
  // los gastos de la categoría sueldos: serían la misma plata dos veces.
  const sueldosAuto = Boolean(sueldos?.eventos?.length);
  const excluirTipos = new Set(sueldosAuto ? ['sueldos'] : []);
  const cubiertas = categoriasCubiertas(manuales?.items || [], { sueldosAuto });
  const manualesSueldos = sueldosAuto ? (manuales?.items || []).filter((c) => c.tipo === 'sueldos').length : 0;
  const eventos = [
    ...eventosCheques(cheques || [], today),
    ...clientes.eventos,
    ...eventosDiferidos(movs || [], monedaDe, today, grupoDeCaja),
    ...ocs.eventos,
    ...eventosManuales(manuales?.items || [], today, hasta, { grupoDeCaja, excluirTipos }),
    ...(sueldos?.eventos || []),
  ];
  const avisos = [];
  if (ocs.sinCosto) avisos.push(`${ocs.sinCosto === 1 ? '1 orden de compra sin pagar no tiene' : `${ocs.sinCosto} órdenes de compra sin pagar no tienen`} costo cargado: no se pudo sumar.`);
  if (!manuales?.items?.length) avisos.push('No hay compromisos cargados a mano (impuestos, cuotas de crédito, alquiler): la app no los ve. Cargalos en «Qué hacer con la plata» → «Compromisos que la app no ve».');
  if (manualesSueldos) avisos.push(`${manualesSueldos === 1 ? 'Hay 1 compromiso' : `Hay ${manualesSueldos} compromisos`} de tipo «Sueldos» cargado a mano: no se cuenta porque los sueldos ya los calcula RRHH.`);
  const gastosSemana = ritmoGastos(gastos || [], today, 84, { grupoDeNombre, excluir: cubiertas });
  if (gastos && !gastosSemana.cantidad && !gastosSemana.excluidos.length) avisos.push('No hay gastos cargados en las últimas 12 semanas: «Gastos habituales» suma 0.');
  return {
    today, saldoInicial: cajas ? disponible : null, eventos,
    ventasSemana: ventas ? ritmoVentas(ventas, today) : { ARS: 0, USD: 0 },
    gastosSemana: gastosSemana.lineas,
    gastosTotal: { ARS: gastosSemana.ARS, USD: gastosSemana.USD },
    gastosExcluidos: gastosSemana.excluidos,
    saldoPorGrupo,
    sueldos: sueldos?.resumen || null,
    demoraVentas: dias.global || 30,
    dias: { conHistoria: dias.conHistoria, observaciones: dias.observaciones, exactas: dias.exactas, global: dias.global },
    atrasado: clientes.atrasado,
    manualesAt: manuales?.at || '',
    avisos, historial, errores: [...new Set(errores)],
  };
}

// action 'caja-proyeccion': op read (administradores y Gerencia). Si lo abre un administrador y todavía no hay foto de
// esta semana, guarda la del escenario base (sin ventas futuras, con gastos, sin lo dudoso).
export async function cajaProyeccionAdmin(request, environment = process.env, http = fetch, { authenticate, isAdmin, scope = scopeFor } = {}) {
  const caller = await authenticate(request, environment, http);
  if (!caller?.id) return { status: 401, body: { error: 'Sesión no autorizada.' } };
  const mail = String(caller.email || '').toLowerCase();
  const admin = Boolean(isAdmin?.(mail));
  const who = admin ? { role: 'admin' } : await scope(mail, environment, http);
  if (!admin && who?.role !== 'gerencia') return { status: 403, body: { error: 'Solo administradores y Gerencia.' } };
  const op = request.body?.op || 'read';
  if (op !== 'read') return { status: 400, body: { error: 'Operación desconocida.' } };
  const store = db(environment, http);
  const today = arToday();
  const data = await loadProyeccion(store, environment, http, { today });
  let guardada = false;
  if (admin && data.saldoInicial) {
    const nuevo = sumarFoto(data.historial, fotoDe(proyectarCaja(data, OPCIONES_BASE), today));
    if (nuevo) {
      try {
        await store.upsert('crm_system_status', [{ key: PROYECCION_KEY, ok: true, last_run_at: new Date().toISOString(), detail: { semanas: nuevo, by: mail } }]);
        data.historial = nuevo; guardada = true;
      } catch (error) { data.errores.push(`foto semanal: ${String(error?.message || error).slice(0, 120)}`); }
    }
  }
  return { status: 200, body: { ok: true, ...data, guardada, canSave: admin } };
}
