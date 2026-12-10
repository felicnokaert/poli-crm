import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import LinkViejo from './LinkViejo'

afterEach(() => { cleanup(); vi.useRealTimers() })

describe('cartel del link viejo', () => {
  it('muestra el botón y lleva sola a Poliplast App a los 5 s', () => {
    vi.useFakeTimers()
    const irA = vi.fn()
    render(<LinkViejo irA={irA} />)
    expect(screen.getByRole('heading', { name: /Entregas ahora está en Poliplast App/ })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ir a Poliplast App' })).toHaveAttribute('href', 'https://app.grupopoliplast.com.ar/')
    for (let i = 0; i < 5; i++) act(() => { vi.advanceTimersByTime(1000) })
    expect(irA).toHaveBeenCalledWith('https://app.grupopoliplast.com.ar/')
  })
  it('«Esperar» frena la redirección', () => {
    vi.useFakeTimers()
    const irA = vi.fn()
    render(<LinkViejo irA={irA} />)
    act(() => { screen.getByRole('button', { name: 'Esperar' }).click() })
    act(() => { vi.advanceTimersByTime(10000) })
    expect(irA).not.toHaveBeenCalled()
  })
})
