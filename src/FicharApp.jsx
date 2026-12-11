// 7/12 (Felipe: «el fichero adentro de la app, con su estilo, no la página azul»): Depósito → Fichar propio.
// Pensado para la compu o el celular compartido: la persona mira a la cámara (óvalo para centrar la cara), la app la
// reconoce sola (op 'identificar') y pide el PIN para marcar; si no la reconoce, elige su nombre de la lista. Al
// terminar vuelve al inicio para el próximo. Registrarse es un paso aparte. Servidor: lib/fichar.mjs (action 'fichar').
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { adminFetch } from "./admin-api.mjs";
import { abrirCamara, cargarCaras, leerCara, leerUbicacion, mirarCara } from "./fichar-camara.js";
import { CONSENTIMIENTO, TEXTO_BOTON, filtrarPersonas, guiaCara } from "./fichar.mjs";

async function llamar(body) {
  const response = await adminFetch({ action: "fichar", ...body });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "No se pudo completar.");
  return data;
}

// Guía en vivo para el óvalo (cada ~0,6 s mira dónde está la cara, sin leerla). `pausa` la frena mientras se lee.
function useGuia(videoRef, activa, pausa) {
  const [guia, setGuia] = useState({ ok: false, texto: "Poné tu cara dentro del óvalo" });
  const pausaRef = useRef(pausa);
  pausaRef.current = pausa;
  useEffect(() => {
    if (!activa) return undefined;
    let vivo = true;
    let timer = null;
    const paso = async () => {
      if (!vivo) return;
      if (!pausaRef.current) {
        try { const cara = await mirarCara(videoRef.current, { conDescriptor: false }); if (vivo) setGuia(guiaCara(cara)); } catch { /* todavía cargando */ }
      }
      timer = setTimeout(paso, 600);
    };
    timer = setTimeout(paso, 800);
    return () => { vivo = false; clearTimeout(timer); };
  }, [activa, videoRef]);
  return guia;
}

function Camara({ videoRef, activa, onError, guia }) {
  useEffect(() => {
    if (!activa || !videoRef.current) return undefined;
    let cerrar = null;
    let vivo = true;
    abrirCamara(videoRef.current).then((stop) => { if (vivo) cerrar = stop; else stop(); }).catch((error) => onError(error?.name === "NotAllowedError" ? "La cámara está bloqueada. Permitila en el navegador para poder fichar." : error.message || "No se pudo abrir la cámara."));
    cargarCaras().catch(() => onError("No se pudo cargar el reconocimiento de cara. Revisá la conexión y volvé a entrar."));
    return () => { vivo = false; cerrar?.(); };
  }, [activa, videoRef, onError]);
  return (
    <div className="fichar-camara">
      <div className="fichar-video">
        <video ref={videoRef} autoPlay muted playsInline aria-label="Cámara para verificar tu cara" />
        <div className={`fichar-ovalo${guia?.ok ? " ok" : ""}`} aria-hidden="true" />
      </div>
      {guia && <p className={`fichar-guia${guia.ok ? " ok" : ""}`} role="status">{guia.texto}</p>}
    </div>
  );
}

function Pasos({ marcas }) {
  const de = (tipo) => marcas.find((m) => m.tipo === tipo)?.hora;
  const pasos = [["Entrada", de("Entrada")], ["Almuerzo", de("Salida almuerzo") ? `${de("Salida almuerzo")}${de("Vuelta almuerzo") ? ` a ${de("Vuelta almuerzo")}` : " (afuera)"}` : ""], ["Salida", de("Salida")]];
  return (
    <ol className="fichar-pasos">
      {pasos.map(([nombre, hora]) => <li key={nombre} className={hora ? "hecho" : ""}><span>{nombre}</span><b>{hora ? `${hora} ✓` : "—"}</b></li>)}
    </ol>
  );
}

function Marcar({ persona, onListo, onVolver }) {
  const videoRef = useRef(null);
  const [dia, setDia] = useState(null);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const guia = useGuia(videoRef, Boolean(dia) && !dia?.terminado, Boolean(busy));
  const cargar = useCallback(() => llamar({ op: "hoy", personaId: persona.id }).then(setDia).catch((e) => setError(e.message)), [persona.id]);
  useEffect(() => { cargar(); }, [cargar]);
  const marcar = async (tipo) => {
    if (!/^\d{4}$/.test(pin)) { setError("Escribí tu PIN de 4 números."); return; }
    setError("");
    try {
      setBusy("Mirá a la cámara…");
      const rostro = await leerCara(videoRef.current);
      setBusy("Leyendo la ubicación…");
      const ubicacion = await leerUbicacion();
      setBusy("Guardando…");
      const r = await llamar({ op: "marcar", personaId: persona.id, tipo, pin, rostro, ...ubicacion });
      onListo(`Listo, ${persona.nombre.split(" ")[0]}: ${TEXTO_BOTON[tipo].toLowerCase()} a las ${r.hora}.`);
    } catch (e) {
      setError(e.message); setPin(""); setBusy("");
    }
  };
  const permitidos = dia?.permitidos || [];
  return (
    <div className="fichar-card">
      <button type="button" className="ghost fichar-volver" onClick={onVolver}>← No soy {persona.nombre.split(" ")[0]}</button>
      <h3>{persona.nombre}</h3>
      {dia ? <Pasos marcas={dia.marcas || []} /> : <p className="muted">Cargando lo de hoy…</p>}
      {dia?.terminado ? <p className="fichar-ok" role="status">Ya marcaste la salida de hoy. ¡Hasta mañana!</p> : (
        <>
          <Camara videoRef={videoRef} activa={Boolean(dia)} onError={setError} guia={guia} />
          <label className="fichar-pin">Tu PIN
            <input type="password" inputMode="numeric" autoComplete="off" maxLength={4} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))} disabled={Boolean(busy)} />
          </label>
          <div className="fichar-acciones">
            {dia?.siguiente && permitidos.includes(dia.siguiente) && (
              <button type="button" className="primary fichar-principal" disabled={Boolean(busy)} onClick={() => marcar(dia.siguiente)}>{TEXTO_BOTON[dia.siguiente]}</button>
            )}
            {permitidos.filter((t) => t !== dia?.siguiente).map((t) => (
              <button key={t} type="button" className="secondary" disabled={Boolean(busy)} onClick={() => marcar(t)}>{TEXTO_BOTON[t]}</button>
            ))}
          </div>
        </>
      )}
      {busy && <p className="muted" role="status">{busy}</p>}
      {error && <p className="fichar-error" role="alert">{error}</p>}
    </div>
  );
}

function Registro({ depositos, planilla = [], depositoInicial, onListo, onVolver }) {
  const videoRef = useRef(null);
  // 7/12: quien ya fichaba en la planilla vieja elige su nombre (así queda unido a su historial); si no está, lo escribe.
  const [form, setForm] = useState({ usuarioId: "", nombre: "", pin: "", pin2: "", consentimiento: false, deposito: depositoInicial || depositos[0] || "" });
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const guia = useGuia(videoRef, true, Boolean(busy));
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));
  const enviar = async (event) => {
    event.preventDefault();
    if (planilla.length && form.usuarioId === "") { setError("Elegí tu nombre de la lista (o «No estoy en la lista»)."); return; }
    if (form.usuarioId === "nuevo" || !planilla.length) {
      if (String(form.nombre).trim().split(/\s+/).length < 2) { setError("Poné nombre y apellido."); return; }
    }
    if (!/^\d{4}$/.test(form.pin)) { setError("El PIN tiene que ser de 4 números."); return; }
    if (form.pin !== form.pin2) { setError("Los dos PIN no son iguales."); return; }
    if (!form.consentimiento) { setError("Para registrarte tenés que aceptar el uso del rostro."); return; }
    setError("");
    try {
      setBusy("Mirá a la cámara…");
      const rostro = await leerCara(videoRef.current, { veces: 5, intentos: 20 });
      setBusy("Guardando…");
      const r = await llamar({ op: "registrar", usuarioId: form.usuarioId && form.usuarioId !== "nuevo" ? form.usuarioId : "", nombre: form.nombre, pin: form.pin, consentimiento: true, rostro, deposito: form.deposito });
      onListo(`Listo, ${r.persona.nombre}: ya estás registrado. Elegí tu nombre para fichar.`);
    } catch (e) { setError(e.message); setBusy(""); }
  };
  return (
    <form className="fichar-card" onSubmit={enviar}>
      <button type="button" className="ghost fichar-volver" onClick={onVolver}>← Volver a la lista</button>
      <h3>Registrarme</h3>
      <p className="muted small">Una sola vez. Si ya te registraste, volvé y elegí tu nombre.</p>
      {planilla.length > 0 && (
        <label>¿Quién sos?
          <select value={form.usuarioId} onChange={set("usuarioId")}>
            <option value="">Elegí tu nombre…</option>
            {planilla.map((p) => <option key={p.usuarioId} value={p.usuarioId}>{p.nombre}</option>)}
            <option value="nuevo">No estoy en la lista</option>
          </select>
        </label>
      )}
      {(!planilla.length || form.usuarioId === "nuevo") && <label>Nombre y apellido<input value={form.nombre} onChange={set("nombre")} maxLength={60} autoComplete="name" /></label>}
      <div className="fichar-dos">
        <label>PIN de 4 números<input type="password" inputMode="numeric" maxLength={4} value={form.pin} onChange={(e) => setForm((f) => ({ ...f, pin: e.target.value.replace(/\D/g, "").slice(0, 4) }))} /></label>
        <label>Repetí el PIN<input type="password" inputMode="numeric" maxLength={4} value={form.pin2} onChange={(e) => setForm((f) => ({ ...f, pin2: e.target.value.replace(/\D/g, "").slice(0, 4) }))} /></label>
      </div>
      {depositos.length > 1 && (
        <label>Depósito<select value={form.deposito} onChange={set("deposito")}>{depositos.map((d) => <option key={d}>{d}</option>)}</select></label>
      )}
      <Camara videoRef={videoRef} activa onError={setError} guia={guia} />
      <label className="fichar-check"><input type="checkbox" checked={form.consentimiento} onChange={set("consentimiento")} /> <span>{CONSENTIMIENTO}</span></label>
      <button type="submit" className="primary fichar-principal" disabled={Boolean(busy)}>Registrarme</button>
      {busy && <p className="muted" role="status">{busy}</p>}
      {error && <p className="fichar-error" role="alert">{error}</p>}
    </form>
  );
}

// 7/12 (Felipe: «pedir permiso a la ubicación exacta, como a la cámara»): apenas se abre Fichar se pide la ubicación
// precisa (así el permiso aparece junto con el de la cámara y no recién al marcar) y se muestra cómo está.
function Ubicacion() {
  const [estado, setEstado] = useState({ tipo: "pidiendo" });
  const pedir = useCallback(() => {
    setEstado({ tipo: "pidiendo" });
    leerUbicacion({ intentos: 2 }).then((u) => setEstado({ tipo: "ok", precision: u.precision })).catch((e) => setEstado({ tipo: "error", texto: e.message }));
  }, []);
  useEffect(() => { pedir(); }, [pedir]);
  if (estado.tipo === "pidiendo") return <p className="fichar-ubicacion" role="status">📍 Pidiendo tu ubicación… aceptá el permiso de «ubicación precisa».</p>;
  if (estado.tipo === "ok") {
    const buena = estado.precision <= 75;
    return <p className={`fichar-ubicacion${buena ? " ok" : " mal"}`} role="status">📍 {buena ? `Ubicación precisa activa (±${Math.round(estado.precision)} m)` : `Ubicación poco precisa (±${Math.round(estado.precision)} m): activá la «ubicación precisa» del celular`} {!buena && <button type="button" className="ghost" onClick={pedir}>Probar de nuevo</button>}</p>;
  }
  return <p className="fichar-ubicacion mal" role="alert">📍 {estado.texto} <button type="button" className="ghost" onClick={pedir}>Permitir ubicación</button></p>;
}

// Inicio para el equipo compartido: mira a la cámara y reconoce a la persona por la cara (sin elegir el nombre).
function Reconocer({ onPersona }) {
  const videoRef = useRef(null);
  const [leyendo, setLeyendo] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [vuelta, setVuelta] = useState(0);
  const enCurso = useRef(false);
  const montado = useRef(true);
  useEffect(() => () => { montado.current = false; }, []);
  const guia = useGuia(videoRef, true, leyendo);
  // 11/12 (consumo de Vercel): si la misma cara no se reconoce 3 veces seguidas, deja de preguntarle al servidor hasta
  // que la persona salga del óvalo (antes preguntaba cada 3,5 s mientras alguien quedara frente a la cámara).
  const fallos = useRef(0);
  useEffect(() => { if (!guia.ok) fallos.current = 0; }, [guia.ok]);
  useEffect(() => {
    if (!guia.ok || enCurso.current || fallos.current >= 3 || document.hidden) return;
    enCurso.current = true;
    setLeyendo(true);
    setMsg("Reconociendo…");
    (async () => {
      let reconocida = null;
      try {
        const rostro = await leerCara(videoRef.current);
        const r = await llamar({ op: "identificar", rostro });
        reconocida = r.persona || null;
        if (!reconocida) fallos.current += 1;
        if (!reconocida && montado.current) setMsg("No te reconocí. Elegí tu nombre de la lista o registrate.");
      } catch (e) {
        if (montado.current) setMsg(e.message);
      }
      if (!montado.current) return;
      if (reconocida) { onPersona(reconocida); return; }
      setLeyendo(false);
      // Espera unos segundos antes de volver a intentar (si la persona sigue frente a la cámara).
      setTimeout(() => { enCurso.current = false; if (montado.current) setVuelta((n) => n + 1); }, 3500);
    })();
  }, [guia.ok, vuelta, onPersona]);
  return (
    <>
      <p className="muted small">Mirá a la cámara: te reconoce solo y después ponés tu PIN.</p>
      <Camara videoRef={videoRef} activa onError={setError} guia={leyendo ? { ok: true, texto: msg || "Reconociendo…" } : (msg && (!guia.ok || fallos.current >= 3) ? { ok: false, texto: fallos.current >= 3 && guia.ok ? `${msg} (Salí del óvalo y volvé a entrar para probar de nuevo.)` : msg } : guia)} />
      {error && <p className="fichar-error" role="alert">{error}</p>}
    </>
  );
}

export default function FicharApp({ deposito = "" }) {
  const [personas, setPersonas] = useState(null);
  const [depositos, setDepositos] = useState([]);
  const [planilla, setPlanilla] = useState([]);
  const [error, setError] = useState("");
  const [buscar, setBuscar] = useState("");
  const [paso, setPaso] = useState({ tipo: "lista" });
  const [aviso, setAviso] = useState("");
  const [verLista, setVerLista] = useState(false);
  const elegir = useCallback((p) => { setVerLista(false); setPaso({ tipo: "marcar", persona: p }); }, []);
  const cargar = useCallback(() => llamar({ op: "personas" }).then((r) => { setPersonas(r.personas || []); setPlanilla(r.planilla || []); setDepositos(r.depositos || []); setError(""); }).catch((e) => { setError(e.message); setPersonas([]); }), []);
  useEffect(() => { cargar(); }, [cargar]);
  useEffect(() => { if (!aviso) return undefined; const t = setTimeout(() => setAviso(""), 6000); return () => clearTimeout(t); }, [aviso]);
  const lista = useMemo(() => filtrarPersonas(personas || [], buscar, deposito), [personas, buscar, deposito]);
  const listo = (texto) => { setAviso(texto); setBuscar(""); setPaso({ tipo: "lista" }); cargar(); };
  const titulo = deposito ? `Fichero · ${deposito}` : "Fichero";
  return (
    <section className="fichar" aria-label="Fichar">
      <h2 className="fichar-titulo">{titulo}</h2>
      <Ubicacion />
      {aviso && <p className="fichar-ok" role="status">{aviso}</p>}
      {paso.tipo === "marcar" ? <Marcar persona={paso.persona} onListo={listo} onVolver={() => setPaso({ tipo: "lista" })} />
        : paso.tipo === "registro" ? <Registro depositos={depositos} planilla={planilla} depositoInicial={deposito} onListo={listo} onVolver={() => setPaso({ tipo: "lista" })} />
          : (
            <div className="fichar-card">
              {personas?.length > 0 && (
                <>
                  <h3>¿Quién sos?</h3>
                  <Reconocer onPersona={elegir} />
                  <button type="button" className="secondary" aria-expanded={verLista} onClick={() => setVerLista((v) => !v)}>{verLista ? "Ocultar la lista" : "Elegir mi nombre de la lista"}</button>
                </>
              )}
              {(verLista || !personas?.length) && (
                <>
                  {personas?.length > 0 && (
                    <label className="fichar-buscar">Buscá tu nombre
                      <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Nombre o apellido" autoComplete="off" />
                    </label>
                  )}
                  {personas === null ? <p className="muted">Cargando…</p> : (
                    <div className="fichar-nombres">
                      {lista.map((p) => <button key={p.id} type="button" className="secondary" onClick={() => elegir(p)}>{p.nombre}</button>)}
                      {!lista.length && <p className="muted">{personas.length ? "No encontré ese nombre." : "Todavía no hay nadie registrado en el fichero nuevo."}</p>}
                    </div>
                  )}
                </>
              )}
              <button type="button" className="ghost fichar-nuevo" onClick={() => setPaso({ tipo: "registro" })}>Es mi primera vez: registrarme</button>
              {error && <p className="fichar-error" role="alert">{error}</p>}
            </div>
          )}
    </section>
  );
}
