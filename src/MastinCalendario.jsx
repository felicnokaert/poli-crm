// 9/12 (Felipe): MAS TIN → Calendario. Mes con lo que pasó y lo que viene cada día (pedidos, para cuándo lo necesitan,
// facturas 0003, remitos, LP y despachos) y la lista del día elegido. Solo lee.
import { useCallback, useEffect, useMemo, useState } from "react";
import { TIPOS_EVENTO, eventosCalendario, moverMes, nombreMes, semanasDelMes } from "./mastin-calendario.mjs";
import { loadPedidos, loadRemitosHechos } from "./mastin-pedidos-data.js";

const hoyAR = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
const DIAS = ["L", "M", "M", "J", "V", "S", "D"];

async function facturasDelMes(supabase, mes) {
  const desde = `${moverMes(mes, -1)}-20`;
  const hasta = `${moverMes(mes, 1)}-10`;
  const { data, error } = await supabase.from("contabilium_comprobantes").select("id,numero,fecha,cliente")
    .eq("company", "POLIOCHO").like("numero", "0003-%").like("tipo", "FC%").gte("fecha", desde).lte("fecha", hasta).limit(400);
  if (error) throw error;
  return data || [];
}

export default function MastinCalendario({ supabase, docs = {} }) {
  const hoy = hoyAR();
  const [mes, setMes] = useState(hoy.slice(0, 7));
  const [elegido, setElegido] = useState(hoy);
  const [datos, setDatos] = useState(null);
  const [facturas, setFacturas] = useState([]);
  const [error, setError] = useState("");
  const [tipos, setTipos] = useState(() => new Set(Object.keys(TIPOS_EVENTO)));
  useEffect(() => {
    let vivo = true;
    Promise.all([loadPedidos(supabase).catch(() => []), loadRemitosHechos(supabase).catch(() => [])])
      .then(([pedidos, remitos]) => { if (vivo) setDatos({ pedidos, remitos }); });
    return () => { vivo = false; };
  }, [supabase]);
  const cargarMes = useCallback(async () => {
    try { setFacturas(await facturasDelMes(supabase, mes)); setError(""); } catch (failure) { setError(failure.message || "No se pudieron leer las facturas."); }
  }, [supabase, mes]);
  useEffect(() => { cargarMes(); }, [cargarMes]);
  const eventos = useMemo(() => eventosCalendario({ pedidos: datos?.pedidos || [], remitos: datos?.remitos || [], facturas, lps: docs.lps || [] }), [datos, facturas, docs.lps]);
  const filtrar = (lista = []) => lista.filter((e) => tipos.has(e.tipo));
  const semanas = semanasDelMes(mes);
  const delDia = filtrar(eventos.get(elegido));
  const toggleTipo = (t) => setTipos((cur) => { const n = new Set(cur); if (n.has(t)) n.delete(t); else n.add(t); return n; });
  const irA = (delta) => { const nuevo = moverMes(mes, delta); setMes(nuevo); setElegido(nuevo === hoy.slice(0, 7) ? hoy : `${nuevo}-01`); };

  return (
    <div className="panel mtc">
      <div className="mtc-head">
        <button type="button" className="secondary" aria-label="Mes anterior" onClick={() => irA(-1)}>‹</button>
        <h3>{nombreMes(mes)}</h3>
        <button type="button" className="secondary" aria-label="Mes siguiente" onClick={() => irA(1)}>›</button>
        {mes !== hoy.slice(0, 7) && <button type="button" className="ghost" onClick={() => { setMes(hoy.slice(0, 7)); setElegido(hoy); }}>Hoy</button>}
      </div>
      <div className="mtc-filtros" role="group" aria-label="Qué mostrar">
        {Object.entries(TIPOS_EVENTO).map(([id, t]) => (
          <button key={id} type="button" className={`mtc-chip t-${id}${tipos.has(id) ? " on" : ""}`} aria-pressed={tipos.has(id)} onClick={() => toggleTipo(id)}>{t.label}</button>
        ))}
      </div>
      {error && <p className="form-notice small" role="alert">{error}</p>}
      <table className="mtc-mes">
        <thead><tr>{DIAS.map((d, i) => <th key={i} scope="col">{d}</th>)}</tr></thead>
        <tbody>
          {semanas.map((semana) => (
            <tr key={semana[0].fecha}>
              {semana.map((d) => {
                const ev = filtrar(eventos.get(d.fecha));
                const porTipo = [...new Set(ev.map((e) => e.tipo))];
                return (
                  <td key={d.fecha} className={[d.fuera ? "fuera" : "", d.fecha === hoy ? "hoy" : "", d.fecha === elegido ? "elegido" : ""].filter(Boolean).join(" ")}>
                    <button type="button" onClick={() => { setElegido(d.fecha); if (d.fuera) setMes(d.fecha.slice(0, 7)); }} aria-label={`${d.numero}: ${ev.length} cosa${ev.length === 1 ? "" : "s"}`}>
                      <span className="mtc-num">{d.numero}</span>
                      <span className="mtc-puntos">{porTipo.map((t) => <i key={t} className={`t-${t}`} />)}</span>
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mtc-dia">
        <h4>{elegido.slice(8, 10)}/{elegido.slice(5, 7)}{elegido === hoy ? " · hoy" : elegido > hoy ? " · lo que viene" : ""}</h4>
        {datos === null ? <p className="muted">Cargando…</p> : delDia.length ? (
          <ul className="mtc-lista">
            {delDia.map((e, i) => (
              <li key={i}><span className={`mtc-tag t-${e.tipo}`}>{TIPOS_EVENTO[e.tipo].label}</span><span><strong>{e.texto}</strong>{e.detalle && <span className="muted small"> · {e.detalle}</span>}</span></li>
            ))}
          </ul>
        ) : <p className="muted">Nada este día.</p>}
      </div>
    </div>
  );
}
