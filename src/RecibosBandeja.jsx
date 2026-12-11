import { Pager, serverPaged } from "./Pager.jsx";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Check, FileText, PencilLine, RefreshCw, Trash2, Undo2, Upload, X } from "lucide-react";
import { supabase as defaultClient } from "./online.js";
export { buscarEnDiario } from "./cobros-diario-link.mjs";
import { buscarEnDiario } from "./cobros-diario-link.mjs";
import { adminFetch } from "./admin-api.mjs";
import { shrinkImage, toBase64 } from "./ReadSupplierDoc.jsx";
import {
  DOCUMENTOS, TIPOS, borradorDe, catalogos, chequesDe, crearPagoManual, descartarPago, emisionPorDefecto, esCheque, faltantes, guardarPago, leido, listarBandeja,
  listarDescartados, marcarConRecibo, parseMonto, recuperarPago, sugerirClientes, tcDelDia, textoConfirmar, brutoDelRecibo, opcionesEmpresaYCuenta, terceroDeCuenta, controlMoneda,
  yaCargadoTexto,
} from "./recibos-bandeja.mjs";
import { cobroDelPago, medioDePago } from "./cheque-format.mjs";
import { textoDiario } from "./recibos-diario.mjs";

// Cobros → «Por revisar» (03/12): la bandeja de PoliRecibos dentro de la app. Se sube la foto o el PDF del comprobante
// (desde el celular el sistema ofrece Cámara o Archivos), la app lo lee con IA en su servidor (lib/recibos-lector.mjs) y lo
// guarda en el esquema «recibos», y acá se asigna el cliente (sugerido por CUIT, por nombre ya visto o parecido) y se
// confirma. También: cargar a mano, volver a leer, «ya tenía recibo», ver/recuperar descartados, TC de dólares y caja.
// Todo se escribe con la sesión de la persona: la base decide quién puede (recibos_puede()).

const BUCKET = "recibos-comprobantes";
const MAX_BYTES = 3 * 1024 * 1024;
const PAGE = 20;
const fmt = (n, moneda) => (n == null || n === "" ? "Sin importe" : `${moneda === "USD" ? "USD " : "$ "}${Number(n).toLocaleString("es-AR", { minimumFractionDigits: moneda === "USD" ? 2 : 0, maximumFractionDigits: 2 })}`);
const day = (iso) => (iso ? `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}/${String(iso).slice(2, 4)}` : "sin fecha");
// Estado del otro pago en palabras (no «extraido»).
const ESTADOS_PAGO = { recibido: "por revisar", extraido: "por revisar", sugerido: "por revisar", confirmado: "confirmado", recibo_emitido: "con recibo", enviado: "con recibo enviado", descartado: "descartado" };
export const estadoPago = (estado) => ESTADOS_PAGO[estado] || String(estado || "").replace(/_/g, " ");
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

/** Lo que sirve para soltar o pegar como comprobante: fotos y PDF. */
export const sirveComoComprobante = (file) => /^image\//i.test(file?.type || "") || /pdf$/i.test(file?.type || "") || /\.(pdf|jpe?g|png|webp|heic)$/i.test(file?.name || "");

function Subida({ db, por, onDone }) {
  const [items, setItems] = useState([]);
  const inputRef = useRef(null);
  const busy = items.some((item) => item.state === "leyendo");
  const [encima, setEncima] = useState(false);
  const [avisoSoltar, setAvisoSoltar] = useState("");
  const pick = async (event) => {
    const files = [...(event.target.files || [])];
    event.target.value = "";
    await procesar(files);
  };
  // 11/12 (Felipe: «poder arrastrar, lo arrastraría desde WhatsApp»): también se sueltan archivos encima (o se pegan con
  // Ctrl+V una captura). Solo fotos y PDF.
  const soltar = async (event) => {
    event.preventDefault();
    setEncima(false);
    const archivos = [...(event.dataTransfer?.files || [])];
    const sirven = archivos.filter(sirveComoComprobante);
    if (!sirven.length) {
      setAvisoSoltar(archivos.length ? "Solo se pueden soltar fotos o PDF." : "No llegó ningún archivo. Desde WhatsApp Web: descargá la foto o el PDF y arrastrá el archivo descargado (o copiá la imagen y pegala acá con Ctrl+V).");
      return;
    }
    setAvisoSoltar(sirven.length < archivos.length ? `${archivos.length - sirven.length} archivo(s) no eran foto ni PDF y no se subieron.` : "");
    await procesar(sirven);
  };
  const pegar = async (event) => {
    const archivos = [...(event.clipboardData?.files || [])].filter(sirveComoComprobante);
    if (!archivos.length) return;
    event.preventDefault();
    setAvisoSoltar("");
    await procesar(archivos.map((f, i) => (f.name && f.name !== "image.png" ? f : new File([f], `captura-${Date.now()}-${i + 1}.${(f.type.split("/")[1] || "png").replace("jpeg", "jpg")}`, { type: f.type }))));
  };
  const procesar = async (files) => {
    if (!files.length) return;
    const start = files.map((file, index) => ({ key: `${Date.now()}-${index}`, name: file.name, state: "esperando", text: "" }));
    setItems((current) => [...start, ...current].slice(0, 12));
    // 10/12 (Felipe: «que tarde lo menos posible»): se leen de a 3 a la vez en lugar de uno por uno.
    let siguiente = 0;
    const uno = async () => {
      while (siguiente < files.length) {
        const index = siguiente; siguiente += 1;
        await leerUno(index);
      }
    };
    const leerUno = async (index) => {
      const key = start[index].key;
      setItems((current) => current.map((item) => (item.key === key ? { ...item, state: "leyendo" } : item)));
      try {
        const result = await subirComprobante(files[index]);
        if (result.pago_id && !result.archivo_repetido && por) {
          try { await db.from("pagos").update({ subido_por: por }).eq("id", result.pago_id); } catch { /* el nombre es un extra */ }
        }
        const text = result.archivo_repetido ? yaCargadoTexto(result, estadoPago) : result.aviso || (result.posible_duplicado ? "Leído. Ojo: puede estar repetido." : "Leído: quedó en la bandeja.");
        setItems((current) => current.map((item) => (item.key === key ? { ...item, state: result.archivo_repetido || result.posible_duplicado || result.manual ? "aviso" : "ok", text } : item)));
        if (!result.archivo_repetido && files.length > 1) onDone?.(); // aparece en la bandeja sin esperar a los demás
      } catch (error) {
        setItems((current) => current.map((item) => (item.key === key ? { ...item, state: "error", text: `No se pudo: ${error?.message || error}.` } : item)));
      }
    };
    await Promise.all(Array.from({ length: Math.min(3, files.length) }, uno));
    onDone?.();
  };
  return (
    <div className={`recibos-subida recibos-soltar${encima ? " is-over" : ""}`} onDragOver={(e) => { if ([...(e.dataTransfer?.types || [])].includes("Files")) { e.preventDefault(); setEncima(true); } }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setEncima(false); }} onDrop={soltar} onPaste={pegar}>
      <input ref={inputRef} type="file" accept="image/*,application/pdf" multiple hidden onChange={pick} />
      <button type="button" className="primary" disabled={busy} onClick={() => inputRef.current?.click()}><Upload size={16} aria-hidden="true" /> {busy ? "Leyendo…" : "Subir comprobante"}</button>
      <span className="muted small">Foto o PDF de la transferencia, cheque, e-cheq, depósito u orden de pago. <span className="recibos-soltar-tip">También podés <b>arrastrarlo y soltarlo acá</b> (por ejemplo desde WhatsApp Web o una carpeta) o pegar una captura con Ctrl+V. </span>La app lo lee sola con IA (tarda unos segundos por archivo).</span>
      {encima && <span className="recibos-soltar-cartel" aria-hidden="true">Soltalo acá para subirlo</span>}
      {avisoSoltar && <p className="small quote-warn" role="status">{avisoSoltar}</p>}
      {items.length > 0 && <ul className="recibos-subidas small">
        {items.map((item) => <li key={item.key} className={`is-${item.state}`}><span className="recibos-subida-nombre">{item.name}</span><span>{item.state === "leyendo" ? "Leyendo…" : item.state === "esperando" ? "En espera" : item.text}</span></li>)}
      </ul>}
    </div>
  );
}

/** Para quien recién empieza (Juan Manuel, administración): qué hacer en cada paso y qué hacer si no entiende algo. */
export function AyudaBandeja() {
  return (
    <details className="cobros-borrador recibos-ayuda">
      <summary>¿Cómo se usa «Por revisar»? (leelo la primera vez)</summary>
      <ol className="small">
        <li><b>Subí el comprobante.</b> Tocá «Subir comprobante» y elegí la foto o el PDF (podés elegir varios a la vez), o arrastralo y soltalo encima (desde WhatsApp Web o una carpeta). En el celular te deja sacar la foto con la cámara. La app lo lee sola en unos segundos y aparece abajo.</li>
        <li><b>Revisalo contra el archivo.</b> Tocá «Revisar y confirmar» y después «Ver archivo». Mirá que coincidan el <b>importe</b>, la <b>fecha</b>, la <b>forma de pago</b> y el <b>Nº de operación</b>. Si algo está mal, corregilo: cada corrección le enseña a la lectura y la próxima vez lee mejor.</li>
        <li><b>Elegí el cliente y la empresa.</b> La app sugiere el cliente (por CUIT, por un pago anterior con ese nombre o por nombre parecido). Si no aparece, buscalo por nombre o CUIT. La empresa es la que emite el recibo (la cuenta donde entró la plata la dice).</li>
        <li><b>Cheques y e-cheqs:</b> la fecha principal es la de <b>cobro</b> (cuándo vence): sin ella no se confirma. La de emisión va aparte. <b>Dólares:</b> revisá el tipo de cambio (viene el BNA del día). <b>Efectivo:</b> elegí la caja donde entró.</li>
        <li><b>Confirmá</b> solo cuando la plata llegó al banco, tenés el cheque en mano o recibiste el efectivo. Los cheques y e-cheqs confirmados quedan <b>en cartera</b> (pestaña Cheques) hasta que los depositás o endosás. Si te falta algo, «Guardar sin confirmar» y seguís después.</li>
        <li><b>Orden de pago con retenciones:</b> la tarjeta te avisa el bruto. El recibo en Contabilium va por el bruto (lo cobrado + las retenciones, con su certificado).</li>
      </ol>
      <p className="small"><b>Si no entendés un comprobante:</b> no lo confirmes. Dejalo guardado sin confirmar y escribí qué pasa en «¿Falta algo?» (abajo de todo) o preguntale a Felipe o Yuliani. Algunos casos comunes:</p>
      <ul className="small">
        <li><b>La app no lo pudo leer</b> (dice «Guardado sin leer» o le falta el importe): tocá «Volver a leer» o completá los datos a mano mirando el archivo.</li>
        <li><b>No es un pago</b> (factura, presupuesto, cuenta corriente, una <b>COT</b>): la app lo descarta sola. Si se equivocó, buscalo en «Ver descartados» y tocá «Recuperar».</li>
        <li><b>Orden de pago del cliente + su transferencia:</b> son un solo cobro. La app deja la orden de respaldo y queda para confirmar solo el pago.</li>
        <li><b>Ya se hizo el recibo en Contabilium:</b> «Ya tenía recibo», así no se hace dos veces.</li>
        <li><b>Aviso «puede estar repetido»:</b> abrí los dos y, si es el mismo pago, descartá este.</li>
        <li><b>Pago sin comprobante</b> (efectivo, o te avisaron por teléfono): «Cargar a mano».</li>
      </ul>
    </details>
  );
}

const MANUAL_VACIO = { fecha: "", importe: "", moneda: "ARS", tipo: "efectivo", pagador: "", referencia: "", nota: "" };

function CargaManual({ db, user, por, onDone, onClose }) {
  const [form, setForm] = useState(() => ({ ...MANUAL_VACIO, fecha: new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10) }));
  const [state, setState] = useState({ busy: false, error: "" });
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const [tc, setTc] = useState(null);
  useEffect(() => {
    if (form.moneda !== "USD" || !db) { setTc(null); return undefined; }
    let alive = true;
    tcDelDia(db, form.fecha).then((row) => { if (alive) setTc(row); }).catch(() => { if (alive) setTc(null); });
    return () => { alive = false; };
  }, [db, form.moneda, form.fecha]);
  const control = controlMoneda({ importe: form.importe, moneda: form.moneda, tc });
  const pesosTxt = (n) => `$ ${Number(n).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const guardar = async (event) => {
    event.preventDefault();
    setState({ busy: true, error: "" });
    try {
      const result = await crearPagoManual(db, form, { user, por });
      if (!result.ok) return setState({ busy: false, error: result.aviso });
      onDone?.(result.id);
    } catch (error) { setState({ busy: false, error: `No se pudo guardar: ${error?.message || error}` }); }
  };
  return (
    <form className="recibos-editor recibos-manual" onSubmit={guardar}>
      <p className="small muted">Para un pago sin comprobante (efectivo, o te lo avisaron). Queda en la bandeja para elegir el cliente y confirmarlo.</p>
      <div className="recibos-campos">
        <label>Fecha<input type="date" value={form.fecha} onChange={(event) => set("fecha", event.target.value)} required /></label>
        <label>Importe<input value={form.importe} inputMode="decimal" onChange={(event) => set("importe", event.target.value)} required /></label>
        <label>Moneda<select value={form.moneda} onChange={(event) => set("moneda", event.target.value)}><option value="ARS">Pesos</option><option value="USD">Dólares</option></select></label>
        <label>Forma<select value={form.tipo} onChange={(event) => set("tipo", event.target.value)}>{TIPOS.map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select></label>
        <label className="recibos-ancho">Quién pagó<input value={form.pagador} onChange={(event) => set("pagador", event.target.value)} placeholder="Nombre como figura" /></label>
        <label className="recibos-ancho">Nº de operación<input value={form.referencia} onChange={(event) => set("referencia", event.target.value)} /></label>
        <label className="recibos-ancho">Nota<input value={form.nota} onChange={(event) => set("nota", event.target.value)} placeholder="Opcional" /></label>
      </div>
      {form.moneda === "USD" && (control.pesos !== null
        ? <p className="small muted">Dólar BNA billete del {String(tc.fecha).split("-").reverse().join("/")}: {pesosTxt(tc.venta)} → equivale a <b>{pesosTxt(control.pesos)}</b>.</p>
        : <p className="small muted">Al confirmar se usa el dólar BNA billete del día del cobro.</p>)}
      {control.aviso && <p className="recibos-error small" role="alert">{control.aviso}</p>}
      {state.error && <p className="recibos-error small" role="alert">{state.error}</p>}
      <div className="recibos-botones">
        <button type="submit" className="primary" disabled={state.busy}>{state.busy ? "Guardando…" : "Guardar en la bandeja"}</button>
        <button type="button" className="secondary" disabled={state.busy} onClick={onClose}><X size={15} aria-hidden="true" /> Cancelar</button>
      </div>
    </form>
  );
}

/** «Volver a leer» con la IA (servidor). */
export async function volverALeer(pagoId, fetcher = adminFetch) {
  const response = await fetcher({ action: "recibos", op: "releer", pago_id: pagoId });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || `el servidor respondió ${response.status}`);
  return body;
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
          {/* 06/12 (Felipe): la fecha PRINCIPAL es la de cobro (cuándo vence); la emisión es secundaria. */}
          <label>Fecha de cobro (vence)<input type="date" value={row.fecha_pago || ""} required aria-required="true" aria-invalid={!row.fecha_pago} onChange={(event) => set(index, "fecha_pago", event.target.value)} /></label>
          <label>Emitido el<input type="date" value={row.fecha_emision || ""} onChange={(event) => set(index, "fecha_emision", event.target.value)} /></label>
          <label>Importe<input value={row.importe ?? ""} inputMode="decimal" onChange={(event) => set(index, "importe", event.target.value)} /></label>
          {!row.fecha_pago && <p className="recibos-error small" role="alert">Falta la fecha de cobro: la lectura no la encontró. Cargala mirando el archivo; sin ella no se puede confirmar.</p>}
          {row.librador_nombre && <span className="muted small">{row.librador_nombre}</span>}
        </div>
      ))}
      <button type="button" className="secondary small" onClick={() => onChange([...cheques, { nro: "", fecha_emision: "", fecha_pago: "" }])}>{cheques.length === 0 ? (echeq ? "Cargar el e-cheq" : "Cargar el cheque") : (echeq ? "+ Sumar otro e-cheq" : "+ Sumar otro cheque")}</button>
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
    // Contabilium exige la emisión: si el cheque no la trae se propone el día en que se recibió (nunca después del pago).
    chequesDe(db, pago.id).then((rows) => { if (alive) setCheques(rows.map((c) => (c.fecha_emision ? c : { ...c, fecha_emision: emisionPorDefecto(pago.fecha_operacion, c.fecha_pago) }))); }).catch(() => {});
    return () => { alive = false; };
  }, [db, pago.id, pago.tipo, pago.fecha_operacion, borrador.tipo]);
  // Dólares: el TC BNA billete (venta) del día del cobro, editable.
  const pideTc = borrador.moneda === "USD" && !borrador.tc && /^\d{4}-\d{2}-\d{2}$/.test(borrador.fecha || "");
  useEffect(() => {
    if (!pideTc) return undefined;
    let alive = true;
    tcDelDia(db, borrador.fecha).then((tc) => { if (alive && tc?.venta) setBorrador((current) => (current.tc ? current : { ...current, tc: String(tc.venta) })); }).catch(() => {});
    return () => { alive = false; };
  }, [db, pideTc, borrador.fecha]);
  const set = (key, value) => setBorrador((current) => ({ ...current, [key]: value }));
  const { emisoras, cuentas } = useMemo(() => opcionesEmpresaYCuenta(cat, borrador.unidad_id), [cat, borrador.unidad_id]);
  const tercero = terceroDeCuenta(cat, borrador.cuenta_id);
  const falta = faltantes(borrador, esCheque(borrador.tipo) ? cheques : []);
  const cajas = (cat.cajas || []).filter((c) => c.moneda === borrador.moneda);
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
  const releer = async () => {
    setState({ busy: "Leyendo…", error: "", aviso: "" });
    try {
      const result = await volverALeer(pago.id);
      if (result.ok === false) return setState({ busy: "", error: "", aviso: result.aviso || "No se pudo volver a leer." });
      onSaved?.(`Leído de nuevo. ${result.aviso || ""}`.trim());
    } catch (error) { setState({ busy: "", error: `No se pudo volver a leer: ${error?.message || error}`, aviso: "" }); }
  };
  const yaTeniaRecibo = async () => {
    const nro = typeof window !== "undefined" ? window.prompt("Número del recibo que ya está en Contabilium (opcional):", "") : "";
    if (nro === null) return;
    setState({ busy: "Guardando…", error: "", aviso: "" });
    try {
      const result = await marcarConRecibo(db, { pago, nro, user, por });
      if (!result.ok) return setState({ busy: "", error: result.aviso, aviso: "" });
      onSaved?.("Marcado: ya tenía recibo.");
    } catch (error) { setState({ busy: "", error: `No se pudo guardar: ${error?.message || error}`, aviso: "" }); }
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
        <label>{esCheque(borrador.tipo) ? "Fecha del comprobante (no es la de cobro)" : "Fecha"}<input type="date" value={borrador.fecha} onChange={(event) => set("fecha", event.target.value)} /></label>
        <label>Importe<input value={borrador.importe} inputMode="decimal" onChange={(event) => set("importe", event.target.value)} onBlur={() => { const n = parseMonto(borrador.importe); if (n != null) set("importe", String(n)); }} /></label>
        <label>Moneda<select value={borrador.moneda} onChange={(event) => set("moneda", event.target.value)}><option value="ARS">Pesos</option><option value="USD">Dólares</option></select></label>
        <label>Forma<select value={borrador.tipo} onChange={(event) => set("tipo", event.target.value)}>{TIPOS.map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select></label>
        <label>Empresa que emite el recibo<select value={borrador.unidad_id} onChange={(event) => set("unidad_id", event.target.value)}><option value="">Elegir…</option>{emisoras.map((u) => <option key={u.id} value={u.id}>{u.nombre || u.codigo}</option>)}{borrador.unidad_id && !emisoras.some((u) => u.id === borrador.unidad_id) && <option value={borrador.unidad_id}>{cat.unidades.find((u) => u.id === borrador.unidad_id)?.codigo || "Otra"} (no emite recibos: elegí otra)</option>}</select></label>
        <label>Cuenta donde entró<select value={borrador.cuenta_id} onChange={(event) => set("cuenta_id", event.target.value)}><option value="">Sin cuenta</option>{cuentas.map((c) => <option key={c.id} value={c.id}>{c.etiqueta}</option>)}</select></label>
        {esCheque(borrador.tipo)
          ? <p className="recibos-ancho small muted">El número es el de cada {borrador.tipo === "echeq" ? "e-cheq" : "cheque"} (se carga abajo); no hace falta Nº de operación.</p>
          : <label className="recibos-ancho">Nº de operación<input value={borrador.referencia} onChange={(event) => set("referencia", event.target.value)} /></label>}
        {borrador.moneda === "USD" && <label>Tipo de cambio<input value={borrador.tc} inputMode="decimal" onChange={(event) => set("tc", event.target.value)} placeholder="BNA del día" /></label>}
        {borrador.tipo === "efectivo" && <label>Caja donde entró<select value={borrador.caja_id} onChange={(event) => set("caja_id", event.target.value)} disabled={!!pago.caja_id}><option value="">{cajas.length ? "Sin caja" : "No hay cajas en esa moneda"}</option>{cajas.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>}
      </div>
      {tercero && <p className="muted small">Entró por la cuenta de {tercero}: la empresa es la del cliente (la que le facturó). {tercero === "SERCOB" ? "Si es de una COT, no lleva recibo: queda en «MASTIN y SERCOB»." : "El recibo lo hace esa empresa y el pago aparece también en «MASTIN y SERCOB» para la orden de pago a MAS TIN."}</p>}
      <ClientePicker db={db} pago={pago} value={borrador} onPick={(row) => setBorrador((current) => ({ ...current, cliente_id: row?.id || "", cliente_nombre: row?.razon_social || "" }))} />
      {esCheque(borrador.tipo) && <ChequesForm cheques={cheques} onChange={setCheques} echeq={borrador.tipo === "echeq"} />}
      {esCheque(borrador.tipo) && <p className="muted small">Al confirmar, {borrador.tipo === "echeq" ? "el e-cheq" : "el cheque"} queda <b>en cartera</b>: lo depositás, endosás o acreditás después en la pestaña Cheques.</p>}
      {borrador.tipo === "efectivo" && !borrador.caja_id && !pago.caja_id && cajas.length > 0 && <p className="muted small">Sin caja elegida, el efectivo no se suma a ninguna caja (después no aparece en el cierre).</p>}
      {falta.length > 0 && <p className="muted small">Para confirmar falta {falta.join(", ")}.</p>}
      {state.error && <p className="recibos-error small" role="alert">{state.error}</p>}
      {state.aviso && <p className="quote-warn small" role="status">{state.aviso}</p>}
      <div className="recibos-botones">
        <button type="button" className="primary" disabled={!!state.busy || falta.length > 0} onClick={() => run(true)}><Check size={16} aria-hidden="true" /> {state.busy === "Confirmando…" ? state.busy : textoConfirmar(borrador.tipo)}</button>
        <button type="button" className="secondary" disabled={!!state.busy} onClick={() => run(false)}>{state.busy === "Guardando…" ? state.busy : "Guardar sin confirmar"}</button>
        {pago.archivo_path && <button type="button" className="secondary" disabled={!!state.busy} onClick={releer} title="La app lee el archivo de nuevo con IA"><RefreshCw size={15} aria-hidden="true" /> {state.busy === "Leyendo…" ? state.busy : "Volver a leer"}</button>}
        <button type="button" className="secondary" disabled={!!state.busy} onClick={yaTeniaRecibo}>Ya tenía recibo</button>
        <button type="button" className="secondary" disabled={!!state.busy} onClick={descartar}><Trash2 size={15} aria-hidden="true" /> Descartar</button>
        <button type="button" className="secondary" disabled={!!state.busy} onClick={onClose}><X size={15} aria-hidden="true" /> Cerrar</button>
      </div>
    </div>
  );
}

function PagoCard({ db, storage, pago, cat, user, por, open, onOpen, onClose, onSaved }) {
  const datos = leido(pago);
  const unidad = cat.unidades.find((u) => u.id === (pago.unidad_id || pago.unidad_sugerida_id));
  const bruto = brutoDelRecibo(pago);
  const repetido = pago.duplicados.find((d) => d.motivo === "referencia_e_importe") || pago.duplicados.find((d) => d.motivo === "cheque_nro") || pago.duplicados.find((d) => d.motivo === "nro_parcial_e_importe") || pago.duplicados[0];
  const diario = pago.enDiario || [];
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
          {esCheque(pago.tipo) || (pago.cheques || []).length
            ? <span className="muted small"> · {medioDePago(pago)} · {cobroDelPago(pago) ? <b>cobro {day(cobroDelPago(pago))}</b> : <b className="recibos-error">falta la fecha de cobro</b>}{(pago.cheques || []).length === 1 && pago.cheques[0].fecha_emision ? ` · emitido el ${day(pago.cheques[0].fecha_emision)}` : ""}{(pago.cheques || []).length > 1 ? ` · ${pago.cheques.length} cheques` : ""}</span>
            : <span className="muted small"> · {day(pago.fecha_operacion)} · {tipoLabel(pago.tipo)}</span>}
        </div>
        <div className="recibos-pago-chips">
          {datos.documento && datos.documento !== "comprobante_pago" && <span className="purchasing-chip">{DOCUMENTOS[datos.documento] || datos.documento}</span>}
          {pago.estado === "recibido" && <span className="purchasing-chip is-sin-stock">Sin leer</span>}
          {pago.origen === "manual" && <span className="purchasing-chip">Cargado a mano</span>}
          {datos.confianza != null && datos.confianza > 0 && datos.confianza < 0.6 && <span className="purchasing-chip is-sin-stock">Lectura dudosa</span>}
          {repetido && <span className="purchasing-chip is-sin-stock"><AlertTriangle size={12} aria-hidden="true" /> {repetido.motivo === "referencia_e_importe" ? "Mismo Nº e importe que otro" : repetido.motivo === "cheque_nro" ? "Ese cheque ya está cargado" : repetido.motivo === "nro_parcial_e_importe" ? "Mismo importe y Nº parecido" : "Parecido a otro"}</span>}
          {diario.length > 0 && <span className="purchasing-chip is-sin-stock"><AlertTriangle size={12} aria-hidden="true" /> Ya está en el diario</span>}
        </div>
      </header>
      <p className="recibos-pago-quien">
        {pago.cliente?.razon_social ? <><b>{pago.cliente.razon_social}</b> <span className="muted small">(sugerido)</span></> : <span>{datos.pagador || <span className="muted">Pagador sin leer</span>}</span>}
        {datos.pagadorCuit && <span className="muted small"> · CUIT {datos.pagadorCuit}</span>}
        {unidad && <span className="muted small"> · {unidad.codigo}</span>}
      </p>
      {pago.sugerencia_motivo && <p className="muted small recibos-motivo">{pago.sugerencia_motivo}</p>}
      {bruto && <p className="small recibos-bruto">Orden de pago{bruto.nroOp ? ` Nº ${bruto.nroOp}` : ""} con retenciones por <b>{fmt(bruto.retenciones)}</b>: el recibo va por el bruto{bruto.bruto ? <> (<b>{fmt(bruto.bruto)}</b> = lo cobrado + retenciones)</> : null}.</p>}
      {repetido && <p className="quote-warn small">Otro pago {repetido.otro_estado ? `(${estadoPago(repetido.otro_estado)})` : ""} del {day(repetido.otro_fecha)} por {fmt(repetido.otro_importe)}{repetido.otro_cliente ? ` de ${repetido.otro_cliente}` : ""}{repetido.otro_referencia ? ` · Nº ${repetido.otro_referencia}` : ""}{repetido.otro_cobranza ? " · ya está en una cobranza" : ""}. Si es el mismo, descartalo.</p>}
      {diario.map((hit) => <p key={`${hit.fuente}:${hit.fila}:${hit.nro}`} className="quote-warn small">{textoDiario(hit)} Si es el mismo, descartalo.</p>)}
      {!open && <div className="recibos-botones">
        <button type="button" className="secondary" onClick={onOpen}>Revisar y confirmar</button>
        {pago.archivo_path && <button type="button" className="secondary" onClick={verArchivo}><FileText size={15} aria-hidden="true" /> Ver archivo</button>}
      </div>}
      {open && <>
        {pago.archivo_path && <button type="button" className="secondary small recibos-ver" onClick={verArchivo}><FileText size={14} aria-hidden="true" /> Ver archivo</button>}
        <PagoEditor db={db} pago={pago} cat={cat} user={user} por={por} onClose={onClose} onSaved={onSaved} />
      </>}
    </article>
  );
}

function DescartadoCard({ db, storage, pago, user, por, onSaved }) {
  const [state, setState] = useState({ busy: "", error: "" });
  const datos = leido(pago);
  const recuperar = async () => {
    setState({ busy: "Recuperando…", error: "" });
    try {
      const result = await recuperarPago(db, { pago, user, por });
      if (!result.ok) return setState({ busy: "", error: result.aviso });
      onSaved?.("Recuperado: volvió a «Por revisar».");
    } catch (error) { setState({ busy: "", error: `No se pudo: ${error?.message || error}` }); }
  };
  const releer = async () => {
    setState({ busy: "Leyendo…", error: "" });
    try {
      const result = await volverALeer(pago.id);
      if (result.ok === false) return setState({ busy: "", error: result.aviso || "No se pudo volver a leer." });
      onSaved?.(`Leído de nuevo. ${result.aviso || ""}`.trim());
    } catch (error) { setState({ busy: "", error: `No se pudo volver a leer: ${error?.message || error}` }); }
  };
  const borrar = async () => {
    if (!window.confirm("¿Borrar este descartado para siempre? Se borra también el archivo y no se puede recuperar.")) return;
    setState({ busy: "Borrando…", error: "" });
    try {
      const body = await borrarDescartadosApi({ ids: [pago.id] });
      if (!body.borrados) return setState({ busy: "", error: "No se borró (tiene recibo o movimiento de caja)." });
      onSaved?.("Borrado.");
    } catch (error) { setState({ busy: "", error: `No se pudo borrar: ${error?.message || error}` }); }
  };
  return (
    <article className="recibos-pago is-descartado">
      <header className="recibos-pago-head">
        <div>
          <strong className="recibos-importe">{fmt(pago.importe, pago.moneda)}</strong>
          <span className="muted small"> · {day(pago.fecha_operacion)} · subido {day(pago.created_at)}</span>
        </div>
        {datos.documento && <span className="purchasing-chip">{DOCUMENTOS[datos.documento] || datos.documento}</span>}
      </header>
      <p className="recibos-pago-quien">{datos.pagador || <span className="muted">Sin pagador leído</span>}</p>
      {pago.sugerencia_motivo && <p className="muted small recibos-motivo">{pago.sugerencia_motivo}</p>}
      {state.error && <p className="recibos-error small" role="alert">{state.error}</p>}
      <div className="recibos-botones">
        <button type="button" className="secondary" disabled={!!state.busy} onClick={recuperar}><Undo2 size={15} aria-hidden="true" /> {state.busy === "Recuperando…" ? state.busy : "Recuperar"}</button>
        {pago.archivo_path && <button type="button" className="secondary" disabled={!!state.busy} onClick={releer}><RefreshCw size={15} aria-hidden="true" /> {state.busy === "Leyendo…" ? state.busy : "Volver a leer"}</button>}
        {pago.archivo_path && <ArchivoBoton storage={storage} path={pago.archivo_path} />}
        <button type="button" className="danger-link" disabled={!!state.busy} onClick={borrar}>{state.busy === "Borrando…" ? state.busy : "Borrar"}</button>
      </div>
    </article>
  );
}

// 10/12 (Felipe): borrar definitivamente descartados (por el servidor: el usuario no puede borrar pagos).
async function borrarDescartadosApi(payload) {
  const response = await adminFetch({ action: "recibos", op: "borrar-descartados", ...payload });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.ok) throw new Error(body.error || `el servidor respondió ${response.status}`);
  return body;
}

function ArchivoBoton({ storage, path }) {
  const abrir = async () => {
    if (!path || !storage) return;
    const win = typeof window !== "undefined" ? window.open("", "_blank") : null;
    try {
      const { data, error } = await storage.from(BUCKET).createSignedUrl(path, 600);
      if (error || !data?.signedUrl) throw error || new Error("sin link");
      if (win) win.location.href = data.signedUrl; else window.location.href = data.signedUrl;
    } catch { win?.close(); window.alert?.("No se pudo abrir el archivo."); }
  };
  return <button type="button" className="secondary" onClick={abrir}><FileText size={15} aria-hidden="true" /> Ver archivo</button>;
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
  const [manual, setManual] = useState(false);
  const [verDescartados, setVerDescartados] = useState(false);
  const [descartados, setDescartados] = useState({ loading: false, error: "", pagos: [] });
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
  useEffect(() => {
    if (!db || !verDescartados) return undefined;
    let alive = true;
    setDescartados((current) => ({ ...current, loading: true, error: "" }));
    listarDescartados(db)
      .then((pagos) => { if (alive) setDescartados({ loading: false, error: "", pagos }); })
      .catch((error) => { if (alive) setDescartados({ loading: false, error: `No se pudieron leer: ${error?.message || error}`, pagos: [] }); });
    return () => { alive = false; };
  }, [db, verDescartados, reload]);
  // 10/12: busca cada pago en el diario (el de prueba y el real, que solo se lee) por Nº de operación o de cheque.
  const [diario, setDiario] = useState({ hits: {}, fuentes: [] });
  useEffect(() => {
    const pagos = state.pagos.map((p) => ({ id: p.id, referencia: p.referencia, importe: p.importe, cheques: (p.cheques || []).map((c) => ({ nro: c.nro, importe: c.importe })) }));
    if (!pagos.length) return undefined;
    let alive = true;
    buscarEnDiario(pagos).then((body) => { if (alive) setDiario({ hits: body.hits || {}, fuentes: body.fuentes || [] }); }).catch(() => {});
    return () => { alive = false; };
  }, [state.pagos]);
  const refresh = useCallback(() => setReload((n) => n + 1), []);
  const saved = (text) => { setOpen(""); setNotice(text); refresh(); };
  return (
    <div className="recibos-bandeja">
      <AyudaBandeja />
      <Subida db={db} por={who.por} onDone={refresh} />
      <div className="recibos-botones">
        <button type="button" className="secondary" onClick={() => setManual((v) => !v)} aria-expanded={manual}><PencilLine size={15} aria-hidden="true" /> Cargar a mano</button>
        <button type="button" className="secondary" onClick={() => setVerDescartados((v) => !v)} aria-expanded={verDescartados}>{verDescartados ? "Ocultar descartados" : "Ver descartados"}</button>
      </div>
      {manual && db && <CargaManual db={db} user={who.user} por={who.por} onClose={() => setManual(false)} onDone={(id) => { setManual(false); setNotice("Cargado: completá el cliente y confirmalo."); if (id) setOpen(id); refresh(); }} />}
      {notice && <p className="form-notice" role="status">{notice}</p>}
      <div className="recibos-bandeja-head">
        <h3>Por revisar {state.total ? <span className="muted">({state.total})</span> : null}</h3>
        <button type="button" className="secondary small" onClick={refresh} disabled={state.loading}>Actualizar</button>
      </div>
      {diario.fuentes.some((f) => f.error) && <p className="muted small">No se pudo mirar el diario: {diario.fuentes.filter((f) => f.error).map((f) => `${f.nombre}: ${f.error}`).join(" · ")}</p>}
      {state.loading && !state.pagos.length ? <p className="muted">Cargando…</p>
        : state.error ? <p className="recibos-error">{state.error}</p>
          : state.pagos.length === 0 ? <p className="muted">No hay pagos por revisar. Subí un comprobante y aparece acá.</p>
            : <div className="recibos-pagos">
              {state.pagos.map((pago) => (
                <PagoCard key={pago.id} db={db} storage={client?.storage} pago={diario.hits[pago.id] ? { ...pago, enDiario: diario.hits[pago.id] } : pago} cat={cat} user={who.user} por={who.por}
                  open={open === pago.id} onOpen={() => { setOpen(pago.id); setNotice(""); }} onClose={() => setOpen("")} onSaved={saved} />
              ))}
            </div>}
      {verDescartados && <section className="recibos-descartados" aria-label="Descartados">
        <h3>Descartados (últimos 30 días)</h3>
        <p className="small muted">Lo que se descartó a mano o porque la app vio que no era un pago. Si alguno sí lo era, «Recuperar». Lo que no sirve, «Borrar».</p>
        {descartados.pagos.length > 0 && <button type="button" className="danger-link" onClick={async () => {
          if (!window.confirm(`¿Borrar TODOS los descartados (${descartados.pagos.length}${descartados.pagos.length >= 60 ? " o más" : ""}) para siempre, con sus archivos? No se pueden recuperar.`)) return;
          try { const r = await borrarDescartadosApi({ todos: true }); saved(`Borrados ${r.borrados} descartados.`); } catch (error) { setNotice(`No se pudo borrar: ${error?.message || error}`); }
        }}>Borrar todos los descartados</button>}
        {descartados.loading && !descartados.pagos.length ? <p className="muted">Cargando…</p>
          : descartados.error ? <p className="recibos-error">{descartados.error}</p>
            : descartados.pagos.length === 0 ? <p className="muted">No hay descartados en los últimos 30 días.</p>
              : <div className="recibos-pagos">{descartados.pagos.map((pago) => <DescartadoCard key={pago.id} db={db} storage={client?.storage} pago={pago} user={who.user} por={who.por} onSaved={saved} />)}</div>}
      </section>}
      <Pager paged={serverPaged(page, state.total, PAGE, setPage)} label="comprobantes" />
    </div>
  );
}
