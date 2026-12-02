// Pestañas que no entran en el ancho (sobre todo en el celular): marca data-more="right|left|both" en la barra
// para que el CSS muestre un degradé en el borde y se note que hay más para deslizar (1/12, revisión de UX:
// en Academia se escondían 3 de 6 pestañas sin ninguna pista).
const SELECTOR = ".segmented, .ml-tabs, .ml-subtabs, .section-tabs";

export function moreSide({ scrollLeft = 0, clientWidth = 0, scrollWidth = 0 } = {}) {
  if (scrollWidth <= clientWidth + 4) return "";
  const left = scrollLeft > 6;
  const right = scrollLeft + clientWidth < scrollWidth - 6;
  return left && right ? "both" : right ? "right" : left ? "left" : "";
}

function mark(el) {
  const side = moreSide(el);
  if (side) { if (el.getAttribute("data-more") !== side) el.setAttribute("data-more", side); }
  else if (el.hasAttribute("data-more")) el.removeAttribute("data-more");
}

export function installTabOverflowHints(root = typeof document !== "undefined" ? document : null) {
  if (!root || typeof window === "undefined") return () => {};
  let frame = 0;
  const refresh = () => {
    if (frame) return;
    frame = window.requestAnimationFrame(() => { frame = 0; root.querySelectorAll(SELECTOR).forEach(mark); });
  };
  const onScroll = (event) => { if (event.target instanceof Element && event.target.matches(SELECTOR)) mark(event.target); };
  const observer = typeof MutationObserver !== "undefined" ? new MutationObserver(refresh) : null;
  observer?.observe(root.body || root, { childList: true, subtree: true });
  window.addEventListener("resize", refresh);
  root.addEventListener("scroll", onScroll, true);
  refresh();
  return () => {
    observer?.disconnect();
    window.removeEventListener("resize", refresh);
    root.removeEventListener("scroll", onScroll, true);
    if (frame) window.cancelAnimationFrame(frame);
  };
}
