import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, Download, Eraser, EyeOff, FilePlus2, FileText, FileUp, ImagePlus, Lock, LockOpen, Minus, PenLine, Plus, Replace, RotateCw, Scissors, SquareDashedMousePointer, Trash2, Type, X } from "lucide-react";
import {
  MAX_FILE_MB, buildPdf, coversForWords, displaySize, expandToLines, fileKind, formatSize, imageToPdf, movePage, norm,
  outputName, pageImageName, pagesOf, readSource, removePage, resizeRect, rotateItem, rotatePage, setSizeMm, sizeMm,
  textBoxSize, wordsInRect, zipFiles,
} from "./pdf-editor.mjs";
import {
  addRecent, dataUrlBytes, downloadBytes, fileBytes, listRecents, openForRender, pageWords, pdfPageForInsert, pdfToImages,
  rasterizer, readSignatures, removeRecent, renderPage, saveSignatures,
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
  const info = source?.info?.pages?.[page.index] || { width: 1, height: 1 };
  const view = displaySize(info.width, info.height, rotation);
  return (
    <li className={`pdfed-thumb${selected ? " is-selected" : ""}`}>
      <button type="button" className="pdfed-thumb-img" onClick={onEdit} aria-label={`Editar la página ${number}`}>
        <span className="pdfed-thumb-page">
          <span ref={holder} className="pdfed-canvas" />
          {(page.items || []).map((item) => (
            <span key={item.id} className={`pdfed-mini is-${item.type}`} style={{ background: item.type === "cover" ? item.color || "#fff" : undefined, left: `${item.x * 100}%`, top: `${item.y * 100}%`, width: `${item.w * 100}%`, height: `${item.h * 100}%` }}>
              {(item.type === "image" || item.type === "pdf") && assets[item.asset]?.url ? <img src={assets[item.asset].url} alt="" style={rotatedImgStyle(item, view.width, view.height)} /> : null}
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

// Imagen girada dentro de su recuadro: el recuadro es lo que ocupa COMO SE VE; la imagen va derecha y se gira con CSS.
function rotatedImgStyle(item, pageW, pageH) {
  const r = norm(item.rotate || 0);
  if (!r) return undefined;
  if (r === 180) return { transform: "rotate(180deg)" };
  const ratio = (item.h * pageH) / Math.max(1e-9, item.w * pageW); // alto/ancho del recuadro, en puntos
  return { position: "absolute", left: "50%", top: "50%", width: `${ratio * 100}%`, height: `${100 / ratio}%`, transform: `translate(-50%, -50%) rotate(${r}deg)` };
}

const CORNERS = ["nw", "ne", "sw", "se"];

// Algo agregado sobre la página: se arrastra para moverlo y con las esquinas se agranda o achica.
// Imagen, firma y PDF mantienen la proporción (salvo con el candado abierto o apretando Shift).
function OverlayItem({ item, asset, scale, dims, keepRatio, selected, onSelect, onChange }) {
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
      } else {
        const lock = d.item.type === "cover" ? ev.shiftKey : (keepRatio !== ev.shiftKey);
        onChange(resizeRect(d.item, d.mode, dx, dy, { keepRatio: lock, pageW: dims.width, pageH: dims.height, min: ITEM_MIN }));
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
  if (item.type === "cover") style.background = item.color || "#ffffff";
  const label = item.type === "text" ? `Texto: ${item.text}` : item.type === "cover" ? "Tapado" : item.type === "pdf" ? "PDF insertado" : "Imagen";
  return (
    <div className={`pdfed-item is-${item.type}${selected ? " is-selected" : ""}`} style={style} onPointerDown={(event) => start(event, "move")} role="button" tabIndex={0} aria-label={label} aria-pressed={selected} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onSelect(); } }}>
      {item.type === "text" && <span className="pdfed-item-text" style={{ fontSize: `${item.size * scale}px` }}>{item.text}</span>}
      {(item.type === "image" || item.type === "pdf") && asset?.url && <img src={asset.url} alt="" draggable={false} style={rotatedImgStyle(item, dims.width, dims.height)} />}
      {selected && item.type === "text" && <span className="pdfed-handle is-se" onPointerDown={(event) => start(event, "resize")} aria-hidden="true" />}
      {selected && item.type !== "text" && CORNERS.map((corner) => (
        <span key={corner} className={`pdfed-handle is-${corner}`} onPointerDown={(event) => start(event, corner)} aria-hidden="true" />
      ))}
    </div>
  );
}

// «Seleccionar texto»: tocar una palabra la elige (o la saca); arrastrar un recuadro elige todo lo que toca.
function TextSelectLayer({ words, chosen, onChoose }) {
  const [band, setBand] = useState(null);
  const drag = useRef(null);
  const at = (event) => {
    const box = event.currentTarget.getBoundingClientRect();
    return { x: clamp((event.clientX - box.left) / box.width, 0, 1), y: clamp((event.clientY - box.top) / box.height, 0, 1), box };
  };
  const down = (event) => {
    event.stopPropagation();
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const p = at(event);
    drag.current = { x: p.x, y: p.y, moved: false, add: event.shiftKey || event.ctrlKey || event.metaKey };
  };
  const move = (event) => {
    const d = drag.current;
    if (!d) return;
    const p = at(event);
    if (!d.moved && Math.hypot((p.x - d.x) * p.box.width, (p.y - d.y) * p.box.height) < 6) return;
    d.moved = true;
    setBand({ x: Math.min(d.x, p.x), y: Math.min(d.y, p.y), w: Math.abs(p.x - d.x), h: Math.abs(p.y - d.y) });
  };
  const up = (event) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.moved && band) {
      const hit = wordsInRect(words, band).map((w) => w.id);
      onChoose(new Set([...(d.add ? chosen : []), ...hit]));
    } else {
      const p = at(event);
      const word = words.find((w) => p.x >= w.x && p.x <= w.x + w.w && p.y >= w.y && p.y <= w.y + w.h);
      if (word) {
        const next = new Set(chosen);
        if (next.has(word.id)) next.delete(word.id); else next.add(word.id);
        onChoose(next);
      }
    }
    setBand(null);
  };
  return (
    <div className="pdfed-textlayer" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { drag.current = null; setBand(null); }}>
      {words.map((w) => (
        <span key={w.id} className={`pdfed-word${chosen.has(w.id) ? " is-chosen" : ""}`} style={{ left: `${w.x * 100}%`, top: `${w.y * 100}%`, width: `${w.w * 100}%`, height: `${w.h * 100}%` }} />
      ))}
      {band && <span className="pdfed-band" style={{ left: `${band.x * 100}%`, top: `${band.y * 100}%`, width: `${band.w * 100}%`, height: `${band.h * 100}%` }} />}
    </div>
  );
}

// Elegir qué página de otro PDF se inserta (si tiene más de una).
function PdfPagePicker({ doc, onPick, onCancel }) {
  const dialog = useDialogFocus(true, onCancel);
  const count = Math.min(doc.numPages, 40);
  return (
    <div className="pdfed-modal" role="dialog" aria-modal="true" aria-label="Elegir la página a insertar" ref={dialog}>
      <div className="pdfed-modal-card is-wide">
        <div className="pdfed-modal-head"><h3>¿Qué página insertás?</h3><button type="button" className="secondary" onClick={onCancel} aria-label="Cerrar"><X size={16} /></button></div>
        <p className="muted small">Ese PDF tiene {doc.numPages} páginas. Tocá la que querés poner encima.{doc.numPages > count ? ` Se muestran las primeras ${count}.` : ""}</p>
        <ol className="pdfed-pick">
          {Array.from({ length: count }, (_, index) => <PickThumb key={index} doc={doc} index={index} onPick={() => onPick(index)} />)}
        </ol>
      </div>
    </div>
  );
}

function PickThumb({ doc, index, onPick }) {
  const holder = useRef(null);
  useEffect(() => {
    let alive = true;
    const el = holder.current;
    renderPage(doc, index, { maxWidth: 120 }).then(({ canvas }) => { if (alive && el) el.replaceChildren(canvas); }).catch(() => {});
    return () => { alive = false; };
  }, [doc, index]);
  return (
    <li><button type="button" className="pdfed-pick-btn" onClick={onPick} aria-label={`Insertar la página ${index + 1}`}><span ref={holder} className="pdfed-canvas" /><span className="small">Pág. {index + 1}</span></button></li>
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

// Un número en milímetros que se edita tranquilo (se aplica al salir del campo o con Enter).
function MmField({ label, value, onCommit }) {
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState(false);
  const shown = editing ? draft : String(Math.round(value * 10) / 10).replace(".", ",");
  const commit = () => {
    setEditing(false);
    const n = Number(String(draft).replace(",", "."));
    if (n > 0) onCommit(n);
  };
  return (
    <label className="pdfed-field pdfed-mm">
      <span>{label}</span>
      <span className="pdfed-mm-input">
        <input type="text" inputMode="decimal" value={shown} onFocus={() => { setEditing(true); setDraft(shown); }} onChange={(event) => setDraft(event.target.value)} onBlur={commit} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); commit(); event.currentTarget.blur(); } }} />
        <span aria-hidden="true">mm</span>
      </span>
    </label>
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
  const [pdfPick, setPdfPick] = useState(null); // { doc, bytes } cuando el PDF a insertar tiene varias páginas
  const [keepRatio, setKeepRatio] = useState(true);
  const [mode, setMode] = useState("edit"); // 'edit' | 'text'
  const [words, setWords] = useState(null);
  const [chosen, setChosen] = useState(() => new Set());
  const [coverColor, setCoverColor] = useState("#ffffff");
  const [replaceText, setReplaceText] = useState("");
  const rotation = totalRotation(source, page);
  const items = page.items || [];
  const dialog = useDialogFocus(!picker && !drawing && !pdfPick, onClose);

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

  // El texto de la página se lee recién al entrar a «Seleccionar texto».
  useEffect(() => {
    if (mode !== "text" || words || !source?.render) return undefined;
    let alive = true;
    pageWords(source.render, page.index, rotation)
      .then((list) => { if (alive) setWords(list); })
      .catch(() => { if (alive) setWords([]); });
    return () => { alive = false; };
  }, [mode, words, source, page.index, rotation]);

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
  const replaceItem = (id, next) => onItems(items.map((item) => (item.id === id ? next : item)));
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
    setMode("edit");
    add({ type: "text", text, size, x: 0.1, y: 0.1, ...box });
  };
  const addCover = () => { setMode("edit"); add({ type: "cover", color: coverColor, x: 0.3, y: 0.4, w: 0.3, h: 0.05 }); };
  // ratio = alto/ancho de lo que se ve (en puntos).
  const addAssetItem = (assetId, ratio, type = "image", width = 0.3, rotate = 0) => {
    if (!dims) return;
    let w = width;
    let h = w * ratio * (dims.width / dims.height);
    if (h > 0.9) { w *= 0.9 / h; h = 0.9; }
    setMode("edit");
    add({ type, asset: assetId, rotate, x: clamp(0.5 - w / 2, 0, 1 - w), y: clamp(0.55, 0, 1 - Math.max(ITEM_MIN, h)), w, h: Math.max(ITEM_MIN, h) });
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
  const insertPdfPage = async (doc, bytes, index) => {
    try {
      const info = await pdfPageForInsert(doc, index);
      const id = onAddAsset({ bytes, kind: "pdf", page: index, clip: info.clip, url: info.url });
      const turned = norm(info.rotation) % 180 !== 0;
      addAssetItem(id, turned ? 1 / info.ratio : info.ratio, "pdf", 0.4, norm(info.rotation));
    } catch { onError("No se pudo insertar esa página."); }
  };
  const uploadPdf = async (file) => {
    if (!file) return;
    try {
      const bytes = await fileBytes(file);
      if (fileKind(bytes) !== "pdf") { onError("Elegí un archivo PDF."); return; }
      const doc = await openForRender(bytes);
      if (doc.numPages > 1) setPdfPick({ doc, bytes });
      else await insertPdfPage(doc, bytes, 0);
    } catch { onError("No se pudo abrir ese PDF (¿tiene contraseña?)."); }
  };
  const current = items.find((item) => item.id === selected);
  const covered = items.some((item) => item.type === "cover");
  const resizeBy = (factor) => {
    if (!current || !dims) return;
    const mm = sizeMm(current, dims.width, dims.height);
    replaceItem(current.id, setSizeMm(current, { w: mm.w * factor, h: mm.h * factor }, dims.width, dims.height, false));
  };

  // Seleccionar texto
  const chosenCount = chosen.size;
  const eraseChosen = (withText = "") => {
    if (!chosenCount || !words || !dims) return;
    const covers = coversForWords(words, chosen, { color: coverColor }).map((cover) => ({ id: newId(), ...cover }));
    const extra = [];
    const text = withText.trim();
    if (text && covers[0]) {
      const first = covers[0];
      const size = clamp(Math.round(first.fontSize || 12), 6, 96);
      const box = textBoxSize(text, size, dims.width, dims.height, (line) => measureLine(line, size));
      extra.push({ id: newId(), type: "text", text, size, x: clamp(first.x + 0.002, 0, 1 - box.w), y: clamp(first.y + 0.002 + (0.1 * size) / dims.height, 0, 1 - box.h), ...box });
    }
    onItems([...items, ...covers, ...extra]);
    setChosen(new Set());
    setReplaceText("");
  };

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
          <button type="button" className={mode === "text" ? "primary" : "secondary"} aria-pressed={mode === "text"} onClick={() => { setMode(mode === "text" ? "edit" : "text"); setSelected(""); }}><SquareDashedMousePointer size={16} /> Seleccionar texto</button>
        </div>

        {mode === "text" && (
          <div className="pdfed-selected pdfed-textbar" aria-live="polite">
            {words === null && <p className="muted small">Leyendo el texto de la página…</p>}
            {words && !words.length && <p className="muted small">Esta página no tiene texto para elegir (es una foto o un escaneo). Usá «Tapar» y ponelo encima.</p>}
            {words && words.length > 0 && (
              <>
                <p className="small pdfed-textbar-help">{chosenCount ? <strong>{chosenCount} {chosenCount === 1 ? "palabra elegida" : "palabras elegidas"}</strong> : "Tocá las palabras o arrastrá un recuadro sobre lo que querés borrar."}</p>
                <div className="pdfed-row">
                  <button type="button" className="secondary" onClick={() => setChosen(expandToLines(words, chosen))} disabled={!chosenCount}>Todo el renglón</button>
                  <button type="button" className="secondary" onClick={() => setChosen(new Set())} disabled={!chosenCount}>Ninguna</button>
                  <label className="pdfed-color"><span>Fondo</span><input type="color" value={coverColor} onChange={(event) => setCoverColor(event.target.value)} aria-label="Color con el que se tapa" /></label>
                  <button type="button" className="primary" onClick={() => eraseChosen("")} disabled={!chosenCount}><Eraser size={16} /> Borrar</button>
                </div>
                <div className="pdfed-row pdfed-replace">
                  <label className="pdfed-field"><span>Reemplazar por</span><input type="text" value={replaceText} onChange={(event) => setReplaceText(event.target.value)} placeholder="Texto nuevo en el mismo lugar" /></label>
                  <button type="button" className="secondary" onClick={() => eraseChosen(replaceText)} disabled={!chosenCount || !replaceText.trim()}><Replace size={16} /> Reemplazar</button>
                </div>
              </>
            )}
            <p className="pdfed-note small">Lo borrado se tapa con el color de fondo y, al guardar, esta página pasa a ser imagen: el texto borrado no se puede copiar ni recuperar.</p>
          </div>
        )}

        {mode === "edit" && current && (
          <div className="pdfed-selected">
            {current.type === "text" && (
              <>
                <label className="pdfed-field"><span>Texto</span><textarea rows={2} value={current.text} onChange={(event) => update(current.id, { text: event.target.value })} /></label>
                <label className="pdfed-field pdfed-size"><span>Tamaño</span><input type="number" min={6} max={96} value={current.size} onChange={(event) => update(current.id, { size: clamp(Number(event.target.value) || 12, 6, 96) })} /></label>
              </>
            )}
            {current.type !== "text" && dims && (
              <>
                <p className="muted small pdfed-selected-help">{current.type === "cover" ? "Arrastralo sobre lo que querés tapar y agrandalo con las esquinas." : "Arrastralo a su lugar y agrandalo con las esquinas (con el candado abierto, o apretando Shift, cambia la forma)."}</p>
                <MmField label="Ancho" value={sizeMm(current, dims.width, dims.height).w} onCommit={(w) => replaceItem(current.id, setSizeMm(current, { w }, dims.width, dims.height, current.type !== "cover" && keepRatio))} />
                <MmField label="Alto" value={sizeMm(current, dims.width, dims.height).h} onCommit={(h) => replaceItem(current.id, setSizeMm(current, { h }, dims.width, dims.height, current.type !== "cover" && keepRatio))} />
                {current.type !== "cover" && (
                  <button type="button" className={keepRatio ? "secondary is-on" : "secondary"} aria-pressed={keepRatio} onClick={() => setKeepRatio(!keepRatio)} title="Mantener proporción">{keepRatio ? <Lock size={16} /> : <LockOpen size={16} />} {keepRatio ? "Proporción fija" : "Forma libre"}</button>
                )}
                <div className="pdfed-row">
                  <button type="button" className="secondary" onClick={() => resizeBy(1 / 1.1)} aria-label="Más chico"><Minus size={16} /></button>
                  <button type="button" className="secondary" onClick={() => resizeBy(1.1)} aria-label="Más grande"><Plus size={16} /></button>
                  {current.type !== "cover" && <button type="button" className="secondary" onClick={() => replaceItem(current.id, rotateItem(current, dims.width, dims.height))}><RotateCw size={16} /> Girar</button>}
                  {current.type === "cover" && <label className="pdfed-color"><span>Color</span><input type="color" value={current.color || "#ffffff"} onChange={(event) => update(current.id, { color: event.target.value })} aria-label="Color del tapado" /></label>}
                </div>
              </>
            )}
            <button type="button" className="danger-link" onClick={() => { onItems(items.filter((item) => item.id !== current.id)); setSelected(""); }}><Trash2 size={14} /> Sacar</button>
          </div>
        )}
        {mode === "edit" && covered && <p className="pdfed-note small">Lo tapado se borra de verdad: esta página se guarda como imagen (no se puede copiar el texto de abajo).</p>}
        <div className="pdfed-stage-wrap">
          <div className={`pdfed-stage${mode === "text" ? " is-text-mode" : ""}`} ref={stageRef} onPointerDown={() => setSelected("")}>
            <span ref={holder} className="pdfed-canvas" />
            {dims && items.map((item) => (
              <OverlayItem key={item.id} item={item} asset={assets[item.asset]} scale={scale} dims={dims} keepRatio={keepRatio} selected={mode === "edit" && item.id === selected} onSelect={() => { setMode("edit"); setSelected(item.id); }} onChange={(patch) => update(item.id, patch)} />
            ))}
            {dims && mode === "text" && words && <TextSelectLayer words={words} chosen={chosen} onChoose={setChosen} />}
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
      {pdfPick && (
        <PdfPagePicker
          doc={pdfPick.doc}
          onCancel={() => setPdfPick(null)}
          onPick={(index) => { const pick = pdfPick; setPdfPick(null); insertPdfPage(pick.doc, pick.bytes, index); }}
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
  const [format, setFormat] = useState("pdf"); // 'pdf' | 'png' | 'jpg'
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
    const asImage = format === "png" || format === "jpg";
    const useCompress = compress && !asImage;
    setBusy(asImage ? "Armando las imágenes…" : useCompress ? "Achicando y armando el PDF…" : "Armando el PDF…");
    setMessage(null);
    try {
      const suffix = onlySelected ? `(${list.length} ${list.length === 1 ? "página" : "páginas"})` : "";
      const bytes = await buildPdf({
        sources, pages: list, assets, formValues, compress: useCompress, title: name,
        rasterize: rasterizer(useCompress ? { dpi: 110, quality: 0.62 } : { dpi: 150, quality: 0.85 }),
      });
      if (asImage) {
        const images = await pdfToImages(bytes, { format, dpi: 150, quality: 0.9 });
        const base = outputName(name, suffix, "pdf").replace(/\.pdf$/, "");
        const type = format === "jpg" ? "image/jpeg" : "image/png";
        if (images.length === 1) {
          const file = pageImageName(base, 0, 1, format);
          downloadBytes(images[0], file, type);
          setMessage({ kind: "ok", text: `Listo: ${file} (${formatSize(images[0].length)}).` });
        } else {
          const zip = zipFiles(images.map((img, i) => ({ name: pageImageName(base, i, images.length, format), bytes: img })));
          const file = outputName(base, "", "zip");
          downloadBytes(zip, file, "application/zip");
          setMessage({ kind: "ok", text: `Listo: ${file} con ${images.length} imágenes ${format.toUpperCase()} (${formatSize(zip.length)}).` });
        }
      } else {
        const file = outputName(name, suffix);
        downloadBytes(bytes, file);
        const original = sources.reduce((sum, source) => sum + source.bytes.length, 0);
        const sizeNote = !useCompress ? "" : bytes.length < original ? `, antes ${formatSize(original)}` : "; ya era liviano, no se pudo achicar más";
        setMessage({ kind: "ok", text: `Listo: ${file} (${formatSize(bytes.length)}${sizeNote}).` });
        if (await addRecent({ name: file, bytes })) setRecents(await listRecents());
      }
    } catch (error) {
      setMessage({ kind: "error", text: error?.message || "No se pudo armar el archivo." });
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
          <p className="muted small">Todo pasa en este equipo: los archivos no se suben a ningún lado. Abrí uno o varios PDF (o fotos), ordená, girá o borrá páginas, firmá, escribí, poné imágenes u otro PDF, borrá texto y guardá en PDF, PNG o JPG.</p>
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
              <span className="muted small">Tocá una página para escribir, firmar, poner una imagen o un PDF, tapar o borrar texto.</span>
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
            <fieldset className="pdfed-format">
              <legend>Guardar como</legend>
              {[["pdf", "PDF"], ["png", "PNG"], ["jpg", "JPG"]].map(([value, label]) => (
                <label key={value} className={`pdfed-format-opt${format === value ? " is-on" : ""}`}><input type="radio" name="pdfed-format" value={value} checked={format === value} onChange={() => setFormat(value)} /> <span>{label}</span></label>
              ))}
            </fieldset>
            {format === "pdf" && <label className="pdfed-check"><input type="checkbox" checked={compress} onChange={(event) => setCompress(event.target.checked)} /> <span>Achicar el archivo (las páginas pasan a ser imagen: pesa menos, pero el texto no se puede copiar)</span></label>}
            {format !== "pdf" && <p className="muted small">Una imagen por página{pages.length > 1 ? `: con ${pages.length} páginas se descarga un ZIP con todas` : ""}.</p>}
            {coveredPages > 0 && <p className="pdfed-note small">{coveredPages === 1 ? "1 página tiene" : `${coveredPages} páginas tienen`} algo tapado o texto borrado: se guarda como imagen para que no se pueda recuperar.</p>}
            <button type="button" className="primary" onClick={() => download(false)} disabled={Boolean(busy)}><Download size={16} /> Descargar {format.toUpperCase()}</button>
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
