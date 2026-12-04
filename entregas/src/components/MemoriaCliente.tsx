// Memoria del cliente al cargar un remito (4/12): lo que se completó solo y las otras direcciones, expresos y
// teléfonos que ya usó, para elegir con un toque. Se borra lo que no va desde la ficha del cliente en el CRM.
import { BookmarkCheck, Truck } from 'lucide-react'
import type { Expreso } from '../lib/types'
import { expresoDelCliente, textoDireccion, textoFicha, type DatoMemoria, type FichaExpreso, type MemoriaCliente as Memoria } from '../lib/memoria'

export function MemoriaCliente({ memoria, completado, expresos, direccionActual, expresoActual, telefonoActual, onDireccion, onExpreso, onTelefono }: {
  memoria: Memoria
  completado: string[]
  expresos: Expreso[]
  direccionActual: string
  expresoActual: string | null
  telefonoActual: string
  onDireccion: (d: DatoMemoria) => void
  onExpreso: (id: string) => void
  onTelefono: (tel: string) => void
}) {
  const activos = new Set(expresos.filter((e) => e.activo).map((e) => e.id))
  const dirs = memoria.direcciones.slice(0, 4)
  const exps = memoria.expresos.filter((e) => e.valor.expreso_id && activos.has(e.valor.expreso_id)).slice(0, 4)
  const tels = memoria.telefonos.slice(0, 3)
  return (
    <div className="memoria-cliente" aria-label="Lo que ya usó este cliente">
      <div className="memoria-head">
        <BookmarkCheck size={16} />
        <b>Ya usó este cliente</b>
        {completado.length ? <span className="muted small">Se completó solo: {completado.join(', ')}.</span> : null}
      </div>
      {dirs.length ? (
        <div className="memoria-fila">
          <span className="muted small">Dirección</span>
          <div className="memoria-opciones">
            {dirs.map((d) => (
              <button key={d.clave} type="button" className="chip-btn" aria-pressed={(direccionActual || '').trim() === (d.valor.direccion || '').trim()} onClick={() => onDireccion(d)}>{textoDireccion(d)}</button>
            ))}
          </div>
        </div>
      ) : null}
      {exps.length ? (
        <div className="memoria-fila">
          <span className="muted small">Expreso</span>
          <div className="memoria-opciones">
            {exps.map((e) => (
              <button key={e.clave} type="button" className="chip-btn" aria-pressed={expresoActual === e.valor.expreso_id} onClick={() => onExpreso(e.valor.expreso_id)}>
                <Truck size={13} /> {e.valor.nombre}{e.valor.sucursal ? ` · ${e.valor.sucursal}` : ''}{e.usos > 1 ? <span className="cnt">{e.usos}×</span> : null}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {tels.length ? (
        <div className="memoria-fila">
          <span className="muted small">Teléfono</span>
          <div className="memoria-opciones">
            {tels.map((t) => (
              <button key={t.clave} type="button" className="chip-btn" aria-pressed={(telefonoActual || '').trim() === (t.valor.telefono || '').trim()} onClick={() => onTelefono(t.valor.telefono)}>{t.valor.telefono}</button>
            ))}
          </div>
        </div>
      ) : null}
      {memoria.desdePedidos ? <span className="muted small">Sale de sus últimos pedidos.</span> : null}
    </div>
  )
}

/** Info del expreso elegido: la general (Ajustes → Expresos) y la propia de este cliente (sucursal, horario, nota). */
export function InfoExpreso({ ficha, memoria, expresoId }: { ficha: FichaExpreso | null | undefined; memoria: Memoria | null; expresoId: string | null }) {
  const general = textoFicha(ficha)
  const propio = expresoDelCliente(memoria, expresoId)
  const p = propio?.valor ?? {}
  const delCliente = [p.sucursal ? `Sucursal: ${p.sucursal}` : '', p.horario ? `Horario: ${p.horario}` : '', p.telefono ? `Tel.: ${p.telefono}` : '', p.nota ?? ''].filter(Boolean)
  if (!general.length && !delCliente.length) return null
  return (
    <div className="info-expreso small">
      {delCliente.length ? <div><b>Para este cliente:</b> {delCliente.join(' · ')}</div> : null}
      {general.length ? <div><b>Del expreso:</b> {general.join(' · ')}</div> : null}
    </div>
  )
}
