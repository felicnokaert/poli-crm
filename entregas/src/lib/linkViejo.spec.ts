import { describe, expect, it } from 'vitest'
import { DESTINO_POLIPLAST_APP, GUIA_POLIPLAST_APP, destinoPara, esLinkViejo } from './linkViejo'

function ventana(url: string, { iframe = false }: { iframe?: boolean } = {}): Window {
  const u = new URL(url)
  const win: Record<string, unknown> = { location: { search: u.search, hash: u.hash, pathname: u.pathname } }
  win.self = win
  win.top = iframe ? {} : win
  return win as unknown as Window
}

describe('link viejo de Poli-Entregas', () => {
  it('la app suelta, sin parámetros, es el link viejo', () => {
    expect(esLinkViejo(ventana('https://poli-entregas.vercel.app/'), 'production')).toBe(true)
    expect(esLinkViejo(ventana('https://poli-entregas.vercel.app/#/pedidos'), 'production')).toBe(true)
  })
  it('incrustada en el CRM, en conteo o en Poliplast App no cambia', () => {
    expect(esLinkViejo(ventana('https://poli-entregas.vercel.app/?embed=1', { iframe: true }), 'production')).toBe(false)
    expect(esLinkViejo(ventana('https://poli-entregas.vercel.app/?embed=1'), 'production')).toBe(false)
    expect(esLinkViejo(ventana('https://poli-entregas.vercel.app/?embed=app#/pantalla'), 'production')).toBe(false)
    expect(esLinkViejo(ventana('https://poli-entregas.vercel.app/?embed=app&marco=poliplast', { iframe: true }), 'production')).toBe(false)
    expect(esLinkViejo(ventana('https://poli-entregas.vercel.app/', { iframe: true }), 'production')).toBe(false)
  })
  it('la versión de conteo y la maqueta nunca redirigen', () => {
    expect(esLinkViejo(ventana('https://x.netlify.app/'), 'conteo')).toBe(false)
    expect(esLinkViejo(ventana('http://localhost:5180/'), 'maqueta')).toBe(false)
  })
  it('salida de emergencia y links de Supabase', () => {
    expect(esLinkViejo(ventana('https://poli-entregas.vercel.app/?vieja=1'), 'production')).toBe(false)
    expect(esLinkViejo(ventana('https://poli-entregas.vercel.app/#access_token=abc&type=recovery'), 'production')).toBe(false)
  })
  it('lleva a la app o a la guía', () => {
    expect(destinoPara(ventana('https://poli-entregas.vercel.app/#/pedidos'))).toBe(DESTINO_POLIPLAST_APP)
    expect(destinoPara(ventana('https://poli-entregas.vercel.app/guia/'))).toBe(GUIA_POLIPLAST_APP)
    expect(destinoPara(ventana('https://poli-entregas.vercel.app/#/guia'))).toBe(GUIA_POLIPLAST_APP)
  })
})
