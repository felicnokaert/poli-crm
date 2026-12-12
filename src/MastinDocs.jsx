// 9/12 (Felipe): remito y «cuenta de venta y líquido producto» (LP) de MAS TIN armados en la app.
// - Remito: UNO por pedido de MAS TIN (es para el despacho), con la factura 0003 si ya está; las facturas 0003 que no
//   salieron de un pedido de la app también tienen su remito (una factura = un remito).
// - LP: Nicolás (o un comercial/administrador) elige de 1 a 5 clientes con facturas 0003 sin LP y la ve con el control
//   OK/DIF contra la factura, igual que la planilla de Juan Manuel.
// Los dos formularios vienen IMPRESOS por la imprenta: el PDF por defecto lleva solo los datos para imprimir encima
// (10/12: por defecto la copia fiel del documento real, con original y duplicado). El CAI ya no se sube como imagen: es un dato del talonario (Talonarios).
// Nunca escribe en Contabilium.
import { useCallback, useEffect, useMemo, useState } from "react";
import { adminFetch } from "./admin-api.mjs";
import { MASTIN_BUCKET } from "./mastin-remitos.mjs";
import { loadDivisas } from "./mastin-dolar.js";
import { LP_MAX_CLIENTES, armarLp, avisoNumero, estadoTalonario, facturasSinLp, listaRendicion, numerosUsados, pendientesDeRemito, proximoNumero, remitoDesdeFacturas, remitoDesdePedido, renglonesFactura, talonarioDe, textoSistemas } from "./mastin-docs.mjs";
import { fichaContabilium, insertarRemito, loadFacturasConItems, loadPedidos, loadRemitosHechos } from "./mastin-pedidos-data.js";
import { EnvioMastin, MailsMastin, MandarMastinOpcion, mandarDoc, useMailsMastin } from "./MastinMail.jsx";

const fechaCorta = (iso) => { const d = String(iso || "").slice(0, 10); return d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : ""; };
const hoyAR = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
const kg = (n) => `${Number(n || 0).toLocaleString("es-AR")} kg`;
const usd = (n) => (n == null ? "—" : `US$ ${Number(n).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const pesos = (n) => (n == null ? "—" : `$ ${Number(n).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const MODOS = [["completo", "Igual al documento real (hoja entera, original y duplicado)"], ["preimpreso", "Solo los datos, para un talonario ya impreso"]];

async function guardarDocs(body) {
  const response = await adminFetch({ action: "mastin", op: "docs-guardar", ...body });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "No se pudo guardar.");
  return data.docs;
}

function descargarBytes(bytes, nombre) {
  const blob = new Blob([bytes], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = nombre.replace(/[\\/:*?"<>|]+/g, " "); a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

async function logoBytes() {
  try { const r = await fetch("/poliplast-logo.png"); return r.ok ? { bytes: new Uint8Array(await r.arrayBuffer()), type: "png" } : null; } catch { return null; }
}

/** Aviso arriba de MAS TIN cuando el talonario o el CAI de remitos o LP está por terminarse o vencer. */
export function TalonarioAviso({ docs = {} }) {
  const hoy = hoyAR();
  const avisos = ["remito", "lp"].map((tipo) => estadoTalonario(talonarioDe(docs, tipo), hoy)).filter((e) => e.nivel !== "ok");
  if (!avisos.length) return null;
  const grave = avisos.some((e) => e.nivel === "alta" || e.nivel === "vencido");
  return <p className={grave ? "mtp-dif mtd-aviso" : "mtp-falta mtd-aviso"} role="status">{avisos.map((e) => e.texto).join(" ")}</p>;
}

/** Datos del talonario impreso (CAI, vencimiento, rango, último número y ajuste de impresión). Editan administradores. */
export function Talonarios({ docs = {}, esAdmin = false, onCambio }) {
  const [abierto, setAbierto] = useState(false);
  return (
    <details className="mtd-talonarios" open={abierto} onToggle={(e) => setAbierto(e.currentTarget.open)}>
      <summary>Talonarios y CAI</summary>
      <div className="mtd-cais">
        {["remito", "lp"].map((tipo) => <TalonarioForm key={tipo} tipo={tipo} docs={docs} esAdmin={esAdmin} onCambio={onCambio} />)}
        {abierto && <MailsMastin esAdmin={esAdmin} />}
      </div>
    </details>
  );
}

function TalonarioForm({ tipo, docs, esAdmin, onCambio }) {
  const t = talonarioDe(docs, tipo);
  const [form, setForm] = useState(() => ({ cai: t.cai, vence: t.vence, desde: t.desde, hasta: t.hasta, impreso: t.impreso || "", ultimo: t.ultimo || "", x: t.ajuste.x, y: t.ajuste.y, papelHasta: docs?.[tipo]?.papelHasta || "" }));
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const estado = estadoTalonario(t, hoyAR());
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const guardar = async () => {
    setBusy(true); setMsg("");
    try {
      onCambio?.(await guardarDocs({ tipo, talonario: { cai: form.cai, vence: form.vence, desde: form.desde, hasta: form.hasta, impreso: form.impreso, ultimo: form.ultimo, ajuste: { x: Number(form.x) || 0, y: Number(form.y) || 0 } } }));
      setMsg("Guardado.");
    } catch (failure) { setMsg(failure.message); } finally { setBusy(false); }
  };
  const guardarCorte = async () => {
    setBusy(true); setMsg("");
    try { onCambio?.(await guardarDocs({ tipo, papelHasta: form.papelHasta.trim() })); setMsg("Corte guardado."); } catch (failure) { setMsg(failure.message); } finally { setBusy(false); }
  };
  const titulo = tipo === "lp" ? "Cuenta de venta y líquido producto (LP · A cód. 60)" : "Remitos (R cód. 91)";
  return (
    <div className="mtd-cai">
      <p className="small"><strong>{titulo}</strong></p>
      <p className="muted small">CAI {t.cai || "—"} · vence {t.vence ? `${t.vence.slice(8, 10)}/${t.vence.slice(5, 7)}/${t.vence.slice(0, 4)}` : "—"} · del {t.desde} al {t.hasta} · último usado {t.ultimo || "sin cargar"}{estado.quedan != null ? ` · quedan ${estado.quedan}` : ""}</p>
      {estado.texto && <p className={estado.nivel === "media" ? "mtp-falta small" : "mtp-dif small"}>{estado.texto}</p>}
      {esAdmin ? (
        <div className="mtd-cai-form">
          <label>CAI<input inputMode="numeric" value={form.cai} onChange={set("cai")} maxLength={14} /></label>
          <label>Vence<input type="date" value={form.vence} onChange={set("vence")} /></label>
          <label>Desde<input value={form.desde} onChange={set("desde")} placeholder="0002-00001101" /></label>
          <label>Hasta<input value={form.hasta} onChange={set("hasta")} placeholder="0002-00001600" /></label>
          <label>Último número usado<input value={form.ultimo} onChange={set("ultimo")} placeholder="0002-00001460" /></label>
          <label>Fecha de impresión<input value={form.impreso} onChange={set("impreso")} placeholder="07/2026" /></label>
          <label>Correr a la derecha (mm)<input type="number" step="0.5" value={form.x} onChange={set("x")} /></label>
          <label>Correr hacia abajo (mm)<input type="number" step="0.5" value={form.y} onChange={set("y")} /></label>
          <button type="button" className="secondary" onClick={guardar} disabled={busy}>{busy ? "Guardando…" : "Guardar talonario"}</button>
          <label>Hecho en papel hasta la factura<input value={form.papelHasta} onChange={set("papelHasta")} placeholder="0003-00001877" /></label>
          <button type="button" className="secondary" onClick={guardarCorte} disabled={busy}>Guardar corte</button>
        </div>
      ) : <p className="muted small">Los datos del talonario los cambia un administrador.</p>}
      {t.papelHasta && <p className="muted small">Las facturas hasta la {t.papelHasta} ya tienen {tipo === "lp" ? "LP" : "remito"} hecho a mano: no aparecen para armar.</p>}
      {msg && <p className="muted small" role="status">{msg}</p>}
    </div>
  );
}

/**
 * 11/12 (Felipe): número del remito o LP editable por quien usa el módulo. Sugiere el mayor usado + 1 y avisa si ya se
 * usó, si está fuera del talonario o si saltea números. «¿Hicieron uno a mano?» guarda el último usado para que la app
 * siga correlativa desde ahí.
 */
function NumeroTalonario({ tipo, numero, onNumero, talonario, usados, onCambio }) {
  const [aMano, setAMano] = useState(false);
  const [ultimo, setUltimo] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const sugerido = proximoNumero(talonario, usados);
  const aviso = avisoNumero(numero, { usados, talonario, tipo });
  const que = tipo === "lp" ? "LP" : "remito";
  const guardarUltimo = async () => {
    const n = ultimo.trim();
    if (!/^\d{4}-\d{8}$/.test(n)) { setMsg("Poné el número como 0002-00001472."); return; }
    setBusy(true); setMsg("");
    try {
      const docs = await guardarDocs({ tipo, ultimoManual: n });
      onCambio?.(docs);
      const siguiente = proximoNumero(talonarioDe(docs, tipo), [...usados, n]);
      onNumero(siguiente);
      setMsg(`Listo: el último ${que} usado es el ${n}. Sigue el ${siguiente}.`); setAMano(false); setUltimo("");
    } catch (failure) { setMsg(failure.message); } finally { setBusy(false); }
  };
  return (
    <div className="mtd-numero">
      <label>Número<input value={numero} onChange={(e) => onNumero(e.target.value)} placeholder={sugerido} inputMode="numeric" aria-describedby={`mtd-num-${tipo}`} /></label>
      <p id={`mtd-num-${tipo}`} className={aviso ? (/ya se usó|no está en el talonario|Poné/.test(aviso) ? "mtp-dif small" : "mtp-falta small") : "muted small"}>
        {aviso || `Sigue del último usado${talonario.ultimo ? ` (${talonario.ultimo})` : ""}. Se puede cambiar.`}
        {numero !== sugerido && <> <button type="button" className="danger-link" onClick={() => onNumero(sugerido)}>Usar el {sugerido}</button></>}
      </p>
      {aMano ? (
        <div className="mtd-numero-mano">
          <label>Último {que} hecho a mano<input value={ultimo} onChange={(e) => setUltimo(e.target.value)} placeholder={talonario.ultimo || "0002-00001472"} inputMode="numeric" /></label>
          <button type="button" className="secondary" onClick={guardarUltimo} disabled={busy}>{busy ? "Guardando…" : "Guardar"}</button>
          <button type="button" className="ghost" onClick={() => setAMano(false)} disabled={busy}>Cancelar</button>
        </div>
      ) : <button type="button" className="ghost mtd-numero-boton" onClick={() => setAMano(true)}>¿Hicieron uno a mano?</button>}
      {msg && <p className="muted small" role="status">{msg}</p>}
    </div>
  );
}

function ModoPdf({ value, onChange, name }) {
  return (
    <fieldset className="mtd-modo">
      <legend>PDF</legend>
      {MODOS.map(([id, label]) => <label key={id} className="mtp-check"><input type="radio" name={name} checked={value === id} onChange={() => onChange(id)} /> {label}</label>)}
    </fieldset>
  );
}

// ── Remitos: uno por pedido ─────────────────────────────────────────────────────────────────────────────────────────

export default function MastinRemitosArmar({ supabase, docs = {}, onCambio, onRemitoGuardado, recarga = 0 }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [armado, setArmado] = useState(null); // { item, cliente, numero, fecha, transporte }
  const [modo, setModo] = useState("completo");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [mandar, setMandar] = useState(false);
  const [mails] = useMailsMastin();
  const cargar = useCallback(async () => {
    try {
      const [pedidos, facturas, remitos] = await Promise.all([loadPedidos(supabase).catch(() => []), loadFacturasConItems(supabase, 45, { conCot: true }), loadRemitosHechos(supabase)]);
      setData({ pedidos, facturas, remitos }); setError("");
    } catch (failure) { setError(failure.message || "No se pudo leer."); setData({ pedidos: [], facturas: [], remitos: [] }); }
  }, [supabase, recarga]); // eslint-disable-line react-hooks/exhaustive-deps -- recarga: se anuló un remito (11/12)
  const pendientes = useMemo(() => (data ? pendientesDeRemito(data.pedidos, data.facturas, data.remitos, { docs }) : []), [data, docs]);
  const aMano = async (item) => {
    if (!window.confirm(`¿El remito de la ${item.factura.numero} (${item.cliente}) ya se hizo a mano? Deja de aparecer acá.`)) return;
    try { onCambio?.(await guardarDocs({ tipo: "remito", papel: { numero: item.factura.numero, hecho: true } })); setMsg(`Listo: la ${item.factura.numero} queda como hecha a mano.`); } catch (failure) { setMsg(failure.message); }
  };
  useEffect(() => { cargar(); }, [cargar]);
  const talonario = talonarioDe(docs, "remito");
  const usados = useMemo(() => numerosUsados("remito", { docs, remitos: data?.remitos || [] }), [docs, data]);

  const armar = async (item) => {
    setMsg("");
    const cliente = await fichaContabilium(supabase, { ficha: item.pedido?.cliente_ficha || "", clienteId: item.factura?.cliente_id });
    const p = item.pedido;
    setArmado({ item, cliente, numero: proximoNumero(talonario, usados), fecha: hoyAR(), transporte: p ? (p.entrega === "retira" ? "Retira el cliente" : p.expreso || "") : "", kilos: item.restante ? { ...item.restante } : null, tcs: {} });
  };
  const resultado = useMemo(() => {
    if (!armado) return null;
    const { item } = armado;
    const op = { numero: armado.numero, fecha: armado.fecha, transporte: armado.transporte, kilos: armado.kilos, restante: item.restante || null, tcs: armado.tcs || {} };
    return item.pedido ? remitoDesdePedido(item.pedido, item.factura, armado.cliente, op) : remitoDesdeFacturas([item.factura], armado.cliente, op);
  }, [armado]);
  const avisoNum = armado ? avisoNumero(armado.numero, { usados, talonario, tipo: "remito" }) : "";

  const pdf = async () => {
    const { remitoPdf } = await import("./mastin-docs-pdf.mjs");
    return remitoPdf(resultado.doc, { talonario, modo, logo: modo === "completo" ? await logoBytes() : null });
  };
  const pdfCompleto = async () => {
    const { remitoPdf } = await import("./mastin-docs-pdf.mjs");
    return remitoPdf(resultado.doc, { talonario, modo: "completo", logo: await logoBytes() });
  };
  const nombre = () => `Remito ${armado.numero || "sin-numero"} ${(resultado.doc.razon || "").slice(0, 40)}.pdf`;
  const verPdf = async () => {
    setBusy(true);
    try { descargarBytes(await pdf(), nombre()); } catch (failure) { setMsg(failure.message || "No se pudo armar el PDF."); } finally { setBusy(false); }
  };
  const guardar = async () => {
    if (!/^\d{4}-\d{8}$/.test(armado.numero)) { setMsg("Poné el número como 0002-00001461."); return; }
    if (usados.includes(armado.numero)) { setMsg(`El remito ${armado.numero} ya se usó: elegí otro número.`); return; }
    if (avisoNum && !window.confirm(`${avisoNum} ¿Guardar igual?`)) return;
    const est = estadoTalonario(talonario, armado.fecha);
    if (est.nivel === "vencido" && !window.confirm(`${est.texto} ¿Guardar igual?`)) return;
    setBusy(true); setMsg("");
    try {
      const bytes = await pdf();
      const path = `generados/remito-${armado.numero}-${Date.now()}.pdf`;
      const { error: upError } = await supabase.storage.from(MASTIN_BUCKET).upload(path, new Blob([bytes], { type: "application/pdf" }), { contentType: "application/pdf", upsert: false });
      if (upError) throw new Error(`No se pudo guardar el PDF: ${upError.message}`);
      const d = resultado.doc;
      await insertarRemito(supabase, { numero: d.numero, fecha: armado.fecha, cliente: d.razon, localidad: d.ubicacion, transporte: d.transporte, sistemas: textoSistemas(d), pdf_path: path, ...(armado.item.pedido ? { pedido_id: armado.item.pedido.id } : {}) });
      onCambio?.(await guardarDocs({ tipo: "remito", numero: armado.numero }));
      let enviado = "";
      if (mandar) {
        try { const r = await mandarDoc({ tipo: "remito", numero: armado.numero, bytes: await pdfCompleto() }); enviado = ` Mandado por mail a ${r.a.join(", ")}.`; } catch (failure) { enviado = ` No se pudo mandar por mail: ${failure.message}`; }
      }
      setMsg(`Remito ${armado.numero} guardado: ya le aparece a Abigail.${enviado}`);
      descargarBytes(bytes, nombre());
      setArmado(null);
      onRemitoGuardado?.();
      cargar();
    } catch (failure) { setMsg(failure.message); } finally { setBusy(false); }
  };

  if (!data) return <p className="muted">Cargando pedidos y facturas 0003…</p>;
  return (
    <div className="panel mtd">
      <div className="mtd-head"><h3>Armar remito</h3></div>
      <p className="muted small">Un remito por cada pedido de MAS TIN (es el que acompaña el despacho). Si el pedido ya tiene su factura 0003, los kilos y el VPS salen de la factura. Las facturas 0003 que no salieron de un pedido de la app también aparecen acá.</p>
      {error && <p className="form-notice small" role="alert">{error}</p>}
      {pendientes.length ? (
        <ul className="mtd-lista">
          {pendientes.map((item) => {
            const kgs = item.restante ? Object.values(item.restante).reduce((s, n) => s + n, 0) : item.factura ? renglonesFactura(item.factura.items).reduce((s, r) => s + r.cantidad, 0) : (item.pedido?.renglones || []).reduce((s, r) => s + (Number(r.kg) || 0), 0);
            return (
              <li key={item.clave} className="mtd-fila mtd-fila-boton">
                <span>
                  <strong>{item.cliente}</strong>
                  <span className="muted small">{[item.pedido ? `Pedido #${item.pedido.numero}` : "Sin pedido en la app", item.factura ? `${item.factura.numero}` : "todavía sin factura", fechaCorta(item.fecha), item.restante ? `faltan ${kg(kgs)} (entrega parcial)` : kg(kgs)].join(" · ")}</span>
                </span>
                <span className="mtp-acciones">
                  <button type="button" className="secondary" onClick={() => armar(item)}>Armar remito</button>
                  {item.factura && !item.restante && <button type="button" className="ghost" onClick={() => aMano(item)}>Ya lo hice a mano</button>}
                </span>
              </li>
            );
          })}
        </ul>
      ) : <p className="muted">No hay pedidos ni facturas 0003 sin remito.</p>}

      {armado && resultado && (
        <div className="mtd-armado">
          <h4>Remito {armado.item.pedido ? `del pedido #${armado.item.pedido.numero}` : `de la ${armado.item.factura.numero}`}</h4>
          <div className="mtp-dos">
            <NumeroTalonario tipo="remito" numero={armado.numero} onNumero={(numero) => setArmado((a) => ({ ...a, numero }))} talonario={talonario} usados={usados} onCambio={onCambio} />
            <label>Fecha<input type="date" value={armado.fecha} onChange={(e) => setArmado((a) => ({ ...a, fecha: e.target.value }))} /></label>
          </div>
          <label>Transporte<input value={armado.transporte} onChange={(e) => setArmado((a) => ({ ...a, transporte: e.target.value }))} placeholder="Ej.: Conte / Andina" /></label>
          <div className="mtp-total">
            <p className="small"><strong>{resultado.doc.razon}</strong> · CUIT {resultado.doc.cuit || "—"} · {resultado.doc.ubicacion || "sin localidad"}</p>
            {armado.kilos ? renglonesFactura(armado.item.factura.items).filter((r) => !armado.item.restante || armado.item.restante[r.codigo] != null).map((r) => (
              <label key={r.codigo} className="mtd-tc">{r.descripcion} ({r.codigo}) · {armado.item.restante ? `quedan ${kg(armado.item.restante[r.codigo])}` : `factura ${kg(r.cantidad)}`}
                <input type="number" inputMode="decimal" min="0" step="1" value={armado.kilos[r.codigo] ?? ""} onChange={(e) => setArmado((a) => ({ ...a, kilos: { ...a.kilos, [r.codigo]: e.target.value } }))} />
              </label>
            )) : resultado.doc.renglones.map((r) => <div key={r.codigo}><span>{r.descripcion} ({r.codigo})</span><strong>{kg(r.cantidad)}</strong></div>)}
            <div className="mtp-total-fila"><span>VPS</span><strong>{pesos(resultado.doc.vps)}</strong></div>
            {(resultado.doc.vpsDetalle || []).map((v) => (
              <label key={v.factura} className="mtd-tc">VPS de la {v.factura}: {usd(v.neto)} sin IVA × T.C.
                <input type="number" inputMode="decimal" step="0.01" value={armado.tcs?.[v.factura] ?? (v.tcFactura || "")} placeholder="Escribilo a mano" onChange={(e) => setArmado((a) => ({ ...a, tcs: { ...(a.tcs || {}), [v.factura]: e.target.value } }))} />
                <span className="muted small mtd-tc-fuente">{v.manual ? `Escrito a mano · en Contabilium la factura dice ${v.tcFactura ? pesos(v.tcFactura) : "sin dato"}` : "Dólar de la factura en Contabilium (como dice la planilla)"}</span>
              </label>
            ))}
          </div>
          {armado.item.factura?.items?.length > 0 && !armado.item.restante && (
            <label className="mtp-check"><input type="checkbox" checked={Boolean(armado.kilos)} onChange={(e) => setArmado((a) => ({ ...a, kilos: e.target.checked ? Object.fromEntries(renglonesFactura(a.item.factura.items).map((r) => [r.codigo, r.cantidad])) : null }))} /> Entrega parcial (sale solo una parte de los kilos; el resto queda para otro remito)</label>
          )}
          <ModoPdf value={modo} onChange={setModo} name="mtd-modo-remito" />
          <MandarMastinOpcion tipo="remito" numero={armado.numero} mails={mails} value={mandar} onChange={setMandar} armarPdf={pdfCompleto} disabled={busy} />
          {resultado.avisos.filter((x) => !/Falta el número/.test(x)).length > 0 && <p className="mtp-falta" role="status">{resultado.avisos.filter((x) => !/Falta el número/.test(x)).join(" ")}</p>}
          <div className="mtp-acciones">
            <button type="button" className="primary" onClick={guardar} disabled={busy}>{busy ? "Armando…" : "Guardar remito y descargar PDF"}</button>
            <button type="button" className="secondary" onClick={verPdf} disabled={busy}>Solo ver el PDF</button>
            <button type="button" className="ghost" onClick={() => setArmado(null)} disabled={busy}>Cerrar</button>
          </div>
        </div>
      )}
      {msg && <p className="muted small" role="status">{msg}</p>}
    </div>
  );
}

// ── LP: cuenta de venta y líquido producto ──────────────────────────────────────────────────────────────────────────

const CONTROL_COLS = [["descrip", "Descrip"], ["cant", "Cant."], ["precio", "Precio venta"], ["importe", "Importe venta"], ["pu", "P.U. Liq."], ["neto", "Importe neto"], ["tc", "T.C."]];

/** Tabla OK/DIF por producto, como el bloque «CONTROL LP» de la planilla. */
export function ControlLp({ control }) {
  if (!control) return null;
  return (
    <div className="mtd-control">
      <p className="small"><strong>Control contra la factura:</strong> {control.ok ? "todo OK." : "hay diferencias (en rojo)."}</p>
      {control.bloques.map((b) => (
        <div key={b.factura} className="mtd-control-bloque">
          <p className="small"><strong>{b.cliente}</strong> · {b.factura}</p>
          <div className="mtd-control-scroll">
            <table className="mtd-control-tabla">
              <thead><tr><th scope="col">Producto</th>{CONTROL_COLS.map(([, l]) => <th key={l} scope="col">{l}</th>)}</tr></thead>
              <tbody>
                {b.filas.map((x) => (
                  <tr key={x.codigo}>
                    <th scope="row">{x.codigo}</th>
                    {CONTROL_COLS.map(([k]) => <td key={k} className={x[k] === "OK" ? "ok" : "dif"}>{x[k]}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
      {control.difs.length > 0 && <ul className="mtd-difs small">{control.difs.map((d) => <li key={d}>{d}</li>)}</ul>}
    </div>
  );
}

export function MastinLp({ supabase, docs = {}, productos = null, onCambio }) {
  const [facturas, setFacturas] = useState(null);
  const [error, setError] = useState("");
  const [elegidas, setElegidas] = useState([]);
  const [armado, setArmado] = useState(null); // { numero, fecha, facturas, tcs, pu }
  const [modo, setModo] = useState("completo");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [mandar, setMandar] = useState(false);
  const [mails, , recargarMails] = useMailsMastin();
  const cargar = useCallback(async () => {
    try { setFacturas(await loadFacturasConItems(supabase)); setError(""); } catch (failure) { setError(failure.message || "No se pudo leer."); setFacturas([]); }
  }, [supabase]);
  useEffect(() => { cargar(); }, [cargar]);
  const talonario = talonarioDe(docs, "lp");
  const usados = useMemo(() => numerosUsados("lp", { docs }), [docs]);
  const lista = useMemo(() => listaRendicion(docs, productos), [docs, productos]);
  const sinLp = facturasSinLp(facturas || [], docs.lps, docs);
  const lpAMano = async (f) => {
    if (!window.confirm(`¿La ${f.numero} (${f.cliente}) ya está en una LP hecha a mano? Deja de aparecer acá.`)) return;
    try { onCambio?.(await guardarDocs({ tipo: "lp", papel: { numero: f.numero, hecho: true } })); setElegidas((cur) => cur.filter((x) => x !== f.id)); setMsg(`Listo: la ${f.numero} queda como hecha a mano.`); } catch (failure) { setMsg(failure.message); }
  };
  const sel = sinLp.filter((f) => elegidas.includes(f.id));
  const clientesSel = new Set(sel.map((f) => f.cliente));
  const toggle = (id) => setElegidas((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

  const armar = async () => {
    setMsg("");
    const fichas = await Promise.all(sel.map((f) => fichaContabilium(supabase, { clienteId: f.cliente_id })));
    // 9/12: el T.C. de la LP es el dólar DIVISA BNA del día de cada factura (historial guardado), no el billete de Contabilium.
    const divisas = await loadDivisas(sel.map((f) => f.fecha));
    setArmado({ numero: proximoNumero(talonario, usados), fecha: hoyAR(), facturas: sel.map((f, i) => ({ ...f, cuit: fichas[i]?.cuit || "" })), tcs: {}, pu: {}, divisas });
  };
  const resultado = useMemo(() => (armado ? armarLp(armado.facturas, { numero: armado.numero, fecha: armado.fecha, tcs: armado.tcs, pu: armado.pu, lista, divisas: armado.divisas }) : null), [armado, lista]);
  const avisoNum = armado ? avisoNumero(armado.numero, { usados, talonario, tipo: "lp" }) : "";

  const pdf = async () => {
    const { lpPdf } = await import("./mastin-docs-pdf.mjs");
    return lpPdf(resultado.doc, { talonario, modo, logo: modo === "completo" ? await logoBytes() : null });
  };
  const pdfCompleto = async () => {
    const { lpPdf } = await import("./mastin-docs-pdf.mjs");
    return lpPdf(resultado.doc, { talonario, modo: "completo", logo: await logoBytes() });
  };
  const nombre = () => `LP ${armado.numero || "sin-numero"}.pdf`;
  const verPdf = async () => {
    setBusy(true);
    try { descargarBytes(await pdf(), nombre()); } catch (failure) { setMsg(failure.message || "No se pudo armar el PDF."); } finally { setBusy(false); }
  };
  const guardar = async () => {
    if (!/^\d{4}-\d{8}$/.test(armado.numero)) { setMsg("Poné el número como 0002-00001211."); return; }
    if (usados.includes(armado.numero)) { setMsg(`La LP ${armado.numero} ya se usó. Usá el número que sigue.`); return; }
    if (avisoNum && !window.confirm(`${avisoNum} ¿Guardar igual?`)) return;
    if (!resultado.control.ok && !window.confirm("El control tiene diferencias (DIF). ¿Guardar igual?")) return;
    setBusy(true); setMsg("");
    try {
      const bytes = await pdf();
      const path = `generados/lp-${armado.numero}-${Date.now()}.pdf`;
      const { error: upError } = await supabase.storage.from(MASTIN_BUCKET).upload(path, new Blob([bytes], { type: "application/pdf" }), { contentType: "application/pdf", upsert: false });
      onCambio?.(await guardarDocs({ tipo: "lp", lp: { numero: armado.numero, fecha: armado.fecha, facturas: armado.facturas.map((f) => ({ id: f.id, numero: f.numero, cliente: f.cliente })), pdf_path: upError ? null : path, ...(resultado.control.ok ? {} : { dif: resultado.control.difs }) } }));
      let enviado = "";
      if (mandar) {
        try { const r = await mandarDoc({ tipo: "lp", numero: armado.numero, bytes: await pdfCompleto() }); enviado = ` Mandada por mail a ${r.a.join(", ")}.`; recargarMails(); } catch (failure) { enviado = ` No se pudo mandar por mail: ${failure.message}`; }
      }
      setMsg(`LP ${armado.numero} guardada.${enviado}`);
      descargarBytes(bytes, nombre());
      setArmado(null); setElegidas([]);
    } catch (failure) { setMsg(failure.message); } finally { setBusy(false); }
  };
  const abrirPdf = async (path) => {
    const { data, error: e } = await supabase.storage.from(MASTIN_BUCKET).createSignedUrl(path, 600);
    if (e || !data?.signedUrl) { setMsg("No se pudo abrir el PDF."); return; }
    window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  };

  if (!facturas) return <p className="muted">Cargando facturas 0003…</p>;
  return (
    <div className="panel mtd">
      <div className="mtd-head"><h3>Cuenta de venta y líquido producto (LP)</h3></div>
      <p className="muted small">Una vez por semana: elegí las facturas 0003 que todavía no están en una LP (de 1 a {LP_MAX_CLIENTES} clientes). La app arma la LP y la controla contra la factura como la planilla: OK o DIF por producto.</p>
      {error && <p className="form-notice small" role="alert">{error}</p>}
      {sinLp.length ? (
        <ul className="mtd-lista">
          {sinLp.map((f) => (
            <li key={f.id}>
              <label className="mtd-fila">
                <input type="checkbox" checked={elegidas.includes(f.id)} onChange={() => toggle(f.id)} />
                <span><strong>{f.cliente}</strong><span className="muted small">{f.numero} · {fechaCorta(f.fecha)} · {renglonesFactura(f.items).map((r) => `${kg(r.cantidad)} ${r.codigo}`).join(" + ")}</span></span>
              </label>
              <button type="button" className="ghost" onClick={() => lpAMano(f)}>Ya está en una LP a mano</button>
            </li>
          ))}
        </ul>
      ) : <p className="muted">Todas las facturas 0003 de los últimos 45 días ya están en una LP.</p>}
      <div className="mtp-acciones">
        <button type="button" className="primary" disabled={!sel.length || clientesSel.size > LP_MAX_CLIENTES} onClick={armar}>Armar LP{clientesSel.size ? ` (${clientesSel.size} cliente${clientesSel.size === 1 ? "" : "s"})` : ""}</button>
      </div>
      {clientesSel.size > LP_MAX_CLIENTES && <p className="mtp-falta small">Una LP lleva hasta {LP_MAX_CLIENTES} clientes.</p>}

      {armado && resultado && (
        <div className="mtd-armado">
          <h4>LP {armado.numero}</h4>
          <div className="mtp-dos">
            <NumeroTalonario tipo="lp" numero={armado.numero} onNumero={(numero) => setArmado((a) => ({ ...a, numero }))} talonario={talonario} usados={usados} onCambio={onCambio} />
            <label>Fecha<input type="date" value={armado.fecha} onChange={(e) => setArmado((a) => ({ ...a, fecha: e.target.value }))} /></label>
          </div>
          {resultado.doc.bloques.map((b) => (
            <div key={b.factura} className="mtd-lp-bloque">
              <p className="small"><strong>{b.cliente}</strong> · CUIT {b.cuit || "—"} · {b.factura} del {b.fecha}</p>
              <label className="mtd-tc">Dólar divisa (t.c.) de esta factura
                <input type="number" inputMode="decimal" step="0.01" value={armado.tcs[b.factura] ?? (b.tc || "")} placeholder="Escribilo a mano" onChange={(e) => setArmado((a) => ({ ...a, tcs: { ...a.tcs, [b.factura]: e.target.value } }))} />
                <span className="muted small mtd-tc-fuente">
                  {b.tcFuente === "manual" ? `Escrito a mano${b.tcDivisa != null ? ` · ${b.tcDivisaTexto}: ${pesos(b.tcDivisa)}` : ""}` : b.tcFuente === "divisa" ? b.tcDivisaTexto : `Sin dólar divisa guardado del ${b.fecha}: escribilo a mano`}
                  {" · "}Billete en Contabilium: {b.tcFactura ? pesos(b.tcFactura) : "sin dato"} (no se usa)
                </span>
              </label>
              {b.filas.map((x) => (
                <div key={x.codigo} className="mtd-lp-fila">
                  <span><strong>{x.descripcion}</strong><span className="muted small">{kg(x.cantidad)} · venta {usd(x.precio)}/kg = {usd(x.venta)} · comisión {usd(x.comision)} · neto {usd(x.neto)}</span></span>
                  <label>P.U. Liq. (USD/kg)
                    <input type="number" inputMode="decimal" step="0.01" value={armado.pu[`${b.factura}|${x.codigo}`] ?? x.rendicion ?? ""} onChange={(e) => setArmado((a) => ({ ...a, pu: { ...a.pu, [`${b.factura}|${x.codigo}`]: e.target.value } }))} />
                    <span className="muted small">Lista: {lista[x.codigo] != null ? usd(lista[x.codigo]) : "sin precio"}</span>
                  </label>
                </div>
              ))}
            </div>
          ))}
          <div className="mtp-total">
            <div><span>Total de ventas (sin IVA)</span><strong>{usd(resultado.doc.totales.venta.usd.sub)}</strong></div>
            <div><span>Comisión (sin IVA)</span><strong>{usd(resultado.doc.totales.comision.usd.sub)}</strong></div>
            <div className="mtp-total-fila"><span>Ventas netas a MAS-TIN (con IVA)</span><strong>{usd(resultado.doc.totales.neto.usd.total)} · {pesos(resultado.doc.totales.neto.ars.total)}</strong></div>
          </div>
          <ControlLp control={resultado.control} />
          <ModoPdf value={modo} onChange={setModo} name="mtd-modo-lp" />
          <MandarMastinOpcion tipo="lp" numero={armado.numero} mails={mails} value={mandar} onChange={setMandar} armarPdf={pdfCompleto} disabled={busy} />
          {resultado.avisos.length > 0 && <p className="mtp-falta" role="status">{resultado.avisos.join(" ")}</p>}
          <div className="mtp-acciones">
            <button type="button" className="primary" onClick={guardar} disabled={busy}>{busy ? "Armando…" : "Guardar LP y descargar PDF"}</button>
            <button type="button" className="secondary" onClick={verPdf} disabled={busy}>Solo ver el PDF</button>
            <button type="button" className="ghost" onClick={() => setArmado(null)} disabled={busy}>Cerrar</button>
          </div>
        </div>
      )}
      {msg && <p className="muted small" role="status">{msg}</p>}
      {(docs.lps || []).length > 0 && (
        <details className="mtd-hechas">
          <summary>LP armadas ({docs.lps.length})</summary>
          <ul className="mtp-lista">
            {docs.lps.slice(0, 20).map((l) => (
              <li key={l.numero} className="mtp-card">
                <div className="mtp-card-head"><strong>LP {l.numero}</strong><span className="muted small">{fechaCorta(l.fecha)}{l.por ? ` · ${String(l.por).split("@")[0]}` : ""}</span></div>
                <p className="small">{(l.facturas || []).map((f) => `${f.cliente} (${f.numero})`).join(" · ")}</p>
                {Array.isArray(l.dif) && l.dif.length > 0 && <p className="mtp-dif small">Guardada con diferencias: {l.dif.slice(0, 3).join(" · ")}</p>}
                <EnvioMastin mails={mails} tipo="lp" numero={l.numero} />
                {l.pdf_path && <div className="mtp-acciones"><button type="button" className="secondary" onClick={() => abrirPdf(l.pdf_path)}>Ver PDF</button></div>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
