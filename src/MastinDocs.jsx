// 9/12 (Felipe): MAS TIN → «Remitos y MAS TIN» → «Armar remito y LP». Se eligen las facturas 0003 de Nicolás y la app
// arma el remito (1 a 3 comprobantes del mismo cliente) o la cuenta de venta y líquido producto (1 a 5 clientes) con el
// próximo número del talonario y el CAI de la imprenta abajo (archivo + vencimiento, se sube una vez). Reemplaza copiar
// la factura a mano a las planillas «Remitos 1101-1600» y «LP 1101-1350». Nunca escribe en Contabilium.
import { useCallback, useEffect, useMemo, useState } from "react";
import { adminFetch } from "./admin-api.mjs";
import { MASTIN_BUCKET } from "./mastin-remitos.mjs";
import { LP_MAX_CLIENTES, REMITO_MAX_FACTURAS, RENDICION, caiVigente, lpDesdeFacturas, remitoDesdeFacturas, renglonesFactura, siguienteNumero } from "./mastin-docs.mjs";

const fechaCorta = (iso) => { const d = String(iso || "").slice(0, 10); return d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : ""; };
const hoyAR = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
const kg = (n) => `${Number(n || 0).toLocaleString("es-AR")} kg`;

async function cargarDatos(supabase) {
  const desde = new Date(Date.now() - 45 * 86400000).toISOString().slice(0, 10);
  const { data: comps, error } = await supabase.from("contabilium_comprobantes").select("company,id,tipo,numero,fecha,cliente,cliente_id,neto,total,tc")
    .eq("company", "POLIOCHO").like("numero", "0003-%").like("tipo", "FC%").gte("fecha", desde).order("fecha", { ascending: false }).limit(200);
  if (error) throw error;
  const facturas = comps || [];
  const ids = facturas.map((f) => f.id);
  const items = new Map();
  for (let i = 0; i < ids.length; i += 100) {
    const { data } = await supabase.from("contabilium_items").select("comprobante_id,codigo,nombre,cantidad,neto,signo").eq("company", "POLIOCHO").in("comprobante_id", ids.slice(i, i + 100));
    for (const it of data || []) { if (!items.has(it.comprobante_id)) items.set(it.comprobante_id, []); items.get(it.comprobante_id).push(it); }
  }
  const [{ data: pedidos }, { data: hechos }, { data: estado }] = await Promise.all([
    supabase.from("mastin_pedidos").select("factura_id,expreso,entrega").not("factura_id", "is", null).limit(500),
    supabase.from("mastin_remitos").select("numero,sistemas").limit(500),
    supabase.from("crm_system_status").select("detail").eq("key", "mastin-docs").maybeSingle(),
  ]);
  const transporte = new Map((pedidos || []).map((p) => [p.factura_id, p.entrega === "retira" ? "Retira el cliente" : p.expreso || ""]));
  // Facturas que ya tienen remito armado acá (el texto del remito guarda la factura).
  const conRemito = new Set();
  for (const r of hechos || []) for (const m of String(r.sistemas || "").matchAll(/0003-\d{8}/g)) conRemito.add(m[0]);
  return { facturas: facturas.map((f) => ({ ...f, items: items.get(f.id) || [], transporte: transporte.get(f.id) || "", conRemito: conRemito.has(f.numero) })), docs: estado?.detail || {} };
}

async function fichaCliente(supabase, f) {
  if (!f?.cliente_id) return {};
  const { data } = await supabase.from("contabilium_clientes").select("cuit,ciudad,provincia,telefono,raw,razon_social").eq("company", "POLIOCHO").eq("id", f.cliente_id).maybeSingle();
  return data || {};
}

async function bytesDe(supabase, path) {
  if (!path) return null;
  const { data, error } = await supabase.storage.from(MASTIN_BUCKET).download(path);
  if (error || !data) return null;
  return new Uint8Array(await data.arrayBuffer());
}

async function guardarDocs(body) {
  const response = await adminFetch({ action: "mastin", op: "docs-guardar", ...body });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "No se pudo guardar.");
  return data.docs;
}

function CaiCarga({ supabase, tipo, cai, onListo }) {
  const [file, setFile] = useState(null);
  const [vence, setVence] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const estado = caiVigente(cai, hoyAR());
  const subir = async () => {
    if (!file) { setMsg("Elegí el archivo del CAI (foto o PDF del pie)."); return; }
    if (!/^(image\/(png|jpeg)|application\/pdf)$/.test(file.type)) { setMsg("Tiene que ser PNG, JPG o PDF."); return; }
    if (!vence) { setMsg("Poné la fecha de vencimiento del CAI."); return; }
    setBusy(true); setMsg("");
    try {
      const ext = file.type === "application/pdf" ? "pdf" : file.type === "image/png" ? "png" : "jpg";
      const path = `cai/${tipo}-${Date.now()}.${ext}`;
      const { error } = await supabase.storage.from(MASTIN_BUCKET).upload(path, file, { contentType: file.type, upsert: false });
      if (error) throw new Error(`No se pudo subir: ${error.message}`);
      onListo(await guardarDocs({ tipo, cai: { path, vence, nombre: file.name } }));
      setFile(null); setMsg("CAI guardado.");
    } catch (failure) { setMsg(failure.message); } finally { setBusy(false); }
  };
  return (
    <div className="mtd-cai">
      <p className="small"><strong>CAI de {tipo === "lp" ? "la LP" : "los remitos"}:</strong> {cai?.vence ? `${cai.nombre || "cargado"} · vence el ${fechaCorta(cai.vence)}/${cai.vence.slice(0, 4)}` : "sin cargar"}{estado.motivo ? ` · ${estado.motivo}` : ""}</p>
      <div className="mtd-cai-form">
        <label>Archivo (foto o PDF del pie)<input type="file" accept="image/png,image/jpeg,application/pdf" onChange={(e) => setFile(e.target.files?.[0] || null)} /></label>
        <label>Vence<input type="date" value={vence} onChange={(e) => setVence(e.target.value)} /></label>
        <button type="button" className="secondary" onClick={subir} disabled={busy}>{busy ? "Subiendo…" : cai?.vence ? "Reemplazar CAI" : "Guardar CAI"}</button>
      </div>
      {msg && <p className="muted small" role="status">{msg}</p>}
    </div>
  );
}

export default function MastinDocs({ supabase, onRemitoGuardado }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [elegidas, setElegidas] = useState([]);
  const [armado, setArmado] = useState(null); // { tipo, numero, fecha, transporte, facturas, cliente }
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [verCai, setVerCai] = useState(false);
  const [soloSinRemito, setSoloSinRemito] = useState(true);
  const cargar = useCallback(async () => {
    try { setData(await cargarDatos(supabase)); setError(""); } catch (failure) { setError(failure.message || "No se pudo leer."); setData({ facturas: [], docs: {} }); }
  }, [supabase]);
  useEffect(() => { cargar(); }, [cargar]);
  const docs = data?.docs || {};
  const facturas = data?.facturas || [];
  const lista = soloSinRemito ? facturas.filter((f) => !f.conRemito || elegidas.includes(f.id)) : facturas;
  const sel = facturas.filter((f) => elegidas.includes(f.id));
  const clientesSel = new Set(sel.map((f) => f.cliente));
  const toggle = (id) => setElegidas((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  const precios = { ...RENDICION, ...(docs.lp?.precios || {}) };

  const armar = async (tipo) => {
    setMsg("");
    const fichas = await Promise.all(sel.map((f) => fichaCliente(supabase, f)));
    const facturasConCuit = sel.map((f, i) => ({ ...f, cuit: fichas[i]?.cuit || "" }));
    setArmado({ tipo, numero: siguienteNumero(docs[tipo]?.ultimo || ""), fecha: hoyAR(), transporte: sel.find((f) => f.transporte)?.transporte || "", facturas: facturasConCuit, cliente: fichas[0] || {} });
  };
  const resultado = useMemo(() => {
    if (!armado) return null;
    return armado.tipo === "remito"
      ? remitoDesdeFacturas(armado.facturas, armado.cliente, { numero: armado.numero, fecha: armado.fecha, transporte: armado.transporte })
      : lpDesdeFacturas(armado.facturas, { numero: armado.numero, fecha: armado.fecha, precios });
  }, [armado, precios]);

  const pdfBytes = async () => {
    const { remitoPdf, lpPdf } = await import("./mastin-docs-pdf.mjs");
    const caiInfo = docs[armado.tipo]?.cai;
    const [logoRes, caiBytes] = await Promise.all([fetch("/poliplast-logo.png").then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null), bytesDe(supabase, caiInfo?.path)]);
    const opts = { logo: logoRes ? { bytes: new Uint8Array(logoRes), type: "png" } : null, cai: caiBytes ? { bytes: caiBytes, type: caiInfo.tipo } : null };
    return armado.tipo === "remito" ? remitoPdf(resultado.doc, opts) : lpPdf(resultado.doc, opts);
  };
  const nombreArchivo = () => `${armado.tipo === "remito" ? "Remito" : "LP"} ${armado.numero || "sin-numero"} ${(armado.facturas[0]?.cliente || "").slice(0, 40)}.pdf`.replace(/[\\/:*?"<>|]+/g, " ");
  const descargar = async () => {
    setBusy(true);
    try {
      const blob = new Blob([await pdfBytes()], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = nombreArchivo(); a.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch (failure) { setMsg(failure.message || "No se pudo armar el PDF."); } finally { setBusy(false); }
  };
  const guardar = async () => {
    if (!/^\d{4}-\d{8}$/.test(armado.numero)) { setMsg("Poné el número como 0002-00001461."); return; }
    const caiOk = caiVigente(docs[armado.tipo]?.cai, armado.fecha);
    if (!caiOk.ok && !window.confirm(`${caiOk.motivo} ¿Guardar igual?`)) return;
    setBusy(true); setMsg("");
    try {
      const bytes = await pdfBytes();
      const path = `generados/${armado.tipo}-${armado.numero}-${Date.now()}.pdf`;
      const { error: upError } = await supabase.storage.from(MASTIN_BUCKET).upload(path, new Blob([bytes], { type: "application/pdf" }), { contentType: "application/pdf", upsert: false });
      if (upError) throw new Error(`No se pudo guardar el PDF: ${upError.message}`);
      if (armado.tipo === "remito") {
        const d = resultado.doc;
        const sistemas = `${d.renglones.map((r) => `${r.cantidad} ${r.codigo}`).join("\n")}\nFactura ${d.factura}`;
        const { error: dbError } = await supabase.from("mastin_remitos").insert({ numero: d.numero, fecha: armado.fecha, cliente: d.razon, localidad: d.ubicacion, transporte: d.transporte, sistemas: sistemas.slice(0, 600), pdf_path: path });
        if (dbError) throw new Error(dbError.message);
      }
      const nuevos = await guardarDocs({ tipo: armado.tipo, numero: armado.numero });
      setData((cur) => ({ ...cur, docs: nuevos }));
      setMsg(armado.tipo === "remito" ? `Remito ${armado.numero} guardado: ya le aparece a Abigail.` : `LP ${armado.numero} guardada.`);
      await descargar();
      setArmado(null); setElegidas([]);
      onRemitoGuardado?.();
      cargar();
    } catch (failure) { setMsg(failure.message); } finally { setBusy(false); }
  };

  if (!data) return <p className="muted">Cargando facturas 0003…</p>;
  return (
    <div className="panel mtd">
      <div className="mtd-head">
        <h3>Armar remito y LP</h3>
        <button type="button" className="ghost" onClick={() => setVerCai((v) => !v)}>{verCai ? "Ocultar CAI" : "CAI de la imprenta"}</button>
      </div>
      <p className="muted small">Elegí las facturas 0003 de Nicolás. Remito: de 1 a {REMITO_MAX_FACTURAS} comprobantes del mismo cliente. LP: de 1 a {LP_MAX_CLIENTES} clientes. El número sigue solo y el CAI va abajo.</p>
      {verCai && (
        <div className="mtd-cais">
          <CaiCarga supabase={supabase} tipo="remito" cai={docs.remito?.cai} onListo={(d) => setData((cur) => ({ ...cur, docs: d }))} />
          <CaiCarga supabase={supabase} tipo="lp" cai={docs.lp?.cai} onListo={(d) => setData((cur) => ({ ...cur, docs: d }))} />
        </div>
      )}
      {error && <p className="form-notice small" role="alert">{error}</p>}
      <label className="mtp-check"><input type="checkbox" checked={soloSinRemito} onChange={(e) => setSoloSinRemito(e.target.checked)} /> Ocultar las que ya tienen remito armado acá</label>
      {lista.length ? (
        <ul className="mtd-lista">
          {lista.map((f) => {
            const kgs = renglonesFactura(f.items).reduce((s, r) => s + r.cantidad, 0);
            return (
              <li key={f.id}>
                <label className="mtd-fila">
                  <input type="checkbox" checked={elegidas.includes(f.id)} onChange={() => toggle(f.id)} />
                  <span><strong>{f.cliente}</strong><span className="muted small">{f.numero} · {fechaCorta(f.fecha)} · {kg(kgs)}{f.transporte ? ` · ${f.transporte}` : ""}{f.conRemito ? " · ya tiene remito" : ""}</span></span>
                </label>
              </li>
            );
          })}
        </ul>
      ) : <p className="muted">No hay facturas 0003 de los últimos 45 días{soloSinRemito ? " sin remito" : ""}.</p>}
      <div className="mtp-acciones">
        <button type="button" className="primary" disabled={!sel.length || sel.length > REMITO_MAX_FACTURAS || clientesSel.size > 1} onClick={() => armar("remito")}>Armar remito{sel.length ? ` (${sel.length})` : ""}</button>
        <button type="button" className="secondary" disabled={!sel.length || clientesSel.size > LP_MAX_CLIENTES} onClick={() => armar("lp")}>Armar LP{clientesSel.size ? ` (${clientesSel.size} cliente${clientesSel.size === 1 ? "" : "s"})` : ""}</button>
      </div>
      {sel.length > 0 && clientesSel.size > 1 && <p className="muted small">Para el remito elegí facturas de un solo cliente.</p>}

      {armado && resultado && (
        <div className="mtd-armado">
          <h4>{armado.tipo === "remito" ? "Remito" : "Cuenta de venta y líquido producto"}</h4>
          <div className="mtp-dos">
            <label>Número<input value={armado.numero} onChange={(e) => setArmado((a) => ({ ...a, numero: e.target.value }))} placeholder="0002-00001461" /></label>
            <label>Fecha<input type="date" value={armado.fecha} onChange={(e) => setArmado((a) => ({ ...a, fecha: e.target.value }))} /></label>
          </div>
          {armado.tipo === "remito" && <label>Transporte<input value={armado.transporte} onChange={(e) => setArmado((a) => ({ ...a, transporte: e.target.value }))} placeholder="Ej.: Conte / Andina" /></label>}
          {armado.tipo === "remito" ? (
            <div className="mtp-total">
              <p className="small"><strong>{resultado.doc.razon}</strong> · CUIT {resultado.doc.cuit || "—"} · {resultado.doc.ubicacion || "sin localidad"}</p>
              {resultado.doc.renglones.map((r) => <div key={r.codigo}><span>{r.descripcion} ({r.codigo})</span><strong>{kg(r.cantidad)}</strong></div>)}
              <div className="mtp-total-fila"><span>VPS</span><strong>{resultado.doc.vps == null ? "—" : `$ ${resultado.doc.vps.toLocaleString("es-AR", { minimumFractionDigits: 2 })}`}</strong></div>
            </div>
          ) : (
            <div className="mtp-total">
              {resultado.doc.bloques.map((b) => <div key={b.factura}><span>{b.cliente} · {b.factura}</span><strong>Neto US$ {b.neto.toLocaleString("es-AR", { minimumFractionDigits: 2 })}</strong></div>)}
              <div className="mtp-total-fila"><span>Comisión</span><strong>US$ {resultado.doc.totales.comision.usd.sub.toLocaleString("es-AR", { minimumFractionDigits: 2 })}</strong></div>
              <div className="mtp-total-fila"><span>Ventas netas a MAS-TIN (con IVA)</span><strong>US$ {resultado.doc.totales.neto.usd.total.toLocaleString("es-AR", { minimumFractionDigits: 2 })}</strong></div>
            </div>
          )}
          {resultado.avisos.length > 0 && <p className="mtp-falta" role="status">{resultado.avisos.join(" ")}</p>}
          {!caiVigente(docs[armado.tipo]?.cai, armado.fecha).ok && <p className="mtp-falta">{caiVigente(docs[armado.tipo]?.cai, armado.fecha).motivo} Cargalo en «CAI de la imprenta».</p>}
          <div className="mtp-acciones">
            <button type="button" className="primary" onClick={guardar} disabled={busy}>{busy ? "Armando…" : armado.tipo === "remito" ? "Guardar remito y descargar PDF" : "Guardar LP y descargar PDF"}</button>
            <button type="button" className="secondary" onClick={descargar} disabled={busy}>Solo ver el PDF</button>
            <button type="button" className="ghost" onClick={() => setArmado(null)} disabled={busy}>Cerrar</button>
          </div>
        </div>
      )}
      {msg && <p className="muted small" role="status">{msg}</p>}
    </div>
  );
}
