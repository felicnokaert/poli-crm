// 10/12: «Buscar los números de banco en Contabilium» (Cobros → Cuentas). SOLO LECTURA de Contabilium (GET) y del DIARIO
// real de Karen. Por empresa: toma los cobros por transferencia/depósito de los últimos días del diario, busca esos mismos
// recibos en Contabilium (Nº + importe) y anota con qué IdBanco se cargaron. Lo guarda en crm_system_status
// 'contabilium-bancos' (detail.empresas[EMPRESA]) para que la pantalla lo muestre. No escribe ninguna cuenta: el número lo
// pone una persona con «Usar este número».
import { baseRecibos } from './recibos-lector.mjs';
import { contabiliumSession } from './contabilium.mjs';
import { EMPRESA_CLAVES } from './cobros-diagnostico.mjs';
import { diarioFilas } from './recibos-diario.mjs';
import { db as dbFor } from './mercadolibre.mjs';
import { EMISORAS, TERCEROS, destinoDeFila, empresaDeFila, filasCandidatas, numeroRecibo, pruebasDeCobranza, sumarPrueba } from '../src/bancos-cb.mjs';

export const BANCOS_KEY = 'contabilium-bancos';
const PARALELO = 4;
const MAX_DETALLES = 60;
const MAX_PAGINAS = 4;

const sumarDias = (fecha, n) => new Date(Date.parse(`${fecha}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const montoCb = (v) => (typeof v === 'number' ? v : Number(String(v ?? '').replace(/\./g, '').replace(',', '.')) || 0);

async function enParalelo(lista, fn, { deadline, now }) {
  const out = new Array(lista.length);
  let i = 0;
  const worker = async () => { while (i < lista.length) { const k = i; i += 1; if (now() > deadline) continue; out[k] = await fn(lista[k]).catch(() => null); } };
  await Promise.all(Array.from({ length: PARALELO }, worker));
  return out;
}

/** Recibos de Contabilium de un día (sigue páginas mientras vengan llenas y con recibos nuevos). */
async function cobranzasDelDia(cb, fecha) {
  const out = []; const vistos = new Set();
  for (let page = 0; page < MAX_PAGINAS; page += 1) {
    const r = await cb.get(`/api/cobranzas/search?fechaDesde=${fecha}&fechaHasta=${fecha}&page=${page}&pageSize=50`);
    const items = (r?.Items || []).filter((x) => !vistos.has(x.ID));
    items.forEach((x) => { vistos.add(x.ID); out.push(x); });
    if (items.length < 50) break;
  }
  return out;
}

/** op 'bancos-cb': { empresa, dias } → busca y guarda; { leer: true } → lo último guardado. */
export async function bancosCbOp(request, environment = process.env, http = fetch, { now = Date.now } = {}) {
  const store = dbFor(environment, http);
  const leerGuardado = async () => { try { return (await store.select(`crm_system_status?key=eq.${BANCOS_KEY}&select=detail`))?.[0]?.detail || {}; } catch { return {}; } };
  const body = request.body || {};
  if (body.leer) return { status: 200, body: { ok: true, ...(await leerGuardado()) } };
  const empresa = String(body.empresa || '').toUpperCase();
  if (!EMISORAS.includes(empresa) || !EMPRESA_CLAVES[empresa]) return { status: 400, body: { error: 'Elegí POLIPLAST, POLIOCHO, BENOSILIO o FOAMFACTORY.' } };
  const dias = Math.min(Math.max(Number(body.dias) || 21, 3), 45);
  const started = now();
  const deadline = started + 45000;
  const hoy = new Date(started - 3 * 3600000).toISOString().slice(0, 10);
  const desde = sumarDias(hoy, -dias);

  const base = baseRecibos(environment, http);
  const [unidades, cuentas] = await Promise.all([base.get('unidades_negocio?select=id,codigo,tipo'), base.get('cuentas_bancarias?select=id,unidad_id,banco,moneda,alias,activa')]);
  const leido = await diarioFilas(['real'], environment, http);
  const fuente = leido.fuentes?.[0] || {};
  if (!fuente.filas?.length) return { status: 200, body: { ok: false, motivo: fuente.error || 'No pude leer el DIARIO.' } };
  const candidatas = filasCandidatas(fuente.filas, { desde }).filter((f) => { const e = empresaDeFila(f); return e === empresa || TERCEROS.includes(e); });
  const buscados = new Set(candidatas.map((f) => numeroRecibo(f.recibo)));

  let cb;
  try { cb = await contabiliumSession(EMPRESA_CLAVES[empresa], environment, http); } catch (error) { return { status: 200, body: { ok: false, motivo: `No pude entrar a Contabilium de ${empresa}: ${error?.message || error}` } }; }
  const fechas = []; for (let f = sumarDias(desde, -1); f <= hoy; f = sumarDias(f, 1)) fechas.push(f);
  const porDia = await enParalelo(fechas, (f) => cobranzasDelDia(cb, f), { deadline, now });
  const recibos = porDia.flat().filter(Boolean);
  // Mismo Nº de recibo que en el diario; el importe se compara forma de pago por forma de pago (pruebasDeCobranza).
  const coinciden = recibos.filter((r) => buscados.has(numeroRecibo(r.Numero))).slice(0, MAX_DETALLES);
  const detalles = await enParalelo(coinciden, (r) => cb.get(`/api/cobranzas/${Number(r.ID)}`), { deadline, now });

  const evidencias = {};
  let pruebas = 0;
  detalles.forEach((det, i) => {
    if (!det) return;
    const cob = { ...det, Numero: det.Numero ?? coinciden[i].Numero };
    for (const p of pruebasDeCobranza(cob, candidatas)) {
      const destino = destinoDeFila(p.fila, cuentas, unidades);
      if (!destino) continue;
      const key = destino.tipo === 'tercero' ? `tercero:${destino.tercero}@${empresa}` : destino.key;
      const ejemplo = `recibo ${numeroRecibo(cob.Numero)} · ${String(p.fila.cliente || '').slice(0, 30)} · ${p.fila.fecha} · $ ${Math.round(Number(p.fila.importe)).toLocaleString('es-AR')}`;
      sumarPrueba(evidencias, key, p.idBanco, ejemplo, p.conReferencia);
      pruebas += 1;
    }
  });

  const resultado = {
    at: new Date(now()).toISOString(), desde, hasta: hoy, dias,
    filasDiario: candidatas.length, recibosContabilium: recibos.length, coinciden: coinciden.length,
    consultados: detalles.filter(Boolean).length, pruebas, cortado: now() > deadline,
    montoRevisado: Math.round(coinciden.reduce((s, r) => s + montoCb(r.ImporteTotal), 0)),
    evidencias,
  };
  const previo = await leerGuardado();
  const detail = { at: resultado.at, empresas: { ...(previo.empresas || {}), [empresa]: resultado } };
  await store.upsert('crm_system_status', [{ key: BANCOS_KEY, ok: true, last_run_at: resultado.at, detail }]).catch(() => {});
  return { status: 200, body: { ok: true, empresa, ...resultado } };
}
