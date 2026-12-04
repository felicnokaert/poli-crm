import { describe, expect, it } from 'vitest'
import { cargarFeriados, esFeriado, FERIADOS } from './feriados'

const resp = (ok: boolean, body: unknown) => (async () => ({ ok, status: ok ? 200 : 500, json: async () => body })) as unknown as typeof fetch

describe('feriados del servidor', () => {
  it('usa la lista del servidor y saca los puentes y el medio día', async () => {
    const lista = await cargarFeriados(2031, resp(true, { holidays: [
      { fecha: '2031-01-01', tipo: 'inamovible' }, { fecha: '2031-03-23', tipo: 'puente' },
      { fecha: '2031-07-03', tipo: 'empresa' }, { fecha: '2031-07-04', tipo: 'empresa-medio-dia' },
    ] }))
    expect(lista).toEqual(['2031-01-01', '2031-07-03'])
    expect(esFeriado('2031-07-03', lista)).toBe(true)
  })
  it('si el servidor no responde, usa el respaldo a mano', async () => {
    expect(await cargarFeriados(2026, resp(false, {}))).toEqual(FERIADOS)
  })
})
