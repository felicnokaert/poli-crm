import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { CHEQUE_ESTADOS, CHEQUE_FILTROS, alertaCheque, arToday } from "./cobros-logic.mjs";
import { FILTRO_TIPO_CHEQUE, contarPorTipo, filtrarPorTipoCheque, formatoCheque, numeroCheque, porFechaDeCobro, quienDelCheque, resumenTipos, tipoCheque } from "./cheque-format.mjs";
import { listarCajas, listarCheques, moverCheque, notaCheque } from "./cobros-data.mjs";
import { Pager, usePaged } from "./Pager.jsx";
import { Aviso, SinBase, ars, bajarCsv, dia, useCobros, useLoad } from "./CobrosParts.jsx";

// Cobros → Cheques y e-cheqs (03/12): la cartera completa, como /cheques de PoliRecibos. Depositar (en un banco),
// endosar (a quién), acreditar (si se elige una caja-banco, el importe entra a esa caja), rechazar o volver a cartera.
// Avisa los vencidos sin depositar y los que vencen en 3 días.

const label = (id) => CHEQUE_ESTADOS.find(([k]) => k === id)?.[1] || id;
const ACCIONES = { en_cartera: ["depositar", "endosar", "acreditar", "rechazar"], depositado: ["acreditar", "rechazar", "cartera"], endosado: ["cartera"], acreditado: ["cartera"], rechazado: ["cartera"] };
const NOMBRE = { depositar: "Depositar", endosar: "Endosar", acreditar: "Acreditar", rechazar: "Rechazado", cartera: "Volver a cartera" };

function Mover({ db, cheque, accion, cajas, user, onDone, onCancel }) {
  const [fecha, setFecha] = useState(arToday());
  const [cajaId, setCajaId] = useState(cheque.caja_deposito_id || "");
  const [texto, setTexto] = useState("");
  const [aviso, setAviso] = useState(null);
  const bancos = cajas.filter((c) => c.activa !== false && (c.tipo === "banco" || c.tipo === "billetera"));
  const ok = async () => {
    setAviso(null);
    try {
      const r = await moverCheque(db, { cheque, accion, fecha, cajaId, endosadoA: texto, motivo: texto, cajas, user });
      if (!r.ok) setAviso({ texto: r.aviso, error: true }); else onDone(r.aviso || `${formatoCheque(cheque, cheque.pago?.tipo)}: ${NOMBRE[accion].toLowerCase()} listo.`);
    } catch (error) { setAviso({ texto: `No se pudo: ${error?.message || error}`, error: true }); }
  };
  return (
    <div className="recibos-editor">
      <div className="recibos-campos">
        <label>Fecha<input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} /></label>
        {(accion === "depositar" || accion === "acreditar") && <label>Banco (caja){" "}
          <select value={cajaId} onChange={(e) => setCajaId(e.target.value)}><option value="">Sin elegir</option>{bancos.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select>
        </label>}
        {accion === "endosar" && <label className="recibos-ancho">A quién se endosó<input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Proveedor" /></label>}
        {accion === "rechazar" && <label className="recibos-ancho">Motivo del rechazo<input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Ej. sin fondos" /></label>}
      </div>
      {accion === "acreditar" && <p className="small muted">{cajaId ? "El importe entra a esa caja-banco." : "Sin banco elegido no se suma a ninguna caja."}</p>}
      <div className="recibos-botones"><button type="button" className="primary" onClick={ok}>{NOMBRE[accion]}</button><button type="button" className="secondary" onClick={onCancel}>Cancelar</button></div>
      <Aviso aviso={aviso} />
    </div>
  );
}

export default function CobrosCheques({ client }) {
  const { db, user } = useCobros(client);
  const [filtro, setFiltro] = useState("cartera");
  const [abierto, setAbierto] = useState({ id: "", accion: "" });
  const [aviso, setAviso] = useState(null);
  const [tipo, setTipo] = useState("");
  const lista = useLoad(() => listarCheques(db, filtro), filtro, !!db);
  const cajas = useLoad(() => listarCajas(db), "cajas", !!db);
  const todos = lista.data || [];
  const cuenta = contarPorTipo(todos);
  // Vencimientos: siempre por la fecha de COBRO (la principal), nunca por la emisión.
  const cheques = [...filtrarPorTipoCheque(todos, tipo)].sort(porFechaDeCobro);
  const paged = usePaged(cheques, 25, `${filtro}|${tipo}`);
  if (!db) return <SinBase />;
  const hoy = arToday();
  const vencidos = cheques.filter((c) => alertaCheque(c, hoy)?.tipo === "vencido").length;
  const pronto = cheques.filter((c) => alertaCheque(c, hoy)?.tipo === "vence_pronto").length;
  const total = cheques.reduce((s, c) => s + Number(c.importe || 0), 0);
  const nota = async (c) => {
    const texto = window.prompt("Nota del cheque (ej. «esperar confirmación de MASTIN antes del RC»)", c.notas || "");
    if (texto == null) return;
    try { await notaCheque(db, c, texto, user); lista.reload(); } catch (error) { setAviso({ texto: `No se pudo: ${error?.message || error}`, error: true }); }
  };
  const csv = () => bajarCsv(`cheques-${hoy}.csv`, [["Tipo", "Número", "Banco", "Cliente", "Librador", "Empresa", "Cobro (vence)", "Emitido el", "Estado", "Endosado a", "Importe"], ...cheques.map((c) => [tipoCheque(c, c.pago?.tipo), numeroCheque(c.nro), c.banco, quienDelCheque(c.pago, c.librador_nombre).cliente, c.librador_nombre, c.pago?.unidad?.codigo, c.fecha_pago, c.fecha_emision, label(c.estado), c.endosado_a, String(c.importe).replace(".", ",")])]);
  return (
    <div className="recibos-bandeja">
      <div className="billing-filters">
        <select value={filtro} onChange={(e) => setFiltro(e.target.value)} aria-label="Qué cheques">{CHEQUE_FILTROS.map(([id, t]) => <option key={id} value={id}>{t}</option>)}</select>
        <select value={tipo} onChange={(e) => setTipo(e.target.value)} aria-label="Cheques o e-cheqs">{FILTRO_TIPO_CHEQUE.map(([id, t]) => <option key={id} value={id}>{id === "cheques" ? `${t} (${cuenta.cheques})` : id === "echeqs" ? `${t} (${cuenta.echeqs})` : t}</option>)}</select>
        {cheques.length > 0 && <span className="small">{resumenTipos(contarPorTipo(cheques))} · {ars(total)}</span>}
        {vencidos > 0 && <span className="purchasing-chip is-sin-stock"><AlertTriangle size={12} aria-hidden="true" /> {vencidos} vencidos sin depositar</span>}
        {pronto > 0 && <span className="purchasing-chip is-bajo">{pronto} vencen en 3 días</span>}
        {cheques.length > 0 && <button type="button" className="secondary" onClick={csv}>Descargar CSV</button>}
      </div>
      <Aviso aviso={aviso} />
      {lista.loading && !lista.data ? <p className="muted">Cargando…</p>
        : lista.error ? <p className="recibos-error">No se pudo leer: {lista.error}</p>
          : cheques.length === 0 ? <p className="muted">No hay cheques ni e-cheqs en ese estado. Se cargan al confirmar un pago con cheque o e-cheq en «Por revisar».</p>
            : <div className="recibos-pagos">
              {paged.rows.map((c) => {
                const alerta = alertaCheque(c, hoy);
                const quien = quienDelCheque(c.pago, c.librador_nombre);
                const open = abierto.id === c.id;
                return (
                  <article key={c.id} className={`recibos-pago${open ? " is-open" : ""}`}>
                    <header className="recibos-pago-head">
                      <div><span className="recibos-importe">{ars(c.importe)}</span><span className="muted small"> · <b className={`cobros-tipo-cheque${tipoCheque(c, c.pago?.tipo) === "E-cheq" ? " is-echeq" : ""}`}>{formatoCheque(c, c.pago?.tipo)}</b> · {c.banco || "banco sin cargar"}</span></div>
                      <div className="recibos-pago-chips">
                        {c.pago?.unidad?.codigo && <span className="purchasing-chip">{c.pago.unidad.codigo}</span>}
                        <span className="purchasing-chip">{label(c.estado)}{c.estado_fecha ? ` ${dia(c.estado_fecha)}` : ""}</span>
                        {alerta && <span className={`purchasing-chip ${alerta.tipo === "vencido" ? "is-sin-stock" : "is-bajo"}`}>{alerta.tipo === "vencido" ? `Venció hace ${Math.abs(alerta.dias)} d` : alerta.dias === 0 ? "Vence hoy" : `Vence en ${alerta.dias} d`}</span>}
                      </div>
                    </header>
                    <p className="recibos-pago-quien"><b className={quien.sinCliente ? "muted" : ""}>{quien.texto}</b><span className="muted small"> · {c.fecha_pago ? <b>cobro {dia(c.fecha_pago)}</b> : <b className="recibos-error">falta la fecha de cobro</b>}{c.fecha_emision ? ` · emitido el ${dia(c.fecha_emision)}` : ""}{quien.librador ? ` · librador ${quien.librador}` : ""}</span></p>
                    {c.endosado_a && <p className="small">Endosado a <b>{c.endosado_a}</b></p>}
                    {c.rechazo_motivo && <p className="small recibos-error">Rechazado: {c.rechazo_motivo}</p>}
                    {c.notas && <p className="small muted">Nota: {c.notas}</p>}
                    {!open && <div className="recibos-botones">
                      {(ACCIONES[c.estado] || []).map((a, i) => <button key={a} type="button" className={i === 0 && (a === "acreditar" || a === "depositar") ? "primary" : "secondary"} onClick={() => { setAbierto({ id: c.id, accion: a }); setAviso(null); }}>{NOMBRE[a]}</button>)}
                      <button type="button" className="secondary" onClick={() => nota(c)}>Nota</button>
                    </div>}
                    {open && <Mover db={db} cheque={c} accion={abierto.accion} cajas={cajas.data || []} user={user} onCancel={() => setAbierto({ id: "", accion: "" })} onDone={(texto) => { setAbierto({ id: "", accion: "" }); setAviso({ texto }); lista.reload(); }} />}
                  </article>
                );
              })}
            </div>}
      <Pager paged={paged} label="cheques" />
    </div>
  );
}
