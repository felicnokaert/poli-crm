import { describe, expect, it } from 'vitest'
import { armarRespuesta, ordenarMostrador, resumenRespuesta, veMostrador } from './mostrador'
import type { PedidoMostrador } from './types'

const base: PedidoMostrador = { id: '1', numero: 1, created_at: '2026-12-03T10:00:00Z', updated_at: '2026-12-03T10:00:00Z', vendedor: 'Ezequiel', cliente: 'X', deposito: 'Mar del Plata', estado: 'pendiente', linea: 'resinplast', nota: '', respuesta: null,
  lineas: [{ key: 'a', sku: 'R-11', name: 'Resina', unit: 'kg', quantity: 20 }, { key: 'b', sku: 'MEK', name: 'MEK', unit: 'lt', quantity: 1 }] }

describe('mostrador en el depósito', () => {
  it('lo ve expedición de Mar del Plata y los administradores', () => {
    expect(veMostrador('expedicion', 'Mar del Plata')).toBe(true)
    expect(veMostrador('expedicion', 'mar del plata')).toBe(true)
    expect(veMostrador('expedicion', 'Villa Domínico')).toBe(false)
    expect(veMostrador('vendedor', 'Mar del Plata')).toBe(false)
    expect(veMostrador('admin', null)).toBe(true)
  })
  it('arma la respuesta solo con lo que falta', () => {
    expect(armarRespuesta(base.lineas, {}).kind).toBe('ok')
    expect(armarRespuesta(base.lineas, { a: '20', b: '' }).kind).toBe('ok')
    expect(armarRespuesta(base.lineas, { a: '12,5'.replace(',', '.'), b: '1' }, ' entra el jueves ')).toEqual({ kind: 'faltantes', lines: [{ key: 'a', available: 12.5 }], nota: 'entra el jueves' })
    expect(armarRespuesta(base.lineas, { b: '0' }).lines).toEqual([{ key: 'b', available: 0 }])
  })
  it('ordena lo pendiente primero y resume la respuesta', () => {
    const resp: PedidoMostrador = { ...base, id: '2', estado: 'respondido', updated_at: '2026-12-03T12:00:00Z', respuesta: { kind: 'faltantes', lines: [{ key: 'a', available: 12 }], nota: '', by: 'Braian', at: '' } }
    expect(ordenarMostrador([resp, base]).map((p) => p.id)).toEqual(['1', '2'])
    expect(resumenRespuesta(resp)).toBe('Faltantes · Braian: Resina: hay 12 de 20')
    expect(resumenRespuesta(base)).toBe('')
  })
})
