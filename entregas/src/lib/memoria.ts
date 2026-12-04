// Memoria del cliente (4/12, Felipe): al cargar un remito se completan solas la última dirección y el último expreso
// que usó ese cliente, y se ofrecen las otras. La memoria vive en el CRM (tabla contact_memory, la suma un disparador
// de la base con cada pedido). Sin la tabla, se arma con los últimos pedidos del mismo cliente.
// Las claves imitan las de la base (memoria_nombre / memoria_tel / memoria_dir) y src/contact-memory.mjs del CRM.
import type { NuevoPedido } from './types'

export type TipoMemoria = 'direccion' | 'expreso' | 'telefono' | 'mail' | 'contacto'

export interface DatoMemoria {
  tipo: TipoMemoria
  clave: string
  valor: Record<string, string>
  usos: number
  ultimo: string
  fuente: string
}

export interface MemoriaCliente {
  direcciones: DatoMemoria[]
  expresos: DatoMemoria[]
  telefonos: DatoMemoria[]
  contactos: DatoMemoria[]
  /** true = vino de los últimos pedidos (la tabla de memoria todavía no está). */
  desdePedidos: boolean
}

/** Ficha general de un expreso (tabla expreso_fichas): se edita en Ajustes y se ve al elegir el expreso. */
export interface FichaExpreso {
  expreso_id: string
  telefono: string
  contacto: string
  mail: string
  web: string
  horario: string
  sucursales: { nombre: string; direccion: string; horario: string; telefono: string }[]
  notas: string
}

const ACENTOS = 'ÁÀÄÂÉÈËÊÍÌÏÎÓÒÖÔÚÙÜÛÑÇáàäâéèëêíìïîóòöôúùüûñç'
const PLANOS = 'aaaaeeeeiiiioooouuuuncaaaaeeeeiiiioooouuuunc'
function plano(v: unknown): string {
  let out = ''
  for (const ch of String(v ?? '')) {
    const i = ACENTOS.indexOf(ch)
    out += i >= 0 ? PLANOS[i] : ch
  }
  return out.toLowerCase()
}
const palabras = (v: unknown) => plano(v).replace(/\./g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean)
const STOP = new Set(['sa', 'srl', 'sas', 'saci', 'sacif', 'sociedad', 'anonima', 'responsabilidad', 'limitada', 'cia', 'hnos', 'hermanos', 'hijos', 'de', 'del', 'la', 'el', 'los', 'las'])

export function claveNombre(v: unknown): string {
  return [...new Set(palabras(v).filter((w) => w.length > 1 && !STOP.has(w)))].sort().join(' ')
}
export function claveTelefono(v: unknown): string {
  const d = String(v ?? '').replace(/\D/g, '').replace(/^00/, '')
  return d.length >= 8 ? d.slice(-10) : ''
}
const MAPA_DIR: Record<string, string> = { avenida: 'av', avda: 'av', calle: '', nro: '', numero: '' }
export function claveDireccion(direccion: unknown, localidad: unknown): string {
  const calle = palabras(direccion).map((w) => (w in MAPA_DIR ? MAPA_DIR[w] : w)).filter((w) => w && (w.length > 1 || /\d/.test(w)))
  return calle.length ? `${calle.join(' ')}|${palabras(localidad).join(' ')}` : ''
}
export function cuitDigitos(cuit: unknown): string {
  const d = String(cuit ?? '').replace(/\D/g, '')
  return d.length === 11 ? d : ''
}

/** Filtro de PostgREST para leer la memoria de un cliente por CUIT o por nombre. Vacío = no hay con qué buscar. */
export function filtroMemoria(cuit: unknown, cliente: unknown): string {
  const partes: string[] = []
  const c = cuitDigitos(cuit)
  if (c) partes.push(`entity_key.eq.cuit:${c}`)
  const n = claveNombre(cliente)
  if (n) partes.push(`name_key.eq.${JSON.stringify(n)}`)
  return partes.join(',')
}

export interface FilaMemoria {
  kind: string
  value_key: string
  value: Record<string, unknown> | null
  uses: number | null
  last_used: string | null
  last_source?: string | null
  source?: string | null
  removed_at: string | null
}

const vacia = (desdePedidos = false): MemoriaCliente => ({ direcciones: [], expresos: [], telefonos: [], contactos: [], desdePedidos })
const textos = (v: Record<string, unknown> | null) => Object.fromEntries(Object.entries(v ?? {}).filter(([, x]) => x !== null && x !== undefined && String(x).trim() !== '').map(([k, x]) => [k, String(x)]))

/** Filas de contact_memory → memoria (sin lo borrado, lo último primero; un dato repetido por CUIT y nombre va una vez). */
export function memoriaDesdeFilas(filas: FilaMemoria[]): MemoriaCliente {
  const porClave = new Map<string, DatoMemoria & { borrado: boolean }>()
  for (const f of filas) {
    if (!f?.kind || !f.value_key) continue
    const k = `${f.kind}|${f.value_key}`
    const prev = porClave.get(k)
    const dato = { tipo: f.kind as TipoMemoria, clave: f.value_key, valor: textos(f.value), usos: Number(f.uses) || 0, ultimo: f.last_used ?? '', fuente: f.last_source || f.source || '', borrado: Boolean(f.removed_at) }
    if (!prev) { porClave.set(k, dato); continue }
    prev.usos += dato.usos
    prev.borrado = prev.borrado && dato.borrado
    if (dato.ultimo > prev.ultimo) { prev.ultimo = dato.ultimo; prev.fuente = dato.fuente; prev.valor = { ...prev.valor, ...dato.valor } }
    else prev.valor = { ...dato.valor, ...prev.valor }
  }
  const m = vacia()
  const orden = (a: DatoMemoria, b: DatoMemoria) => b.ultimo.localeCompare(a.ultimo) || b.usos - a.usos
  for (const d of porClave.values()) {
    if (d.borrado) continue
    const { borrado: _b, ...dato } = d
    if (dato.tipo === 'direccion') m.direcciones.push(dato)
    else if (dato.tipo === 'expreso') m.expresos.push(dato)
    else if (dato.tipo === 'telefono') m.telefonos.push(dato)
    else if (dato.tipo === 'contacto') m.contactos.push(dato)
  }
  m.direcciones.sort(orden); m.expresos.sort(orden); m.telefonos.sort(orden); m.contactos.sort(orden)
  return m
}

export interface PedidoPrevio {
  codigo?: number | null
  created_at?: string | null
  direccion?: string | null
  localidad?: string | null
  provincia?: string | null
  cp?: string | null
  telefono?: string | null
  contacto?: string | null
  expreso_id?: string | null
  estado?: string | null
}

/** Sin la tabla de memoria: lo mismo armado con los últimos pedidos del cliente. */
export function memoriaDesdePedidos(pedidos: PedidoPrevio[], nombreExpreso: (id: string) => string | undefined = () => undefined): MemoriaCliente {
  const filas: FilaMemoria[] = []
  for (const p of pedidos) {
    if (p.estado === 'cancelado') continue
    const base = { uses: 1, last_used: p.created_at ?? '', last_source: `entregas #${p.codigo ?? ''}`, removed_at: null }
    const dir = claveDireccion(p.direccion, p.localidad)
    if (dir) filas.push({ ...base, kind: 'direccion', value_key: dir, value: { direccion: p.direccion, localidad: p.localidad, provincia: p.provincia, cp: p.cp } })
    const tel = claveTelefono(p.telefono)
    if (tel) filas.push({ ...base, kind: 'telefono', value_key: tel, value: { telefono: p.telefono } })
    const con = claveNombre(p.contacto)
    if (con) filas.push({ ...base, kind: 'contacto', value_key: con, value: { nombre: p.contacto, rol: 'Recibe' } })
    const nombre = p.expreso_id ? nombreExpreso(p.expreso_id) : undefined
    if (p.expreso_id && nombre && plano(nombre) !== 'otro') filas.push({ ...base, kind: 'expreso', value_key: `id:${p.expreso_id}`, value: { expreso_id: p.expreso_id, nombre } })
  }
  return { ...memoriaDesdeFilas(filas), desdePedidos: true }
}

export function hayMemoria(m: MemoriaCliente | null | undefined): boolean {
  return Boolean(m && (m.direcciones.length || m.expresos.length || m.telefonos.length || m.contactos.length))
}

export function textoDireccion(d: DatoMemoria): string {
  const v = d.valor
  return [v.direccion, v.localidad, v.provincia, v.cp ? `CP ${v.cp}` : ''].filter(Boolean).join(', ')
}

/**
 * Lo que la memoria completa en un remito nuevo: SOLO los campos vacíos, con lo último usado.
 * El expreso solo si sigue activo. Devuelve el cambio y la lista de lo que se completó (para avisarlo).
 */
export function autocompletar(form: NuevoPedido, m: MemoriaCliente, expresosActivos: Set<string>): { cambio: Partial<NuevoPedido>; completado: string[] } {
  const cambio: Partial<NuevoPedido> = {}
  const completado: string[] = []
  const dir = m.direcciones[0]
  if (dir && !String(form.direccion ?? '').trim()) {
    cambio.direccion = dir.valor.direccion ?? null
    if (!form.localidad && dir.valor.localidad) cambio.localidad = dir.valor.localidad
    if (!form.provincia && dir.valor.provincia) cambio.provincia = dir.valor.provincia
    if (!form.cp && dir.valor.cp) cambio.cp = dir.valor.cp
    completado.push('dirección')
  }
  const exp = m.expresos.find((e) => e.valor.expreso_id && expresosActivos.has(e.valor.expreso_id))
  if (exp && !form.expreso_id) { cambio.expreso_id = exp.valor.expreso_id; completado.push('expreso') }
  const tel = m.telefonos[0]
  if (tel && !String(form.telefono ?? '').trim()) { cambio.telefono = tel.valor.telefono ?? null; completado.push('teléfono') }
  return { cambio, completado }
}

/** Usar otra dirección guardada: reemplaza los cuatro campos. */
export function usarDireccion(d: DatoMemoria): Partial<NuevoPedido> {
  return { direccion: d.valor.direccion ?? null, localidad: d.valor.localidad ?? null, provincia: d.valor.provincia ?? null, cp: d.valor.cp ?? null }
}

/** La info propia del expreso para este cliente (sucursal, horario, nota) si la cargaron en la ficha. */
export function expresoDelCliente(m: MemoriaCliente | null, expresoId: string | null): DatoMemoria | null {
  if (!m || !expresoId) return null
  return m.expresos.find((e) => e.valor.expreso_id === expresoId) ?? null
}

export function textoFicha(f: FichaExpreso | null | undefined): string[] {
  if (!f) return []
  return [
    f.horario ? `Horario: ${f.horario}` : '',
    f.telefono ? `Tel.: ${f.telefono}` : '',
    f.contacto ? `Contacto: ${f.contacto}` : '',
    f.mail || '',
    ...(f.sucursales ?? []).map((s) => [s.nombre, s.direccion, s.horario, s.telefono].filter(Boolean).join(' · ')).filter(Boolean).map((t) => `Sucursal: ${t}`),
    f.notas || '',
  ].filter(Boolean)
}
