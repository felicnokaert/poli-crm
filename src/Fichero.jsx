// 03/12 (Felipe): RRHH → Fichero «a tiempo real» (antes Equipo → Fichero). Copia de la hoja «Fichajes» de la planilla del fichero (se lee por id) que el servidor
// renueva cada 5 minutos (y al abrir esta pantalla). Quién está adentro ahora, horas del día y de la semana, llegadas
// tarde, salidas, salidas sin marcar y distancia sospechosa (lejos del depósito). Solo Felipe y a quien se lo tilden.
// Nunca muestra PIN, token ni rostro (la hoja «Usuarios» no se lee).
import { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import { adminFetch } from "./admin-api.mjs";
import { arToday } from "./ar-date.mjs";
import { FICHERO_PLANILLA_URL, REGLAS_FICHERO, avisosTexto, lugarTexto, reglasLimpias, reporteDia, resumenMes, tableroFichero, textoHoras } from "./fichero.mjs";

const ESTADO = { adentro: ["Adentro", "ok"], almuerzo: ["Almuerzo", "warn"], "se-fue": ["Se fue", ""], "sin-fichar": ["Sin fichar hoy", "muted"] };
const fechaCorta = (f) => { const [, m, d] = String(f).split("-"); return `${d}/${m}`; };
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const mesTexto = (mes) => { const [y, m] = mes.split("-"); return `${MESES[Number(m) - 1]} ${y}`; };
// Color del día: rojo = tarde o marcó mal; naranja = almuerzo largo o se fue antes; azul = hora extra; verde = en orden.
const colorDia = (d) => (d.tarde || d.sinEntrada || d.entradaOlvidada || d.sinSalida || d.sinVuelta ? "fl-rojo" : d.almuerzoLargo || d.antes ? "fl-naranja" : d.extra ? "fl-azul" : "fl-verde");

// Pasos para conectar la planilla (solo los ve Felipe). Nunca se lee la hoja «Usuarios» (PIN y rostro).
function PasosConexion({ motivo = "" }) {
  return (
    <div className="form-notice small fichero-pasos" role="note">
      <strong>Falta conectar la planilla del fichero{motivo ? ` (${motivo})` : ""}. Pasos (una sola vez):</strong>
      <ol>
        <li>Abrí la <a href={FICHERO_PLANILLA_URL} target="_blank" rel="noreferrer">planilla del fichero</a> → <b>Compartir</b> → agregá <code>info@grupopoliplast.com.ar</code> como <b>Lector</b>.</li>
        <li>En <b>Administración → Cobros → Recibos emitidos</b>, volvé a conectar el Gmail de info@ (así Google le suma el permiso de leer hojas de cálculo).</li>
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
  const [reglas, setReglas] = useState(REGLAS_FICHERO);
  const [borrador, setBorrador] = useState(null);
  const [guardando, setGuardando] = useState("");
  const [mes, setMes] = useState(arToday().slice(0, 7));
  const [abierto, setAbierto] = useState("");
  const [ahora, setAhora] = useState(Date.now());
  const [pestaña, setPestaña] = useState("hoy");

  const leer = useCallback(async () => {
    if (demo || !supabase?.from) return;
    const desde = "2026-01-01"; // todo lo copiado (el resumen se filtra por mes)
    const { data, error: e } = await supabase.from("equipo_fichajes").select("id,fecha,hora,at,usuario_id,nombre,tipo,deposito,distancia_m,precision_m").gte("fecha", desde).order("at").limit(10000);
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
      if (body?.reglas) setReglas(reglasLimpias(body.reglas));
      if (!r.ok) setError(body.error || `No se pudo copiar (${r.status}).`);
    } catch (e) { setError(String(e?.message || e)); }
    setCopiando(false);
    await leer();
  }, [leer, demo]);

  const leerEstado = useCallback(async () => {
    if (demo) return;
    try { const r = await adminFetch({ action: "fichero", op: "status" }); const body = await r.json().catch(() => ({})); if (r.ok) { setEstado((e) => ({ ...body, ...(e?.ok === false ? { error: e.error } : {}) })); if (body.reglas) setReglas(reglasLimpias(body.reglas)); } } catch { /* sigue con las de fábrica */ }
  }, [demo]);
  useEffect(() => { leer(); copiar(false).then(leerEstado); }, [leer, copiar, leerEstado]);
  // Se refresca solo cada 2 minutos mientras la pantalla está abierta (lo copia el servidor cada 5).
  useEffect(() => { const t = setInterval(() => { leer(); }, 120000); return () => clearInterval(t); }, [leer]);

  const tablero = useMemo(() => tableroFichero(filas || [], { hoy: arToday(), ahora, reglas }), [filas, ahora, reglas]);
  const hoyAr = arToday();
  const reporte = useMemo(() => reporteDia(filas || [], hoyAr, reglas, { cerrado: new Date(ahora - 3 * 3600000).toISOString().slice(11, 16) >= reglas.salida }), [filas, hoyAr, reglas, ahora]);
  const meses = useMemo(() => [...new Set([hoyAr.slice(0, 7), ...(filas || []).map((f) => String(f.fecha).slice(0, 7))])].sort().reverse(), [filas, hoyAr]);
  const resumen = useMemo(() => resumenMes(filas || [], mes, reglas, { hoy: hoyAr }), [filas, mes, reglas, hoyAr]);
  const editar = borrador || reglas;
  const cambiarRegla = (k, v) => setBorrador((b) => ({ ...(b || reglas), [k]: v }));
  const guardarReglas = async () => {
    setGuardando("guardando");
    try {
      const r = await adminFetch({ action: "fichero", op: "reglas-save", reglas: editar });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(body.error || `No se pudo guardar (${r.status}).`);
      setReglas(reglasLimpias(body.reglas)); setBorrador(null); setGuardando("Guardado.");
    } catch (e) { setGuardando(String(e?.message || e)); }
  };
  const mailPrueba = async () => {
    setGuardando("mandando");
    try {
      const r = await adminFetch({ action: "fichero", op: "mail-prueba" });
      const body = await r.json().catch(() => ({}));
      setGuardando(r.ok ? `Te lo mandé a ${body.para}.` : (body.error || `No se pudo (${r.status}).`));
    } catch (e) { setGuardando(String(e?.message || e)); }
  };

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
        {sinConfigurar || sinPermiso ? (esFelipe ? <PasosConexion motivo={sinPermiso ? "info@ todavía no puede abrir la planilla" : ""} /> : <p className="form-notice small">Todavía no está conectado a la planilla del fichero: lo configura Felipe. Mientras tanto se ve lo último copiado.</p>) : null}
        {error && !sinConfigurar && !sinPermiso ? <p className="form-notice small">{error}</p> : null}
        <div className="fichero-kpis">
          <div><strong>{tablero.adentro}</strong><span>adentro ahora</span></div>
          <div><strong>{tablero.almuerzo}</strong><span>en el almuerzo</span></div>
          <div><strong>{tablero.tarde.filter((t) => t.fecha >= tablero.lunes).length}</strong><span>llegadas tarde (semana)</span></div>
          <div><strong>{tablero.lejos.length}</strong><span>lejos del depósito</span></div>
        </div>
      </section>
      <div className="tm-filtro" role="tablist" aria-label="Fichero">
        {[["hoy", `Hoy (${reporte.ficharon.length})`], ["mes", "Resumen del mes"], ["ahora", "Ahora y horas"], ["tarde", `Llegadas tarde (${tablero.tarde.length})`], ["salidas", "Salidas"], ["lejos", `Lejos del depósito (${tablero.lejos.length})`], ["reglas", "Horarios y mail"]].map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={pestaña === id} className={pestaña === id ? "selected" : ""} onClick={() => setPestaña(id)}>{label}</button>
        ))}
      </div>
      {pestaña === "hoy" ? (
        <section className="panel">
          <p className="muted small">Lo mismo que le llega a {(estado?.destinatarios?.configurado ? estado.destinatarios.para.join(", ") : reglas.mailPara) || "nadie"} por mail{(estado?.destinatarios?.configurado ? estado.destinatarios.activo : reglas.mailActivo) ? ` a las ${reglas.mailHora}` : " (mail apagado)"}. Horario {reglas.entrada} a {reglas.salida}, {reglas.almuerzo} min de almuerzo, {reglas.tolerancia} min de tolerancia.</p>
          {!reporte.ficharon.length ? <p className="muted">Hoy todavía no fichó nadie.</p> : (
            <div className="fichero-lista">
              {reporte.ficharon.map((p) => {
                const av = avisosTexto(p, reglas);
                return (
                  <div key={p.id} className={`fichero-fila fl-dia ${colorDia(p)}`}>
                    <div className="fichero-quien"><strong>{p.nombre}</strong>{av.length ? <span className="fichero-estado warn">{av.length} aviso{av.length > 1 ? "s" : ""}</span> : <span className="fichero-estado ok">En orden</span>}</div>
                    <div className="fichero-horas"><span><b>Entrada</b> {p.entrada || "—"}</span><span><b>Almuerzo</b> {p.salidaAlmuerzo ? `${p.salidaAlmuerzo}–${p.vueltaAlmuerzo || "?"}` : "—"}</span><span><b>Salida</b> {p.salida || "—"}</span></div>
                    {av.length ? <small className="fichero-antes">{av.join(" · ")}</small> : null}
                  </div>
                );
              })}
            </div>
          )}
          {reporte.noFicharon.length ? <p className="muted small">No ficharon hoy: {reporte.noFicharon.map((p) => p.nombre).join(", ")}.</p> : null}
        </section>
      ) : null}
      {pestaña === "mes" ? (
        <section className="panel">
          <div className="tm-filtro" role="group" aria-label="Mes">
            <label className="fichero-mes">Mes <select value={mes} onChange={(e) => setMes(e.target.value)}>{meses.map((m) => <option key={m} value={m}>{mesTexto(m)}</option>)}</select></label>
            <span className="fichero-leyenda small"><i className="fl-rojo" /> tarde o marcó mal <i className="fl-naranja" /> almuerzo largo o se fue antes <i className="fl-azul" /> hora extra <i className="fl-verde" /> en orden</span>
          </div>
          {!resumen.length ? <p className="muted">Sin fichajes en {mesTexto(mes)}.</p> : (
            <div className="fichero-lista">
              {resumen.map((p) => (
                <div key={p.id} className="fichero-fila">
                  <button type="button" className="fichero-quien fichero-abrir" aria-expanded={abierto === p.id} onClick={() => setAbierto(abierto === p.id ? "" : p.id)}><strong>{p.nombre}</strong><small className="muted">{p.dias} días · {textoHoras(p.trabajado)} trabajadas</small></button>
                  <div className="fichero-horas">
                    <span className={p.tarde ? "fl-txt-rojo" : ""}><b>Tarde</b> {p.tarde}{p.tarde ? ` (${p.tardeMin} min)` : ""}</span>
                    <span className={p.olvidos ? "fl-txt-rojo" : ""}><b>Entrada sin marcar a la mañana</b> {p.olvidos}</span>
                    <span className={p.almuerzoLargo ? "fl-txt-naranja" : ""}><b>Almuerzo largo</b> {p.almuerzoLargo}</span>
                    <span className={p.sinSalida ? "fl-txt-rojo" : ""}><b>Sin salida</b> {p.sinSalida}</span>
                    <span className={p.antes ? "fl-txt-naranja" : ""}><b>Se fue antes</b> {p.antes}</span>
                    <span className={p.extraMin ? "fl-txt-azul" : ""}><b>Horas extra</b> {textoHoras(p.extraMin)}</span>
                  </div>
                  {abierto === p.id ? (
                    <ul className="fichero-detalle small">
                      {p.detalle.map((d) => { const av = avisosTexto(d, reglas); return <li key={d.fecha} className={`fl-dia ${colorDia(d)}`}>{fechaCorta(d.fecha)}: {d.entrada || "—"} · {d.salidaAlmuerzo ? `${d.salidaAlmuerzo}–${d.vueltaAlmuerzo || "?"}` : "sin almuerzo"} · {d.salida || "—"}{av.length ? <em className="fichero-antes"> · {av.join(", ")}</em> : null}</li>; })}
                    </ul>
                  ) : null}
                </div>
              ))}
            </div>
          )}
          <p className="muted small">Las horas extra se cuentan desde las {reglas.salida} cuando la salida pasa la tolerancia (salir tarde = hora extra). Los días sin «Salida» no suman horas.</p>
        </section>
      ) : null}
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
          <p className="muted small">Valen para todos los que ven el Fichero y para el mail del día. El almuerzo no tiene hora fija: se controla que dure lo que se pone acá.</p>
          <label>Entrada <input type="time" value={editar.entrada} onChange={(e) => cambiarRegla("entrada", e.target.value)} /></label>
          <label>Salida <input type="time" value={editar.salida} onChange={(e) => cambiarRegla("salida", e.target.value)} /></label>
          <label>Almuerzo (min) <input type="number" min="0" max="180" value={editar.almuerzo} onChange={(e) => cambiarRegla("almuerzo", Number(e.target.value) || 0)} /></label>
          <label>Tolerancia (min) <input type="number" min="0" max="60" value={editar.tolerancia} onChange={(e) => cambiarRegla("tolerancia", Number(e.target.value) || 0)} /></label>
          <label>«En el depósito» hasta (m) <input type="number" min="50" step="50" value={editar.distancia} onChange={(e) => cambiarRegla("distancia", Number(e.target.value) || 500)} /></label>
          <label className="fichero-check"><input type="checkbox" checked={editar.mailActivo} onChange={(e) => cambiarRegla("mailActivo", e.target.checked)} /> Mandar el resumen del día por mail (desde info@, lunes a sábado)</label>
          <label>Hora del mail <input type="time" value={editar.mailHora} onChange={(e) => cambiarRegla("mailHora", e.target.value)} /></label>
          <label>A quién (separados por coma) <input type="text" value={editar.mailPara} onChange={(e) => cambiarRegla("mailPara", e.target.value)} /></label>
          {estado?.destinatarios?.configurado ? <p className="muted small">Ojo: a quién va y si sale lo manda «Avisos por mail» (Configuración → Datos → Conexiones): hoy va a {estado.destinatarios.para.join(", ") || "nadie"}{estado.destinatarios.activo ? "" : " (apagado)"}. La hora sigue siendo esta.</p> : null}
          <div className="fichero-botones">
            <button type="button" className="primary" onClick={guardarReglas} disabled={!borrador || guardando === "guardando"}>{guardando === "guardando" ? "Guardando…" : "Guardar"}</button>
            <button type="button" className="secondary" onClick={mailPrueba} disabled={guardando === "mandando" || demo}>{guardando === "mandando" ? "Mandando…" : "Mandarme el mail de hoy (prueba)"}</button>
          </div>
          {guardando && guardando !== "guardando" && guardando !== "mandando" ? <p className="muted small" role="status">{guardando}</p> : null}
          {estado?.mail?.dia ? <p className="muted small">Último mail: {fechaCorta(estado.mail.dia)}{estado.mail.ok ? ` a ${estado.mail.para}` : ` · no salió: ${estado.mail.error}`}.</p> : null}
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
