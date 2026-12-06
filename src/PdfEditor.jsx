import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown, ArrowUp, Check, ChevronDown, ChevronUp, Download, Eraser, EyeOff, FileImage, FilePlus2, FileText, FileUp,
  FolderOpen, ImagePlus, Lock, LockOpen, Minimize2, Minus, MoveHorizontal, PanelLeft, PanelLeftClose, PenLine, Plus,
  Printer, Redo2, Replace, RotateCcw, RotateCw, Save, Scissors, Signature, SquareDashedMousePointer, Trash2, Type, Undo2,
  X, ZoomIn, ZoomOut,
} from "lucide-react";
import {
  ASCENT, MAX_FILE_MB, PT_PER_MM, PX_PER_PT, buildPdf, coversForWords, displaySize, emptyHistory, expandToLines, fileKind,
  fitWidthZoom, formatSize, historyPush, historyRedo, historyUndo, imageToPdf, insertPages, movePage, movePagesBy, norm,
  outputName, pageImageName, pagesOf, pickPages, readSource, removePages, resizeRect, rotateItem, rotatePages, setSizeMm,
  sizeMm, textBoxSize, wordsInRect, zipFiles, zoomStep,
} from "./pdf-editor.mjs";
import {
  addRecent, dataUrlBytes, downloadBytes, fileBytes, listRecents, openForRender, pageWords, pdfPageForInsert, pdfToImages,
  rasterizer, readSignatures, removeRecent, renderPage, saveSignatures,
} from "./pdf-browser.js";
import { DEFAULT_FONT, FONT_KEYS, STANDARD_FONTS, commonStyle, cssFont, cssFontShorthand, fontLabel, formatPt, normalizeHex, replacementItem } from "./pdf-fonts.mjs";
import { printHtml } from "./print-inline.mjs";
import { DEFAULT_INTENSITY, intensityToThreshold, removeBackground, transparentShare } from "./remove-background.mjs";
import { useDialogFocus } from "./use-dialog-focus.js";

// Editor de PDF (04/12, Felipe: «reemplazar Nitro PDF»). Todo pasa en el navegador: los archivos no se suben a ningún
// lado. Abrir varios PDF o fotos, ordenar, girar, borrar y separar páginas, escribir, firmar, poner una imagen u otro
// PDF (el CAI), tapar (la página tapada se guarda como imagen), completar formularios, achicar y descargar.
// 5/12 (Felipe: «que sea similar a Nitro PDF Pro»): pantalla de trabajo como Nitro 14: cinta con pestañas (Inicio,
// Editar, Firmar, Páginas, Convertir), miniaturas a la izquierda, páginas una debajo de otra con zoom, propiedades de lo
// elegido a la derecha, barra de estado con «Página N de M», deshacer/rehacer y atajos (Ctrl+Z, Ctrl+Y, Supr, Ctrl+S).
// Lógica sin pantalla: src/pdf-editor.mjs (con pruebas). OJO: nunca definir componentes adentro de otro componente.

const ITEM_MIN = 0.03;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const newId = () => `i${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const MOBILE_QUERY = "(max-width: 760px)";

let measureCtx = null;
function measureLine(line, size, font = DEFAULT_FONT) {
  if (typeof document === "undefined") return line.length * size * 0.5;
  if (!measureCtx) measureCtx = document.createElement("canvas").getContext("2d");
  if (!measureCtx) return line.length * size * 0.5;
  measureCtx.font = cssFontShorthand(font, size);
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

const escapeHtml = (text = "") => String(text).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function totalRotation(source, page) {
  return norm((source?.info?.pages?.[page.index]?.rotation || 0) + (page.rotate || 0));
}

// Tamaño de la página COMO SE VE, en puntos.
function pageDims(source, page) {
  const info = source?.info?.pages?.[page.index] || { width: 595, height: 842 };
  return displaySize(info.width, info.height, totalRotation(source, page));
}

function useMediaQuery(query) {
  const get = () => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia(query).matches : false);
  const [matches, setMatches] = useState(get);
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return undefined;
    const list = window.matchMedia(query);
    const on = () => setMatches(list.matches);
    on();
    list.addEventListener?.("change", on);
    return () => list.removeEventListener?.("change", on);
  }, [query]);
  return matches;
}

// ── Cinta (ribbon) ──
// Botón grande con ícono arriba y texto abajo, como en Nitro/Office. Con `onFiles` es un botón para elegir archivos.
function RibbonButton({ icon: Icon, label, onClick, onFiles, accept, multiple = false, disabled = false, active, title, primary = false }) {
  const input = useRef(null);
  const className = `pdfed-rb${active ? " is-on" : ""}${primary ? " is-primary" : ""}`;
  const body = (<><Icon size={22} strokeWidth={1.7} aria-hidden="true" /><span>{label}</span></>);
  if (onFiles) {
    return (
      <>
        <button type="button" className={className} disabled={disabled} title={title || label} onClick={() => input.current?.click()}>{body}</button>
        <input ref={input} type="file" accept={accept} multiple={multiple} hidden onChange={(event) => { const list = [...(event.target.files || [])]; event.target.value = ""; if (list.length) onFiles(list); }} />
      </>
    );
  }
  return <button type="button" className={className} onClick={onClick} disabled={disabled} aria-pressed={active === undefined ? undefined : active} title={title || label}>{body}</button>;
}

function RibbonGroup({ title, children }) {
  return (
    <div className="pdfed-rgroup" role="group" aria-label={title}>
      <div className="pdfed-rgroup-btns">{children}</div>
      <span className="pdfed-rgroup-title" aria-hidden="true">{title}</span>
    </div>
  );
}

// Ícono chico para la barra de acceso rápido y la barra de estado.
function IconButton({ icon: Icon, label, onClick, disabled = false, active }) {
  return (
    <button type="button" className={`pdfed-ib${active ? " is-on" : ""}`} onClick={onClick} disabled={disabled} aria-label={label} title={label} aria-pressed={active === undefined ? undefined : active}>
      <Icon size={18} aria-hidden="true" />
    </button>
  );
}

// ── Miniatura de una página (panel izquierdo) ──
function PageThumb({ page, source, assets, number, selected, current, dropHere, onPick, onToggle, onDragStart, onDragOver, onDrop, onDragEnd }) {
  const holder = useRef(null);
  const rotation = totalRotation(source, page);
  useEffect(() => {
    let alive = true;
    const el = holder.current;
    if (!el || !source?.render) return undefined;
    renderPage(source.render, page.index, { rotation, maxWidth: 132 })
      .then(({ canvas }) => { if (alive && el) el.replaceChildren(canvas); })
      .catch(() => { if (alive && el) el.textContent = "Sin vista previa"; });
    return () => { alive = false; };
  }, [source, page.index, rotation]);
  const edited = (page.items || []).length;
  const view = pageDims(source, page);
  return (
    <li
      className={`pdfed-thumb${selected ? " is-selected" : ""}${current ? " is-current" : ""}${dropHere ? " is-drop" : ""}`}
      draggable
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
    >
      <button type="button" className="pdfed-thumb-img" onClick={onPick} aria-label={`Página ${number}${selected ? ", elegida" : ""}`} aria-current={current ? "page" : undefined}>
        <span className="pdfed-thumb-page" style={{ aspectRatio: `${view.width} / ${view.height}` }}>
          <span ref={holder} className="pdfed-canvas" />
          {(page.items || []).map((item) => (
            <span key={item.id} className={`pdfed-mini is-${item.type}`} style={{ background: item.type === "cover" ? item.color || "#fff" : undefined, left: `${item.x * 100}%`, top: `${item.y * 100}%`, width: `${item.w * 100}%`, height: `${item.h * 100}%` }}>
              {(item.type === "image" || item.type === "pdf") && assets[item.asset]?.url ? <img src={assets[item.asset].url} alt="" style={rotatedImgStyle(item, view.width, view.height)} /> : null}
            </span>
          ))}
        </span>
        {edited ? <span className="pdfed-badge" title={`${edited} ${edited === 1 ? "cosa agregada" : "cosas agregadas"}`}>{edited}</span> : null}
      </button>
      <label className="pdfed-thumb-num">
        <input type="checkbox" checked={selected} onChange={onToggle} aria-label={`Elegir la página ${number}`} />
        <span>{number}</span>
      </label>
    </li>
  );
}

// ── Una página del documento (centro): se dibuja recién cuando está cerca de la vista ──
function PageView({ page, source, number, assets, width, root, textMode, words, chosenIds, selectedId, keepRatio, registerRef, onActivate, onSelectItem, onItemChange, onWords, onChoose }) {
  const holder = useRef(null);
  const box = useRef(null);
  const [near, setNear] = useState(false);
  const rotation = totalRotation(source, page);
  const dims = pageDims(source, page);
  const height = Math.round((width * dims.height) / dims.width);

  useEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    registerRef(page.key, el);
    return () => registerRef(page.key, null);
  }, [page.key, registerRef]);

  useEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    if (typeof IntersectionObserver === "undefined") { setNear(true); return undefined; }
    const observer = new IntersectionObserver((entries) => { if (entries.some((entry) => entry.isIntersecting)) setNear(true); }, { root: root || null, rootMargin: "900px 0px" });
    observer.observe(el);
    return () => observer.disconnect();
  }, [root]);

  // Se vuelve a dibujar al cambiar el zoom o el giro (mientras tanto se estira el dibujo anterior).
  useEffect(() => {
    let alive = true;
    const el = holder.current;
    if (!near || !el || !source?.render || !width) return undefined;
    const timer = setTimeout(() => {
      renderPage(source.render, page.index, { rotation, maxWidth: Math.min(width, 2200), scaleCap: 6 })
        .then(({ canvas }) => { if (alive && el) el.replaceChildren(canvas); })
        .catch(() => { if (alive && el) el.textContent = "No se pudo dibujar la página."; });
    }, 60);
    return () => { alive = false; clearTimeout(timer); };
  }, [near, source, page.index, rotation, width]);

  useEffect(() => {
    if (!textMode || !near || words || !source?.render) return undefined;
    let alive = true;
    pageWords(source.render, page.index, rotation)
      .then((list) => { if (alive) onWords(page.key, list); })
      .catch(() => { if (alive) onWords(page.key, []); });
    return () => { alive = false; };
  }, [textMode, near, words, source, page.index, page.key, rotation, onWords]);

  const scale = width / dims.width;
  const items = page.items || [];
  return (
    <div className="pdfed-page" ref={box} data-key={page.key} aria-label={`Página ${number}`}>
      <div className={`pdfed-stage${textMode ? " is-text-mode" : ""}`} style={{ width: `${width}px`, height: `${height}px` }} onPointerDown={() => onActivate(page.key)}>
        <span ref={holder} className="pdfed-canvas" />
        {items.map((item) => (
          <OverlayItem key={item.id} item={item} asset={assets[item.asset]} scale={scale} dims={dims} keepRatio={keepRatio} selected={!textMode && item.id === selectedId} onSelect={() => onSelectItem(page.key, item.id)} onChange={(patch) => onItemChange(page.key, item.id, patch)} />
        ))}
        {textMode && words && words.length > 0 && <TextSelectLayer words={words} chosen={chosenIds} onChoose={(ids) => onChoose(page.key, ids)} />}
      </div>
      <span className="pdfed-page-num" aria-hidden="true">{number}</span>
    </div>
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
      {item.type === "text" && <span className="pdfed-item-text" style={{ ...cssFont(item.font), fontSize: `${item.size * scale}px`, color: item.color || "#000000" }}>{item.text}</span>}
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


// Quitar fondo (6/12): el papel blanco o casi blanco de una foto, firma o sello pasa a transparente (PNG).
// Procesa en un <canvas> con src/remove-background.mjs; la imagen original queda guardada para deshacer.
function processImage(url, maxSide, options) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight, 1));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const out = removeBackground(data.data, canvas.width, canvas.height, options);
        ctx.putImageData(new ImageData(out, canvas.width, canvas.height), 0, 0);
        resolve({ dataUrl: canvas.toDataURL("image/png"), share: transparentShare(out, canvas.width, canvas.height) });
      } catch (error) { reject(error); }
    };
    img.onerror = () => reject(new Error("No se pudo leer la imagen."));
    img.src = url;
  });
}

function RemoveBackground({ asset, onAsset }) {
  const original = asset.original || asset;
  const [open, setOpen] = useState(false);
  const [intensity, setIntensity] = useState(DEFAULT_INTENSITY);
  const [edgeOnly, setEdgeOnly] = useState(false);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const options = useMemo(() => ({ threshold: intensityToThreshold(intensity), edgeOnly }), [intensity, edgeOnly]);

  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    const timer = setTimeout(() => {
      processImage(original.url, 480, options)
        .then((result) => { if (alive) { setPreview(result); setError(""); } })
        .catch((e) => { if (alive) setError(e.message); });
    }, 120);
    return () => { alive = false; clearTimeout(timer); };
  }, [open, original.url, options]);

  const apply = async () => {
    setBusy(true);
    setError("");
    try {
      const result = await processImage(original.url, 3000, options);
      if (result.share < 0.01) { setError("No se encontró fondo claro para quitar. Probá subir la intensidad."); return; }
      onAsset({ bytes: dataUrlBytes(result.dataUrl), kind: "png", url: result.dataUrl, original: { bytes: original.bytes, kind: original.kind, url: original.url } });
      setOpen(false);
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const undo = () => { onAsset({ bytes: original.bytes, kind: original.kind, url: original.url }); setPreview(null); setError(""); };

  return (
    <div className="pdfed-bg">
      {asset.original && <p className="pdfed-bg-done small">Fondo quitado: la imagen es un PNG con transparencia.</p>}
      {!open ? (
        <div className="pdfed-props-row">
          <button type="button" className="secondary" onClick={() => setOpen(true)}><Eraser size={16} /> {asset.original ? "Cambiar el fondo quitado" : "Quitar fondo"}</button>
          {asset.original && <button type="button" className="secondary" onClick={undo}>Deshacer</button>}
        </div>
      ) : (
        <div className="pdfed-bg-panel">
          <div className="pdfed-bg-compare">
            <figure><img className="pdfed-checker" src={original.url} alt="Antes" /><figcaption className="small">Antes</figcaption></figure>
            <figure>{preview ? <img className="pdfed-checker" src={preview.dataUrl} alt="Después" /> : <span className="pdfed-checker pdfed-bg-wait" />}<figcaption className="small">Después</figcaption></figure>
          </div>
          <label className="pdfed-field"><span>Intensidad: {intensity}</span><input type="range" min="0" max="100" step="1" value={intensity} onChange={(event) => setIntensity(Number(event.target.value))} /></label>
          <label className="pdfed-check"><input type="checkbox" checked={edgeOnly} onChange={(event) => setEdgeOnly(event.target.checked)} /> Solo el fondo que toca el borde (no borra los blancos de adentro del logo)</label>
          {error && <p className="pdfed-note small" role="alert">{error}</p>}
          <div className="pdfed-props-row">
            <button type="button" className="primary" onClick={apply} disabled={busy}>{busy ? "Quitando…" : "Quitar fondo"}</button>
            <button type="button" className="secondary" onClick={() => { setOpen(false); setError(""); }}>Cancelar</button>
            {asset.original && <button type="button" className="secondary" onClick={undo}>Deshacer</button>}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Panel derecho: propiedades de lo elegido ──
function ItemProps({ item, asset, dims, number, keepRatio, onKeepRatio, onPatch, onReplace, onAsset, onRemove }) {
  const typeName = item.type === "text" ? "Texto" : item.type === "cover" ? "Tapado" : item.type === "pdf" ? "PDF insertado" : "Imagen o firma";
  const mm = sizeMm(item, dims.width, dims.height);
  const resizeBy = (factor) => onReplace(setSizeMm(item, { w: mm.w * factor, h: mm.h * factor }, dims.width, dims.height, false));
  return (
    <div className="pdfed-props-body">
      <p className="pdfed-props-kicker">{typeName} · página {number}</p>
      {item.type === "text" && (
        <>
          <label className="pdfed-field"><span>Texto</span><textarea rows={3} value={item.text} onChange={(event) => onPatch({ text: event.target.value }, `text:${item.id}`)} /></label>
          <FontFields font={item.font} size={item.size} color={item.color} onChange={(patch) => onPatch(patch, `font:${item.id}`)} />
          {item.fontNote && <p className="pdfed-font-note small">{item.fontNote}</p>}
        </>
      )}
      {item.type !== "text" && (
        <>
          <p className="muted small">{item.type === "cover" ? "Arrastralo sobre lo que querés tapar y agrandalo con las esquinas." : "Arrastralo a su lugar y agrandalo con las esquinas."}</p>
          <div className="pdfed-props-row">
            <MmField label="Ancho" value={mm.w} onCommit={(w) => onReplace(setSizeMm(item, { w }, dims.width, dims.height, item.type !== "cover" && keepRatio))} />
            <MmField label="Alto" value={mm.h} onCommit={(h) => onReplace(setSizeMm(item, { h }, dims.width, dims.height, item.type !== "cover" && keepRatio))} />
            {item.type !== "cover" && (
              <button type="button" className={`pdfed-lock${keepRatio ? " is-on" : ""}`} aria-pressed={keepRatio} onClick={onKeepRatio} title={keepRatio ? "Proporción fija: tocá para cambiar la forma libre" : "Forma libre: tocá para mantener la proporción"} aria-label="Mantener la proporción">
                {keepRatio ? <Lock size={16} /> : <LockOpen size={16} />}
              </button>
            )}
          </div>
          <div className="pdfed-props-row">
            <button type="button" className="secondary" onClick={() => resizeBy(1 / 1.1)} aria-label="Más chico"><Minus size={16} /></button>
            <button type="button" className="secondary" onClick={() => resizeBy(1.1)} aria-label="Más grande"><Plus size={16} /></button>
            {item.type !== "cover" && <button type="button" className="secondary" onClick={() => onReplace(rotateItem(item, dims.width, dims.height))}><RotateCw size={16} /> Girar</button>}
            {item.type === "cover" && <label className="pdfed-color"><span>Color</span><input type="color" value={item.color || "#ffffff"} onChange={(event) => onPatch({ color: event.target.value }, `color:${item.id}`)} aria-label="Color del tapado" /></label>}
          </div>
        </>
      )}
      {item.type === "image" && asset?.url && <RemoveBackground key={item.asset} asset={asset} onAsset={onAsset} />}
      <button type="button" className="danger-link pdfed-props-remove" onClick={onRemove}><Trash2 size={14} /> Sacar de la página <kbd>Supr</kbd></button>
      {item.type === "cover" && <p className="pdfed-note small">Lo tapado se borra de verdad: esta página se guarda como imagen.</p>}
    </div>
  );
}

// Fuente, tamaño y color de un texto (lo que se escribe o reemplaza). Fuentes: las 14 estándar de PDF.
function FontFields({ font, size, color, onChange }) {
  return (
    <div className="pdfed-font-fields">
      <label className="pdfed-field pdfed-font"><span>Fuente</span>
        <select value={font || DEFAULT_FONT} onChange={(event) => onChange({ font: event.target.value })}>
          {FONT_KEYS.map((key) => <option key={key} value={key}>{STANDARD_FONTS[key].label}</option>)}
        </select>
      </label>
      <label className="pdfed-field pdfed-size"><span>Tamaño</span><input type="number" min={4} max={96} step={0.5} value={size} onChange={(event) => onChange({ size: clamp(Number(event.target.value) || 12, 4, 96) })} /></label>
      <label className="pdfed-color"><span>Color</span><input type="color" value={normalizeHex(color, "#000000")} onChange={(event) => onChange({ color: event.target.value })} aria-label="Color de la letra" /></label>
    </div>
  );
}

function TextSelectProps({ words, chosenCount, detected, replStyle, autoBg, coverColor, replaceText, onCoverColor, onAutoBg, onReplStyle, onReplaceText, onLines, onNone, onErase, onReplace, onExit }) {
  return (
    <div className="pdfed-props-body" aria-live="polite">
      <p className="pdfed-props-kicker">Seleccionar texto</p>
      {words === null && <p className="muted small">Leyendo el texto de la página…</p>}
      {words && !words.length && <p className="muted small">Esta página no tiene texto para elegir (es una foto o un escaneo). Usá «Tapar» y escribí encima.</p>}
      {(words === undefined || (words && words.length > 0)) && (
        <>
          <p className="small">{chosenCount ? <strong>{chosenCount} {chosenCount === 1 ? "palabra elegida" : "palabras elegidas"}</strong> : "Tocá las palabras o arrastrá un recuadro sobre lo que querés borrar o cambiar."}</p>
          {detected && (
            <div className="pdfed-detected" data-testid="pdfed-detected">
              <span className="pdfed-detected-kicker">Fuente detectada</span>
              <strong style={{ ...cssFont(detected.font), color: detected.color }}>{STANDARD_FONTS[detected.font]?.label || detected.font} · {formatPt(detected.size)} pt</strong>
              {!detected.fontExact && detected.fontOriginal && <span className="pdfed-font-note small">Fuente parecida: {detected.fontLabel}. El PDF usa «{detected.fontOriginal}».</span>}
            </div>
          )}
          <div className="pdfed-props-row">
            <button type="button" className="secondary" onClick={onLines} disabled={!chosenCount}>Todo el renglón</button>
            <button type="button" className="secondary" onClick={onNone} disabled={!chosenCount}>Ninguna</button>
          </div>
          <label className="pdfed-field is-check"><span>Tapar con el color del papel</span><input type="checkbox" checked={autoBg} onChange={(event) => onAutoBg(event.target.checked)} /></label>
          <div className="pdfed-props-row">
            {!autoBg && <label className="pdfed-color"><span>Fondo</span><input type="color" value={coverColor} onChange={(event) => onCoverColor(event.target.value)} aria-label="Color con el que se tapa" /></label>}
            {autoBg && detected?.background && <span className="pdfed-swatch small"><span style={{ background: detected.background }} aria-hidden="true" /> Fondo {detected.background}</span>}
            <button type="button" className="primary" onClick={onErase} disabled={!chosenCount}><Eraser size={16} /> Borrar</button>
          </div>
          <label className="pdfed-field"><span>Reemplazar por</span><input type="text" value={replaceText} onChange={(event) => onReplaceText(event.target.value)} placeholder="Texto nuevo en el mismo lugar" /></label>
          {replStyle && <FontFields font={replStyle.font} size={replStyle.size} color={replStyle.color} onChange={onReplStyle} />}
          <button type="button" className="secondary" onClick={onReplace} disabled={!chosenCount || !replaceText.trim()}><Replace size={16} /> Reemplazar</button>
        </>
      )}
      <p className="pdfed-note small">Lo borrado se tapa con el color de fondo y, al guardar, esa página pasa a ser imagen: el texto borrado no se puede copiar ni recuperar. El texto nuevo va en el mismo renglón, con la misma letra o la más parecida.</p>
      <button type="button" className="secondary" onClick={onExit}><Check size={16} /> Terminar de seleccionar</button>
    </div>
  );
}

function PageProps({ page, dims, number, total, covered, onRotate, onRemove }) {
  const mm = (pt) => Math.round(pt / PT_PER_MM);
  const added = (page.items || []).length;
  return (
    <div className="pdfed-props-body">
      <p className="pdfed-props-kicker">Página {number} de {total}</p>
      <dl className="pdfed-props-dl">
        <div><dt>Tamaño</dt><dd>{mm(dims.width)} × {mm(dims.height)} mm</dd></div>
        <div><dt>Agregado</dt><dd>{added ? `${added} ${added === 1 ? "cosa" : "cosas"}` : "Nada"}</dd></div>
      </dl>
      <div className="pdfed-props-row">
        <button type="button" className="secondary" onClick={() => onRotate(-90)} disabled={added > 0} title={added ? "Girá la página antes de agregarle cosas" : "Girar a la izquierda"} aria-label="Girar a la izquierda"><RotateCcw size={16} /></button>
        <button type="button" className="secondary" onClick={() => onRotate(90)} disabled={added > 0} title={added ? "Girá la página antes de agregarle cosas" : "Girar a la derecha"} aria-label="Girar a la derecha"><RotateCw size={16} /></button>
        <button type="button" className="secondary" onClick={onRemove}><Trash2 size={16} /> Borrar página</button>
      </div>
      {covered > 0 && <p className="pdfed-note small">{covered === 1 ? "1 página tiene" : `${covered} páginas tienen`} algo tapado o texto borrado: se guarda como imagen para que no se pueda recuperar.</p>}
      <p className="muted small">Tocá algo agregado para ver sus medidas. Atajos: <kbd>Ctrl</kbd>+<kbd>Z</kbd> deshacer, <kbd>Ctrl</kbd>+<kbd>Y</kbd> rehacer, <kbd>Supr</kbd> sacar lo elegido, <kbd>Ctrl</kbd>+<kbd>S</kbd> descargar.</p>
    </div>
  );
}

// Campos del formulario de cada archivo.
function FormFields({ sources, values, onChange }) {
  const withFields = sources.map((source, src) => ({ source, src })).filter(({ source }) => source.info.fields.length);
  if (!withFields.length) return null;
  return (
    <section className="pdfed-form" aria-label="Formulario del PDF">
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
    <section className="pdfed-recents" aria-label="Documentos recientes">
      <h3>Recientes en este equipo</h3>
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            <button type="button" className="pdfed-recent-open" onClick={() => onOpen(item)}>
              <FileText size={20} aria-hidden="true" />
              <span><strong>{item.name}</strong><span className="muted small">{new Date(item.at).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" })} · {formatSize(item.size)}</span></span>
            </button>
            <div className="pdfed-row">
              <button type="button" className="pdfed-ib" onClick={() => downloadBytes(item.bytes, item.name)} aria-label={`Descargar ${item.name}`} title="Descargar"><Download size={16} /></button>
              <button type="button" className="pdfed-ib" onClick={() => onRemove(item.id)} aria-label={`Sacar ${item.name} de recientes`} title="Sacar de recientes"><X size={16} /></button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

const TABS = [["inicio", "Inicio"], ["editar", "Editar"], ["firmar", "Firmar"], ["paginas", "Páginas"], ["convertir", "Convertir"]];

export default function PdfEditor() {
  const mobile = useMediaQuery(MOBILE_QUERY);
  const [sources, setSources] = useState([]);
  const [pages, setPagesState] = useState([]);
  const [assets, setAssets] = useState({});
  const [formValues, setFormValues] = useState({});
  const [selected, setSelected] = useState(() => new Set()); // páginas elegidas en las miniaturas
  const [anchor, setAnchor] = useState("");
  const [currentKey, setCurrentKey] = useState(""); // la página que se está mirando
  const [item, setItem] = useState(null); // { key, id } de lo agregado que está elegido
  const [mode, setMode] = useState("edit"); // 'edit' | 'text'
  const [words, setWords] = useState({}); // page.key → palabras (null mientras se leen)
  const [chosen, setChosen] = useState({ key: "", ids: new Set() });
  const [coverColor, setCoverColor] = useState("#ffffff");
  const [autoBg, setAutoBg] = useState(true); // tapar con el fondo medido alrededor de la palabra
  const [replEdit, setReplEdit] = useState(null); // cambios a mano sobre la fuente detectada (fuente, tamaño, color)
  const [lastStyle, setLastStyle] = useState(null); // la última fuente detectada: «Escribir» la usa
  const [replaceText, setReplaceText] = useState("");
  const [keepRatio, setKeepRatio] = useState(true);
  const [tab, setTab] = useState("inicio");
  const [zoom, setZoom] = useState(1);
  const [fit, setFit] = useState(true);
  const [docWidth, setDocWidth] = useState(0);
  const [thumbsOpen, setThumbsOpen] = useState(() => !(typeof window !== "undefined" && window.matchMedia?.(MOBILE_QUERY).matches));
  const [showForm, setShowForm] = useState(false);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState(null);
  const [name, setName] = useState("");
  const [recents, setRecents] = useState([]);
  const [signatures, setSignatures] = useState(() => readSignatures());
  const [picker, setPicker] = useState(false);
  const [drawing, setDrawing] = useState(false);
  const [pdfPick, setPdfPick] = useState(null); // { doc, bytes, key } cuando el PDF a insertar tiene varias páginas
  const [dropAt, setDropAt] = useState(-1);
  const [dragOver, setDragOver] = useState(false);
  const [, setHistoryTick] = useState(0);
  const sourcesRef = useRef([]);
  const pagesRef = useRef([]);
  const history = useRef(emptyHistory());
  const lastTag = useRef({ tag: "", at: 0 });
  const docRef = useRef(null);
  const [docEl, setDocEl] = useState(null);
  const pageEls = useRef(new Map());
  const dragFrom = useRef(-1);
  const keyHandler = useRef(null);

  useEffect(() => { listRecents().then(setRecents); }, []);
  useEffect(() => { setThumbsOpen(!mobile); }, [mobile]);
  const onError = useCallback((text) => setMessage({ kind: "error", text }), []);

  // Todo cambio de páginas pasa por acá: queda en el historial (deshacer). Lo que se arrastra o se escribe seguido
  // (misma `tag` en menos de 1,5 s) cuenta como un solo paso.
  const change = useCallback((updater, tag = "") => {
    const prev = pagesRef.current;
    const next = typeof updater === "function" ? updater(prev) : updater;
    if (next === prev) return;
    const now = Date.now();
    const same = tag && lastTag.current.tag === tag && now - lastTag.current.at < 1500;
    history.current = same ? { ...history.current, future: [] } : historyPush(history.current, prev);
    lastTag.current = { tag, at: now };
    pagesRef.current = next;
    setPagesState(next);
    setHistoryTick((n) => n + 1);
  }, []);
  const restore = (result) => {
    if (!result) return;
    history.current = result.history;
    lastTag.current = { tag: "", at: 0 };
    pagesRef.current = result.value;
    setPagesState(result.value);
    setHistoryTick((n) => n + 1);
  };
  const undo = () => restore(historyUndo(history.current, pagesRef.current));
  const redo = () => restore(historyRedo(history.current, pagesRef.current));
  const canUndo = history.current.past.length > 0;
  const canRedo = history.current.future.length > 0;

  const setDocNode = useCallback((el) => { docRef.current = el; setDocEl(el); }, []);
  useEffect(() => {
    if (!docEl || typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(() => setDocWidth(docEl.clientWidth));
    observer.observe(docEl);
    setDocWidth(docEl.clientWidth);
    return () => observer.disconnect();
  }, [docEl]);
  const registerRef = useCallback((key, el) => { if (el) pageEls.current.set(key, el); else pageEls.current.delete(key); }, []);
  const onWords = useCallback((key, list) => setWords((current) => ({ ...current, [key]: list })), []);

  const dimsOf = useCallback((page) => pageDims(sources[page.src], page), [sources]);
  const widest = useMemo(() => pages.reduce((max, page) => Math.max(max, dimsOf(page).width), 0), [pages, dimsOf]);
  const effZoom = fit ? fitWidthZoom(docWidth, widest, mobile ? 20 : 56) : zoom;
  const currentIndex = Math.max(0, pages.findIndex((page) => page.key === currentKey));
  const currentPage = pages[currentIndex] || null;
  const targetKeys = selected.size ? selected : new Set(currentPage ? [currentPage.key] : []);
  const itemPage = item ? pages.find((page) => page.key === item.key) : null;
  const currentItem = itemPage ? (itemPage.items || []).find((it) => it.id === item.id) || null : null;
  const coveredPages = useMemo(() => pages.filter((page) => (page.items || []).some((it) => it.type === "cover")).length, [pages]);
  const hasForm = sources.some((source) => source.info.fields.length);
  const modalOpen = picker || drawing || Boolean(pdfPick);

  // Página que se está mirando: la que ocupa el tercio de arriba del documento.
  const onScroll = () => {
    const doc = docRef.current;
    if (!doc) return;
    const line = doc.scrollTop + doc.clientHeight * 0.35;
    let key = pagesRef.current[0]?.key || "";
    for (const page of pagesRef.current) {
      const el = pageEls.current.get(page.key);
      if (el && el.offsetTop <= line) key = page.key; else if (el) break;
    }
    if (key && key !== currentKey) setCurrentKey(key);
  };
  const goTo = (key, smooth = true) => {
    const el = pageEls.current.get(key);
    setCurrentKey(key);
    if (el && docRef.current) docRef.current.scrollTo({ top: Math.max(0, el.offsetTop - 12), behavior: smooth ? "smooth" : "auto" });
  };
  // Altura (0 a 1) de la página donde conviene poner algo nuevo: un poco más abajo del borde de arriba de lo que se ve.
  const visibleY = (key) => {
    const el = pageEls.current.get(key);
    const doc = docRef.current;
    if (!el || !doc) return 0.1;
    return clamp((doc.scrollTop + doc.clientHeight * 0.25 - el.offsetTop) / Math.max(1, el.offsetHeight), 0.05, 0.8);
  };

  const addFiles = async (fileList, { at = null } = {}) => {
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
      const wasEmpty = !pagesRef.current.length;
      sourcesRef.current = [...sourcesRef.current, ...added];
      setSources(sourcesRef.current);
      const newPages = added.flatMap((source, i) => pagesOf(base + i, source.info.pageCount));
      change((list) => insertPages(list, at ?? list.length, newPages));
      setName((current) => current || `${added[0].name.replace(/\.(pdf|png|jpe?g)$/i, "")} (editado)`);
      if (wasEmpty) { setFit(true); setCurrentKey(newPages[0].key); history.current = emptyHistory(); setHistoryTick((n) => n + 1); }
      else { setMessage({ kind: "ok", text: `Se sumaron ${newPages.length} ${newPages.length === 1 ? "página" : "páginas"}.` }); setTimeout(() => goTo(newPages[0].key), 80); }
    }
    setBusy("");
  };

  const reset = () => {
    if (pages.length && !window.confirm("¿Cerrar el documento? Lo que no descargaste se pierde.")) return;
    sources.forEach((source) => source.render?.destroy?.());
    sourcesRef.current = [];
    pagesRef.current = [];
    history.current = emptyHistory();
    setSources([]); setPagesState([]); setAssets({}); setFormValues({}); setSelected(new Set()); setName(""); setMessage(null);
    setItem(null); setMode("edit"); setWords({}); setChosen({ key: "", ids: new Set() }); setCurrentKey(""); setShowForm(false);
  };

  const exportAs = async ({ format = "pdf", compress = false, keys = null } = {}) => {
    const list = keys ? pages.filter((page) => keys.has(page.key)) : pages;
    if (!list.length) return;
    const asImage = format === "png" || format === "jpg";
    const useCompress = compress && !asImage;
    setBusy(asImage ? "Armando las imágenes…" : useCompress ? "Achicando y armando el PDF…" : "Armando el PDF…");
    setMessage(null);
    try {
      const suffix = keys ? `(${list.length} ${list.length === 1 ? "página" : "páginas"})` : "";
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

  // Imprimir sin abrir otra pestaña: cada página como imagen dentro de un marco escondido (printHtml).
  const print = async () => {
    if (!pages.length) return;
    setBusy("Preparando para imprimir…");
    setMessage(null);
    try {
      const bytes = await buildPdf({ sources, pages, assets, formValues, title: name, rasterize: rasterizer({ dpi: 150, quality: 0.85 }) });
      const images = await pdfToImages(bytes, { format: "jpg", dpi: 150, quality: 0.9 });
      const body = images.map((img) => `<img src="${bytesToDataUrl(img, "image/jpeg")}" alt="">`).join("");
      printHtml(`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(outputName(name))}</title><style>@page{margin:0}html,body{margin:0;padding:0}img{display:block;width:100%;height:auto;break-after:page;page-break-after:always}img:last-child{break-after:auto;page-break-after:auto}</style></head><body>${body}</body></html>`);
    } catch (error) {
      setMessage({ kind: "error", text: error?.message || "No se pudo preparar la impresión." });
    }
    setBusy("");
  };

  // ── Lo agregado sobre las páginas ──
  const updateItems = (key, fn, tag = "") => change((list) => list.map((page) => (page.key === key ? { ...page, items: fn(page.items || []) } : page)), tag);
  const patchItem = (key, id, patch, tag = "") => {
    const page = pagesRef.current.find((p) => p.key === key);
    if (!page) return;
    const dims = dimsOf(page);
    updateItems(key, (items) => items.map((it) => {
      if (it.id !== id) return it;
      const next = { ...it, ...patch };
      if (next.type === "text" && ("text" in patch || "size" in patch || "font" in patch)) {
        const size = textBoxSize(next.text, next.size, dims.width, dims.height, (line) => measureLine(line, next.size, next.font));
        next.w = size.w; next.h = size.h;
        next.x = clamp(next.x, 0, 1 - next.w); next.y = clamp(next.y, 0, 1 - next.h);
      }
      return next;
    }), tag);
  };
  const replaceItem = (key, next) => updateItems(key, (items) => items.map((it) => (it.id === next.id ? next : it)));
  const removeItem = (key, id) => { updateItems(key, (items) => items.filter((it) => it.id !== id)); setItem(null); };
  const addItem = (key, partial) => {
    const full = { id: newId(), ...partial };
    updateItems(key, (items) => [...items, full]);
    setMode("edit");
    setChosen({ key: "", ids: new Set() });
    setItem({ key, id: full.id });
    setCurrentKey(key);
  };
  const addText = () => {
    if (!currentPage) return;
    const dims = dimsOf(currentPage);
    // Si antes se tocó un texto del PDF, se escribe con su misma letra, tamaño y color.
    const size = lastStyle?.size || 12;
    const font = lastStyle?.font || DEFAULT_FONT;
    const color = lastStyle?.color || "#000000";
    const text = "Escribí acá";
    const box = textBoxSize(text, size, dims.width, dims.height, (line) => measureLine(line, size, font));
    addItem(currentPage.key, { type: "text", text, size, font, color, ...(lastStyle?.fontExact === false ? { fontNote: `Fuente parecida: ${lastStyle.fontLabel} (el PDF usa ${lastStyle.fontOriginal}).` } : {}), x: 0.1, y: clamp(visibleY(currentPage.key), 0, 1 - box.h), ...box });
  };
  const addCover = () => {
    if (!currentPage) return;
    addItem(currentPage.key, { type: "cover", color: coverColor, x: 0.3, y: clamp(visibleY(currentPage.key) + 0.05, 0, 0.95), w: 0.3, h: 0.05 });
  };
  // ratio = alto/ancho de lo que se ve (en puntos).
  const addAssetItem = (key, assetId, ratio, type = "image", width = 0.3, rotate = 0) => {
    const page = pagesRef.current.find((p) => p.key === key);
    if (!page) return;
    const dims = dimsOf(page);
    let w = width;
    let h = w * ratio * (dims.width / dims.height);
    if (h > 0.9) { w *= 0.9 / h; h = 0.9; }
    h = Math.max(ITEM_MIN, h);
    addItem(key, { type, asset: assetId, rotate, x: clamp(0.5 - w / 2, 0, 1 - w), y: clamp(visibleY(key) + 0.1, 0, 1 - h), w, h });
  };
  const addAsset = (asset) => {
    const id = newId();
    setAssets((current) => ({ ...current, [id]: asset }));
    return id;
  };
  const fromDataUrl = async (key, dataUrl, width = 0.25) => {
    const id = addAsset({ bytes: dataUrlBytes(dataUrl), kind: dataUrl.startsWith("data:image/png") ? "png" : "jpg", url: dataUrl });
    addAssetItem(key, id, await imageRatio(dataUrl), "image", width);
  };
  const uploadImage = async (file, width = 0.3) => {
    const key = currentPage?.key;
    if (!file || !key) return;
    const bytes = await fileBytes(file);
    const kind = fileKind(bytes);
    if (kind !== "png" && kind !== "jpg") { onError("La imagen tiene que ser PNG o JPG."); return; }
    const url = bytesToDataUrl(bytes, kind === "png" ? "image/png" : "image/jpeg");
    const id = addAsset({ bytes, kind, url });
    addAssetItem(key, id, await imageRatio(url), "image", width);
  };
  const insertPdfPage = async (key, doc, bytes, index) => {
    try {
      const info = await pdfPageForInsert(doc, index);
      const id = addAsset({ bytes, kind: "pdf", page: index, clip: info.clip, url: info.url });
      const turned = norm(info.rotation) % 180 !== 0;
      addAssetItem(key, id, turned ? 1 / info.ratio : info.ratio, "pdf", 0.4, norm(info.rotation));
    } catch { onError("No se pudo insertar esa página."); }
  };
  const uploadPdf = async (file) => {
    const key = currentPage?.key;
    if (!file || !key) return;
    try {
      const bytes = await fileBytes(file);
      if (fileKind(bytes) !== "pdf") { onError("Elegí un archivo PDF."); return; }
      const doc = await openForRender(bytes);
      if (doc.numPages > 1) setPdfPick({ doc, bytes, key });
      else await insertPdfPage(key, doc, bytes, 0);
    } catch { onError("No se pudo abrir ese PDF (¿tiene contraseña?)."); }
  };
  const placeSignature = (sign) => { if (currentPage) fromDataUrl(currentPage.key, sign.dataUrl, 0.25); };
  const updateSignatures = (list) => { setSignatures(list); saveSignatures(list); };

  // ── Seleccionar texto ──
  const toggleTextMode = () => {
    setItem(null);
    setMode((m) => (m === "text" ? "edit" : "text"));
    setChosen({ key: "", ids: new Set() });
  };
  const onChoose = useCallback((key, ids) => { setChosen({ key, ids }); setCurrentKey(key); }, []);
  const chosenKey = chosen.ids.size ? chosen.key : currentPage?.key || "";
  const chosenWords = words[chosenKey];
  const detected = useMemo(() => {
    const list = words[chosen.key];
    if (!list || !chosen.ids.size) return null;
    return commonStyle(list.filter((w) => chosen.ids.has(w.id)));
  }, [words, chosen]);
  useEffect(() => { if (detected) setLastStyle(detected); setReplEdit(null); }, [detected]);
  const replStyle = detected ? { ...detected, ...(replEdit || {}) } : null;
  const eraseChosen = (withText = "") => {
    const page = pagesRef.current.find((p) => p.key === chosen.key);
    const list = words[chosen.key];
    if (!page || !chosen.ids.size || !list) return;
    const dims = dimsOf(page);
    const raw = coversForWords(list, chosen.ids, { color: autoBg ? "auto" : coverColor });
    const covers = raw.map(({ style: _style, baseline: _baseline, ...cover }) => ({ id: newId(), ...cover }));
    const extra = [];
    const text = withText.trim();
    if (text && raw[0]) {
      // Mismo renglón (línea de base), mismo tamaño y la letra más parecida a la del PDF (o lo que se cambió a mano).
      const first = raw[0];
      const style = replStyle || first.style || { size: first.fontSize };
      const repl = replacementItem(first, style, text, { pageW: dims.width, pageH: dims.height, baseline: first.baseline, ascent: ASCENT, measure: (line, size, font) => measureLine(line, size, font) });
      const note = style.fontExact === false && style.fontOriginal && style.font === first.style?.font ? { fontNote: `Fuente parecida: ${style.fontLabel} (el PDF usa ${style.fontOriginal}).` } : {};
      extra.push({ id: newId(), ...repl, ...note });
    }
    updateItems(page.key, (items) => [...items, ...covers, ...extra]);
    setChosen({ key: "", ids: new Set() });
    setReplaceText("");
  };

  // ── Páginas ──
  const rotateTargets = (delta) => {
    const { pages: next, skipped } = rotatePages(pagesRef.current, targetKeys, delta);
    if (next !== pagesRef.current) change(next);
    if (skipped.length) setMessage({ kind: "error", text: skipped.length === targetKeys.size ? "Esa página ya tiene cosas agregadas: girala antes de agregarle algo." : `${skipped.length} ${skipped.length === 1 ? "página no se giró porque ya tiene" : "páginas no se giraron porque ya tienen"} cosas agregadas.` });
  };
  const removeTargets = () => {
    if (!targetKeys.size) return;
    if (targetKeys.size >= pagesRef.current.length) { setMessage({ kind: "error", text: "No se pueden borrar todas las páginas. Para empezar de nuevo, usá Cerrar." }); return; }
    const index = pagesRef.current.findIndex((page) => targetKeys.has(page.key));
    const next = removePages(pagesRef.current, targetKeys);
    change(next);
    setSelected(new Set());
    setItem(null);
    setCurrentKey(next[Math.min(index, next.length - 1)]?.key || "");
  };
  const moveTargets = (delta) => change((list) => movePagesBy(list, targetKeys, delta));
  const pickThumb = (event, key) => {
    const next = pickPages(pagesRef.current, selected, key, { ctrl: event.ctrlKey || event.metaKey, shift: event.shiftKey, anchor });
    setSelected(next);
    if (!event.shiftKey) setAnchor(key);
    setItem(null);
    goTo(key);
    if (mobile) setThumbsOpen(false);
  };
  const toggleThumb = (key) => setSelected((current) => {
    const next = new Set(current);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });
  const activatePage = useCallback((key) => { setCurrentKey(key); setItem(null); setSelected((s) => (s.size ? new Set() : s)); }, []);
  const selectItem = useCallback((key, id) => { setMode("edit"); setItem({ key, id }); setCurrentKey(key); }, []);
  const changeItem = (key, id, patch) => patchItem(key, id, patch, `drag:${id}`);

  const zoomBy = (dir) => { setZoom(zoomStep(effZoom, dir)); setFit(false); };

  // ── Atajos de teclado ──
  keyHandler.current = (event) => {
    if (modalOpen || !pages.length) return;
    const target = event.target;
    const typing = target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
    const ctrl = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (ctrl && key === "s") { event.preventDefault(); exportAs({ format: "pdf" }); return; }
    if (typing) return;
    if (ctrl && key === "z" && !event.shiftKey) { event.preventDefault(); undo(); return; }
    if (ctrl && (key === "y" || (key === "z" && event.shiftKey))) { event.preventDefault(); redo(); return; }
    if (key === "delete" || key === "backspace") {
      if (currentItem && item) { event.preventDefault(); removeItem(item.key, item.id); return; }
      if (selected.size && target?.closest?.(".pdfed-side")) { event.preventDefault(); removeTargets(); }
      return;
    }
    if (key === "escape") {
      if (item) setItem(null);
      else if (mode === "text") toggleTextMode();
      else if (selected.size) setSelected(new Set());
    }
  };
  useEffect(() => {
    const on = (event) => keyHandler.current?.(event);
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);

  const hasDoc = pages.length > 0;
  const showProps = hasDoc && (!mobile || Boolean(currentItem) || mode === "text" || showForm);
  const targetLabel = selected.size > 1 ? ` (${selected.size})` : "";

  const ribbon = {
    inicio: (
      <>
        <RibbonGroup title="Archivo">
          <RibbonButton icon={FolderOpen} label={hasDoc ? "Sumar" : "Abrir"} title={hasDoc ? "Sumar otro PDF o foto al final" : "Abrir PDF o fotos"} accept="application/pdf,image/png,image/jpeg" multiple onFiles={(files) => addFiles(files)} primary={!hasDoc} />
          <RibbonButton icon={Save} label="Guardar" title="Descargar el PDF (Ctrl+S)" onClick={() => exportAs({ format: "pdf" })} disabled={!hasDoc || Boolean(busy)} />
          <RibbonButton icon={Printer} label="Imprimir" onClick={print} disabled={!hasDoc || Boolean(busy)} />
          <RibbonButton icon={X} label="Cerrar" title="Cerrar el documento" onClick={reset} disabled={!hasDoc} />
        </RibbonGroup>
        <RibbonGroup title="Deshacer">
          <RibbonButton icon={Undo2} label="Deshacer" title="Deshacer (Ctrl+Z)" onClick={undo} disabled={!canUndo} />
          <RibbonButton icon={Redo2} label="Rehacer" title="Rehacer (Ctrl+Y)" onClick={redo} disabled={!canRedo} />
        </RibbonGroup>
        <RibbonGroup title="Ver">
          <RibbonButton icon={ZoomOut} label="Alejar" onClick={() => zoomBy(-1)} disabled={!hasDoc} />
          <RibbonButton icon={ZoomIn} label="Acercar" onClick={() => zoomBy(1)} disabled={!hasDoc} />
          <RibbonButton icon={MoveHorizontal} label="Al ancho" title="Ajustar al ancho" onClick={() => setFit(true)} active={hasDoc ? fit : undefined} disabled={!hasDoc} />
          <RibbonButton icon={thumbsOpen ? PanelLeftClose : PanelLeft} label="Miniaturas" onClick={() => setThumbsOpen((v) => !v)} active={hasDoc ? thumbsOpen : undefined} disabled={!hasDoc} />
        </RibbonGroup>
      </>
    ),
    editar: (
      <>
        <RibbonGroup title="Agregar">
          <RibbonButton icon={Type} label="Escribir" title="Escribir texto en la página" onClick={addText} disabled={!hasDoc} />
          <RibbonButton icon={ImagePlus} label="Imagen" title="Poner una imagen (PNG o JPG)" accept="image/png,image/jpeg" onFiles={(files) => uploadImage(files[0])} disabled={!hasDoc} />
          <RibbonButton icon={FileText} label="Otro PDF" title="Poner encima una página de otro PDF (por ejemplo, el CAI)" accept="application/pdf" onFiles={(files) => uploadPdf(files[0])} disabled={!hasDoc} />
        </RibbonGroup>
        <RibbonGroup title="Corregir">
          <RibbonButton icon={SquareDashedMousePointer} label="Seleccionar texto" title="Elegir texto del PDF para borrarlo o reemplazarlo" onClick={toggleTextMode} active={hasDoc ? mode === "text" : undefined} disabled={!hasDoc} />
          <RibbonButton icon={EyeOff} label="Tapar" title="Tapar algo con un recuadro" onClick={addCover} disabled={!hasDoc} />
        </RibbonGroup>
        {hasForm && (
          <RibbonGroup title="Formulario">
            <RibbonButton icon={FileText} label="Completar" title="Completar los campos del formulario" onClick={() => { setItem(null); setMode("edit"); setShowForm((v) => !v); }} active={showForm} />
          </RibbonGroup>
        )}
      </>
    ),
    firmar: (
      <>
        <RibbonGroup title="Firma">
          <RibbonButton icon={Signature} label="Firmar" title="Elegir una firma guardada, dibujarla o subirla" onClick={() => setPicker(true)} disabled={!hasDoc} primary={hasDoc} />
          <RibbonButton icon={PenLine} label="Dibujar" title="Dibujar una firma nueva" onClick={() => { setPicker(true); setDrawing(true); }} disabled={!hasDoc} />
          <RibbonButton icon={ImagePlus} label="Foto de firma" title="Subir la foto de una firma" accept="image/png,image/jpeg" onFiles={(files) => uploadImage(files[0], 0.25)} disabled={!hasDoc} />
        </RibbonGroup>
        {signatures.length > 0 && (
          <RibbonGroup title="Guardadas en este equipo">
            {signatures.slice(0, 4).map((sign, i) => (
              <button key={sign.id} type="button" className="pdfed-rb pdfed-rb-sign" onClick={() => placeSignature(sign)} disabled={!hasDoc} title="Poner esta firma en la página" aria-label={`Poner la firma guardada ${i + 1}`}>
                <img src={sign.dataUrl} alt="" />
              </button>
            ))}
          </RibbonGroup>
        )}
      </>
    ),
    paginas: (
      <>
        <RibbonGroup title="Girar">
          <RibbonButton icon={RotateCcw} label={`Izquierda${targetLabel}`} title="Girar a la izquierda" onClick={() => rotateTargets(-90)} disabled={!hasDoc} />
          <RibbonButton icon={RotateCw} label={`Derecha${targetLabel}`} title="Girar a la derecha" onClick={() => rotateTargets(90)} disabled={!hasDoc} />
        </RibbonGroup>
        <RibbonGroup title="Ordenar">
          <RibbonButton icon={ArrowUp} label="Antes" title="Mover antes" onClick={() => moveTargets(-1)} disabled={!hasDoc} />
          <RibbonButton icon={ArrowDown} label="Después" title="Mover después" onClick={() => moveTargets(1)} disabled={!hasDoc} />
        </RibbonGroup>
        <RibbonGroup title="Quitar y separar">
          <RibbonButton icon={Trash2} label={`Borrar${targetLabel}`} title="Borrar la página (o las elegidas)" onClick={removeTargets} disabled={!hasDoc} />
          <RibbonButton icon={Scissors} label={`Extraer${targetLabel}`} title="Descargar solo la página (o las elegidas) en un PDF aparte" onClick={() => exportAs({ format: "pdf", keys: targetKeys })} disabled={!hasDoc || Boolean(busy)} />
        </RibbonGroup>
        <RibbonGroup title="Insertar">
          <RibbonButton icon={FilePlus2} label="Insertar" title="Insertar otro PDF o fotos después de esta página" accept="application/pdf,image/png,image/jpeg" multiple onFiles={(files) => addFiles(files, { at: currentIndex + 1 })} disabled={!hasDoc} />
        </RibbonGroup>
      </>
    ),
    convertir: (
      <>
        <RibbonGroup title="A imagen">
          <RibbonButton icon={FileImage} label="PNG" title="Guardar cada página como PNG (varias páginas: un ZIP)" onClick={() => exportAs({ format: "png" })} disabled={!hasDoc || Boolean(busy)} />
          <RibbonButton icon={FileImage} label="JPG" title="Guardar cada página como JPG (varias páginas: un ZIP)" onClick={() => exportAs({ format: "jpg" })} disabled={!hasDoc || Boolean(busy)} />
        </RibbonGroup>
        <RibbonGroup title="PDF">
          <RibbonButton icon={Minimize2} label="Achicar" title="PDF más liviano: las páginas pasan a ser imagen (el texto no se puede copiar)" onClick={() => exportAs({ format: "pdf", compress: true })} disabled={!hasDoc || Boolean(busy)} />
          <RibbonButton icon={Download} label="PDF" title="Descargar el PDF" onClick={() => exportAs({ format: "pdf" })} disabled={!hasDoc || Boolean(busy)} />
        </RibbonGroup>
      </>
    ),
  };

  let props = null;
  if (hasDoc) {
    if (mode === "text") {
      props = (
        <TextSelectProps
          words={chosenWords}
          chosenCount={chosen.ids.size}
          detected={detected}
          replStyle={replStyle}
          autoBg={autoBg}
          onAutoBg={setAutoBg}
          onReplStyle={(patch) => setReplEdit((cur) => ({ ...(cur || {}), ...patch }))}
          coverColor={coverColor}
          replaceText={replaceText}
          onCoverColor={setCoverColor}
          onReplaceText={setReplaceText}
          onLines={() => setChosen((c) => ({ key: c.key, ids: expandToLines(words[c.key] || [], c.ids) }))}
          onNone={() => setChosen({ key: "", ids: new Set() })}
          onErase={() => eraseChosen("")}
          onReplace={() => eraseChosen(replaceText)}
          onExit={toggleTextMode}
        />
      );
    } else if (currentItem && itemPage) {
      props = (
        <ItemProps
          key={currentItem.id}
          item={currentItem}
          asset={assets[currentItem.asset]}
          onAsset={(next) => setAssets((current) => ({ ...current, [currentItem.asset]: next }))}
          dims={dimsOf(itemPage)}
          number={pages.indexOf(itemPage) + 1}
          keepRatio={keepRatio}
          onKeepRatio={() => setKeepRatio((v) => !v)}
          onPatch={(patch, tag) => patchItem(itemPage.key, currentItem.id, patch, tag)}
          onReplace={(next) => replaceItem(itemPage.key, next)}
          onRemove={() => removeItem(itemPage.key, currentItem.id)}
        />
      );
    } else if (currentPage) {
      props = (
        <>
          {!mobile && <PageProps page={currentPage} dims={dimsOf(currentPage)} number={currentIndex + 1} total={pages.length} covered={coveredPages} onRotate={rotateTargets} onRemove={removeTargets} />}
          <FormFields sources={sources} values={formValues} onChange={(src, field, value) => setFormValues((current) => ({ ...current, [src]: { ...(current[src] || {}), [field]: value } }))} />
        </>
      );
    }
  }

  const onDropFiles = (event) => {
    event.preventDefault();
    setDragOver(false);
    if (event.dataTransfer?.files?.length) addFiles(event.dataTransfer.files);
  };

  return (
    <div className={`pdfed${hasDoc ? " has-doc" : ""}`}>
      <header className="pdfed-titlebar">
        <div className="pdfed-quick" role="toolbar" aria-label="Acceso rápido">
          <IconButton icon={Save} label="Guardar (Ctrl+S)" onClick={() => exportAs({ format: "pdf" })} disabled={!hasDoc || Boolean(busy)} />
          <IconButton icon={Undo2} label="Deshacer (Ctrl+Z)" onClick={undo} disabled={!canUndo} />
          <IconButton icon={Redo2} label="Rehacer (Ctrl+Y)" onClick={redo} disabled={!canRedo} />
        </div>
        <div className="pdfed-docname">
          {hasDoc ? (
            <label><span className="visually-hidden">Nombre del archivo</span><input type="text" value={name} onChange={(event) => setName(event.target.value)} placeholder="documento" /><span aria-hidden="true">.pdf</span></label>
          ) : <strong>Editor de PDF</strong>}
        </div>
        <span className="pdfed-private muted small"><Lock size={13} aria-hidden="true" /> Todo queda en este equipo</span>
      </header>

      <div className="pdfed-ribbon" role="region" aria-label="Herramientas">
        <div className="pdfed-tabs" role="tablist" aria-label="Pestañas de herramientas">
          {TABS.map(([id, label]) => (
            <button key={id} type="button" role="tab" id={`pdfed-tab-${id}`} aria-selected={tab === id} aria-controls="pdfed-ribbon-body" className={`pdfed-tab${tab === id ? " is-on" : ""}`} onClick={() => setTab(id)}>{label}</button>
          ))}
        </div>
        <div className="pdfed-ribbon-body" id="pdfed-ribbon-body" role="tabpanel" aria-labelledby={`pdfed-tab-${tab}`}>
          {ribbon[tab]}
        </div>
      </div>

      {(busy || message) && (
        <div className={`pdfed-msg${message?.kind === "error" && !busy ? " is-error" : ""}${message?.kind === "ok" && !busy ? " is-ok" : ""}`} role={message?.kind === "error" && !busy ? "alert" : "status"}>
          <span>{busy || message?.text}</span>
          {!busy && <button type="button" className="pdfed-ib" onClick={() => setMessage(null)} aria-label="Cerrar el aviso"><X size={16} /></button>}
        </div>
      )}

      {!hasDoc && (
        <section className="pdfed-start">
          <div className={`pdfed-drop${dragOver ? " is-over" : ""}`} onDragOver={(event) => { event.preventDefault(); setDragOver(true); }} onDragLeave={() => setDragOver(false)} onDrop={onDropFiles}>
            <FileUp size={36} strokeWidth={1.5} aria-hidden="true" />
            <h2>Abrí un PDF o una foto</h2>
            <p className="muted">Arrastralo acá o elegilo. Con varios archivos se unen en uno solo, en el orden que elijas. Nada se sube a ningún lado.</p>
            <label className="primary pdfed-file"><FolderOpen size={16} /> Abrir PDF o fotos<input type="file" accept="application/pdf,image/png,image/jpeg" multiple hidden onChange={(event) => { const list = [...(event.target.files || [])]; event.target.value = ""; addFiles(list); }} /></label>
          </div>
          <Recents
            items={recents}
            onOpen={(rec) => addFiles([{ name: rec.name, size: rec.size, data: rec.bytes }])}
            onRemove={async (id) => { await removeRecent(id); setRecents(await listRecents()); }}
          />
        </section>
      )}

      {hasDoc && (
        <div className={`pdfed-work${thumbsOpen ? " thumbs-open" : ""}${showProps ? " props-open" : ""}`}>
          {mobile && thumbsOpen && <button type="button" className="pdfed-scrim" aria-label="Cerrar las miniaturas" onClick={() => setThumbsOpen(false)} />}
          {thumbsOpen && (
            <aside className="pdfed-side" aria-label="Miniaturas de las páginas">
              <div className="pdfed-side-head">
                <strong>Páginas</strong>
                <IconButton icon={PanelLeftClose} label="Ocultar miniaturas" onClick={() => setThumbsOpen(false)} />
              </div>
              <ol className="pdfed-thumbs" onDragLeave={() => setDropAt(-1)}>
                {pages.map((page, i) => (
                  <PageThumb
                    key={page.key}
                    page={page}
                    source={sources[page.src]}
                    assets={assets}
                    number={i + 1}
                    selected={selected.has(page.key)}
                    current={page.key === currentPage?.key}
                    dropHere={dropAt === i && dragFrom.current !== i}
                    onPick={(event) => pickThumb(event, page.key)}
                    onToggle={() => toggleThumb(page.key)}
                    onDragStart={(event) => { dragFrom.current = i; event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", String(i)); }}
                    onDragOver={(event) => { if (dragFrom.current < 0) return; event.preventDefault(); if (dropAt !== i) setDropAt(i); }}
                    onDrop={(event) => { event.preventDefault(); const from = dragFrom.current; dragFrom.current = -1; setDropAt(-1); if (from >= 0 && from !== i) change((list) => movePage(list, from, i)); }}
                    onDragEnd={() => { dragFrom.current = -1; setDropAt(-1); }}
                  />
                ))}
              </ol>
              <p className="pdfed-side-help muted small">{mobile ? "Tocá el cuadradito de abajo para elegir varias. Para ordenar: Páginas → Antes / Después." : <>Arrastrá para ordenar. <kbd>Ctrl</kbd> o <kbd>Mayús</kbd> para elegir varias.</>}</p>
            </aside>
          )}

          <div className="pdfed-doc" ref={setDocNode} onScroll={onScroll} tabIndex={-1}>
            <div className="pdfed-pages">
              {pages.map((page, i) => {
                const dims = dimsOf(page);
                return (
                  <PageView
                    key={page.key}
                    page={page}
                    source={sources[page.src]}
                    number={i + 1}
                    assets={assets}
                    width={Math.max(40, Math.round(dims.width * PX_PER_PT * effZoom))}
                    root={docEl}
                    textMode={mode === "text"}
                    words={words[page.key]}
                    chosenIds={chosen.key === page.key ? chosen.ids : new Set()}
                    selectedId={item?.key === page.key ? item.id : ""}
                    keepRatio={keepRatio}
                    registerRef={registerRef}
                    onActivate={activatePage}
                    onSelectItem={selectItem}
                    onItemChange={changeItem}
                    onWords={onWords}
                    onChoose={onChoose}
                  />
                );
              })}
            </div>
          </div>

          {showProps && (
            <aside className="pdfed-props" aria-label="Propiedades">
              <div className="pdfed-props-head">
                <strong>{mode === "text" ? "Seleccionar texto" : currentItem ? "Propiedades" : "Página"}</strong>
                {mobile && <IconButton icon={X} label="Cerrar" onClick={() => { if (mode === "text") toggleTextMode(); setItem(null); setShowForm(false); }} />}
              </div>
              {props}
            </aside>
          )}
        </div>
      )}

      {hasDoc && (
        <footer className="pdfed-status">
          <div className="pdfed-status-left">
            <IconButton icon={thumbsOpen ? PanelLeftClose : PanelLeft} label={thumbsOpen ? "Ocultar miniaturas" : "Ver miniaturas"} onClick={() => setThumbsOpen((v) => !v)} active={thumbsOpen} />
            <IconButton icon={ChevronUp} label="Página anterior" onClick={() => pages[currentIndex - 1] && goTo(pages[currentIndex - 1].key)} disabled={currentIndex <= 0} />
            <span className="pdfed-status-page" aria-live="polite">Página <strong>{currentIndex + 1}</strong> de {pages.length}</span>
            <IconButton icon={ChevronDown} label="Página siguiente" onClick={() => pages[currentIndex + 1] && goTo(pages[currentIndex + 1].key)} disabled={currentIndex >= pages.length - 1} />
            {mode === "text" && detected && <span className="pdfed-status-font small" title={fontLabel({ label: STANDARD_FONTS[detected.font]?.label, exact: detected.fontExact, original: detected.fontOriginal }, detected.size)}>{STANDARD_FONTS[detected.font]?.label} · {formatPt(detected.size)} pt</span>}
            {selected.size > 0 && <button type="button" className="pdfed-status-sel small" onClick={() => setSelected(new Set())} title="Dejar de elegir" aria-label={`${selected.size} ${selected.size === 1 ? "página elegida" : "páginas elegidas"}: tocá para dejar de elegir`}>{selected.size} {selected.size === 1 ? "elegida" : "elegidas"} <X size={12} aria-hidden="true" /></button>}
          </div>
          <div className="pdfed-zoom" role="group" aria-label="Zoom">
            <IconButton icon={ZoomOut} label="Alejar" onClick={() => zoomBy(-1)} />
            <span className="pdfed-zoom-value">{Math.round(effZoom * 100)} %</span>
            <IconButton icon={ZoomIn} label="Acercar" onClick={() => zoomBy(1)} />
            <button type="button" className={`pdfed-fit${fit ? " is-on" : ""}`} onClick={() => setFit(true)} aria-pressed={fit}><MoveHorizontal size={16} aria-hidden="true" /> <span>Ajustar al ancho</span></button>
          </div>
        </footer>
      )}

      {picker && !drawing && (
        <SignaturePicker
          signatures={signatures}
          onCancel={() => setPicker(false)}
          onPick={(sign) => { setPicker(false); placeSignature(sign); }}
          onDraw={() => setDrawing(true)}
          onUpload={(file) => { setPicker(false); uploadImage(file, 0.25); }}
          onForget={(id) => updateSignatures(signatures.filter((sign) => sign.id !== id))}
        />
      )}
      {drawing && (
        <SignaturePad
          onCancel={() => { setDrawing(false); setPicker(false); }}
          onDone={(dataUrl, keep) => {
            setDrawing(false); setPicker(false);
            if (keep) updateSignatures([{ id: newId(), dataUrl, at: new Date().toISOString() }, ...signatures]);
            if (currentPage) fromDataUrl(currentPage.key, dataUrl, 0.25);
          }}
        />
      )}
      {pdfPick && (
        <PdfPagePicker
          doc={pdfPick.doc}
          onCancel={() => setPdfPick(null)}
          onPick={(index) => { const pick = pdfPick; setPdfPick(null); insertPdfPage(pick.key, pick.doc, pick.bytes, index); }}
        />
      )}
    </div>
  );
}
