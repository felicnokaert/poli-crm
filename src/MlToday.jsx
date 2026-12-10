import { useEffect, useMemo, useState } from "react";
import { todayView } from "./ml-today.mjs";
import { useLiveTables } from "./hooks/useLiveTables.js";

// 10/12 (Felipe: «simple, en tiempo real, mejor que Administrado»): Mercado Libre → Hoy. 4 bloques y nada más.
// Lógica en src/ml-today.mjs. Se actualiza solo cuando cambian las preguntas o los reclamos (Realtime).
export default function MlToday({ supabase, items = [], seller = "", nickname = {}, canSeeReclamos = false, onOpen }) {
  const [data, setData] = useState({ questions: [], claims: null, catalog: [], loaded: false });
  const [tick, setTick] = useState(0);
  useLiveTables(supabase, ["ml_questions_pending", "ml_reclamos"], () => setTick((value) => value + 1), { delay: 2000, minInterval: 15000, enabled: Boolean(supabase), name: "ml-hoy" });

  useEffect(() => {
    if (!supabase) return undefined;
    let alive = true;
    (async () => {
      const read = async (query) => { try { const { data: rows, error } = await query; return error ? null : rows || []; } catch { return null; } };
      const [questions, claims, catalog] = await Promise.all([
        read(supabase.from("ml_questions_pending").select("id,seller_id,item_id,question,asked_at,status").eq("status", "pendiente").order("asked_at").limit(200)),
        canSeeReclamos ? read(supabase.from("ml_reclamos").select("claim_id,cuenta,estado_ml,resumen,motivo_cliente,fecha").eq("estado_ml", "opened").order("fecha").limit(200)) : Promise.resolve(null),
        read(supabase.from("ml_catalog_status").select("item_id,seller_id,status,product_name,permalink,our_price,price_to_win,winner_nickname").eq("status", "competing").limit(500)),
      ]);
      if (alive) setData({ questions: questions || [], claims, catalog: catalog || [], loaded: true });
    })();
    return () => { alive = false; };
  }, [supabase, canSeeReclamos, tick]);

  const view = useMemo(() => todayView({ ...data, items, nickname, seller }), [data, items, nickname, seller]);

  if (!data.loaded) return <div className="ml-skeleton" role="status" aria-label="Cargando"><i /><i /><i /><i /></div>;
  return (
    <div className="ml-today">
      {view.clean && <p className="system-message" role="status">Todo al día en Mercado Libre.</p>}
      <div className="ml-today-grid">
        {view.blocks.map((block) => (
          <section key={block.key} className={`panel ml-today-card${block.count ? " has-items" : ""}`}>
            <header>
              <h3>{block.title}</h3>
              <strong className="ml-today-count">{block.count}</strong>
            </header>
            {block.count === 0 ? <p className="muted small">{block.empty}</p> : (
              <ul>
                {block.top.map((row) => (
                  <li key={row.id}>
                    {row.link ? <a href={row.link} target="_blank" rel="noreferrer">{row.text}</a> : <span>{row.text}</span>}
                    {row.meta && <small className="muted">{row.meta}</small>}
                  </li>
                ))}
              </ul>
            )}
            {block.count > 0 && onOpen && <button type="button" className="secondary" onClick={() => onOpen(block.tab)}>Ver {block.count > block.top.length ? `las ${block.count}` : "detalle"}</button>}
          </section>
        ))}
      </div>
    </div>
  );
}
