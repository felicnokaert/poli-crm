// 9/12 (Felipe): productos y sistemas de MAS TIN editables por administradores (agregar, sacar, kg por tambor, poliol o
// iso, rendición a MAS TIN por kilo y qué sistemas forman). Se guarda en crm_system_status 'mastin-productos'; sin nada
// guardado se usan los de fábrica (src/mastin-pedidos.mjs).
import { useState } from "react";
import { adminFetch } from "./admin-api.mjs";
import { productosConfig } from "./mastin-pedidos.mjs";

const TIPOS = [["poliol", "Poliol"], ["iso", "Iso"], ["otro", "Otro"]];

export default function MastinProductos({ config = null, esAdmin = false, onGuardado }) {
  const inicial = productosConfig(config);
  const [productos, setProductos] = useState(() => inicial.productos.map((p) => ({ ...p, rendicion: p.rendicion ?? "" })));
  const [sistemas, setSistemas] = useState(() => inicial.sistemas.map((s) => ({ id: s.id, nombre: s.nombre, a: s.partes[0]?.codigo || "", akg: s.partes[0]?.kg || "", b: s.partes[1]?.codigo || "", bkg: s.partes[1]?.kg || "" })));
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  if (!esAdmin) return null;
  const setP = (i, k, v) => setProductos((cur) => cur.map((p, j) => (j === i ? { ...p, [k]: v } : p)));
  const setS = (i, k, v) => setSistemas((cur) => cur.map((s, j) => (j === i ? { ...s, [k]: v } : s)));
  const guardar = async () => {
    setBusy(true); setMsg("");
    try {
      const body = {
        productos: productos.map((p) => ({ codigo: String(p.codigo).trim().toUpperCase(), nombre: p.nombre, tipo: p.tipo, kgUnidad: Number(p.kgUnidad), ...(Number(p.rendicion) > 0 ? { rendicion: Number(p.rendicion) } : {}) })),
        sistemas: sistemas.map((s) => ({ id: s.id || s.nombre, nombre: s.nombre, partes: [{ codigo: String(s.a).toUpperCase(), kg: Number(s.akg) }, { codigo: String(s.b).toUpperCase(), kg: Number(s.bkg) }].filter((x) => x.codigo && x.kg > 0) })),
      };
      const response = await adminFetch({ action: "mastin", op: "productos-guardar", ...body });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "No se pudo guardar.");
      setMsg("Productos guardados. Los pedidos nuevos ya los usan.");
      onGuardado?.(data.productos);
    } catch (failure) { setMsg(failure.message); } finally { setBusy(false); }
  };
  const codigos = productos.map((p) => String(p.codigo).toUpperCase()).filter(Boolean);
  return (
    <details className="mtd-talonarios mtpr">
      <summary>Productos de MAS TIN (administradores)</summary>
      <p className="muted small">Kilos por tambor, si es poliol o iso y cuánto se le rinde a MAS TIN por kilo (USD, sin IVA). 770 IR (inyección rápida) y 770 IM (inyección media) son productos distintos.</p>
      <div className="mtpr-lista">
        {productos.map((p, i) => (
          <div key={i} className="mtpr-fila">
            <label>Código<input value={p.codigo} onChange={(e) => setP(i, "codigo", e.target.value)} maxLength={20} /></label>
            <label className="mtpr-nombre">Nombre<input value={p.nombre} onChange={(e) => setP(i, "nombre", e.target.value)} maxLength={80} /></label>
            <label>Tipo<select value={p.tipo} onChange={(e) => setP(i, "tipo", e.target.value)}>{TIPOS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label>Kg por tambor<input type="number" inputMode="decimal" min="1" value={p.kgUnidad} onChange={(e) => setP(i, "kgUnidad", e.target.value)} /></label>
            <label>Rendición USD/kg<input type="number" inputMode="decimal" step="0.01" min="0" value={p.rendicion} onChange={(e) => setP(i, "rendicion", e.target.value)} placeholder="lista" /></label>
            <button type="button" className="danger-link" onClick={() => setProductos((cur) => cur.filter((_, j) => j !== i))}>Sacar</button>
          </div>
        ))}
      </div>
      <button type="button" className="secondary" onClick={() => setProductos((cur) => [...cur, { codigo: "", nombre: "", tipo: "poliol", kgUnidad: 220, rendicion: "" }])}>+ Sumar producto</button>
      <h4>Sistemas (poliol + iso)</h4>
      <div className="mtpr-lista">
        {sistemas.map((s, i) => (
          <div key={i} className="mtpr-fila">
            <label className="mtpr-nombre">Nombre<input value={s.nombre} onChange={(e) => setS(i, "nombre", e.target.value)} maxLength={80} /></label>
            <label>Parte 1<select value={s.a} onChange={(e) => setS(i, "a", e.target.value)}><option value="">—</option>{codigos.map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
            <label>Kg<input type="number" inputMode="decimal" value={s.akg} onChange={(e) => setS(i, "akg", e.target.value)} /></label>
            <label>Parte 2<select value={s.b} onChange={(e) => setS(i, "b", e.target.value)}><option value="">—</option>{codigos.map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
            <label>Kg<input type="number" inputMode="decimal" value={s.bkg} onChange={(e) => setS(i, "bkg", e.target.value)} /></label>
            <button type="button" className="danger-link" onClick={() => setSistemas((cur) => cur.filter((_, j) => j !== i))}>Sacar</button>
          </div>
        ))}
      </div>
      <button type="button" className="secondary" onClick={() => setSistemas((cur) => [...cur, { id: "", nombre: "", a: "", akg: 220, b: "ISOPMTAM", bkg: 250 }])}>+ Sumar sistema</button>
      <div className="mtp-acciones"><button type="button" className="primary" onClick={guardar} disabled={busy}>{busy ? "Guardando…" : "Guardar productos"}</button></div>
      {msg && <p className="muted small" role="status">{msg}</p>}
    </details>
  );
}
