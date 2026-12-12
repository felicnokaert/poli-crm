// 03/12 (Felipe): carteles para pegar en los racks, uno por zona (cabecera) y uno por pasillo, con la marca Poliplast
// (logo, rojo #ed1c24, gris carbón #292929, Manrope). A4 (desde el 11/12 vertical), grande y simple para leer de lejos. Lógica pura:
// arma la lista y el HTML; la pantalla solo abre la ventana e imprime.
import { pasillosDeZona } from './zonas-deposito.mjs';

const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const porNumero = (a, b) => String(a).localeCompare(String(b), 'es', { numeric: true });

/** Lista de carteles: por cada zona activa (o solo `soloZona`), uno de la zona y uno por pasillo (sin niveles). */
export function cartelesDe(zonas = [], { soloZona = '' } = {}) {
  const out = [];
  for (const z of zonas) {
    if (!z?.codigo || z.activa === false) continue;
    if (soloZona && z.codigo !== soloZona) continue;
    out.push({ tipo: 'zona', zona: z });
    const pasillos = [...new Set((pasillosDeZona({ ...z, niveles: 0 }) || []))].sort(porNumero);
    for (const p of pasillos) out.push({ tipo: 'pasillo', zona: z, pasillo: p });
  }
  return out;
}

/** Texto blanco o negro según el color de fondo (para que siempre se lea). */
export function textoSobre(hex = '#000000') {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex));
  if (!m) return '#ffffff';
  const n = parseInt(m[1], 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return l > 0.4 ? '#292929' : '#ffffff';
}

// 11/12 (Felipe): hoja VERTICAL; arriba solo la zona, enorme y en color, para distinguirla de lejos; abajo los detalles.
/** Tamaño de la letra de la zona según cuántos caracteres tenga el código (que siempre entre en el ancho). */
export function tamanoLetra(codigo = '') {
  const n = String(codigo).length;
  return n <= 1 ? 175 : n === 2 ? 118 : n === 3 ? 80 : 58;
}

function hoja(c, deposito, logo) {
  const z = c.zona;
  const color = z.color || '#ed1c24';
  const tinta = textoSobre(color);
  const codigo = c.tipo === 'pasillo' ? `${z.codigo}-${c.pasillo}` : z.codigo;
  const niveles = z.niveles ? `Niveles 1 a ${z.niveles} · de abajo hacia arriba` : '';
  const pasillos = (z.pasillos || []).length ? `Pasillos ${[...z.pasillos].sort(porNumero).join(' · ')}` : '';
  const detalle = c.tipo === 'pasillo'
    ? `<div class="fila"><div class="etq">PASILLO</div><div class="pas">${esc(c.pasillo)}</div></div>${niveles ? `<div class="niv">${esc(niveles)}</div>` : ''}`
    : `<div class="nom">${esc(z.nombre || `Zona ${z.codigo}`)}</div>${pasillos ? `<div class="niv">${esc(pasillos)}</div>` : ''}${niveles ? `<div class="niv">${esc(niveles)}</div>` : ''}`;
  return `<section class="hoja">
  <header><img src="${esc(logo)}" alt="Poliplast"><span>DEPÓSITO ${esc(String(deposito).toUpperCase())}</span></header>
  <div class="bloque" style="background:${esc(color)};color:${tinta}"><div class="etq">ZONA</div><div class="letra" style="font-size:${tamanoLetra(z.codigo)}mm">${esc(z.codigo)}</div></div>
  <main>${detalle}${z.descripcion ? `<div class="que">${esc(z.descripcion)}</div>` : ''}</main>
  <footer><span>Ubicación <b>${esc(codigo)}</b></span><span>Grupo Poliplast</span></footer>
</section>`;
}

/** HTML completo para imprimir (una hoja A4 vertical por cartel). */
export function htmlCarteles({ deposito = '', carteles = [], logo = '/poliplast-logo.png' } = {}) {
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Carteles · ${esc(deposito)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Manrope:wght@600;700;800&display=swap">
<style>
@page{size:A4 portrait;margin:0}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
html,body{margin:0;background:#e9e9ea;font-family:Manrope,'DM Sans',system-ui,sans-serif;color:#292929}
.hoja{width:210mm;height:297mm;background:#fff;display:flex;flex-direction:column;page-break-after:always;break-after:page;overflow:hidden;margin:0 auto 8mm}
.hoja:last-child{page-break-after:auto;break-after:auto}
header{display:flex;justify-content:space-between;align-items:center;padding:8mm 12mm 0;height:24mm;flex:none}
header img{height:12mm;width:auto}
header span{font-weight:800;letter-spacing:.12em;font-size:12pt;color:#6f7175}
.bloque{margin:5mm 12mm 0;height:168mm;border-radius:8mm;display:flex;flex-direction:column;align-items:center;justify-content:center;flex:none;overflow:hidden}
.bloque .etq{opacity:.85;font-size:22pt}
.letra{font-weight:800;line-height:.82;white-space:nowrap}
.etq{font-weight:800;letter-spacing:.2em;font-size:16pt;color:inherit}
main{flex:1;min-height:0;display:flex;flex-direction:column;justify-content:center;gap:2.5mm;padding:4mm 12mm}
main .etq{color:#6f7175}
.fila{display:flex;align-items:baseline;gap:6mm}
.pas{font-size:30mm;font-weight:800;line-height:.9;color:#292929}
.nom{font-size:30pt;font-weight:800;line-height:1.05;color:#292929;overflow-wrap:anywhere}
.niv{font-size:15pt;font-weight:700;color:#6f7175}
.que{font-size:16pt;font-weight:700;line-height:1.2;border-left:2.5mm solid #ed1c24;padding-left:4mm;margin-top:1mm;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
footer{height:14mm;flex:none;background:#ed1c24;color:#fff;display:flex;justify-content:space-between;align-items:center;padding:0 12mm;font-size:14pt;font-weight:700}
footer b{font-weight:800;letter-spacing:.04em}
@media print{html,body{background:#fff}.hoja{margin:0}}
</style></head><body>
${carteles.map((c) => hoja(c, deposito, logo)).join('\n')}
</body></html>`;
}
