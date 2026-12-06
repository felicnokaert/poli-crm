import { Pager, usePaged } from "./Pager.jsx";
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Sparkles } from "lucide-react";
import { adminFetch } from "./admin-api.mjs";
import { leido } from "./recibos-bandeja.mjs";
import { agruparCobranzas, armarBorrador, arToday, parseMonto, primeroElegidas, puedeUnificar, sugerirFacturas, textoContabilium } from "./cobros-logic.mjs";
import { datosCobranza, deshacerCobranza, marcarReciboEmitido, pagosParaCobranza, unificarPagos } from "./cobros-data.mjs";
import { Aviso, Copiar, SinBase, TIPO_PAGO, ars, dia, plata, useCobros, useLoad, usd } from "./CobrosParts.jsx";
import { medioDePago } from "./cheque-format.mjs";

// Cobros → Cobranzas (03/12): de los pagos ya confirmados (llegaron al banco) se arma la cobranza para Contabilium.
// Igual que «Preparar cobranza» de PoliRecibos: facturas abiertas del cliente (copia comprobantes_cache), imputación con el
// TC BNA, recibo por el BRUTO (neto + retenciones) y cheques uno por uno. «Cargar en Contabilium» sigue APAGADO (la API de
// cobranza no está confirmada): se copia el borrador, se carga a mano y se marca «recibo emitido» con su número.

async function dolarHoy() {
  try {
    const response = await fetch("/api/dolar");
    const body = response.ok ? await response.json() : null;
    return Number(body?.rate) > 0 ? Number(body.rate) : null;
  } catch { return null; }
}

function textoDelPago(pagos) {
  return pagos.map((p) => {
    const d = leido(p);
    return [d.pagador, d.comentario, p.referencia, ...(d.facturas || []).map((f) => (typeof f === "string" ? f : `${f?.tipo || ""} ${f?.numero || ""}`))].filter(Boolean).join(" · ");
  }).join("\n");
}

function Armar({ db, grupo, user, onDone }) {
  const pagos = grupo.pagos;
  const primero = pagos[0];
  const datos = useLoad(() => datosCobranza(db, pagos), grupo.key);
  const [tc, setTc] = useState("");
  const [elegidas, setElegidas] = useState(null);
  const [motivo, setMotivo] = useState("");
  const [ia, setIa] = useState({ loading: false, texto: "" });
  const [nro, setNro] = useState("");
  const [aviso, setAviso] = useState(null);
  const [busy, setBusy] = useState(false);
  const d = datos.data;

  useEffect(() => {
    if (!d) return;
    let alive = true;
    (async () => {
      const valor = d.tc?.venta || (await dolarHoy());
      if (alive && valor && !tc) setTc(String(valor).replace(".", ","));
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d]);

  const tcNum = parseMonto(tc) || 0;
  const neto = pagos.reduce((s, p) => s + Number(p.moneda === "USD" ? (p.importe_ars ?? 0) : (p.importe ?? 0)), 0);
  const bruto = neto + (d?.retenciones || []).reduce((s, r) => s + Number(r.importe || 0), 0);

  // Lo que indicó el equipo en la bandeja (comprobantes_cb) o, si no, lo que sugiere el texto o el importe.
  useEffect(() => {
    if (!d || elegidas) return;
    const indicados = new Set(pagos.flatMap((p) => p.comprobantes_cb || []).map(Number));
    const porEquipo = d.facturas.filter((f) => indicados.has(Number(f.contabilium_id))).map((f) => f.id);
    if (porEquipo.length) { setElegidas(porEquipo); setMotivo("el equipo indicó esas facturas en la bandeja"); return; }
    const s = sugerirFacturas({ texto: textoDelPago(pagos), importeArs: bruto, tc: tcNum, facturas: d.facturas });
    setElegidas(s?.ids || d.facturas.map((f) => f.id));
    setMotivo(s ? s.motivo : "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d]);

  const facturasOrden = useMemo(() => (d ? primeroElegidas(d.facturas, elegidas || []) : []), [d, elegidas]);
  const borrador = useMemo(() => {
    if (!d) return null;
    return armarBorrador({
      empresa: primero.unidad?.codigo || "—",
      cliente: { razonSocial: primero.cliente?.razon_social || primero.cliente_texto || "—", cuit: primero.cliente?.cuit || null, idContabilium: d.idCb },
      puntoVenta: d.puntoVenta,
      pagos: pagos.map((p) => ({ id: p.id, tipo: p.tipo, fecha_operacion: p.fecha_operacion, importe: p.importe, importe_ars: p.importe_ars, moneda: p.moneda, referencia: p.referencia, cuenta: p.cuenta })),
      cheques: d.cheques, retenciones: d.retenciones,
      facturas: facturasOrden.filter((f) => (elegidas || []).includes(f.id)),
      tipoCambio: tcNum || null, hoy: arToday(),
    });
  }, [d, elegidas, facturasOrden, tcNum, pagos, primero]);

  const toggle = (id) => setElegidas((cur) => ((cur || []).includes(id) ? cur.filter((x) => x !== id) : [...(cur || []), id]));

  const preguntarIa = async () => {
    setIa({ loading: true, texto: "" });
    try {
      const response = await adminFetch({ action: "recibos", op: "sugerir-imputacion", texto: textoDelPago(pagos), importeArs: Math.round(bruto * 100) / 100, tc: tcNum, facturas: d.facturas.map((f) => ({ id: f.id, tipo: f.tipo, numero: f.numero, fecha: f.fecha, saldo: f.saldo, moneda: f.moneda })) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body.ok) throw new Error(body.error || `el servidor respondió ${response.status}`);
      if (body.ids?.length) { setElegidas(body.ids); setMotivo(`la IA: ${body.motivo || "propuesta"}`); }
      setIa({ loading: false, texto: body.ids?.length ? `La IA propone ${body.ids.length} factura(s): ${body.motivo || ""}` : `La IA no encontró una combinación clara. ${body.motivo || ""}` });
    } catch (error) {
      setIa({ loading: false, texto: `No se pudo preguntar a la IA: ${error?.message || error}` });
    }
  };

  const emitido = async () => {
    setBusy(true); setAviso(null);
    try {
      const r = await marcarReciboEmitido(db, { pagos, cobranzaId: grupo.cobranzaId, nro, importe: borrador?.totales.totalCobranza || bruto, tipoCambio: borrador?.tipoCambio || null, user });
      if (!r.ok) setAviso({ texto: r.aviso, error: true });
      else onDone(r.completado ? `${r.aviso} Lo ves en «Recibos emitidos».` : `Recibo ${nro} registrado. Lo ves en «Recibos emitidos» para subir el PDF y mandarlo.`);
    } catch (error) {
      setAviso({ texto: `No se pudo guardar: ${error?.message || error}`, error: true });
    } finally { setBusy(false); }
  };

  if (datos.loading) return <p className="muted">Buscando las facturas del cliente…</p>;
  if (datos.error) return <p className="recibos-error">No se pudo armar: {datos.error}</p>;
  if (!d.idCb) return <p className="quote-warn">No encuentro a {primero.cliente?.razon_social || "este cliente"} en la cuenta de Contabilium de {primero.unidad?.codigo}. Sincronizá los clientes o crealo en Contabilium; mientras tanto el cobro quedaría todo a cuenta.</p>;
  return (
    <div className="recibos-editor">
      <div className="recibos-campos">
        <label>Dólar BNA (venta)<input inputMode="decimal" value={tc} onChange={(e) => setTc(e.target.value)} placeholder="Ej. 1.450,00" /></label>
        <div className="recibos-ancho small muted">{d.tc ? `Guardado del ${dia(d.tc.fecha)}.` : "Sin TC guardado para esa fecha: se usa el de hoy."} Solo importa si hay facturas en dólares.</div>
      </div>
      {d.saldadas.length > 0 && <p className="quote-warn small"><AlertTriangle size={13} aria-hidden="true" /> El cliente tiene facturas recientes ya saldadas ({d.saldadas.map((f) => `${f.tipo} ${f.numero}`).join(", ")}): fijate que este pago no tenga recibo hecho.</p>}
      <fieldset className="recibos-cheques">
        <legend>Facturas abiertas en {primero.unidad?.codigo} ({d.facturas.length})</legend>
        {motivo && <p className="small muted">Elegidas: {motivo}.</p>}
        {d.facturas.length === 0 ? <p className="small">No tiene facturas con saldo: todo va como cobranza a cuenta.</p> : (
          <ul className="cobros-facturas">
            {facturasOrden.map((f) => (
              <li key={f.id}>
                <label><input type="checkbox" checked={(elegidas || []).includes(f.id)} onChange={() => toggle(f.id)} />
                  <span><b>{f.tipo} {f.numero}</b> <span className="muted small">· {dia(f.fecha)}{f.vencimiento ? ` · vence ${dia(f.vencimiento)}` : ""}</span></span>
                  <span className="num">{plata(f.saldo, f.moneda)}{f.moneda === "USD" && f.tipo_cambio ? <span className="muted small"> · TC {f.tipo_cambio}</span> : null}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
        {d.facturas.length > 0 && <div className="recibos-botones">
          <button type="button" className="secondary" onClick={preguntarIa} disabled={ia.loading}><Sparkles size={15} aria-hidden="true" /> {ia.loading ? "Preguntando…" : "Preguntarle a la IA"}</button>
          {ia.texto && <span className="small muted">{ia.texto}</span>}
        </div>}
        {d.notasCredito.length > 0 && <p className="small muted">Además tiene {d.notasCredito.length} nota(s) de crédito con saldo: en Contabilium se aplican dentro de la cobranza.</p>}
      </fieldset>
      {borrador && <>
        <div className="metric-grid">
          <article className="metric-card"><span>Cobrado</span><strong>{ars(borrador.totales.cobrado)}</strong><small>{pagos.length} pago{pagos.length > 1 ? "s" : ""}</small></article>
          <article className="metric-card"><span>Retenciones</span><strong>{ars(borrador.totales.retenciones)}</strong><small>{borrador.retenciones.map((r) => r.tipo).join(", ") || "sin retenciones"}</small></article>
          <article className="metric-card"><span>Recibo (bruto)</span><strong>{ars(borrador.totales.totalCobranza)}</strong><small>imputado {ars(borrador.totales.imputado)}</small></article>
          <article className="metric-card"><span>A cuenta</span><strong>{ars(borrador.totales.aCuenta)}</strong><small>lo que sobra</small></article>
        </div>
        {borrador.comprobantes.some((c) => c.moneda === "USD") && <p className="small">Dólares imputados: {usd(borrador.comprobantes.filter((c) => c.moneda === "USD").reduce((s, c) => s + c.importe, 0))} a TC {tc}.</p>}
        {borrador.ajuste?.corresponde && <p className="quote-warn small">Ajuste por TC (regla del DIARIO, más de 3 %): correspondería una {borrador.ajuste.tipo === "ND" ? "nota de débito" : "nota de crédito"} de {ars(Math.abs(borrador.ajuste.ajuste))} (neto {ars(borrador.ajuste.neto)} + IVA {ars(borrador.ajuste.iva)}). Para cheques largos usá «Diferencia de cambio».</p>}
        {borrador.avisos.map((a) => <p key={a} className="quote-warn small">{a}</p>)}
        <details className="cobros-borrador">
          <summary>Ver el borrador para Contabilium</summary>
          <pre>{textoContabilium(borrador)}</pre>
        </details>
        <div className="recibos-botones">
          <Copiar texto={textoContabilium(borrador)} label="Copiar para Contabilium" className="primary" />
          <button type="button" className="secondary" disabled title="La API de cobranzas de Contabilium todavía no está confirmada">Cargar en Contabilium (apagado)</button>
        </div>
        <div className="cobros-emitido">
          <label className="recibos-label" htmlFor={`nro-${grupo.key}`}>Ya lo cargué en Contabilium: número de recibo</label>
          <div className="recibos-botones">
            <input id={`nro-${grupo.key}`} value={nro} onChange={(e) => setNro(e.target.value)} placeholder="Ej. 0006-00001234" />
            <button type="button" className="primary" disabled={busy || !nro.trim()} onClick={emitido}>{busy ? "Guardando…" : "Marcar recibo emitido"}</button>
          </div>
        </div>
      </>}
      <Aviso aviso={aviso} />
    </div>
  );
}

/** Pago que no lleva recibo nuestro: empresa MASTIN/SERCOB (cargado así antes) o entró por la cuenta de SERCOB. */
export const sinRecibo = (p) => p?.unidad?.tipo === "tercero" || (Array.isArray(p?.cuenta) ? p.cuenta[0] : p?.cuenta)?.dueno?.codigo === "SERCOB";

export default function CobrosCobranzas({ client, irA }) {
  const { db, user } = useCobros(client);
  const lista = useLoad(() => pagosParaCobranza(db), "lista", !!db);
  const [abierta, setAbierta] = useState("");
  const [marcados, setMarcados] = useState([]);
  const [aviso, setAviso] = useState(null);
  const pagos = lista.data || [];
  // SERCOB cobra ventas sin factura (COT): no llevan recibo. Lo que entró por MASTIN sí (lo hace la empresa del cliente).
  const propios = pagos.filter((p) => !sinRecibo(p));
  const terceros = pagos.length - propios.length;
  const grupos = agruparCobranzas(propios);
  const gruposPaged = usePaged(grupos, 15, "grupos");
  if (!db) return <SinBase />;
  const elegidosPagos = propios.filter((p) => marcados.includes(p.id));
  const motivoNo = puedeUnificar(elegidosPagos);
  const unificar = async () => {
    setAviso(null);
    try { await unificarPagos(db, elegidosPagos, user); setMarcados([]); setAviso({ texto: "Pagos unificados en una cobranza (un solo recibo)." }); lista.reload(); } catch (error) { setAviso({ texto: `No se pudo unificar: ${error?.message || error}`, error: true }); }
  };
  const deshacer = async (g) => {
    try { await deshacerCobranza(db, g.cobranzaId, user); setAviso({ texto: "Cobranza separada: los pagos vuelven a estar sueltos." }); lista.reload(); } catch (error) { setAviso({ texto: `No se pudo: ${error?.message || error}`, error: true }); }
  };
  const listo = (texto) => { setAbierta(""); setAviso({ texto }); lista.reload(); };
  return (
    <div className="recibos-bandeja">
      <p className="muted small">Pagos ya confirmados que falta pasar a Contabilium. Elegí las facturas, copiá el borrador, cargalo en Contabilium y marcá el recibo con su número. {terceros ? `${terceros === 1 ? "1 pago entró" : `${terceros} pagos entraron`} por SERCOB o quedó con empresa MASTIN/SERCOB: está${terceros === 1 ? "" : "n"} en «MASTIN y SERCOB» (no lleva${terceros === 1 ? "" : "n"} recibo nuestro).` : ""}</p>
      <Aviso aviso={aviso} />
      {marcados.length > 0 && <div className="recibos-botones cobros-barra">
        <span className="small">{marcados.length} elegidos</span>
        <button type="button" className="primary" disabled={!!motivoNo} onClick={unificar}>Unificar en una cobranza</button>
        {motivoNo && <span className="small muted">{motivoNo}</span>}
        <button type="button" className="secondary" onClick={() => setMarcados([])}>Limpiar</button>
      </div>}
      {lista.loading && !lista.data ? <p className="muted">Cargando…</p>
        : lista.error ? <p className="recibos-error">No se pudo leer: {lista.error}</p>
          : grupos.length === 0 ? <p className="muted">No hay pagos confirmados esperando recibo. Cuando confirmes uno en «Por revisar», aparece acá.</p>
            : <div className="recibos-pagos">
              {gruposPaged.rows.map((g) => {
                const p = g.pagos[0];
                const open = abierta === g.key;
                return (
                  <article key={g.key} className={`recibos-pago${open ? " is-open" : ""}`}>
                    <header className="recibos-pago-head">
                      <div>
                        {!g.cobranzaId && <label className="cobros-check-hit"><input type="checkbox" className="cobros-check" aria-label="Elegir para unificar" checked={marcados.includes(p.id)} onChange={() => setMarcados((cur) => (cur.includes(p.id) ? cur.filter((x) => x !== p.id) : [...cur, p.id]))} /></label>}
                        <span className="recibos-importe">{ars(g.totalArs)}</span>
                        <span className="muted small"> · {dia(g.fecha)} · {g.pagos.length > 1 ? `${g.pagos.length} pagos unificados` : medioDePago(p) || TIPO_PAGO[p.tipo] || p.tipo}</span>
                      </div>
                      <div className="recibos-pago-chips">{p.unidad?.codigo && <span className="purchasing-chip">{p.unidad.codigo}</span>}{g.mezcla && <span className="purchasing-chip is-sin-stock">Clientes o empresas distintas</span>}</div>
                    </header>
                    <p className="recibos-pago-quien"><b>{p.cliente?.razon_social || p.cliente_texto || "Sin cliente"}</b>{p.cliente?.cuit && <span className="muted small"> · CUIT {p.cliente.cuit}</span>}</p>
                    {!open && <div className="recibos-botones">
                      {!(g.sinDatos || g.mezcla) && <button type="button" className="primary" onClick={() => { setAbierta(g.key); setAviso(null); }}>Armar cobranza</button>}
                      {g.cobranzaId && <button type="button" className="secondary" onClick={() => deshacer(g)}>Separar los pagos</button>}
                      {g.sinDatos && <span className="small muted cobros-falta">Para armar la cobranza falta el cliente o la empresa.{irA && <> <button type="button" className="link-button" onClick={() => irA("bandeja")}>Completar</button></>}</span>}
                      {!g.sinDatos && g.mezcla && <span className="small muted cobros-falta">Son de clientes o empresas distintas: separá los pagos para armar cada cobranza.</span>}
                    </div>}
                    {open && <>
                      <button type="button" className="secondary small recibos-ver" onClick={() => setAbierta("")}>Cerrar</button>
                      <Armar db={db} grupo={g} user={user} onDone={listo} />
                    </>}
                  </article>
                );
              })}
            </div>}
      {grupos.length > 0 && <Pager paged={gruposPaged} label="cobros para armar" />}
    </div>
  );
}
