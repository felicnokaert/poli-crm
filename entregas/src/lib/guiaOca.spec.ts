import { describe, expect, it } from 'vitest'
import { avisoLargoGuia } from './mensajes'

describe('largo de la guía de OCA', () => {
  it('avisa si no tiene 20 números, sin frenar', () => {
    expect(avisoLargoGuia('OCA', '61775000000010113011')).toBeNull()
    expect(avisoLargoGuia('OCA', '6177500000001009907')).toMatch(/20 números y esta tiene 19/)
    expect(avisoLargoGuia('OCA', '')).toBeNull()
  })
  it('no avisa con otros expresos', () => {
    expect(avisoLargoGuia('Via Cargo', '999040219260')).toBeNull()
    expect(avisoLargoGuia(undefined, '123')).toBeNull()
  })
})
