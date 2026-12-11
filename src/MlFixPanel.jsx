// Arreglar en tanda (28/11): descripciones y fotos que faltan, copiadas de otra publicación nuestra con el mismo SKU.
// Solo administradores. Nada se aplica solo: se elige y se confirma. Ver lib/ml-fix.mjs.
import { useEffect, useState } from "react";
import { Wand2 } from "lucide-react";
import { adminFetch } from "./admin-api.mjs";
import { Pager, usePaged } from "./Pager.jsx";
import { AccountTag } from "./MlAccountTag.jsx";

const LOTE = 10;

export function MlFixPanel({ session, nickname = {} }) {
  const [plan, setPlan] = useState(null);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [kind, setKind] = useState("descriptions");
  const [auto, setAuto] = useState(null);

  async function call(body) {
    const response = await adminFetch({ action: "mercadolibre", ...body }, session?.access_token);
    const json = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(json.error || `HTTP ${response.status}`);
    return json;
  }

  useEffect(() => {
    call({ op: "fix-auto-status" }).then((json) => setAuto(json.config)).catch(() => setAuto(null));
  }, []);

  async function toggleAuto(enabled) {
    if (enabled && !window.confirm(`Cada noche (02:40) se van a copiar hasta ${auto?.perNight || 10} descripciones y ${auto?.perNight || 10} fotos en Mercado Libre, solo desde otra publicación nuestra con el mismo SKU. ¿Lo prendemos?`)) return;
    try { setAuto((await call({ op: "fix-auto-set", enabled, perNight: auto?.perNight })).config); } catch (error) { setMessage(error.message); }
  }

  async function load() {
    setBusy("Buscando…"); setMessage("");
    try { setPlan(await call({ op: "fix-propose" })); } catch (error) { setMessage(error.message); }
    setBusy("");
  }

  const rows = plan ? (kind === "photos" ? plan.photos : plan.descriptions) : [];
  const ready = rows.filter((row) => row.donor);
  const paged = usePaged(rows, 20, kind);

  async function apply() {
    const lote = ready.slice(0, LOTE);
    const what = kind === "photos" ? "fotos" : "descripción";
    if (!lote.length || !window.confirm(`Se va a copiar la ${what} en ${lote.length} publicaciones de Mercado Libre, tomándola de la publicación nuestra con el mismo SKU que más vendió. ¿Seguimos?`)) return;
    setBusy(`Aplicando ${lote.length}…`); setMessage("");
    try {
      const result = await call({ op: "fix-apply", kind, ids: lote.map((row) => row.id) });
      if (result.denied) setMessage("Mercado Libre no deja escribir: falta el permiso «Publicación y sincronización» en lectura y escritura en la app del CRM (developers.mercadolibre.com.ar) y reconectar las cuentas en Configuración → Datos y conexiones → Mercado Libre.");
      else setMessage(`Listo: ${result.done.length} arregladas${result.failed.length ? ` · ${result.failed.length} con problema: ${result.failed.slice(0, 2).map((row) => `${row.id} (${row.error})`).join(" · ")}` : ""}.`);
      await load();
    } catch (error) { setMessage(error.message); setBusy(""); }
  }

  return (
    <section className="panel">
      <div className="panel-head">
        <div><span className="eyebrow">Solo administradores</span><h2><Wand2 size={16} /> Arreglar en tanda</h2></div>
        <button type="button" className="secondary" disabled={Boolean(busy)} onClick={load}>{busy || (plan ? "Volver a buscar" : "Buscar qué se puede arreglar")}</button>
      </div>
      {auto && (
        <div className="ml-toolbar">
          <label className="small"><input type="checkbox" checked={auto.enabled} onChange={(event) => toggleAuto(event.target.checked)} /> Arreglar solo cada noche (hasta {auto.perNight} descripciones y {auto.perNight} fotos)</label>
          <span className="muted small">{auto.lastRun
            ? `Última noche: ${new Date(auto.lastRun.at).toLocaleDateString("es-AR")} · ${auto.lastRun.descriptions} descripciones y ${auto.lastRun.photos} fotos${auto.lastRun.denied ? " · Mercado Libre no dejó escribir" : ""}${auto.lastRun.failed?.length ? ` · ${auto.lastRun.failed.length} con problema` : ""}`
            : auto.enabled ? "Todavía no corrió." : "Apagado."}</span>
        </div>
      )}
      <p className="muted small">Copia la descripción o las fotos de OTRA publicación nuestra con el mismo SKU (la que más vendió). No inventa textos; saca links, mails y teléfonos. Las publicaciones con variantes no se tocan en fotos.</p>
      {plan && (
        <>
          <div className="segmented" role="tablist" aria-label="Qué arreglar">
            <button type="button" role="tab" aria-selected={kind === "descriptions"} className={kind === "descriptions" ? "selected" : ""} onClick={() => setKind("descriptions")}>Sin descripción · {plan.counts.descriptionsReady} de {plan.counts.descriptions} se pueden copiar</button>
            <button type="button" role="tab" aria-selected={kind === "photos"} className={kind === "photos" ? "selected" : ""} onClick={() => setKind("photos")}>Menos de 3 fotos · {plan.counts.photosReady} de {plan.counts.photos}</button>
          </div>
          <div className="ml-toolbar">
            <span className="muted small">{ready.length} listas para copiar · el resto necesita texto o fotos nuevas.</span>
            <button type="button" className="primary" disabled={Boolean(busy) || !ready.length} onClick={apply}>Aplicar a las próximas {Math.min(LOTE, ready.length)}</button>
          </div>
          <ul className="ml-fix-list">
            {paged.rows.map((row) => (
              <li key={row.id}>
                <AccountTag name={nickname[row.seller_id] || "cuenta"} /> <strong>{row.title}</strong> <span className="muted small">{row.id}{row.sku ? ` · ${row.sku}` : ""} · {row.sold} vendidas</span>
                <div className="small">
                  {row.donor
                    ? kind === "photos" ? `Suma ${row.add.length} fotos de «${row.donor.title}» (${row.donor.id})` : `Copia la descripción de «${row.donor.title}» (${row.donor.id}, ${row.chars} caracteres)`
                    : <span className="muted">{row.blocked || "No hay otra publicación con el mismo SKU para copiar: hay que escribirla o sacar fotos."}</span>}
                </div>
              </li>
            ))}
          </ul>
          <Pager paged={paged} label="publicaciones" />
        </>
      )}
      {message && <div className="system-message" role="status">{message}</div>}
    </section>
  );
}
