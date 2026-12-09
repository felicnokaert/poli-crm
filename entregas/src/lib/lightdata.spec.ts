import { describe, expect, it } from 'vitest'
import { COLUMNAS_LIGHTDATA, esLightData, faltantesFila, filaDePedido, generarXls, generarXlsx, pesoDe, sinSalir, tablaLightData } from './lightdata'
import type { Pedido } from './types'

const base = {
  id: 'p1', codigo: 7, n_remito: '0006-00012410', fecha_remito: '2026-12-09', cliente: 'AISLACIONES MAR Y SIERRA', cuit: null,
  direccion: 'Av. Colón 1234', localidad: 'Mar del Plata', provincia: 'Buenos Aires', cp: '7600', telefono: '+54 9 (223) 555-1234',
  contacto: 'Raúl', nota: 'interno', expreso_id: 'x', estado: 'impreso', bultos: 2, created_at: '2026-12-09T13:00:00Z',
  items: [{ cantidad: 3, codigo: '740t', descripcion: 'POLI-PLUS' }, { cantidad: 1, codigo: 'ISO', descripcion: 'ISO' }],
} as unknown as Pedido

describe('planilla LightData', () => {
  it('reconoce Full Pack y LightData', () => {
    expect(esLightData({ nombre: 'Full Pack' })).toBe(true)
    expect(esLightData({ nombre: 'FullPack' })).toBe(true)
    expect(esLightData({ nombre: 'LightData' })).toBe(true)
    expect(esLightData({ nombre: 'Via Cargo' })).toBe(false)
    expect(sinSalir({ estado: 'despachado' })).toBe(false)
    expect(sinSalir({ estado: 'impreso' })).toBe(true)
  })

  it('llena la fila sin inventar', () => {
    const f = filaDePedido(base, { '740T': 27000, ISO: 500 })
    expect(f.tracking).toBe('0006-00012410')
    expect(f.fecha).toBe('09/12/2026')
    expect(f.valor).toBe('')
    expect(f.peso).toBe('81.5')
    expect(f.telefono).toBe('5492235551234')
    expect(f.observaciones).toBe('Recibe: Raúl · 2 bultos')
    expect(f.cobrar).toBe('0')
    expect(f.inversa).toBe('')
    expect(faltantesFila(f)).toEqual([])
  })

  it('sin peso de algún producto, el peso queda vacío y en rojo', () => {
    expect(pesoDe(base, { '740T': 27000 })).toEqual({ kg: '', faltan: ['ISO'] })
    // envío y descuento no pesan
    const conEnvio = { ...base, items: [...base.items, { cantidad: 1, codigo: '1001-ENVIO', descripcion: 'Envío' }, { cantidad: 1, codigo: 'Descuento:', descripcion: '' }] } as Pedido
    expect(pesoDe(conEnvio, { '740T': 27000, ISO: 500 })).toEqual({ kg: '81.5', faltan: [] })
    const f = filaDePedido({ ...base, cp: null, telefono: null } as Pedido, {})
    expect(faltantesFila(f)).toEqual(expect.arrayContaining(['peso', 'cp', 'telefono']))
  })

  it('números como números y encabezados exactos', () => {
    const t = tablaLightData([{ ...filaDePedido(base, { '740T': 27000, ISO: 500 }), valor: '1.234,5' }])
    expect(t[0]).toEqual([...COLUMNAS_LIGHTDATA])
    expect(t[1][2]).toBe(1234.5)
    expect(t[1][3]).toBe(81.5)
    expect(t[1][10]).toBe(0)
  })

  it('genera un .xls OLE2 y un .xlsx ZIP', () => {
    const f = filaDePedido(base, { '740T': 27000, ISO: 500 })
    const xls = generarXls([f, { ...f, pedidoId: 'p2', destinatario: 'Ñandú & Cía <prueba>' }])
    expect([...xls.slice(0, 8)]).toEqual([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])
    expect(xls.length % 512).toBe(0)
    const xlsx = generarXlsx([f])
    expect([...xlsx.slice(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04])
  })
})
