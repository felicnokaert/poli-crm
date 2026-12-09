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

/** Razones sociales del grupo (empleador), con su CUIT (5/12: la constancia lleva razón social y CUIT, no el nombre interno). */
export const EMPLEADORES = [
  { nombre: 'Poliuretano y Plástico Proyectado SRL', cuit: '30-71576484-5' },
  { nombre: 'Foam Factory Latam', cuit: '30-71907863-6' },
  { nombre: 'David Alejandro Benosilio', cuit: '20-24539520-6' },
  { nombre: 'Poliocho Arg. SA', cuit: '30-71836186-5' },
];
export const RAZONES_SOCIALES = EMPLEADORES.map((e) => e.nombre);
// Los nombres viejos que quedaron guardados («… (Poliplast)», «… (COMARG)») siguen sirviendo.
const VIEJOS = { poliplast: 0, comarg: 1, 'foam factory latam': 1, benosilio: 2, poliocho: 3 };
/** Empleador (nombre legal y CUIT) a partir de lo guardado en el legajo. */
export function empleadorDe(razon = '') {
  const t = String(razon || '').toLowerCase();
  if (!t) return null;
  const exacto = EMPLEADORES.find((e) => e.nombre.toLowerCase() === t);
  if (exacto) return exacto;
  const k = Object.keys(VIEJOS).find((key) => t.includes(key));
  return k ? EMPLEADORES[VIEJOS[k]] : { nombre: razon, cuit: '' };
}

/** DNI a partir del CUIL (los 8 números del medio): 20-12345678-3 → 12345678. */
export const dniDeCuil = (cuil = '') => { const d = String(cuil).replace(/\D/g, ''); return d.length === 11 ? d.slice(2, 10) : (d.length >= 7 && d.length <= 8 ? d : ''); };
const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const fechaLarga = (iso) => { const [y, m, d] = String(iso || '').split('-'); return y ? `${d}/${m}/${y}` : ''; };
const cuilLindo = (cuil = '') => { const d = String(cuil).replace(/\D/g, ''); return d.length === 11 ? `${d.slice(0, 2)}-${d.slice(2, 10)}-${d.slice(10)}` : ''; };

/**
 * Constancia «Conformidad y registro de entrega de uniformes y EPP» (la hoja «Entrega Uniforme» de la planilla, pero
 * armada sola): logo, lugar y fecha, la declaración, los elementos con talle y cantidad, nombre, DNI y CUIL del legajo,
 * empleador y la firma (la del dedo si la hay; si no, la línea para firmar en papel). Se imprime o se guarda como PDF.
 */
export function constanciaHtml({ legajo = {}, items = [], fecha = '', lugar = '', firma = '', logo = '/poliplast-logo.png' } = {}) {
  const nombre = legajo.nombre_completo || legajo.nombre || '';
  const dni = dniDeCuil(legajo.cuil);
  const emp = empleadorDe(legajo.razon_social);
  const filas = items.map((it, i) => `<tr><td>${i + 1}</td><td>${esc(it.prenda)}${it.nota && /bordado/i.test(it.nota) ? `<small> · ${esc(it.nota.split(' · ').find((x) => /bordado/i.test(x)))}</small>` : ''}</td><td>${esc(it.talle || '—')}</td><td>${esc(it.cantidad || 1)}</td></tr>`).join('');
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Entrega de uniforme · ${esc(nombre)}</title>
<style>
@page { size: A4; margin: 18mm; }
body { font-family: Arial, Helvetica, sans-serif; color: #111; font-size: 12pt; }
header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #ed1c24; padding-bottom: 8px; }
header img { height: 46px; }
.emp { text-align: right; font-size: 10.5pt; line-height: 1.4; }
h1 { font-size: 14pt; text-align: center; margin: 18px 0 6px; }
.lugar { text-align: right; margin: 10px 0 14px; }
table { width: 100%; border-collapse: collapse; margin: 14px 0 22px; }
th, td { border: 1px solid #999; padding: 6px 8px; text-align: left; }
th { background: #f2f2f2; }
td:first-child { width: 28px; text-align: center; }
small { color: #555; }
.datos p { margin: 6px 0; }
.firma { margin-top: 34px; }
.firma img { height: 70px; display: block; }
.linea { border-bottom: 1px solid #111; width: 280px; height: 60px; }
.pie { margin-top: 30px; font-size: 9pt; color: #666; }
</style></head><body>
<header><img src="${esc(logo)}" alt="Grupo Poliplast"><span class="emp">${emp ? `<b>${esc(emp.nombre)}</b>${emp.cuit ? `<br>CUIT ${esc(emp.cuit)}` : ''}` : 'Grupo Poliplast'}</span></header>
<h1>CONFORMIDAD Y REGISTRO DE ENTREGA DE UNIFORMES Y EPP</h1>
<p class="lugar">${esc(lugar || legajo.deposito || '')}${lugar || legajo.deposito ? ', ' : ''}${esc(fechaLarga(fecha))}</p>
<p>El que suscribe declara haber recibido, en correcto estado y en la fecha, por parte de la organización los siguientes elementos para desempeñar sus tareas:</p>
<table><thead><tr><th>#</th><th>Elemento</th><th>Talle</th><th>Cantidad</th></tr></thead><tbody>${filas}</tbody></table>
<div class="datos">
<p><b>Nombre y apellido:</b> ${esc(nombre)}</p>
<p><b>DNI:</b> ${esc(dni || '________________')}${legajo.cuil ? ` &nbsp; <b>CUIL:</b> ${esc(cuilLindo(legajo.cuil))}` : ''}</p>
</div>
<div class="firma"><b>Firma:</b>${firma ? `<img src="${esc(firma)}" alt="Firma">` : '<div class="linea"></div>'}</div>
<p class="pie">Generado por Poliplast App · RRHH → Indumentaria.</p>
</body></html>`;
}

/** Cumpleaños de los próximos `dias` días (incluye hoy), ordenados. legajos con fecha_nacimiento AAAA-MM-DD.
 * 9/12: la lista de cumpleaños trae solo día y mes; se guardan con año 1900 = «año desconocido» (cumple null). */
export function proximosCumples(legajos = [], hoy = '', dias = 30) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(hoy)) return [];
  const base = Date.parse(`${hoy}T12:00:00Z`);
  return legajos.filter((l) => l.estado !== 'baja' && /^\d{4}-\d{2}-\d{2}$/.test(String(l.fecha_nacimiento || ''))).map((l) => {
    const [, m, d] = l.fecha_nacimiento.split('-');
    let y = Number(hoy.slice(0, 4));
    let t = Date.parse(`${y}-${m}-${d}T12:00:00Z`);
    if (t < base) { y += 1; t = Date.parse(`${y}-${m}-${d}T12:00:00Z`); }
    return { id: l.id, nombre: l.nombre, fecha: `${d}/${m}`, faltan: Math.round((t - base) / 86400000), cumple: l.fecha_nacimiento.startsWith('1900-') ? null : y - Number(l.fecha_nacimiento.slice(0, 4)) };
  }).filter((c) => c.faltan <= dias).sort((a, b) => a.faltan - b.faltan);
}
