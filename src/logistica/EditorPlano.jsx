import { useCallback, useEffect, useRef, useState } from "react";
import { TIPOS_OBJETO, alinear, alturasDe, caja, conAlturaNivel, dentro, distancias, ejeDe, fijarDistancia, huella, moverGrupo, objetoNuevo, pegar, sanear, separar } from "./deposito3d-plano.mjs";

// 02/12 (Felipe vía orquestador: «como app de arquitecto / Sims»): el plano del depósito visto desde arriba. Se toca un
// rack para elegirlo, se arrastra para moverlo (de a 10 cm), se gira, se le cambian las medidas, se borra o se agregan
// racks y objetos. «Deshacer» y «Volver al plano original». Solo Jefe de depósito y Administrador (lo decide quien lo abre).
// El frente (la entrada) queda abajo, como en la vista 3D.
// 02/12 (Felipe: «MUY BIEN, hay que pulirlo: copiar y pegar racks y demás; lo único que no se edita es el stock, pero sí el
// orden o la distancia entre los racks»): elegir varios, copiar/pegar (también entre depósitos), distancia libre a cada lado
// editable (escribir 3 = pasillo de 3 m), separar varios con el mismo pasillo, alinear, flechas de 10 cm y atajos de teclado.
const CAMPOS = [["largo", "Largo (m)"], ["prof", "Profundidad (m)"], ["alto", "Alto (m)"], ["niveles", "Niveles"]];
const LADOS = [["izquierda", "Izquierda"], ["derecha", "Derecha"], ["fondo", "Fondo"], ["frente", "Frente"]];
const UNICOS = new Set(["losa", "escalera"]); // hay uno solo de cada uno
const CLAVE_COPIA = "poliplast-plano-copiado";
const n2 = (v) => String(Math.round(Number(v) * 100) / 100).replace(".", ",");
const leerCopia = () => { try { const c = JSON.parse(localStorage.getItem(CLAVE_COPIA) || "null"); return Array.isArray(c) ? c : []; } catch { return []; } };

export function EditorPlano({ plano: inicial, original, medidas, onGuardar, onSalir, guardando = false, aviso = "" }) {
  const [plano, setPlano] = useState(inicial);
  const [historia, setHistoria] = useState([]);
  const [sel, setSel] = useState([]);
  const [varios, setVarios] = useState(false);
  const [copia, setCopia] = useState(leerCopia);
  const [pasillo, setPasillo] = useState(String(medidas?.pasillo ?? 3));
  const [nota, setNota] = useState("");
  const svg = useRef(null);
  const arrastre = useRef(null);
  const elegidos = plano.objetos.filter((o) => sel.includes(o.id));
  const elegido = elegidos.length === 1 ? elegidos[0] : null;

  const cambiar = useCallback((siguiente) => {
    setHistoria((h) => [...h.slice(-49), plano]);
    setPlano(siguiente);
  }, [plano]);
  const conObjetos = (objetos) => cambiar({ ...plano, objetos });
  // Cambiar el alto total o la cantidad de niveles vuelve a repartir los niveles parejos.
  const editarObjeto = (id, cambio) => conObjetos(plano.objetos.map((o) => (o.id === id ? dentro(sanear({ ...o, ...cambio, ...("alto" in cambio || "niveles" in cambio ? { alturas: undefined } : {}) }), plano) : o)));
  const editarNivel = (id, nivel, valor) => conObjetos(plano.objetos.map((o) => (o.id === id ? conAlturaNivel(o, nivel, valor) : o)));
  const deshacer = useCallback(() => setHistoria((h) => { if (!h.length) return h; setPlano(h[h.length - 1]); return h.slice(0, -1); }), []);

  const metros = (ev) => {
    const ctm = svg.current?.getScreenCTM?.();
    if (!ctm) return null;
    const pt = svg.current.createSVGPoint(); pt.x = ev.clientX; pt.y = ev.clientY;
    const p = pt.matrixTransform(ctm.inverse());
    return { x: p.x, z: p.y };
  };
  const bajar = (ev, o) => {
    ev.stopPropagation();
    const sumar = varios || ev.shiftKey || ev.ctrlKey || ev.metaKey;
    let ids;
    if (sumar) ids = sel.includes(o.id) ? sel.filter((id) => id !== o.id) : [...sel, o.id];
    else ids = sel.includes(o.id) ? sel : [o.id];
    setSel(ids);
    if (!ids.includes(o.id)) return;
    const p = metros(ev);
    if (!p) return;
    ev.currentTarget.setPointerCapture?.(ev.pointerId);
    arrastre.current = { ids, desde: p, antes: plano, movio: false };
  };
  const mover = (ev) => {
    const a = arrastre.current;
    if (!a) return;
    const p = metros(ev);
    if (!p) return;
    const snap = (v) => Math.round(v * 10) / 10;
    const dx = snap(p.x - a.desde.x); const dz = snap(p.z - a.desde.z);
    if (!dx && !dz && !a.movio) return;
    a.movio = true;
    setPlano({ ...a.antes, objetos: moverGrupo(a.antes.objetos, a.ids, dx, dz, a.antes) });
  };
  const soltar = () => {
    const a = arrastre.current;
    arrastre.current = null;
    if (a?.movio) setHistoria((h) => [...h.slice(-49), a.antes]);
  };

  const agregar = (tipo) => { const o = objetoNuevo(tipo, plano, medidas); conObjetos([...plano.objetos, o]); setSel([o.id]); };
  const copiar = useCallback(() => {
    const lista = elegidos.filter((o) => !UNICOS.has(o.tipo));
    if (!lista.length) { setNota(elegidos.length ? "La losa y la escalera no se copian (hay una sola)." : "Elegí qué copiar."); return; }
    setCopia(lista);
    try { localStorage.setItem(CLAVE_COPIA, JSON.stringify(lista)); } catch { /* sin memoria: queda en la pantalla */ }
    setNota(`Copiado: ${lista.length} ${lista.length === 1 ? "objeto" : "objetos"}. Tocá «Pegar» (sirve también en el otro depósito).`);
  }, [elegidos]);
  const pegarCopia = useCallback((desde = copia) => {
    if (!desde.length) return;
    const nuevos = pegar(desde, plano, 1);
    conObjetos([...plano.objetos, ...nuevos]);
    setSel(nuevos.map((o) => o.id));
    setNota(`Pegado: ${nuevos.length}. Arrastralos a su lugar o ajustá la distancia.${nuevos.some((o) => o.zona) ? " Las copias quedan con la misma zona: cambiala si es otra." : ""}`);
  }, [copia, plano, cambiar]);
  const duplicar = () => pegarCopia(elegidos.filter((o) => !UNICOS.has(o.tipo)));
  const borrar = useCallback(() => { if (!sel.length) return; cambiar({ ...plano, objetos: plano.objetos.filter((o) => !sel.includes(o.id)) }); setSel([]); }, [sel, plano, cambiar]);
  const empujar = useCallback((dx, dz) => { if (sel.length) cambiar({ ...plano, objetos: moverGrupo(plano.objetos, sel, dx, dz, plano) }); }, [sel, plano, cambiar]);
  const volverOriginal = () => { if (window.confirm("¿Volver al plano original? Se pierden los cambios (todavía se puede «Deshacer»).")) { cambiar(original); setSel([]); } };

  // Atajos de teclado (en la compu): Ctrl+C / Ctrl+V / Ctrl+D / Ctrl+Z, Suprimir y flechas (Mayús = de a 1 m).
  useEffect(() => {
    const tecla = (ev) => {
      const t = ev.target;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      const ctrl = ev.ctrlKey || ev.metaKey;
      const k = ev.key.toLowerCase();
      if (ctrl && k === "c") { ev.preventDefault(); copiar(); }
      else if (ctrl && k === "v") { ev.preventDefault(); pegarCopia(); }
      else if (ctrl && k === "d") { ev.preventDefault(); pegarCopia(elegidos.filter((o) => !UNICOS.has(o.tipo))); }
      else if (ctrl && k === "z") { ev.preventDefault(); deshacer(); }
      else if (k === "delete" || k === "backspace") { if (sel.length) { ev.preventDefault(); borrar(); } }
      else if (k === "escape") setSel([]);
      else if (k.startsWith("arrow") && sel.length) {
        ev.preventDefault();
        const paso = ev.shiftKey ? 1 : 0.1;
        empujar(k === "arrowleft" ? -paso : k === "arrowright" ? paso : 0, k === "arrowup" ? -paso : k === "arrowdown" ? paso : 0);
      }
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [copiar, pegarCopia, deshacer, borrar, empujar, elegidos, sel]);

  const hayLosa = plano.objetos.some((o) => o.tipo === "losa");
  const hayEscalera = plano.objetos.some((o) => o.tipo === "escalera");
  const libres = elegido ? distancias(elegido, plano) : null;
  const eje = ejeDe(elegidos);
  // Letra proporcional al galpón (en Mar del Plata, 10 m, los rótulos se encimaban).
  const esc = Math.max(0.4, Math.min(1, plano.ancho / 17));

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
        <button type="button" className={varios ? "primary" : "secondary"} aria-pressed={varios} onClick={() => setVarios(!varios)} title="Tocá varios para moverlos, copiarlos u ordenarlos juntos (en la compu también con Mayús + clic)">☐ Elegir varios</button>
        <button type="button" className="secondary" disabled={!sel.length} onClick={copiar} title="Ctrl+C">⧉ Copiar</button>
        <button type="button" className="secondary" disabled={!copia.length} onClick={() => pegarCopia()} title="Ctrl+V">📋 Pegar{copia.length ? ` (${copia.length})` : ""}</button>
        <button type="button" className="secondary" disabled={!historia.length} onClick={deshacer} title="Ctrl+Z">↶ Deshacer</button>
        <button type="button" className="ghost" onClick={volverOriginal}>Volver al plano original</button>
      </div>
      {nota ? <p className="muted small d3-editor-nota" role="status">{nota}</p> : null}
      <div className="d3-editor-cuerpo">
        <div className="d3-editor-lienzo">
          <svg ref={svg} viewBox={`-0.5 -0.5 ${plano.ancho + 1} ${plano.largo + 1}`} role="application" aria-label="Plano del depósito visto desde arriba (el frente abajo)" onPointerMove={mover} onPointerUp={soltar} onPointerCancel={soltar} onPointerDown={() => { if (!varios) setSel([]); }}>
            <rect x="0" y="0" width={plano.ancho} height={plano.largo} className="d3-ed-galpon" />
            {Array.from({ length: Math.floor(plano.largo / 5) }, (_, i) => <line key={i} x1="0" x2={plano.ancho} y1={(i + 1) * 5} y2={(i + 1) * 5} className="d3-ed-grilla" />)}
            <text x={plano.ancho / 2} y={plano.largo + 0.4} className="d3-ed-frente" textAnchor="middle" fontSize={0.6 * esc}>FRENTE (entrada)</text>
            {plano.objetos.map((o) => {
              const h = huella(o);
              const t = TIPOS_OBJETO[o.tipo] || TIPOS_OBJETO.otro;
              return (
                <g key={o.id} className={`d3-ed-obj${sel.includes(o.id) ? " sel" : ""}`} onPointerDown={(ev) => bajar(ev, o)}>
                  <rect x={o.x - h.ancho / 2} y={o.z - h.largo / 2} width={h.ancho} height={h.largo} fill={t.color} fillOpacity={o.tipo === "losa" ? 0.35 : 0.8} />
                  <text x={o.x} y={o.z} textAnchor="middle" dominantBaseline="middle" className="d3-ed-txt" fontSize={0.8 * esc} strokeWidth={0.12 * esc}>{o.zona || o.nombre || t.label.split(" ")[0]}</text>
                </g>
              );
            })}
            {elegido && libres ? <Cotas o={elegido} libres={libres} esc={esc} /> : null}
          </svg>
        </div>
        <div className="d3-editor-panel">
          {!elegidos.length ? (
            <p className="muted small">Tocá un rack u objeto para elegirlo; arrastralo para moverlo. Con «Elegir varios» los movés, copiás u ordenás juntos. Galpón de {n2(plano.ancho)} × {n2(plano.largo)} m. El stock no se toca: se acomoda solo según la zona de cada rack.</p>
          ) : null}
          {elegido ? (
            <>
              <p><b>{elegido.nombre || TIPOS_OBJETO[elegido.tipo]?.label || "Objeto"}</b> <span className="muted small">· centro a {n2(elegido.x)} m de la pared izquierda y {n2(plano.largo - elegido.z)} m del frente</span></p>
              {elegido.tipo === "otro" ? <label>Nombre (lo que se ve en el plano)<input value={elegido.nombre || ""} maxLength={16} onChange={(e) => editarObjeto(elegido.id, { nombre: e.target.value })} /></label> : null}
              {elegido.tipo !== "escalera" && elegido.tipo !== "otro" ? <label>Zona (A, B, C…)<input value={elegido.zona || ""} maxLength={12} onChange={(e) => editarObjeto(elegido.id, { zona: e.target.value.toUpperCase() })} /></label> : null}
              <div className="d3-editor-campos">
                {CAMPOS.filter(([c]) => c !== "niveles" || elegido.tipo === "rack" || elegido.tipo === "estanteria").map(([campo, etiqueta]) => (
                  <label key={campo}>{etiqueta}<input type="number" inputMode="decimal" step={campo === "niveles" ? 1 : 0.1} min={campo === "niveles" ? 1 : 0.1} value={elegido[campo]} onChange={(e) => editarObjeto(elegido.id, { [campo]: e.target.value })} /></label>
                ))}
                {elegido.tipo === "rack" ? <label>Lados<select value={elegido.lados} onChange={(e) => editarObjeto(elegido.id, { lados: Number(e.target.value) })}><option value={1}>Simple</option><option value={2}>Doble (espalda con espalda)</option></select></label> : null}
              </div>
              {(elegido.tipo === "rack" || elegido.tipo === "estanteria") && elegido.niveles > 1 ? (
                <fieldset className="d3-editor-libres">
                  <legend className="small"><b>Altura de cada nivel</b> (de abajo hacia arriba)</legend>
                  <div className="d3-editor-campos">
                    {alturasDe(elegido).alturas.map((h, i) => (
                      <label key={`${elegido.id}-n${i}-${h}`}>Nivel {i + 1}{i === 0 ? " (piso)" : ""} (m)
                        <input type="number" inputMode="decimal" step={0.1} min={0.2} defaultValue={h}
                          onBlur={(e) => { if (Number(e.target.value) !== h) editarNivel(elegido.id, i, e.target.value); }}
                          onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
                      </label>
                    ))}
                  </div>
                </fieldset>
              ) : null}
              <fieldset className="d3-editor-libres">
                <legend className="small"><b>Espacio libre</b> (hasta el rack o la pared más cercana)</legend>
                <div className="d3-editor-campos">
                  {LADOS.map(([lado, etiqueta]) => (
                    <label key={`${elegido.id}-${lado}-${libres[lado]}`}>{etiqueta} (m)
                      <input type="number" inputMode="decimal" step={0.1} min={0} defaultValue={libres[lado]}
                        onBlur={(e) => { if (Number(e.target.value) !== libres[lado]) editarPosicion(lado, e.target.value); }}
                        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
                    </label>
                  ))}
                </div>
              </fieldset>
            </>
          ) : null}
          {elegidos.length > 1 ? (
            <>
              <p><b>{elegidos.length} elegidos</b> <span className="muted small">· {eje === "x" ? "uno al lado del otro" : "uno detrás del otro"}</span></p>
              <div className="d3-editor-separar">
                <label>Pasillo entre cada uno (m)<input type="number" inputMode="decimal" step={0.1} min={0} value={pasillo} onChange={(e) => setPasillo(e.target.value)} /></label>
                <button type="button" className="secondary" onClick={() => conObjetos(separar(plano.objetos, sel, pasillo, plano))}>↔ Separar parejo</button>
              </div>
              <div className="d3-editor-acc" aria-label="Alinear">
                <span className="small">Alinear:</span>
                {[["fondo", "↑ Fondo"], ["frente", "↓ Frente"], ["izquierda", "← Izquierda"], ["derecha", "→ Derecha"]].map(([b, t]) => <button key={b} type="button" className="secondary" onClick={() => conObjetos(alinear(plano.objetos, sel, b))}>{t}</button>)}
              </div>
            </>
          ) : null}
          {elegidos.length ? (
            <>
              <div className="d3-editor-flechas" aria-label="Mover de a 10 cm">
                <span className="small">Mover 10 cm:</span>
                <button type="button" className="secondary" aria-label="Mover a la izquierda" onClick={() => empujar(-0.1, 0)}>←</button>
                <button type="button" className="secondary" aria-label="Mover hacia el fondo" onClick={() => empujar(0, -0.1)}>↑</button>
                <button type="button" className="secondary" aria-label="Mover hacia el frente" onClick={() => empujar(0, 0.1)}>↓</button>
                <button type="button" className="secondary" aria-label="Mover a la derecha" onClick={() => empujar(0.1, 0)}>→</button>
              </div>
              <div className="d3-editor-acc">
                {elegido ? <button type="button" className="secondary" onClick={() => editarObjeto(elegido.id, { rot: elegido.rot === 90 ? 0 : 90 })}>⟳ Girar 90°</button> : null}
                <button type="button" className="secondary" onClick={copiar}>⧉ Copiar</button>
                <button type="button" className="secondary" onClick={duplicar}>Duplicar</button>
                <button type="button" className="danger-link" onClick={borrar}>Borrar{elegidos.length > 1 ? ` (${elegidos.length})` : ""}</button>
              </div>
            </>
          ) : null}
          <p className="muted small d3-editor-atajos">En la compu: Ctrl+C copiar · Ctrl+V pegar · Ctrl+D duplicar · Ctrl+Z deshacer · Supr borrar · flechas mueven 10 cm (con Mayús, 1 m).</p>
        </div>
      </div>
      {aviso ? <p className="form-notice small" role="status">{aviso}</p> : null}
      <div className="d3-editor-pie">
        <button type="button" className="ghost" onClick={onSalir}>Salir sin guardar</button>
        <button type="button" className="primary" disabled={guardando} onClick={() => onGuardar(plano)}>{guardando ? "Guardando…" : "Guardar el plano"}</button>
      </div>
    </div>
  );

  function editarPosicion(lado, valor) {
    if (!elegido) return;
    conObjetos(plano.objetos.map((o) => (o.id === elegido.id ? fijarDistancia(o, lado, valor, plano) : o)));
  }
}

// Cotas como en un plano de arquitecto: el espacio libre a cada lado del objeto elegido.
function Cotas({ o, libres, esc = 1 }) {
  const c = caja(o);
  const cx = (c.x0 + c.x1) / 2; const cz = (c.z0 + c.z1) / 2;
  const lineas = [
    ["izquierda", c.x0 - libres.izquierda, cz, c.x0, cz],
    ["derecha", c.x1, cz, c.x1 + libres.derecha, cz],
    ["fondo", cx, c.z0 - libres.fondo, cx, c.z0],
    ["frente", cx, c.z1, cx, c.z1 + libres.frente],
  ].filter(([lado]) => libres[lado] > 0.05);
  return (
    <g className="d3-ed-cotas" aria-hidden="true">
      {lineas.map(([lado, x1, y1, x2, y2]) => (
        <g key={lado}>
          <line x1={x1} y1={y1} x2={x2} y2={y2} />
          <text x={(x1 + x2) / 2} y={(y1 + y2) / 2 - 0.25 * esc} textAnchor="middle" fontSize={0.55 * esc}>{n2(libres[lado])} m</text>
        </g>
      ))}
    </g>
  );
}
