import { describe, expect, it } from 'vitest'
import { contarTrabados, diasHabilesSinFeriados } from './trabados'

const AHORA = new Date('2026-12-04T18:00:00Z') // viernes 4/12, 15 h de Argentina

describe('pedidos trabados', () => {
  it('cuenta días hábiles sin fines de semana ni feriados', () => {
    expect(diasHabilesSinFeriados('2026-11-27', '2026-12-04')).toBe(5)
    expect(diasHabilesSinFeriados('2026-12-04', '2026-12-11')).toBe(4) // 8/12 feriado
  })
  it('impreso > 3 y despachado > 5 días hábiles', () => {
    const c = contarTrabados([
      { estado: 'impreso', estado_desde: '2026-11-27T15:00:00Z', fecha_despacho: null },
      { estado: 'impreso', estado_desde: '2026-12-01T15:00:00Z', fecha_despacho: null },
      { estado: 'despachado', estado_desde: '2026-12-03T15:00:00Z', fecha_despacho: '2026-11-25' },
      { estado: 'despachado', estado_desde: '2026-12-01T15:00:00Z', fecha_despacho: '2026-11-30' },
      { estado: 'entregado', estado_desde: '2026-11-01T15:00:00Z', fecha_despacho: '2026-10-30' },
    ], AHORA)
    expect(c).toEqual({ impresos: 1, despachados: 1, total: 2 })
  })
})
