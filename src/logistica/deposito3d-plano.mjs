// Depósito 3D — PLANO EDITABLE (02/12, Felipe vía orquestador: «como app de arquitecto / Sims»). El plano es una lista de
// objetos (racks, estanterías, losa, escalera, otros) con posición (centro x, z en metros), medidas y giro (0 o 90°).
// Se arma uno de fábrica a partir del galpón (deposito3d-config.mjs) y lo edita el Jefe de depósito o un administrador;
// lo guardado vive en la base del CRM (deposito_layout). Lógica pura: el editor (EditorPlano.jsx) y la escena 3D lo usan.
import { colorFamilia } from './deposito3d.mjs';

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
    const prof = m.profundidad || 1; const mp = 0.3;
    const largoFondo = 3 * paso + m.columna; const largoL = 2 * paso + m.columna;
    const alturas = [1.2, 1.4, 1.4];
    objetos.push({ id: 'rack-fondo', tipo: 'rack', zona: 'A', x: r2(mp + largoFondo / 2), z: r2(mp + prof / 2), rot: 90, largo: r2(largoFondo), prof, alto: r2(alturas.reduce((a, b) => a + b, 0)), niveles: 3, lados: 1, alturas });
    objetos.push({ id: 'rack-L', tipo: 'rack', zona: 'B', x: r2(mp + prof / 2), z: r2(mp + prof + largoL / 2), rot: 0, largo: r2(largoL), prof, alto: 4, niveles: 3, lados: 1 });
    objetos.push({ id: 'estanteria-bidones', tipo: 'estanteria', zona: 'C', x: r2(10 - mp - 0.25), z: 6, rot: 0, largo: 2, prof: 0.5, alto: 1.8, niveles: 4, lados: 1 });
    objetos.push({ id: 'escalera-movil-1', tipo: 'otro', zona: '', nombre: 'Escalera', x: 3, z: 3.2, rot: 0, largo: 1.4, prof: 0.7, alto: 2.4, niveles: 1, lados: 1 });
    objetos.push({ id: 'escalera-movil-2', tipo: 'otro', zona: '', nombre: 'Escalera', x: 6.2, z: 3.2, rot: 0, largo: 1.4, prof: 0.7, alto: 2.4, niveles: 1, lados: 1 });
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
export function maquetaPlano(dep, medidas, plano) {
  const m = medidas;
  const paso = m.moduloLargo + m.columna;
  const largoPallet = (m.moduloLargo - 0.1 * (m.palletsPorNivel + 1)) / m.palletsPorNivel;
  const racks = []; const etiquetas = []; let fueraDeLugar = 0;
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
  return { racks, etiquetas, ancho: plano.ancho, largo: plano.largo, alto, pasillo: m.pasillo, fueraDeLugar, edificio };
}
