// 7/12 (Felipe: «que Expedición tenga el fichero de los usuarios en Depósito, para que no salgan a otra app»):
// Depósito → Fichar muestra ADENTRO de la app la misma pantalla de fichar que usa el equipo hoy (PIN + cara,
// entrada / almuerzo / salida). No se rehace ni se copia nada: PIN y rostros siguen en el fichero de siempre y Diego
// ve las fichadas en RRHH → Fichero igual que ahora. La página pide cámara y ubicación: el marco las habilita
// (allow) y vercel.json (Permissions-Policy y frame-src) deja ese origen y ningún otro.
import { useState } from "react";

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
  const src = urlFichar(url, temaActual());
  const [loaded, setLoaded] = useState(false);
  return (
    <section className="fichar-frame" aria-label="Fichar">
      {/* 7/12 (Felipe: «Volver a cargar / Abrir aparte no debería aparecer más»): sin barra; solo el aviso de no registrarse dos veces. */}
      <p className="form-notice small fichar-aviso"><b>¿Ya te registraste en el fichero?</b> No te registres de nuevo: tocá «Ya me registré antes, vincular este celular». Si te registrás dos veces, tus fichadas quedan partidas.</p>
      {!loaded && <p className="muted fichar-frame-loading" role="status">Cargando el fichero…</p>}
      <iframe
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
