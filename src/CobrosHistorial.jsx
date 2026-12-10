import { useEffect, useMemo, useState } from "react";
import { PagedTable } from "./Pager.jsx";
import { adminFetch } from "./admin-api.mjs";
import { arToday, sumarDias } from "./cobros-logic.mjs";
import { pagosParaHistorial } from "./cobros-data.mjs";
import { buscarHistorial, clientesQueCoinciden, coincide, PLAZO_DIAS, puntajePago, unirConApp } from "./historial-cobros.mjs";
import { clientBalances } from "./client-balances.mjs";
import { clienteKey, diasDePago } from "./caja-proyeccion.mjs";
import { loadSaldos } from "./balances-data.js";
import { loadPagadas } from "./client-health-data.js";
import { Aviso, SinBase, ars, bajarCsv, dia, useCobros, useLoad } from "./CobrosParts.jsx";

// Cobros → Historial de cobranzas (10/12, Felipe: «dejar de usar el diario: en la app el historial como en el diario,
// que se pueda filtrar, no que traiga las 8000 filas; busco cliente tal y aparece todo su historial, como una planilla
// simple» + «un puntaje de qué tan cumplidor es el cliente con nosotros: Saltapor, se le facturó hace 34 días, ya está
// en rojo»). Junta la planilla del diario de PoliRecibos (y lo que solo esté en el DIARIO real, que solo se lee) con los
// pagos cargados en la app. El puntaje sale de lo que nos deben en Contabilium y de cuánto suele tardar en pagar.

const COLORES = { rojo: "var(--color-danger-text)", amarillo: "var(--color-amber-text)", verde: "var(--color-success)", gris: "var(--color-text-gray)" };
const PERIODOS = [["30", "Último mes"], ["90", "Últimos 3 meses"], ["365", "Último año"], ["todo", "Todo"]];

function Puntaje({ p, nombre, empresa }) {
  return (
    <article className="metric-card" style={{ borderLeft: `6px solid ${COLORES[p.color]}` }}>
      <span>{nombre}{empresa ? ` · ${empresa}` : ""}</span>
      <strong style={{ color: COLORES[p.color] }}>{p.estado}{p.puntaje != null ? ` · ${p.puntaje}/100` : ""}</strong>
      {p.motivos.map((m) => <small key={m} style={{ display: "block" }}>{m}</small>)}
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
  const hoy = arToday();
  const desde = periodo === "todo" ? "" : sumarDias(hoy, -Number(periodo));

  // Contabilium: lo que nos deben y cuánto suele tardar cada cliente (para el puntaje). Se lee una vez.
  const cont = useLoad(async () => {
    const [saldoRows, pagadas] = await Promise.all([loadSaldos(client), loadPagadas(client)]);
    const { clients } = clientBalances(saldoRows, { today: hoy });
    const habitos = diasDePago(pagadas).porCliente;
    const porKey = new Map();
    for (const c of clients) porKey.set(c.key, { key: c.key, cliente: c.cliente, company: c.company, deudas: c.items.filter((i) => i.sign > 0) });
    for (const row of pagadas) { const key = clienteKey(row); if (!porKey.has(key)) porKey.set(key, { key, cliente: row.cliente || "", company: row.company, deudas: [] }); }
    const lista = [...porKey.values()].map((c) => ({ ...c, puntaje: puntajePago({ deudas: c.deudas, habito: habitos.get(c.key) || null, today: hoy }) }));
    return lista;
  }, "historial-puntaje", !!client);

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

  const coinciden = useMemo(() => (buscado && cont.data ? clientesQueCoinciden(cont.data, buscado, 4) : []), [buscado, cont.data]);
  const atrasados = useMemo(() => (cont.data || []).filter((c) => c.puntaje.color === "rojo" && c.puntaje.peor).sort((a, b) => b.puntaje.peor.dias - a.puntaje.peor.dias), [cont.data]);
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

      {coinciden.length > 0 && <div className="metric-grid">{coinciden.map((c) => <Puntaje key={c.key} p={c.puntaje} nombre={c.cliente} empresa={c.company} />)}</div>}
      {!buscado && atrasados.length > 0 && (
        <details className="cobros-borrador">
          <summary>Clientes en rojo: {atrasados.length} con algo sin pagar hace más de {PLAZO_DIAS} días</summary>
          <PagedTable rows={atrasados} label="clientes" head={<tr><th scope="col">Cliente</th><th scope="col">Empresa</th><th scope="col" className="num">Días</th><th scope="col">Por qué</th></tr>}
            renderRow={(c) => <tr key={c.key}><td data-label="Cliente"><button type="button" className="danger-link" onClick={() => { setQ(c.cliente); buscar(c.cliente); }}>{c.cliente}</button></td><td data-label="Empresa" className="small">{c.company}</td><td data-label="Días" className="num">{c.puntaje.peor.dias}</td><td data-label="Por qué" className="small">{c.puntaje.motivos.join(" ")}</td></tr>} />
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
