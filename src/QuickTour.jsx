import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { Briefcase, Building2, Calculator, ClipboardList, Database, Eye, FileText, FlaskConical, HelpCircle, LayoutDashboard, MessageCircle, MessageSquareWarning, PackageSearch, Receipt, ReceiptText, Search, ShoppingCart, SlidersHorizontal, Sparkles, Store, Tags, TrendingUp, Truck, UserRound, Users, Wallet, Warehouse, X } from "lucide-react";
import { useDialogFocus } from "./use-dialog-focus.js";
import { guideHref } from "./quick-tour.mjs";

// Guía rápida por perfil (02/12, ver src/quick-tour.mjs): un globo por paso que señala el elemento real.
const ICONS = {
  hola: Sparkles, quien: UserRound, entregas: Truck, etiquetas: Tags, dosificado: FlaskConical, conteo: PackageSearch,
  stock: Warehouse, reclamos: MessageSquareWarning, compras: ShoppingCart, tareas: ClipboardList, clientes: Building2,
  presupuestos: Calculator, prospeccion: Search, asistente: MessageCircle, help: HelpCircle, facturacion: FileText,
  cobros: Receipt, gastos: Wallet, gerencia: Briefcase, resumen: LayoutDashboard, ventas: ReceiptText, ganancia: TrendingUp,
  condiciones: SlidersHorizontal, canales: Store, equipo: Users, datos: Database, vercomo: Eye,
};

const visible = (el) => {
  if (!el) return false;
  const rect = el.getBoundingClientRect();
  if (rect.width < 2 || rect.height < 2) return false;
  const style = window.getComputedStyle(el);
  return style.visibility !== "hidden" && style.display !== "none" && Number(style.opacity) !== 0;
};
const firstVisible = (selector) => [...document.querySelectorAll(selector)].find(visible) || null;
const cssId = (value) => String(value).replace(/["\\]/g, "");

// Busca el elemento del paso. «nav:X» prueba la entrada del menú, después el título de su grupo (si está cerrado)
// y en el celular el botón «Menú». Devuelve { el, hint } o null (globo centrado).
export function findTarget(targets = []) {
  if (typeof document === "undefined") return null;
  for (const target of targets) {
    const el = firstVisible(`[data-tour="${cssId(target)}"]`);
    if (el) return { el, hint: "" };
  }
  for (const target of targets) {
    if (!target.startsWith("nav:")) continue;
    const id = cssId(target.slice(4));
    const group = firstVisible(`[data-tour-items~="${id}"]`);
    if (group) return { el: group, hint: `Está dentro de «${group.getAttribute("data-tour-label") || "este grupo"}»: tocalo para abrirlo.` };
  }
  if (targets.some((target) => target.startsWith("nav:"))) {
    const menu = firstVisible('[data-tour="menu"]');
    if (menu) return { el: menu, hint: "Está en «Menú», abajo a la derecha." };
  }
  return null;
}
export const hasTourTarget = (target) => Boolean(findTarget([target]));

const PAD = 6;
function measure(found) {
  if (!found) return null;
  const r = found.el.getBoundingClientRect();
  return { top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 };
}

// Dónde va el globo: en el celular siempre abajo (o arriba del elemento si el elemento está abajo); en la compu al
// costado del menú, o abajo/arriba del elemento.
function bubbleStyle(rect, vw, vh) {
  const narrow = vw <= 760;
  const width = narrow ? vw - 24 : 360;
  if (!rect) return narrow ? { left: 12, right: 12, bottom: 12 } : { left: Math.max(12, (vw - width) / 2), top: Math.max(12, vh / 2 - 140), width };
  if (narrow) {
    if (rect.top + rect.height / 2 > vh / 2) return { left: 12, right: 12, bottom: Math.max(12, vh - rect.top + 10) };
    return { left: 12, right: 12, bottom: 12 };
  }
  const clampTop = (top) => Math.min(Math.max(12, top), vh - 280);
  if (rect.left + rect.width < vw * 0.35) return { left: rect.left + rect.width + 14, top: clampTop(rect.top + rect.height / 2 - 90), width };
  const left = Math.min(Math.max(12, rect.left + rect.width / 2 - width / 2), vw - width - 12);
  if (rect.top + rect.height + 260 < vh) return { left, top: rect.top + rect.height + 12, width };
  return { left, bottom: Math.max(12, vh - rect.top + 12), width };
}

export function QuickTour({ steps = [], name = "", roleLabel = "", preview = false, onClose }) {
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState(null);
  const [hint, setHint] = useState("");
  const [size, setSize] = useState(() => ({ w: typeof window !== "undefined" ? window.innerWidth : 1280, h: typeof window !== "undefined" ? window.innerHeight : 800 }));
  const step = steps[Math.min(index, steps.length - 1)];
  const last = index >= steps.length - 1;
  const finish = useCallback((completed) => onClose?.(completed), [onClose]);
  const ref = useDialogFocus(Boolean(step), () => finish(false));

  const place = useCallback(() => {
    if (!step) return;
    const found = findTarget(step.target);
    setHint(found?.hint || "");
    setRect(measure(found));
    setSize({ w: window.innerWidth, h: window.innerHeight });
  }, [step]);

  useLayoutEffect(() => {
    if (!step) return;
    const found = findTarget(step.target);
    const r = found?.el.getBoundingClientRect();
    if (r && (r.top < 0 || r.bottom > window.innerHeight)) found.el.scrollIntoView({ block: "center" });
    place();
  }, [step, place]);
  useEffect(() => {
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => { window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); };
  }, [place]);
  // Al cambiar de paso, el foco va al botón principal (sigue dentro del globo).
  useEffect(() => { ref.current?.querySelector("[data-autofocus]")?.focus(); }, [index, ref]);

  if (!step) return null;
  const Icon = ICONS[step.icon] || Sparkles;
  const style = bubbleStyle(rect, size.w, size.h);
  return (
    <div className="tour-layer">
      {rect ? <div className="tour-spot" style={rect} aria-hidden="true" /> : <div className="tour-shade" aria-hidden="true" />}
      <section
        ref={ref}
        className={`tour-bubble${rect ? "" : " is-centered"}`}
        style={style}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        aria-describedby="tour-text"
        tabIndex={-1}
      >
        <div className="tour-top">
          <span className="tour-count">Guía rápida{roleLabel ? ` · ${roleLabel}` : ""} · {index + 1} de {steps.length}</span>
          <button type="button" className="tour-close" aria-label="Omitir la guía" onClick={() => finish(false)}><X size={18} aria-hidden="true" /></button>
        </div>
        {!rect && <div className="tour-icon" aria-hidden="true"><Icon size={30} /></div>}
        {index === 0 && <p className="tour-hello">Hola{name ? `, ${name}` : ""} 👋</p>}
        <h2 id="tour-title" className="tour-title">{rect && <Icon size={18} aria-hidden="true" />} {step.title}</h2>
        <p id="tour-text" className="tour-text">{step.text}</p>
        {hint && <p className="tour-hint">{hint}</p>}
        <a className="tour-guide" href={guideHref(step.guide, { preview })} target="_blank" rel="noreferrer">Ver la guía completa</a>
        <div className="tour-dots" aria-hidden="true">{steps.map((item, i) => <span key={item.id} className={i === index ? "on" : ""} />)}</div>
        <div className="tour-actions">
          <button type="button" className="link-button tour-skip" onClick={() => finish(false)}>Omitir</button>
          <span />
          {index > 0 && <button type="button" className="secondary" onClick={() => setIndex((value) => Math.max(0, value - 1))}>Atrás</button>}
          <button type="button" className="primary" data-autofocus onClick={() => (last ? finish(true) : setIndex((value) => value + 1))}>{last ? "¡Listo!" : "Siguiente"}</button>
        </div>
      </section>
    </div>
  );
}
