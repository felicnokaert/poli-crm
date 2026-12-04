import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, Download, EyeOff, FilePlus2, FileText, FileUp, ImagePlus, PenLine, RotateCw, Scissors, Trash2, Type, X } from "lucide-react";
import {
  MAX_FILE_MB, buildPdf, fileKind, formatSize, imageToPdf, movePage, norm, outputName, pagesOf, readSource,
  removePage, rotatePage, textBoxSize,
} from "./pdf-editor.mjs";
import {
  addRecent, dataUrlBytes, downloadBytes, fileBytes, listRecents, openForRender, rasterizer, readSignatures, removeRecent,
  renderPage, saveSignatures,
} from "./pdf-browser.js";
import { useDialogFocus } from "./use-dialog-focus.js";

// Editor de PDF (04/12, Felipe: «reemplazar Nitro PDF»). Todo pasa en el navegador: los archivos no se suben a ningún
// lado. Abrir varios PDF o fotos, ordenar, girar, borrar y separar páginas, escribir, firmar, poner una imagen u otro
// PDF (el CAI), tapar (la página tapada se guarda como imagen), completar formularios, achicar y descargar.
// Lógica sin pantalla: src/pdf-editor.mjs (con pruebas). OJO: nunca definir componentes adentro de otro componente.

const ITEM_MIN = 0.03;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const newId = () => `i${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

let measureCtx = null;
function measureLine(line, size) {
  if (typeof document === "undefined") return line.length * size * 0.5;
  if (!measureCtx) measureCtx = document.createElement("canvas").getContext("2d");
  if (!measureCtx) return line.length * size * 0.5;
  measureCtx.font = `${size}px Helvetica, Arial, sans-serif`;
  return measureCtx.measureText(line).width;
}

function imageRatio(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img.naturalHeight / Math.max(1, img.naturalWidth) || 0.5);
    img.onerror = () => resolve(0.5);
    img.src = url;
  });
}

function bytesToDataUrl(bytes, mime) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return `data:${mime};base64,${btoa(binary)}`;
}

function totalRotation(source, page) {
  return norm((source?.info?.pages?.[page.index]?.rotation || 0) + (page.rotate || 0));
}

// Miniatura de una página.
function PageThumb({ page, source, assets, number, total, selected, onToggle, onMove, onRotate, onRemove, onEdit }) {
  const holder = useRef(null);
  const rotation = totalRotation(source, page);
  useEffect(() => {
    let alive = true;
    const el = holder.current;
    if (!el || !source?.render) return undefined;
    renderPage(source.render, page.index, { rotation, maxWidth: 150 })
      .then(({ canvas }) => { if (alive && el) { el.replaceChildren(canvas); } })
      .catch(() => { if (alive && el) el.textContent = "Sin vista previa"; });
    return () => { alive = false; };
  }, [source, page.index, rotation]);
  const edited = (page.items || []).length;
  return (
    <li className={`pdfed-thumb${selected ? " is-selected" : ""}`}>
      <button type="button" className="pdfed-thumb-img" onClick={onEdit} aria-label={`Editar la página ${number}`}>
        <span className="pdfed-thumb-page">
          <span ref={holder} className="pdfed-canvas" />
          {(page.items || []).map((item) => (
            <span key={item.id} className={`pdfed-mini is-${item.type}`} style={{ left: `${item.x * 100}%`, top: `${item.y * 100}%`, width: `${item.w * 100}%`, height: `${item.h * 100}%` }}>
              {(item.type === "image" || item.type === "pdf") && assets[item.asset]?.url ? <img src={assets[item.asset].url} alt="" /> : null}
            </span>
          ))}
        </span>
        {edited ? <span className="pdfed-badge">{edited} {edited === 1 ? "agregado" : "agregados"}</span> : null}
      </button>
      <div className="pdfed-thumb-meta">
        <label className="pdfed-check"><input type="checkbox" checked={selected} onChange={onToggle} /> <span>Pág. {number}</span></label>
        <span className="muted small" title={source?.name}>{source?.name}</span>
      </div>
      <div className="pdfed-thumb-actions">
        <button type="button" className="secondary" onClick={() => onMove(-1)} disabled={number === 1} aria-label="Mover antes"><ArrowLeft size={16} /></button>
        <button type="button" className="secondary" onClick={() => onMove(1)} disabled={number === total} aria-label="Mover después"><ArrowRight size={16} /></button>
        <button type="button" className="secondary" onClick={onRotate} disabled={edited > 0} title={edited ? "Girá la página antes de agregarle cosas" : "Girar"} aria-label="Girar"><RotateCw size={16} /></button>
        <button type="button" className="secondary" onClick={onRemove} aria-label="Borrar la página"><Trash2 size={16} /></button>
      </div>
    </li>
  );
}

// Algo agregado sobre la página: se arrastra para moverlo y con la esquina se agranda.
function OverlayItem({ item, asset, scale, selected, onSelect, onChange }) {
  const drag = useRef(null);
  const start = (event, mode) => {
    event.stopPropagation();
    event.preventDefault();
    onSelect();
    const box = event.currentTarget.closest(".pdfed-stage")?.getBoundingClientRect();
    if (!box) return;
    drag.current = { mode, x0: event.clientX, y0: event.clientY, item: { ...item }, box };
    const move = (ev) => {
      const d = drag.current;
      if (!d) return;
      const dx = (ev.clientX - d.x0) / d.box.width;
      const dy = (ev.clientY - d.y0) / d.box.height;
      if (d.mode === "move") {
        onChange({ x: clamp(d.item.x + dx, 0, 1 - d.item.w), y: clamp(d.item.y + dy, 0, 1 - d.item.h) });
      } else if (d.item.type === "text") {
        const factor = clamp((d.item.w + dx) / d.item.w, 0.3, 6);
        onChange({ size: Math.round(clamp(d.item.size * factor, 6, 96)) });
      } else if (d.item.type === "cover") {
        onChange({ w: clamp(d.item.w + dx, ITEM_MIN, 1 - d.item.x), h: clamp(d.item.h + dy, ITEM_MIN, 1 - d.item.y) });
      } else {
        const w = clamp(d.item.w + dx, ITEM_MIN, 1 - d.item.x);
        const h = Math.min(1 - d.item.y, w * (d.item.h / d.item.w));
        onChange({ w: h * (d.item.w / d.item.h), h });
      }
    };
    const end = () => {
      drag.current = null;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  };
  const style = { left: `${item.x * 100}%`, top: `${item.y * 100}%`, width: `${item.w * 100}%`, height: `${item.h * 100}%` };
  return (
    <div className={`pdfed-item is-${item.type}${selected ? " is-selected" : ""}`} style={style} onPointerDown={(event) => start(event, "move")} role="button" tabIndex={0} aria-label={item.type === "text" ? `Texto: ${item.text}` : "Elemento agregado"} onKeyDown={(event) => { if (event.key === "Enter") onSelect(); }}>
      {item.type === "text" && <span className="pdfed-item-text" style={{ fontSize: `${item.size * scale}px` }}>{item.text}</span>}
      {(item.type === "image" || item.type === "pdf") && asset?.url && <img src={asset.url} alt="" draggable={false} />}
      {selected && <span className="pdfed-handle" onPointerDown={(event) => start(event, "resize")} aria-hidden="true" />}
    </div>
  );
}

// Para dibujar la firma con el dedo o el mouse.
function SignaturePad({ onDone, onCancel }) {
  const canvas = useRef(null);
  const drawing = useRef(false);
  const [empty, setEmpty] = useState(true);
  const [keep, setKeep] = useState(true);
  const dialog = useDialogFocus(true, onCancel);
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    c.width = c.clientWidth * ratio;
    c.height = c.clientHeight * ratio;
    const ctx = c.getContext("2d");
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2.4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#10204a";
  }, []);
  const point = (event) => {
    const box = canvas.current.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top];
  };
  const down = (event) => {
    event.preventDefault();
    canvas.current.setPointerCapture?.(event.pointerId);
    drawing.current = true;
    const ctx = canvas.current.getContext("2d");
    ctx.beginPath();
    ctx.moveTo(...point(event));
  };
  const move = (event) => {
    if (!drawing.current) return;
    const ctx = canvas.current.getContext("2d");
    ctx.lineTo(...point(event));
    ctx.stroke();
    setEmpty(false);
  };
  const up = () => { drawing.current = false; };
  const clear = () => {
    const c = canvas.current;
    c.getContext("2d").clearRect(0, 0, c.width, c.height);
    setEmpty(true);
  };
  const done = () => {
    const c = canvas.current;
    // Recorta lo que sobra alrededor de la firma.
    const ctx = c.getContext("2d");
    const { data, width, height } = ctx.getImageData(0, 0, c.width, c.height);
    let minX = width; let minY = height; let maxX = 0; let maxY = 0;
    for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3] > 10) { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); }
    }
    if (maxX <= minX || maxY <= minY) return;
    const pad = 8;
    const out = document.createElement("canvas");
    out.width = maxX - minX + pad * 2;
    out.height = maxY - minY + pad * 2;
    out.getContext("2d").drawImage(c, minX - pad, minY - pad, out.width, out.height, 0, 0, out.width, out.height);
    onDone(out.toDataURL("image/png"), keep);
  };
  return (
    <div className="pdfed-modal" role="dialog" aria-modal="true" aria-label="Dibujar firma" ref={dialog}>
      <div className="pdfed-modal-card">
        <div className="pdfed-modal-head"><h3>Dibujá la firma</h3><button type="button" className="secondary" onClick={onCancel} aria-label="Cerrar"><X size={16} /></button></div>
        <canvas ref={canvas} className="pdfed-pad" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up} />
        <label className="pdfed-check"><input type="checkbox" checked={keep} onChange={(event) => setKeep(event.target.checked)} /> <span>Guardarla en este equipo para la próxima</span></label>
        <div className="pdfed-row">
          <button type="button" className="secondary" onClick={clear}>Borrar y repetir</button>
          <button type="button" className="primary" onClick={done} disabled={empty}><Check size={16} /> Usar esta firma</button>
        </div>
      </div>
    </div>
  );
}

// Elegir firma: las guardadas en este equipo, dibujar una nueva o subir una imagen.
function SignaturePicker({ signatures, onPick, onDraw, onUpload, onForget, onCancel }) {
  const dialog = useDialogFocus(true, onCancel);
  return (
    <div className="pdfed-modal" role="dialog" aria-modal="true" aria-label="Elegir firma" ref={dialog}>
      <div className="pdfed-modal-card">
        <div className="pdfed-modal-head"><h3>Firma</h3><button type="button" className="secondary" onClick={onCancel} aria-label="Cerrar"><X size={16} /></button></div>
        {signatures.length ? (
          <ul className="pdfed-signs">
            {signatures.map((sign) => (
              <li key={sign.id}>
                <button type="button" className="pdfed-sign" onClick={() => onPick(sign)} aria-label="Usar esta firma"><img src={sign.dataUrl} alt="" /></button>
                <button type="button" className="danger-link" onClick={() => onForget(sign.id)}>Olvidar</button>
              </li>
            ))}
          </ul>
        ) : <p className="muted small">Todavía no guardaste firmas en este equipo.</p>}
        <div className="pdfed-row">
          <button type="button" className="primary" onClick={onDraw}><PenLine size={16} /> Dibujar una firma</button>
          <label className="secondary pdfed-file"><ImagePlus size={16} /> Subir foto de la firma<input type="file" accept="image/png,image/jpeg" hidden onChange={(event) => { onUpload(event.target.files?.[0]); event.target.value = ""; }} /></label>
        </div>
        <p className="muted small">Las firmas quedan solo en este equipo (no se suben a ningún lado). Mejor una foto en PNG con fondo transparente.</p>
      </div>
    </div>
  );
}

// Editor de una página: la página grande y encima lo que se agrega.
function PageEditor({ page, source, number, assets, signatures, onItems, onAddAsset, onSignatures, onClose, onError }) {
  const holder = useRef(null);
  const stageRef = useRef(null);
  const [dims, setDims] = useState(null); // tamaño de la página como se ve, en puntos
  const [cssWidth, setCssWidth] = useState(0);
  const [selected, setSelected] = useState("");
  const [picker, setPicker] = useState(false);
  const [drawing, setDrawing] = useState(false);
  const rotation = totalRotation(source, page);
  const items = page.items || [];
  const dialog = useDialogFocus(!picker && !drawing, onClose);

  useEffect(() => {
    let alive = true;
    const el = holder.current;
    if (!el || !source?.render) return undefined;
    const maxWidth = Math.min(900, (typeof window !== "undefined" ? window.innerWidth : 900) - 32);
    renderPage(source.render, page.index, { rotation, maxWidth })
      .then(({ canvas, width, height }) => { if (alive && el) { el.replaceChildren(canvas); setDims({ width, height }); } })
      .catch(() => { if (alive) onError("No se pudo dibujar la página."); });
    return () => { alive = false; };
  }, [source, page.index, rotation, onError]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(() => setCssWidth(el.clientWidth));
    observer.observe(el);
    setCssWidth(el.clientWidth);
    return () => observer.disconnect();
  }, [dims]);

  const scale = dims && cssWidth ? cssWidth / dims.width : 1;
  const update = (id, patch) => onItems(items.map((item) => {
    if (item.id !== id) return item;
    const next = { ...item, ...patch };
    if (next.type === "text" && dims && ("text" in patch || "size" in patch)) {
      const size = textBoxSize(next.text, next.size, dims.width, dims.height, (line) => measureLine(line, next.size));
      next.w = size.w; next.h = size.h;
      next.x = clamp(next.x, 0, 1 - next.w); next.y = clamp(next.y, 0, 1 - next.h);
    }
    return next;
  }));
  const add = (item) => {
    const full = { id: newId(), ...item };
    onItems([...items, full]);
    setSelected(full.id);
  };
  const addText = () => {
    if (!dims) return;
    const size = 12;
    const text = "Escribí acá";
    const box = textBoxSize(text, size, dims.width, dims.height, (line) => measureLine(line, size));
    add({ type: "text", text, size, x: 0.1, y: 0.1, ...box });
  };
  const addCover = () => add({ type: "cover", x: 0.3, y: 0.4, w: 0.3, h: 0.05 });
  const addAssetItem = (assetId, ratio, type = "image", width = 0.3) => {
    if (!dims) return;
    const w = width;
    const h = Math.min(0.9, w * ratio * (dims.width / dims.height));
    add({ type, asset: assetId, x: 0.5 - w / 2, y: 0.6, w, h: Math.max(ITEM_MIN, h) });
  };
  const fromDataUrl = async (dataUrl, type = "image", width = 0.25) => {
    const id = onAddAsset({ bytes: dataUrlBytes(dataUrl), kind: dataUrl.startsWith("data:image/png") ? "png" : "jpg", url: dataUrl });
    addAssetItem(id, await imageRatio(dataUrl), type, width);
  };
  const uploadImage = async (file, width = 0.3) => {
    if (!file) return;
    const bytes = await fileBytes(file);
    const kind = fileKind(bytes);
    if (kind !== "png" && kind !== "jpg") { onError("La imagen tiene que ser PNG o JPG."); return; }
    const url = bytesToDataUrl(bytes, kind === "png" ? "image/png" : "image/jpeg");
    const id = onAddAsset({ bytes, kind, url });
    addAssetItem(id, await imageRatio(url), "image", width);
  };
  const uploadPdf = async (file) => {
    if (!file) return;
    try {
      const bytes = await fileBytes(file);
      if (fileKind(bytes) !== "pdf") { onError("Elegí un archivo PDF."); return; }
      const doc = await openForRender(bytes);
      const { canvas } = await renderPage(doc, 0, { maxWidth: 500 });
      const url = canvas.toDataURL("image/png");
      const id = onAddAsset({ bytes, kind: "pdf", page: 0, url });
      addAssetItem(id, canvas.height / canvas.width, "pdf", 0.4);
    } catch { onError("No se pudo abrir ese PDF."); }
  };
  const current = items.find((item) => item.id === selected);
  const covered = items.some((item) => item.type === "cover");

  return (
    <div className="pdfed-modal pdfed-editor" role="dialog" aria-modal="true" aria-label={`Editar la página ${number}`} ref={dialog}>
      <div className="pdfed-editor-card">
        <div className="pdfed-modal-head">
          <h3>Página {number}</h3>
          <button type="button" className="primary" onClick={onClose}><Check size={16} /> Listo</button>
        </div>
        <div className="pdfed-tools" aria-label="Agregar a la página">
          <button type="button" className="secondary" onClick={addText}><Type size={16} /> Texto</button>
          <button type="button" className="secondary" onClick={() => setPicker(true)}><PenLine size={16} /> Firma</button>
          <label className="secondary pdfed-file"><ImagePlus size={16} /> Imagen<input type="file" accept="image/png,image/jpeg" hidden onChange={(event) => { uploadImage(event.target.files?.[0]); event.target.value = ""; }} /></label>
          <label className="secondary pdfed-file"><FileText size={16} /> Otro PDF<input type="file" accept="application/pdf" hidden onChange={(event) => { uploadPdf(event.target.files?.[0]); event.target.value = ""; }} /></label>
          <button type="button" className="secondary" onClick={addCover}><EyeOff size={16} /> Tapar</button>
        </div>
        {current && (
          <div className="pdfed-selected">
            {current.type === "text" && (
              <>
                <label className="pdfed-field"><span>Texto</span><textarea rows={2} value={current.text} onChange={(event) => update(current.id, { text: event.target.value })} /></label>
                <label className="pdfed-field pdfed-size"><span>Tamaño</span><input type="number" min={6} max={96} value={current.size} onChange={(event) => update(current.id, { size: clamp(Number(event.target.value) || 12, 6, 96) })} /></label>
              </>
            )}
            {current.type === "cover" && <p className="muted small">Arrastralo sobre lo que querés tapar y agrandalo con la esquina.</p>}
            {(current.type === "image" || current.type === "pdf") && <p className="muted small">Arrastralo a su lugar y agrandalo con la esquina.</p>}
            <button type="button" className="danger-link" onClick={() => { onItems(items.filter((item) => item.id !== current.id)); setSelected(""); }}><Trash2 size={14} /> Sacar</button>
          </div>
        )}
        {covered && <p className="pdfed-note small">Lo tapado se borra de verdad: esta página se guarda como imagen (no se puede copiar el texto de abajo).</p>}
        <div className="pdfed-stage-wrap">
          <div className="pdfed-stage" ref={stageRef} onPointerDown={() => setSelected("")}>
            <span ref={holder} className="pdfed-canvas" />
            {dims && items.map((item) => (
              <OverlayItem key={item.id} item={item} asset={assets[item.asset]} scale={scale} selected={item.id === selected} onSelect={() => setSelected(item.id)} onChange={(patch) => update(item.id, patch)} />
            ))}
          </div>
        </div>
      </div>
      {picker && !drawing && (
        <SignaturePicker
          signatures={signatures}
          onCancel={() => setPicker(false)}
          onPick={(sign) => { setPicker(false); fromDataUrl(sign.dataUrl, "image", 0.25); }}
          onDraw={() => setDrawing(true)}
          onUpload={(file) => { setPicker(false); uploadImage(file, 0.25); }}
          onForget={(id) => onSignatures(signatures.filter((sign) => sign.id !== id))}
        />
      )}
      {drawing && (
        <SignaturePad
          onCancel={() => setDrawing(false)}
          onDone={(dataUrl, keep) => {
            setDrawing(false); setPicker(false);
            if (keep) onSignatures([{ id: newId(), dataUrl, at: new Date().toISOString() }, ...signatures]);
            fromDataUrl(dataUrl, "image", 0.25);
          }}
        />
      )}
    </div>
  );
}

// Campos del formulario de cada archivo.
function FormFields({ sources, values, onChange }) {
  const withFields = sources.map((source, src) => ({ source, src })).filter(({ source }) => source.info.fields.length);
  if (!withFields.length) return null;
  return (
    <section className="panel pdfed-form" aria-label="Formulario del PDF">
      <h3>Completar el formulario</h3>
      <p className="muted small">Al descargar, los campos quedan fijos con lo que escribas.</p>
      {withFields.map(({ source, src }) => (
        <div key={src} className="pdfed-form-group">
          {withFields.length > 1 && <h4>{source.name}</h4>}
          {source.info.fields.map((field) => {
            const value = values[src]?.[field.name] ?? field.value;
            const set = (next) => onChange(src, field.name, next);
            return (
              <label key={field.name} className={`pdfed-field${field.type === "check" ? " is-check" : ""}`}>
                <span>{field.name}</span>
                {field.type === "check" && <input type="checkbox" checked={Boolean(value)} onChange={(event) => set(event.target.checked)} />}
                {field.type === "text" && <input type="text" value={value || ""} onChange={(event) => set(event.target.value)} />}
                {field.type === "choice" && (
                  <select value={value || ""} onChange={(event) => set(event.target.value)}>
                    <option value="">—</option>
                    {(field.options || []).map((option) => <option key={option} value={option}>{option}</option>)}
                  </select>
                )}
              </label>
            );
          })}
        </div>
      ))}
    </section>
  );
}

function Recents({ items, onOpen, onRemove }) {
  if (!items.length) return null;
  return (
    <section className="panel pdfed-recents" aria-label="Documentos recientes">
      <h3>Recientes en este equipo</h3>
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            <div><strong>{item.name}</strong><div className="muted small">{new Date(item.at).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" })} · {formatSize(item.size)}</div></div>
            <div className="pdfed-row">
              <button type="button" className="secondary" onClick={() => onOpen(item)}>Abrir</button>
              <button type="button" className="secondary" onClick={() => downloadBytes(item.bytes, item.name)} aria-label={`Descargar ${item.name}`}><Download size={16} /></button>
              <button type="button" className="danger-link" onClick={() => onRemove(item.id)}>Borrar</button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function PdfEditor() {
  const [sources, setSources] = useState([]);
  const [pages, setPages] = useState([]);
  const [assets, setAssets] = useState({});
  const [formValues, setFormValues] = useState({});
  const [selected, setSelected] = useState(() => new Set());
  const [editing, setEditing] = useState("");
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState(null);
  const [compress, setCompress] = useState(false);
  const [name, setName] = useState("");
  const [recents, setRecents] = useState([]);
  const [signatures, setSignatures] = useState(() => readSignatures());
  const sourcesRef = useRef([]);

  useEffect(() => { listRecents().then(setRecents); }, []);
  const onError = useCallback((text) => setMessage({ kind: "error", text }), []);

  const addFiles = async (fileList) => {
    const files = [...(fileList || [])];
    if (!files.length) return;
    setMessage(null);
    const added = [];
    for (const [i, file] of files.entries()) {
      setBusy(`Abriendo ${i + 1} de ${files.length}…`);
      try {
        if (file.size > MAX_FILE_MB * 1048576) throw new Error(`«${file.name}» pesa más de ${MAX_FILE_MB} MB.`);
        // Los recientes llegan como { data } (Uint8Array). OJO: File ya trae un método bytes(), no usar ese nombre.
        let bytes = file.data instanceof Uint8Array ? file.data : await fileBytes(file);
        const kind = fileKind(bytes);
        if (kind === "png" || kind === "jpg") bytes = await imageToPdf(bytes);
        else if (kind !== "pdf") throw new Error(`«${file.name}» no es un PDF ni una foto (PNG o JPG).`);
        const info = await readSource(bytes);
        let render;
        try { render = await openForRender(bytes); } catch (error) {
          throw new Error(/password/i.test(String(error?.name || error?.message)) ? `«${file.name}» tiene contraseña: quitásela antes.` : `No se pudo abrir «${file.name}».`);
        }
        added.push({ name: file.name, bytes, info, render });
      } catch (error) {
        setMessage({ kind: "error", text: error?.message || `No se pudo abrir «${file.name}».` });
      }
    }
    if (added.length) {
      const base = sourcesRef.current.length;
      sourcesRef.current = [...sourcesRef.current, ...added];
      setSources(sourcesRef.current);
      setPages((list) => [...list, ...added.flatMap((source, i) => pagesOf(base + i, source.info.pageCount))]);
      setName((current) => current || `${added[0].name.replace(/\.(pdf|png|jpe?g)$/i, "")} (editado)`);
    }
    setBusy("");
  };

  const reset = () => {
    if (pages.length && !window.confirm("¿Cerrar todo? Lo que no descargaste se pierde.")) return;
    sources.forEach((source) => source.render?.destroy?.());
    sourcesRef.current = [];
    setSources([]); setPages([]); setAssets({}); setFormValues({}); setSelected(new Set()); setName(""); setMessage(null);
  };

  const download = async (onlySelected = false) => {
    const list = onlySelected ? pages.filter((page) => selected.has(page.key)) : pages;
    if (!list.length) return;
    setBusy(compress ? "Achicando y armando el PDF…" : "Armando el PDF…");
    setMessage(null);
    try {
      const file = outputName(name, onlySelected ? `(${list.length} ${list.length === 1 ? "página" : "páginas"})` : "");
      const bytes = await buildPdf({
        sources, pages: list, assets, formValues, compress, title: name,
        rasterize: rasterizer(compress ? { dpi: 110, quality: 0.62 } : { dpi: 150, quality: 0.85 }),
      });
      downloadBytes(bytes, file);
      const original = sources.reduce((sum, source) => sum + source.bytes.length, 0);
      const sizeNote = !compress ? "" : bytes.length < original ? `, antes ${formatSize(original)}` : "; ya era liviano, no se pudo achicar más";
      setMessage({ kind: "ok", text: `Listo: ${file} (${formatSize(bytes.length)}${sizeNote}).` });
      if (await addRecent({ name: file, bytes })) setRecents(await listRecents());
    } catch (error) {
      setMessage({ kind: "error", text: error?.message || "No se pudo armar el PDF." });
    }
    setBusy("");
  };

  const toggle = (key) => setSelected((current) => {
    const next = new Set(current);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });
  const updateSignatures = (list) => { setSignatures(list); saveSignatures(list); };
  const addAsset = (asset) => {
    const id = newId();
    setAssets((current) => ({ ...current, [id]: asset }));
    return id;
  };
  const editingIndex = pages.findIndex((page) => page.key === editing);
  const editingPage = editingIndex >= 0 ? pages[editingIndex] : null;
  const setItems = (items) => setPages((list) => list.map((page) => (page.key === editing ? { ...page, items } : page)));
  const selectedCount = pages.filter((page) => selected.has(page.key)).length;
  const coveredPages = useMemo(() => pages.filter((page) => (page.items || []).some((item) => item.type === "cover")).length, [pages]);

  return (
    <div className="pdfed">
      <section className="panel pdfed-head">
        <div className="pdfed-head-text">
          <h2>Editor de PDF</h2>
          <p className="muted small">Todo pasa en este equipo: los archivos no se suben a ningún lado. Abrí uno o varios PDF (o fotos), ordená, girá o borrá páginas, firmá, escribí, tapá y descargá.</p>
        </div>
        <div className="pdfed-row">
          <label className="primary pdfed-file"><FileUp size={16} /> {sources.length ? "Sumar archivos" : "Abrir PDF o fotos"}<input type="file" accept="application/pdf,image/png,image/jpeg" multiple hidden onChange={(event) => { addFiles(event.target.files); event.target.value = ""; }} /></label>
          {sources.length > 0 && <button type="button" className="secondary" onClick={reset}><X size={16} /> Cerrar todo</button>}
        </div>
        {busy && <p className="muted small" role="status">{busy}</p>}
        {message && <p className={message.kind === "error" ? "form-notice" : "pdfed-ok small"} role={message.kind === "error" ? "alert" : "status"}>{message.text}</p>}
      </section>

      {!pages.length && !busy && (
        <section className="panel pdfed-empty">
          <FilePlus2 size={28} aria-hidden="true" />
          <p>Abrí un PDF para empezar. Con varios archivos se unen en uno solo, en el orden que elijas.</p>
        </section>
      )}

      {pages.length > 0 && (
        <>
          <section className="panel">
            <div className="pdfed-bar">
              <strong>{pages.length} {pages.length === 1 ? "página" : "páginas"}</strong>
              <span className="muted small">Tocá una página para escribir, firmar o tapar.</span>
              {selectedCount > 0 && (
                <div className="pdfed-row">
                  <span className="small">{selectedCount} elegidas</span>
                  <button type="button" className="secondary" onClick={() => download(true)} disabled={Boolean(busy)}><Scissors size={16} /> Descargar solo esas</button>
                  <button type="button" className="secondary" onClick={() => { setPages((list) => list.filter((page) => !selected.has(page.key))); setSelected(new Set()); }}><Trash2 size={16} /> Borrar esas</button>
                  <button type="button" className="danger-link" onClick={() => setSelected(new Set())}>Ninguna</button>
                </div>
              )}
            </div>
            <ol className="pdfed-grid">
              {pages.map((page, i) => (
                <PageThumb
                  key={page.key}
                  page={page}
                  source={sources[page.src]}
                  assets={assets}
                  number={i + 1}
                  total={pages.length}
                  selected={selected.has(page.key)}
                  onToggle={() => toggle(page.key)}
                  onMove={(delta) => setPages((list) => movePage(list, i, i + delta))}
                  onRotate={() => setPages((list) => rotatePage(list, i, 90))}
                  onRemove={() => setPages((list) => removePage(list, i))}
                  onEdit={() => setEditing(page.key)}
                />
              ))}
            </ol>
          </section>

          <FormFields sources={sources} values={formValues} onChange={(src, field, value) => setFormValues((current) => ({ ...current, [src]: { ...(current[src] || {}), [field]: value } }))} />

          <section className="panel pdfed-save">
            <label className="pdfed-field"><span>Nombre del archivo</span><input type="text" value={name} onChange={(event) => setName(event.target.value)} placeholder="documento" /></label>
            <label className="pdfed-check"><input type="checkbox" checked={compress} onChange={(event) => setCompress(event.target.checked)} /> <span>Achicar el archivo (las páginas pasan a ser imagen: pesa menos, pero el texto no se puede copiar)</span></label>
            {coveredPages > 0 && <p className="pdfed-note small">{coveredPages === 1 ? "1 página tiene" : `${coveredPages} páginas tienen`} algo tapado: se guarda como imagen para que no se pueda recuperar.</p>}
            <button type="button" className="primary" onClick={() => download(false)} disabled={Boolean(busy)}><Download size={16} /> Descargar PDF</button>
          </section>
        </>
      )}

      <Recents
        items={recents}
        onOpen={(item) => addFiles([{ name: item.name, size: item.size, data: item.bytes }])}
        onRemove={async (id) => { await removeRecent(id); setRecents(await listRecents()); }}
      />

      {editingPage && (
        <PageEditor
          page={editingPage}
          source={sources[editingPage.src]}
          number={editingIndex + 1}
          assets={assets}
          signatures={signatures}
          onItems={setItems}
          onAddAsset={addAsset}
          onSignatures={updateSignatures}
          onClose={() => setEditing("")}
          onError={onError}
        />
      )}
    </div>
  );
}
