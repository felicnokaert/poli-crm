// Solo administradores: expresos (link de seguimiento y plazos), personas de expedición, depósitos y umbrales de alerta.
// 25/11 (Felipe): «Equipo y roles» salió de acá: las cuentas se manejan en el CRM (Más → Datos → Equipo y cuentas).
import { Plus, Save, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { mensajeError } from '../lib/api'
import { api } from '../lib/cliente'
import { useDatos } from '../lib/datos'
import type { Config, Expreso } from '../lib/types'
import type { FichaExpreso } from '../lib/memoria'
import { Empty, useToast } from './ui'
import { Lock } from 'lucide-react'

export function Ajustes() {
  const { yo } = useDatos()
  if (yo.rol !== 'admin') return <div className="page narrow"><Empty icono={Lock} titulo="Solo para administradores" /></div>
  return (
    <div className="page narrow">
      <div className="page-head">
        <div>
          <div className="eyebrow">Administración</div>
          <h1>Ajustes</h1>
        </div>
      </div>
      <div className="stack">
        <Expresos />
        <PersonasExpedicion />
        <Depositos />
        <Umbrales />
      </div>
    </div>
  )
}

function Expresos() {
  const { expresos, recargarCatalogos } = useDatos()
  const avisar = useToast()
  const [filas, setFilas] = useState<(Partial<Expreso> & { nombre: string })[]>([])
  useEffect(() => { setFilas(expresos.map((e) => ({ ...e }))) }, [expresos])
  // Ficha de cada expreso (4/12): sucursales, horarios, contacto y notas. Se edita SOLO acá y se ve donde se elige.
  const [fichas, setFichas] = useState<Map<string, FichaExpreso> | null>(null)
  const [fichasFaltan, setFichasFaltan] = useState(false)
  useEffect(() => {
    if (!api.fichasExpresos) return
    let vivo = true
    void api.fichasExpresos().then((r) => {
      if (!vivo) return
      setFichasFaltan(r.faltaActivar)
      setFichas(new Map(r.fichas.map((f) => [f.expreso_id, f])))
    }).catch(() => {})
    return () => { vivo = false }
  }, [])

  const set = (i: number, k: keyof Expreso, v: unknown) => setFilas((f) => f.map((x, j) => (j === i ? { ...x, [k]: v } : x)))

  async function guardar(i: number) {
    const fila = filas[i]
    if (!fila.nombre.trim()) { avisar('Falta el nombre', true); return }
    try {
      await api.guardarExpreso(fila)
      await recargarCatalogos()
      avisar(`${fila.nombre} guardado`)
    } catch (e) {
      avisar(mensajeError(e), true)
    }
  }

  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Expresos</h2>
        <button className="btn btn-sm" onClick={() => setFilas((f) => [...f, { nombre: '', dias_esperados: 5, requiere_guia: true, activo: true, orden: f.length + 1 }])}><Plus size={14} /> Agregar</button>
      </div>
      <div className="stack" style={{ padding: 18 }}>
        <p className="muted small" style={{ margin: 0 }}>
          Link de seguimiento: si la página del expreso acepta el número en el link, usá <span className="mono">{'{guia}'}</span> donde va
          (ej. <span className="mono">https://expreso.com/seguimiento?guia={'{guia}'}</span>). Si no, poné la página tal cual: al tocar
          "Seguir envío" la app copia la guía y abre la página para pegarla. Si el expreso no tiene página, dejalo vacío.
        </p>
        {filas.map((e, i) => (
          <div key={e.id ?? `nuevo-${i}`} className="stack" style={{ gap: 10, paddingBottom: 14, borderBottom: '1px solid var(--line-soft)' }}>
            <div className="grid-3">
              <label className="field"><span>Nombre</span><input className="control" value={e.nombre} onChange={(ev) => set(i, 'nombre', ev.target.value)} /></label>
              <label className="field"><span>Días hábiles esperados</span><input className="control" type="number" min={0} max={60} value={e.dias_esperados ?? 5} onChange={(ev) => set(i, 'dias_esperados', Number(ev.target.value))} /></label>
              <label className="field"><span>Orden</span><input className="control" type="number" value={e.orden ?? 0} onChange={(ev) => set(i, 'orden', Number(ev.target.value))} /></label>
            </div>
            <label className="field"><span>Link de seguimiento</span><input className="control mono" value={e.tracking_url ?? ''} onChange={(ev) => set(i, 'tracking_url', ev.target.value || null)} placeholder="https://…{guia}" /></label>
            <div className="row">
              <label className="row small"><input type="checkbox" checked={e.requiere_guia ?? true} onChange={(ev) => set(i, 'requiere_guia', ev.target.checked)} /> Lleva guía</label>
              <label className="row small"><input type="checkbox" checked={e.activo ?? true} onChange={(ev) => set(i, 'activo', ev.target.checked)} /> Activo (aparece al cargar)</label>
              <span className="spacer" />
              <button className="btn btn-sm btn-dark" onClick={() => void guardar(i)}><Save size={14} /> Guardar</button>
            </div>
            {e.id && fichas && !fichasFaltan && (
              <FichaExpresoEditor
                expresoId={e.id}
                inicial={fichas.get(e.id)}
                onGuardada={(f) => setFichas((m) => new Map(m ?? []).set(f.expreso_id, f))}
              />
            )}
          </div>
        ))}
      </div>
    </section>
  )
}

const FICHA_VACIA = (expresoId: string): FichaExpreso => ({ expreso_id: expresoId, telefono: '', contacto: '', mail: '', web: '', horario: '', sucursales: [], notas: '' })

/** Ficha del expreso: sucursales, horarios, contacto y notas (se ve al elegir el expreso y en la ficha del cliente). */
function FichaExpresoEditor({ expresoId, inicial, onGuardada }: { expresoId: string; inicial: FichaExpreso | undefined; onGuardada: (f: FichaExpreso) => void }) {
  const avisar = useToast()
  const [f, setF] = useState<FichaExpreso>(() => ({ ...FICHA_VACIA(expresoId), ...inicial }))
  const [guardando, setGuardando] = useState(false)
  const set = (k: keyof FichaExpreso, v: string) => setF((x) => ({ ...x, [k]: v }))
  const setSuc = (i: number, k: 'nombre' | 'direccion' | 'horario' | 'telefono', v: string) =>
    setF((x) => ({ ...x, sucursales: x.sucursales.map((s, j) => (j === i ? { ...s, [k]: v } : s)) }))
  const conDatos = Boolean(inicial && (inicial.telefono || inicial.horario || inicial.notas || inicial.sucursales?.length))

  async function guardar() {
    if (!api.guardarFichaExpreso) return
    setGuardando(true)
    try {
      const limpia = { ...f, sucursales: f.sucursales.filter((s) => s.nombre.trim() || s.direccion.trim()) }
      await api.guardarFichaExpreso(limpia)
      onGuardada(limpia)
      setF(limpia)
      avisar('Ficha del expreso guardada')
    } catch (e) {
      avisar(mensajeError(e), true)
    } finally {
      setGuardando(false)
    }
  }

  return (
    <details className="ficha-expreso">
      <summary>Ficha del expreso {conDatos ? '· con datos' : '· sucursales, horario, contacto'}</summary>
      <div className="stack" style={{ gap: 10, paddingTop: 10 }}>
        <div className="grid-3">
          <label className="field"><span>Teléfono</span><input className="control" type="tel" value={f.telefono} onChange={(ev) => set('telefono', ev.target.value)} /></label>
          <label className="field"><span>Contacto</span><input className="control" value={f.contacto} onChange={(ev) => set('contacto', ev.target.value)} /></label>
          <label className="field"><span>Horario</span><input className="control" value={f.horario} onChange={(ev) => set('horario', ev.target.value)} placeholder="lun-vie 8 a 17" /></label>
        </div>
        <div className="grid-2">
          <label className="field"><span>Mail</span><input className="control" type="email" value={f.mail} onChange={(ev) => set('mail', ev.target.value)} /></label>
          <label className="field"><span>Web</span><input className="control" value={f.web} onChange={(ev) => set('web', ev.target.value)} /></label>
        </div>
        <label className="field"><span>Notas</span><textarea className="control" value={f.notas} onChange={(ev) => set('notas', ev.target.value)} placeholder="Ej: retira por Villa Domínico martes y jueves, pide guía impresa…" /></label>
        <div className="field">
          <span>Sucursales</span>
          {f.sucursales.map((s, i) => (
            <div key={i} className="grid-2 ficha-sucursal">
              <input className="control" aria-label="Nombre de la sucursal" value={s.nombre} onChange={(ev) => setSuc(i, 'nombre', ev.target.value)} placeholder="Nombre (ej. Barracas)" />
              <input className="control" aria-label="Dirección de la sucursal" value={s.direccion} onChange={(ev) => setSuc(i, 'direccion', ev.target.value)} placeholder="Dirección" />
              <input className="control" aria-label="Horario de la sucursal" value={s.horario} onChange={(ev) => setSuc(i, 'horario', ev.target.value)} placeholder="Horario" />
              <div className="row">
                <input className="control" aria-label="Teléfono de la sucursal" type="tel" value={s.telefono} onChange={(ev) => setSuc(i, 'telefono', ev.target.value)} placeholder="Teléfono" />
                <button type="button" className="btn btn-sm btn-ghost" aria-label="Quitar sucursal" onClick={() => setF((x) => ({ ...x, sucursales: x.sucursales.filter((_, j) => j !== i) }))}><X size={14} /></button>
              </div>
            </div>
          ))}
          <div><button type="button" className="btn btn-sm" onClick={() => setF((x) => ({ ...x, sucursales: [...x.sucursales, { nombre: '', direccion: '', horario: '', telefono: '' }] }))}><Plus size={14} /> Sumar sucursal</button></div>
        </div>
        <div className="row">
          <span className="spacer" />
          <button type="button" className="btn btn-sm btn-dark" disabled={guardando} onClick={() => void guardar()}><Save size={14} /> {guardando ? 'Guardando…' : 'Guardar ficha'}</button>
        </div>
      </div>
    </details>
  )
}

function PersonasExpedicion() {
  return (
    <ListaConfig campo="operadores" titulo="Personas de expedición" guardado="Personas de expedición guardadas" placeholder="Nombre"
      ayuda={'Entran todos con la cuenta compartida de expedición. Cada celular pregunta una vez "¿Quién sos?" y lo que marcan queda a nombre de esa persona.'} />
  )
}

function Depositos() {
  return (
    <ListaConfig campo="depositos" titulo="Depósitos" guardado="Depósitos guardados" placeholder="Depósito"
      ayuda="Cada celular o compu de expedición elige desde qué depósito trabaja. Cada paso que marca queda con ese depósito (y el nombre de la persona)." />
  )
}

function ListaConfig({ campo, titulo, ayuda, guardado, placeholder }: { campo: 'operadores' | 'depositos'; titulo: string; ayuda: string; guardado: string; placeholder: string }) {
  const { config, recargarCatalogos } = useDatos()
  const avisar = useToast()
  const [lista, setLista] = useState<string[]>(config[campo])
  const [nuevo, setNuevo] = useState('')
  useEffect(() => setLista(config[campo]), [config, campo])

  async function guardar(l: string[]) {
    setLista(l)
    try {
      await api.guardarConfig({ ...config, [campo]: l })
      await recargarCatalogos()
      avisar(guardado)
    } catch (e) {
      avisar(mensajeError(e), true)
    }
  }
  function agregar() {
    const n = nuevo.trim()
    if (!n || lista.some((x) => x.toLowerCase() === n.toLowerCase())) return
    setNuevo('')
    void guardar([...lista, n])
  }

  return (
    <section className="panel">
      <div className="panel-head"><h2>{titulo}</h2></div>
      <div className="stack" style={{ padding: 18 }}>
        <p className="muted small" style={{ margin: 0 }}>{ayuda}</p>
        <div className="row" style={{ gap: 6 }}>
          {lista.map((n) => (
            <span key={n} className="chip tono-neutro" style={{ gap: 4 }}>
              {n}
              <button type="button" className="link-btn quitar-chip" style={{ color: 'var(--steel)' }} aria-label={`Quitar a ${n}`} onClick={() => { if (window.confirm(`¿Quitar a ${n} de la lista?`)) void guardar(lista.filter((x) => x !== n)) }}><X size={15} /></button>
            </span>
          ))}
        </div>
        <div className="row">
          <input className="control" style={{ maxWidth: 260 }} value={nuevo} onChange={(e) => setNuevo(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && agregar()} placeholder={placeholder} aria-label={titulo} />
          <button className="btn btn-dark" onClick={agregar} disabled={!nuevo.trim()}><Plus size={15} /> Agregar</button>
        </div>
      </div>
    </section>
  )
}

function Umbrales() {
  const { config, recargarCatalogos } = useDatos()
  const avisar = useToast()
  const [c, setC] = useState<Config>(config)
  useEffect(() => setC(config), [config])
  async function guardar() {
    try {
      await api.guardarConfig(c)
      await recargarCatalogos()
      avisar('Alertas guardadas')
    } catch (e) {
      avisar(mensajeError(e), true)
    }
  }
  return (
    <section className="panel">
      <div className="panel-head"><h2>Cuándo avisar</h2></div>
      <div className="stack" style={{ padding: 18 }}>
        <div className="grid-3">
          <label className="field"><span>Sin imprimir más de</span><input className="control" type="number" min={1} max={72} value={c.horas_sin_imprimir} onChange={(e) => setC({ ...c, horas_sin_imprimir: Number(e.target.value) })} /><span className="hint">horas hábiles (lun–vie 8 a 16)</span></label>
          <label className="field"><span>Impreso sin salir más de</span><input className="control" type="number" min={1} max={30} value={c.dias_sin_despachar} onChange={(e) => setC({ ...c, dias_sin_despachar: Number(e.target.value) })} /><span className="hint">días hábiles</span></label>
          <label className="field"><span>Frenado sin fecha más de</span><input className="control" type="number" min={1} max={60} value={c.dias_bloqueado} onChange={(e) => setC({ ...c, dias_bloqueado: Number(e.target.value) })} /><span className="hint">días hábiles</span></label>
        </div>
        <p className="muted small" style={{ margin: 0 }}>En viaje: se avisa cuando supera los días esperados de cada expreso (arriba).</p>
        <div className="row"><span className="spacer" /><button className="btn btn-dark" onClick={() => void guardar()}><Save size={15} /> Guardar</button></div>
      </div>
    </section>
  )
}
