// 7/12 (Felipe: «el fichero adentro de la app, con su estilo, no la página azul»): Depósito → Fichar propio.
// Pensado para la compu o tablet compartida de Expedición: primero se elige el nombre de la lista, después PIN y cara,
// y vuelve a la lista para el próximo. Registrarse es un paso aparte. Servidor: lib/fichar.mjs (action 'fichar').
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { adminFetch } from "./admin-api.mjs";
import { abrirCamara, cargarCaras, leerCara, leerUbicacion } from "./fichar-camara.js";
import { CONSENTIMIENTO, TEXTO_BOTON, filtrarPersonas } from "./fichar.mjs";

async function llamar(body) {
  const response = await adminFetch({ action: "fichar", ...body });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "No se pudo completar.");
  return data;
}

function Camara({ videoRef, activa, onError }) {
  useEffect(() => {
    if (!activa || !videoRef.current) return undefined;
    let cerrar = null;
    let vivo = true;
    abrirCamara(videoRef.current).then((stop) => { if (vivo) cerrar = stop; else stop(); }).catch((error) => onError(error?.name === "NotAllowedError" ? "La cámara está bloqueada. Permitila en el navegador para poder fichar." : error.message || "No se pudo abrir la cámara."));
    cargarCaras().catch(() => onError("No se pudo cargar el reconocimiento de cara. Revisá la conexión y volvé a entrar."));
    return () => { vivo = false; cerrar?.(); };
  }, [activa, videoRef, onError]);
  return <div className="fichar-video"><video ref={videoRef} autoPlay muted playsInline aria-label="Cámara para verificar tu cara" /></div>;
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
          <Camara videoRef={videoRef} activa={Boolean(dia)} onError={setError} />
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

function Registro({ depositos, depositoInicial, onListo, onVolver }) {
  const videoRef = useRef(null);
  const [form, setForm] = useState({ nombre: "", pin: "", pin2: "", consentimiento: false, deposito: depositoInicial || depositos[0] || "" });
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));
  const enviar = async (event) => {
    event.preventDefault();
    if (String(form.nombre).trim().split(/\s+/).length < 2) { setError("Poné nombre y apellido."); return; }
    if (!/^\d{4}$/.test(form.pin)) { setError("El PIN tiene que ser de 4 números."); return; }
    if (form.pin !== form.pin2) { setError("Los dos PIN no son iguales."); return; }
    if (!form.consentimiento) { setError("Para registrarte tenés que aceptar el uso del rostro."); return; }
    setError("");
    try {
      setBusy("Mirá a la cámara…");
      const rostro = await leerCara(videoRef.current, { veces: 5, intentos: 20 });
      setBusy("Guardando…");
      const r = await llamar({ op: "registrar", nombre: form.nombre, pin: form.pin, consentimiento: true, rostro, deposito: form.deposito });
      onListo(`Listo, ${r.persona.nombre}: ya estás registrado. Elegí tu nombre para fichar.`);
    } catch (e) { setError(e.message); setBusy(""); }
  };
  return (
    <form className="fichar-card" onSubmit={enviar}>
      <button type="button" className="ghost fichar-volver" onClick={onVolver}>← Volver a la lista</button>
      <h3>Registrarme</h3>
      <p className="muted small">Una sola vez. Si ya te registraste, volvé y elegí tu nombre.</p>
      <label>Nombre y apellido<input value={form.nombre} onChange={set("nombre")} maxLength={60} autoComplete="name" /></label>
      <div className="fichar-dos">
        <label>PIN de 4 números<input type="password" inputMode="numeric" maxLength={4} value={form.pin} onChange={(e) => setForm((f) => ({ ...f, pin: e.target.value.replace(/\D/g, "").slice(0, 4) }))} /></label>
        <label>Repetí el PIN<input type="password" inputMode="numeric" maxLength={4} value={form.pin2} onChange={(e) => setForm((f) => ({ ...f, pin2: e.target.value.replace(/\D/g, "").slice(0, 4) }))} /></label>
      </div>
      {depositos.length > 1 && (
        <label>Depósito<select value={form.deposito} onChange={set("deposito")}>{depositos.map((d) => <option key={d}>{d}</option>)}</select></label>
      )}
      <Camara videoRef={videoRef} activa onError={setError} />
      <label className="fichar-check"><input type="checkbox" checked={form.consentimiento} onChange={set("consentimiento")} /> <span>{CONSENTIMIENTO}</span></label>
      <button type="submit" className="primary fichar-principal" disabled={Boolean(busy)}>Registrarme</button>
      {busy && <p className="muted" role="status">{busy}</p>}
      {error && <p className="fichar-error" role="alert">{error}</p>}
    </form>
  );
}

export default function FicharApp({ deposito = "" }) {
  const [personas, setPersonas] = useState(null);
  const [depositos, setDepositos] = useState([]);
  const [error, setError] = useState("");
  const [buscar, setBuscar] = useState("");
  const [paso, setPaso] = useState({ tipo: "lista" });
  const [aviso, setAviso] = useState("");
  const cargar = useCallback(() => llamar({ op: "personas" }).then((r) => { setPersonas(r.personas || []); setDepositos(r.depositos || []); setError(""); }).catch((e) => { setError(e.message); setPersonas([]); }), []);
  useEffect(() => { cargar(); }, [cargar]);
  useEffect(() => { if (!aviso) return undefined; const t = setTimeout(() => setAviso(""), 6000); return () => clearTimeout(t); }, [aviso]);
  const lista = useMemo(() => filtrarPersonas(personas || [], buscar, deposito), [personas, buscar, deposito]);
  const listo = (texto) => { setAviso(texto); setBuscar(""); setPaso({ tipo: "lista" }); cargar(); };
  const titulo = deposito ? `Fichero · ${deposito}` : "Fichero";
  return (
    <section className="fichar" aria-label="Fichar">
      <h2 className="fichar-titulo">{titulo}</h2>
      {aviso && <p className="fichar-ok" role="status">{aviso}</p>}
      {paso.tipo === "marcar" ? <Marcar persona={paso.persona} onListo={listo} onVolver={() => setPaso({ tipo: "lista" })} />
        : paso.tipo === "registro" ? <Registro depositos={depositos} depositoInicial={deposito} onListo={listo} onVolver={() => setPaso({ tipo: "lista" })} />
          : (
            <div className="fichar-card">
              <label className="fichar-buscar">¿Quién sos?
                <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscá tu nombre" autoComplete="off" />
              </label>
              {personas === null ? <p className="muted">Cargando…</p> : (
                <div className="fichar-nombres">
                  {lista.map((p) => <button key={p.id} type="button" className="secondary" onClick={() => setPaso({ tipo: "marcar", persona: p })}>{p.nombre}</button>)}
                  {!lista.length && <p className="muted">{personas.length ? "No encontré ese nombre." : "Todavía no hay nadie registrado en el fichero nuevo."}</p>}
                </div>
              )}
              <button type="button" className="ghost fichar-nuevo" onClick={() => setPaso({ tipo: "registro" })}>Es mi primera vez: registrarme</button>
              {error && <p className="fichar-error" role="alert">{error}</p>}
            </div>
          )}
    </section>
  );
}
