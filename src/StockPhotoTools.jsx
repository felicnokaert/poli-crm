// 6/12 (Felipe, pensado para REPUESTOS Graco/Purmac): botones «📷 Foto» y «Contar con foto» de Stock y Conteo.
// - «📷 Foto»: saca (o elige) una foto del producto, su etiqueta o lo que sea; se achica a 2000 px y queda como foto del
//   SKU «subida desde Stock por <nombre>» para que Felipe la revise. Si ya hay foto se ve la miniatura y se suma otra.
// - «Contar con foto»: foto de piezas iguales → la IA dice cuántas son (con rango) y el código que lea. «Usar este
//   número» lo pasa al campo de conteo si la pantalla tiene uno. Nunca escribe el stock solo.
// Los archivos se eligen SIN capture: en el celular el sistema ofrece Cámara o Archivos.
// Cada componente está definido afuera de los demás (regla: nunca componentes dentro de componentes).
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { countWithPhoto, loadSkuPhotos, saveCountCorrection, uploadStockPhoto } from "./stock-photo-data.js";
import { NO_ROLE_TEXT, countRangeText, photosForSku } from "./stock-photos.mjs";

/** Ventana chica por encima de todo (también por encima del panel de Stock y de la hoja de Conteo). */
export function ToolDialog({ title, onClose, children }) {
  useEffect(() => {
    const esc = (event) => { if (event.key === "Escape") { event.stopPropagation(); onClose(); } };
    document.addEventListener("keydown", esc, true);
    return () => document.removeEventListener("keydown", esc, true);
  }, [onClose]);
  return createPortal(
    <div className="stock-foto-fondo" onClick={onClose}>
      <div className="stock-foto-dialog" role="dialog" aria-modal="true" aria-label={title} onClick={(event) => event.stopPropagation()}>
        <header className="stock-foto-head">
          <strong>{title}</strong>
          <button type="button" className="ghost stock-foto-cerrar" onClick={onClose} aria-label="Cerrar">✕</button>
        </header>
        {children}
      </div>
    </div>,
    document.body,
  );
}

/** Elegir foto: botón grande con un input de archivo escondido (sin capture). */
export function PickPhoto({ label, busy = false, onPick }) {
  const input = useRef(null);
  const pick = (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) onPick(file);
  };
  const keyboard = (event) => {
    if (busy || (event.key !== "Enter" && event.key !== " ")) return;
    event.preventDefault();
    input.current?.click();
  };
  return (
    <label className={`primary stock-foto-pick${busy ? " is-busy" : ""}`} role="button" tabIndex={busy ? -1 : 0} aria-disabled={busy || undefined} onKeyDown={keyboard}>
      {label}
      <input ref={input} type="file" accept="image/*" hidden disabled={busy} onChange={pick} />
    </label>
  );
}

function PhotoPanel({ supabase, sku, name, who, email, canUpload }) {
  const [info, setInfo] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const load = useCallback(async () => setInfo(await loadSkuPhotos(supabase, sku)), [supabase, sku]);
  useEffect(() => { load(); }, [load]);
  const photos = info ? photosForSku(info) : [];
  const upload = async (file) => {
    setBusy(true); setMsg("Achicando y subiendo la foto…");
    try {
      const result = await uploadStockPhoto(supabase, { sku, file, name: who, email, productId: info?.productId || null, hasPrincipal: Boolean(info?.principal) });
      setMsg(result.message);
      await load();
    } catch (error) {
      setMsg(error.message || String(error));
    } finally { setBusy(false); }
  };
  return (
    <>
      <p className="muted small">{name ? `${name} · ` : ""}{sku}</p>
      {!info ? <p className="muted small">Buscando fotos…</p> : photos.length ? (
        <ul className="stock-foto-miniaturas" aria-label="Fotos del producto">
          {photos.map((photo) => (
            <li key={photo.url}>
              <a href={photo.url} target="_blank" rel="noreferrer"><img src={photo.url} alt={photo.principal ? "Foto del producto" : "Foto sacada desde Stock"} loading="lazy" width="88" height="88" /></a>
              <span className="small muted">{photo.principal ? "Principal" : "Extra"}{photo.porRevisar ? " · sin revisar" : ""}</span>
            </li>
          ))}
        </ul>
      ) : <p className="muted small">Todavía no tiene foto.</p>}
      {info?.extrasMissing && info?.principal ? <p className="form-notice small">Este producto ya tiene foto. Las fotos extra se van a poder guardar cuando se aplique el cambio de la base.</p> : null}
      {canUpload ? (
        <div className="stock-foto-acciones">
          <PickPhoto label={busy ? "Subiendo…" : photos.length ? "📷 Sumar otra foto" : "📷 Sacar o elegir foto"} busy={busy} onPick={upload} />
          <p className="muted small">Del producto, su etiqueta o la bolsa. Se achica antes de subir y queda para que Felipe la revise.</p>
        </div>
      ) : <p className="form-notice small">{NO_ROLE_TEXT}</p>}
      {msg ? <p className="form-notice small" role="status">{msg}</p> : null}
    </>
  );
}

/** «📷 Foto» de un producto. */
export function StockPhotoButton({ supabase, sku, name = "", who = "", email = "", canUpload = false, compact = false }) {
  const [open, setOpen] = useState(false);
  if (!supabase?.from || !sku) return null;
  return (
    <>
      <button type="button" className={`secondary stock-foto-btn${compact ? " is-compact" : ""}`} onClick={(event) => { event.stopPropagation(); setOpen(true); }} aria-label={`Foto de ${name || sku}`}>📷 Foto</button>
      {open ? <ToolDialog title="Foto del producto" onClose={() => setOpen(false)}><PhotoPanel supabase={supabase} sku={sku} name={name} who={who} email={email} canUpload={canUpload} /></ToolDialog> : null}
    </>
  );
}

// 6/12 (Felipe: «si la IA contó mal, la persona corrige el número y se guarda para que aprenda»).
function CorrectCount({ conteo, sku, name, desde, corrector, onSaved }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const save = async () => {
    const correcto = Number(String(value).replace(",", "."));
    if (!Number.isFinite(correcto) || correcto < 0) { setMsg("Escribí cuántas eran (un número)."); return; }
    setBusy(true); setMsg("");
    try {
      await corrector({ sku, nombre: name, objeto: conteo.objeto || "", ia: conteo.cantidad, correcto: Math.round(correcto), desde });
      setMsg("Gracias: la corrección quedó guardada y la IA la usa como ejemplo la próxima vez.");
      setOpen(false);
      onSaved(Math.round(correcto));
    } catch (error) { setMsg(error.message || String(error)); }
    finally { setBusy(false); }
  };
  return (
    <div className="stock-conteo-corregir">
      {!open ? <button type="button" className="ghost small" onClick={() => setOpen(true)}>¿Contó mal? Corregir</button> : (
        <div className="stock-conteo-corregir-form">
          <label className="small">Eran de verdad <input type="number" inputMode="numeric" min={0} value={value} onChange={(event) => setValue(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") save(); }} aria-label="Cuántas eran de verdad" /></label>
          <button type="button" className="secondary" disabled={busy || value === ""} onClick={save}>{busy ? "Guardando…" : "Guardar corrección"}</button>
          <button type="button" className="ghost" onClick={() => setOpen(false)}>Cancelar</button>
        </div>
      )}
      {msg ? <p className="muted small" role="status">{msg}</p> : null}
    </div>
  );
}

function CountPanel({ sku, name, onUse, onDone, counter, corrector, desde }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState("");
  const previewRef = useRef("");
  useEffect(() => () => { if (previewRef.current) URL.revokeObjectURL(previewRef.current); }, []);
  const count = async (file) => {
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    try { previewRef.current = URL.createObjectURL(file); setPreview(previewRef.current); } catch { setPreview(""); }
    setBusy(true); setError(""); setResult(null);
    try { setResult((await counter(file, { sku, nombre: name, desde })).conteo); }
    catch (problem) { setError(problem.message || String(problem)); }
    finally { setBusy(false); }
  };
  const c = result;
  return (
    <>
      {sku || name ? <p className="muted small">{name ? `${name} · ` : ""}{sku}</p> : null}
      <p className="small">Poné las piezas iguales separadas sobre una superficie lisa y sacá la foto desde arriba, con buena luz.</p>
      <div className="stock-foto-acciones">
        <PickPhoto label={busy ? "Contando…" : c || error ? "📷 Sacar otra foto" : "📷 Sacar o elegir foto"} busy={busy} onPick={count} />
      </div>
      {preview ? <img className="stock-foto-preview" src={preview} alt="Foto para contar" /> : null}
      {busy ? <p className="muted small" role="status">La IA está contando…</p> : null}
      {error ? <p className="form-notice small" role="alert">{error}</p> : null}
      {c ? (
        <div className="stock-conteo-resultado" role="status">
          {c.cantidad != null ? <>
            <div className="stock-conteo-numero">{c.cantidad}</div>
            <p className="small">{countRangeText(c)}{c.objeto ? ` · ${c.objeto}` : ""}</p>
          </> : <p className="form-notice small">No se pudo contar.</p>}
          {c.aviso ? <p className={`small${c.encimados ? " form-notice" : " muted"}`}>{c.aviso}</p> : null}
          {c.codigos?.length ? <p className="small">Leyó: {c.codigos.map((item) => <strong key={item.texto} className="stock-conteo-codigo">{item.texto}</strong>)}</p> : null}
          {c.corregido ? <p className="small">Corregido a mano (la IA había dicho {c.iaDijo == null ? "que no podía contar" : c.iaDijo}).</p> : null}
          {corrector && !c.corregido ? <CorrectCount conteo={c} sku={sku} name={name} desde={desde} corrector={corrector} onSaved={(n) => setResult({ ...c, iaDijo: c.cantidad, cantidad: n, minimo: n, maximo: n, corregido: true })} /> : null}
          {c.cantidad != null ? (onUse
            ? <button type="button" className="primary stock-foto-usar" onClick={() => { onUse(c.cantidad); onDone(); }}>Usar este número</button>
            : <p className="muted small">Es solo para ayudarte a contar: el stock no se cambia.</p>) : null}
        </div>
      ) : null}
    </>
  );
}

/** «Contar con foto»: en un producto (con sku) o suelto en Stock. onUse(número) lo copia al campo de conteo, si hay. */
export function CountPhotoButton({ sku = "", name = "", onUse = null, label = "🔢 Contar con foto", counter = countWithPhoto, corrector = saveCountCorrection, desde = "", className = "secondary", compact = false }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={`${className} stock-foto-btn${compact ? " is-compact" : ""}`} onClick={(event) => { event.stopPropagation(); setOpen(true); }} aria-label={name || sku ? `Contar con foto: ${name || sku}` : undefined}>{label}</button>
      {open ? <ToolDialog title="Contar con foto" onClose={() => setOpen(false)}><CountPanel sku={sku} name={name} onUse={onUse} onDone={() => setOpen(false)} counter={counter} corrector={corrector} desde={desde} /></ToolDialog> : null}
    </>
  );
}
