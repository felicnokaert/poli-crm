import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Check, FileText, Trash2, Upload, X } from "lucide-react";
import { supabase as defaultClient } from "./online.js";
import { adminFetch } from "./admin-api.mjs";
import { shrinkImage, toBase64 } from "./ReadSupplierDoc.jsx";
import {
  DOCUMENTOS, TIPOS, borradorDe, catalogos, chequesDe, descartarPago, esCheque, faltantes, guardarPago, leido, listarBandeja, parseMonto, sugerirClientes,
} from "./recibos-bandeja.mjs";
import { medioDePago } from "./cheque-format.mjs";

// Cobros → «Por revisar» (03/12): la bandeja de PoliRecibos dentro de la app. Se sube la foto o el PDF del comprobante
// (desde el celular el sistema ofrece Cámara o Archivos), el motor de PoliRecibos lo lee y lo guarda en el esquema
// «recibos», y acá se asigna el cliente (sugerido por CUIT, por nombre ya visto o parecido) y se confirma.
// Todo se escribe con la sesión de la persona: la base decide quién puede (recibos_puede()).

const BUCKET = "recibos-comprobantes";
const MAX_BYTES = 3 * 1024 * 1024;
const PAGE = 20;
const fmt = (n, moneda) => (n == null || n === "" ? "Sin importe" : `${moneda === "USD" ? "USD " : "$ "}${Number(n).toLocaleString("es-AR", { minimumFractionDigits: moneda === "USD" ? 2 : 0, maximumFractionDigits: 2 })}`);
const day = (iso) => (iso ? `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}/${String(iso).slice(2, 4)}` : "sin fecha");
const tipoLabel = (id) => TIPOS.find(([key]) => key === id)?.[1] || id || "—";

/** Sube un archivo al motor y devuelve { pago_id, archivo_repetido, posible_duplicado, aviso }. */
export async function subirComprobante(file, fetcher = adminFetch) {
  const ready = await shrinkImage(file);
  if (ready.size > MAX_BYTES) throw new Error("pesa más de 3 MB: sacale una foto o achicá el PDF");
  const response = await fetcher({ action: "recibos", op: "leer", file: await toBase64(ready), mime: ready.type || "application/pdf", name: file.name });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.ok) throw new Error(body.error || `el servidor respondió ${response.status}`);
  return body;
}

function Subida({ db, por, onDone }) {
  const [items, setItems] = useState([]);
  const inputRef = useRef(null);
  const busy = items.some((item) => item.state === "leyendo");
  const pick = async (event) => {
    const files = [...(event.target.files || [])];
    event.target.value = "";
    if (!files.length) return;
    const start = files.map((file, index) => ({ key: `${Date.now()}-${index}`, name: file.name, state: "esperando", text: "" }));
    setItems((current) => [...start, ...current].slice(0, 12));
    for (let index = 0; index < files.length; index += 1) {
      const key = start[index].key;
      setItems((current) => current.map((item) => (item.key === key ? { ...item, state: "leyendo" } : item)));
      try {
        const result = await subirComprobante(files[index]);
        if (result.pago_id && !result.archivo_repetido && por) {
          try { await db.from("pagos").update({ subido_por: por }).eq("id", result.pago_id); } catch { /* el nombre es un extra */ }
        }
        const text = result.archivo_repetido ? "Ese archivo ya estaba cargado." : result.aviso || (result.posible_duplicado ? "Leído. Ojo: puede estar repetido." : "Leído: quedó en la bandeja.");
        setItems((current) => current.map((item) => (item.key === key ? { ...item, state: result.archivo_repetido || result.posible_duplicado ? "aviso" : "ok", text } : item)));
      } catch (error) {
        setItems((current) => current.map((item) => (item.key === key ? { ...item, state: "error", text: `No se pudo: ${error?.message || error}.` } : item)));
      }
    }
    onDone?.();
  };
  return (
    <div className="recibos-subida">
      <input ref={inputRef} type="file" accept="image/*,application/pdf" multiple hidden onChange={pick} />
      <button type="button" className="primary" disabled={busy} onClick={() => inputRef.current?.click()}><Upload size={16} aria-hidden="true" /> {busy ? "Leyendo…" : "Subir comprobante"}</button>
      <span className="muted small">Foto o PDF de la transferencia, cheque, depósito u orden de pago. Se lee solo (puede tardar unos segundos).</span>
      {items.length > 0 && <ul className="recibos-subidas small">
        {items.map((item) => <li key={item.key} className={`is-${item.state}`}><span className="recibos-subida-nombre">{item.name}</span><span>{item.state === "leyendo" ? "Leyendo…" : item.state === "esperando" ? "En espera" : item.text}</span></li>)}
      </ul>}
    </div>
  );
}

function ClientePicker({ db, pago, value, onPick }) {
  const [texto, setTexto] = useState("");
  const [lista, setLista] = useState({ loading: true, rows: [] });
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(async () => {
      try {
        const rows = await sugerirClientes(db, pago, texto);
        if (alive) setLista({ loading: false, rows });
      } catch { if (alive) setLista({ loading: false, rows: [] }); }
    }, texto ? 300 : 0);
    return () => { alive = false; clearTimeout(timer); };
  }, [db, pago, texto]);
  return (
    <div className="recibos-cliente">
      <span className="recibos-label">Cliente</span>
      {value.cliente_id ? (
        <p className="recibos-elegido"><b>{value.cliente_nombre || "Cliente elegido"}</b> <button type="button" className="secondary small" onClick={() => onPick(null)}>Cambiar</button></p>
      ) : (
        <>
          <input type="search" value={texto} onChange={(event) => setTexto(event.target.value)} placeholder="Buscar por nombre o CUIT" aria-label="Buscar cliente" />
          {lista.loading ? <p className="muted small">Buscando sugerencias…</p> : lista.rows.length === 0 ? <p className="muted small">{texto ? "No hay clientes con ese nombre o CUIT." : "Sin sugerencias: buscalo por nombre o CUIT."}</p> : (
            <ul className="recibos-sugerencias">
              {lista.rows.map((row) => (
                <li key={row.id}><button type="button" onClick={() => onPick(row)}><b>{row.razon_social}</b><span className="muted small">{row.cuit ? `CUIT ${row.cuit} · ` : ""}{row.motivo}</span></button></li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

function ChequesForm({ cheques, onChange, echeq = false }) {
  const set = (index, key, value) => onChange(cheques.map((row, i) => (i === index ? { ...row, [key]: value } : row)));
  return (
    <fieldset className="recibos-cheques">
      <legend>{echeq ? "E-cheqs" : "Cheques"}</legend>
      {cheques.map((row, index) => (
        <div key={row.id || `nuevo-${index}`} className="recibos-cheque">
          <label>{echeq ? "N° de e-cheq" : "N° de cheque"}<input value={row.nro || ""} onChange={(event) => set(index, "nro", event.target.value)} inputMode="numeric" /></label>
          <label>Emisión<input type="date" value={row.fecha_emision || ""} onChange={(event) => set(index, "fecha_emision", event.target.value)} /></label>
          <label>Pago<input type="date" value={row.fecha_pago || ""} onChange={(event) => set(index, "fecha_pago", event.target.value)} /></label>
          {row.importe != null && <span className="muted small">{fmt(row.importe)}{row.librador_nombre ? ` · ${row.librador_nombre}` : ""}</span>}
        </div>
      ))}
      {cheques.length === 0 && <button type="button" className="secondary small" onClick={() => onChange([{ nro: "", fecha_emision: "", fecha_pago: "" }])}>{echeq ? "Cargar el e-cheq" : "Cargar el cheque"}</button>}
    </fieldset>
  );
}

function PagoEditor({ db, pago, cat, user, por, onClose, onSaved }) {
  const [borrador, setBorrador] = useState(() => borradorDe(pago));
  const [cheques, setCheques] = useState([]);
  const [state, setState] = useState({ busy: "", error: "", aviso: "" });
  useEffect(() => {
    if (!esCheque(pago.tipo) && !esCheque(borrador.tipo)) return undefined;
    let alive = true;
    chequesDe(db, pago.id).then((rows) => { if (alive) setCheques(rows); }).catch(() => {});
    return () => { alive = false; };
  }, [db, pago.id, pago.tipo, borrador.tipo]);
  const set = (key, value) => setBorrador((current) => ({ ...current, [key]: value }));
  const cuentas = useMemo(() => cat.cuentas.filter((c) => !borrador.unidad_id || c.unidad_id === borrador.unidad_id), [cat.cuentas, borrador.unidad_id]);
  const falta = faltantes(borrador, esCheque(borrador.tipo) ? cheques : []);
  const run = async (confirmar) => {
    setState({ busy: confirmar ? "Confirmando…" : "Guardando…", error: "", aviso: "" });
    try {
      const result = await guardarPago(db, { pago, borrador, cheques, confirmar, user, por });
      if (!result.ok) return setState({ busy: "", error: result.aviso || "No se pudo guardar.", aviso: "" });
      if (confirmar && !result.confirmado) return setState({ busy: "", error: "", aviso: result.aviso || "Guardado, pero no se confirmó." });
      onSaved?.(result.confirmado ? "Pago confirmado." : "Cambios guardados.");
    } catch (error) {
      setState({ busy: "", error: `No se pudo guardar: ${error?.message || error}`, aviso: "" });
    }
  };
  const descartar = async () => {
    const motivo = typeof window !== "undefined" ? window.prompt("¿Por qué se descarta? (repetido, no es un pago, de prueba…)", "") : "";
    if (motivo === null) return;
    setState({ busy: "Descartando…", error: "", aviso: "" });
    try {
      const result = await descartarPago(db, { pago, user, por, motivo });
      if (!result.ok) return setState({ busy: "", error: result.aviso, aviso: "" });
      onSaved?.("Pago descartado.");
    } catch (error) { setState({ busy: "", error: `No se pudo descartar: ${error?.message || error}`, aviso: "" }); }
  };
  return (
    <div className="recibos-editor">
      <div className="recibos-campos">
        <label>Fecha<input type="date" value={borrador.fecha} onChange={(event) => set("fecha", event.target.value)} /></label>
        <label>Importe<input value={borrador.importe} inputMode="decimal" onChange={(event) => set("importe", event.target.value)} onBlur={() => { const n = parseMonto(borrador.importe); if (n != null) set("importe", String(n)); }} /></label>
        <label>Moneda<select value={borrador.moneda} onChange={(event) => set("moneda", event.target.value)}><option value="ARS">Pesos</option><option value="USD">Dólares</option></select></label>
        <label>Forma<select value={borrador.tipo} onChange={(event) => set("tipo", event.target.value)}>{TIPOS.map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select></label>
        <label>Empresa<select value={borrador.unidad_id} onChange={(event) => setBorrador((current) => ({ ...current, unidad_id: event.target.value, cuenta_id: "" }))}><option value="">Elegir…</option>{cat.unidades.map((u) => <option key={u.id} value={u.id}>{u.nombre || u.codigo}{u.tipo === "tercero" ? " (terceros)" : ""}</option>)}</select></label>
        <label>Cuenta destino<select value={borrador.cuenta_id} onChange={(event) => set("cuenta_id", event.target.value)}><option value="">Sin cuenta</option>{cuentas.map((c) => <option key={c.id} value={c.id}>{[c.banco, c.alias, c.moneda].filter(Boolean).join(" · ")}</option>)}</select></label>
        <label className="recibos-ancho">Nº de operación<input value={borrador.referencia} onChange={(event) => set("referencia", event.target.value)} /></label>
      </div>
      <ClientePicker db={db} pago={pago} value={borrador} onPick={(row) => setBorrador((current) => ({ ...current, cliente_id: row?.id || "", cliente_nombre: row?.razon_social || "" }))} />
      {esCheque(borrador.tipo) && <ChequesForm cheques={cheques} onChange={setCheques} echeq={borrador.tipo === "echeq"} />}
      {falta.length > 0 && <p className="muted small">Para confirmar falta {falta.join(", ")}.</p>}
      {state.error && <p className="recibos-error small" role="alert">{state.error}</p>}
      {state.aviso && <p className="quote-warn small" role="status">{state.aviso}</p>}
      <div className="recibos-botones">
        <button type="button" className="primary" disabled={!!state.busy || falta.length > 0} onClick={() => run(true)}><Check size={16} aria-hidden="true" /> {state.busy === "Confirmando…" ? state.busy : "Confirmar: llegó al banco"}</button>
        <button type="button" className="secondary" disabled={!!state.busy} onClick={() => run(false)}>{state.busy === "Guardando…" ? state.busy : "Guardar sin confirmar"}</button>
        <button type="button" className="secondary" disabled={!!state.busy} onClick={descartar}><Trash2 size={15} aria-hidden="true" /> Descartar</button>
        <button type="button" className="secondary" disabled={!!state.busy} onClick={onClose}><X size={15} aria-hidden="true" /> Cerrar</button>
      </div>
    </div>
  );
}

function PagoCard({ db, storage, pago, cat, user, por, open, onOpen, onClose, onSaved }) {
  const datos = leido(pago);
  const unidad = cat.unidades.find((u) => u.id === (pago.unidad_id || pago.unidad_sugerida_id));
  const repetido = pago.duplicados.find((d) => d.motivo === "referencia_e_importe") || pago.duplicados[0];
  const verArchivo = async () => {
    if (!pago.archivo_path || !storage) return;
    const win = typeof window !== "undefined" ? window.open("", "_blank") : null;
    try {
      const { data, error } = await storage.from(BUCKET).createSignedUrl(pago.archivo_path, 600);
      if (error || !data?.signedUrl) throw error || new Error("sin link");
      if (win) win.location.href = data.signedUrl; else window.location.href = data.signedUrl;
    } catch { win?.close(); window.alert?.("No se pudo abrir el archivo."); }
  };
  return (
    <article className={`recibos-pago${open ? " is-open" : ""}`}>
      <header className="recibos-pago-head">
        <div>
          <strong className="recibos-importe">{fmt(pago.importe, pago.moneda)}</strong>
          <span className="muted small"> · {day(pago.fecha_operacion)} · {esCheque(pago.tipo) || (pago.cheques || []).length ? medioDePago(pago) : tipoLabel(pago.tipo)}</span>
        </div>
        <div className="recibos-pago-chips">
          {datos.documento && datos.documento !== "comprobante_pago" && <span className="purchasing-chip">{DOCUMENTOS[datos.documento] || datos.documento}</span>}
          {repetido && <span className="purchasing-chip is-sin-stock"><AlertTriangle size={12} aria-hidden="true" /> {repetido.motivo === "referencia_e_importe" ? "Mismo Nº e importe que otro" : "Parecido a otro"}</span>}
        </div>
      </header>
      <p className="recibos-pago-quien">
        {pago.cliente?.razon_social ? <><b>{pago.cliente.razon_social}</b> <span className="muted small">(sugerido)</span></> : <span>{datos.pagador || <span className="muted">Pagador sin leer</span>}</span>}
        {datos.pagadorCuit && <span className="muted small"> · CUIT {datos.pagadorCuit}</span>}
        {unidad && <span className="muted small"> · {unidad.codigo}</span>}
      </p>
      {pago.sugerencia_motivo && <p className="muted small recibos-motivo">{pago.sugerencia_motivo}</p>}
      {repetido && <p className="quote-warn small">Otro pago {repetido.otro_estado ? `(${String(repetido.otro_estado).replace(/_/g, " ")})` : ""} del {day(repetido.otro_fecha)} por {fmt(repetido.otro_importe)}{repetido.otro_cliente ? ` de ${repetido.otro_cliente}` : ""}. Si es el mismo, descartalo.</p>}
      {!open && <div className="recibos-botones">
        <button type="button" className="primary" onClick={onOpen}>Revisar y confirmar</button>
        {pago.archivo_path && <button type="button" className="secondary" onClick={verArchivo}><FileText size={15} aria-hidden="true" /> Ver archivo</button>}
      </div>}
      {open && <>
        {pago.archivo_path && <button type="button" className="secondary small recibos-ver" onClick={verArchivo}><FileText size={14} aria-hidden="true" /> Ver archivo</button>}
        <PagoEditor db={db} pago={pago} cat={cat} user={user} por={por} onClose={onClose} onSaved={onSaved} />
      </>}
    </article>
  );
}

export default function RecibosBandeja({ client = defaultClient }) {
  const db = useMemo(() => (typeof client?.schema === "function" ? client.schema("recibos") : null), [client]);
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [state, setState] = useState({ loading: true, error: "", total: 0, pagos: [] });
  const [cat, setCat] = useState({ unidades: [], cuentas: [] });
  const [who, setWho] = useState({ user: null, por: "" });
  const [open, setOpen] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!client?.auth?.getUser) return;
    let alive = true;
    (async () => {
      try {
        const { data } = await client.auth.getUser();
        const user = data?.user || null;
        if (alive) setWho({ user, por: user?.user_metadata?.full_name || user?.email || "" });
      } catch { /* sin usuario: la base frena */ }
    })();
    return () => { alive = false; };
  }, [client]);
  useEffect(() => {
    if (!db) return undefined;
    let alive = true;
    catalogos(db).then((data) => { if (alive) setCat(data); }).catch(() => {});
    return () => { alive = false; };
  }, [db]);
  useEffect(() => {
    if (!db) { setState({ loading: false, error: "Sin conexión a la base: los cobros se cargan con la app en línea.", total: 0, pagos: [] }); return undefined; }
    let alive = true;
    setState((current) => ({ ...current, loading: true, error: "" }));
    listarBandeja(db, { page, pageSize: PAGE })
      .then((data) => { if (alive) setState({ loading: false, error: "", ...data }); })
      .catch((error) => { if (alive) setState({ loading: false, error: `No se pudo leer la bandeja: ${error?.message || error}`, total: 0, pagos: [] }); });
    return () => { alive = false; };
  }, [db, page, reload]);
  const refresh = useCallback(() => setReload((n) => n + 1), []);
  const saved = (text) => { setOpen(""); setNotice(text); refresh(); };
  const pages = Math.max(1, Math.ceil(state.total / PAGE));
  return (
    <div className="recibos-bandeja">
      <Subida db={db} por={who.por} onDone={refresh} />
      {notice && <p className="form-notice" role="status">{notice}</p>}
      <div className="recibos-bandeja-head">
        <h3>Por revisar {state.total ? <span className="muted">({state.total})</span> : null}</h3>
        <button type="button" className="secondary small" onClick={refresh} disabled={state.loading}>Actualizar</button>
      </div>
      {state.loading && !state.pagos.length ? <p className="muted">Cargando…</p>
        : state.error ? <p className="recibos-error">{state.error}</p>
          : state.pagos.length === 0 ? <p className="muted">No hay pagos por revisar. Subí un comprobante y aparece acá.</p>
            : <div className="recibos-pagos">
              {state.pagos.map((pago) => (
                <PagoCard key={pago.id} db={db} storage={client?.storage} pago={pago} cat={cat} user={who.user} por={who.por}
                  open={open === pago.id} onOpen={() => { setOpen(pago.id); setNotice(""); }} onClose={() => setOpen("")} onSaved={saved} />
              ))}
            </div>}
      {pages > 1 && <div className="recibos-botones recibos-paginas">
        <button type="button" className="secondary small" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Anterior</button>
        <span className="small">Página {page} de {pages}</span>
        <button type="button" className="secondary small" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Siguiente</button>
      </div>}
    </div>
  );
}
