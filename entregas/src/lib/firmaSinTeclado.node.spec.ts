// La firma del remito no tiene que abrir el teclado al abrirse (10/12, Braian en Samsung: el teclado tapaba el recuadro).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('Firma del remito', () => {
  it('no pone el cursor en un campo al abrir la ventana', () => {
    const src = readFileSync(join(__dirname, '..', 'components', 'FirmaRemito.tsx'), 'utf8')
    expect(src).toMatch(/<Modal titulo="Firma del remito" enfocarCampo=\{false\}/)
  })
})
