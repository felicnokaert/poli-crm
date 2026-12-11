import { useEffect, useMemo, useState } from "react";
import { adminFetch } from "./admin-api.mjs";
import { bancosTercero, usarBancoCb } from "./cobros-data.mjs";
import { EMISORAS, etiquetaDestino, sugerenciasBancos, unirEvidencias } from "./bancos-cb.mjs";
import { Aviso } from "./CobrosParts.jsx";

// Cobros → Cuentas → «Número de banco en Contabilium» (10/12). Sin ese número la app no puede emitir el recibo de una
// transferencia que entró a esa cuenta. Se busca SOLO LEYENDO: el DIARIO de Karen dice en qué banco propio entró cada cobro
// y con qué Nº de recibo; ese recibo en Contabilium dice qué Nº de banco usó. Nada se cambia hasta tocar «Usar este número».

export function BancosContabilium({ db, data, onCambio }) {
  const [guardado, setGuardado] = useState(null);
  const [terceros, setTerceros] = useState([]);
  const [corriendo, setCorriendo] = useState("");
  const [aviso, setAviso] = useState(null);
  const recargar = async () => {
    try { const r = await adminFetch({ action: "recibos", op: "bancos-cb", leer: true }); const b = await r.json().catch(() => ({})); if (r.ok) setGuardado(b); } catch { /* sin datos guardados */ }
    try { setTerceros(await bancosTercero(db)); } catch { setTerceros([]); }
  };
  useEffect(() => { recargar(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const buscar = async () => {
    const notas = [];
    for (const empresa of EMISORAS) {
      setCorriendo(`Buscando en ${empresa}…`);
      try {
        const r = await adminFetch({ action: "recibos", op: "bancos-cb", empresa, dias: 30 });
        const b = await r.json().catch(() => ({}));
        if (!r.ok || b.ok === false) notas.push(`${empresa}: ${b.motivo || b.error || `error ${r.status}`}`);
        else notas.push(`${empresa}: ${b.coinciden} recibos encontrados, ${b.pruebas} pruebas${b.cortado ? " (se cortó por tiempo)" : ""}`);
      } catch (error) { notas.push(`${empresa}: ${error?.message || error}`); }
    }
    setCorriendo("");
    setAviso({ texto: notas.join(" · ") });
    recargar();
  };

  const unidades = data.unidades || [];
  const sugerencias = useMemo(() => sugerenciasBancos(unirEvidencias(...Object.values(guardado?.empresas || {}).map((e) => e?.evidencias))), [guardado]);
  const actual = (key) => {
    const [tipo, resto] = key.split(":");
    if (tipo === "cuenta") return data.cuentas.find((c) => c.id === resto)?.contabilium_banco_id ?? null;
    if (tipo === "tercero") {
      const [t, e] = String(resto).split("@");
      const tu = unidades.find((u) => u.codigo === t); const eu = unidades.find((u) => u.codigo === e);
      return terceros.find((x) => x.unidad_tercero_id === tu?.id && x.unidad_emisora_id === eu?.id)?.contabilium_banco_id ?? null;
    }
    return null;
  };
  const usar = async (s) => {
    try {
      const r = await usarBancoCb(db, { key: s.key, idBanco: s.idBanco, unidades });
      setAviso(r.ok ? { texto: `Listo: ${etiquetaDestino(s.key, data)} usa el Nº ${s.idBanco}.` } : { texto: r.aviso, error: true });
      if (r.ok) { onCambio?.(); recargar(); }
    } catch (error) { setAviso({ texto: `No se pudo: ${error?.message || error}`, error: true }); }
  };
  const faltan = data.cuentas.filter((c) => c.activa !== false && !c.contabilium_banco_id && (c.moneda || "ARS") === "ARS" && !unidades.find((u) => u.id === c.unidad_id && u.tipo === "tercero")).length;

  return (
    <details className="recibos-editor bancos-cb">
      <summary><strong>Número de banco en Contabilium</strong> <span className="small muted">· {faltan} cuenta(s) propias en pesos sin número{guardado?.at ? ` · última búsqueda ${new Date(guardado.at).toLocaleString("es-AR")}` : ""}</span></summary>
      <p className="small muted">Para emitir el recibo de una transferencia, Contabilium necesita saber a qué banco entró. La app lo averigua sola mirando los recibos que ya se hicieron: el DIARIO dice en qué banco entró cada cobro y el Nº del recibo; ese recibo en Contabilium dice qué número de banco se usó. Solo lee: no cambia nada hasta que toques «Usar este número».</p>
      <div className="recibos-botones">
        <button type="button" className="primary" disabled={!!corriendo} onClick={buscar}>{corriendo || "Buscar los números en Contabilium"}</button>
      </div>
      <Aviso aviso={aviso} />
      {!sugerencias.length ? <p className="small muted">{guardado?.at ? "Todavía no hay pruebas: el DIARIO necesita filas con «Bco Propio» y Nº de recibo." : "Tocá el botón para buscar (tarda unos segundos por empresa)."}</p> : (
        <div className="recibos-pagos">
          {sugerencias.map((s) => {
            const ya = actual(s.key);
            const igual = ya != null && Number(ya) === s.idBanco;
            return (
              <article key={s.key} className="recibos-pago">
                <header className="recibos-pago-head">
                  <strong>{etiquetaDestino(s.key, data)}</strong>
                  <span className={`purchasing-chip${s.confiable ? "" : " is-sin-stock"}`}>{s.confiable ? "Seguro" : s.otros.length ? "Hay dudas" : "Una sola prueba"}</span>
                </header>
                <p className="small">Nº sugerido <strong>{s.idBanco}</strong> · {s.pruebas} recibo(s){s.conReferencia ? `, ${s.conReferencia} con el mismo Nº de operación` : ""}{ya != null ? ` · hoy tiene ${ya}` : " · hoy no tiene"}</p>
                {s.otros.length > 0 && <p className="small recibos-error">También aparece: {s.otros.map((o) => `${o.idBanco} (${o.pruebas})`).join(", ")}. Revisalo antes de usarlo.</p>}
                {s.ejemplos.length > 0 && <p className="small muted">Ej.: {s.ejemplos.join(" · ")}</p>}
                {s.key.startsWith("nombre:") ? null : igual ? <p className="small muted">Ya está cargado.</p>
                  : <div className="recibos-botones"><button type="button" className="secondary" onClick={() => usar(s)}>Usar este número</button></div>}
              </article>
            );
          })}
        </div>
      )}
    </details>
  );
}
