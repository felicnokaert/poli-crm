import { useEffect, useMemo, useRef, useState } from "react";
import { conteoDb } from "./conteo-db.js";
import { ubicacionesDe, ubicDeposito } from "./preparar.mjs";
import { armarDeposito, colorFamilia } from "./deposito3d.mjs";
import { useZonasDeposito } from "../hooks/useZonasDeposito.js";
import { zonasDe } from "./zonas-deposito.mjs";
import { maquetaPlano, planoBase } from "./deposito3d-plano.mjs";
import { COLOR_ISO, COLOR_POLIOL, COLOR_TAMBOR, bultosDe, sinMedidas } from "./deposito3d-carga.mjs";
import { cargarZipnova, conRespaldoZipnova } from "../zipnova.mjs";
import { EditorPlano } from "./EditorPlano.jsx";
import { GALPONES, MEDIDAS_ESTANDAR, medidasDe } from "./deposito3d-config.mjs";
import { latestCounts, stockNow, depotSlot } from "../stock-model.mjs";
import { readPages } from "../read-pages.mjs";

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

const leerTodo = (build) => readPages(build, { max: 20000 });

// 02/12: el plano editado se guarda en la base del CRM (deposito_layout: la lee el equipo, la escriben Jefe de depósito y
// administradores). Mientras la tabla no exista, queda en este equipo y se avisa.
const CLAVE_PLANO = (dep) => `poliplast-plano-deposito:${dep}`;
function usePlanoGuardado(supabase, dep) {
  const [guardado, setGuardado] = useState(() => { try { return JSON.parse(localStorage.getItem(CLAVE_PLANO(dep)) || "null"); } catch { return null; } });
  const [enBase, setEnBase] = useState(true);
  useEffect(() => {
    let vivo = true;
    try { setGuardado(JSON.parse(localStorage.getItem(CLAVE_PLANO(dep)) || "null")); } catch { setGuardado(null); }
    if (!supabase?.from) return undefined;
    supabase.from("deposito_layout").select("plano").eq("deposito", dep).maybeSingle().then(({ data, error }) => {
      if (!vivo) return;
      if (error) { setEnBase(false); return; }
      setEnBase(true);
      if (data?.plano?.objetos) { setGuardado(data.plano); try { localStorage.setItem(CLAVE_PLANO(dep), JSON.stringify(data.plano)); } catch { /* */ } }
    }, () => { if (vivo) setEnBase(false); });
    return () => { vivo = false; };
  }, [supabase, dep]);
  const guardar = async (plano, quien = "") => {
    try { localStorage.setItem(CLAVE_PLANO(dep), JSON.stringify(plano)); } catch { /* */ }
    setGuardado(plano);
    if (!supabase?.from) return "Guardado en este equipo (sin conexión).";
    const { error } = await supabase.from("deposito_layout").upsert({ deposito: dep, plano, updated_at: new Date().toISOString(), updated_by: quien || null }, { onConflict: "deposito" });
    if (error) return /does not exist|schema cache/i.test(error.message || "") ? "Guardado solo en este equipo: falta crear la tabla del plano en la base (lo aprueba Felipe)." : /row-level|policy|permission/i.test(error.message || "") ? "No se guardó en la base: solo el Jefe de depósito o un administrador." : `No se guardó en la base: ${error.message}`;
    return "";
  };
  return { guardado, guardar, enBase };
}

export function Deposito3D({ supabase = null, deposito = "", puedeEditar = false, quien = "" }) {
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
        // 02/12 (stock real dibujado): unidad, presentación y medidas de caja de cada SKU (Stock → Clasificar)
        let skuCfg = new Map();
        if (supabase?.from) {
          const lectura = async (cols) => leerTodo(() => supabase.from("stock_sku_config").select(cols).order("sku"));
          try { skuCfg = new Map((await lectura("sku,um,presentacion,caja_alto_cm,caja_ancho_cm,caja_largo_cm,unidades_por_caja")).map((f) => [String(f.sku || "").trim().toUpperCase(), f])); }
          catch { try { skuCfg = new Map((await lectura("sku,um,presentacion")).map((f) => [String(f.sku || "").trim().toUpperCase(), f])); } catch { /* sin clasificación: medidas habituales */ } }
        }
        if (supabase?.from) {
          try {
            const filas = await leerTodo(() => supabase.from("catalog_variants").select("sku,catalog_products(family)").eq("active", true).order("sku"));
            familias = new Map(filas.map((f) => [String(f.sku || "").trim().toUpperCase(), f.catalog_products?.family || ""]));
          } catch { /* sin catálogo: «Sin familia» */ }
        }
        // 02/12: medidas del paquete de Zipnova como respaldo (la unidad, cuando el SKU no tiene medidas de caja)
        const zipnova = await cargarZipnova();
        if (vivo) setDatos({ conteos: stockNow(latestCounts(logs)), ubicCruda: cfg || {}, familias, skuCfg, zipnova });
      } catch (error) { if (vivo) setDatos({ error: String(error?.message || error) }); }
    })();
    return () => { vivo = false; };
  }, [supabase]);

  // 03/12 (Diego): las zonas de «Zonas del depósito», cada una con su color
  const zonasHook = useZonasDeposito(supabase);
  const zonasDep = useMemo(() => zonasDe(zonasHook.config || {}, dep), [zonasHook.config, dep]);
  const coloresZona = useMemo(() => Object.fromEntries(zonasDep.map((z) => [z.codigo, z.color])), [zonasDep]);
  const modelo = useMemo(() => (datos && !datos.error && zonasHook.config
    ? armarDeposito({ conteos: datos.conteos, dep, ubic: ubicacionesDe(ubicDeposito(datos.ubicCruda, dep)), familiaDe: (sku) => datos.familias.get(sku) || "", slotDe: depotSlot, zonasDep })
    : null), [datos, dep, zonasDep, zonasHook.config]);
  // 02/12: el plano (el guardado o el de fábrica) y lo que dibuja el 3D a partir de él
  const original = useMemo(() => planoBase(dep, medidas, GALPONES[dep] || null), [dep, medidas]);
  const { guardado, guardar, enBase } = usePlanoGuardado(supabase, dep);
  const plano = guardado?.objetos ? guardado : original;
  const [editando, setEditando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [avisoPlano, setAvisoPlano] = useState("");
  const configDe = useMemo(() => { const m = datos?.skuCfg || new Map(); const z = datos?.zipnova || new Map(); return (sku) => { const k = String(sku || "").trim().toUpperCase(); return conRespaldoZipnova(m.get(k) || {}, z.get(k)); }; }, [datos]);
  const dibujo = useMemo(() => (modelo ? maquetaPlano(modelo, medidas, plano, { configDe }) : null), [modelo, medidas, plano, configDe]);
  const todosProductos = useMemo(() => (modelo ? [...modelo.zonas.flatMap((z) => z.pasillos.flatMap((p) => p.productos)), ...modelo.sinUbicar.flatMap((f) => f.productos)] : []), [modelo]);
  const faltanMedidas = useMemo(() => sinMedidas(todosProductos, configDe), [todosProductos, configDe]);
  const leyenda = useMemo(() => [...new Set(todosProductos.filter((p) => bultosDe(p, configDe(p.sku)).forma === "caja").map((p) => p.familia))].slice(0, 16), [todosProductos, configDe]);
  // 02/12: las listas salen del dibujo (con lo ubicado a mano en su lugar)
  const todos = dibujo?.listas || (modelo ? [...modelo.zonas.flatMap((z) => z.pasillos), ...modelo.sinUbicar] : []);
  const actual = todos.find((p) => p.id === elegido) || null;
  useEffect(() => { setElegido(""); setEditando(false); setAvisoPlano(""); }, [dep]);

  return (
    <section className="panel deposito-3d">
      <div className="panel-head">
        <div><h2 className="visually-hidden">Depósito 3D</h2>
          {/* 02/12 (Felipe): las medidas y el plano solo los tocan Felipe y Diego */}
          {puedeEditar ? <p className="muted small">Racks de {medidas.niveles} niveles con medidas estándar (cambialas en «Medidas»).</p> : null}</div>
      </div>
      <div className="segmented" role="tablist" aria-label="Depósito">
        {DEPOS.map(([id, nombre]) => <button key={id} type="button" role="tab" aria-selected={dep === id} className={dep === id ? "selected" : ""} onClick={() => setDep(id)}>{nombre}</button>)}
      </div>
      {!datos ? <p className="muted">Leyendo conteos y ubicaciones…</p> : datos.error ? <p className="form-notice">No se pudo leer la app de conteo ({datos.error}).</p> : (
        <>
          <p className="small d3-resumen">{modelo.total} productos contados · {modelo.ubicados} con zona y pasillo · {dibujo ? dibujo.sinUbicar : modelo.total - modelo.ubicados} sin ubicar{modelo.total && modelo.ubicados === 0 && (dibujo ? dibujo.sinUbicar : 1) > 0 ? " (todavía no hay zonas y pasillos asignados: se asignan en Stock → Clasificar)" : ""}</p>
          {puedeEditar && !editando ? <div className="d3-editar-fila"><button type="button" className="secondary" onClick={() => { setEditando(true); setAvisoPlano(""); }}>✏️ Editar el plano</button>{!enBase ? <span className="muted small">(por ahora se guarda en este equipo)</span> : null}{avisoPlano ? <span className="small">{avisoPlano}</span> : null}</div> : null}
          {editando ? (
            <EditorPlano key={`${dep}-${guardado ? "g" : "o"}`} modelo={modelo} plano={plano} original={original} medidas={medidas} guardando={guardando} aviso={avisoPlano}
              onSalir={() => setEditando(false)}
              onGuardar={async (nuevo) => { setGuardando(true); const msg = await guardar(nuevo, quien); setGuardando(false); setAvisoPlano(msg || "Plano guardado."); if (!msg || msg.startsWith("Guardado")) setEditando(false); }} />
          ) : null}
          <Escena key={`${dep}-${JSON.stringify(plano).length}-${plano.objetos.length}-${JSON.stringify(coloresZona)}`} plano={dibujo} colores={coloresZona} elegido={elegido} onElegir={setElegido} />
          <p className="muted small">Girá con un dedo (o el mouse), acercá con dos dedos (o la rueda) y tocá un pasillo para ver qué hay.</p>
          {actual ? <ListaPasillo pasillo={actual} configDe={configDe} onCerrar={() => setElegido("")} /> : null}
          {/* 02/12: qué es cada color, y lo que falta medir */}
          {zonasDep.length ? <div className="d3-leyenda d3-leyenda-zonas" aria-label="Zonas">{zonasDep.filter((z) => z.activa).map((z) => <span key={z.codigo} className="d3-ley" title={z.descripcion || undefined}><i className="d3-ley-zona" style={{ background: z.color }} />{z.nombre || `Zona ${z.codigo}`}</span>)}</div> : <p className="muted small">{dep === "mdq" ? "Mar del Plata todavía no tiene zonas cargadas (se cargan en Stock → Clasificar → Zonas del depósito)." : ""}</p>}
          <div className="d3-leyenda" aria-label="Colores">
            <span className="d3-ley"><i style={{ background: COLOR_ISO }} />Tambor isocianato</span>
            <span className="d3-ley"><i style={{ background: COLOR_POLIOL }} />Tambor poliol</span>
            <span className="d3-ley"><i style={{ background: COLOR_TAMBOR }} />Otros tambores</span>
            {leyenda.map((f) => <span key={f} className="d3-ley"><i style={{ background: colorFamilia(f) }} />{f}</span>)}
          </div>
          {faltanMedidas.length ? (
            <details className="d3-sin-medidas">
              <summary>{faltanMedidas.length} {faltanMedidas.length === 1 ? "producto" : "productos"} sin medidas (se dibujan como caja genérica)</summary>
              <p className="muted small">Cargá la unidad o las medidas de la caja (alto, ancho, profundidad y unidades por caja) en Stock → Clasificar. Si toda una marca usa la misma caja (p. ej. Penosil), marcalos juntos y aplicalo una vez.</p>
              <ul>{faltanMedidas.slice(0, 80).map((p) => <li key={p.sku}><b>{p.sku}</b> {p.nombre !== p.sku ? p.nombre : ""} <span className="muted small">· {p.familia}</span></li>)}</ul>
            </details>
          ) : null}
          {puedeEditar ? <details className="d3-medidas">
            <summary>Medidas ({medidas.niveles} niveles · {String(medidas.alto).replace(".", ",")} m de alto · pasillo {String(medidas.pasillo).replace(".", ",")} m)</summary>
            <p className="muted small">Estándar hasta que lleguen las medidas reales: módulo de 2,70 m (2 pallets Arlog de 1,00 × 1,20 por nivel) + 0,10 m de columna. Lo que cambies acá queda guardado en este navegador.</p>
            <div className="d3-medidas-grid">
              {CAMPOS.map(([campo, etiqueta]) => (
                <label key={campo}>{etiqueta}<input type="number" inputMode="decimal" step={campo === "niveles" ? 1 : 0.05} min={campo === "niveles" ? 1 : 0.05} value={propias[dep]?.[campo] ?? medidas[campo]} onChange={(e) => cambiarMedida(campo, e.target.value)} /></label>
              ))}
            </div>
            <button type="button" className="ghost" onClick={medidasEstandar}>Volver a las estándar ({MEDIDAS_ESTANDAR.alto} m, {MEDIDAS_ESTANDAR.niveles} niveles, pasillo {String(MEDIDAS_ESTANDAR.pasillo).replace(".", ",")} m)</button>
          </details> : null}
          <details className="d3-indice">
            <summary>Todos los pasillos ({todos.length})</summary>
            <div className="d3-chips">{todos.map((p) => <button key={p.id} type="button" className={`d3-chip${p.id === elegido ? " on" : ""}`} onClick={() => setElegido(p.id)}>{p.zona === "Sin ubicar" ? p.num : `${p.zona}-${p.num}`} <b>{p.productos.length}</b></button>)}</div>
          </details>
        </>
      )}
    </section>
  );
}

function ListaPasillo({ pasillo, onCerrar, configDe = () => ({}) }) {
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
                <span className="d3-prod"><span>{p.nombre}<br /><span className="muted small">{p.sku}{p.prep ? ` · ${p.prep}` : ""}</span></span><b>{qty(p.cantidad)} {p.unidad}{(() => { const b = bultosDe(p, configDe(p.sku)); return b.n ? <span className="muted small"> · {b.n} {b.forma === "tambor" ? (b.n === 1 ? "tambor" : "tambores") : b.n === 1 ? "caja" : "cajas"}{b.forma === "caja" && b.porCaja > 1 ? ` de ${b.porCaja}` : ""}</span> : null; })()}</b></span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

// La escena: se arma con Three.js importado recién acá. Si el equipo no tiene WebGL, queda la lista de pasillos.
// 02/12: realista (ver deposito3d-escena.js) + modo «Caminar por el pasillo» con la cámara a la altura de una persona.
const OJOS = 1.65;
function Escena({ plano, colores = {}, elegido, onElegir }) {
  const caja = useRef(null);
  const estado = useRef({});
  const [error, setError] = useState("");
  const [caminando, setCaminando] = useState(false);

  useEffect(() => {
    let vivo = true;
    let limpiar = () => {};
    (async () => {
      try {
        const THREE = await import("three");
        const { OrbitControls } = await import("three/examples/jsm/controls/OrbitControls.js");
        const { construirEscena } = await import("./deposito3d-escena.js");
        if (!vivo || !caja.current) return;
        const el = caja.current;
        const oscuro = document.documentElement.dataset.theme === "dark" || (!document.documentElement.dataset.theme && window.matchMedia?.("(prefers-color-scheme: dark)").matches);
        // En el celular: sin sombras y con menos píxeles, para ir a 30 cuadros por segundo o más.
        const chico = (el.clientWidth || 400) < 760;
        const renderer = new THREE.WebGLRenderer({ antialias: !chico, alpha: true, powerPreference: "high-performance" });
        renderer.setPixelRatio(Math.min(chico ? 1.5 : 2, window.devicePixelRatio || 1));
        renderer.shadowMap.enabled = !chico;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        el.appendChild(renderer.domElement);
        const scene = new THREE.Scene();
        scene.fog = new THREE.Fog(oscuro ? 0x1f1f23 : 0xeef0ee, plano.edificio ? 80 : 40, plano.edificio ? 260 : 160);
        const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 400);
        const centro = new THREE.Vector3(plano.ancho / 2, plano.alto * 0.3, plano.largo / 2);
        const direccion = new THREE.Vector3(-0.3, 0.75, 1).normalize();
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
        // 02/12 (Felipe): «que no se pueda alejar tanto ni mover libre tipo Google Maps».
        // Vista aérea con límites: el galpón siempre queda a la vista.
        const limitesAerea = (d) => {
          controls.minDistance = Math.max(4, d * 0.3);
          controls.maxDistance = d * 1.25;
          controls.minPolarAngle = 0; controls.maxPolarAngle = Math.PI / 2.6;
          controls.enablePan = true; controls.enableZoom = true; controls.rotateSpeed = 1;
        };
        let distAerea = dist;
        limitesAerea(distAerea);
        // El punto al que se mira nunca sale del galpón (paneo limitado).
        const acotar = () => {
          const t = controls.target;
          if (estado.current.caminando) {
            const p = camera.position; const nx = Math.min(Math.max(p.x, 0.4), plano.ancho - 0.4); const nz = Math.min(Math.max(p.z, 0.4), plano.largo - 0.4);
            if (nx !== p.x || nz !== p.z) { t.x += nx - p.x; t.z += nz - p.z; p.x = nx; p.z = nz; }
            return;
          }
          const x = Math.min(Math.max(t.x, 0), plano.ancho); const z = Math.min(Math.max(t.z, 0), plano.largo); const y = Math.min(Math.max(t.y, 0), plano.alto || 6);
          if (x !== t.x || y !== t.y || z !== t.z) { camera.position.x += x - t.x; camera.position.y += y - t.y; camera.position.z += z - t.z; t.set(x, y, z); }
        };
        controls.addEventListener("start", () => { movido = true; });
        // Luz: cielo + una luz principal con sombra suave (solo compu)
        scene.add(new THREE.HemisphereLight(0xffffff, oscuro ? 0x2a2a2a : 0x8a8a8a, oscuro ? 0.9 : 1.1));
        const sol = new THREE.DirectionalLight(0xffffff, 1.4);
        sol.position.set(centro.x - 12, 30, centro.z + 18);
        sol.target.position.copy(centro);
        sol.castShadow = !chico;
        if (!chico) {
          sol.shadow.mapSize.set(1024, 1024);
          const r = Math.max(plano.ancho, plano.largo) / 2 + 6;
          Object.assign(sol.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 90 });
          sol.shadow.radius = 4;
          sol.shadow.bias = -0.0005;
        }
        scene.add(sol, sol.target);
        const armado = construirEscena(THREE, scene, plano, { oscuro, sombras: !chico, colores });
        estado.current.marcos = armado.marcos;
        estado.current.pasillos = armado.pasillos;
        // 02/12 (Felipe: «caminar más como Google Maps»): sin flechas. Se entra por el frente a la altura de una persona;
        // arrastrando se mira para cualquier lado y tocando el piso se va hasta ahí.
        estado.current.caminar = () => {
          estado.current.caminando = true;
          movido = true;
          const x0 = plano.ancho / 2; const z0 = plano.largo - 1.2;
          camera.position.set(x0, OJOS, z0);
          controls.target.set(x0, OJOS, z0 - 0.1);
          controls.minDistance = 0.05; controls.maxDistance = 0.2;
          controls.maxPolarAngle = Math.PI * 0.85; controls.minPolarAngle = Math.PI * 0.15;
          controls.enablePan = false; controls.enableZoom = false;
          controls.rotateSpeed = -0.35; // arrastrar = mirar (como en Google Maps)
          controls.update();
        };
        // Ir caminando (medio segundo) hasta un punto del piso, mirando para el mismo lado.
        let anim = 0;
        estado.current.irHasta = (x, z) => {
          const destino = new THREE.Vector3(Math.min(Math.max(x, 0.4), plano.ancho - 0.4), OJOS, Math.min(Math.max(z, 0.4), plano.largo - 0.4));
          const desdeP = camera.position.clone(); const mirada = new THREE.Vector3().subVectors(controls.target, camera.position);
          const t0 = performance.now();
          cancelAnimationFrame(anim);
          const paso = () => {
            const k = Math.min(1, (performance.now() - t0) / 550); const e = k < 0.5 ? 2 * k * k : 1 - ((-2 * k + 2) ** 2) / 2;
            camera.position.lerpVectors(desdeP, destino, e); controls.target.copy(camera.position).add(mirada); sucio = true;
            if (k < 1) anim = requestAnimationFrame(paso);
          };
          paso();
        };
        estado.current.salir = () => {
          // Vuelve SIEMPRE a la vista aérea predefinida (no a donde había quedado).
          estado.current.caminando = false;
          movido = false;
          controls.target.copy(centro);
          distAerea = encuadrar(camera.aspect || 1.6);
          limitesAerea(distAerea);
          controls.update();
        };
        let sucio = true;
        const ajustar = () => {
          sucio = true;
          const w = el.clientWidth || 300; const h = el.clientHeight || 300;
          renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
          if (!movido && !estado.current.caminando) { distAerea = encuadrar(camera.aspect); limitesAerea(distAerea); }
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
          const hit = ray.intersectObjects(armado.tocables, false)[0];
          if (hit) { estado.current.onElegir?.(hit.object.userData.id); return; }
          // caminando: tocar el piso = ir hasta ahí
          if (estado.current.caminando && armado.piso) {
            const suelo = ray.intersectObject(armado.piso, false)[0];
            if (suelo) estado.current.irHasta(suelo.point.x, suelo.point.z);
          }
        };
        renderer.domElement.addEventListener("pointerdown", abajo);
        renderer.domElement.addEventListener("pointerup", arriba);
        // Solo dibuja cuando algo cambia (la cámara se mueve): el celular no se calienta con la pantalla quieta.
        let frame = 0;
        controls.addEventListener("change", () => { acotar(); sucio = true; });
        estado.current.redibujar = () => { sucio = true; };
        let cuadros = 0; let desde = performance.now();
        const loop = () => {
          controls.update();
          if (sucio) { renderer.render(scene, camera); sucio = false; cuadros += 1; }
          const ahora = performance.now();
          if (ahora - desde > 1000) { el.dataset.fps = String(Math.round((cuadros * 1000) / (ahora - desde))); cuadros = 0; desde = ahora; }
          frame = requestAnimationFrame(loop);
        };
        loop();
        limpiar = () => {
          cancelAnimationFrame(frame);
          ro.disconnect();
          renderer.domElement.removeEventListener("pointerdown", abajo);
          renderer.domElement.removeEventListener("pointerup", arriba);
          controls.dispose();
          scene.traverse((o) => { o.geometry?.dispose?.(); if (o.material) { o.material.map?.dispose?.(); o.material.dispose?.(); } });
          for (const r of armado.recursos) r.dispose?.();
          renderer.dispose();
          renderer.domElement.remove();
          estado.current = {};
        };
      } catch (e) { if (vivo) setError(String(e?.message || e)); }
    })();
    return () => { vivo = false; limpiar(); setCaminando(false); };
  }, [plano]);

  estado.current.onElegir = onElegir;
  useEffect(() => { for (const [id, m] of estado.current.marcos || []) m.visible = id === elegido; estado.current.redibujar?.(); }, [elegido, plano]);

  const entrar = () => { setCaminando(true); estado.current.caminar?.(); estado.current.redibujar?.(); };
  const salir = () => { setCaminando(false); estado.current.salir?.(); estado.current.redibujar?.(); };
  if (error) return <p className="form-notice small">Este equipo no puede mostrar la vista 3D ({error}). Usá la lista de pasillos de abajo.</p>;
  return (
    <div className="d3-escena-wrap">
      {plano.fueraDeLugar ? <p className="small form-notice">{plano.fueraDeLugar} {plano.fueraDeLugar === 1 ? "producto contado no entra" : "productos contados no entran"} en los racks dibujados (su zona todavía no tiene rack en el plano, o no hay lugar). Están igual en la lista de pasillos de abajo.</p> : null}
      <div className="d3-escena" ref={caja} role="img" aria-label="Maqueta 3D del depósito: tocá un pasillo para ver su lista" />
      <div className="d3-controles">
        <div className="d3-vistas" role="group" aria-label="Vista">
          <button type="button" className={caminando ? "secondary" : "primary"} aria-pressed={!caminando} onClick={salir}>🛩️ Vista aérea</button>
          <button type="button" className={caminando ? "primary" : "secondary"} aria-pressed={caminando} onClick={entrar}>🚶 Vista persona</button>
        </div>
        {caminando ? <span className="small d3-donde">Arrastrá para mirar · tocá el piso para ir</span> : null}
      </div>
    </div>
  );
}
