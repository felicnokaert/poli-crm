// RRHH → ropa de trabajo (4/12, Felipe): cada persona tiene su equipo (parte de arriba, abrigo y pantalón) con tipo,
// talle y bordado (Grupo Poliplast o Imperpur), y la empresa arma el pedido para el proveedor con todo junto.
// Se guarda dentro de rrhh_legajos.talles.equipo (sin tabla nueva). Las entregas siguen en rrhh_indumentaria.

// Las categorías son fijas; las prendas de cada una salen del catálogo (rrhh_prendas), que se amplía con «+».
export const CATEGORIAS = [
  { key: 'arriba', label: 'Parte de arriba', bordado: true },
  { key: 'abrigo', label: 'Abrigo', bordado: true },
  { key: 'pantalon', label: 'Pantalón', bordado: false },
  { key: 'calzado', label: 'Calzado', bordado: false },
];
export const CATALOGO_BASE = [
  { pieza: 'arriba', nombre: 'Remera', lleva_bordado: true }, { pieza: 'arriba', nombre: 'Chomba', lleva_bordado: true },
  { pieza: 'abrigo', nombre: 'Buzo', lleva_bordado: true }, { pieza: 'abrigo', nombre: 'Suéter', lleva_bordado: true }, { pieza: 'abrigo', nombre: 'Saco', lleva_bordado: true },
  { pieza: 'pantalon', nombre: 'Pantalón cargo', lleva_bordado: false }, { pieza: 'pantalon', nombre: 'Pantalón de vestir', lleva_bordado: false },
  { pieza: 'calzado', nombre: 'Zapato de seguridad', lleva_bordado: false }, { pieza: 'calzado', nombre: 'Zapatilla de seguridad', lleva_bordado: false },
];
/** Catálogo activo (si la tabla está vacía o no existe, el de fábrica). */
export const catalogoActivo = (catalogo) => { const c = (catalogo || []).filter((x) => x.activa !== false && x.nombre); return c.length ? c : CATALOGO_BASE; };
/** Prendas de una categoría, en orden. */
export const tiposDe = (key, catalogo) => catalogoActivo(catalogo).filter((x) => x.pieza === key).sort((a, b) => (a.orden ?? 99) - (b.orden ?? 99)).map((x) => x.nombre);
export const prendaDe = (nombre, catalogo) => catalogoActivo(catalogo).find((x) => x.nombre === nombre) || null;
/** Compatibilidad: PIEZAS con los tipos del catálogo de fábrica. */
export const PIEZAS = CATEGORIAS.map((c) => ({ ...c, tipos: tiposDe(c.key, CATALOGO_BASE) }));
export const BORDADOS = ['Grupo Poliplast', 'Imperpur', 'Sin bordado'];
export const FRECUENCIAS = [4, 6, 8, 12]; // meses entre entregas (a confirmar con el convenio)
export const FRECUENCIA_DEFAULT = 6;

const esDeposito = (legajo = {}) => /dep[oó]sito|operari/i.test(`${legajo.sector || ''} ${legajo.puesto || ''}`);
const esImperpur = (legajo = {}) => (legajo.unidades || []).some((u) => /imperpur/i.test(u)) && !(legajo.unidades || []).some((u) => /poliplast|resinplast|purmac|poliocho|penosil/i.test(u));

/** Bordado que le corresponde por defecto: Imperpur si trabaja solo para Imperpur; si no, Grupo Poliplast. */
export const bordadoSugerido = (legajo = {}) => (esImperpur(legajo) ? 'Imperpur' : 'Grupo Poliplast');

/** Equipo de la persona con los valores por defecto (depósito: remera, buzo, cargo y zapato de seguridad; oficina: chomba,
 *  suéter y de vestir). Sale de talles.equipo; si no está, de los talles viejos. */
export function equipoDe(legajo = {}, catalogo) {
  const t = legajo.talles || {};
  const guardado = t.equipo && typeof t.equipo === 'object' ? t.equipo : {};
  const dep = esDeposito(legajo);
  const def = { arriba: dep ? 'Remera' : 'Chomba', abrigo: dep ? 'Buzo' : 'Suéter', pantalon: dep ? 'Pantalón cargo' : 'Pantalón de vestir', calzado: dep ? 'Zapato de seguridad' : '' };
  const viejo = { arriba: t.remera, abrigo: t.buzo, pantalon: t.pantalon, calzado: t.calzado };
  const bordado = bordadoSugerido(legajo);
  return Object.fromEntries(CATEGORIAS.map((c) => {
    const g = guardado[c.key] || {};
    const tipos = tiposDe(c.key, catalogo);
    const legacy = c.key === 'pantalon' && g.tipo && !/^pantal/i.test(g.tipo) ? `Pantalón ${String(g.tipo).toLowerCase()}` : g.tipo;
    const tipo = g.tipo === '' ? '' : tipos.includes(legacy) ? legacy : (tipos.includes(def[c.key]) ? def[c.key] : (c.key === 'calzado' ? '' : tipos[0] || ''));
    const lleva = prendaDe(tipo, catalogo)?.lleva_bordado ?? c.bordado;
    return [c.key, {
      tipo,
      talle: String(g.talle ?? viejo[c.key] ?? '').trim(),
      bordado: !lleva ? 'Sin bordado' : (BORDADOS.includes(g.bordado) ? g.bordado : bordado),
    }];
  }));
}

/** talles del legajo con el equipo guardado (y los talles viejos al día, para lo que todavía los lee). */
export function tallesConEquipo(talles = {}, equipo = {}) {
  const limpio = Object.fromEntries(CATEGORIAS.map((c) => {
    const e = equipo[c.key] || {};
    return [c.key, { tipo: String(e.tipo || ''), talle: String(e.talle || '').trim(), bordado: BORDADOS.includes(e.bordado) ? e.bordado : 'Sin bordado' }];
  }));
  return { ...talles, equipo: limpio, remera: limpio.arriba.talle || talles.remera || '', buzo: limpio.abrigo.talle || talles.buzo || '', pantalon: limpio.pantalon.talle || talles.pantalon || '', calzado: limpio.calzado.talle || talles.calzado || '' };
}

const ordenTalle = (t = '') => {
  const s = String(t).toUpperCase().trim();
  const letras = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL', '4XL', '5XL'];
  const i = letras.indexOf(s.replace('2XL', 'XXL').replace('3XL', 'XXXL'));
  if (i >= 0) return i;
  const n = Number(s.replace(',', '.'));
  return Number.isFinite(n) ? 100 + n : 1000;
};

/** Pedido para el proveedor: una fila por prenda + tipo + bordado + talle con la cantidad y quiénes. personas sin talle aparte. */
export function pedidoProveedor(legajos = [], { piezas = CATEGORIAS.map((c) => c.key), cantidad = 1, catalogo } = {}) {
  const filas = new Map();
  const sinTalle = [];
  for (const l of legajos) {
    if (l.estado && l.estado !== 'activo') continue;
    const eq = equipoDe(l, catalogo);
    for (const key of piezas) {
      const e = eq[key];
      if (!e || !e.tipo) continue;
      const cat = CATEGORIAS.find((c) => c.key === key);
      if (!e.talle) { sinTalle.push({ nombre: l.nombre, pieza: `${cat.label} (${e.tipo})` }); continue; }
      const id = `${e.tipo}|${e.bordado}|${e.talle.toUpperCase()}`;
      const prenda = prendaDe(e.tipo, catalogo);
      const fila = filas.get(id) || { prenda: e.tipo, pieza: cat.label, descripcion: prenda?.descripcion_proveedor || '', codigo: prenda?.codigo_proveedor || '', bordado: e.bordado, talle: e.talle.toUpperCase(), cantidad: 0, personas: [] };
      fila.cantidad += cantidad; fila.personas.push(l.nombre);
      filas.set(id, fila);
    }
  }
  const orden = catalogoActivo(catalogo).map((x) => x.nombre);
  const lista = [...filas.values()].sort((a, b) => orden.indexOf(a.prenda) - orden.indexOf(b.prenda) || a.bordado.localeCompare(b.bordado, 'es') || ordenTalle(a.talle) - ordenTalle(b.talle));
  return { filas: lista, sinTalle, total: lista.reduce((s, f) => s + f.cantidad, 0) };
}

/** Texto para mandar al proveedor (WhatsApp o mail). */
export function textoPedido(pedido, { titulo = 'Pedido de ropa de trabajo · Grupo Poliplast' } = {}) {
  const out = [titulo, ''];
  let actual = '';
  for (const f of pedido.filas) {
    const nombre = [f.codigo, f.descripcion || f.prenda].filter(Boolean).join(' · ');
    const grupo = `${nombre}${f.bordado === 'Sin bordado' ? '' : ` · bordado ${f.bordado}`}`;
    if (grupo !== actual) { if (actual) out.push(''); out.push(`${grupo}:`); actual = grupo; }
    out.push(`- Talle ${f.talle}: ${f.cantidad}`);
  }
  out.push('', `Total: ${pedido.total} prendas.`);
  return out.join('\n');
}

export function csvPedido(pedido) {
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  return ['Prenda;Código proveedor;Descripción proveedor;Bordado;Talle;Cantidad;Personas', ...pedido.filas.map((f) => [f.prenda, f.codigo, f.descripcion, f.bordado, f.talle, f.cantidad, f.personas.join(', ')].map(q).join(';'))].join('\n');
}

/** Próxima entrega: la fecha de entrega + N meses (si el mes no tiene ese día, el último del mes). */
export function proximaEntrega(entregada, meses = FRECUENCIA_DEFAULT) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(entregada || ''))) return '';
  const [y, m, d] = entregada.split('-').map(Number);
  const ultimo = new Date(Date.UTC(y, m - 1 + Number(meses) + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + Number(meses), Math.min(d, ultimo))).toISOString().slice(0, 10);
}

/** Razones sociales del grupo (empleador). */
export const RAZONES_SOCIALES = [
  'Poliuretano y Plástico Proyectado (Poliplast)',
  'Foam Factory Latam (COMARG)',
  'David Alejandro Benosilio (Foam Factory)',
  'Poliocho',
];
