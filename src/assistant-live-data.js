// Lectores de Poli en vivo (6/12). Cada uno lee POCO (tope de filas) con la sesión de quien pregunta (la RLS decide) y
// devuelve { module, text } listo para el contexto, o null si no pudo. El tiempo límite (3 s) lo pone loadLiveParts
// (src/assistant-live.mjs). Las lecturas de saldos, ventas y nombres reusan las mismas funciones (y la misma memoria de
// 5-10 min) que Deudores, Mis ventas y Gerencia, así el número es el mismo que ve en la pantalla.
// Regla del repo: try/await con Supabase, nunca .catch() sobre la consulta.
import {
  LIVE_MODULES, chequesText, weekEnd, cobrosText, deudoresText, entregasText, etiquetasText, preguntasText, presupuestosText, ventasText,
} from "./assistant-live.mjs";
import { arToday } from "./ar-date.mjs";

const rows = async (query) => {
  const { data, error } = await query;
  if (error) throw new Error(error.message || "lectura");
  return data || [];
};

const OPEN_QUOTES = ["borrador", "enviada", "aceptada"];
const PENDIENTES_COBRO = ["recibido", "extraido", "sugerido"];
const ENTREGAS_PENDIENTES = ["cargado", "impreso", "bloqueado", "incidencia"];

/**
 * access = { email, fullName, userId, role, allows }. Devuelve los lectores para loadLiveParts.
 * deps permite cambiar las piezas en pruebas (conteo, etiquetasCrm).
 */
export function liveReaders(supabase, access = {}, deps = {}) {
  const today = () => arToday();
  return {
    async cheques() {
      const db = supabase.schema("recibos");
      const data = await rows(db.from("cheques")
        .select("importe,fecha_pago,es_electronico,banco,librador_nombre,pago:pagos!inner(estado,moneda,cliente_texto,cliente:clientes(razon_social))")
        .eq("estado", "en_cartera").neq("pago.estado", "descartado").lte("fecha_pago", weekEnd(today()))
        .order("fecha_pago", { ascending: true }).limit(300));
      const list = data.map((row) => ({ ...row, moneda: row.pago?.moneda === "USD" ? "USD" : "ARS" }));
      return { module: LIVE_MODULES.cheques, text: chequesText(list, today()) };
    },

    async cobros() {
      const db = supabase.schema("recibos");
      const { data, error, count } = await db.from("pagos").select("created_at,importe,moneda,cliente_texto,tipo", { count: "exact" })
        .in("estado", PENDIENTES_COBRO).order("created_at", { ascending: true }).limit(3);
      if (error) throw new Error(error.message);
      return { module: LIVE_MODULES.cobros, text: cobrosText({ count: count ?? (data || []).length, oldest: data || [] }, today()) };
    },

    async entregas() {
      const { pedidosTrabados } = await import("./entregas-trabados.mjs");
      const hoy = today();
      const data = await rows(supabase.from("entregas_pedidos")
        .select("id,codigo,cliente,estado,estado_desde,fecha_despacho,deposito_salida")
        .in("estado", [...ENTREGAS_PENDIENTES, "despachado"]).order("estado_desde", { ascending: true }).limit(500));
      const pendientes = data.filter((p) => ENTREGAS_PENDIENTES.includes(p.estado));
      const porEstado = {};
      for (const p of pendientes) porEstado[p.estado] = (porEstado[p.estado] || 0) + 1;
      const despachadosHoy = data.filter((p) => p.estado === "despachado" && String(p.fecha_despacho || "").slice(0, 10) === hoy).length;
      return { module: LIVE_MODULES.entregas, text: entregasText({ pendientes: pendientes.length, porEstado, despachadosHoy, trabados: pedidosTrabados(data) }) };
    },

    async preguntas() {
      const [pending, names] = await Promise.all([
        rows(supabase.from("ml_questions_pending").select("seller_id,asked_at").eq("status", "pendiente").order("asked_at", { ascending: true }).limit(500)),
        rows(supabase.rpc("ml_account_names")).catch(() => []),
      ]);
      const nick = Object.fromEntries((names || []).map((row) => [String(row.seller_id), row.nickname]));
      return { module: LIVE_MODULES["preguntas-ml"], text: preguntasText(pending, nick) };
    },

    async presupuestos({ team = false } = {}) {
      let query = supabase.from("sales_quotes").select("quote_number,client_name,status,created_at,owner_id").in("status", OPEN_QUOTES)
        .order("created_at", { ascending: true }).limit(500);
      // Comercial: solo los suyos (la base ya lo limita; esto evita mezclar si tiene algo compartido).
      if (!team && access.userId) query = query.eq("owner_id", access.userId);
      const data = await rows(query);
      if (!team) return { module: LIVE_MODULES.own, text: presupuestosText(data, { today: today() }) };
      const { loadTeam } = await import("./opportunities-data.js");
      const people = await loadTeam(supabase);
      const names = Object.fromEntries(people.filter((p) => p.user_id).map((p) => [String(p.user_id), p.full_name || p.email]));
      return { module: LIVE_MODULES.team, text: presupuestosText(data, { today: today(), team: names }) };
    },

    async deudores({ team = false } = {}) {
      const [{ loadSaldos, loadSaldoCuits, loadSellerNames }, { clientBalances }, sb, { sellerDirectory }, { assignmentsMap }, { loadClientSellers }, { loadSellerConfig }] = await Promise.all([
        import("./seller-balances-data.js"), import("./client-balances.mjs"), import("./seller-balances.mjs"), import("./gerencia-model.mjs"),
        import("./gerencia-vendedores.mjs"), import("./gerencia-data.js"), import("./my-sales-data.js"),
      ]);
      const balances = clientBalances(await loadSaldos(supabase), { today: today() });
      if (team) {
        const { list, totals } = sb.sellerDebtors(balances.clients, null);
        return { module: LIVE_MODULES.deudoresTeam, text: deudoresText(list, { totals }) };
      }
      const owing = balances.clients.filter((client) => (client.items || []).some((item) => !item.credit && item.pendiente > 0 && !item.ml));
      const [info, conf, assigned, cuits] = await Promise.all([
        loadSellerNames(supabase), loadSellerConfig(supabase), loadClientSellers(supabase),
        owing.length ? loadSaldoCuits(supabase, owing).catch(() => new Map()) : new Map(),
      ]);
      const mine = sb.sellerIdsFor(access.email, { ...info, fullName: access.fullName || "" });
      if (!mine.size) return { module: LIVE_MODULES.own, text: "EN VIVO (Ventas → Deudores): tu cuenta todavía no está unida a un vendedor de Contabilium, así que no puedo separar tus deudores. Pedile a un administrador que cargue tu mail en Datos → Contabilium → Vendedores." };
      const directory = sellerDirectory({ names: info.names, emails: info.emails, overrides: conf.overrides });
      const clients = sb.withOwners(balances.clients, { directory, assignments: assignmentsMap(assigned.rows || []), cuits });
      const { list, totals } = sb.sellerDebtors(clients, mine);
      return { module: LIVE_MODULES.own, text: deudoresText(list, { mine: true, totals }) };
    },

    async ventas({ team = false } = {}) {
      const [{ defaultPick, resolvePeriod, sellerDirectory }, { assignmentsMap }, ms, { loadSellerConfig, loadVendedoresBoard }, { loadSellerNames }] = await Promise.all([
        import("./gerencia-model.mjs"), import("./gerencia-vendedores.mjs"), import("./my-sales.mjs"), import("./my-sales-data.js"), import("./gerencia-data.js"),
      ]);
      const period = resolvePeriod(defaultPick("mes", today(), 0), today());
      const [board, info, conf] = await Promise.all([loadVendedoresBoard(supabase, period), loadSellerNames(supabase), loadSellerConfig(supabase)]);
      const directory = sellerDirectory({ names: info.names, emails: info.emails, overrides: conf.overrides });
      const assignments = assignmentsMap(board.assignments?.rows || []);
      const parts = [];
      const myIds = ms.myIds(access.email, { ...info, fullName: access.fullName || "" });
      if (myIds.size) {
        const own = ms.salesOf(board.rows, { ids: myIds, directory, assignments });
        parts.push({ module: LIVE_MODULES.own, text: ventasText({ mine: { usd: own.usd, clientes: own.clients.length, top: own.clients[0] || null }, label: period.label ? `en ${period.label}` : "este mes" }) });
      }
      if (team) {
        const ranking = ms.sellerOptions(directory).map((option) => ({ name: option.name, usd: ms.salesOf(board.rows, { ids: option.ids, directory, assignments }).usd }))
          .sort((a, b) => b.usd - a.usd);
        parts.push({ module: LIVE_MODULES.team, text: ventasText({ ranking, label: period.label ? `en ${period.label}` : "este mes" }) });
      }
      return parts.length ? parts : null;
    },

    async etiquetas() {
      const { conteoDb } = deps.conteoDb ? { conteoDb: deps.conteoDb } : await import("./logistica/conteo-db.js");
      const cortesLib = await import("./logistica/tableroCortes.mjs");
      const db = conteoDb();
      const invoke = deps.etiquetasCrm || (async (body) => { const { data, error } = await db.functions.invoke("etiquetas-crm", { body }); if (error) throw new Error("etiquetas"); return data; });
      const [pending, cfg] = await Promise.all([invoke({ ruta: "pending" }), rows(db.from("etq_config").select("key,value").in("key", ["cortes", "despacho", "calendario"])).catch(() => [])]);
      if (!pending?.ok) return null;
      const reales = (pending.shipments || []).filter((s) => !s.full && !s.cancelled);
      const ids = reales.map((s) => String(s.id)).slice(0, 400);
      const hechos = new Set();
      if (ids.length) for (const row of await rows(db.from("etq_escaneos").select("envio").in("envio", ids).limit(1000))) hechos.add(String(row.envio));
      const c = Object.fromEntries(cfg.map((row) => [row.key, row.value]));
      return { module: LIVE_MODULES.etiquetas, text: etiquetasText(etiquetasPorCorte(reales.filter((s) => !hechos.has(String(s.id))), { cortes: c.cortes, despacho: c.despacho, calendario: c.calendario }, cortesLib)) };
    },
  };
}

/** Reparte los pendientes en los cortes de hoy según su hora de llegada (misma regla que el tablero de Etiquetas). */
export function etiquetasPorCorte(shipments = [], config = {}, lib, now = new Date()) {
  const horas = (Array.isArray(config.cortes) ? config.cortes : [8, 10, 12]).map(Number).filter((h) => h >= 0 && h <= 23).sort((a, b) => a - b);
  const despacho = lib.despachoDe(config.despacho);
  const dias = { calendario: config.calendario || {} };
  const hoy = lib.partesAR(now).fecha;
  const out = { total: shipments.length, cortes: horas.map((hora) => ({ hora, envios: 0, unidades: 0 })), ultimo: { envios: 0 }, atrasadas: 0, proximo: 0, cuentas: {}, sinCorteHoy: !lib.diaDeCorte(hoy, dias) };
  const ahora = lib.partesAR(now);
  const horaAhora = ahora.hora + ahora.min / 60;
  for (const s of shipments) {
    if (s.account) out.cuentas[s.account] = (out.cuentas[s.account] || 0) + 1;
    const t = Date.parse(s.date_created || "");
    if (!t) continue; // sin hora de llegada: solo cuenta en el total
    const { fecha, tramo } = lib.tramoDeLlegada(t, horas, despacho, dias);
    if (fecha < hoy) { out.atrasadas += 1; continue; }
    if (fecha > hoy) { out.proximo += 1; continue; }
    if (tramo === "ultimo") { out.ultimo.envios += 1; continue; }
    const corte = out.cortes[tramo];
    if (!corte) continue;
    if (corte.hora < horaAhora) { out.atrasadas += 1; continue; }
    corte.envios += 1;
    corte.unidades += (s.lines || []).reduce((sum, line) => sum + (Number(line.qty) || 0), 0);
  }
  return out;
}
