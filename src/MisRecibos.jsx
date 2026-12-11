import { useEffect, useState } from "react";
import { FileSignature } from "lucide-react";
import { recibosCall, abrirRecibo, FirmarRecibo } from "./RecibosFirmar.jsx";

const when = (iso) => { try { return new Date(iso).toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" }); } catch { return ""; } };

// Perfil → «Mis recibos de sueldo» (11/12). Cada persona ve y firma SOLO los suyos (los une el mail del legajo).
// No aparece nada si la persona no tiene recibos cargados.
export function MisRecibos() {
  const [data, setData] = useState(null);
  const [firmando, setFirmando] = useState(null);
  const [message, setMessage] = useState("");
  const cargar = () => recibosCall({ op: "mios" }).then(setData);
  useEffect(() => { cargar(); }, []);
  if (!data || data.error || !data.recibos?.length) return null;
  const pendientes = data.recibos.filter((r) => !r.firmadoAt).length;
  return (
    <section className="panel mis-recibos">
      <div className="panel-head">
        <div>
          <span className="eyebrow">Recursos humanos</span>
          <h2>Mis recibos de sueldo</h2>
        </div>
        {pendientes ? <span className="badge">{pendientes} para firmar</span> : null}
      </div>
      {firmando ? (
        <FirmarRecibo recibo={firmando} nombre={data.nombre} onCancel={() => setFirmando(null)} onDone={() => { setFirmando(null); setMessage("Listo, quedó firmado."); cargar(); }} />
      ) : (
        <ul className="recibos-lista">
          {data.recibos.map((r) => (
            <li key={r.id}>
              <span><b>{r.tipoLabel}</b> · {r.periodoLabel}</span>
              <span className={r.firmadoAt ? "recibo-ok" : "recibo-falta"}>{r.firmadoAt ? `Firmado el ${when(r.firmadoAt)}` : "Falta firmar"}</span>
              <span className="recibos-acciones">
                <button type="button" className="secondary" onClick={() => abrirRecibo(r.id, setMessage)}>Ver</button>
                {!r.firmadoAt ? <button type="button" className="primary" onClick={() => setFirmando(r)}><FileSignature size={16} aria-hidden="true" /> Firmar</button> : null}
              </span>
            </li>
          ))}
        </ul>
      )}
      {message ? <p className="muted" role="status">{message}</p> : null}
    </section>
  );
}
