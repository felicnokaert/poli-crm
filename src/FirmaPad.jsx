import { useEffect, useRef, useState } from "react";

// Firma con el dedo: devuelve un PNG chico (data URL). La usan la ropa de trabajo (RRHH) y los recibos de sueldo.
export function FirmaPad({ value, onChange }) {
  const canvas = useRef(null);
  const drawing = useRef(false);
  const [vacia, setVacia] = useState(!value);
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.lineWidth = 2.2; ctx.lineCap = "round"; ctx.strokeStyle = "#111";
  }, []);
  const pos = (e) => { const r = canvas.current.getBoundingClientRect(); return [(e.clientX - r.left) * (canvas.current.width / r.width), (e.clientY - r.top) * (canvas.current.height / r.height)]; };
  const start = (e) => { const ctx = canvas.current?.getContext("2d"); if (!ctx) return; drawing.current = true; canvas.current.setPointerCapture?.(e.pointerId); const [x, y] = pos(e); ctx.beginPath(); ctx.moveTo(x, y); };
  const move = (e) => { if (!drawing.current) return; const ctx = canvas.current.getContext("2d"); const [x, y] = pos(e); ctx.lineTo(x, y); ctx.stroke(); setVacia(false); };
  const end = () => { if (!drawing.current) return; drawing.current = false; try { onChange(canvas.current.toDataURL("image/png")); } catch { /* sin canvas */ } };
  const limpiar = () => { const ctx = canvas.current?.getContext("2d"); if (ctx) ctx.clearRect(0, 0, canvas.current.width, canvas.current.height); setVacia(true); onChange(""); };
  return (
    <div className="rrhh-firma">
      <canvas ref={canvas} width="480" height="160" onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerLeave={end} aria-label="Espacio para firmar" role="img" />
      <button type="button" className="ghost" onClick={limpiar} disabled={vacia}>Borrar firma</button>
    </div>
  );
}
