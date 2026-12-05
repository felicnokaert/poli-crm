// Diálogo para pasar uno o varios pedidos a otro estado, pidiendo solo los datos que ese estado necesita.
import { Camera, Paperclip } from 'lucide-react'
import { limpiarCamara, marcarCamara } from '../lib/camaraPendiente'
import { useState } from 'react'
import { mensajeError } from '../lib/api'
import { api, TIPOS_SUBIDA } from '../lib/cliente' // en conteo solo guía, remito y remito firmado (sin fotos sueltas)
import { detectarGuia } from '../lib/leerGuia'
import { CamposGuia } from './CamposGuia'
import { useDatos } from '../lib/datos'
import { operadorActual } from '../lib/operador'
import { operarioPorDefecto } from '../lib/despachoOperario'
import { accionLabel, ESTADO_INFO, MOTIVOS_BLOQUEO, MOTIVOS_INCIDENCIA } from '../lib/estados'
import { hoyISO } from '../lib/fechas'
import type { DatosCambio, Estado, MotivoBloqueo, MotivoIncidencia, Pedido, TipoArchivo } from '../lib/types'
import { esCelular, Modal, useToast } from './ui'

// Estados que se pueden confirmar con un clic (sin datos extra).
export const DIRECTOS: Estado[] = ['impreso', 'cargado']

export function CambioEstado({ pedidos, a, onClose, onHecho }: {
  pedidos: Pedido[]
  a: Estado
  onClose: () => void
  onHecho?: () => void
}) {
  const { expresos, recargar, yo, config } = useDatos()
  // 02/12 (testeo por perfil): 59 de 67 despachos quedaron sin operario porque se marcaban desde una cuenta con
  // nombre (no la compartida de Expedición, que ya lo manda). Ahora «¿Quién lo despachó?» es obligatorio.
  const pideOperario = a === 'despachado' && !yo.compartida
  const [operario, setOperario] = useState(() => operarioPorDefecto(config.operadores, operadorActual(), yo.nombre))
  const [sinGuiaOk, setSinGuiaOk] = useState(false)
  const [faltaComprobante, setFaltaComprobante] = useState(false) // 4/12: botón explícito «Despachar sin guía» en vez de «tocá de nuevo»
  const avisar = useToast()
  const uno = pedidos.length === 1 ? pedidos[0] : null
  // 5/12 (QA): en lote también se avisa cuántos van sin guía / sin comprobante (antes el control era solo con uno).
  // 5/12 (testeo): con «Retira el cliente» (u otro expreso sin guía: requiere_guia = false) no se pide guía al despachar.
  const pideGuia = (expresoIdDe: string | null | undefined) => expresos.find((x) => x.id === expresoIdDe)?.requiere_guia ?? true
  const loteSinGuia = uno ? 0 : pedidos.filter((p) => pideGuia(p.expreso_id) && !p.n_guia && !p.tiene_guia_archivo).length
  const loteSinComprobante = uno ? 0 : pedidos.filter((p) => !p.tiene_comprobante && !p.n_guia && !p.tiene_guia_archivo).length
  const de = pedidos[0].estado

  const [motivoB, setMotivoB] = useState<MotivoBloqueo>('sin_stock')
  const [detalle, setDetalle] = useState('')
  const [stockEst, setStockEst] = useState('')
  const [fecha, setFecha] = useState(hoyISO())
  const [guia, setGuia] = useState(uno?.n_guia ?? '')
  const [bultos, setBultos] = useState(uno?.bultos ? String(uno.bultos) : '')
  const [expresoId, setExpresoId] = useState(uno?.expreso_id ?? '')
  const guiaRequerida = pideGuia(expresoId || null)
  const [motivoI, setMotivoI] = useState<MotivoIncidencia>('demora')
  const [nota, setNota] = useState('')
  const [archivo, setArchivo] = useState<File | null>(null)
  const [leyendoGuia, setLeyendoGuia] = useState(false)
  const [guiaLeida, setGuiaLeida] = useState<string | null>(null)

  // Al adjuntar la foto de la guía, intenta leer el número y lo propone en el campo.
  function adjuntar(f: File | null) {
    setArchivo(f)
    if (!f || tipoAdjunto !== 'guia' || !uno || guia.trim()) return
    setLeyendoGuia(true)
    void detectarGuia(f).then((r) => {
      if (!r) return
      setGuia((prev) => (prev.trim() ? prev : r.numero))
      setGuiaLeida(r.numero)
    }).finally(() => setLeyendoGuia(false))
  }
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const tipoAdjunto: TipoArchivo | null = a === 'despachado' ? 'guia' : a === 'entregado' ? 'remito_firmado' : a === 'incidencia' ? 'foto' : null

  async function confirmar(forzar = false) {
    setError(null)
    setFaltaComprobante(false)
    const sinComprobanteOk = sinGuiaOk || forzar
    if (forzar) setSinGuiaOk(true)
    const datos: DatosCambio = {}
    if (a === 'bloqueado') {
      datos.bloqueo_motivo = motivoB
      datos.bloqueo_detalle = detalle || null
      if (motivoB === 'sin_stock' && stockEst) datos.stock_estimado = stockEst
    }
    if (a === 'despachado') {
      if (!fecha) { setError('Elegí la fecha de despacho.'); return }
      if (pideOperario && !operario) { setError('Elegí quién lo despachó.'); return }
      if (pideOperario) datos.despacho_operador = operario
      // Sin guía: se avisa y se ofrece «Despachar sin guía» (después se carga desde el pedido)
      if (uno && guiaRequerida && !guia.trim() && !archivo && !uno.n_guia && !uno.tiene_guia_archivo && !sinComprobanteOk) {
        setFaltaComprobante(true)
        return
      }
      if (!uno && loteSinGuia && !sinComprobanteOk) { setFaltaComprobante(true); return }
      datos.fecha_despacho = fecha
      if (uno) {
        datos.n_guia = guia.trim() || null
        datos.bultos = bultos ? Number(bultos) : null
      }
      if (expresoId && uno && expresoId !== uno.expreso_id) datos.expreso_id = expresoId
    }
    if (a === 'entregado') {
      // 02/12: 29 de 48 entregados sin comprobante. Se avisa y se confirma con un segundo toque.
      if (uno && !archivo && !uno.tiene_comprobante && !uno.n_guia && !uno.tiene_guia_archivo && !sinComprobanteOk) {
        setFaltaComprobante(true)
        return
      }
      if (!uno && loteSinComprobante && !sinComprobanteOk) { setFaltaComprobante(true); return }
      datos.fecha_entrega = fecha
    }
    if (a === 'incidencia') {
      datos.incidencia_motivo = motivoI
      datos.incidencia_detalle = detalle || null
    }
    setGuardando(true)
    try {
      for (const p of pedidos) {
        await api.cambiarEstado(p.id, a, datos, nota || null)
        if (archivo && tipoAdjunto && uno) await api.subirArchivo(p.id, tipoAdjunto, archivo)
      }
      avisar(pedidos.length > 1 ? `${pedidos.length} pedidos → ${ESTADO_INFO[a].corto}` : `Listo: ${ESTADO_INFO[a].corto.toLowerCase()}`)
      await recargar()
      onHecho?.()
      onClose()
    } catch (e) {
      setError(mensajeError(e))
    } finally {
      setGuardando(false)
    }
  }

  const titulo = accionLabel(de, a)
  // 4/12 (QA expedición con celular): al despachar UN pedido, la foto de la guía es el primer paso, grande; fecha (hoy),
  // expreso (el del pedido), N° de guía y bultos quedan plegados en «Más datos».
  const despachoSimple = a === 'despachado' && !!uno
  const adjuntoVisible = !!tipoAdjunto && (!TIPOS_SUBIDA || TIPOS_SUBIDA.includes(tipoAdjunto)) && !!uno
  const expresoNombre = expresos.find((x) => x.id === expresoId)?.nombre
  const fechaTxt = fecha === hoyISO() ? 'hoy' : fecha.split('-').reverse().join('/')
  const adjuntoUI = (grande: boolean) => (
    <div className={`field${grande ? ' paso-guia' : ''}`}>
      <span>
        {tipoAdjunto === 'guia' ? (grande ? 'Foto de la guía' : 'Foto o PDF de la guía') : tipoAdjunto === 'remito_firmado' ? 'Remito firmado / comprobante de entrega' : 'Foto del problema'}{' '}
        {!grande && <span className="hint">(opcional)</span>}
      </span>
      {archivo ? (
        <div className="archivo-cargado"><Paperclip size={16} /> <span className="small">{archivo.name}</span><span className="spacer" /><button className="btn btn-ghost btn-sm" onClick={() => setArchivo(null)}>Quitar</button></div>
      ) : (
        <div className={grande ? 'paso-guia-botones' : 'row'}>
          {esCelular() && <label className={grande ? 'btn btn-primary btn-grande' : 'btn btn-sm'}>
            <Camera size={grande ? 18 : 15} /> {grande ? 'Sacar foto de la guía' : 'Sacar foto'}
            <input type="file" accept="image/*" capture="environment" hidden onClick={() => marcarCamara(uno!.codigo, tipoAdjunto!)}
              onChange={(e) => { limpiarCamara(); adjuntar(e.target.files?.[0] ?? null); e.target.value = '' }} />
          </label>}
          <label className={grande ? `btn btn-grande${esCelular() ? '' : ' btn-primary'}` : 'btn btn-sm'}>
            <Paperclip size={grande ? 18 : 15} /> {grande && esCelular() ? 'Elegir de la galería o un PDF' : 'Adjuntar archivo'}
            <input type="file" accept="image/*,application/pdf" hidden onChange={(e) => { adjuntar(e.target.files?.[0] ?? null); e.target.value = '' }} />
          </label>
        </div>
      )}
      {grande && leyendoGuia && <span className="hint">Leyendo el número de la guía…</span>}
      {grande && guiaLeida && guia === guiaLeida && <span className="hint">Guía leída de la foto: N° {guiaLeida} (revisala en «Más datos»).</span>}
    </div>
  )
  const subtitulo = uno ? `Remito ${uno.n_remito} · ${uno.cliente}` : `${pedidos.length} pedidos seleccionados`

  return (
    <Modal
      titulo={titulo}
      subtitulo={subtitulo}
      onClose={onClose}
      enfocarCampo={a !== 'despachado' && a !== 'entregado'}
      pie={(
        <>
          <button className="btn" onClick={onClose}>Volver</button>
          <button className={`btn ${a === 'cancelado' ? 'btn-dark' : 'btn-primary'}`} onClick={() => void confirmar()} disabled={guardando}>
            {guardando ? 'Guardando…' : titulo}
          </button>
        </>
      )}
    >
      {a === 'bloqueado' && (
        <>
          <div className="field">
            <span>¿Por qué no puede salir?</span>
            <div className="opciones">
              {(Object.keys(MOTIVOS_BLOQUEO) as MotivoBloqueo[]).map((m) => (
                <button key={m} type="button" className="opcion" aria-pressed={motivoB === m} onClick={() => setMotivoB(m)}>
                  <span><b>{MOTIVOS_BLOQUEO[m].label}</b><small>Lo resuelve: {MOTIVOS_BLOQUEO[m].pelota === 'vendedor' ? 'el vendedor' : 'expedición / compras'}</small></span>
                </button>
              ))}
            </div>
          </div>
          {motivoB === 'sin_stock' && (
            <label className="field">
              <span>¿Para cuándo se espera el stock? <span className="hint">(opcional, pero ayuda a responderle al cliente)</span></span>
              <input className="control" type="date" min={hoyISO()} value={stockEst} onChange={(e) => setStockEst(e.target.value)} />
            </label>
          )}
          <label className="field">
            <span>Detalle {motivoB === 'otro' ? '' : <span className="hint">(opcional)</span>}</span>
            <input className="control" value={detalle} onChange={(e) => setDetalle(e.target.value)} placeholder={motivoB === 'sin_stock' ? 'Ej: falta Poli-Plus 740 x 25 kg' : ''} />
          </label>
        </>
      )}

      {despachoSimple && adjuntoVisible && guiaRequerida && adjuntoUI(true)}
      {despachoSimple && !guiaRequerida && <div className="aviso info small">{expresoNombre ?? 'Este envío'}: no hace falta guía.</div>}

      {a === 'despachado' && pideOperario && (
        <label className="field">
          <span>¿Quién lo despachó?</span>
          <select className="control" value={operario} onChange={(e) => setOperario(e.target.value)} aria-required="true">
            <option value="">Elegí…</option>
            {config.operadores.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
      )}

      {despachoSimple && (
        <details className="mas-datos">
          <summary>
            <span>Más datos</span>
            <span className="muted small">Fecha {fechaTxt} · {expresoNombre ?? 'sin expreso'}{guia.trim() ? ` · Guía ${guia.trim()}` : ''}{bultos ? ` · ${bultos} bultos` : ''}</span>
          </summary>
          <div className="mas-datos-cuerpo">
            <div className="grid-2">
              <label className="field">
                <span>Fecha de despacho</span>
                <input className="control" type="date" value={fecha} max={hoyISO()} onChange={(e) => setFecha(e.target.value)} />
              </label>
              <label className="field">
                <span>Expreso</span>
                <select className="control" value={expresoId} onChange={(e) => setExpresoId(e.target.value)}>
                  <option value="">—</option>
                  {expresos.filter((x) => x.activo || x.id === expresoId).map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
                </select>
              </label>
            </div>
            <div className="grid-2">
              <CamposGuia valor={guia} onChange={setGuia} expreso={expresoNombre}
                pista={leyendoGuia ? '(leyendo la foto…)' : guiaLeida && guia === guiaLeida ? '(leído de la foto: revisalo)' : '(si ya la tenés)'} />
              <label className="field">
                <span>Bultos</span>
                <input className="control" type="number" min={0} max={999} value={bultos} onChange={(e) => setBultos(e.target.value)} />
              </label>
            </div>
            <label className="field">
              <span>Nota para el historial <span className="hint">(opcional)</span></span>
              <input className="control" value={nota} onChange={(e) => setNota(e.target.value)} />
            </label>
          </div>
        </details>
      )}

      {a === 'despachado' && !uno && (
        <>
          <label className="field">
            <span>Fecha de despacho</span>
            <input className="control" type="date" value={fecha} max={hoyISO()} onChange={(e) => setFecha(e.target.value)} />
          </label>
          <p className="muted small" style={{ margin: 0 }}>La guía de cada uno se carga después, desde el pedido.</p>
        </>
      )}

      {a === 'entregado' && (
        <label className="field">
          <span>Fecha de entrega</span>
          <input className="control" type="date" value={fecha} max={hoyISO()} onChange={(e) => setFecha(e.target.value)} />
        </label>
      )}

      {a === 'incidencia' && (
        <>
          <div className="field">
            <span>¿Qué pasó?</span>
            <div className="opciones">
              {(Object.keys(MOTIVOS_INCIDENCIA) as MotivoIncidencia[]).map((m) => (
                <button key={m} type="button" className="opcion" aria-pressed={motivoI === m} onClick={() => setMotivoI(m)}>
                  <span><b>{MOTIVOS_INCIDENCIA[m].label}</b></span>
                </button>
              ))}
            </div>
          </div>
          <label className="field">
            <span>Detalle</span>
            <input className="control" value={detalle} onChange={(e) => setDetalle(e.target.value)} />
          </label>
        </>
      )}

      {a === 'cancelado' && <div className="aviso warn">El pedido sale de las listas en curso. Queda en el historial y un admin lo puede reabrir.</div>}

      {adjuntoVisible && (!despachoSimple || !guiaRequerida) && adjuntoUI(false)}

      {!despachoSimple && (
        <label className="field">
          <span>{a === 'cancelado' ? 'Motivo' : 'Nota para el historial'} <span className="hint">(opcional)</span></span>
          <input className="control" value={nota} onChange={(e) => setNota(e.target.value)} />
        </label>
      )}

      {faltaComprobante && (
        <div className="aviso warn falta-comprobante" role="alert">
          <span>{!uno
            ? (a === 'despachado' ? `${loteSinGuia} de ${pedidos.length} pedidos van sin guía. Cargala después desde cada pedido.` : `${loteSinComprobante} de ${pedidos.length} pedidos no tienen remito firmado ni guía.`)
            : a === 'despachado' ? 'Falta la guía: sacale foto o cargá el número en «Más datos».' : 'Falta el remito firmado: sacale foto o adjuntalo.'}</span>
          <button type="button" className="btn btn-sm" disabled={guardando} onClick={() => void confirmar(true)}>
            {a === 'despachado' ? (uno ? 'Despachar sin guía' : 'Despachar igual') : (uno ? 'Marcar entregado sin remito' : 'Marcar entregados igual')}
          </button>
        </div>
      )}
      {error && <div className="aviso err">{error}</div>}
    </Modal>
  )
}
