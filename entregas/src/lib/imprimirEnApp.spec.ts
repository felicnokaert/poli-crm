import { describe, expect, it } from 'vitest'
import { CON_IMPRIMIR, conImprimir, usarImpresionEnApp } from './cliente'

describe('imprimir dentro de Poliplast App', () => {
  it('fuera de conteo/maqueta solo imprime si la app lo habilita', () => {
    usarImpresionEnApp(false)
    expect(conImprimir()).toBe(CON_IMPRIMIR)
    usarImpresionEnApp(true)
    expect(conImprimir()).toBe(true)
    usarImpresionEnApp(false)
    expect(conImprimir()).toBe(CON_IMPRIMIR)
  })
})
