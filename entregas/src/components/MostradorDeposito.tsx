// Pedidos de mostrador para el depósito de Mar del Plata (3/12, Felipe). Los arma Ezequiel en el CRM (Ventas → Mostrador)
// y llegan acá como un aviso arriba de Expedición y de Pedidos: el depósito revisa y contesta «Todo ok» o «Faltantes»
// (cuánto hay de cada renglón). La respuesta le aparece a Ezequiel en «Mis pedidos» para aceptar o rechazar.
// Lo ve expedición de Mar del Plata (app de conteo) y, dentro del CRM, los administradores.
import { Check, ClipboardList, PackageX } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api } from '../lib/cliente'
import { useDatos } from '../lib/datos'
import { hace } from '../lib/fechas'
import { mensajeError } from '../lib/api'
import { depositoActual } from '../lib/operador'
import { armarRespuesta, ESTADO_MOSTRADOR, ordenarMostrador, resumenRespuesta, veMostrador } from '../lib/mostrador'
import type { PedidoMostrador } from '../lib/types'

const cant = (n: number) => String(n).replace('.', ',')

export function MostradorDeposito() {
  const { yo, version } = useDatos()
  const [pedidos, setPedidos] = useState<PedidoMostrador[] | null>(null)
  const [tick, setTick] = useState(0)
  const disponible = typeof api.pedidosMostrador === 'function' && veMostrador(yo.rol, depositoActual())

  useEffect(() => {
    if (!disponible) return
    let vivo = true
    api.pedidosMostrador!().then((r) => { if (vivo) setPedidos(r.pedidos) }).catch(() => { if (vivo) setPedidos([]) })
    return () => { vivo = false }
  }, [version, disponible, tick])
  useEffect(() => {
    if (!disponible) return
    // 7/12 (revisión): con la pantalla apagada o en otra pestaña no consulta; al volver refresca solo (datos sube `version`).
    const t = setInterval(() => { if (!document.hidden) setTick((x) => x + 1) }, 60000)
    return () => clearInterval(t)
  }, [disponible])
  // Los que se contestaron en esta pantalla siguen arriba (con su «enviado»); los respondidos antes, plegados.
  const [recien, setRecien] = useState<Set<string>>(() => new Set())

  if (!disponible || !pedidos || pedidos.length === 0) return null
  const lista = ordenarMostrador(pedidos)
  const pendientes = lista.filter((p) => p.estado === 'pendiente').length
  const arriba = lista.filter((p) => p.estado === 'pendiente' || recien.has(p.id))
  const plegados = lista.filter((p) => !(p.estado === 'pendiente' || recien.has(p.id)))
  const alResponder = (nuevo: PedidoMostrador) => {
    setRecien((s) => new Set(s).add(nuevo.id))
    setPedidos((xs) => (xs ?? []).map((x) => (x.id === nuevo.id ? nuevo : x)))
  }

  return (
    <section className="panel mostrador-dep" aria-label="Pedidos de mostrador">
      <div className="panel-head">
        <h2><ClipboardList size={16} /> Pedidos de mostrador {pendientes ? <span className="mostrador-dep-cuenta">{pendientes}</span> : null}</h2>
        <span className="muted small">Mar del Plata · revisá y contestá «Todo ok» o «Faltantes»</span>
      </div>
      {arriba.length > 0 && (
        <div className="mostrador-dep-lista">
          {arriba.map((p) => <TarjetaMostrador key={p.id} p={p} onListo={alResponder} />)}
        </div>
      )}
      {plegados.length > 0 && (
        <details className="mostrador-dep-respondidos">
          <summary>Ya respondidos ({plegados.length})</summary>
          <div className="mostrador-dep-lista">
            {plegados.map((p) => <TarjetaMostrador key={p.id} p={p} onListo={alResponder} />)}
          </div>
        </details>
      )}
    </section>
  )
}

// Componente de primer nivel (nunca dentro de otro: React lo desmontaría en cada refresco).
function TarjetaMostrador({ p, onListo }: { p: PedidoMostrador; onListo: (p: PedidoMostrador) => void }) {
  const [faltantes, setFaltantes] = useState(false)
  const [hay, setHay] = useState<Record<string, string>>({})
  const [nota, setNota] = useState('')
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [enviado, setEnviado] = useState('') // 4/12 (QA): confirmación clara después de contestar
  const pendiente = p.estado === 'pendiente'

  async function responder(todoOk: boolean) {
    const r = todoOk ? { kind: 'ok' as const, lines: [], nota: nota.trim() } : armarRespuesta(p.lineas, hay, nota)
    if (!todoOk && r.kind === 'ok') { setError('Poné cuánto hay de lo que falta (o tocá «Todo ok»).'); return }
    setOcupado(true); setError('')
    try {
      await api.responderMostrador!(p.id, r.kind, r.lines, r.nota)
      const ahora = new Date().toISOString()
      setEnviado(r.kind === 'ok' ? 'Todo ok enviado' : 'Faltantes enviados')
      onListo({ ...p, estado: 'respondido', updated_at: ahora, respuesta: { kind: r.kind, lines: r.lines, nota: r.nota, by: '', at: ahora } })
    } catch (e) {
      setError(mensajeError(e))
    } finally {
      setOcupado(false)
    }
  }

  return (
    <article className={`mostrador-dep-card${pendiente ? ' pendiente' : ''}`}>
      <div className="mostrador-dep-top">
        <b>N° {p.numero} · {p.cliente}</b>
        <span className={`mostrador-dep-estado${pendiente ? ' pend' : ''}`}>{ESTADO_MOSTRADOR[p.estado]}</span>
      </div>
      <div className="muted small">{p.vendedor ? `${p.vendedor} · ` : ''}{hace(p.created_at)}</div>
      {p.nota && <div className="small">Nota: «{p.nota}»</div>}
      <ul className="mostrador-dep-items">
        {p.lineas.map((l) => (
          <li key={l.key}>
            <span>{cant(l.quantity)} {l.unit} × {l.name}{l.sku ? <> <span className="muted mostrador-dep-sku">· {l.sku}</span></> : null}</span>
            {faltantes && pendiente && (
              <label className="mostrador-dep-hay">Hay
                <input className="control" type="number" inputMode="decimal" min="0" max={l.quantity} step="any" value={hay[l.key] ?? ''}
                  aria-label={`Cuánto hay de ${l.name} (se pidieron ${cant(l.quantity)})`} onChange={(e) => setHay((x) => ({ ...x, [l.key]: e.target.value }))} />
                <span className="muted mostrador-dep-de">de {cant(l.quantity)}</span>
              </label>
            )}
          </li>
        ))}
      </ul>
      {faltantes && pendiente && <div className="muted small">Poné cuánto hay solo de lo que falta. Lo que dejes vacío es que está todo.</div>}
      {enviado && <div className="mostrador-dep-ok" role="status"><Check size={15} aria-hidden="true" /> {enviado} a {p.vendedor || 'el comercial'}</div>}
      {!pendiente && p.respuesta && <div className="small">{resumenRespuesta(p)}{p.respuesta.nota ? ` · «${p.respuesta.nota}»` : ''}</div>}
      {error && <div className="mostrador-dep-error" role="alert">{error}</div>}
      {pendiente && (
        <>
          {faltantes && <input className="control" value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Nota para el comercial (ej.: entra el jueves)" aria-label="Nota para el comercial" />}
          <div className="mostrador-dep-acciones">
            {!faltantes ? (
              <>
                <button type="button" className="btn btn-primary" disabled={ocupado} onClick={() => void responder(true)}><Check size={15} /> Todo ok</button>
                <button type="button" className="btn" disabled={ocupado} onClick={() => setFaltantes(true)}><PackageX size={15} /> Faltantes</button>
              </>
            ) : (
              <>
                <button type="button" className="btn btn-primary" disabled={ocupado} onClick={() => void responder(false)}>Mandar faltantes</button>
                <button type="button" className="btn" disabled={ocupado} onClick={() => { setFaltantes(false); setHay({}); setError('') }}>Volver</button>
              </>
            )}
          </div>
        </>
      )}
    </article>
  )
}
