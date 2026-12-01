// Enchufes que pone Poliplast App cuando dibuja Entregas adentro (nativo.tsx). En Poli-Entregas suelto no hay ninguno.
// 01/12 (Felipe): «Facturas pendientes de este cliente» dentro del pedido (lo arma src/PendientesDelCliente.jsx de la app).
import type { ReactNode } from 'react'
import type { Pedido } from './types'

export type ExtraPedido = (pedido: Pedido) => ReactNode
let extraPedido: ExtraPedido | null = null
export function usarExtraPedido(fn: ExtraPedido | null | undefined) { extraPedido = fn || null }
export function dibujarExtraPedido(pedido: Pedido): ReactNode { return extraPedido ? extraPedido(pedido) : null }
