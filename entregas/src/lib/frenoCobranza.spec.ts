import { describe, expect, it } from 'vitest'
import { buscarFreno, textoFreno, type FrenoCobranza } from './frenoCobranza'

const frenos: FrenoCobranza[] = [{ cliente: 'Acme S.A.', cuit: '30712345678', frenado_at: '2026-12-02T15:00:00Z', frenado_por: 'Brenda' }]

describe('freno de cobranza', () => {
  it('encuentra por CUIT con o sin guiones', () => {
    expect(buscarFreno(frenos, '30-71234567-8', 'otro nombre')?.cliente).toBe('Acme S.A.')
  })
  it('encuentra por nombre sin S.A. ni acentos', () => {
    expect(buscarFreno(frenos, null, 'ACME')?.cuit).toBe('30712345678')
  })
  it('no confunde clientes distintos', () => {
    expect(buscarFreno(frenos, '20111111112', 'Acme Norte')).toBeNull()
  })
  it('el aviso dice quién autoriza y no bloquea', () => {
    expect(textoFreno(frenos[0])).toMatch(/02\/12, Brenda/)
    expect(textoFreno(frenos[0])).toMatch(/comercial, gerencia o David/)
  })
  it('facturas de más de 30 días: dice cuántos días y quién autoriza', () => {
    const texto = textoFreno({ cliente: 'Beta SRL', cuit: null, frenado_at: '2026-12-05T10:00:00Z', frenado_por: null, motivo: 'vencida', dias: 42 })
    expect(texto).toMatch(/más de 30 días/)
    expect(texto).toMatch(/hace 42 días/)
    expect(texto).toMatch(/queda anotado quién/)
  })
})
