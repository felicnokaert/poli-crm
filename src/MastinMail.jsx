// 10/12: mandar el remito o la LP de MAS TIN por mail desde info@, con la hoja completa en PDF (lib/mastin-mail.mjs).
// «Mandarme una prueba» abre un campo con el mail (el de quien toca, editable, solo @grupopoliplast.com.ar) y «Enviar». A quién se le manda lo cambia un administrador.
import { useCallback, useEffect, useState } from "react";
import { adminFetch } from "./admin-api.mjs";

async function llamar(body) {
  const response = await adminFetch({ action: "mastin", ...body });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "No se pudo completar.");
  return data;
}

export function bytesABase64(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = "";
  for (let i = 0; i < arr.length; i += 0x8000) bin += String.fromCharCode.apply(null, arr.subarray(i, i + 0x8000));
  return btoa(bin);
}

export async function mandarDoc({ tipo, numero, bytes, prueba = false, para = "", anulado = null }) {
  return llamar({ op: "mandar", tipo, numero, prueba, para, pdf: bytesABase64(bytes), ...(anulado ? { anulado } : {}) });
}

/** Lee a quién se le manda (remito y LP). */
export function useMailsMastin() {
  const [mails, setMails] = useState(null);
  const recargar = useCallback(async () => {
    try { setMails((await llamar({ op: "mails-leer" })).mails); } catch { setMails({ remito: [], lp: [], envios: [] }); }
  }, []);
  useEffect(() => { recargar(); }, [recargar]);
  return [mails, setMails, recargar];
}

const fechaHora = (iso) => {
  const d = new Date(new Date(iso).getTime() - 3 * 3600000).toISOString();
  return `${d.slice(8, 10)}/${d.slice(5, 7)} ${d.slice(11, 16)}`;
};

/**
 * Casilla «Mandarla también por mail a MAS TIN» + botón de prueba, dentro de un remito o LP armado.
 * armarPdf() devuelve los bytes de la HOJA COMPLETA.
 */
export function MandarMastinOpcion({ tipo, numero, mails, value, onChange, armarPdf, disabled = false }) {
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [abierta, setAbierta] = useState(false);
  const [paraPrueba, setParaPrueba] = useState("");
  const para = mails?.[tipo] || [];
  const abrir = () => { setParaPrueba((v) => v || mails?.yo || ""); setAbierta(true); setMsg(""); };
  const prueba = async () => {
    setBusy(true); setMsg("");
    try {
      const r = await mandarDoc({ tipo, numero, bytes: await armarPdf(), prueba: true, para: paraPrueba.trim() });
      setMsg(`Prueba mandada a ${r.a.join(", ")}. A MAS TIN no se mandó nada.`);
    } catch (failure) { setMsg(failure.message); } finally { setBusy(false); }
  };
  return (
    <div className="mtd-mail">
      <label className="mtd-fila">
        <input type="checkbox" checked={value} disabled={disabled || !para.length} onChange={(e) => onChange(e.target.checked)} />
        <span>
          <strong>Mandar{tipo === "lp" ? "la" : "lo"} también por mail a MAS TIN</strong>
          <span className="muted small">{para.length ? `Desde info@ a ${para.join(", ")}, con la hoja completa en PDF.` : "Todavía no hay mails cargados: los carga un administrador en «Talonarios y CAI → A quién se le manda»."}</span>
        </span>
      </label>
      <div className="mtp-acciones">
        {!abierta && <button type="button" className="ghost" onClick={abrir} disabled={busy || disabled}>Mandarme una prueba</button>}
        {abierta && (
          <span className="mtd-prueba">
            <input aria-label="Mail para la prueba" type="email" value={paraPrueba} onChange={(e) => setParaPrueba(e.target.value)} placeholder="tu.mail@grupopoliplast.com.ar" disabled={busy} />
            <button type="button" className="primary" onClick={prueba} disabled={busy || disabled || !paraPrueba.trim()}>{busy ? "Mandando…" : "Enviar"}</button>
            <button type="button" className="ghost" onClick={() => setAbierta(false)} disabled={busy}>Cancelar</button>
          </span>
        )}
      </div>
      {msg && <p className="muted small" role="status">{msg}</p>}
    </div>
  );
}

/** «Mandada a … el dd/mm hh:mm» de un número ya guardado. */
export function EnvioMastin({ mails, tipo, numero }) {
  const lista = (mails?.envios || []).filter((x) => x.tipo === tipo && x.numero === numero);
  const e = lista.find((x) => !x.anulado);
  const aviso = lista.find((x) => x.anulado);
  if (!e && !aviso) return null;
  return (
    <>
      {e && <p className="muted small">Mandad{tipo === "lp" ? "a" : "o"} por mail a {e.a.join(", ")} el {fechaHora(e.at)}.</p>}
      {aviso && <p className="muted small">Aviso de anulación mandado a {aviso.a.join(", ")} el {fechaHora(aviso.at)}.</p>}
    </>
  );
}

/** A quién se le manda el remito y la LP. Solo administradores cambian. */
export function MailsMastin({ esAdmin = false }) {
  const [mails, setMails] = useMailsMastin();
  const [form, setForm] = useState(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (mails && !form) setForm({ remito: (mails.remito || []).join(", "), lp: (mails.lp || []).join(", ") }); }, [mails, form]);
  if (!mails || !form) return <p className="muted small">Cargando a quién se le manda…</p>;
  const guardar = async () => {
    setBusy(true); setMsg("");
    try {
      const r = await llamar({ op: "mails-guardar", remito: form.remito, lp: form.lp });
      setMails(r.mails); setForm({ remito: r.mails.remito.join(", "), lp: r.mails.lp.join(", ") }); setMsg("Guardado.");
    } catch (failure) { setMsg(failure.message); } finally { setBusy(false); }
  };
  return (
    <div className="mtd-cai">
      <h4>A quién se le manda</h4>
      <p className="muted small">Los mails de MAS TIN que reciben el remito y la LP (salen desde info@). Separalos con coma.</p>
      {esAdmin ? (
        <>
          <label>Remito<input value={form.remito} onChange={(e) => setForm((f) => ({ ...f, remito: e.target.value }))} placeholder="nombre@mas-tin.com.ar" /></label>
          <label>LP<input value={form.lp} onChange={(e) => setForm((f) => ({ ...f, lp: e.target.value }))} placeholder="nombre@mas-tin.com.ar, otro@mas-tin.com.ar" /></label>
          <div className="mtp-acciones"><button type="button" className="secondary" onClick={guardar} disabled={busy}>{busy ? "Guardando…" : "Guardar mails"}</button></div>
        </>
      ) : (
        <p className="small">Remito: {mails.remito.join(", ") || "sin mails"} · LP: {mails.lp.join(", ") || "sin mails"}</p>
      )}
      {msg && <p className="muted small" role="status">{msg}</p>}
    </div>
  );
}
