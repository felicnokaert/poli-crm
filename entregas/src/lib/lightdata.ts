// Planilla de subida masiva para LightData (Full Pack), 9/12 (Felipe: «hoy cargan a mano en la web de LightData los
// envíos que NO son Flex; no vamos por la API porque cobra un %, pero que la app arme el archivo»).
//
// Qué pedidos: los de Entregas con el expreso «Full Pack» (o uno que diga LightData). Todo lo de Entregas es venta
// directa con remito: los Flex son de Mercado Libre y no pasan por acá, así que no hay que filtrarlos.
//
// El archivo copia el modelo que bajó Felipe de LightData (BIFF .xls, hoja «Simple», 12 columnas en este orden).
// Se arma sin librerías: un .xls BIFF8 mínimo (contenedor OLE + libro) y, de respaldo, un .xlsx.
//
// Cómo se llena cada columna (sin inventar nada):
//   Numero de tracking  = número de remito (0006-00012345): es lo que va en el papel y en Contabilium, así
//                         expedición y LightData hablan del mismo envío. Si no hay remito, «P<código del pedido>».
//   Fecha de venta      = fecha del remito (dd/mm/aaaa); si no tiene, el día en que se cargó.
//   Valor declarado     = vacío: el remito no trae importes (se completa a mano si LightData lo pide).
//   Peso declarado      = kg sumando cantidad × peso de cada código (peso de Shopify); vacío si falta alguno.
//   Destinatario        = el cliente del remito.
//   Teléfono de contacto= solo números.
//   Dirección, Localidad, Código postal = los del pedido.
//   Observaciones       = quién recibe y los bultos, si están cargados.
//   4 Total a cobrar    = 0 (no cobramos contra entrega).
//   1 Logistica Inversa = vacío (no).
import type { Expreso, Pedido } from './types'

export const COLUMNAS_LIGHTDATA = [
  'Numero de tracking', 'Fecha de venta', 'Valor declarado', 'Peso declarado', 'Destinatario', 'Teléfono de contacto',
  'Dirección', 'Localidad', 'Código postal', 'Observaciones', '4 Total a cobrar', '1 Logistica Inversa',
] as const

export type ClaveFila = 'tracking' | 'fecha' | 'valor' | 'peso' | 'destinatario' | 'telefono' | 'direccion' | 'localidad' | 'cp' | 'observaciones' | 'cobrar' | 'inversa'
export const CLAVES: ClaveFila[] = ['tracking', 'fecha', 'valor', 'peso', 'destinatario', 'telefono', 'direccion', 'localidad', 'cp', 'observaciones', 'cobrar', 'inversa']
/** Columnas que se escriben como número en la planilla (si tienen valor). */
const NUMERICAS: ClaveFila[] = ['valor', 'peso', 'cobrar']
/** Lo que LightData necesita sí o sí para tomar el envío: se marca en rojo si falta. */
export const OBLIGATORIAS: ClaveFila[] = ['tracking', 'fecha', 'peso', 'destinatario', 'telefono', 'direccion', 'localidad', 'cp']

export type FilaLightData = Record<ClaveFila, string> & { pedidoId: string; faltanPesos: string[] }

/** ¿Este expreso es LightData / Full Pack? */
export function esLightData(e: Pick<Expreso, 'nombre'> | undefined | null): boolean {
  return !!e && /full\s*-?\s*pack|light\s*data/i.test(e.nombre)
}

/** Pedidos que todavía no salieron (los que van en la planilla del día). */
export function sinSalir(p: Pick<Pedido, 'estado'>): boolean {
  return p.estado === 'cargado' || p.estado === 'impreso' || p.estado === 'bloqueado'
}

export function soloDigitos(s: string | null | undefined): string {
  return (s ?? '').replace(/\D+/g, '')
}

function fechaDdMmAaaa(iso: string | null | undefined): string {
  if (!iso) return ''
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  if (m && iso.length === 10) return `${m[3]}/${m[2]}/${m[1]}`
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  // Día argentino (UTC-3) para lo que viene con hora.
  const ar = new Date(d.getTime() - 3 * 3600 * 1000)
  return `${String(ar.getUTCDate()).padStart(2, '0')}/${String(ar.getUTCMonth() + 1).padStart(2, '0')}/${ar.getUTCFullYear()}`
}

export const claveCodigo = (c: string) => c.trim().toUpperCase()

/** Renglones del remito que no son mercadería (envío, descuento, impuesto): no pesan. Medido 9/12: «1001-ENVIO», «Descuento:». */
export function noPesa(it: { codigo?: string; descripcion?: string }): boolean {
  return /env[ií]o|flete|descuento|bonificaci|impuesto|inter[eé]s|recargo/i.test(it.codigo ?? '') ||
    /^(descuento|bonificaci[oó]n|impuesto interno|env[ií]o|flete)\b/i.test((it.descripcion ?? '').trim())
}

/** Peso total en kg (texto con hasta 2 decimales) y los códigos sin peso. */
export function pesoDe(p: Pick<Pedido, 'items'>, pesos: Record<string, number>): { kg: string; faltan: string[] } {
  const items = (p.items ?? []).filter((it) => !noPesa(it))
  if (!items.length) return { kg: '', faltan: ['(el remito no tiene renglones)'] }
  let gramos = 0
  const faltan: string[] = []
  for (const it of items) {
    const g = pesos[claveCodigo(it.codigo ?? '')]
    if (!g || g <= 0) { if (!faltan.includes(it.codigo)) faltan.push(it.codigo || it.descripcion); continue }
    gramos += g * (Number(it.cantidad) || 0)
  }
  if (faltan.length || gramos <= 0) return { kg: '', faltan }
  return { kg: String(Math.round(gramos / 10) / 100), faltan }
}

export function filaDePedido(p: Pedido, pesos: Record<string, number>): FilaLightData {
  const peso = pesoDe(p, pesos)
  const obs = [p.contacto ? `Recibe: ${p.contacto}` : '', p.bultos ? `${p.bultos} bulto${p.bultos === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ')
  return {
    pedidoId: p.id,
    faltanPesos: peso.faltan,
    tracking: (p.n_remito ?? '').trim() || `P${p.codigo}`,
    fecha: fechaDdMmAaaa(p.fecha_remito) || fechaDdMmAaaa(p.created_at),
    valor: '',
    peso: peso.kg,
    destinatario: (p.cliente ?? '').trim(),
    telefono: soloDigitos(p.telefono),
    direccion: (p.direccion ?? '').trim(),
    localidad: (p.localidad ?? '').trim(),
    cp: (p.cp ?? '').trim(),
    observaciones: obs,
    cobrar: '0',
    inversa: '',
  }
}

/** Qué le falta a la fila (claves obligatorias vacías o con formato malo). */
export function faltantesFila(f: FilaLightData): ClaveFila[] {
  const out: ClaveFila[] = OBLIGATORIAS.filter((k) => !String(f[k] ?? '').trim())
  if (f.telefono && soloDigitos(f.telefono).length < 8 && !out.includes('telefono')) out.push('telefono')
  if (f.peso && !(numero(f.peso)! > 0) && !out.includes('peso')) out.push('peso')
  if (f.fecha && !/^\d{2}\/\d{2}\/\d{4}$/.test(f.fecha) && !out.includes('fecha')) out.push('fecha')
  return out
}

function numero(s: string): number | null {
  const t = s.trim().replace(/\s/g, '')
  if (!t) return null
  // Acepta 1.234,5 y 1234.5
  const norm = /,\d{1,3}$/.test(t) ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '')
  const n = Number(norm)
  return Number.isFinite(n) ? n : null
}

type Celda = string | number
/** Filas listas para el archivo: encabezados + datos, con números donde corresponde. */
export function tablaLightData(filas: FilaLightData[]): Celda[][] {
  const datos = filas.map((f) => CLAVES.map((k): Celda => {
    const v = String(f[k] ?? '').trim()
    if (k === 'telefono') return soloDigitos(v)
    if (NUMERICAS.includes(k)) { const n = numero(v); return n === null ? '' : n }
    return v.slice(0, 255)
  }))
  return [[...COLUMNAS_LIGHTDATA], ...datos]
}

// ---------------------------------------------------------------------------------------------------------------
// .xls (BIFF8) mínimo: contenedor OLE2 con un único stream «Workbook».

class Buf {
  bytes: number[] = []
  u8(v: number) { this.bytes.push(v & 0xff) }
  u16(v: number) { this.u8(v); this.u8(v >> 8) }
  u32(v: number) { this.u16(v & 0xffff); this.u16((v >>> 16) & 0xffff) }
  f64(v: number) { const b = new Uint8Array(new Float64Array([v]).buffer); for (const x of b) this.u8(x) }
  raw(a: ArrayLike<number>) { for (let i = 0; i < a.length; i++) this.u8(a[i]) }
  get length() { return this.bytes.length }
}

/** Texto Unicode de BIFF8 sin el largo (flags + caracteres). */
function textoBiff(s: string): number[] {
  const comprimido = [...s].every((c) => c.charCodeAt(0) < 256) && s.length === [...s].length
  const b = new Buf()
  b.u8(comprimido ? 0 : 1)
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); if (comprimido) b.u8(c); else b.u16(c) }
  return b.bytes
}

function registro(out: Buf, tipo: number, datos: ArrayLike<number>) {
  out.u16(tipo); out.u16(datos.length); out.raw(datos)
}

function libroBiff8(tabla: Celda[][], hoja: string): Uint8Array {
  // Tabla de textos compartidos (SST).
  const sst: string[] = []
  const idx = new Map<string, number>()
  let usos = 0
  for (const fila of tabla) for (const c of fila) {
    if (typeof c !== 'string' || c === '') continue
    usos++
    if (!idx.has(c)) { idx.set(c, sst.length); sst.push(c) }
  }

  const g = new Buf()
  const bof = (dt: number) => { const b = new Buf(); b.u16(0x0600); b.u16(dt); b.u16(0x0dbb); b.u16(0x07cc); b.u32(0); b.u32(0x06); return b.bytes }
  registro(g, 0x0809, bof(0x0005))
  { const b = new Buf(); b.u16(1200); registro(g, 0x0042, b.bytes) } // CODEPAGE UTF-16
  { const b = new Buf(); b.u16(0); b.u16(0); b.u16(0x4000); b.u16(0x2000); b.u16(0x38); b.u16(0); b.u16(0); b.u16(1); b.u16(0x258); registro(g, 0x003d, b.bytes) } // WINDOW1
  for (let i = 0; i < 4; i++) { // FONT (Arial 10)
    const b = new Buf(); b.u16(200); b.u16(0); b.u16(0x7fff); b.u16(400); b.u16(0); b.u8(0); b.u8(0); b.u8(0); b.u8(0)
    const nombre = 'Arial'; b.u8(nombre.length); b.raw(textoBiff(nombre)); registro(g, 0x0031, b.bytes)
  }
  const xf = (estilo: boolean) => {
    const b = new Buf(); b.u16(0); b.u16(0); b.u16(estilo ? 0xfff5 : 0x0001); b.u8(0x20); b.u8(0); b.u16(estilo ? 0xf400 : 0); b.u32(0); b.u32(0); b.u16(0x20c0); return b.bytes
  }
  for (let i = 0; i < 15; i++) registro(g, 0x00e0, xf(true))
  registro(g, 0x00e0, xf(false)) // XF 15: el de las celdas
  { const b = new Buf(); b.u16(0x8000); b.u8(0); b.u8(0xff); registro(g, 0x0293, b.bytes) } // STYLE Normal
  // BOUNDSHEET: la posición se completa después.
  const posBound = g.length + 4
  { const b = new Buf(); b.u32(0); b.u8(0); b.u8(0); b.u8(hoja.length); b.raw(textoBiff(hoja)); registro(g, 0x0085, b.bytes) }
  // SST (+ CONTINUE, cortando siempre entre textos).
  {
    const piezas = sst.map((s) => { const b = new Buf(); b.u16(s.length); b.raw(textoBiff(s)); return b.bytes })
    let actual = new Buf(); actual.u32(usos); actual.u32(sst.length)
    let tipo = 0x00fc
    for (const p of piezas) {
      if (actual.length + p.length > 8224) { registro(g, tipo, actual.bytes); actual = new Buf(); tipo = 0x003c }
      actual.raw(p)
    }
    registro(g, tipo, actual.bytes)
  }
  registro(g, 0x000a, [])

  const s = new Buf()
  registro(s, 0x0809, bof(0x0010))
  const filas = tabla.length
  const cols = Math.max(...tabla.map((f) => f.length))
  { const b = new Buf(); b.u32(0); b.u32(filas); b.u16(0); b.u16(cols); b.u16(0); registro(s, 0x0200, b.bytes) } // DIMENSIONS
  { const b = new Buf(); b.u16(0x06b6); b.u16(0); b.u16(0); b.u16(0x40); b.u16(0); b.u16(0); b.u16(0); b.u32(0); registro(s, 0x023e, b.bytes) } // WINDOW2
  tabla.forEach((fila, r) => fila.forEach((c, col) => {
    const b = new Buf(); b.u16(r); b.u16(col); b.u16(15)
    if (typeof c === 'number') { b.f64(c); registro(s, 0x0203, b.bytes) } // NUMBER
    else if (c !== '') { b.u32(idx.get(c)!); registro(s, 0x00fd, b.bytes) } // LABELSST
  }))
  registro(s, 0x000a, [])

  const libro = new Uint8Array(g.length + s.length)
  libro.set(g.bytes, 0)
  libro.set(s.bytes, g.length)
  new DataView(libro.buffer).setUint32(posBound, g.length, true)
  return libro
}

/** Contenedor OLE2 (CFB v3, sectores de 512) con un solo stream «Workbook» de 4096 bytes o más. */
function contenedorOle(stream: Uint8Array): Uint8Array {
  const SEC = 512, FREE = 0xffffffff, END = 0xfffffffe, FAT = 0xfffffffd
  const tam = Math.max(4096, Math.ceil(stream.length / SEC) * SEC)
  const datos = new Uint8Array(tam); datos.set(stream)
  const nWb = tam / SEC
  let nFat = 1
  while (nFat * 128 < nFat + 1 + nWb) nFat++
  if (nFat > 109) throw new Error('Planilla demasiado grande')
  const total = nFat + 1 + nWb
  const dirSec = nFat, wbSec = nFat + 1
  const out = new Uint8Array(SEC * (1 + total))
  const v = new DataView(out.buffer)
  // Encabezado
  ;[0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1].forEach((b, i) => { out[i] = b })
  v.setUint16(24, 0x003e, true); v.setUint16(26, 0x0003, true); v.setUint16(28, 0xfffe, true)
  v.setUint16(30, 9, true); v.setUint16(32, 6, true)
  v.setUint32(44, nFat, true); v.setUint32(48, dirSec, true); v.setUint32(56, 4096, true)
  v.setUint32(60, END, true); v.setUint32(64, 0, true); v.setUint32(68, END, true); v.setUint32(72, 0, true)
  for (let i = 0; i < 109; i++) v.setUint32(76 + i * 4, i < nFat ? i : FREE, true)
  // FAT
  const fat = new Uint32Array(nFat * 128).fill(FREE)
  for (let i = 0; i < nFat; i++) fat[i] = FAT
  fat[dirSec] = END
  for (let i = 0; i < nWb; i++) fat[wbSec + i] = i === nWb - 1 ? END : wbSec + i + 1
  fat.forEach((x, i) => v.setUint32(SEC + i * 4, x, true))
  // Directorio: Root Entry + Workbook (+ dos vacías)
  const dir = SEC * (1 + dirSec)
  const entrada = (n: number, nombre: string, tipo: number, hijo: number, inicio: number, largo: number) => {
    const o = dir + n * 128
    for (let i = 0; i < nombre.length; i++) v.setUint16(o + i * 2, nombre.charCodeAt(i), true)
    v.setUint16(o + 64, nombre ? (nombre.length + 1) * 2 : 0, true)
    out[o + 66] = tipo; out[o + 67] = 1
    v.setUint32(o + 68, FREE, true); v.setUint32(o + 72, FREE, true); v.setUint32(o + 76, hijo, true)
    v.setUint32(o + 116, inicio, true); v.setUint32(o + 120, largo, true)
  }
  entrada(0, 'Root Entry', 5, 1, END, 0)
  entrada(1, 'Workbook', 2, FREE, wbSec, tam)
  entrada(2, '', 0, FREE, 0, 0)
  entrada(3, '', 0, FREE, 0, 0)
  out.set(datos, SEC * (1 + wbSec))
  return out
}

export function generarXls(filas: FilaLightData[]): Uint8Array {
  return contenedorOle(libroBiff8(tablaLightData(filas), 'Simple'))
}

// ---------------------------------------------------------------------------------------------------------------
// .xlsx de respaldo (ZIP sin comprimir).

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0 } return t })()
function crc32(d: Uint8Array) { let c = 0xffffffff; for (const b of d) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }

function zip(archivos: { nombre: string; texto: string }[]): Uint8Array {
  const enc = new TextEncoder()
  const loc = new Buf(), cen = new Buf()
  for (const a of archivos) {
    const nombre = enc.encode(a.nombre), datos = enc.encode(a.texto), crc = crc32(datos), off = loc.length
    loc.u32(0x04034b50); loc.u16(20); loc.u16(0x0800); loc.u16(0); loc.u16(0); loc.u16(0x21)
    loc.u32(crc); loc.u32(datos.length); loc.u32(datos.length); loc.u16(nombre.length); loc.u16(0); loc.raw(nombre); loc.raw(datos)
    cen.u32(0x02014b50); cen.u16(20); cen.u16(20); cen.u16(0x0800); cen.u16(0); cen.u16(0); cen.u16(0x21)
    cen.u32(crc); cen.u32(datos.length); cen.u32(datos.length); cen.u16(nombre.length); cen.u16(0); cen.u16(0); cen.u16(0); cen.u16(0); cen.u32(0); cen.u32(off); cen.raw(nombre)
  }
  const fin = new Buf()
  fin.u32(0x06054b50); fin.u16(0); fin.u16(0); fin.u16(archivos.length); fin.u16(archivos.length); fin.u32(cen.length); fin.u32(loc.length); fin.u16(0)
  return new Uint8Array([...loc.bytes, ...cen.bytes, ...fin.bytes])
}

const xmlEsc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const colLetra = (i: number) => String.fromCharCode(65 + i)

export function generarXlsx(filas: FilaLightData[]): Uint8Array {
  const tabla = tablaLightData(filas)
  const xmlFilas = tabla.map((fila, r) => `<row r="${r + 1}">${fila.map((c, i) => {
    const ref = `${colLetra(i)}${r + 1}`
    if (typeof c === 'number') return `<c r="${ref}"><v>${c}</v></c>`
    if (c === '') return ''
    return `<c r="${ref}" t="inlineStr"><is><t>${xmlEsc(c)}</t></is></c>`
  }).join('')}</row>`).join('')
  return zip([
    { nombre: '[Content_Types].xml', texto: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>' },
    { nombre: '_rels/.rels', texto: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
    { nombre: 'xl/workbook.xml', texto: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Simple" sheetId="1" r:id="rId1"/></sheets></workbook>' },
    { nombre: 'xl/_rels/workbook.xml.rels', texto: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>' },
    { nombre: 'xl/worksheets/sheet1.xml', texto: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${xmlFilas}</sheetData></worksheet>` },
  ])
}

export function nombreArchivo(ext: 'xls' | 'xlsx', hoy = new Date()): string {
  const ar = new Date(hoy.getTime() - 3 * 3600 * 1000)
  const d = `${ar.getUTCFullYear()}-${String(ar.getUTCMonth() + 1).padStart(2, '0')}-${String(ar.getUTCDate()).padStart(2, '0')}`
  return `lightdata-envios-${d}.${ext}`
}
