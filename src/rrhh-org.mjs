// RRHH · organigrama (3/12, Felipe: «nada es fijo, todo variable»). Se arma en vivo desde los legajos: cada persona
// tiene UN «reporta a» (la línea del árbol) y puede ocupar más de un rol (puestos_extra), que se muestran en su tarjeta.

export const AREAS = ['Dirección', 'Gerencia', 'Ventas', 'Marketing', 'Administración', 'RRHH', 'Compras', 'Depósito Villa Domínico', 'Depósito Mar del Plata'];
export const UNIDADES = ['Poliplast', 'Resinplast', 'Imperpur Carrozados', 'Imperpur Aplicación', 'Penosil', 'PURMAC', 'Poliocho (PV 0003)', 'MAS TIN'];
export const DEPOSITOS = ['Villa Domínico', 'Mar del Plata'];
export const ESTADOS_LEGAJO = { activo: 'Activo', revisar: 'A revisar', baja: 'Baja' };

// Color por área (variables de styles.css); se usa en la tarjeta y en la imagen exportada.
const AREA_TONE = {
  'Dirección': 'dir', 'Gerencia': 'dir', 'Ventas': 'ventas', 'Marketing': 'mkt', 'Administración': 'adm', 'RRHH': 'adm',
  'Compras': 'adm', 'Depósito Villa Domínico': 'vd', 'Depósito Mar del Plata': 'mdp',
};
export const areaTone = (area) => AREA_TONE[area] || 'otro';
export const TONE_HEX = { dir: '#1f2937', ventas: '#c81e25', mkt: '#7c3aed', adm: '#0f766e', vd: '#2563eb', mdp: '#d97706', otro: '#6b7280' };

export const enOrganigrama = (legajo) => legajo && legajo.estado !== 'baja' && legajo.estado !== 'revisar';

// ¿Poner a «id» debajo de «jefe» arma un círculo? (no se puede reportar a uno mismo ni a alguien que te reporta).
export function creaCirculo(legajos = [], id, jefe) {
  if (!jefe) return false;
  if (id === jefe) return true;
  const byId = new Map(legajos.map((item) => [item.id, item]));
  let actual = jefe;
  for (let guard = 0; guard < 500 && actual; guard += 1) {
    if (actual === id) return true;
    actual = byId.get(actual)?.reporta_a || null;
  }
  return false;
}

// Árbol: raíces = quienes no reportan a nadie visible. Si un «reporta a» apunta a alguien de baja o inexistente, la persona
// queda como raíz con aviso (para que no desaparezca del organigrama).
export function arbol(legajos = []) {
  const vivos = legajos.filter(enOrganigrama);
  const ids = new Set(vivos.map((item) => item.id));
  const hijos = new Map();
  const raices = [];
  const huerfanos = [];
  const orden = (a, b) => (Number(a.orden ?? 999) - Number(b.orden ?? 999)) || String(a.nombre || '').localeCompare(String(b.nombre || ''), 'es');
  for (const persona of [...vivos].sort(orden)) {
    const jefe = persona.reporta_a;
    if (jefe && ids.has(jefe) && !creaCirculo(vivos, persona.id, jefe)) {
      if (!hijos.has(jefe)) hijos.set(jefe, []);
      hijos.get(jefe).push(persona);
    } else {
      raices.push(persona);
      if (jefe) huerfanos.push(persona);
    }
  }
  const nodo = (persona, nivel = 0) => ({ persona, nivel, hijos: (hijos.get(persona.id) || []).map((hijo) => nodo(hijo, nivel + 1)) });
  return { raices: raices.map((persona) => nodo(persona)), huerfanos };
}

export const roles = (legajo) => [
  ...(legajo?.puesto ? [{ titulo: legajo.puesto, area: legajo.sector || '' }] : []),
  ...(Array.isArray(legajo?.puestos_extra) ? legajo.puestos_extra.filter((item) => item && item.titulo) : []),
];

// Hijos agrupados para dibujar compacto: los que no tienen a nadie a cargo van juntos en una columna (pila), en el lugar
// del primero de ellos; los que tienen gente a cargo abren su propia rama.
export function grupos(nodo) {
  const out = [];
  let pila = null;
  for (const hijo of nodo?.hijos || []) {
    if (hijo.hijos.length) out.push({ tipo: 'rama', nodo: hijo });
    else if (pila) pila.nodos.push(hijo);
    else { pila = { tipo: 'pila', nodos: [hijo] }; out.push(pila); }
  }
  return out;
}

// Posiciones para la imagen: x = izquierda de la tarjeta, y = arriba. Las pilas van una debajo de otra.
export function layout(raices = [], { ancho = 200, alto = 84, sepX = 24, sepY = 48, sepPila = 12 } = {}) {
  const nodos = [];
  const segmentos = [];
  const medir = (nodo) => {
    const gs = grupos(nodo);
    if (!gs.length) return ancho;
    const total = gs.reduce((sum, g) => sum + (g.tipo === 'rama' ? medir(g.nodo) : ancho), 0) + sepX * (gs.length - 1);
    return Math.max(ancho, total);
  };
  const ubicar = (nodo, x0, y, nivel) => {
    const w = medir(nodo);
    const x = x0 + (w - ancho) / 2;
    nodos.push({ persona: nodo.persona, x, y, nivel });
    const gs = grupos(nodo);
    if (!gs.length) return { x, y, bottom: y + alto };
    const total = gs.reduce((sum, g) => sum + (g.tipo === 'rama' ? medir(g.nodo) : ancho), 0) + sepX * (gs.length - 1);
    let cx = x0 + (w - total) / 2;
    const yk = y + alto + sepY;
    let bottom = y + alto;
    const padre = { x: x + ancho / 2, y: y + alto };
    for (const g of gs) {
      if (g.tipo === 'rama') {
        const gw = medir(g.nodo);
        const r = ubicar(g.nodo, cx, yk, nivel + 1);
        segmentos.push({ x1: padre.x, y1: padre.y, x2: r.x + ancho / 2, y2: yk });
        bottom = Math.max(bottom, r.bottom);
        cx += gw + sepX;
      } else {
        segmentos.push({ x1: padre.x, y1: padre.y, x2: cx + ancho / 2, y2: yk });
        g.nodos.forEach((hijo, i) => {
          const yy = yk + i * (alto + sepPila);
          nodos.push({ persona: hijo.persona, x: cx, y: yy, nivel: nivel + 1 });
          if (i) segmentos.push({ x1: cx + 14, y1: yy - sepPila, x2: cx + 14, y2: yy, recto: true });
          bottom = Math.max(bottom, yy + alto);
        });
        cx += ancho + sepX;
      }
    }
    return { x, y, bottom };
  };
  let x0 = 0;
  let height = 0;
  for (const raiz of raices) {
    const w = medir(raiz);
    height = Math.max(height, ubicar(raiz, x0, 0, 0).bottom);
    x0 += w + sepX * 2;
  }
  return { nodos, segmentos, width: Math.max(ancho, x0 - sepX * 2), height, ancho, alto };
}

const escape = (text) => String(text ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const corto = (text, max) => (String(text || '').length > max ? `${String(text).slice(0, max - 1)}…` : String(text || ''));

// Imagen del organigrama (SVG con letras del sistema) para descargar o pasar a PNG.
export function organigramaSvg(legajos = [], { titulo = 'Organigrama · Grupo Poliplast', fecha = '' } = {}) {
  const { raices } = arbol(legajos);
  const L = layout(raices, { ancho: 196, alto: 84, sepX: 18, sepY: 44 });
  const pad = 24;
  const top = 56;
  const W = L.width + pad * 2;
  const H = L.height + top + pad;
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Inter, system-ui, sans-serif">`,
    `<rect width="${W}" height="${H}" fill="#ffffff"/>`,
    `<text x="${pad}" y="32" font-size="18" font-weight="700" fill="#111827">${escape(titulo)}</text>`,
    fecha ? `<text x="${W - pad}" y="32" font-size="12" fill="#6b7280" text-anchor="end">${escape(fecha)}</text>` : ''];
  for (const s of L.segmentos) {
    const x1 = s.x1 + pad; const y1 = s.y1 + top; const x2 = s.x2 + pad; const y2 = s.y2 + top; const mid = (y1 + y2) / 2;
    parts.push(s.recto ? `<path d="M${x1} ${y1} V${y2}" fill="none" stroke="#9ca3af" stroke-width="1.5"/>` : `<path d="M${x1} ${y1} V${mid} H${x2} V${y2}" fill="none" stroke="#9ca3af" stroke-width="1.5"/>`);
  }
  for (const nodo of L.nodos) {
    const p = nodo.persona;
    const x = nodo.x + pad; const y = nodo.y + top;
    const tone = TONE_HEX[areaTone(p.sector)];
    const r = roles(p);
    parts.push(`<g><rect x="${x}" y="${y}" width="${L.ancho}" height="${L.alto}" rx="10" fill="#ffffff" stroke="#e5e7eb"/>`,
      `<rect x="${x}" y="${y}" width="5" height="${L.alto}" rx="2" fill="${tone}"/>`,
      `<text x="${x + 14}" y="${y + 24}" font-size="14" font-weight="700" fill="#111827">${escape(corto(p.nombre, 22))}</text>`,
      `<text x="${x + 14}" y="${y + 42}" font-size="11.5" fill="#374151">${escape(corto(r[0]?.titulo || '', 30))}</text>`,
      r.length > 1 ? `<text x="${x + 14}" y="${y + 58}" font-size="10.5" fill="${tone}">${escape(corto(`También: ${r.slice(1).map((item) => item.titulo).join(', ')}`, 34))}</text>` : '',
      `<text x="${x + 14}" y="${y + 74}" font-size="10" fill="#6b7280">${escape(corto((p.unidades || []).length ? p.unidades.join(' · ') : p.sector || '', 36))}</text></g>`);
  }
  parts.push('</svg>');
  return { svg: parts.join(''), width: W, height: H };
}
