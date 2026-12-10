import { useEffect, useMemo, useState } from "react";
import { PagedTable } from "./Pager.jsx";
import { adminFetch } from "./admin-api.mjs";
import { arToday, sumarDias } from "./cobros-logic.mjs";
import { pagosParaHistorial } from "./cobros-data.mjs";
import { AJUSTE_MAX, clientesQueCoinciden, coincide, puntajeCliente, unirConApp } from "./historial-cobros.mjs";
import { clientBalances } from "./client-balances.mjs";
import { loadSaldos } from "./balances-data.js";
import { loadPagadas } from "./client-health-data.js";
import { loadClientesCompras } from "./contabilium-clients-data.js";
import { withoutDrafts } from "./contabilium-draft.mjs";
import { Aviso, SinBase, ars, bajarCsv, dia, useCobros, useLoad } from "./CobrosParts.jsx";

// Cobros → Historial de cobranzas (10/12, Felipe: «dejar de usar el diario: en la app el historial como en el diario,
// que se pueda filtrar, no que traiga las 8000 filas; busco cliente tal y aparece todo su historial»). Junta la planilla
// del diario de PoliRecibos (y lo que solo esté en el DIARIO real, que solo se lee) con los pagos cargados en la app.
// Puntaje del cliente 1 a 100 (Felipe 18:21): 60 % cómo paga (fecha de la factura contra la fecha del COBRO, no del
// recibo) + 40 % cuánto nos elige (antigüedad, compras del año, última compra) + ajuste a mano por el trato.

const COLORES = { rojo: "var(--color-danger-text)", amarillo: "var(--color-amber-text)", verde: "var(--color-success)", gris: "var(--color-text-gray)" };
const FONDOS = { rojo: "var(--color-danger-bg)", amarillo: "var(--color-amber-bg)", verde: "var(--color-success-bg)", gris: "var(--color-border-light)" };
const PERIODOS = [["30", "Último mes"], ["90", "Últimos 3 meses"], ["365", "Último año"], ["todo", "Todo"]];
const ESTADO_FILA = { bien: "✓", tarde: "⚠", vencida: "✗", "en-plazo": "·" };

export function Numerito({ p }) {
  return <span title={p.estado} style={{ display: "inline-block", minWidth: 34, textAlign: "center", padding: "1px 7px", borderRadius: 999, fontWeight: 700, fontSize: "var(--fs-xs)", background: FONDOS[p.color], color: COLORES[p.color] }}>{p.puntaje ?? "—"}</span>;
}

/** Comprobantes del cliente del último año (pagados y pendientes), para el detalle factura por factura. */
async function comprobantesDe(client, company, clienteId) {
  const { data, error } = await withoutDrafts(client.from("contabilium_comprobantes").select("company,id,numero,cliente_id,tipo,fecha,total,saldo,moneda,tc,synced_at,origen,asociado")
    .eq("company", company).eq("cliente_id", clienteId).gte("fecha", sumarDias(arToday(), -366))).order("fecha", { ascending: false }).limit(400);
  if (error) throw error;
  return data || [];
}

function Ajuste({ c, onSave }) {
  const [abierto, setAbierto] = useState(false);
  const [puntos, setPuntos] = useState(c.ajuste?.puntos || 0);
  const [nota, setNota] = useState(c.ajuste?.nota || "");
  const [busy, setBusy] = useState(false);
  if (!abierto) return <button type="button" className="secondary" onClick={() => setAbierto(true)}>{c.ajuste?.puntos || c.ajuste?.nota ? "Cambiar ajuste por el trato" : "Ajustar por el trato"}</button>;
  return (
    <form className="billing-filters" onSubmit={async (e) => { e.preventDefault(); setBusy(true); try { await onSave(c.key, puntos, nota); setAbierto(false); } finally { setBusy(false); } }}>
      <label className="small">Puntos (−{AJUSTE_MAX} a +{AJUSTE_MAX}) <input type="number" min={-AJUSTE_MAX} max={AJUSTE_MAX} step={5} value={puntos} onChange={(e) => setPuntos(Number(e.target.value) || 0)} style={{ width: 70 }} /></label>
      <input value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Por qué (ej. cliente fidelizado, se demora pero siempre paga)" maxLength={200} style={{ minWidth: 260 }} aria-label="Por qué" />
      <button type="submit" className="primary" disabled={busy}>Guardar</button>
      <button type="button" className="secondary" onClick={() => setAbierto(false)}>Cancelar</button>
    </form>
  );
}

function Tarjeta({ c, onSave }) {
  const p = c.puntaje;
  return (
    <article className="cobranza-panel" style={{ borderLeftColor: COLORES[p.color] }}>
      <div><Numerito p={p} /> <strong>{c.cliente}</strong> <span className="small muted">· {c.company} · {p.estado}</span></div>
      <p className="small" style={{ margin: 0 }}>{p.motivos.join(" ")}</p>
      <details>
        <summary className="small">Ver por qué, factura por factura</summary>
        {p.facturas.length > 0 && <ul className="small">{p.facturas.map((f) => <li key={f.texto}>{ESTADO_FILA[f.estado]} {f.texto}{f.puntos != null ? ` → ${f.puntos}/100` : ""}</li>)}</ul>}
        {p.fidelidad.length > 0 && <ul className="small">{p.fidelidad.map((f) => <li key={f.texto}>{f.texto}: {f.puntos} de {f.de}</li>)}</ul>}
        <p className="small muted">Cuenta: 60 % cómo paga (fecha de la factura contra la del cobro en el diario o la app; sin cobro, cuándo se hizo el recibo, marcado «aprox.») y 40 % cuánto nos elige. Plazo 30 días. Del 1 al 39 en riesgo, 40 a 59 atento, 60 a 79 bueno, 80 a 100 excelente.</p>
        {c.ajuste?.por && <p className="small muted">Ajuste cargado por {c.ajuste.por} el {dia(c.ajuste.at)}.</p>}
        <Ajuste c={c} onSave={onSave} />
      </details>
    </article>
  );
}

export function CobrosHistorial({ client }) {
  const { db } = useCobros(client);
  const [q, setQ] = useState("");
  const [buscado, setBuscado] = useState("");
  const [periodo, setPeriodo] = useState("90");
  const [cuenta, setCuenta] = useState("");
  const [res, setRes] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [busy, setBusy] = useState(false);
  const [ajustes, setAjustes] = useState({});
  const [detalle, setDetalle] = useState({});
  const hoy = arToday();
  const desde = periodo === "todo" ? "" : sumarDias(hoy, -Number(periodo));

  useEffect(() => {
    let vivo = true;
    (async () => { try { const r = await adminFetch({ action: "recibos", op: "puntaje-ajustes" }); const b = await r.json().catch(() => ({})); if (vivo && r.ok) setAjustes(b.ajustes || {}); } catch { /* sin ajustes */ } })();
    return () => { vivo = false; };
  }, []);

  // Contabilium: lo que nos deben (con notas de crédito y el corte ya aplicados), lo pagado del año y las compras.
  const cont = useLoad(async () => {
    const [saldoRows, pagadas, compras] = await Promise.all([loadSaldos(client), loadPagadas(client), loadClientesCompras(client).catch(() => [])]);
    const { clients } = clientBalances(saldoRows, { today: hoy });
    const base = new Map();
    const de = (key, cliente, company) => { if (!base.has(key)) base.set(key, { key, cliente, company, pendientes: [], pagadas: [], compras: null }); return base.get(key); };
    for (const row of compras) de(`${row.company}|${row.cliente_id}`, row.razon_social || "", row.company).compras = row;
    for (const c of clients) de(c.key, c.cliente, c.company).pendientes = c.items.filter((i) => i.sign > 0 && i.pendiente > 0).map((i) => ({ tipo: i.tipo, numero: i.numero, fecha: i.fecha, saldo: i.pendiente, moneda: i.currency === "USD" ? "USD" : "ARS" }));
    for (const row of pagadas) de(`${row.company}|${row.cliente_id}`, row.cliente || "", row.company).pagadas.push(row);
    return [...base.values()].filter((c) => c.cliente);
  }, "historial-puntaje", !!client);

  const conPuntaje = useMemo(() => (cont.data || []).map((c) => ({ ...c, ajuste: ajustes[c.key] || null, puntaje: puntajeCliente({ comprobantes: [...c.pagadas, ...c.pendientes], compras: c.compras, ajuste: ajustes[c.key], today: hoy }) })), [cont.data, ajustes, hoy]);

  const buscar = async (texto = q, refrescar = false) => {
    setBusy(true); setAviso(null); setBuscado(texto);
    try {
      const response = await adminFetch({ action: "recibos", op: "diario", modo: "historial", q: texto, desde, hasta: hoy, cuenta, refrescar });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || `el servidor respondió ${response.status}`);
      const errores = (body.fuentes || []).filter((f) => f.error);
      let pagos = [];
      try { pagos = db ? await pagosParaHistorial(db, desde, hoy) : []; } catch { pagos = []; }
      const deApp = pagos.filter((p) => coincide({ ...p, ref: p.referencia }, texto));
      const filas = unirConApp(body.filas || [], deApp);
      const soloApp = filas.filter((f) => f.origen === "app");
      setRes({ ...body, filas, soloApp: soloApp.length, total: (body.total || 0) + soloApp.reduce((s, f) => s + (Number(f.importe) || 0), 0), cantidad: (body.cantidad || 0) + soloApp.length });
      if (errores.length) setAviso({ texto: errores.map((f) => `${f.nombre}: ${f.error}`).join(" "), error: true });
    } catch (error) { setAviso({ texto: `No se pudo buscar: ${error?.message || error}`, error: true }); } finally { setBusy(false); }
  };
  // Al entrar muestra lo último del período (sin buscar nada), como abrir el diario abajo de todo.
  useEffect(() => { if (db) buscar(""); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [db, periodo, cuenta]);

  const coinciden = useMemo(() => (buscado ? clientesQueCoinciden(conPuntaje, buscado, 4) : []), [buscado, conPuntaje]);
  // Para las tarjetas: los comprobantes completos del cliente (con importe y dólar) y sus cobros del historial buscado.
  useEffect(() => {
    let vivo = true;
    for (const c of coinciden) {
      if (detalle[c.key]) continue;
      comprobantesDe(client, c.company, c.key.split("|")[1]).then((rows) => { if (vivo) setDetalle((d) => ({ ...d, [c.key]: rows })); }).catch(() => {});
    }
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coinciden, client]);
  const tarjetas = useMemo(() => coinciden.map((c) => {
    const rows = detalle[c.key];
    if (!rows) return c;
    const pagadasFull = rows.filter((r) => Math.abs(Number(r.saldo) || 0) <= 0.5);
    const cobros = (res?.filas || []).map((f) => ({ fecha: f.fecha, importe: Number(f.importe) || 0 }));
    return { ...c, puntaje: puntajeCliente({ comprobantes: [...pagadasFull, ...c.pendientes], cobros, compras: c.compras, ajuste: ajustes[c.key], today: hoy }) };
  }), [coinciden, detalle, res, ajustes, hoy]);
  const enRiesgo = useMemo(() => conPuntaje.filter((c) => c.puntaje.puntaje != null && c.puntaje.puntaje < 40 && c.pendientes.length).sort((a, b) => a.puntaje.puntaje - b.puntaje.puntaje), [conPuntaje]);

  const guardarAjuste = async (key, puntos, nota) => {
    const r = await adminFetch({ action: "recibos", op: "puntaje-ajuste", key, puntos, nota });
    const b = await r.json().catch(() => ({}));
    if (!r.ok) { setAviso({ texto: b.error || "No se pudo guardar el ajuste.", error: true }); return; }
    setAjustes(b.ajustes || {});
    setAviso({ texto: "Ajuste guardado." });
  };

  if (!db) return <SinBase />;
  const csv = () => bajarCsv(`historial-cobranzas${buscado ? `-${buscado.replace(/\W+/g, "-")}` : ""}.csv`, [["Fecha", "Cliente", "Forma", "Nº", "Cuenta", "Importe", "Recibo", "Origen"], ...(res?.filas || []).map((f) => [f.fecha, f.cliente, f.tipo, f.ref, f.cuenta, String(f.importe).replace(".", ","), f.recibo, f.origen === "app" ? "Solo en la app" : f.fuente === "real" ? "DIARIO real" : "Diario PoliRecibos"])]);
  return (
    <div className="recibos-bandeja">
      <p className="small muted">El historial de todos los cobros, como el diario: escribí el cliente, un importe o el Nº de operación o de cheque. Junta el diario de PoliRecibos con lo cargado en la app (lo que está solo en la app se marca). El DIARIO real solo se lee.</p>
      <form className="billing-filters" onSubmit={(e) => { e.preventDefault(); buscar(q); }}>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cliente, importe o Nº (ej. Saltapor, 874.672,50, 3410)" aria-label="Buscar en el historial" style={{ minWidth: 260 }} />
        <select value={periodo} onChange={(e) => setPeriodo(e.target.value)} aria-label="Período">{PERIODOS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <select value={cuenta} onChange={(e) => setCuenta(e.target.value)} aria-label="Cuenta"><option value="">Todas las cuentas</option>{(res?.cuentas || []).map((c) => <option key={c} value={c}>{c}</option>)}</select>
        <button type="submit" className="primary" disabled={busy}>{busy ? "Buscando…" : "Buscar"}</button>
        {buscado && <button type="button" className="secondary" onClick={() => { setQ(""); buscar(""); }}>Limpiar</button>}
        <button type="button" className="secondary" disabled={busy} onClick={() => buscar(buscado, true)}>Volver a leer el diario</button>
      </form>
      <Aviso aviso={aviso} />

      {tarjetas.length > 0 && <div className="content-stack">{tarjetas.map((c) => <Tarjeta key={c.key} c={c} onSave={guardarAjuste} />)}</div>}
      {!buscado && enRiesgo.length > 0 && (
        <details className="cobros-borrador">
          <summary>Clientes en riesgo (puntaje menor a 40 y con algo sin pagar): {enRiesgo.length}</summary>
          <PagedTable rows={enRiesgo} label="clientes" head={<tr><th scope="col">Puntaje</th><th scope="col">Cliente</th><th scope="col">Empresa</th><th scope="col">Por qué</th></tr>}
            renderRow={(c) => <tr key={c.key}><td data-label="Puntaje"><Numerito p={c.puntaje} /></td><td data-label="Cliente"><button type="button" className="danger-link" onClick={() => { setQ(c.cliente); buscar(c.cliente); }}>{c.cliente}</button></td><td data-label="Empresa" className="small">{c.company}</td><td data-label="Por qué" className="small">{c.puntaje.motivos.join(" ")}</td></tr>} />
        </details>
      )}

      {res && <>
        <p className="small"><strong>{res.cantidad}</strong> cobro(s) · total <strong>{ars(res.total)}</strong>{res.soloApp ? ` · ${res.soloApp} solo en la app (todavía no están en el diario)` : ""}{res.cantidad > res.filas.length ? ` · se muestran los ${res.filas.length} más nuevos: buscá más fino` : ""}</p>
        <PagedTable rows={res.filas} label="cobros" head={<tr><th scope="col">Fecha</th><th scope="col">Cliente</th><th scope="col">Forma</th><th scope="col">Nº</th><th scope="col">Cuenta</th><th scope="col" className="num">Importe</th><th scope="col">Recibo</th></tr>}
          renderRow={(f, i) => <tr key={`${f.origen}-${f.id || f.fuente}-${f.fila || i}`}><td data-label="Fecha">{dia(f.fecha)}</td><td data-label="Cliente">{f.cliente}{f.origen === "app" && <span className="cobranza-chip nivel-2" style={{ marginLeft: 6 }}>Solo en la app</span>}</td><td data-label="Forma" className="small">{f.tipo}</td><td data-label="Nº" className="small">{f.ref}</td><td data-label="Cuenta" className="small">{f.cuenta}</td><td data-label="Importe" className="num">{ars(f.importe)}</td><td data-label="Recibo" className="small">{f.recibo || (f.origen === "app" ? f.estado : "")}</td></tr>} />
        <div className="recibos-botones"><button type="button" className="secondary" onClick={csv}>Descargar CSV</button></div>
      </>}
      {cont.error && <p className="small muted">El puntaje de los clientes no se pudo calcular: {cont.error}</p>}
    </div>
  );
}
