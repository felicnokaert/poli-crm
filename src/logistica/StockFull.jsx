// 02/12 (Felipe): Stock → «FULL»: stock en Full de Mercado Libre por SKU (stock en Full, ventas 30 días, días de cobertura,
// por cuenta). Solo lee. Lógica en stock-full.mjs. Si la base todavía no guarda qué publicaciones van por Full
// (ml_items.logistic_type), lo dice en vez de mostrar una lista vacía o en cero.
import { useEffect, useMemo, useState } from "react";
import { readPages } from "../read-pages.mjs";
import { DIAS_ALERTA, filasFull } from "./stock-full.mjs";

const n = (v) => Number(v || 0).toLocaleString("es-AR");
const ESTADO = { "sin-stock": ["Sin stock en Full", "danger"], poco: [`Menos de ${DIAS_ALERTA} días`, "warn"], ok: ["Bien", ""], "sin-ventas": ["Sin ventas 30 días", ""] };

async function cargar(supabase) {
  const names = await supabase.rpc("ml_account_names").then(({ data }) => data || []).catch(() => []);
  const cuentas = Object.fromEntries(names.map((r) => [String(r.seller_id), r.nickname]));
  let items = [];
  let falta = "";
  try {
    items = await readPages(() => supabase.from("ml_items").select("id,seller_id,sku,title,status,available_quantity,logistic_type").neq("status", "closed").order("id"));
  } catch (e) {
    if (/logistic_type/i.test(String(e?.message || e))) falta = "columna"; else throw e;
  }
  const economics = falta ? [] : await readPages(() => supabase.from("ml_item_economics").select("id,units_30d").order("id")).catch(() => []);
  return { ...filasFull({ items, economics, cuentas }), falta };
}

export default function StockFull({ supabase }) {
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState("");
  const [cuenta, setCuenta] = useState("");
  const [texto, setTexto] = useState("");
  useEffect(() => {
    let vivo = true;
    cargar(supabase).then((d) => { if (vivo) setDatos(d); }).catch((e) => { if (vivo) setError(String(e?.message || e)); });
    return () => { vivo = false; };
  }, [supabase]);
  const filas = useMemo(() => {
    const p = texto.trim().toLowerCase();
    return (datos?.filas || []).filter((f) => (!cuenta || f.cuenta === cuenta) && (!p || `${f.sku} ${f.titulo}`.toLowerCase().includes(p)));
  }, [datos, cuenta, texto]);

  if (error) return <p className="form-notice">No se pudo leer Full: {error}</p>;
  if (!datos) return <p className="muted">Cargando Full…</p>;
  if (datos.falta || !datos.hayDato) {
    return (
      <section className="panel stock-full">
        <h3>Stock en Full (Mercado Libre)</h3>
        <p className="form-notice small">Todavía no tenemos el dato de qué publicaciones van por <strong>Full</strong>: la copia de Mercado Libre guarda el stock de cada publicación pero no su tipo de envío. Cuando la actualización de Mercado Libre lo guarde, acá aparece por SKU y por cuenta el stock en Full, las ventas de 30 días y los días que alcanza.</p>
      </section>
    );
  }
  return (
    <section className="panel stock-full">
      <h3>Stock en Full (Mercado Libre)</h3>
      <div className="stock-full-cuentas">
        {datos.porCuenta.map((c) => (
          <button key={c.cuenta} type="button" className={`stock-full-kpi${cuenta === c.cuenta ? " selected" : ""}`} aria-pressed={cuenta === c.cuenta} onClick={() => setCuenta(cuenta === c.cuenta ? "" : c.cuenta)}>
            <strong>{c.cuenta}</strong>
            <span>{n(c.unidades)} u. en Full · {c.publicaciones} publ.</span>
            <span>{n(c.ventas30)} vendidas en 30 días</span>
            {c.sinStock || c.poco ? <span className="stock-full-alerta">{c.sinStock ? `${c.sinStock} sin stock` : ""}{c.sinStock && c.poco ? " · " : ""}{c.poco ? `${c.poco} con menos de ${DIAS_ALERTA} días` : ""}</span> : null}
          </button>
        ))}
      </div>
      <input className="stock-full-buscar" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Buscar SKU o producto" aria-label="Buscar SKU o producto" />
      {!filas.length ? <p className="muted">No hay publicaciones en Full con ese filtro.</p> : (
        <table className="stock-full-tabla">
          <thead><tr><th>SKU</th><th>Producto</th><th>Cuenta</th><th>Stock en Full</th><th>Ventas 30 días</th><th>Días que alcanza</th><th>Estado</th></tr></thead>
          <tbody>
            {filas.map((f) => {
              const [label, tone] = ESTADO[f.estado];
              return (
                <tr key={f.id}>
                  <td data-label="SKU">{f.sku || <span className="muted">sin SKU</span>}</td>
                  <td data-label="Producto">{f.titulo}{!f.activa ? <span className="muted small"> (pausada)</span> : null}</td>
                  <td data-label="Cuenta">{f.cuenta}</td>
                  <td data-label="Stock en Full">{n(f.stock)}</td>
                  <td data-label="Ventas 30 días">{n(f.ventas30)}</td>
                  <td data-label="Días que alcanza">{f.dias == null ? "—" : n(f.dias)}</td>
                  <td data-label="Estado"><span className={`stock-full-estado ${tone}`}>{label}</span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}
