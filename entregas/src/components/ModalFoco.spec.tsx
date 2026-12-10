// 10/12 (Braian, Android): al refrescarse los datos, la ventana volvía a poner el foco y le cerraba el teclado mientras escribía.
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Modal } from './ui'

function Ventana({ n }: { n: number }) {
  return (
    <Modal titulo="Prueba" onClose={() => void n} enfocarCampo={false}>
      <input id="nombre" />
      <input id="dni" />
    </Modal>
  )
}

describe('Modal', () => {
  it('no le saca el foco al campo cuando la pantalla se vuelve a dibujar', () => {
    const { rerender } = render(<Ventana n={1} />)
    expect(document.activeElement?.classList.contains('modal')).toBe(true)
    const dni = document.getElementById('dni') as HTMLInputElement
    dni.focus()
    rerender(<Ventana n={2} />)
    rerender(<Ventana n={3} />)
    expect(document.activeElement).toBe(dni)
  })
})
