import { beforeEach, describe, expect, it } from 'vitest'
import { depositoRecordado, recordarDeposito, recordarVendedor, vendedorRecordado } from './recordarFiltros'

describe('Pedidos recuerda vendedor y depósito por persona (Brenda, 2/12)', () => {
  beforeEach(() => localStorage.clear())
  it('sin elegir nunca: null (se usa el de siempre)', () => {
    expect(vendedorRecordado('brenda')).toBeNull()
    expect(depositoRecordado('brenda')).toBe('')
  })
  it('«Todos los vendedores» queda así; un vendedor elegido también', () => {
    recordarVendedor('brenda', '')
    expect(vendedorRecordado('brenda')).toBe('')
    recordarVendedor('brenda', 'luco')
    expect(vendedorRecordado('brenda')).toBe('luco')
    expect(vendedorRecordado('otra')).toBeNull()
    expect(vendedorRecordado('brenda', () => false)).toBeNull()
  })
  it('depósito por persona, con lo del equipo como respaldo', () => {
    localStorage.setItem('entregas-filtro-deposito', 'mdp')
    expect(depositoRecordado('brenda')).toBe('mdp')
    recordarDeposito('brenda', '')
    expect(depositoRecordado('brenda')).toBe('')
    recordarDeposito('yuliani', 'vd')
    expect(depositoRecordado('yuliani')).toBe('vd')
    expect(depositoRecordado('brenda')).toBe('')
  })
})
