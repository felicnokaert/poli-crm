import { useCallback, useEffect, useRef, useState } from "react";
import { useConfirm } from "../ConfirmDialog.jsx";
import { TIPOS_OBJETO, alinear, alturasDe, caja, conAlturaNivel, productosDe, ubicar, dentro, distancias, ejeDe, fijarDistancia, huella, moverGrupo, objetoNuevo, pegar, sanear, separar } from "./deposito3d-plano.mjs";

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

export function EditorPlano({ plano: inicial, original, medidas, onGuardar, onSalir, guardando = false, aviso = "", modelo = null }) {
  const [plano, setPlano] = useState(inicial);
  const [historia, setHistoria] = useState([]);
  const menuAgregar = useRef(null);
  const menuMas = useRef(null);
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
  const confirmar = useConfirm();
  const volverOriginal = async () => { if (await confirmar({ title: "Volver al plano original", message: "Se pierden los cambios (todavía se puede «Deshacer»).", confirmLabel: "Volver al original" })) { cambiar(original); setSel([]); } };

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
  // 02/12 (Felipe: «TODOS los productos tengo que poder decidir yo dónde van»): ubicar productos a mano.
  const [pisoPara, setPisoPara] = useState(null); // SKUs esperando que se toque el piso
  const moverProductos = (skus, destino) => { cambiar(ubicar(plano, skus, destino)); setNota(destino ? `Listo: ${skus.length} ${skus.length === 1 ? "producto ubicado" : "productos ubicados"}. Se ve en el 3D al guardar.` : `${skus.length} vuelven a su zona.`); };
  const ubic = plano.ubicaciones || {};
  const enPiso = Object.entries(ubic).filter(([, u]) => u.piso);
  const porObjeto = Object.values(ubic).reduce((m, u) => (u.obj ? m.set(u.obj, (m.get(u.obj) || 0) + 1) : m), new Map());

  return (
    <div className="d3-editor">
      {/* 02/12 (Felipe, celular a 360 px): una sola fila compacta: «Agregar ▾», las acciones deslizables y «Más ▾» */}
      <div className="d3-editor-barra" role="toolbar" aria-label="Editar el plano">
        <details className="d3-menu" ref={menuAgregar}>
          <summary className="secondary">＋ Agregar ▾</summary>
          <div className="d3-menu-lista" role="menu">
            {[["rack", "Rack"], ["estanteria", "Estantería"], ["otro", "Otro"], ...(!hayLosa ? [["losa", "Losa"]] : []), ...(!hayEscalera ? [["escalera", "Escalera"]] : [])].map(([t, l]) => (
              <button key={t} type="button" role="menuitem" onClick={() => { agregar(t); if (menuAgregar.current) menuAgregar.current.open = false; }}>+ {l}</button>
            ))}
          </div>
        </details>
        <div className="d3-editor-acciones">
          <button type="button" className={varios ? "primary" : "secondary"} aria-pressed={varios} onClick={() => setVarios(!varios)} title="Elegir varios: tocá varios para moverlos, copiarlos u ordenarlos juntos (en la compu también con Mayús + clic)">☐ Varios</button>
          <button type="button" className="secondary" disabled={!sel.length} onClick={copiar} title="Copiar (Ctrl+C)">⧉ Copiar</button>
          <button type="button" className="secondary" disabled={!copia.length} onClick={() => pegarCopia()} title="Pegar (Ctrl+V)">📋 Pegar{copia.length ? ` (${copia.length})` : ""}</button>
          <button type="button" className="secondary" disabled={!historia.length} onClick={deshacer} title="Deshacer (Ctrl+Z)" aria-label="Deshacer">↶</button>
        </div>
        <details className="d3-menu d3-menu-der" ref={menuMas}>
          <summary className="secondary" aria-label="Más opciones">⋯ ▾</summary>
          <div className="d3-menu-lista" role="menu">
            <button type="button" role="menuitem" onClick={() => { if (menuMas.current) menuMas.current.open = false; volverOriginal(); }}>Volver al plano original</button>
          </div>
        </details>
      </div>
      {nota ? <p className="muted small d3-editor-nota" role="status">{nota}</p> : null}
      <div className="d3-editor-cuerpo">
        <div className="d3-editor-lienzo">
          <svg ref={svg} viewBox={`-0.5 -0.5 ${plano.ancho + 1} ${plano.largo + 1}`} role="application" aria-label="Plano del depósito visto desde arriba (el frente abajo)" onPointerMove={mover} onPointerUp={soltar} onPointerCancel={soltar} onPointerDown={(ev) => {
              if (pisoPara?.length) { const p = metros(ev); if (p) { moverProductos(pisoPara, { piso: true, x: Math.round(p.x * 10) / 10, z: Math.round(p.z * 10) / 10 }); setPisoPara(null); } return; }
              if (!varios) setSel([]);
            }} className={pisoPara?.length ? "d3-ed-apuntando" : undefined}>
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
            {[...new Map(enPiso.map(([, u]) => [`${u.x}|${u.z}`, u])).values()].map((u) => (
              <g key={`p${u.x}|${u.z}`} className="d3-ed-pallet" aria-hidden="true">
                <rect x={u.x - 0.5} y={u.z - 0.6} width={1} height={1.2} />
                <text x={u.x} y={u.z} textAnchor="middle" dominantBaseline="middle" fontSize={0.5 * esc}>📦</text>
              </g>
            ))}
            {plano.objetos.filter((o) => porObjeto.get(o.id)).map((o) => (
              <text key={`n${o.id}`} x={o.x} y={o.z + 0.9 * esc} textAnchor="middle" className="d3-ed-txt" fontSize={0.5 * esc} strokeWidth={0.1 * esc}>📦{porObjeto.get(o.id)}</text>
            ))}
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
          {modelo ? <PanelProductos modelo={modelo} plano={plano} pisoPara={pisoPara} setPisoPara={setPisoPara} onMover={moverProductos} /> : null}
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

// 02/12: dónde va cada producto. Se marcan (uno, varios o una familia/marca entera, p. ej. PURMAC) y se mandan a un
// rack/estantería y nivel, o al piso tocando el plano. «Volver a su zona» lo deja como estaba. El stock no se toca.
function PanelProductos({ modelo, plano, pisoPara, setPisoPara, onMover }) {
  const [ver, setVer] = useState("sin");
  const [busca, setBusca] = useState("");
  const [marcados, setMarcados] = useState([]);
  const [destino, setDestino] = useState("");
  const [nivel, setNivel] = useState(0);
  const [cuantos, setCuantos] = useState(40);
  const todos = productosDe(modelo, plano);
  const sinTilde = (t) => String(t || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const q = sinTilde(busca).trim();
  const lista = todos.filter((p) => (ver === "sin" ? p.de === "Sin ubicar" : ver === "elegidos" ? p.elegido : true) && (!q || sinTilde(`${p.sku} ${p.nombre} ${p.familia}`).includes(q)));
  const familias = [...lista.reduce((m, p) => m.set(p.familia, (m.get(p.familia) || 0) + 1), new Map())].sort((a, b) => b[1] - a[1]);
  const destinos = plano.objetos.filter((o) => o.tipo === "rack" || o.tipo === "estanteria");
  const obj = destinos.find((o) => o.id === destino) || null;
  const marcar = (skus, on) => setMarcados((m) => (on ? [...new Set([...m, ...skus])] : m.filter((s) => !skus.includes(s))));
  const sinUbicar = todos.filter((p) => p.de === "Sin ubicar").length;
  return (
    <details className="d3-productos" open={sinUbicar > 0 || undefined}>
      <summary><b>📦 Productos: dónde va cada uno</b> {sinUbicar ? <span className="muted small">· {sinUbicar} sin ubicar</span> : null}</summary>
      <div className="segmented" role="group" aria-label="Qué productos">
        {[["sin", `Sin ubicar (${sinUbicar})`], ["elegidos", "Ubicados a mano"], ["todos", `Todos (${todos.length})`]].map(([id, t]) => <button key={id} type="button" aria-pressed={ver === id} className={ver === id ? "selected" : ""} onClick={() => { setVer(id); setMarcados([]); }}>{t}</button>)}
      </div>
      <input type="search" placeholder="Buscar SKU, producto o marca" aria-label="Buscar producto" value={busca} onChange={(e) => setBusca(e.target.value)} />
      {familias.length ? (
        <div className="d3-prod-fams" aria-label="Elegir una familia o marca entera">
          {familias.slice(0, 14).map(([f, n]) => {
            const skus = lista.filter((p) => p.familia === f).map((p) => p.sku);
            const todas = skus.every((s) => marcados.includes(s));
            return <button key={f} type="button" className={`d3-chip${todas ? " on" : ""}`} onClick={() => marcar(skus, !todas)}>{f} <b>{n}</b></button>;
          })}
        </div>
      ) : null}
      {!lista.length ? <p className="muted small">{ver === "sin" ? "✅ No queda nada sin ubicar." : "Nada con ese filtro."}</p> : (
        <ul className="d3-prod-lista">
          {lista.slice(0, cuantos).map((p) => (
            <li key={p.sku}><label><input type="checkbox" checked={marcados.includes(p.sku)} onChange={(e) => marcar([p.sku], e.target.checked)} /> <span><b>{p.sku}</b> {p.nombre !== p.sku ? p.nombre : ""}<br /><span className="muted small">{p.familia} · {p.de}</span></span></label></li>
          ))}
          {lista.length > cuantos ? <li><button type="button" className="ghost" onClick={() => setCuantos(cuantos + 60)}>Ver más ({lista.length - cuantos})</button></li> : null}
        </ul>
      )}
      {marcados.length ? (
        <div className="d3-prod-destino">
          <b>{marcados.length} {marcados.length === 1 ? "elegido" : "elegidos"}. Mover a…</b>
          <div className="d3-editor-campos">
            <label>Rack / estantería<select value={destino} onChange={(e) => { setDestino(e.target.value); setNivel(0); }}><option value="">Elegí…</option>{destinos.map((o) => <option key={o.id} value={o.id}>{o.nombre || `${TIPOS_OBJETO[o.tipo]?.label} ${o.zona || ""}`.trim()}</option>)}</select></label>
            <label>Nivel<select value={nivel} disabled={!obj} onChange={(e) => setNivel(Number(e.target.value))}>{Array.from({ length: obj?.niveles || 1 }, (_, i) => <option key={i} value={i}>{i === 0 ? "1 (piso del rack)" : i + 1}</option>)}</select></label>
          </div>
          <div className="d3-editor-acc">
            <button type="button" className="primary" disabled={!obj} onClick={() => { onMover(marcados, { obj: obj.id, nivel }); setMarcados([]); }}>Mover acá</button>
            <button type="button" className={pisoPara?.length ? "primary" : "secondary"} onClick={() => setPisoPara(pisoPara?.length ? null : marcados)}>{pisoPara?.length ? "Tocá el plano donde van… (cancelar)" : "📍 Al piso: tocá el plano"}</button>
            <button type="button" className="ghost" onClick={() => { onMover(marcados, null); setMarcados([]); }}>Volver a su zona</button>
          </div>
        </div>
      ) : <p className="muted small">Marcá productos (o tocá una marca como PURMAC para elegirla entera) y elegí dónde van.</p>}
    </details>
  );
}
