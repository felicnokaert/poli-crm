import { describe, expect, it } from 'vitest'
import { armarEtq, limite } from './etiquetasTablero'

const ahora = new Date('2026-11-25T10:00:00').getTime()
const iso = (h: number) => new Date(ahora + h * 3600000).toISOString()

describe('etiquetas del tablero', () => {
  it('saca lo ya escaneado, Full y cancelados; ordena por hora límite', () => {
    const d = armarEtq([
      { id: '1', dispatch_by: iso(5) }, { id: '2', dispatch_by: iso(-1) }, { id: '3', dispatch_by: iso(1) },
      { id: '4', full: true }, { id: '5', cancelled: true }, { id: '6', dispatch_by: iso(2.5) },
    ], [{ envio: '6', creado: new Date(ahora - 3600000).toISOString() }, { envio: '99', creado: new Date(ahora - 30 * 3600000).toISOString() }], ahora)
    expect(d.pendientes.map((s) => s.id)).toEqual(['2', '3', '1'])
    expect(d.vencidas).toBe(1)
    expect(d.urgentes).toBe(1)
    expect(d.escaneadasHoy).toBe(1) // el de ayer no cuenta
  })
  it('sin fecha límite va al final', () => {
    expect(armarEtq([{ id: 'a' }, { id: 'b', dispatch_by: iso(3) }], [], ahora).pendientes.map((s) => s.id)).toEqual(['b', 'a'])
    expect(limite(null, ahora)).toBeNull()
  })
  it('por depósito: Mar del Plata no lista las etiquetas de ML (las despacha Villa Domínico)', () => {
    const envios = [{ id: '1', account: 'POLIPLAST SRL', dispatch_by: iso(3) }, { id: '2', account: 'FOAMFACTORY', dispatch_by: iso(4) }]
    const esc = [{ envio: '9', creado: new Date(ahora - 3600000).toISOString(), deposito: 'Villa Domínico' }, { envio: '8', creado: new Date(ahora - 3600000).toISOString(), deposito: 'Mar del Plata' }]
    const mdq = armarEtq(envios, esc, ahora, 'Mar del Plata')
    expect(mdq.pendientes).toEqual([])
    expect(mdq.despachaOtro).toBe('Villa Domínico')
    expect(mdq.escaneadasHoy).toBe(1)
    const vd = armarEtq(envios, esc, ahora, 'Villa Dominico')
    expect(vd.pendientes.map((s) => s.id)).toEqual(['1', '2'])
    expect(vd.despachaOtro).toBeUndefined()
    expect(vd.escaneadasHoy).toBe(1)
    expect(armarEtq(envios, esc, ahora).pendientes.length).toBe(2) // sin depósito (o «todos»): todas
  })
})
