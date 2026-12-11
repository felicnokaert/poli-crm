// 11/12 (Felipe: «arrastrar y soltar fotos y PDF en todos lados donde se carga algo, como en Por revisar de Cobros»).
// Envoltorio que acepta archivos soltados (desde una carpeta o WhatsApp Web) y pegados con Ctrl+V. Mismo estilo que la
// bandeja de Cobros (.recibos-soltar). En el celular no hay arrastre: queda el botón de siempre.
import { useState } from "react";

const ACCEPT = /^(application\/pdf|image\/)/;

/** Archivos de un evento de soltar o pegar, solo PDF e imágenes. */
export function filesFrom(event) {
  const list = event?.dataTransfer?.files || event?.clipboardData?.files || [];
  return [...list].filter((file) => ACCEPT.test(file.type || "") || /\.(pdf|jpe?g|png|webp|heic)$/i.test(file.name || ""));
}

export default function FileDrop({ onFiles, disabled = false, className = "", children, label = "Soltalo acá para subirlo" }) {
  const [over, setOver] = useState(false);
  const [notice, setNotice] = useState("");
  const take = (event) => {
    const files = filesFrom(event);
    if (!files.length) { if ((event?.dataTransfer?.files || event?.clipboardData?.files || []).length) setNotice("Solo se aceptan PDF o fotos."); return; }
    event.preventDefault();
    setNotice("");
    if (!disabled) onFiles(files);
  };
  return (
    <div
      className={`recibos-soltar file-drop${over ? " is-over" : ""}${className ? ` ${className}` : ""}`}
      onDragOver={(event) => { if ([...(event.dataTransfer?.types || [])].includes("Files")) { event.preventDefault(); setOver(true); } }}
      onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOver(false); }}
      onDrop={(event) => { event.preventDefault(); setOver(false); take(event); }}
      onPaste={take}
    >
      {children}
      {over && <span className="recibos-soltar-cartel" aria-hidden="true">{label}</span>}
      {notice && <p className="small quote-warn" role="status">{notice}</p>}
    </div>
  );
}
