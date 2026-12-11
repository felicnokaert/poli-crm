// 03/12 (Felipe): RRHH → Fichero «a tiempo real» (antes Equipo → Fichero). Copia de la hoja «Fichajes» de la planilla del fichero (se lee por id) que el servidor
// renueva cada 5 minutos (y al abrir esta pantalla). Quién está adentro ahora, horas del día y de la semana, llegadas
// tarde, salidas, salidas sin marcar y distancia sospechosa (lejos del depósito). Solo Felipe y a quien se lo tilden.
// Nunca muestra PIN, token ni rostro (la hoja «Usuarios» no se lee).
import { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import { adminFetch } from "./admin-api.mjs";
import { arToday } from "./ar-date.mjs";
import { readPages } from "./read-pages.mjs";
import { useFeriados } from "./rrhh-data.js";
import { MESES as MESES_CAL, diasDelMes, moverMes } from "./rrhh-calendario.mjs";
import { DATA_SECTION_KEY } from "./IntegrationsStatus.jsx";
import { FICHERO_PLANILLA_URL, FRECUENCIAS_MAIL, HORA_MAIL_SEMANAL, REGLAS_FICHERO, avisosTexto, contextoRrhh, duplicadosFichero, usuariosCompartidos, lugarTexto, reglasLimpias, reporteDia, resumenMes, tableroFichero, textoHoras } from "./fichero.mjs";
import { everyVisible } from "./visible-interval.mjs";

const ESTADO = { adentro: ["Adentro", "ok"], almuerzo: ["Almuerzo", "warn"], "se-fue": ["Se fue", ""], "sin-fichar": ["Sin fichar hoy", "muted"] };
const fechaCorta = (f) => { const [, m, d] = String(f).split("-"); return `${d}/${m}`; };
// Color del día: rojo = tarde o marcó mal; naranja = almuerzo largo o se fue antes; azul = hora extra; verde = en orden.
const colorDia = (d) => (d.tarde || d.sinEntrada || d.entradaOlvidada || d.sinSalida || d.sinVuelta ? "fl-rojo" : d.almuerzoLargo || d.antes ? "fl-naranja" : d.extra ? "fl-azul" : "fl-verde");

// Pasos para conectar la planilla (solo los ve Felipe). Nunca se lee la hoja «Usuarios» (PIN y rostro).
function PasosConexion({ motivo = "" }) {
  return (
    <div className="form-notice small fichero-pasos" role="note">
      <strong>Falta conectar la planilla del fichero{motivo ? ` (${motivo})` : ""}. Pasos (una sola vez):</strong>
      <ol>
        <li>Abrí la <a href={FICHERO_PLANILLA_URL} target="_blank" rel="noreferrer">planilla del fichero</a> → <b>Compartir</b> → agregá <code>info@grupopoliplast.com.ar</code> como <b>Lector</b>.</li>
        <li>En <b>Administración → Cobros → Recibos y diario</b>, volvé a conectar el Gmail de info@ (así Google le suma el permiso de leer hojas de cálculo).</li>
        <li>Volvé acá y tocá <b>Actualizar</b>.</li>
      </ol>
      <span className="muted">Solo se lee la hoja «Fichajes». La hoja «Usuarios» (PIN y rostro) nunca se lee ni se copia.</span>
    </div>
  );
}

// 05/12 (testeo, OK de Felipe): vacaciones y licencias aprobadas, ingreso y baja de cada legajo. Lo deja leer la base
// solo a los lectores de RRHH: si quien mira no lo es (Diego con el tilde del Fichero), vuelve vacío y el Fichero
// funciona igual, sin cruzar. Nunca frena la pantalla.
function useRrhhCruce(supabase, demo, feriadosLista = []) {
  const [datos, setDatos] = useState(demo?.rrhh || { legajos: [], vacaciones: [], licencias: [] });
  useEffect(() => {
    if (demo || !supabase?.from) return undefined;
    let vivo = true;
    const leerTabla = async (tabla, columnas, filtrar) => {
      try {
        let q = supabase.from(tabla).select(columnas);
        if (filtrar) q = q.eq("estado", "aprobada");
        const { data, error } = await q.limit(5000);
        return error ? [] : data || [];
      } catch { return []; }
    };
    (async () => {
      const [legajos, vacaciones, licencias] = await Promise.all([
        leerTabla("rrhh_legajos", "id,nombre,nombre_completo,estado,ingreso_real,ingreso_recibo,baja_fecha,fecha_nacimiento,talles"),
        leerTabla("rrhh_vacaciones", "legajo_id,desde,hasta,estado", true),
        leerTabla("rrhh_licencias", "legajo_id,desde,hasta,estado,tipo", true),
      ]);
      if (vivo) setDatos({ legajos, vacaciones, licencias });
    })();
    return () => { vivo = false; };
  }, [supabase, demo]);
  return useMemo(() => contextoRrhh({ ...datos, feriados: feriadosLista }), [datos, feriadosLista]);
}

// Resumen del mail del día: a quién va (lo manda «Avisos por mail») y el enlace para cambiarlo (solo administradores).
function MailDestino({ estado = null, reglas = REGLAS_FICHERO, esAdmin = false, onNavigate = null }) {
  const configurado = Boolean(estado?.destinatarios?.configurado);
  const para = configurado ? (estado.destinatarios.para || []).join(", ") : reglas.mailPara;
  const activo = configurado ? estado.destinatarios.activo : reglas.mailActivo;
  const abrir = () => { try { sessionStorage.setItem(DATA_SECTION_KEY, "conexiones"); } catch { /* sin almacenamiento */ } onNavigate?.("settings"); };
  return (
    <div className="fichero-check fichero-mail-destino">
      <p className="muted small">Mail del día (desde info@, lunes a viernes hábiles; sábados, domingos y feriados no sale): {activo ? `va a ${para || "nadie"}` : "apagado"}. A quién va y si sale se cambia en <b>Configuración → Datos → Conexiones → Avisos por mail</b>.</p>
      {esAdmin && onNavigate ? <button type="button" className="secondary" onClick={abrir}>Cambiar a quién le llega</button> : !esAdmin ? <p className="muted small">Lo cambia un administrador.</p> : null}
    </div>
  );
}

export function Fichero({ supabase = null, esFelipe = false, demo = null, esAdmin = false, onNavigate = null }) {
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
  const [celda, setCelda] = useState(null);
  const feriadosLista = useFeriados([Number(arToday().slice(0, 4)) - 1, Number(arToday().slice(0, 4))]);
  const rrhh = useRrhhCruce(supabase, demo, feriadosLista);

  const leer = useCallback(async () => {
    if (demo || !supabase?.from) return;
    const desde = "2026-01-01"; // todo lo copiado (el calendario se filtra por mes)
    // 5/12 (QA): la base entrega hasta 1.000 filas por pedido; ya hay más, así que se lee de a páginas (antes faltaban los días nuevos).
    let data = null; let e = null;
    try { data = await readPages(() => supabase.from("equipo_fichajes").select("id,fecha,hora,at,usuario_id,nombre,tipo,deposito,distancia_m,precision_m").gte("fecha", desde).order("at").order("id")); } catch (caught) { e = caught; }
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
  useEffect(() => everyVisible(() => { leer(); }, 120000), [leer]);

  const duplicados = useMemo(() => duplicadosFichero(filas || []), [filas]);
  const compartidos = useMemo(() => usuariosCompartidos(filas || []), [filas]);
  const tablero = useMemo(() => tableroFichero(filas || [], { hoy: arToday(), ahora, reglas }), [filas, ahora, reglas]);
  const hoyAr = arToday();
  const reporte = useMemo(() => reporteDia(filas || [], hoyAr, reglas, { cerrado: new Date(ahora - 3 * 3600000).toISOString().slice(11, 16) >= reglas.salida, rrhh }), [filas, hoyAr, reglas, ahora, rrhh]);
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
        {compartidos.length > 0 && (
          <p className="form-notice small" role="alert">
            <b>Un usuario con varias personas:</b> {compartidos.map((c) => `${c.id} (${c.nombres.join(", ")})`).join(" · ")}. Sus horas se mezclan: cada persona tiene que fichar con su propio usuario. Pedile al chat del fichero que lo corrija.
          </p>
        )}
        {duplicados.length > 0 && (
          <p className="form-notice small" role="alert">
            <b>Registrado dos veces:</b> {duplicados.map((d) => `${d.nombre} (${d.ids.join(" y ")})`).join(" · ")}. Sus fichadas quedan partidas y puede parecer que faltó: pedile al chat del fichero que junte los dos usuarios y que esa persona use «Ya me registré antes» en el otro equipo.
          </p>
        )}
        <div className="fichero-kpis">
          <div><strong>{tablero.adentro}</strong><span>adentro ahora</span></div>
          <div><strong>{tablero.almuerzo}</strong><span>en el almuerzo</span></div>
          <div><strong>{tablero.tarde.filter((t) => t.fecha >= tablero.lunes).length}</strong><span>llegadas tarde (semana)</span></div>
          <div><strong>{tablero.lejos.length}</strong><span>lejos del depósito</span></div>
        </div>
      </section>
      {/* 5/12 (Felipe): «es mucho, unificá»: tres pestañas. Hoy (quién está y cómo vino), Calendario (el mes de todos, día por día) y Horarios y mail. */}
      <div className="tm-filtro" role="tablist" aria-label="Fichero">
        {[["hoy", `Hoy (${reporte.ficharon.length})`], ["mes", "Calendario del mes"], ["reglas", "Horarios y mail"]].map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={pestaña === id} className={pestaña === id ? "selected" : ""} onClick={() => setPestaña(id)}>{label}</button>
        ))}
      </div>
      {pestaña === "hoy" ? (
        <section className="panel">
          <p className="muted small">Lo mismo que le llega a {(estado?.destinatarios?.configurado ? estado.destinatarios.para.join(", ") : reglas.mailPara) || "nadie"} por mail{(estado?.destinatarios?.configurado ? estado.destinatarios.activo : reglas.mailActivo) ? ` a las ${reglas.mailHora}` : " (mail apagado)"}. Horario {reglas.entrada} a {reglas.salida}, {reglas.almuerzo} min de almuerzo, {reglas.tolerancia} min de tolerancia.</p>
          {!tablero.gente.length && !reporte.ficharon.length ? <p className="muted">Hoy todavía no fichó nadie.</p> : (
            <div className="fichero-lista">
              {reporte.ficharon.map((p) => {
                const av = avisosTexto(p, reglas);
                const g = tablero.gente.find((x) => x.id === p.id);
                const [label, tono] = g ? ESTADO[g.estado] : ["", ""];
                return (
                  <div key={p.id} className={`fichero-fila fl-dia ${colorDia(p)}`}>
                    <div className="fichero-quien"><strong>{p.nombre}</strong>{label ? <span className={`fichero-estado ${tono}`}>{label}</span> : null}{av.length ? <span className="fichero-estado warn">{av.length} aviso{av.length > 1 ? "s" : ""}</span> : <span className="fichero-estado ok">En orden</span>}</div>
                    <div className="fichero-horas"><span><b>Entrada</b> {p.entrada || "—"}</span><span><b>Almuerzo</b> {p.salidaAlmuerzo ? `${p.salidaAlmuerzo}–${p.vueltaAlmuerzo || "?"}` : "—"}</span><span><b>Salida</b> {p.salida || "—"}</span>{g ? <span><b>Semana</b> {textoHoras(g.semana)}</span> : null}</div>
                    {av.length ? <small className="fichero-antes">{av.join(" · ")}</small> : null}
                  </div>
                );
              })}
            </div>
          )}
          {reporte.noFicharon.length ? <p className="muted small">No ficharon hoy: {reporte.noFicharon.map((p) => p.nombre).join(", ")}.</p> : null}
          {reporte.ausentes?.length ? <p className="muted small">De vacaciones, licencia o día libre: {reporte.ausentes.map((p) => `${p.nombre} (${p.detalle})`).join(", ")}.</p> : null}
          {tablero.lejos.length ? <p className="form-warning small">Fichajes lejos del depósito esta semana: {tablero.lejos.slice(0, 6).map((l) => `${l.nombre} ${fechaCorta(l.fecha)} ${l.hora} (a ${Math.round(l.distancia).toLocaleString("es-AR")} m)`).join(" · ")}{tablero.lejos.length > 6 ? "…" : ""}</p> : null}
        </section>
      ) : null}
      {pestaña === "mes" ? <CalendarioFichero resumen={resumen} mes={mes} setMes={setMes} meses={meses} reglas={reglas} hoy={hoyAr} feriadosLista={feriadosLista} rrhh={rrhh} celda={celda} setCelda={setCelda} abierto={abierto} setAbierto={setAbierto} /> : null}
      {pestaña === "reglas" ? (
        <section className="panel fichero-reglas">
          <p className="muted small">Valen para todos los que ven el Fichero y para el mail del día. El almuerzo no tiene hora fija: se controla que dure lo que se pone acá.</p>
          <label>Entrada <input type="time" value={editar.entrada} onChange={(e) => cambiarRegla("entrada", e.target.value)} /></label>
          <label>Salida <input type="time" value={editar.salida} onChange={(e) => cambiarRegla("salida", e.target.value)} /></label>
          <label>Almuerzo (min) <input type="number" min="0" max="180" value={editar.almuerzo} onChange={(e) => cambiarRegla("almuerzo", Number(e.target.value) || 0)} /></label>
          <label>Tolerancia (min) <input type="number" min="0" max="60" value={editar.tolerancia} onChange={(e) => cambiarRegla("tolerancia", Number(e.target.value) || 0)} /></label>
          <label>«En el depósito» hasta (m) <input type="number" min="50" step="50" value={editar.distancia} onChange={(e) => cambiarRegla("distancia", Number(e.target.value) || 500)} /></label>
          {/* 9/12 (Diego): de fábrica, una vez por semana con la semana cerrada. */}
          <label>Cada cuánto sale el mail <select value={editar.mailFrecuencia || "semanal"} onChange={(e) => cambiarRegla("mailFrecuencia", e.target.value)}>{FRECUENCIAS_MAIL.map(([id, texto]) => <option key={id} value={id}>{texto}</option>)}</select></label>
          {(editar.mailFrecuencia || "semanal") === "diaria"
            ? <label>Hora del mail <input type="time" value={editar.mailHora} onChange={(e) => cambiarRegla("mailHora", e.target.value)} /></label>
            : <p className="muted small">Sale el viernes a las {HORA_MAIL_SEMANAL} (si el viernes es feriado, el último día hábil de la semana), con esa semana de lunes a viernes: días fichados, faltas, llegadas tarde, almuerzos largos y horas extra de cada uno.</p>}
          {/* 05/12 (testeo): a quién va y si sale se elige en UN solo lugar: «Avisos por mail». Acá queda solo la hora. */}
          <MailDestino estado={estado} reglas={reglas} esAdmin={esAdmin} onNavigate={onNavigate} />
          <div className="fichero-botones">
            <button type="button" className="primary" onClick={guardarReglas} disabled={!borrador || guardando === "guardando"}>{guardando === "guardando" ? "Guardando…" : "Guardar"}</button>
            <button type="button" className="secondary" onClick={mailPrueba} disabled={guardando === "mandando" || demo}>{guardando === "mandando" ? "Mandando…" : (editar.mailFrecuencia || "semanal") === "diaria" ? "Mandarme el mail de hoy (prueba)" : "Mandarme el mail de la semana pasada (prueba)"}</button>
          </div>
          {guardando && guardando !== "guardando" && guardando !== "mandando" ? <p className="muted small" role="status">{guardando}</p> : null}
          {estado?.mail?.dia ? <p className="muted small">Último mail: {fechaCorta(estado.mail.dia)}{estado.mail.ok ? ` a ${estado.mail.para}` : ` · no salió: ${estado.mail.error}`}.</p> : null}
        </section>
      ) : null}
    </div>
  );
}

// Calendario del mes: una fila por persona, un casillero por día con la hora de entrada y el color del día
// (rojo = tarde o marcó mal, naranja = almuerzo largo o se fue antes, azul = hora extra, verde = en orden).
// Los días hábiles sin fichar se marcan «—» en rojo. Abajo, el resumen del mes de cada uno.
function CalendarioFichero({ resumen, mes, setMes, meses, reglas, hoy, feriadosLista, rrhh = null, celda, setCelda, abierto, setAbierto }) {
  const dias = useMemo(() => diasDelMes(mes, { feriadosLista, hoy }), [mes, feriadosLista, hoy]);
  const [y, m] = mes.split("-").map(Number);
  const puede = (delta) => meses.includes(moverMes(mes, delta)) || (delta > 0 && moverMes(mes, delta) <= hoy.slice(0, 7));
  const elegido = celda ? resumen.find((p) => p.id === celda.id)?.detalle.find((d) => d.fecha === celda.fecha) : null;
  const persona = celda ? resumen.find((p) => p.id === celda.id) : null;
  return (
    <section className="panel">
      <div className="rrhh-cal-nav">
        <button type="button" className="secondary" disabled={!puede(-1)} onClick={() => setMes(moverMes(mes, -1))} aria-label="Mes anterior">‹</button>
        <strong>{MESES_CAL[m - 1]} {y}</strong>
        <button type="button" className="secondary" disabled={!puede(1)} onClick={() => setMes(moverMes(mes, 1))} aria-label="Mes siguiente">›</button>
        <span className="fichero-leyenda small"><i className="fl-rojo" /> tarde o marcó mal <i className="fl-naranja" /> almuerzo largo o se fue antes <i className="fl-azul" /> hora extra <i className="fl-verde" /> en orden <i className="fl-ausente" /> V vacaciones · L licencia · 🎂 día de cumpleaños</span>
      </div>
      {!resumen.length ? <p className="muted">Sin fichajes en {MESES_CAL[m - 1]} {y}.</p> : (
        <div className="rrhh-grid-wrap">
          <table className="rrhh-grid">
            <thead>
              <tr>
                <th className="rrhh-grid-nombre" scope="col">{resumen.length} personas</th>
                {dias.map((d) => <th key={d.iso} scope="col" className={`${d.domingo ? "dom" : ""}${d.feriado ? " fer" : ""}${d.hoy ? " hoy" : ""}`} title={d.feriado || undefined}><span>{d.letra}</span><b>{d.dia}</b></th>)}
              </tr>
            </thead>
            <tbody>
              {resumen.map((p) => {
                const porDia = new Map(p.detalle.map((d) => [d.fecha, d]));
                return (
                  <tr key={p.id}>
                    <th scope="row" className="rrhh-grid-nombre"><span>{p.nombre}</span><small>{p.dias} d</small></th>
                    {dias.map((d) => {
                      const dia = porDia.get(d.iso);
                      const sel = celda && celda.id === p.id && celda.fecha === d.iso ? " sel" : "";
                      const base = `${d.domingo ? "dom" : ""}${d.feriado ? " fer" : ""}${d.hoy ? " hoy" : ""}`;
                      if (dia) return <td key={d.iso} className={`${base} fl ${colorDia(dia)}${sel}`} title={`${fechaCorta(d.iso)}: ${dia.entrada || "—"} a ${dia.salida || "—"}`} onClick={() => setCelda({ id: p.id, fecha: d.iso })}>{(dia.entrada || "··").slice(0, 5)}</td>;
                      // 05/12: vacaciones («V») o licencia («L») aprobadas en gris; antes del ingreso o después de la baja, vacío.
                      const rh = rrhh ? rrhh.dia(p, d.iso) : { marca: "", fuera: false };
                      if (rh.marca && !rh.fuera) return <td key={d.iso} className={`${base} fl-ausente`} title={`${fechaCorta(d.iso)}: ${rh.detalle}`}>{rh.marca === "C" ? "🎂" : rh.marca}</td>;
                      const falta = !rh.fuera && !d.domingo && !d.sabado && !d.feriado && d.iso < hoy; // sábado: se trabaja poco, no se marca falta
                      return <td key={d.iso} className={`${base}${falta ? " fl-falta" : ""}`} title={falta ? "No fichó" : rh.fuera ? "Fuera de su período en la empresa" : d.feriado || undefined}>{falta ? "—" : ""}</td>;
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {elegido && persona ? (
        <p className="rrhh-cal-detalle small" role="status"><b>{persona.nombre}</b> · {fechaCorta(elegido.fecha)}: entrada {elegido.entrada || "—"} · {elegido.salidaAlmuerzo ? `almuerzo ${elegido.salidaAlmuerzo}–${elegido.vueltaAlmuerzo || "?"}` : "sin almuerzo"} · salida {elegido.salida || "—"}{avisosTexto(elegido, reglas).length ? ` · ${avisosTexto(elegido, reglas).join(", ")}` : " · en orden"} <button type="button" className="ghost small" onClick={() => setCelda(null)}>Cerrar</button></p>
      ) : null}
      {resumen.length ? (
        <div className="fichero-lista fichero-resumen">
          <h3>Resumen de {MESES_CAL[m - 1]}</h3>
          {resumen.map((p) => (
            <div key={p.id} className="fichero-fila">
              <button type="button" className="fichero-quien fichero-abrir" aria-expanded={abierto === p.id} onClick={() => setAbierto(abierto === p.id ? "" : p.id)}><strong>{p.nombre}</strong><small className="muted">{p.dias} días · {textoHoras(p.trabajado)} trabajadas</small></button>
              <div className="fichero-horas">
                <span className={p.tarde ? "fl-txt-rojo" : ""}><b>Tarde</b> {p.tarde}{p.tarde ? ` (${p.tardeMin} min)` : ""}</span>
                <span className={p.olvidos ? "fl-txt-rojo" : ""}><b>Sin entrada a la mañana</b> {p.olvidos}</span>
                <span className={p.almuerzoLargo ? "fl-txt-naranja" : ""}><b>Almuerzo largo</b> {p.almuerzoLargo}</span>
                <span className={p.sinSalida ? "fl-txt-rojo" : ""}><b>Sin salida</b> {p.sinSalida}</span>
                <span className={p.antes ? "fl-txt-naranja" : ""}><b>Se fue antes</b> {p.antes}</span>
                <span className={p.extraMin ? "fl-txt-azul" : ""}><b>Horas extra</b> {textoHoras(p.extraMin)}</span>
              </div>
            </div>
          ))}
          <p className="muted small">Horas extra desde las {reglas.salida} cuando la salida pasa la tolerancia. Los días sin «Salida» no suman horas.</p>
        </div>
      ) : null}
    </section>
  );
}
