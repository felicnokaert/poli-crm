import { describe, expect, it } from 'vitest'
import { operarioPorDefecto } from './despachoOperario'

const OPS = ['Marcos', 'Neyen', 'Jeremías', 'Facundo', 'Juan', 'Braian', 'Diego', 'Felipe']
describe('operario por defecto al despachar', () => {
  it('usa el del dispositivo si está en la lista', () => expect(operarioPorDefecto(OPS, 'jeremias', 'Felipe Cnokaert')).toBe('Jeremías'))
  it('si no, la persona logueada por su primer nombre', () => expect(operarioPorDefecto(OPS, null, 'Diego Cnokaert')).toBe('Diego'))
  it('si no coincide nadie, queda para elegir', () => expect(operarioPorDefecto(OPS, null, 'Brenda')).toBe(''))
})
