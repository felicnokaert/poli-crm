import { useRef, useState } from "react";
import { TIPOS_OBJETO, dentro, huella, objetoNuevo, sanear, nuevoId } from "./deposito3d-plano.mjs";

// 02/12 (Felipe vía orquestador: «como app de arquitecto / Sims»): el plano del depósito visto desde arriba. Se toca un
// rack para elegirlo, se arrastra para moverlo (de a 10 cm), se gira, se le cambian las medidas, se borra o se agregan
// racks y objetos. «Deshacer» y «Volver al plano original». Solo Jefe de depósito y Administrador (lo decide quien lo abre).
// El frente (la entrada) queda abajo, como en la vista 3D.
const CAMPOS = [["largo", "Largo (m)"], ["prof", "Profundidad (m)"], ["alto", "Alto (m)"], ["niveles", "Niveles"]];
const n2 = (v) => String(v).replace(".", ",");

export function EditorPlano({ plano: inicial, original, medidas, onGuardar, onSalir, guardando = false, aviso = "" }) {
  const [plano, setPlano] = useState(inicial);
  const [historia, setHistoria] = useState([]);
  const [sel, setSel] = useState("");
  const svg = useRef(null);
  const arrastre = useRef(null);
  const elegido = plano.objetos.find((o) => o.id === sel) || null;

  const cambiar = (siguiente, { guardarHistoria = true } = {}) => {
    if (guardarHistoria) setHistoria((h) => [...h.slice(-49), plano]);
    setPlano(siguiente);
  };
  const editarObjeto = (id, cambio) => cambiar({ ...plano, objetos: plano.objetos.map((o) => (o.id === id ? dentro(sanear({ ...o, ...cambio }), plano) : o)) });
  const deshacer = () => setHistoria((h) => { if (!h.length) return h; setPlano(h[h.length - 1]); return h.slice(0, -1); });

  const metros = (ev) => {
    const ctm = svg.current?.getScreenCTM?.();
    if (!ctm) return null;
    const pt = svg.current.createSVGPoint(); pt.x = ev.clientX; pt.y = ev.clientY;
    const p = pt.matrixTransform(ctm.inverse());
    return { x: p.x, z: p.y };
  };
  const bajar = (ev, o) => {
    ev.stopPropagation();
    setSel(o.id);
    const p = metros(ev);
    if (!p) return;
    ev.currentTarget.setPointerCapture?.(ev.pointerId);
    arrastre.current = { id: o.id, dx: p.x - o.x, dz: p.z - o.z, antes: plano, movio: false };
  };
  const mover = (ev) => {
    const a = arrastre.current;
    if (!a) return;
    const p = metros(ev);
    if (!p) return;
    const snap = (v) => Math.round(v * 10) / 10;
    a.movio = true;
    setPlano((actual) => ({ ...actual, objetos: actual.objetos.map((o) => (o.id === a.id ? dentro({ ...o, x: snap(p.x - a.dx), z: snap(p.z - a.dz) }, actual) : o)) }));
  };
  const soltar = () => {
    const a = arrastre.current;
    arrastre.current = null;
    if (a?.movio) setHistoria((h) => [...h.slice(-49), a.antes]);
  };
  const agregar = (tipo) => { const o = objetoNuevo(tipo, plano, medidas); cambiar({ ...plano, objetos: [...plano.objetos, o] }); setSel(o.id); };
  const duplicar = () => { if (!elegido) return; const o = dentro({ ...elegido, id: nuevoId(elegido.tipo), x: elegido.x + 1.5 }, plano); cambiar({ ...plano, objetos: [...plano.objetos, o] }); setSel(o.id); };
  const borrar = () => { if (!elegido) return; cambiar({ ...plano, objetos: plano.objetos.filter((o) => o.id !== elegido.id) }); setSel(""); };
  const volverOriginal = () => { if (window.confirm("¿Volver al plano original? Se pierden los cambios (todavía se puede «Deshacer»).")) { cambiar(original); setSel(""); } };
  const hayLosa = plano.objetos.some((o) => o.tipo === "losa");
  const hayEscalera = plano.objetos.some((o) => o.tipo === "escalera");

  return (
    <div className="d3-editor">
      <div className="d3-editor-barra" role="toolbar" aria-label="Editar el plano">
        <span className="small"><b>Agregar:</b></span>
        <button type="button" className="secondary" onClick={() => agregar("rack")}>+ Rack</button>
        <button type="button" className="secondary" onClick={() => agregar("estanteria")}>+ Estantería</button>
        <button type="button" className="secondary" onClick={() => agregar("otro")}>+ Otro</button>
        {!hayLosa ? <button type="button" className="secondary" onClick={() => agregar("losa")}>+ Losa</button> : null}
        {!hayEscalera ? <button type="button" className="secondary" onClick={() => agregar("escalera")}>+ Escalera</button> : null}
        <span className="d3-editor-sep" />
        <button type="button" className="secondary" disabled={!historia.length} onClick={deshacer}>↶ Deshacer</button>
        <button type="button" className="ghost" onClick={volverOriginal}>Volver al plano original</button>
      </div>
      <div className="d3-editor-cuerpo">
        <div className="d3-editor-lienzo">
          <svg ref={svg} viewBox={`-0.5 -0.5 ${plano.ancho + 1} ${plano.largo + 1}`} role="application" aria-label="Plano del depósito visto desde arriba (el frente abajo)" onPointerMove={mover} onPointerUp={soltar} onPointerCancel={soltar} onPointerDown={() => setSel("")}>
            <rect x="0" y="0" width={plano.ancho} height={plano.largo} className="d3-ed-galpon" />
            {Array.from({ length: Math.floor(plano.largo / 5) }, (_, i) => <line key={i} x1="0" x2={plano.ancho} y1={(i + 1) * 5} y2={(i + 1) * 5} className="d3-ed-grilla" />)}
            <text x={plano.ancho / 2} y={plano.largo + 0.4} className="d3-ed-frente" textAnchor="middle">FRENTE (entrada)</text>
            {plano.objetos.map((o) => {
              const h = huella(o);
              const t = TIPOS_OBJETO[o.tipo] || TIPOS_OBJETO.otro;
              return (
                <g key={o.id} className={`d3-ed-obj${o.id === sel ? " sel" : ""}`} onPointerDown={(ev) => bajar(ev, o)}>
                  <rect x={o.x - h.ancho / 2} y={o.z - h.largo / 2} width={h.ancho} height={h.largo} fill={t.color} fillOpacity={o.tipo === "losa" ? 0.35 : 0.8} />
                  <text x={o.x} y={o.z} textAnchor="middle" dominantBaseline="middle" className="d3-ed-txt">{o.zona || t.label.split(" ")[0]}</text>
                </g>
              );
            })}
          </svg>
        </div>
        <div className="d3-editor-panel">
          {!elegido ? <p className="muted small">Tocá un rack u objeto para elegirlo; arrastralo para moverlo. Galpón de {n2(plano.ancho)} × {n2(plano.largo)} m.</p> : (
            <>
              <p><b>{TIPOS_OBJETO[elegido.tipo]?.label || "Objeto"}</b> <span className="muted small">· centro a {n2(elegido.x)} m de la pared izquierda y {n2(Math.round((plano.largo - elegido.z) * 100) / 100)} m del frente</span></p>
              {elegido.tipo !== "escalera" && elegido.tipo !== "otro" ? <label>Zona (A, B, C…)<input value={elegido.zona || ""} maxLength={12} onChange={(e) => editarObjeto(elegido.id, { zona: e.target.value.toUpperCase() })} /></label> : null}
              <div className="d3-editor-campos">
                {CAMPOS.filter(([c]) => c !== "niveles" || elegido.tipo === "rack" || elegido.tipo === "estanteria").map(([campo, etiqueta]) => (
                  <label key={campo}>{etiqueta}<input type="number" inputMode="decimal" step={campo === "niveles" ? 1 : 0.1} min={campo === "niveles" ? 1 : 0.1} value={elegido[campo]} onChange={(e) => editarObjeto(elegido.id, { [campo]: e.target.value })} /></label>
                ))}
                {elegido.tipo === "rack" ? <label>Lados<select value={elegido.lados} onChange={(e) => editarObjeto(elegido.id, { lados: Number(e.target.value) })}><option value={1}>Simple</option><option value={2}>Doble (espalda con espalda)</option></select></label> : null}
              </div>
              <div className="d3-editor-acc">
                <button type="button" className="secondary" onClick={() => editarObjeto(elegido.id, { rot: elegido.rot === 90 ? 0 : 90 })}>⟳ Girar 90°</button>
                <button type="button" className="secondary" onClick={duplicar}>Duplicar</button>
                <button type="button" className="danger-link" onClick={borrar}>Borrar</button>
              </div>
            </>
          )}
        </div>
      </div>
      {aviso ? <p className="form-notice small" role="status">{aviso}</p> : null}
      <div className="d3-editor-pie">
        <button type="button" className="ghost" onClick={onSalir}>Salir sin guardar</button>
        <button type="button" className="primary" disabled={guardando} onClick={() => onGuardar(plano)}>{guardando ? "Guardando…" : "Guardar el plano"}</button>
      </div>
    </div>
  );
}
