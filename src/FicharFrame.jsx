// 7/12 (Felipe: «que Expedición tenga el fichero de los usuarios en Depósito, para que no salgan a otra app»):
// Depósito → Fichar muestra ADENTRO de la app la misma pantalla de fichar que usa el equipo hoy (PIN + cara,
// entrada / almuerzo / salida). No se rehace ni se copia nada: PIN y rostros siguen en el fichero de siempre y Diego
// ve las fichadas en RRHH → Fichero igual que ahora. La página pide cámara y ubicación: el marco las habilita
// (allow) y vercel.json (Permissions-Policy y frame-src) deja ese origen y ningún otro.
import { useState } from "react";
import { ExternalLink, RefreshCw } from "lucide-react";

export const FICHAR_URL = "https://poliplast2026.github.io/fichero-berazategui/";
export const FICHAR_ORIGIN = new URL(FICHAR_URL).origin;

// 7/12 (Felipe: «que tenga el estilo de toda la app»): la página del fichero es de otro sitio; le pasamos por la dirección
// que está adentro de la app (`embed=poliplast`) y el tema claro u oscuro (`tema=`), para que se pinte como la app.
export function temaActual(doc = typeof document !== "undefined" ? document : null, win = typeof window !== "undefined" ? window : null) {
  const forced = doc?.documentElement?.getAttribute("data-theme");
  if (forced === "dark" || forced === "light") return forced;
  return win?.matchMedia?.("(prefers-color-scheme: dark)")?.matches ? "dark" : "light";
}
export function urlFichar(base = FICHAR_URL, tema = "light") {
  const url = new URL(base);
  url.searchParams.set("embed", "poliplast");
  url.searchParams.set("tema", tema === "dark" ? "dark" : "light");
  return url.toString();
}

export function FicharFrame({ url = FICHAR_URL }) {
  const [key, setKey] = useState(0);
  const src = urlFichar(url, temaActual());
  const [loaded, setLoaded] = useState(false);
  return (
    <section className="fichar-frame" aria-label="Fichar">
      <div className="fichar-frame-bar">
        <div>
          <p className="muted small">Fichá con tu PIN y la cámara. Si la cámara o la ubicación no andan, tocá «Volver a cargar» y aceptá el permiso.</p>
          {/* 7/12: adentro de la app el fichero guarda el registro aparte y puede pedir «registrate» aunque ya lo hayas hecho. */}
          <p className="form-notice small fichar-aviso"><b>¿Ya te registraste en el fichero?</b> No te registres de nuevo: tocá «Ya me registré antes, vincular este celular». Si te registrás dos veces, tus fichadas quedan partidas.</p>
        </div>
        <div className="fichar-frame-actions">
          <button type="button" className="secondary" onClick={() => { setLoaded(false); setKey((value) => value + 1); }}><RefreshCw size={15} /> Volver a cargar</button>
          <a className="ghost" href={url} target="_blank" rel="noreferrer"><ExternalLink size={15} /> Abrir aparte</a>
        </div>
      </div>
      {!loaded && <p className="muted fichar-frame-loading" role="status">Cargando el fichero…</p>}
      <iframe
        key={key}
        title="Fichero: entrada, almuerzo y salida"
        src={src}
        allow="camera; geolocation"
        referrerPolicy="no-referrer"
        // Puede usar sus scripts, guardar, mandar formularios y abrir avisos, pero NO cambiar la página de la app ni
        // abrir descargas solas (sin allow-top-navigation). Cámara y ubicación van por `allow`.
        sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox"
        onLoad={() => setLoaded(true)}
        className="fichar-frame-iframe"
      />
    </section>
  );
}
