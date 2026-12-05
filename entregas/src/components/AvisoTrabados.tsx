import { AlertCircle } from 'lucide-react'
import { useMemo } from 'react'
import { contarTrabados, LIMITE_DESPACHADO, LIMITE_IMPRESO } from '../lib/trabados'
import type { Pedido } from '../lib/types'

/** Aviso corto con los pedidos trabados (5/12). No se muestra si no hay ninguno. */
export function AvisoTrabados({ pedidos, href = '#/pedidos?vista=atencion' }: { pedidos: Pedido[]; href?: string }) {
  const t = useMemo(() => contarTrabados(pedidos), [pedidos])
  if (!t.total) return null
  const partes = [
    t.impresos ? `${t.impresos} impreso${t.impresos === 1 ? '' : 's'} hace más de ${LIMITE_IMPRESO} días hábiles sin salir` : '',
    t.despachados ? `${t.despachados} despachado${t.despachados === 1 ? '' : 's'} hace más de ${LIMITE_DESPACHADO} días hábiles sin entregar` : '',
  ].filter(Boolean)
  return (
    <div className="aviso warn" role="status" style={{ marginBottom: 12 }}>
      <AlertCircle size={16} />
      <div>
        <b>{t.total} pedido{t.total === 1 ? '' : 's'} trabado{t.total === 1 ? '' : 's'}:</b> {partes.join(' · ')}. <a href={href}>Ver cuáles</a>
      </div>
    </div>
  )
}
