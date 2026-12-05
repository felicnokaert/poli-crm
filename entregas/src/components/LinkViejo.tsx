import { useEffect, useState } from 'react'
import { DESTINO_POLIPLAST_APP, GUIA_POLIPLAST_APP, SEGUNDOS_REDIRECCION, destinoPara } from '../lib/linkViejo'

/** Cartel de pantalla completa para el link viejo de Poli-Entregas: lleva a Poliplast App (sola a los 5 s). */
export default function LinkViejo({ segundos = SEGUNDOS_REDIRECCION, irA = (url: string) => window.location.replace(url) }: { segundos?: number; irA?: (url: string) => void }) {
  const destino = destinoPara()
  const [quedan, setQuedan] = useState(segundos)
  const [frenado, setFrenado] = useState(false)

  useEffect(() => {
    if (frenado) return
    if (quedan <= 0) { irA(destino); return }
    const t = window.setTimeout(() => setQuedan((n) => n - 1), 1000)
    return () => window.clearTimeout(t)
  }, [quedan, frenado, destino, irA])

  return (
    <main className="link-viejo" role="main">
      <div className="link-viejo-card">
        <img src={`${import.meta.env.BASE_URL}poliplast-isotipo-color.png`} alt="" width={56} height={56} />
        <h1>Entregas ahora está en Poliplast App</h1>
        <p>Este link ya no se usa. Entrá a Poliplast App con tu cuenta y abrí <strong>Menú → Depósito → Entregas</strong>: están los mismos pedidos y remitos.</p>
        <a className="link-viejo-btn" href={DESTINO_POLIPLAST_APP}>Ir a Poliplast App</a>
        <p className="link-viejo-chico" aria-live="polite">
          {frenado ? 'Te quedás en esta página.' : `Te llevamos solo en ${Math.max(quedan, 0)} s.`}
          {!frenado && <> <button type="button" className="link-viejo-link" onClick={() => setFrenado(true)}>Esperar</button></>}
        </p>
        <p className="link-viejo-chico"><a href={GUIA_POLIPLAST_APP}>Ver la guía de Entregas</a></p>
      </div>
    </main>
  )
}
