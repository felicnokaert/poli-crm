// Paginador común (28/11, Felipe: «en vez de listas interminables, listas cortas por páginas 1, 2, 3»).
// usePaged(lista, tamaño, clave) corta la lista y vuelve a la página 1 cuando cambia la clave (filtros, búsqueda).
// <Pager paged={…} /> muestra «Mostrando 1–25 de 149» y los números de página; no se ve si entra todo en una.
import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { PAGE_SIZE, pageWindow, paginate } from "./pager.mjs";

export { PAGE_SIZE, pageWindow, paginate };

export function usePaged(list = [], size = PAGE_SIZE, resetKey = "") {
  const [page, setPage] = useState(1);
  useEffect(() => { setPage(1); }, [resetKey]);
  const result = useMemo(() => paginate(list, page, size), [list, page, size]);
  return { ...result, setPage };
}

export function Pager({ paged, label = "", top = false }) {
  if (!paged || paged.pages <= 1) return null;
  const go = (number) => {
    paged.setPage(number);
    if (!top) {
      try { document.activeElement?.closest?.(".panel, section")?.scrollIntoView({ block: "start", behavior: "smooth" }); } catch { /* sin scroll */ }
    }
  };
  return (
    // 28/11: div y no <nav>: los estilos globales de nav (menú lateral) apilaban los botones.
    <div className="pager" role="navigation" aria-label="Páginas">
      <span className="pager-info small muted">Mostrando {paged.from}–{paged.to} de {paged.total}{label ? ` ${label}` : ""}</span>
      <div className="pager-buttons">
        <button type="button" className="pager-btn" disabled={paged.page <= 1} onClick={() => go(paged.page - 1)} aria-label="Página anterior"><ChevronLeft size={15} /></button>
        {pageWindow(paged.page, paged.pages).map((item, index) => item === "…"
          ? <span key={`gap-${index}`} className="pager-gap" aria-hidden="true">…</span>
          : <button key={item} type="button" className={`pager-btn${item === paged.page ? " is-current" : ""}`} aria-current={item === paged.page ? "page" : undefined} onClick={() => go(item)}>{item}</button>)}
        <button type="button" className="pager-btn" disabled={paged.page >= paged.pages} onClick={() => go(paged.page + 1)} aria-label="Página siguiente"><ChevronRight size={15} /></button>
      </div>
    </div>
  );
}

// 6/12 (Felipe: «toda lista larga de Administración paginada con números»).
// serverPaged: lo mismo que usePaged, para listas que la base ya entrega por páginas (page, total, size).
export function serverPaged(page, total, size, setPage) {
  const pages = Math.max(1, Math.ceil(total / size));
  return { page, pages, total, from: total ? (page - 1) * size + 1 : 0, to: Math.min(total, page * size), setPage };
}

// PagedTable: tabla corta por páginas. head = <tr> del encabezado, renderRow(fila) = <tr>. Es un componente de módulo
// (los hooks de usePaged viven acá, así se puede usar dentro de un .map sin romper las reglas de React).
export function PagedTable({ rows = [], head, renderRow, size = PAGE_SIZE, resetKey = "", label = "", className = "billing-table" }) {
  const paged = usePaged(rows, size, resetKey || String(rows.length));
  return (
    <>
      <div className="table-scroll"><table className={className}><thead>{head}</thead><tbody>{paged.rows.map(renderRow)}</tbody></table></div>
      <Pager paged={paged} label={label} />
    </>
  );
}
