// 7/12 (Felipe: «que Expedición tenga el fichero de los usuarios en Depósito, para que no salgan a otra app»):
// Depósito → Fichar muestra ADENTRO de la app la misma pantalla de fichar que usa el equipo hoy (PIN + cara,
// entrada / almuerzo / salida). No se rehace ni se copia nada: PIN y rostros siguen en el fichero de siempre y Diego
// ve las fichadas en RRHH → Fichero igual que ahora. La página pide cámara y ubicación: el marco las habilita
// (allow) y vercel.json (Permissions-Policy y frame-src) deja ese origen y ningún otro.
import { useState } from "react";
import { ExternalLink, RefreshCw } from "lucide-react";

export const FICHAR_URL = "https://poliplast2026.github.io/fichero-berazategui/";
export const FICHAR_ORIGIN = new URL(FICHAR_URL).origin;

export function FicharFrame({ url = FICHAR_URL }) {
  const [key, setKey] = useState(0);
  const [loaded, setLoaded] = useState(false);
  return (
    <section className="fichar-frame" aria-label="Fichar">
      <div className="fichar-frame-bar">
        <p className="muted small">Fichá con tu PIN y la cámara. Si la cámara o la ubicación no andan, tocá «Volver a cargar» y aceptá el permiso.</p>
        <div className="fichar-frame-actions">
          <button type="button" className="secondary" onClick={() => { setLoaded(false); setKey((value) => value + 1); }}><RefreshCw size={15} /> Volver a cargar</button>
          <a className="ghost" href={url} target="_blank" rel="noreferrer"><ExternalLink size={15} /> Abrir aparte</a>
        </div>
      </div>
      {!loaded && <p className="muted fichar-frame-loading" role="status">Cargando el fichero…</p>}
      <iframe
        key={key}
        title="Fichero: entrada, almuerzo y salida"
        src={url}
        allow="camera; geolocation"
        referrerPolicy="no-referrer"
        onLoad={() => setLoaded(true)}
        className="fichar-frame-iframe"
      />
    </section>
  );
}
