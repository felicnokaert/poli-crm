// RRHH · organigrama (3/12, Felipe: «nada es fijo, todo variable»). Se arma en vivo desde los legajos: cada persona
// tiene UN «reporta a» (la línea del árbol) y puede ocupar más de un rol (puestos_extra), que se muestran en su tarjeta.

export const AREAS = ['Dirección', 'Gerencia', 'Ventas', 'Marketing', 'Administración', 'RRHH', 'Compras', 'Depósito Villa Domínico', 'Depósito Mar del Plata'];
export const UNIDADES = ['Poliplast', 'Resinplast', 'Imperpur Carrozados', 'Imperpur Aplicación', 'Penosil', 'PURMAC', 'Poliocho (PV 0003)', 'MAS TIN'];
export const DEPOSITOS = ['Villa Domínico', 'Mar del Plata'];
export const ESTADOS_LEGAJO = { activo: 'Activo', revisar: 'A revisar', baja: 'Dados de baja' };

// Color por área (variables de styles.css); se usa en la tarjeta y en la imagen exportada.
const AREA_TONE = {
  'Dirección': 'dir', 'Gerencia': 'dir', 'Ventas': 'ventas', 'Marketing': 'mkt', 'Administración': 'adm', 'RRHH': 'adm',
  'Compras': 'adm', 'Depósito Villa Domínico': 'vd', 'Depósito Mar del Plata': 'mdp',
};
export const areaTone = (area) => AREA_TONE[area] || 'otro';
export const TONE_HEX = { dir: '#1f2937', ventas: '#c81e25', mkt: '#7c3aed', adm: '#0f766e', vd: '#2563eb', mdp: '#d97706', otro: '#6b7280' };

// 05/12 (testeo, OK de Felipe): datos que faltan en un legajo. CUIL con dígito verificador (AFIP: pesos 5,4,3,2,7,6,5,4,3,2).
export function cuilValido(cuil = '') {
  const d = String(cuil || '').replace(/\D/g, '');
  if (d.length !== 11) return false;
  const pesos = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const suma = pesos.reduce((t, p, i) => t + p * Number(d[i]), 0);
  let dv = 11 - (suma % 11);
  if (dv === 11) dv = 0;
  if (dv === 10) return false;
  return dv === Number(d[10]);
}

/** Lo que le falta a un legajo, en palabras. A los dados de baja solo se les pide la fecha de baja. */
export function datosQueFaltan(legajo = {}) {
  if (!legajo) return [];
  if (legajo.estado === 'baja') return legajo.baja_fecha ? [] : ['dado de baja sin fecha de baja'];
  const falta = [];
  if (!String(legajo.cuil || '').trim()) falta.push('sin CUIL');
  else if (!cuilValido(legajo.cuil)) falta.push('CUIL inválido');
  if (!legajo.ingreso_real && !legajo.ingreso_recibo) falta.push('sin fecha de ingreso');
  if (!legajo.fecha_nacimiento) falta.push('sin fecha de nacimiento');
  return falta;
}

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

// ---- Mover con sentido (4/12, Felipe: «que se puedan mover las cajitas, pero que tenga sentido, no como un PowerPoint») ----
// Reglas: nadie reporta a alguien de su propio equipo (círculo), y arriba de todo queda UNA sola persona (la raíz, David).

const vivosDe = (legajos) => legajos.filter(enOrganigrama);
const nombreDe = (legajos, id) => legajos.find((item) => item.id === id)?.nombre || 'esa persona';

// Quién está arriba de todo con un jefe válido (las raíces del árbol que no son huérfanos).
export function raicesDe(legajos = []) {
  const { raices, huerfanos } = arbol(legajos);
  const sueltos = new Set(huerfanos.map((item) => item.id));
  return raices.map((nodo) => nodo.persona).filter((persona) => !sueltos.has(persona.id));
}

// ¿Se puede poner a «id» debajo de «jefe»? Devuelve { ok, motivo } con un texto que entiende cualquiera.
export function puedeMover(legajos = [], id, jefe) {
  const persona = legajos.find((item) => item.id === id);
  if (!persona || !enOrganigrama(persona)) return { ok: false, motivo: 'Esa persona no está en el organigrama.' };
  const actual = persona.reporta_a || null;
  if ((jefe || null) === actual) {
    return { ok: false, motivo: jefe ? `${persona.nombre} ya reporta a ${nombreDe(legajos, jefe)}.` : `${persona.nombre} ya está arriba de todo.` };
  }
  if (!jefe) {
    const otras = raicesDe(legajos).filter((item) => item.id !== id);
    if (otras.length) return { ok: false, motivo: `Arriba de todo solo puede haber una persona (${otras.map((item) => item.nombre).join(', ')}). Elegí a quién reporta ${persona.nombre}.` };
    return { ok: true, motivo: '' };
  }
  const nuevo = legajos.find((item) => item.id === jefe);
  if (!nuevo || !enOrganigrama(nuevo)) return { ok: false, motivo: 'Ese jefe no está activo en el organigrama.' };
  if (id === jefe) return { ok: false, motivo: 'Nadie puede reportarse a sí mismo.' };
  if (creaCirculo(vivosDe(legajos), id, jefe)) return { ok: false, motivo: `No se puede: ${nuevo.nombre} es parte del equipo de ${persona.nombre}.` };
  return { ok: true, motivo: '' };
}

// Jefes posibles para «id» (sin su propio equipo ni él mismo), ordenados por nombre.
export function jefesPosibles(legajos = [], id) {
  return vivosDe(legajos)
    .filter((item) => item.id !== id && !creaCirculo(vivosDe(legajos), id, item.id))
    .sort((a, b) => String(a.nombre || '').localeCompare(String(b.nombre || ''), 'es'));
}

// Hermanos de «id» en el orden en que se dibujan (mismo jefe; o las raíces si está arriba).
export function hermanos(legajos = [], id) {
  const { raices } = arbol(legajos);
  const buscar = (lista) => {
    for (const nodo of lista) {
      if (nodo.persona.id === id) return lista;
      const dentro = buscar(nodo.hijos);
      if (dentro) return dentro;
    }
    return null;
  };
  return (buscar(raices) || []).map((nodo) => nodo.persona);
}

// Renumera una lista (10, 20, 30…) y devuelve solo los cambios de «orden».
const renumerar = (lista) => lista.map((persona, i) => ({ id: persona.id, orden: (i + 1) * 10, antes: persona.orden ?? null }))
  .filter((item) => Number(item.antes) !== item.orden || item.antes === null)
  .map(({ id, orden }) => ({ id, orden }));

// Cambios para mover a «id» bajo «jefe»: «reporta a» nuevo y queda último entre sus nuevos compañeros.
export function cambiosMover(legajos = [], id, jefe) {
  const check = puedeMover(legajos, id, jefe);
  if (!check.ok) return { ok: false, motivo: check.motivo, cambios: [] };
  const companeros = vivosDe(legajos).filter((item) => item.id !== id && (item.reporta_a || null) === (jefe || null));
  const ultimo = companeros.reduce((max, item) => Math.max(max, Number(item.orden ?? 0) || 0), 0);
  return { ok: true, motivo: '', cambios: [{ id, reporta_a: jefe || null, orden: ultimo + 10 }] };
}

// Cambios para correr a «id» un lugar antes (-1) o después (+1) entre sus compañeros. Nunca cambia el jefe.
export function cambiosOrden(legajos = [], id, paso) {
  const lista = hermanos(legajos, id);
  const i = lista.findIndex((item) => item.id === id);
  const j = i + (paso < 0 ? -1 : 1);
  if (i < 0 || j < 0 || j >= lista.length) return { ok: false, motivo: paso < 0 ? 'Ya está primero.' : 'Ya está último.', cambios: [] };
  const nueva = [...lista];
  [nueva[i], nueva[j]] = [nueva[j], nueva[i]];
  return { ok: true, motivo: '', cambios: renumerar(nueva) };
}

// Foto de cómo está (para «Deshacer» y «Volver a como estaba»).
export const foto = (legajos = []) => legajos.map((item) => ({ id: item.id, reporta_a: item.reporta_a || null, orden: item.orden ?? null }));

// Lo que hay que guardar para que «legajos» vuelva a ser como «antes» (solo lo que cambió).
export function cambiosParaVolver(legajos = [], antes = []) {
  const actual = new Map(legajos.map((item) => [item.id, item]));
  const out = [];
  for (const fila of antes) {
    const hoy = actual.get(fila.id);
    if (!hoy) continue;
    const patch = { id: fila.id };
    if ((hoy.reporta_a || null) !== (fila.reporta_a || null)) patch.reporta_a = fila.reporta_a || null;
    if ((hoy.orden ?? null) !== (fila.orden ?? null)) patch.orden = fila.orden ?? null;
    if (Object.keys(patch).length > 1) out.push(patch);
  }
  return out;
}

// El inverso de unos cambios (lo que tenían antes esas personas en esos campos).
export function inversos(legajos = [], cambios = []) {
  const byId = new Map(legajos.map((item) => [item.id, item]));
  return cambios.map((patch) => {
    const before = byId.get(patch.id) || {};
    const inv = { id: patch.id };
    for (const key of Object.keys(patch)) if (key !== 'id') inv[key] = before[key] ?? null;
    return inv;
  });
}

// Cómo se muestra el equipo de cada jefe en el árbol vertical: «auto» (los que no tienen gente a cargo van en pila),
// «fila» (todos al lado) o «columna» (uno debajo del otro, para equipos grandes).
export const MODOS_EQUIPO = { auto: 'Automático', fila: 'En fila', columna: 'En columna' };
export const modoEquipo = (persona, modos = {}) => {
  const value = persona?.org_equipo || (typeof modos === 'function' ? modos(persona) : modos?.[persona?.id]) || 'auto';
  return MODOS_EQUIPO[value] ? value : 'auto';
};

// Posiciones de las tarjetas: x = izquierda, y = arriba. Sirve para la pantalla y para la imagen (misma forma).
// orientacion «v» = de arriba hacia abajo; «h» = de izquierda a derecha. Cada segmento es una línea con puntos.
export function layout(raices = [], { ancho = 200, alto = 84, sepX = 24, sepY = 48, sepPila = 12, sangria = 30, orientacion = 'v', modos = {} } = {}) {
  return orientacion === 'h' ? layoutH(raices, { ancho, alto, sepX: Math.max(sepX, 36), sepPila }) : layoutV(raices, { ancho, alto, sepX, sepY, sepPila, sangria, modos });
}

function layoutV(raices, { ancho, alto, sepX, sepY, sepPila, sangria, modos }) {
  const nodos = [];
  const segmentos = [];
  const cache = new Map();
  const partes = (nodo) => {
    const modo = modoEquipo(nodo.persona, modos);
    if (modo === 'fila') return nodo.hijos.map((hijo) => ({ tipo: 'rama', nodo: hijo }));
    return grupos(nodo);
  };
  // Ancho y alto de la rama completa.
  const medir = (nodo) => {
    if (cache.has(nodo)) return cache.get(nodo);
    let size;
    if (!nodo.hijos.length) size = { w: ancho, h: alto };
    else if (modoEquipo(nodo.persona, modos) === 'columna') {
      const hs = nodo.hijos.map(medir);
      size = { w: Math.max(ancho, sangria + Math.max(...hs.map((item) => item.w))), h: alto + hs.reduce((sum, item) => sum + sepPila + item.h, 0) + sepPila };
    } else {
      const gs = partes(nodo);
      const medidas = gs.map((g) => (g.tipo === 'rama' ? medir(g.nodo) : { w: anchoPila(g), h: g.nodos.length * alto + (g.nodos.length - 1) * sepPila }));
      const total = medidas.reduce((sum, item) => sum + item.w, 0) + sepX * (gs.length - 1);
      size = { w: Math.max(ancho, total), h: alto + sepY + Math.max(...medidas.map((item) => item.h)) };
    }
    cache.set(nodo, size);
    return size;
  };
  // 4/12: una pila de 2+ compañeros va corrida a la derecha con una línea al costado que llega a cada uno
  // (antes iban encadenados por el medio y parecía que Marcos le reportaba a Braian).
  const PILA_SANGRIA = 20;
  const anchoPila = (g) => ancho + (g.nodos.length > 1 ? PILA_SANGRIA : 0);
  // izq: dentro de una columna la tarjeta va a la izquierda de su rama (así la línea llega corta).
  const ubicar = (nodo, x0, y, nivel, izq = false) => {
    const { w } = medir(nodo);
    const columna = nodo.hijos.length && modoEquipo(nodo.persona, modos) === 'columna';
    const x = columna || izq ? x0 : x0 + (w - ancho) / 2;
    nodos.push({ persona: nodo.persona, x, y, nivel });
    if (!nodo.hijos.length) return { x, y };
    if (columna) {
      const espina = x + Math.min(18, sangria / 2);
      let yy = y + alto + sepPila;
      for (const hijo of nodo.hijos) {
        const r = ubicar(hijo, x + sangria, yy, nivel + 1, true);
        segmentos.push({ puntos: [[espina, y + alto], [espina, r.y + alto / 2], [r.x, r.y + alto / 2]] });
        yy += medir(hijo).h + sepPila;
      }
      return { x, y };
    }
    const gs = partes(nodo);
    const anchoDe = (g) => (g.tipo === 'rama' ? medir(g.nodo).w : anchoPila(g));
    const total = gs.reduce((sum, g) => sum + anchoDe(g), 0) + sepX * (gs.length - 1);
    let cx = x0 + (w - total) / 2;
    const yk = y + alto + sepY;
    const px = x + ancho / 2;
    const py = y + alto;
    const mid = py + sepY / 2;
    for (const g of gs) {
      if (g.tipo === 'rama') {
        const r = ubicar(g.nodo, cx, yk, nivel + 1);
        segmentos.push({ puntos: [[px, py], [px, mid], [r.x + ancho / 2, mid], [r.x + ancho / 2, yk]] });
      } else if (g.nodos.length === 1) {
        segmentos.push({ puntos: [[px, py], [px, mid], [cx + ancho / 2, mid], [cx + ancho / 2, yk]] });
        nodos.push({ persona: g.nodos[0].persona, x: cx, y: yk, nivel: nivel + 1 });
      } else {
        const espina = cx + PILA_SANGRIA / 2;
        const ultimo = yk + (g.nodos.length - 1) * (alto + sepPila) + alto / 2;
        segmentos.push({ puntos: [[px, py], [px, mid], [espina, mid], [espina, ultimo]] });
        g.nodos.forEach((hijo, i) => {
          const yy = yk + i * (alto + sepPila);
          nodos.push({ persona: hijo.persona, x: cx + PILA_SANGRIA, y: yy, nivel: nivel + 1 });
          segmentos.push({ puntos: [[espina, yy + alto / 2], [cx + PILA_SANGRIA, yy + alto / 2]] });
        });
      }
      cx += anchoDe(g) + sepX;
    }
    return { x, y };
  };
  let x0 = 0;
  let height = 0;
  for (const raiz of raices) {
    const { w, h } = medir(raiz);
    ubicar(raiz, x0, 0, 0);
    height = Math.max(height, h);
    x0 += w + sepX * 2;
  }
  return { nodos, segmentos, width: Math.max(ancho, x0 - sepX * 2), height: Math.max(height, raices.length ? alto : 0), ancho, alto, orientacion: 'v' };
}

function layoutH(raices, { ancho, alto, sepX, sepPila }) {
  const nodos = [];
  const segmentos = [];
  const cache = new Map();
  const medir = (nodo) => {
    if (cache.has(nodo)) return cache.get(nodo);
    const h = nodo.hijos.length ? Math.max(alto, nodo.hijos.reduce((sum, hijo) => sum + medir(hijo), 0) + sepPila * (nodo.hijos.length - 1)) : alto;
    cache.set(nodo, h);
    return h;
  };
  let width = ancho;
  const ubicar = (nodo, y0, nivel) => {
    const h = medir(nodo);
    const x = nivel * (ancho + sepX);
    const y = y0 + (h - alto) / 2;
    width = Math.max(width, x + ancho);
    nodos.push({ persona: nodo.persona, x, y, nivel });
    const total = nodo.hijos.reduce((sum, hijo) => sum + medir(hijo), 0) + sepPila * (nodo.hijos.length - 1);
    let cy = y0 + (h - total) / 2;
    const px = x + ancho;
    const py = y + alto / 2;
    const mx = px + sepX / 2;
    for (const hijo of nodo.hijos) {
      const r = ubicar(hijo, cy, nivel + 1);
      segmentos.push({ puntos: [[px, py], [mx, py], [mx, r.y + alto / 2], [r.x, r.y + alto / 2]] });
      cy += medir(hijo) + sepPila;
    }
    return { x, y };
  };
  let y0 = 0;
  for (const raiz of raices) {
    ubicar(raiz, y0, 0);
    y0 += medir(raiz) + sepPila * 3;
  }
  return { nodos, segmentos, width, height: Math.max(0, y0 - sepPila * 3), ancho, alto, orientacion: 'h' };
}

// Línea de un segmento como «d» de SVG (con un corrido opcional).
export const segmentoD = (segmento, dx = 0, dy = 0) => segmento.puntos.map(([x, y], i) => `${i ? 'L' : 'M'}${x + dx} ${y + dy}`).join(' ');

const escape = (text) => String(text ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const corto = (text, max) => (String(text || '').length > max ? `${String(text).slice(0, max - 1)}…` : String(text || ''));

// Imagen del organigrama (SVG con letras del sistema) para descargar o pasar a PNG.
export function organigramaSvg(legajos = [], { titulo = 'Organigrama · Grupo Poliplast', fecha = '', orientacion = 'v', modos = {} } = {}) {
  const { raices } = arbol(legajos);
  const L = layout(raices, { ancho: 196, alto: 84, sepX: 18, sepY: 44, orientacion, modos });
  const pad = 24;
  const top = 56;
  const W = L.width + pad * 2;
  const H = L.height + top + pad;
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Inter, system-ui, sans-serif">`,
    `<rect width="${W}" height="${H}" fill="#ffffff"/>`,
    `<text x="${pad}" y="32" font-size="18" font-weight="700" fill="#111827">${escape(titulo)}</text>`,
    fecha ? `<text x="${W - pad}" y="32" font-size="12" fill="#6b7280" text-anchor="end">${escape(fecha)}</text>` : ''];
  for (const s of L.segmentos) parts.push(`<path d="${segmentoD(s, pad, top)}" fill="none" stroke="#9ca3af" stroke-width="1.5"/>`);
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
  return { svg: parts.join(''), width: W, height: H, orientacion: L.orientacion };
}
