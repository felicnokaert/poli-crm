import { useEffect, useMemo, useRef, useState } from "react";
import { conteoDb } from "./conteo-db.js";
import { ubicacionesDe } from "./preparar.mjs";
import { armarDeposito, colorFamilia, maqueta } from "./deposito3d.mjs";
import { COLORES_RACK, MEDIDAS_ESTANDAR, medidasDe } from "./deposito3d-config.mjs";
import { latestCounts, stockNow, depotSlot } from "../stock-model.mjs";

// Medidas cambiadas a mano (por depósito), guardadas en este navegador hasta que estén las reales en la configuración.
const CLAVE_MEDIDAS = "poliplast-deposito3d-medidas";
const leerMedidas = () => { try { return JSON.parse(localStorage.getItem(CLAVE_MEDIDAS) || "{}") || {}; } catch { return {}; } };
const CAMPOS = [["alto", "Altura del rack (m)"], ["niveles", "Niveles (piso + altura)"], ["moduloLargo", "Largo del módulo (m)"], ["columna", "Ancho de columna (m)"], ["profundidad", "Profundidad (m)"], ["pasillo", "Pasillo (m)"]];

// 02/12 v2: racks reales (columnas azules, largueros naranjas, 3 niveles, 2 pallets por nivel y módulo).
// Depósito 3D (01/12, Felipe), versión 1 esquemática: zonas A, B, C, D y P con sus pasillos y lo contado en cada uno,
// ordenado por familia. Three.js se carga recién al abrir esta pantalla (no pesa en el arranque de la app).
// Girar con un dedo, acercar con dos, tocar un pasillo para ver su lista. Solo mira: no cambia nada.
const DEPOS = [["vd", "Villa Domínico"], ["mdq", "Mar del Plata"]];
const qty = (v) => Number(v).toLocaleString("es-AR", { maximumFractionDigits: 1 });

async function leerTodo(build) {
  const out = [];
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await build().range(from, from + 999);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export function Deposito3D({ supabase = null, deposito = "" }) {
  const [dep, setDep] = useState(() => (depotSlot(deposito) === "mdq" ? "mdq" : "vd"));
  const [datos, setDatos] = useState(null);
  const [elegido, setElegido] = useState("");
  const [propias, setPropias] = useState(leerMedidas);
  const medidas = useMemo(() => medidasDe(dep, propias[dep]), [dep, propias]);
  const cambiarMedida = (campo, valor) => setPropias((todas) => {
    const sig = { ...todas, [dep]: { ...(todas[dep] || {}), [campo]: valor } };
    try { localStorage.setItem(CLAVE_MEDIDAS, JSON.stringify(sig)); } catch { /* solo esta visita */ }
    return sig;
  });
  const medidasEstandar = () => setPropias((todas) => { const sig = { ...todas }; delete sig[dep]; try { localStorage.setItem(CLAVE_MEDIDAS, JSON.stringify(sig)); } catch { /* */ } return sig; });
  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const db = conteoDb();
        const [logs, cfg] = await Promise.all([
          leerTodo(() => db.from("kv_store").select("key,value").like("key", "log:%").order("key")),
          db.from("etq_config").select("value").eq("key", "ubicaciones").then((r) => r.data?.[0]?.value || null, () => null),
        ]);
        let familias = new Map();
        if (supabase?.from) {
          try {
            const filas = await leerTodo(() => supabase.from("catalog_variants").select("sku,catalog_products(family)").eq("active", true).order("sku"));
            familias = new Map(filas.map((f) => [String(f.sku || "").trim().toUpperCase(), f.catalog_products?.family || ""]));
          } catch { /* sin catálogo: «Sin familia» */ }
        }
        if (vivo) setDatos({ conteos: stockNow(latestCounts(logs)), ubic: ubicacionesDe(cfg), familias });
      } catch (error) { if (vivo) setDatos({ error: String(error?.message || error) }); }
    })();
    return () => { vivo = false; };
  }, [supabase]);

  const modelo = useMemo(() => (datos && !datos.error
    ? armarDeposito({ conteos: datos.conteos, dep, ubic: datos.ubic, familiaDe: (sku) => datos.familias.get(sku) || "", slotDe: depotSlot })
    : null), [datos, dep]);
  const todos = modelo ? [...modelo.zonas.flatMap((z) => z.pasillos), ...modelo.sinUbicar] : [];
  const actual = todos.find((p) => p.id === elegido) || null;
  useEffect(() => { setElegido(""); }, [dep]);

  return (
    <section className="panel deposito-3d">
      <div className="panel-head">
        <div><span className="eyebrow">Logística</span><h2>Depósito 3D</h2>
          <p className="muted small">Racks de {medidas.niveles} niveles con medidas estándar (cambialas en «Medidas»), por zona y pasillo de la configuración de Etiquetas. Cada producto contado es un pallet con el color de su familia. Las medidas reales llegan con las fotos y los planos.</p></div>
      </div>
      <div className="segmented" role="tablist" aria-label="Depósito">
        {DEPOS.map(([id, nombre]) => <button key={id} type="button" role="tab" aria-selected={dep === id} className={dep === id ? "selected" : ""} onClick={() => setDep(id)}>{nombre}</button>)}
      </div>
      {!datos ? <p className="muted">Leyendo conteos y ubicaciones…</p> : datos.error ? <p className="form-notice">No se pudo leer la app de conteo ({datos.error}).</p> : (
        <>
          <p className="small d3-resumen">{modelo.total} productos contados · {modelo.ubicados} con zona y pasillo · {modelo.total - modelo.ubicados} sin ubicar{modelo.total && modelo.ubicados === 0 ? " (todavía no hay zonas y pasillos cargados: se cargan en Etiquetas → Qué falta preparar → Editar)" : ""}</p>
          <Escena modelo={modelo} medidas={medidas} elegido={elegido} onElegir={setElegido} />
          <p className="muted small">Girá con un dedo (o el mouse), acercá con dos dedos (o la rueda) y tocá un pasillo para ver qué hay.</p>
          {actual ? <ListaPasillo pasillo={actual} onCerrar={() => setElegido("")} /> : null}
          <details className="d3-medidas">
            <summary>Medidas ({medidas.niveles} niveles · {String(medidas.alto).replace(".", ",")} m de alto · pasillo {String(medidas.pasillo).replace(".", ",")} m)</summary>
            <p className="muted small">Estándar hasta que lleguen las medidas reales: módulo de 2,70 m (2 pallets Arlog de 1,00 × 1,20 por nivel) + 0,10 m de columna. Lo que cambies acá queda guardado en este navegador.</p>
            <div className="d3-medidas-grid">
              {CAMPOS.map(([campo, etiqueta]) => (
                <label key={campo}>{etiqueta}<input type="number" inputMode="decimal" step={campo === "niveles" ? 1 : 0.05} min={campo === "niveles" ? 1 : 0.05} value={propias[dep]?.[campo] ?? medidas[campo]} onChange={(e) => cambiarMedida(campo, e.target.value)} /></label>
              ))}
            </div>
            <button type="button" className="ghost" onClick={medidasEstandar}>Volver a las estándar ({MEDIDAS_ESTANDAR.alto} m, {MEDIDAS_ESTANDAR.niveles} niveles, pasillo {String(MEDIDAS_ESTANDAR.pasillo).replace(".", ",")} m)</button>
          </details>
          <details className="d3-indice">
            <summary>Todos los pasillos ({todos.length})</summary>
            <div className="d3-chips">{todos.map((p) => <button key={p.id} type="button" className={`d3-chip${p.id === elegido ? " on" : ""}`} onClick={() => setElegido(p.id)}>{p.zona === "Sin ubicar" ? p.num : `${p.zona}-${p.num}`} <b>{p.productos.length}</b></button>)}</div>
          </details>
        </>
      )}
    </section>
  );
}

function ListaPasillo({ pasillo, onCerrar }) {
  let familia = "";
  return (
    <div className="d3-lista" role="region" aria-label={pasillo.titulo}>
      <div className="d3-lista-head"><strong>{pasillo.titulo}</strong><button type="button" className="ghost" onClick={onCerrar} aria-label="Cerrar">✕</button></div>
      {!pasillo.productos.length ? <p className="muted small">Sin productos contados en este pasillo.</p> : (
        <ul>
          {pasillo.productos.map((p) => {
            const cabecera = p.familia !== familia ? (familia = p.familia) : null;
            return (
              <li key={p.sku}>
                {cabecera ? <span className="d3-fam" style={{ borderColor: colorFamilia(cabecera) }}>{cabecera}</span> : null}
                <span className="d3-prod"><span>{p.nombre}<br /><span className="muted small">{p.sku}{p.prep ? ` · ${p.prep}` : ""}</span></span><b>{qty(p.cantidad)} {p.unidad}</b></span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

// La escena: se arma con Three.js importado recién acá. Si el equipo no tiene WebGL, queda la lista de pasillos.
function Escena({ modelo, medidas, elegido, onElegir }) {
  const caja = useRef(null);
  const estado = useRef({});
  const [error, setError] = useState("");
  const plano = useMemo(() => maqueta(modelo, medidas), [modelo, medidas]);

  useEffect(() => {
    let vivo = true;
    let limpiar = () => {};
    (async () => {
      try {
        const THREE = await import("three");
        const { OrbitControls } = await import("three/examples/jsm/controls/OrbitControls.js");
        if (!vivo || !caja.current) return;
        const el = caja.current;
        const oscuro = document.documentElement.dataset.theme === "dark" || (!document.documentElement.dataset.theme && window.matchMedia?.("(prefers-color-scheme: dark)").matches);
        const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
        el.appendChild(renderer.domElement);
        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 500);
        const centro = new THREE.Vector3(plano.ancho / 2, plano.alto * 0.3, plano.largo / 2);
        // Encuadre: entra todo el ancho del depósito en pantalla (en el celular, vertical, hace falta alejarse más).
        const direccion = new THREE.Vector3(-0.3, 0.75, 1).normalize(); // desde adelante (donde están los carteles), un poco de costado: la zona A queda a la izquierda
        let movido = false;
        const encuadrar = (aspecto) => {
          const vfov = (camera.fov * Math.PI) / 180;
          const hfov = 2 * Math.atan(Math.tan(vfov / 2) * aspecto);
          const dist = 1.15 * Math.max(6, ((plano.ancho + 6) / 2) / Math.tan(hfov / 2), ((Math.max(plano.largo, plano.alto) + 6) / 2) / Math.tan(vfov / 2));
          camera.position.copy(centro).addScaledVector(direccion, dist);
          return dist;
        };
        const dist = encuadrar(1.6);
        const controls = new OrbitControls(camera, renderer.domElement);
        controls.target.copy(centro);
        controls.enableDamping = true;
        controls.maxPolarAngle = Math.PI / 2.1;
        controls.minDistance = 3;
        controls.maxDistance = dist * 3;
        scene.add(new THREE.HemisphereLight(0xffffff, oscuro ? 0x222222 : 0xbbbbbb, 1.1));
        const sol = new THREE.DirectionalLight(0xffffff, 0.9);
        sol.position.set(centro.x + 10, 20, centro.z + 10);
        scene.add(sol);
        // Piso
        const piso = new THREE.Mesh(new THREE.BoxGeometry(plano.ancho + 6, 0.05, plano.largo + 7), new THREE.MeshLambertMaterial({ color: oscuro ? 0x2a2a2e : 0xe9e9ec }));
        piso.position.set(plano.ancho / 2, -0.03, plano.largo / 2 + 1);
        scene.add(piso);
        const texto = (t, { size = 64, color = oscuro ? "#f4f4f5" : "#18181b" } = {}) => {
          const c = document.createElement("canvas");
          const ctx = c.getContext("2d");
          ctx.font = `700 ${size}px system-ui, sans-serif`;
          c.width = Math.ceil(ctx.measureText(t).width + 24);
          c.height = size + 24;
          const g = c.getContext("2d");
          g.font = `700 ${size}px system-ui, sans-serif`;
          g.fillStyle = color;
          g.textBaseline = "middle";
          g.fillText(t, 12, c.height / 2);
          const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
          sprite.scale.set(c.width / c.height * 0.6, 0.6, 1);
          return sprite;
        };
        const tocables = [];
        const marcos = new Map();
        // Materiales y formas compartidos (con cientos de pallets, una sola forma por tipo).
        const matColumna = new THREE.MeshLambertMaterial({ color: COLORES_RACK.columna });
        const matLarguero = new THREE.MeshLambertMaterial({ color: COLORES_RACK.larguero });
        const matVacio = new THREE.MeshLambertMaterial({ color: oscuro ? 0x3f3f46 : 0xd4d4d8, transparent: true, opacity: 0.5 });
        const porColor = new Map();
        const matDe = (c) => { if (!porColor.has(c)) porColor.set(c, new THREE.MeshLambertMaterial({ color: c })); return porColor.get(c); };
        const geoCaja = new THREE.BoxGeometry(1, 1, 1);
        for (const r of plano.racks) {
          const grupo = new THREE.Group();
          grupo.position.set(r.x, 0, 0);
          const c = r.columna;
          // Columnas: adelante y atrás en cada separación de módulo.
          for (let i = 0; i <= r.modulos; i += 1) {
            for (const xx of [c / 2, r.ancho - c / 2]) {
              const col = new THREE.Mesh(geoCaja, matColumna);
              col.scale.set(c, r.alto, c);
              col.position.set(xx, r.alto / 2, i * r.paso + c / 2);
              col.userData.id = r.id;
              grupo.add(col); if (r.tocable) tocables.push(col);
            }
          }
          // Largueros: adelante y atrás en cada nivel en altura y arriba de todo.
          for (let n = 1; n <= r.niveles; n += 1) {
            const y = Math.min(r.alto - 0.05, n * r.altoNivel);
            for (const xx of [c / 2, r.ancho - c / 2]) {
              const lar = new THREE.Mesh(geoCaja, matLarguero);
              lar.scale.set(0.06, 0.12, r.largo);
              lar.position.set(xx, y, r.largo / 2);
              lar.userData.id = r.id;
              grupo.add(lar); if (r.tocable) tocables.push(lar);
            }
          }
          // Base tocable (para elegir el pasillo aunque esté vacío).
          const base = new THREE.Mesh(geoCaja, matVacio);
          base.scale.set(r.ancho, 0.04, r.largo);
          base.position.set(r.ancho / 2, 0.02, r.largo / 2);
          base.userData.id = r.id;
          grupo.add(base); if (r.tocable) tocables.push(base);
          // Pallets / cajas por producto, con el color de su familia.
          for (const b of r.cajas) {
            const caja = new THREE.Mesh(geoCaja, matDe(b.color));
            caja.scale.set(b.w, b.h, b.d);
            caja.position.set(b.x - r.x, b.y, b.z);
            caja.userData.id = r.id;
            grupo.add(caja); tocables.push(caja);
          }
          const marco = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(r.ancho + 0.3, r.alto + 0.3, r.largo + 0.3)), new THREE.LineBasicMaterial({ color: 0xed1c24 }));
          marco.position.set(r.ancho / 2, r.alto / 2, r.largo / 2);
          marco.visible = false;
          grupo.add(marco);
          marcos.set(r.id, marco);
          if (r.etiqueta) { const et = texto(r.etiqueta, { size: 64 }); et.position.set(r.ancho / 2, r.alto + 0.6, r.largo + 0.4); et.scale.multiplyScalar(1.4); grupo.add(et); }
          scene.add(grupo);
        }
        for (const e of plano.etiquetas) { const s = texto(e.texto, { size: 72, color: "#ed1c24" }); s.position.set(e.x, 0.8, e.z); s.scale.multiplyScalar(2.4); scene.add(s); }
        controls.addEventListener("start", () => { movido = true; });
        const ajustar = () => {
          const w = el.clientWidth || 300; const h = el.clientHeight || 300;
          renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
          if (!movido) { const d = encuadrar(camera.aspect); controls.maxDistance = Math.max(controls.maxDistance, d * 2); }
        };
        ajustar();
        const ro = new ResizeObserver(ajustar);
        ro.observe(el);
        // Tocar (sin arrastrar) elige el pasillo.
        const ray = new THREE.Raycaster();
        let inicio = null;
        const abajo = (ev) => { inicio = { x: ev.clientX, y: ev.clientY }; };
        const arriba = (ev) => {
          if (!inicio || Math.hypot(ev.clientX - inicio.x, ev.clientY - inicio.y) > 8) return;
          const r = renderer.domElement.getBoundingClientRect();
          ray.setFromCamera(new THREE.Vector2(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1), camera);
          const hit = ray.intersectObjects(tocables, false)[0];
          if (hit) estado.current.onElegir?.(hit.object.userData.id);
        };
        renderer.domElement.addEventListener("pointerdown", abajo);
        renderer.domElement.addEventListener("pointerup", arriba);
        let frame = 0;
        const loop = () => { controls.update(); renderer.render(scene, camera); frame = requestAnimationFrame(loop); };
        loop();
        estado.current.marcos = marcos;
        limpiar = () => {
          cancelAnimationFrame(frame);
          ro.disconnect();
          renderer.domElement.removeEventListener("pointerdown", abajo);
          renderer.domElement.removeEventListener("pointerup", arriba);
          controls.dispose();
          scene.traverse((o) => { o.geometry?.dispose?.(); if (o.material) { o.material.map?.dispose?.(); o.material.dispose?.(); } });
          renderer.dispose();
          renderer.domElement.remove();
        };
      } catch (e) { if (vivo) setError(String(e?.message || e)); }
    })();
    return () => { vivo = false; limpiar(); };
  }, [plano]);

  estado.current.onElegir = onElegir;
  useEffect(() => { for (const [id, m] of estado.current.marcos || []) m.visible = id === elegido; }, [elegido, plano]);

  if (error) return <p className="form-notice small">Este equipo no puede mostrar la vista 3D ({error}). Usá la lista de pasillos de abajo.</p>;
  return <div className="d3-escena" ref={caja} role="img" aria-label="Maqueta 3D del depósito: tocá un pasillo para ver su lista" />;
}
