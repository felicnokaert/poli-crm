import { shownCount } from './stock-model.mjs';

// 6/12 (Felipe: «no tener 3 pestañas Hoja / Clasificar / Conciliar-Revisar para lo mismo»): Stock → «Productos», una
// sola vista con los mismos filtros arriba (empresa, familia, estado, búsqueda) y «Mostrar» qué columnas ver:
//  - Stock: lo contado, Contabilium, ventas y precios (las columnas elegibles de siempre);
//  - Clasificación: familia/subfamilia, zona, pasillo, preparador, tambor, máquina, repuesto, mínimo, demora, conteo y
//    dosificado, que se editan en la misma fila (lo que era la pestaña Clasificar);
//  - Diferencias con Contabilium: lo que era Conciliar / Revisar (reconteo, decisiones y CSV, sin cambios);
//  - Ocultos: los productos que no usamos (Mostrar de nuevo o Eliminar) y los eliminados.
// Lógica pura (sin pantalla): qué vistas ve cada uno, qué filtro lleva a qué vista y el resumen compacto de una celda.
// Los permisos NO cambian: «Clasificar» y «Conciliar / Revisar» siguen siendo casillas de «Qué ve» (stock.clasificar y
// stock.ajustar-revisar); ahora habilitan esa vista dentro de Productos.

export const STOCK_MODES = [
  ['stock', 'Stock'],
  ['clasificar', 'Clasificación'],
  ['diferencias', 'Diferencias con Contabilium'],
  ['ocultos', 'Ocultos'],
];

/** Vistas de «Mostrar» que ve cada uno. ocultos = cantidad (se muestra en el rótulo). */
export function stockModes({ canClasificar = false, canRevision = false, cbHasDepots = false, ocultos = 0, eliminados = 0, puedeEliminar = false } = {}) {
  return STOCK_MODES.filter(([id]) => {
    if (id === 'clasificar') return canClasificar;
    if (id === 'diferencias') return canRevision && cbHasDepots;
    if (id === 'ocultos') return ocultos > 0 || (puedeEliminar && eliminados > 0) || canClasificar;
    return true;
  }).map(([id, label]) => [id, id === 'ocultos' ? `${label} (${ocultos})` : label]);
}

// Opciones del filtro «Estado» que en realidad son otra vista (así se encuentran desde el mismo desplegable).
export const MODE_STATUS = { 'sin-clasificar': 'clasificar', diferencia: 'diferencias', ocultos: 'ocultos' };

/** Al elegir un estado: { mode, status, estadoClasif } (qué vista abrir y qué estado dejar en el filtro). */
export function pickStatus(value = '', { modes = [] } = {}) {
  const mode = MODE_STATUS[value];
  const allowed = new Set(modes.map(([id]) => id));
  if (mode && allowed.has(mode)) return { mode, status: '', estadoClasif: value === 'sin-clasificar' ? 'sin' : null };
  if (mode) return { mode: null, status: '', estadoClasif: null };
  return { mode: 'stock', status: value, estadoClasif: null };
}

const qty = (value) => Number(value).toLocaleString('es-AR', { maximumFractionDigits: 1 });

/** 6/12 (Felipe: «la línea "− 350 remitos · salió en remito #…" agranda el renglón»): en la fila va UN número. Si después
 * del conteo salió o volvió mercadería, se muestra lo que queda (≈) y el detalle va en el globito y en el panel. */
export function cellSummary(cell, { salio = 0, ml = 0, dev = 0 } = {}) {
  if (!cell) return null;
  const moved = salio > 0 || ml > 0 || dev > 0;
  const shown = shownCount(cell);
  const counted = cell.kgNow != null ? `${qty(cell.kgNow)} kg` : `${qty(shown.value)} ${shown.label}`.trim();
  const net = moved && cell.kgNow == null ? shown.value - salio - ml + dev : null;
  const moves = [salio > 0 ? `− ${qty(salio)} por remitos` : '', ml > 0 ? `− ${qty(ml)} por etiquetas de ML` : '', dev > 0 ? `+ ${qty(dev)} por devoluciones` : ''].filter(Boolean).join(', ');
  return { counted, net, negative: net != null && net < 0, moves, main: net != null ? `≈ ${qty(net)}` : counted, detail: shown.detail };
}

/** Números de remito (sin repetir, los primeros n) para la línea compacta del panel. */
export function remitoNumbers(remitos = [], max = 4) {
  const all = [...new Set(remitos.map((r) => r?.numero).filter(Boolean))];
  return { shown: all.slice(0, max).map((n) => `#${n}`), more: Math.max(0, all.length - max) };
}

export const PRODUCTOS_ORIGEN = 'Los productos llegan solos desde Contabilium y el catálogo de precios: no hace falta darlos de alta acá. Acá se ordenan (familia, subfamilia, zona, preparador…) y se ocultan los que no usamos.';
