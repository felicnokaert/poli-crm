// 03/12 (Felipe): RRHH → Fichero «a tiempo real» (antes Equipo → Fichero). Copia de la hoja «Fichajes» de la planilla del fichero (se lee por id) que el servidor
// renueva cada 5 minutos (y al abrir esta pantalla). Quién está adentro ahora, horas del día y de la semana, llegadas
// tarde, salidas, salidas sin marcar y distancia sospechosa (lejos del depósito). Solo Felipe y a quien se lo tilden.
// Nunca muestra PIN, token ni rostro (la hoja «Usuarios» no se lee).
import { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import { adminFetch } from "./admin-api.mjs";
import { arToday } from "./ar-date.mjs";
import { FICHERO_PLANILLA_URL, REGLAS_FICHERO, lugarTexto, tableroFichero, textoHoras } from "./fichero.mjs";

const REGLAS_KEY = "poliplast-fichero-reglas-v2"; // v2: 500 m (antes 200)
const ESTADO = { adentro: ["Adentro", "ok"], almuerzo: ["Almuerzo", "warn"], "se-fue": ["Se fue", ""], "sin-fichar": ["Sin fichar hoy", "muted"] };
const fechaCorta = (f) => { const [, m, d] = String(f).split("-"); return `${d}/${m}`; };
const leerReglas = () => { try { return { ...REGLAS_FICHERO, ...JSON.parse(localStorage.getItem(REGLAS_KEY) || "{}") }; } catch { return { ...REGLAS_FICHERO }; } };

// Pasos para conectar la planilla (solo los ve Felipe). Nunca se lee la hoja «Usuarios» (PIN y rostro).
function PasosConexion({ motivo = "" }) {
  return (
    <div className="form-notice small fichero-pasos" role="note">
      <strong>Falta conectar la planilla del fichero{motivo ? ` (${motivo})` : ""}. Pasos (una sola vez):</strong>
      <ol>
        <li>Entrá a <a href="https://console.cloud.google.com/iam-admin/serviceaccounts" target="_blank" rel="noreferrer">Google Cloud → Cuentas de servicio</a> con el proyecto «Poliplast CRM» y tocá <b>Crear cuenta de servicio</b> (nombre: «fichero-lector», sin roles).</li>
        <li>En el mismo proyecto, habilitá la <a href="https://console.cloud.google.com/apis/library/sheets.googleapis.com" target="_blank" rel="noreferrer">API de Google Sheets</a>.</li>
        <li>En la cuenta nueva: <b>Claves → Agregar clave → Crear clave nueva → JSON</b>. Se baja un archivo .json. No lo pegues en ningún chat.</li>
        <li>En <a href="https://vercel.com" target="_blank" rel="noreferrer">Vercel</a> → proyecto poli-crm → Settings → Environment Variables: nombre <code>GOOGLE_SA_JSON</code>, valor = todo el contenido del archivo .json, solo <b>Production</b>. Guardá y volvé a publicar (Redeploy).</li>
        <li>Abrí la <a href={FICHERO_PLANILLA_URL} target="_blank" rel="noreferrer">planilla del fichero</a> → <b>Compartir</b> → pegá el mail de la cuenta de servicio (termina en <code>iam.gserviceaccount.com</code>) como <b>Lector</b>.</li>
        <li>Volvé acá y tocá <b>Actualizar</b>.</li>
      </ol>
      <span className="muted">Solo se lee la hoja «Fichajes». La hoja «Usuarios» (PIN y rostro) nunca se lee ni se copia.</span>
    </div>
  );
}

export function Fichero({ supabase = null, esFelipe = false, demo = null }) {
  const [filas, setFilas] = useState(demo ? demo.filas || [] : null);
  const [estado, setEstado] = useState(demo ? demo.estado || null : null);
  const [error, setError] = useState("");
  const [copiando, setCopiando] = useState(false);
  const [reglas, setReglas] = useState(leerReglas);
  const [ahora, setAhora] = useState(Date.now());
  const [pestaña, setPestaña] = useState("ahora");

  const leer = useCallback(async () => {
    if (demo || !supabase?.from) return;
    const desde = new Date(Date.now() - 40 * 86400000).toISOString().slice(0, 10);
    const { data, error: e } = await supabase.from("equipo_fichajes").select("id,fecha,hora,at,usuario_id,nombre,tipo,deposito,distancia_m,precision_m").gte("fecha", desde).order("at").limit(5000);
    if (e) { setError(/equipo_fichajes|does not exist|schema cache/i.test(e.message) ? "Falta aplicar la migración del Fichero (20261203_equipo_fichajes.sql)." : e.message); setFilas([]); return; }
    setFilas(data || []); setAhora(Date.now());
  }, [supabase, demo]);

  const copiar = useCallback(async (force = false) => {
    if (demo) return;
    setCopiando(true);
    try {
      const r = await adminFetch({ action: "fichero", op: "sync", force });
      const body = await r.json().catch(() => ({}));
      setEstado(body);
      if (!r.ok) setError(body.error || `No se pudo copiar (${r.status}).`);
    } catch (e) { setError(String(e?.message || e)); }
    setCopiando(false);
    await leer();
  }, [leer, demo]);

  useEffect(() => { leer(); copiar(false); }, [leer, copiar]);
  // Se refresca solo cada 2 minutos mientras la pantalla está abierta (lo copia el servidor cada 5).
  useEffect(() => { const t = setInterval(() => { leer(); }, 120000); return () => clearInterval(t); }, [leer]);

  const tablero = useMemo(() => tableroFichero(filas || [], { hoy: arToday(), ahora, reglas }), [filas, ahora, reglas]);
  const cambiarRegla = (k, v) => setReglas((r) => { const next = { ...r, [k]: v }; try { localStorage.setItem(REGLAS_KEY, JSON.stringify(next)); } catch { /* sin almacenamiento */ } return next; });

  if (!filas) return <section className="panel"><p className="muted">Leyendo el fichero…</p></section>;
  const sinConfigurar = estado?.falta === "credenciales" || estado?.configurado === false;
  const sinPermiso = !sinConfigurar && /no puede abrir el archivo/i.test(String(estado?.error || error || ""));
  return (
    <div className="fichero">
      <section className="panel fichero-cabeza">
        <div className="panel-head">
          <div><h2>Fichero</h2><p className="muted small">De la planilla del fichero (hoja «Fichajes»). Se copia sola cada 5 minutos{estado?.last_run_at ? ` · última: ${new Date(estado.last_run_at).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" })}` : ""}.</p></div>
          <button type="button" className="secondary" onClick={() => copiar(true)} disabled={copiando}><RefreshCw size={15} aria-hidden="true" /> {copiando ? "Copiando…" : "Actualizar"}</button>
        </div>
        {sinConfigurar || sinPermiso ? (esFelipe ? <PasosConexion motivo={sinPermiso ? "la cuenta de servicio no puede abrir la planilla" : ""} /> : <p className="form-notice small">Todavía no está conectado a la planilla del fichero: lo configura Felipe. Mientras tanto se ve lo último copiado.</p>) : null}
        {error && !sinConfigurar && !sinPermiso ? <p className="form-notice small">{error}</p> : null}
        <div className="fichero-kpis">
          <div><strong>{tablero.adentro}</strong><span>adentro ahora</span></div>
          <div><strong>{tablero.almuerzo}</strong><span>en el almuerzo</span></div>
          <div><strong>{tablero.tarde.filter((t) => t.fecha >= tablero.lunes).length}</strong><span>llegadas tarde (semana)</span></div>
          <div><strong>{tablero.lejos.length}</strong><span>lejos del depósito</span></div>
        </div>
      </section>
      <div className="tm-filtro" role="tablist" aria-label="Fichero">
        {[["ahora", "Ahora y horas"], ["tarde", `Llegadas tarde (${tablero.tarde.length})`], ["salidas", "Salidas"], ["lejos", `Lejos del depósito (${tablero.lejos.length})`], ["reglas", "Horarios"]].map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={pestaña === id} className={pestaña === id ? "selected" : ""} onClick={() => setPestaña(id)}>{label}</button>
        ))}
      </div>
      {pestaña === "ahora" ? (
        <section className="panel">
          {!tablero.gente.length ? <p className="muted">Sin fichajes en los últimos 40 días.</p> : (
            <div className="fichero-lista">
              {tablero.gente.map((g) => {
                const [label, tono] = ESTADO[g.estado];
                return (
                  <div key={g.id} className="fichero-fila">
                    <div className="fichero-quien"><strong>{g.nombre}</strong><span className={`fichero-estado ${tono}`}>{label}</span>{g.ultimo ? <small className="muted">{g.ultimo.tipo} {g.ultimo.hora.slice(0, 5)}{` · ${lugarTexto(g.ultimo, reglas)}`}</small> : null}</div>
                    <div className="fichero-horas"><span><b>Hoy:</b> {textoHoras(g.hoy)}</span><span><b>Semana:</b> {textoHoras(g.semana)}</span></div>
                  </div>
                );
              })}
            </div>
          )}
          {tablero.sinSalida.length ? <p className="muted small">Sin «Salida» marcada: {tablero.sinSalida.slice(0, 8).map((s) => `${s.nombre} (${fechaCorta(s.fecha)})`).join(", ")}{tablero.sinSalida.length > 8 ? "…" : ""}. Esas horas no se cuentan.</p> : null}
        </section>
      ) : null}
      {pestaña === "tarde" ? <Lista filas={tablero.tarde} vacio={`Nadie llegó después de las ${reglas.entrada} (+${reglas.tolerancia} min) esta semana.`} render={(t) => <><strong>{t.nombre}</strong><span>{fechaCorta(t.fecha)} · entró {t.hora} · {t.minutos} min tarde</span></>} /> : null}
      {pestaña === "salidas" ? <Lista filas={tablero.salidas} vacio="Sin salidas esta semana." render={(s) => <><strong>{s.nombre}</strong><span>{fechaCorta(s.fecha)} · salió {s.hora}{s.antes ? <em className="fichero-antes"> · antes de las {reglas.salida}</em> : ""}</span></>} /> : null}
      {pestaña === "lejos" ? <Lista filas={tablero.lejos} vacio={`Todos los fichajes de la semana fueron en el depósito (a menos de ${reglas.distancia} m).`} render={(l) => <><strong>{l.nombre}</strong><span>{fechaCorta(l.fecha)} {l.hora} · {l.tipo} · a {Math.round(l.distancia).toLocaleString("es-AR")} m de {l.deposito || "el depósito"}{l.precision != null ? ` (GPS ±${Math.round(l.precision)} m)` : ""}</span></>} /> : null}
      {pestaña === "reglas" ? (
        <section className="panel fichero-reglas">
          <p className="muted small">Horarios para marcar llegadas tarde, salidas antes y distancia rara. Se guardan en este navegador.</p>
          <label>Entrada <input type="time" value={reglas.entrada} onChange={(e) => cambiarRegla("entrada", e.target.value)} /></label>
          <label>Tolerancia (min) <input type="number" min="0" max="60" value={reglas.tolerancia} onChange={(e) => cambiarRegla("tolerancia", Number(e.target.value) || 0)} /></label>
          <label>Salida <input type="time" value={reglas.salida} onChange={(e) => cambiarRegla("salida", e.target.value)} /></label>
          <label>«En el depósito» hasta (m) <input type="number" min="50" step="50" value={reglas.distancia} onChange={(e) => cambiarRegla("distancia", Number(e.target.value) || 500)} /></label>
        </section>
      ) : null}
    </div>
  );
}

function Lista({ filas, vacio, render }) {
  const [todos, setTodos] = useState(false);
  if (!filas.length) return <section className="panel"><p className="muted">{vacio}</p></section>;
  const ver = todos ? filas : filas.slice(0, 40);
  return (
    <section className="panel">
      <div className="fichero-lista">{ver.map((f, i) => <div key={`${f.nombre}-${f.fecha}-${f.hora}-${i}`} className="fichero-fila simple">{render(f)}</div>)}</div>
      {filas.length > 40 ? <button type="button" className="ghost" onClick={() => setTodos(!todos)}>{todos ? "Ver menos" : `Ver todos (${filas.length})`}</button> : null}
    </section>
  );
}
