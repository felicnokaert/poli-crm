// Depósito 3D — PLANO EDITABLE (02/12, Felipe vía orquestador: «como app de arquitecto / Sims»). El plano es una lista de
// objetos (racks, estanterías, losa, escalera, otros) con posición (centro x, z en metros), medidas y giro (0 o 90°).
// Se arma uno de fábrica a partir del galpón (deposito3d-config.mjs) y lo edita el Jefe de depósito o un administrador;
// lo guardado vive en la base del CRM (deposito_layout). Lógica pura: el editor (EditorPlano.jsx) y la escena 3D lo usan.
import { colorFamilia } from './deposito3d.mjs';
import { acomodar, bultosDe } from './deposito3d-carga.mjs';

export const TIPOS_OBJETO = {
  rack: { label: 'Rack', color: '#1d4ed8' },
  estanteria: { label: 'Estantería', color: '#c2410c' },
  losa: { label: 'Losa', color: '#9ca3af' },
  escalera: { label: 'Escalera', color: '#374151' },
  otro: { label: 'Otro (pallets, mesa…)', color: '#a16207' },
};

const r2 = (n) => Math.round(Number(n) * 100) / 100;
let seq = 0;
export const nuevoId = (tipo = 'obj') => `${tipo}-${Date.now().toString(36)}-${(seq++).toString(36)}`;

/** Medidas en planta (ancho en x, largo en z) según el giro. */
export function huella(o) {
  const largo = Number(o.largo) || 1; const prof = Number(o.prof) || 1;
  return o.rot === 90 ? { ancho: largo, largo: prof } : { ancho: prof, largo };
}

/** Deja el objeto dentro del galpón (no se puede sacar afuera arrastrando). */
export function dentro(o, plano) {
  const h = huella(o);
  const x = Math.min(Math.max(Number(o.x) || 0, h.ancho / 2), plano.ancho - h.ancho / 2);
  const z = Math.min(Math.max(Number(o.z) || 0, h.largo / 2), plano.largo - h.largo / 2);
  return { ...o, x: r2(x), z: r2(z) };
}

// ── 02/12 (Felipe: «pulirlo: copiar y pegar racks y demás; no se edita el stock, sí el orden o la distancia entre racks»)
/** Caja en planta de un objeto. */
export function caja(o) {
  const h = huella(o);
  return { x0: o.x - h.ancho / 2, x1: o.x + h.ancho / 2, z0: o.z - h.largo / 2, z1: o.z + h.largo / 2 };
}
const ignorar = (b) => b.tipo === 'losa'; // la losa es un piso de arriba: abajo se puede poner cosas

/** Espacio libre a cada lado (izquierda/derecha = paredes laterales, fondo/frente) hasta el objeto o la pared más cercana. */
export function distancias(o, plano, excluir = []) {
  const a = caja(o);
  const res = { izquierda: a.x0, derecha: plano.ancho - a.x1, fondo: a.z0, frente: plano.largo - a.z1 };
  for (const otro of plano.objetos) {
    if (otro.id === o.id || excluir.includes(otro.id) || ignorar(otro) || ignorar(o)) continue;
    const b = caja(otro);
    const solapaZ = b.z0 < a.z1 - 1e-6 && b.z1 > a.z0 + 1e-6;
    const solapaX = b.x0 < a.x1 - 1e-6 && b.x1 > a.x0 + 1e-6;
    if (solapaZ && b.x1 <= a.x0 + 1e-6) res.izquierda = Math.min(res.izquierda, a.x0 - b.x1);
    if (solapaZ && b.x0 >= a.x1 - 1e-6) res.derecha = Math.min(res.derecha, b.x0 - a.x1);
    if (solapaX && b.z1 <= a.z0 + 1e-6) res.fondo = Math.min(res.fondo, a.z0 - b.z1);
    if (solapaX && b.z0 >= a.z1 - 1e-6) res.frente = Math.min(res.frente, b.z0 - a.z1);
  }
  for (const k of Object.keys(res)) res[k] = r2(Math.max(0, res[k]));
  return res;
}

/** Mueve el objeto para que quede `valor` metros libres de ese lado (escribir 3 = pasillo de 3 m). */
export function fijarDistancia(o, lado, valor, plano) {
  const v = Number(String(valor).replace(',', '.'));
  if (!Number.isFinite(v) || v < 0) return o;
  const delta = v - distancias(o, plano)[lado];
  const mov = { izquierda: { x: o.x + delta }, derecha: { x: o.x - delta }, fondo: { z: o.z + delta }, frente: { z: o.z - delta } }[lado];
  return mov ? dentro({ ...o, ...mov }, plano) : o;
}

/** Mueve varios juntos sin que ninguno salga del galpón (el grupo frena entero contra la pared). */
export function moverGrupo(objetos, ids, dx, dz, plano) {
  const elegidos = objetos.filter((o) => ids.includes(o.id));
  if (!elegidos.length) return objetos;
  const cajas = elegidos.map(caja);
  const minX = Math.min(...cajas.map((c) => c.x0)); const maxX = Math.max(...cajas.map((c) => c.x1));
  const minZ = Math.min(...cajas.map((c) => c.z0)); const maxZ = Math.max(...cajas.map((c) => c.z1));
  const mx = Math.min(Math.max(dx, -minX), plano.ancho - maxX);
  const mz = Math.min(Math.max(dz, -minZ), plano.largo - maxZ);
  return objetos.map((o) => (ids.includes(o.id) ? { ...o, x: r2(o.x + mx), z: r2(o.z + mz) } : o));
}

/** Eje en el que están puestos (racks uno al lado del otro → 'x'; uno detrás del otro → 'z'). */
export function ejeDe(elegidos = []) {
  if (elegidos.length < 2) return 'x';
  const xs = elegidos.map((o) => o.x); const zs = elegidos.map((o) => o.z);
  return Math.max(...xs) - Math.min(...xs) >= Math.max(...zs) - Math.min(...zs) ? 'x' : 'z';
}

/** Ordena los elegidos con el mismo pasillo entre uno y otro (el primero no se mueve). */
export function separar(objetos, ids, pasillo, plano, eje = null) {
  const g = Number(String(pasillo).replace(',', '.'));
  const elegidos = objetos.filter((o) => ids.includes(o.id));
  if (elegidos.length < 2 || !Number.isFinite(g) || g < 0) return objetos;
  const e = eje || ejeDe(elegidos);
  const [a, b] = e === 'x' ? ['x0', 'x1'] : ['z0', 'z1'];
  const orden = [...elegidos].sort((p, q) => caja(p)[a] - caja(q)[a]);
  const nuevos = new Map();
  let borde = caja(orden[0])[b];
  nuevos.set(orden[0].id, orden[0]);
  for (const o of orden.slice(1)) {
    const c = caja(o); const tam = c[b] - c[a];
    const centro = borde + g + tam / 2;
    const movido = e === 'x' ? { ...o, x: r2(centro) } : { ...o, z: r2(centro) };
    nuevos.set(o.id, dentro(movido, plano));
    borde = centro + tam / 2;
  }
  return objetos.map((o) => nuevos.get(o.id) || o);
}

/** Alinea los elegidos contra un borde: 'fondo', 'frente', 'izquierda' o 'derecha' (el del más extremo). */
export function alinear(objetos, ids, borde) {
  const elegidos = objetos.filter((o) => ids.includes(o.id));
  if (elegidos.length < 2) return objetos;
  const cs = elegidos.map(caja);
  const ref = { fondo: Math.min(...cs.map((c) => c.z0)), frente: Math.max(...cs.map((c) => c.z1)), izquierda: Math.min(...cs.map((c) => c.x0)), derecha: Math.max(...cs.map((c) => c.x1)) }[borde];
  if (ref == null) return objetos;
  return objetos.map((o) => {
    if (!ids.includes(o.id)) return o;
    const h = huella(o);
    if (borde === 'fondo') return { ...o, z: r2(ref + h.largo / 2) };
    if (borde === 'frente') return { ...o, z: r2(ref - h.largo / 2) };
    if (borde === 'izquierda') return { ...o, x: r2(ref + h.ancho / 2) };
    return { ...o, x: r2(ref - h.ancho / 2) };
  });
}

/** Pega copias (ids nuevos, mismas medidas) al lado del grupo copiado; si no entran a la derecha, debajo, y si no, donde quepan. */
export function pegar(copiados = [], plano, pasillo = 1) {
  if (!copiados.length) return [];
  const cs = copiados.map(caja);
  const ancho = Math.max(...cs.map((c) => c.x1)) - Math.min(...cs.map((c) => c.x0));
  const largo = Math.max(...cs.map((c) => c.z1)) - Math.min(...cs.map((c) => c.z0));
  const maxX = Math.max(...cs.map((c) => c.x1)); const maxZ = Math.max(...cs.map((c) => c.z1));
  const [dx, dz] = maxX + pasillo + ancho <= plano.ancho ? [ancho + pasillo, 0] : maxZ + pasillo + largo <= plano.largo ? [0, largo + pasillo] : [0.5, 0.5];
  const nuevos = copiados.map((o) => ({ ...sanear(o), id: nuevoId(o.tipo), x: r2(o.x + dx), z: r2(o.z + dz) }));
  return moverGrupo(nuevos, nuevos.map((o) => o.id), 0, 0, plano);
}

// ── 02/12 (Felipe: «¿Cómo muevo los pallets de PURMAC? TODOS los productos tengo que poder decidir yo dónde van al
// editar»). plano.ubicaciones = { SKU: { obj, nivel } | { piso: true, x, z } }: el producto va a ese rack/estantería y
// nivel (0 = abajo), o al piso en ese punto. Lo que no tiene ubicación elegida sigue yendo por su zona (o a «Sin ubicar»).
// El stock (cantidades) no se toca: solo dónde se dibuja.
const normSku = (s) => String(s || '').trim().toUpperCase();

/** Todos los productos contados, con dónde están hoy: [{ sku, nombre, familia, cantidad, unidad, de }] (de = texto). */
export function productosDe(dep = {}, plano = {}) {
  const ub = plano.ubicaciones || {};
  const nombreObj = new Map((plano.objetos || []).map((o) => [o.id, o.nombre || (o.zona ? `${TIPOS_OBJETO[o.tipo]?.label || 'Rack'} ${o.zona}` : TIPOS_OBJETO[o.tipo]?.label || 'Objeto')]));
  const out = [];
  const sumar = (lista, base) => { for (const p of lista.productos || []) out.push({ ...p, sku: normSku(p.sku), de: base }); };
  for (const z of dep.zonas || []) for (const p of z.pasillos) sumar(p, `Zona ${z.zona} · pasillo ${p.num}`);
  for (const f of dep.sinUbicar || []) sumar(f, 'Sin ubicar');
  return out.map((p) => {
    const u = ub[p.sku];
    if (!u) return { ...p, elegido: false };
    if (u.piso) return { ...p, de: 'En el piso (elegido)', elegido: true };
    return { ...p, de: `${nombreObj.get(u.obj) || 'Rack borrado'} · nivel ${(Number(u.nivel) || 0) + 1} (elegido)`, elegido: true };
  });
}

/** Cambia la ubicación de varios SKU. destino = { obj, nivel } | { piso: true, x, z } | null (vuelve a su zona). */
export function ubicar(plano, skus = [], destino = null) {
  const ub = { ...(plano.ubicaciones || {}) };
  skus.forEach((sku, i) => {
    const k = normSku(sku);
    if (!k) return;
    if (!destino) { delete ub[k]; return; }
    if (destino.piso) ub[k] = { piso: true, x: r2(destino.x), z: r2(destino.z), orden: i };
    else ub[k] = { obj: destino.obj, nivel: Math.max(0, Math.round(Number(destino.nivel) || 0)) };
  });
  return { ...plano, ubicaciones: ub };
}

/** Saca del modelo lo que tiene ubicación elegida (para que no se dibuje dos veces) y lo devuelve aparte. */
export function separarElegidos(dep = {}, plano = {}) {
  const ub = plano.ubicaciones || {};
  const objetos = new Map((plano.objetos || []).map((o) => [o.id, o]));
  const enRack = new Map(); const enPiso = []; const quedan = [];
  const tomar = (lista) => (lista.productos || []).filter((p) => {
    const u = ub[normSku(p.sku)];
    if (!u) return true;
    if (u.piso) { enPiso.push({ p, u }); return false; }
    if (!objetos.has(u.obj)) return true; // el rack ya no existe: vuelve a su zona
    if (!enRack.has(u.obj)) enRack.set(u.obj, []);
    enRack.get(u.obj).push({ p, nivel: u.nivel || 0 });
    return false;
  });
  const zonas = (dep.zonas || []).map((z) => ({ ...z, pasillos: z.pasillos.map((p) => ({ ...p, productos: tomar(p) })) }));
  const sinUbicar = (dep.sinUbicar || []).map((f) => ({ ...f, productos: tomar(f) })).filter((f) => f.productos.length);
  void quedan;
  return { dep: { ...dep, zonas, sinUbicar }, enRack, enPiso };
}

/** Valores sanos para lo que se escribe a mano (nada en 0 ni negativo, niveles enteros). */
export function sanear(o) {
  const pos = (v, def, min = 0.1, max = 60) => { const n = Number(String(v).replace(',', '.')); return Number.isFinite(n) && n >= min ? Math.min(n, max) : def; };
  return {
    ...o,
    largo: r2(pos(o.largo, 2.8)), prof: r2(pos(o.prof, 1)), alto: r2(pos(o.alto, 2, 0.1, 15)),
    niveles: Math.max(1, Math.min(8, Math.round(Number(o.niveles) || 1))),
    lados: Number(o.lados) === 2 ? 2 : 1,
    rot: Number(o.rot) === 90 ? 90 : 0,
    zona: String(o.zona || '').slice(0, 12),
    ...(o.nombre ? { nombre: String(o.nombre).slice(0, 16) } : {}),
    ...(Array.isArray(o.alturas) && o.alturas.length === Math.max(1, Math.min(8, Math.round(Number(o.niveles) || 1))) ? { alturas: o.alturas.map((h) => r2(Math.min(6, Math.max(0.2, Number(h) || 0.2)))) } : { alturas: undefined }),
  };
}

/** 02/12 (Felipe, videos de Mar del Plata: «el rack de la pared tiene el primer nivel más bajo»): la altura de CADA nivel.
 *  `o.alturas` = lista de alturas (m), una por nivel, de abajo hacia arriba; sin lista (o si no coincide con los niveles),
 *  todos iguales (alto ÷ niveles). Devuelve también dónde arranca cada nivel. */
export function alturasDe(o = {}) {
  const n = Math.max(1, Math.round(Number(o.niveles) || 1));
  const alto = Number(o.alto) || 2;
  const lista = Array.isArray(o.alturas) && o.alturas.length === n && o.alturas.every((h) => Number(h) > 0) ? o.alturas.map((h) => r2(Number(h))) : Array.from({ length: n }, () => r2(alto / n));
  const pisos = []; let y = 0;
  for (const h of lista) { pisos.push(r2(y)); y += h; }
  return { alturas: lista, pisos };
}

/** Cambia la altura de un nivel: el alto total pasa a ser la suma. */
export function conAlturaNivel(o, nivel, valor) {
  const v = Number(String(valor).replace(',', '.'));
  if (!Number.isFinite(v) || v < 0.2 || v > 6) return o;
  const { alturas } = alturasDe(o);
  const nuevas = alturas.map((h, i) => (i === nivel ? r2(v) : h));
  return { ...o, alturas: nuevas, alto: r2(nuevas.reduce((a, b) => a + b, 0)) };
}

/** Plano de fábrica: el galpón de la configuración (Villa Domínico) o uno simple (Mar del Plata, sin plano todavía). */
export function planoBase(dep, medidas, galpon) {
  const m = medidas;
  const paso = m.moduloLargo + m.columna;
  const objetos = [];
  if (galpon) {
    const g = galpon;
    const p1 = m.profundidad;
    let x = g.margenPared;
    const losa = { x0: g.ancho - g.losa.fondo, x1: g.ancho, z1: g.largo - g.escalera.desdeFrente - g.escalera.ancho };
    losa.z0 = losa.z1 - g.losa.largo;
    for (const f of g.filas) {
      const ancho = f.lados === 2 ? p1 * 2 + 0.1 : p1;
      const x0 = f.contra === 'derecha' ? g.ancho - g.margenPared - ancho : x;
      const mods = f.modulos || Math.max(1, Math.floor((g.largo - g.frenteLibre - g.fondoLibre - m.columna) / paso));
      const largo = mods * paso + m.columna;
      objetos.push({ id: `rack-${f.zona}`, tipo: 'rack', zona: f.zona, x: r2(x0 + ancho / 2), z: r2(g.fondoLibre + largo / 2), rot: 0, largo: r2(largo), prof: r2(ancho), alto: m.alto, niveles: m.niveles, lados: f.lados === 2 ? 2 : 1 });
      x = x0 + ancho + m.pasillo;
    }
    objetos.push({ id: 'losa', tipo: 'losa', zona: g.zonaLosa, x: r2((losa.x0 + losa.x1) / 2), z: r2((losa.z0 + losa.z1) / 2), rot: 0, largo: g.losa.largo, prof: g.losa.fondo, alto: g.losa.alto, niveles: 1, lados: 1 });
    objetos.push({ id: 'escalera', tipo: 'escalera', zona: '', x: r2((losa.x0 + losa.x1) / 2), z: r2(losa.z1 + g.escalera.ancho / 2), rot: 90, largo: g.losa.fondo, prof: g.escalera.ancho, alto: g.losa.alto + (g.losa.espesor || 0.25), niveles: 1, lados: 1 });
    const bl = g.bajoLosa;
    for (let i = 0; i < bl.filas; i += 1) {
      const mods = bl.modulos || 2;
      const largo = mods * paso + m.columna;
      objetos.push({ id: `bajo-losa-${i}`, tipo: 'estanteria', zona: '', x: r2(g.ancho - g.margenPared - bl.profundidad / 2 - i * (bl.profundidad + 2.4)), z: r2(losa.z1 - 0.5 - largo / 2), rot: 0, largo: r2(largo), prof: bl.profundidad, alto: bl.alto, niveles: bl.niveles, lados: 1 });
    }
    return { dep, ancho: g.ancho, largo: g.largo, objetos };
  }
  // 02/12 (Felipe, 2 videos de Mar del Plata): zona de trabajo de ~10 × 13 m con 2 racks de pallets en L (uno largo contra
  // la pared del fondo, de 3 niveles, con el primero más bajo; el otro dobla por la pared izquierda), una estantería metálica
  // baja con bidones y 2 escaleras móviles. APROXIMADO: se ajusta en el editor.
  if (dep === 'mdq') {
    // 02/12 (fotos de Felipe desde la oficina): pared del fondo = rack de pallets de 3 módulos con piso + 3 niveles (el 1.º
    // más bajo; arriba bolsones y pallets de cajas), escalera móvil a su izquierda, autoelevador al frente y cajas sobre
    // pallet a la derecha. Pared izquierda = estantería metálica larga y baja (5 estantes) con la zona de trasvase adelante
    // (tambores con canilla, baldes). Mesa de trabajo gris en el centro, cerca de la ventana de la oficina. Carro de
    // tambores a la derecha. APROXIMADO: se ajusta en el editor.
    const prof = m.profundidad || 1; const mp = 0.3;
    const largoFondo = 3 * paso + m.columna;
    const alturas = [1.2, 1.0, 1.3, 1.5];
    objetos.push({ id: 'rack-fondo', tipo: 'rack', zona: 'A', x: r2(1 + largoFondo / 2), z: r2(mp + prof / 2), rot: 90, largo: r2(largoFondo), prof, alto: r2(alturas.reduce((a, b) => a + b, 0)), niveles: 4, lados: 1, alturas });
    objetos.push({ id: 'estanteria-izq', tipo: 'estanteria', zona: 'B', x: r2(mp + 0.25), z: 6, rot: 0, largo: 6, prof: 0.5, alto: 2, niveles: 5, lados: 1, nombre: 'Estantería' });
    objetos.push({ id: 'trasvase', tipo: 'otro', zona: '', nombre: 'Trasvase', x: 2.2, z: 6, rot: 0, largo: 3, prof: 1, alto: 1, niveles: 1, lados: 1 });
    objetos.push({ id: 'mesa', tipo: 'otro', zona: '', nombre: 'Mesa', x: 5.5, z: 9, rot: 90, largo: 2.4, prof: 1.2, alto: 0.9, niveles: 1, lados: 1 });
    objetos.push({ id: 'escalera-movil-1', tipo: 'otro', zona: '', nombre: 'Escalera', x: 0.55, z: 0.9, rot: 0, largo: 1.2, prof: 0.5, alto: 2.4, niveles: 1, lados: 1 });
    objetos.push({ id: 'autoelevador', tipo: 'otro', zona: '', nombre: 'Autoelev.', x: 5, z: 3.6, rot: 0, largo: 2.4, prof: 1.2, alto: 2.1, niveles: 1, lados: 1 });
    objetos.push({ id: 'cajas-pallet', tipo: 'otro', zona: '', nombre: 'Cajas', x: 9.2, z: 2.4, rot: 0, largo: 1.2, prof: 1, alto: 1.2, niveles: 1, lados: 1 });
    objetos.push({ id: 'carro-tambores', tipo: 'otro', zona: '', nombre: 'Carro', x: 9.3, z: 6.5, rot: 0, largo: 1.2, prof: 0.8, alto: 1.2, niveles: 1, lados: 1 });
    return { dep, ancho: 10, largo: 13, objetos };
  }
  // Sin plano: galpón de 20 × 30 m con una hilera de 3 racks por zona, desde el fondo
  const ancho = 20; const largo = 30;
  ['A', 'B', 'C', 'D'].forEach((zona, i) => {
    const l = 3 * paso + m.columna;
    objetos.push({ id: `rack-${zona}`, tipo: 'rack', zona, x: r2(1 + m.profundidad / 2 + i * (m.profundidad + m.pasillo)), z: r2(1 + l / 2), rot: 0, largo: r2(l), prof: m.profundidad, alto: m.alto, niveles: m.niveles, lados: 1 });
  });
  return { dep, ancho, largo, objetos };
}

/** Un objeto nuevo del tipo pedido, en el centro del galpón (el editor lo deja dentro). */
export function objetoNuevo(tipo, plano, medidas) {
  const paso = medidas.moduloLargo + medidas.columna;
  const base = {
    rack: { largo: r2(2 * paso + medidas.columna), prof: medidas.profundidad, alto: medidas.alto, niveles: medidas.niveles, lados: 1, zona: '' },
    estanteria: { largo: r2(2 * paso + medidas.columna), prof: 0.6, alto: 2, niveles: 4, lados: 1, zona: '' },
    losa: { largo: 8, prof: 4, alto: 3, niveles: 1, lados: 1, zona: 'P' },
    escalera: { largo: 4, prof: 1.2, alto: 3.25, niveles: 1, lados: 1, zona: '' },
    otro: { largo: 1.2, prof: 1, alto: 1, niveles: 1, lados: 1, zona: '' },
  }[tipo] || {};
  return dentro({ id: nuevoId(tipo), tipo, x: plano.ancho / 2, z: plano.largo / 2, rot: 0, ...base }, plano);
}

/**
 * Del plano a lo que dibuja la escena (mismo formato que maquetaGalpon): cada rack/estantería con zona recibe los
 * pasillos de su zona (en el orden del plano, del frente al fondo); la losa lleva arriba lo de su zona en pallets.
 * Cada rack lleva su giro (rot) y su centro (cx, cz): la escena gira todo alrededor de ese centro.
 */
export function maquetaPlano(depEntero, medidas, plano, { configDe = null } = {}) {
  const m = medidas;
  const paso = m.moduloLargo + m.columna;
  const largoPallet = (m.moduloLargo - 0.1 * (m.palletsPorNivel + 1)) / m.palletsPorNivel;
  const racks = []; const etiquetas = []; let fueraDeLugar = 0;
  // 02/12: lo que tiene ubicación elegida a mano se dibuja ahí (y no en su zona ni en «Sin ubicar»)
  const { dep, enRack, enPiso } = separarElegidos(depEntero, plano);
  const grupos = [];
  const colas = new Map(dep.zonas.map((z) => [z.zona, z.pasillos.map((p) => ({ ...p }))]));
  for (const o of plano.objetos.filter((x) => x.tipo === 'rack' || x.tipo === 'estanteria' || x.tipo === 'otro')) {
    const prof = o.lados === 2 ? (o.prof - 0.1) / 2 : o.prof;
    const x0 = o.x - o.prof / 2; // marco local: el rack corre a lo largo de z
    const z0 = o.z - o.largo / 2; const z1 = o.z + o.largo / 2;
    const giro = { rot: o.rot || 0, cx: o.x, cz: o.z };
    if (o.tipo === 'otro') {
      racks.push({ id: o.id, zona: '', etiqueta: '', tipo: 'piso', x: x0, ancho: o.prof, z0, y0: 0, largo: o.largo, modulos: 0, niveles: 1, alto: o.alto, altoNivel: o.alto, paso, columna: m.columna, cajas: [{ sku: '', familia: '', color: TIPOS_OBJETO.otro.color, x: o.x, y: 0.08 + o.alto / 2, z: o.z, w: o.prof * 0.95, h: Math.max(0.2, o.alto - 0.16), d: o.largo * 0.95 }], vacio: true, tocable: false, ...giro });
      continue;
    }
    const niveles = o.niveles; const altoNivel = o.alto / niveles;
    const { alturas, pisos } = alturasDe(o);
    const lugares = m.palletsPorNivel * niveles;
    const capacidad = Math.max(1, Math.floor((o.largo - m.columna) / paso));
    const cola = o.zona ? colas.get(o.zona) || [] : [];
    const lados = o.lados === 2 ? [x0, x0 + prof + 0.1] : [x0];
    lados.forEach((x, lado) => {
      let usados = 0;
      while (cola.length && usados < capacidad) {
        const p = cola.shift();
        const mods = Math.min(Math.max(1, Math.ceil(p.productos.length / lugares)), capacidad - usados);
        const entran = p.productos.slice(0, mods * lugares);
        fueraDeLugar += p.productos.length - entran.length;
        const segZ0 = z1 - (usados + mods) * paso - m.columna;
        const cajas = entran.map((prod, i) => {
          const modulo = Math.floor(i / lugares); const resto = i % lugares;
          const nivel = Math.floor(resto / m.palletsPorNivel); const lugar = resto % m.palletsPorNivel;
          return { sku: prod.sku, familia: prod.familia, color: colorFamilia(prod.familia), x: x + prof / 2, y: pisos[nivel] + 0.08 + (alturas[nivel] * 0.62) / 2, z: segZ0 + modulo * paso + m.columna + 0.1 + lugar * (largoPallet + 0.1) + largoPallet / 2, w: prof * 0.9, h: alturas[nivel] * 0.62, d: largoPallet };
        });
        racks.push({ id: p.id, zona: o.zona, etiqueta: String(p.num).slice(0, 14), x, ancho: prof, z0: segZ0, y0: 0, largo: mods * paso + m.columna, modulos: mods, niveles, alto: o.alto, altoNivel, pisos, paso, columna: m.columna, cajas, vacio: !cajas.length, tocable: true, pasilloLado: lado === 0 ? -1 : 1, ...giro });
        usados += mods;
      }
      if (usados < capacidad) {
        const mods = capacidad - usados;
        racks.push({ id: `${o.id}-vacio-${lado}`, zona: o.zona, etiqueta: '', x, ancho: prof, z0: z1 - capacidad * paso - m.columna, y0: 0, largo: mods * paso + m.columna, modulos: mods, niveles, alto: o.alto, altoNivel, pisos, paso, columna: m.columna, cajas: [], vacio: true, tocable: false, pasilloLado: 1, ...giro });
      }
    });
    // 02/12: los productos elegidos para este rack, en su nivel, desde la otra punta (la del fondo del rack)
    const elegidosAca = enRack.get(o.id) || [];
    if (elegidosAca.length) {
      const porNivel = new Map(); const cajas = [];
      for (const { p, nivel } of elegidosAca) {
        const n = Math.min(niveles - 1, Math.max(0, nivel));
        const k = porNivel.get(n) || 0;
        if (k >= capacidad * m.palletsPorNivel) { fueraDeLugar += 1; continue; }
        porNivel.set(n, k + 1);
        const modulo = Math.floor(k / m.palletsPorNivel); const lugar = k % m.palletsPorNivel;
        cajas.push({ sku: p.sku, familia: p.familia, color: colorFamilia(p.familia), x: lados[0] + prof / 2, y: pisos[n] + 0.08 + (alturas[n] * 0.62) / 2, z: z0 + m.columna + modulo * paso + 0.1 + lugar * (largoPallet + 0.1) + largoPallet / 2, w: prof * 0.9, h: alturas[n] * 0.62, d: largoPallet });
      }
      const nombre = o.nombre || (o.zona ? `${TIPOS_OBJETO[o.tipo]?.label || 'Rack'} ${o.zona}` : TIPOS_OBJETO[o.tipo]?.label || 'Rack');
      const id = `elegidos-${o.id}`;
      if (cajas.length) racks.push({ id, zona: o.zona, etiqueta: '', tipo: 'piso', x: lados[0], ancho: prof, z0, y0: 0, largo: o.largo, modulos: 0, niveles: 1, alto: o.alto, altoNivel: o.alto, paso, columna: m.columna, cajas, vacio: false, tocable: true, pasilloLado: -1, ...giro });
      grupos.push({ id, zona: o.zona || 'Elegidos', num: nombre, titulo: `${nombre} · ubicados a mano`, productos: elegidosAca.map(({ p }) => p) });
    }
    if (o.zona && o.tipo === 'rack') etiquetas.push({ texto: `Zona ${o.zona}`, x: o.x, z: o.rot === 90 ? o.z + o.prof / 2 + 1.2 : z1 + 1.6, y: o.alto + 1.9 });
  }
  // Losa: lo de su zona en pallets apoyados arriba
  const losaObj = plano.objetos.find((o) => o.tipo === 'losa');
  const escObj = plano.objetos.find((o) => o.tipo === 'escalera');
  let edificio = { ancho: plano.ancho, largo: plano.largo, losa: null, escalera: null };
  if (losaObj) {
    const h = huella(losaObj);
    const losa = { x0: losaObj.x - h.ancho / 2, x1: losaObj.x + h.ancho / 2, z0: losaObj.z - h.largo / 2, z1: losaObj.z + h.largo / 2, alto: losaObj.alto, espesor: 0.25 };
    edificio.losa = losa;
    const yLosa = losa.alto + losa.espesor;
    const porFila = Math.max(1, Math.floor((losa.z1 - losa.z0 - 0.6) / 1.4));
    const filas = Math.max(1, Math.floor((losa.x1 - losa.x0 - 1.2) / 1.3));
    let k = 0;
    for (const p of (losaObj.zona ? colas.get(losaObj.zona) || [] : [])) {
      const cajas = [];
      for (const prod of p.productos) {
        if (k >= porFila * filas) { fueraDeLugar += 1; continue; }
        const fila = Math.floor(k / porFila);
        cajas.push({ sku: prod.sku, familia: prod.familia, color: colorFamilia(prod.familia), x: losa.x1 - 0.9 - fila * 1.3, y: yLosa + 0.08 + 0.45, z: losa.z0 + 0.9 + (k % porFila) * 1.4, w: 1.0, h: 0.9, d: 1.2 });
        k += 1;
      }
      if (cajas.length) {
        const xs = cajas.map((c) => c.x); const zs = cajas.map((c) => c.z);
        racks.push({ id: p.id, zona: losaObj.zona, etiqueta: String(p.num).slice(0, 14), tipo: 'piso', x: Math.min(...xs) - 0.5, ancho: 1, z0: Math.min(...zs) - 0.6, y0: yLosa, largo: Math.max(...zs) - Math.min(...zs) + 1.2, modulos: 0, niveles: 1, alto: 1.1, altoNivel: 1.1, paso, columna: m.columna, cajas, vacio: false, tocable: true, pasilloLado: -1 });
      }
    }
    if (losaObj.zona) { etiquetas.push({ texto: `Zona ${losaObj.zona} (losa)`, x: (losa.x0 + losa.x1) / 2, z: losa.z1 + 0.2, y: yLosa + 2.6 }); colas.set(losaObj.zona, []); }
  }
  if (escObj) {
    const h = huella(escObj);
    edificio.escalera = { x0: escObj.x - h.ancho / 2, x1: escObj.x + h.ancho / 2, z0: escObj.z - h.largo / 2, z1: escObj.z + h.largo / 2, alto: escObj.alto };
  }
  // 02/12: lo elegido para el piso, en pallets alrededor del punto marcado (de a 3 por fila)
  const enPunto = new Map();
  for (const e of enPiso) { const k = `${e.u.x}|${e.u.z}`; if (!enPunto.has(k)) enPunto.set(k, []); enPunto.get(k).push(e); }
  [...enPunto.values()].forEach((lista, i) => {
    const { x: px, z: pz } = lista[0].u;
    const cajas = lista.map(({ p }, k) => ({ sku: p.sku, familia: p.familia, color: colorFamilia(p.familia), x: Math.min(plano.ancho - 0.6, Math.max(0.6, px + (k % 3) * 1.15)), y: 0.58, z: Math.min(plano.largo - 0.7, Math.max(0.7, pz + Math.floor(k / 3) * 1.35)), w: 1.0, h: 1.0, d: 1.2 }));
    const id = `piso-elegido-${i}`;
    const fams = [...new Set(lista.map(({ p }) => p.familia))];
    racks.push({ id, zona: 'Piso', etiqueta: '', tipo: 'piso', x: Math.min(...cajas.map((c) => c.x)) - 0.5, ancho: Math.max(...cajas.map((c) => c.x)) - Math.min(...cajas.map((c) => c.x)) + 1, z0: Math.min(...cajas.map((c) => c.z)) - 0.6, y0: 0, largo: Math.max(...cajas.map((c) => c.z)) - Math.min(...cajas.map((c) => c.z)) + 1.2, modulos: 0, niveles: 1, alto: 1.2, altoNivel: 1.2, paso, columna: m.columna, cajas, vacio: false, tocable: true, pasilloLado: 1 });
    grupos.push({ id, zona: 'Piso', num: fams.join(', ').slice(0, 30), titulo: `En el piso · ${fams.join(', ')}`, productos: lista.map(({ p }) => p) });
    etiquetas.push({ texto: fams[0].slice(0, 18), x: px + 1, z: pz - 0.3, y: 2.2 });
  });
  // lo que quedó sin lugar: zonas sin rack o racks llenos
  for (const cola of colas.values()) for (const p of cola) fueraDeLugar += p.productos.length;
  // sin ubicar: pallets en el piso, adelante
  const porFilaSU = Math.max(1, Math.floor((plano.ancho - 3) / 1.3));
  let k = 0;
  for (const fam of dep.sinUbicar) {
    const cajas = [];
    for (const prod of fam.productos) {
      if (k >= porFilaSU * 2) { fueraDeLugar += 1; continue; }
      cajas.push({ sku: prod.sku, familia: prod.familia, color: colorFamilia(prod.familia), x: 1.5 + (k % porFilaSU) * 1.3, y: 0.58, z: plano.largo - 2.6 + Math.floor(k / porFilaSU) * 1.3, w: 1.0, h: 1.0, d: 1.2 });
      k += 1;
    }
    if (cajas.length) racks.push({ id: fam.id, zona: 'Sin ubicar', etiqueta: '', tipo: 'piso', x: Math.min(...cajas.map((c) => c.x)) - 0.5, ancho: 1, z0: plano.largo - 3.3, y0: 0, largo: 2.6, modulos: 0, niveles: 1, alto: 1.2, altoNivel: 1.2, paso, columna: m.columna, cajas, vacio: false, tocable: true, pasilloLado: 1 });
  }
  if (dep.sinUbicar.length) etiquetas.push({ texto: 'Sin ubicar', x: 1.5 + Math.min(porFilaSU, k) * 0.65, z: plano.largo - 0.8, y: 2.6 });
  const alto = Math.max(m.alto, ...plano.objetos.map((o) => Number(o.alto) || 0));
  // 02/12 (Felipe: «STOCK REAL dibujado»): sobre cada pallet, los tambores o cajas reales, a escala y en cantidad.
  if (configDe) {
    const porSku = new Map();
    for (const z of depEntero.zonas || []) for (const ps of z.pasillos) for (const pr of ps.productos) porSku.set(normSku(pr.sku), pr);
    for (const f of depEntero.sinUbicar || []) for (const pr of f.productos) porSku.set(normSku(pr.sku), pr);
    for (const r of racks) {
      for (const c of r.cajas) {
        const pr = c.sku ? porSku.get(normSku(c.sku)) : null;
        if (!pr) continue;
        const b = bultosDe(pr, configDe(pr.sku) || {});
        const enRack = r.tipo !== 'piso';
        const { items, extra } = acomodar(b, { ancho: Math.min(1.0, c.w + 0.05), largo: Math.min(1.2, c.d + 0.05), altoMax: enRack ? Math.max(0.3, c.h / 0.62 - 0.3) : 1.6 });
        c.carga = items.map((it) => ({ ...it, color: it.forma === 'tambor' ? b.color : c.color }));
        c.extra = extra;
        c.bultos = b.n;
      }
    }
  }
  const listas = [...dep.zonas.flatMap((z) => z.pasillos), ...dep.sinUbicar, ...grupos];
  const sinUbicar = dep.sinUbicar.reduce((n, f) => n + f.productos.length, 0);
  return { racks, etiquetas, ancho: plano.ancho, largo: plano.largo, alto, pasillo: m.pasillo, fueraDeLugar, edificio, listas, sinUbicar };
}
