// 5/12 (lanzamiento): dentro de Poliplast App (pantalla nativa) la barra de impresión aparece solo si la app lo habilita.
import { act, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { crearDemoApi, EntregasNativa } from '../nativo'
import { usarImpresionEnApp } from './cliente'
import { setDeposito, setOperador } from './operador'

async function abrir(imprimir: boolean) {
  localStorage.clear()
  const demo = crearDemoApi()
  await demo.iniciarSesion('expedicion@grupopoliplast.com.ar', '')
  setOperador('Marcos')
  setDeposito('Villa Domínico')
  window.history.replaceState(null, '', '#/expedicion')
  const vista = render(<EntregasNativa cliente={null} apiPrueba={demo} imprimir={imprimir} />)
  await act(async () => { await new Promise((ok) => setTimeout(ok, 500)) })
  await waitFor(() => { if (!screen.queryAllByText(/CONSTRUCTORA DEL SUR/).length) throw new Error('sin pedidos todavía') }, { timeout: 5000 })
  return vista
}

describe('Entregas nativa: imprimir remitos', () => {
  afterEach(() => usarImpresionEnApp(false))

  it('con imprimir (Expedición/Depósito/admin) muestra «Esta compu imprime sola»', async () => {
    const vista = await abrir(true)
    expect(screen.queryAllByText('Esta compu imprime sola los remitos nuevos').length).toBeGreaterThan(0)
    expect(screen.queryAllByText(/CONSTRUCTORA DEL SUR/).length).toBeGreaterThan(0)
    vista.unmount()
  }, 15_000)

  it('sin imprimir (comerciales) no la muestra', async () => {
    const vista = await abrir(false)
    expect(screen.queryAllByText('Esta compu imprime sola los remitos nuevos').length).toBe(0)
    expect(screen.queryAllByText(/CONSTRUCTORA DEL SUR/).length).toBeGreaterThan(0)
    vista.unmount()
  }, 15_000)
})
