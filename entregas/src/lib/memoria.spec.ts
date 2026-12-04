import { describe, expect, it } from 'vitest'
import { PEDIDO_VACIO } from './leerRemito'
import { autocompletar, claveDireccion, claveNombre, claveTelefono, expresoDelCliente, filtroMemoria, memoriaDesdeFilas, memoriaDesdePedidos, textoFicha, usarDireccion, type FilaMemoria } from './memoria'

// Los mismos ejemplos que se probaron contra las funciones memoria_* de la base (4/12).
describe('claves (iguales a las de la base)', () => {
  it('nombre sin forma societaria y en cualquier orden', () => {
    expect(claveNombre('ACME S.R.L.')).toBe('acme')
    expect(claveNombre('Arraras Alba Fernanda S.A.')).toBe('alba arraras fernanda')
    expect(claveNombre('MAS TIN S.A.C.I.F.')).toBe('mas tin')
    expect(claveNombre('Pérez y Hnos. de la Ñandú')).toBe('nandu perez')
  })
  it('teléfono: +54 9 11 y 011 son el mismo', () => {
    expect(claveTelefono('+54 9 11 5262-7555')).toBe('1152627555')
    expect(claveTelefono('011 5262-7555')).toBe('1152627555')
    expect(claveTelefono('1234')).toBe('')
  })
  it('dirección: Av./Avenida y puntos de miles dan igual', () => {
    expect(claveDireccion('Av. Mitre 1.234', 'Quilmes')).toBe('av mitre 1234|quilmes')
    expect(claveDireccion('Avenida Mitre 1234', 'QUILMES')).toBe('av mitre 1234|quilmes')
    expect(claveDireccion('', 'x')).toBe('')
  })
  it('filtro por CUIT y nombre', () => {
    expect(filtroMemoria('30-71234567-8', 'Acme SRL')).toBe('entity_key.eq.cuit:30712345678,name_key.eq."acme"')
    expect(filtroMemoria(null, '')).toBe('')
  })
})

const fila = (o: Partial<FilaMemoria>): FilaMemoria => ({ kind: 'direccion', value_key: 'k', value: {}, uses: 1, last_used: '2026-12-01T10:00:00Z', removed_at: null, ...o })

describe('memoria', () => {
  it('lo último primero, sin lo borrado y sin repetir lo guardado por CUIT y por nombre', () => {
    const m = memoriaDesdeFilas([
      fila({ value_key: 'a|q', value: { direccion: 'A 1', localidad: 'Q' }, last_used: '2026-11-01T00:00:00Z' }),
      fila({ value_key: 'b|q', value: { direccion: 'B 2', localidad: 'Q' }, last_used: '2026-12-02T00:00:00Z' }),
      fila({ value_key: 'a|q', value: { direccion: 'A 1', localidad: 'Q', cp: '1878' }, last_used: '2026-10-01T00:00:00Z' }),
      fila({ value_key: 'c|q', value: { direccion: 'C 3' }, removed_at: '2026-12-03T00:00:00Z' }),
    ])
    expect(m.direcciones.map((d) => d.valor.direccion)).toEqual(['B 2', 'A 1'])
    expect(m.direcciones[1].usos).toBe(2)
    expect(m.direcciones[1].valor.cp).toBe('1878')
  })

  it('autocompleta solo lo vacío, con el último expreso activo', () => {
    const m = memoriaDesdeFilas([
      fila({ value_key: 'av mitre 1234|quilmes', value: { direccion: 'Av. Mitre 1234', localidad: 'Quilmes', provincia: 'Buenos Aires' } }),
      fila({ kind: 'expreso', value_key: 'id:viejo', value: { expreso_id: 'viejo', nombre: 'Inactivo' }, last_used: '2026-12-03T00:00:00Z' }),
      fila({ kind: 'expreso', value_key: 'id:oca', value: { expreso_id: 'oca', nombre: 'OCA' } }),
      fila({ kind: 'telefono', value_key: '1152627555', value: { telefono: '11 5262-7555' } }),
    ])
    const vacio = autocompletar({ ...PEDIDO_VACIO, cliente: 'Acme' }, m, new Set(['oca']))
    expect(vacio.cambio).toMatchObject({ direccion: 'Av. Mitre 1234', localidad: 'Quilmes', expreso_id: 'oca', telefono: '11 5262-7555' })
    expect(vacio.completado).toEqual(['dirección', 'expreso', 'teléfono'])
    const lleno = autocompletar({ ...PEDIDO_VACIO, cliente: 'Acme', direccion: 'Otra 5', expreso_id: 'x', telefono: '1' }, m, new Set(['oca']))
    expect(lleno.completado).toEqual([])
    expect(usarDireccion(m.direcciones[0])).toEqual({ direccion: 'Av. Mitre 1234', localidad: 'Quilmes', provincia: 'Buenos Aires', cp: null })
  })

  it('sin la tabla: sale de los últimos pedidos (sin cancelados ni «Otro»)', () => {
    const m = memoriaDesdePedidos([
      { codigo: 3, created_at: '2026-12-02T00:00:00Z', direccion: 'Calle 1 10', localidad: 'MdP', telefono: '0223 155-123456', expreso_id: 'otro', estado: 'impreso' },
      { codigo: 2, created_at: '2026-11-02T00:00:00Z', direccion: 'Calle 1 10', localidad: 'MdP', expreso_id: 'oca', estado: 'entregado' },
      { codigo: 1, created_at: '2026-10-02T00:00:00Z', direccion: 'Ruta 9 km 4', localidad: 'X', estado: 'cancelado' },
    ], (id) => ({ otro: 'Otro', oca: 'OCA' } as Record<string, string>)[id])
    expect(m.desdePedidos).toBe(true)
    expect(m.direcciones).toHaveLength(1)
    expect(m.direcciones[0].usos).toBe(2)
    expect(m.expresos.map((e) => e.valor.nombre)).toEqual(['OCA'])
    expect(m.telefonos).toHaveLength(1)
  })

  it('info del expreso: la propia del cliente y la general', () => {
    const m = memoriaDesdeFilas([fila({ kind: 'expreso', value_key: 'id:oca', value: { expreso_id: 'oca', nombre: 'OCA', sucursal: 'Barracas', nota: 'a su cuenta' } })])
    expect(expresoDelCliente(m, 'oca')?.valor.sucursal).toBe('Barracas')
    expect(expresoDelCliente(m, 'via')).toBeNull()
    expect(textoFicha({ expreso_id: 'oca', telefono: '0800', contacto: '', mail: '', web: '', horario: '8 a 17', sucursales: [{ nombre: 'Centro', direccion: 'Calle 2', horario: '', telefono: '' }], notas: '' }))
      .toEqual(['Horario: 8 a 17', 'Tel.: 0800', 'Sucursal: Centro · Calle 2'])
  })
})
