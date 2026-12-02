import { useEffect, useRef } from "react";

// Ventanas accesibles (1/12, revisión de UX): al abrir, el foco entra en la ventana; Tab y Mayús+Tab quedan dentro
// (no se escapan a la pantalla de atrás); Escape cierra; al cerrar, el foco vuelve al botón que la abrió.
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

export function focusableIn(root) {
  if (!root) return [];
  return [...root.querySelectorAll(FOCUSABLE)].filter((el) => !el.hasAttribute("hidden") && el.getAttribute("aria-hidden") !== "true");
}

// Devuelve el elemento que debería recibir el foco al apretar Tab (o null si el navegador puede seguir solo).
export function nextFocus(items, active, backwards) {
  if (!items.length) return null;
  const first = items[0];
  const last = items[items.length - 1];
  const inside = items.includes(active);
  if (backwards && (active === first || !inside)) return last;
  if (!backwards && (active === last || !inside)) return first;
  return null;
}

export function useDialogFocus(open, onClose) {
  const ref = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return undefined;
    const previous = typeof document !== "undefined" ? document.activeElement : null;
    const root = ref.current;
    const first = root?.querySelector("[data-autofocus]") || focusableIn(root)[0];
    (first || root)?.focus?.();
    const onKey = (event) => {
      if (event.key === "Escape" && closeRef.current) { event.stopPropagation(); closeRef.current(); return; }
      if (event.key !== "Tab" || !ref.current) return;
      const target = nextFocus(focusableIn(ref.current), document.activeElement, event.shiftKey);
      if (target) { event.preventDefault(); target.focus(); }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      if (previous && typeof previous.focus === "function" && document.contains(previous)) previous.focus();
    };
  }, [open]);
  return ref;
}
