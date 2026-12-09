// «Planilla para LightData (no Flex)», 9/12: arma el archivo de subida masiva de Full Pack para no tipear cada envío
// en la web de LightData. Se eligen los pedidos (por defecto los de Full Pack que todavía no salieron), se revisa y
// corrige cada fila (lo que falta queda en rojo) y se descarga el .xls igual al modelo de LightData (o .xlsx de respaldo).
// No escribe nada en la base ni en LightData.
import { Download, FileSpreadsheet } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { api } from '../lib/cliente'
import { useDatos } from '../lib/datos'
import {
  CLAVES, COLUMNAS_LIGHTDATA, esLightData, faltantesFila, filaDePedido, generarXls, generarXlsx, nombreArchivo, sinSalir,
  claveCodigo, type ClaveFila, type FilaLightData,
} from '../lib/lightdata'
import type { Pedido } from '../lib/types'
import { Modal } from './ui'

const AYUDA: Partial<Record<ClaveFila, string>> = {
  tracking: 'Número de remito',
  fecha: 'dd/mm/aaaa',
  valor: 'Vacío: el remito no trae importe',
  peso: 'En kg',
  telefono: 'Solo números',
  cobrar: '0 = no se cobra',
  inversa: 'Vacío = no',
}

function descargar(bytes: Uint8Array, nombre: string, tipo: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: tipo }))
  const a = document.createElement('a')
  a.href = url; a.download = nombre
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

export function BotonLightData() {
  const [abierto, setAbierto] = useState(false)
  return (
    <>
      <button className="btn" onClick={() => setAbierto(true)}><FileSpreadsheet size={15} /> Planilla para LightData (no Flex)</button>
      {abierto && <PlanillaLightData onClose={() => setAbierto(false)} />}
    </>
  )
}

export function PlanillaLightData({ onClose }: { onClose: () => void }) {
  const { pedidos, expresosPorId } = useDatos()
  const [verTodos, setVerTodos] = useState(false)
  const candidatos = useMemo(() => {
    const vivos = pedidos.filter((p) => p.estado !== 'cancelado')
    const ld = vivos.filter((p) => esLightData(p.expreso_id ? expresosPorId.get(p.expreso_id) : undefined) && sinSalir(p))
    const otros = verTodos ? vivos.filter((p) => sinSalir(p) && !ld.includes(p)) : []
    return [...ld, ...otros].sort((a, b) => a.created_at.localeCompare(b.created_at))
  }, [pedidos, expresosPorId, verTodos])

  const [sel, setSel] = useState<Set<string>>(() => new Set())
  const [iniciado, setIniciado] = useState(false)
  useEffect(() => {
    if (iniciado || !candidatos.length) return
    setIniciado(true)
    setSel(new Set(candidatos.filter((p) => esLightData(p.expreso_id ? expresosPorId.get(p.expreso_id) : undefined)).map((p) => p.id)))
  }, [candidatos, iniciado, expresosPorId])

  // Pesos de Shopify por código (gramos). Sin la función (expedición por la API) queda vacío y se completa a mano.
  const [pesos, setPesos] = useState<Record<string, number>>({})
  const [pesosEstado, setPesosEstado] = useState<'cargando' | 'ok' | 'sin'>(api.pesosPorCodigo ? 'cargando' : 'sin')
  const codigos = useMemo(() => [...new Set(candidatos.flatMap((p) => (p.items ?? []).map((i) => claveCodigo(i.codigo ?? ''))).filter(Boolean))].sort(), [candidatos])
  const claveCodigos = codigos.join('|')
  useEffect(() => {
    if (!api.pesosPorCodigo) return
    let vivo = true
    api.pesosPorCodigo(codigos).then((p) => { if (vivo) { setPesos(p); setPesosEstado('ok') } }).catch(() => { if (vivo) setPesosEstado('sin') })
    return () => { vivo = false }
  }, [claveCodigos]) // eslint-disable-line react-hooks/exhaustive-deps

  // Cambios hechos a mano en la vista previa (por pedido y columna).
  const [cambios, setCambios] = useState<Record<string, Partial<Record<ClaveFila, string>>>>({})
  const elegidos = candidatos.filter((p) => sel.has(p.id))
  const filas: FilaLightData[] = elegidos.map((p) => ({ ...filaDePedido(p, pesos), ...cambios[p.id] }))
  const conFaltas = filas.filter((f) => faltantesFila(f).length > 0).length

  function editar(id: string, k: ClaveFila, v: string) {
    setCambios((c) => ({ ...c, [id]: { ...c[id], [k]: v } }))
  }
  function toggle(id: string) {
    setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  }

  const pie = (
    <>
      <span className="small muted" style={{ marginRight: 'auto' }}>
        {filas.length ? `${filas.length} envío${filas.length === 1 ? '' : 's'}${conFaltas ? ` · ${conFaltas} con datos en rojo` : ' · todo completo'}` : 'Elegí al menos un pedido'}
      </span>
      <button className="btn" disabled={!filas.length} onClick={() => descargar(generarXlsx(filas), nombreArchivo('xlsx'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')}>.xlsx (respaldo)</button>
      <button className="btn btn-dark" disabled={!filas.length} onClick={() => descargar(generarXls(filas), nombreArchivo('xls'), 'application/vnd.ms-excel')}><Download size={15} /> Descargar planilla (.xls)</button>
    </>
  )

  return (
    <Modal titulo="Planilla para LightData (no Flex)" clase="modal-ancho" enfocarCampo={false} onClose={onClose} pie={pie}
      subtitulo="Arma el archivo de subida masiva de Full Pack, con las 12 columnas del modelo de LightData. No manda nada: lo descargás y lo subís en su web.">
      <section className="ld-sec">
        <div className="ld-sec-head">
          <b>1. Pedidos</b>
          <label className="small row" style={{ cursor: 'pointer', gap: 6 }}>
            <input type="checkbox" checked={verTodos} onChange={(e) => setVerTodos(e.target.checked)} /> Mostrar también otros expresos
          </label>
        </div>
        {candidatos.length === 0
          ? <p className="small muted">No hay pedidos de Full Pack esperando salir. Tildá «Mostrar también otros expresos» para elegir otro.</p>
          : (
            <ul className="ld-lista">
              {candidatos.map((p) => <ItemPedido key={p.id} p={p} marcado={sel.has(p.id)} onToggle={() => toggle(p.id)} expreso={p.expreso_id ? expresosPorId.get(p.expreso_id)?.nombre : undefined} />)}
            </ul>
          )}
      </section>

      {filas.length > 0 && (
        <section className="ld-sec">
          <div className="ld-sec-head"><b>2. Revisá y completá</b><span className="small muted">Lo que está en rojo LightData lo pide.</span></div>
          {pesosEstado === 'cargando' && <p className="small muted">Buscando los pesos de cada producto…</p>}
          {pesosEstado === 'sin' && <p className="small muted">No hay pesos cargados para buscar acá: completá el peso a mano.</p>}
          {filas.map((f) => {
            const faltan = faltantesFila(f)
            return (
              <div key={f.pedidoId} className="ld-fila">
                <div className="ld-fila-head"><b>{f.destinatario || 'Sin destinatario'}</b> <span className="mono small muted">{f.tracking}</span></div>
                <div className="ld-grid">
                  {CLAVES.map((k, i) => (
                    <label key={k} className={`field${faltan.includes(k) ? ' ld-falta' : ''}${k === 'destinatario' || k === 'direccion' || k === 'observaciones' ? ' ld-ancho' : ''}`}>
                      <span>{COLUMNAS_LIGHTDATA[i]}</span>
                      <input className="control" value={f[k]} inputMode={k === 'telefono' || k === 'peso' || k === 'valor' || k === 'cobrar' ? 'decimal' : undefined}
                        aria-invalid={faltan.includes(k) || undefined} onChange={(e) => editar(f.pedidoId, k, e.target.value)} />
                      {k === 'peso' && f.faltanPesos.length > 0 && !cambios[f.pedidoId]?.peso
                        ? <span className="hint">Sin peso: {f.faltanPesos.join(', ')}</span>
                        : AYUDA[k] && <span className="hint">{AYUDA[k]}</span>}
                    </label>
                  ))}
                </div>
              </div>
            )
          })}
        </section>
      )}
    </Modal>
  )
}

function ItemPedido({ p, marcado, onToggle, expreso }: { p: Pedido; marcado: boolean; onToggle: () => void; expreso?: string }) {
  return (
    <li>
      <label className="ld-item">
        <input type="checkbox" checked={marcado} onChange={onToggle} />
        <span>
          <b>{p.cliente}</b>
          <span className="small muted"> · <span className="mono">{p.n_remito}</span> · {[p.localidad, p.provincia].filter(Boolean).join(', ') || 'sin destino'} · {expreso ?? 'Sin expreso'}</span>
        </span>
      </label>
    </li>
  )
}
