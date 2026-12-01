// Stock → Precios y condiciones → «Control de precios» (Felipe, 01/12): mismo SKU, mismo precio en todas las empresas;
// la referencia es el precio minorista de la app. Lo que no coincide se corrige en Contabilium.
import { useEffect, useMemo, useState } from "react";
import { Pager, usePaged } from "./Pager.jsx";
import { controlPrecios, csvControl } from "./precio-control.mjs";
import { loadDollar } from "./product-hub-data.js";
import { InfoTip } from "./StockView.jsx";

// 01/12 (Felipe: «un punto con color en vez de tanto texto, y un info que diga por qué»): sin problema no hay punto.
const PUNTOS = { raro: ["is-raro", "Precio raro en Contabilium"], contabilium: ["is-cb", "Contabilium no coincide con la app"], empresas: ["is-emp", "Distinto entre empresas"], canal: ["is-canal", "La app está más cara que ML o Shopify (¿promo?)"], "sin-lista": ["is-sin", "Sin precio en la app"] };
const LEYENDA = "Rojo: precio raro en Contabilium (menos de la mitad o más de 2,5 veces el de la app). Naranja: Contabilium no coincide con la app (más de ±5 %). Azul: el mismo SKU tiene precio distinto entre empresas. Gris: la app está más cara que Mercado Libre o Shopify (puede ser una promo) o no tiene precio en la app. Sin punto: está bien.";
const ars = (n) => `$ ${Math.round(n).toLocaleString("es-AR")}`;

async function readAll(build, limit = 20000) {
  const out = [];
  for (let from = 0; from < limit; from += 1000) {
    const { data, error } = await build().range(from, from + 999);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

const FILTROS = [["todos", "Todos"], ["raro", "⚠ Precio raro"], ["contabilium", "Contabilium no coincide"], ["empresas", "Distinto entre empresas"], ["canal", "Más cara que ML/Shopify"], ["sin-lista", "Sin precio en la app"]];

export function PriceControl({ supabase }) {
  const [state, setState] = useState({ status: "loading" });
  const [filtro, setFiltro] = useState("todos");
  const [q, setQ] = useState("");
  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const [dollar, lista, precios, ml, shopify] = await Promise.all([
          loadDollar().catch(() => null),
          readAll(() => supabase.from("v_precio_minorista").select("sku,nombre,precio_final_usd").order("sku")),
          readAll(() => supabase.from("contabilium_precios").select("sku,company,precio_final").order("sku")).catch(async () =>
            (await readAll(() => supabase.from("product_costs").select("sku,company,detail").eq("source", "contabilium").order("sku"))).map((r) => ({ sku: r.sku, company: r.company, precio_final: r.detail?.precioFinal }))),
          readAll(() => supabase.from("ml_items").select("sku,price,status").eq("status", "active").not("sku", "is", null).order("id")),
          readAll(() => supabase.from("shopify_variants").select("sku,price").not("sku", "is", null).order("id")),
        ]);
        if (vivo) setState({ status: "ready", rate: dollar?.rate || 0, control: controlPrecios({ lista, contabilium: precios, ml, shopify, rate: dollar?.rate || 0 }) });
      } catch (error) { if (vivo) setState({ status: "error", error: error.message || String(error) }); }
    })();
    return () => { vivo = false; };
  }, [supabase]);

  const filas = useMemo(() => {
    if (state.status !== "ready") return [];
    const t = q.trim().toUpperCase();
    return state.control.filas.filter((f) => (filtro === "todos" || f.problemas.some((p) => p.tipo === filtro)) && (!t || f.sku.includes(t) || String(f.nombre).toUpperCase().includes(t)));
  }, [state, filtro, q]);
  const paged = usePaged(filas, 25, `${filtro}|${q}`);

  if (state.status === "loading") return <p className="muted">Comparando precios…</p>;
  if (state.status === "error") return <p className="form-notice">No se pudo comparar: {state.error}</p>;
  const r = state.control.resumen;
  const cuenta = { todos: state.control.filas.length, raro: r.raro, contabilium: r.contabilium, empresas: r.empresas, canal: r.canal, "sin-lista": r.sinLista };
  const descargar = () => {
    const url = URL.createObjectURL(new Blob([csvControl(filas)], { type: "text/csv;charset=utf-8" }));
    Object.assign(document.createElement("a"), { href: url, download: `control-de-precios-${new Date().toISOString().slice(0, 10)}.csv` }).click();
    URL.revokeObjectURL(url);
  };
  return (
    <section className="panel price-control">
      <h3>Control de precios</h3>
      <div className="price-legend small">
        <span><i className="price-dot is-raro" /> Raro</span><span><i className="price-dot is-cb" /> Contabilium</span><span><i className="price-dot is-emp" /> Empresas</span><span><i className="price-dot is-canal" /> ML/Shopify</span>
        <InfoTip text={LEYENDA + (state.rate ? ` Dólar BNA ${ars(state.rate)}.` : "")} label="Qué significa cada color" />
      </div>
      {!state.rate ? <p className="form-notice">Sin el dólar del día no se puede comparar contra la app.</p> : null}
      <div className="price-control-ctrl">
        <select value={filtro} onChange={(e) => setFiltro(e.target.value)} aria-label="Qué mostrar">{FILTROS.map(([id, label]) => <option key={id} value={id}>{label} ({cuenta[id] || 0})</option>)}</select>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar SKU o producto" aria-label="Buscar" />
        <button type="button" className="secondary" onClick={descargar} disabled={!filas.length}>Descargar</button>
      </div>
      {filas.length === 0 ? <p className="muted">Nada para revisar con ese filtro.</p> : (
        <ul className="price-control-list">
          {paged.rows.map((f) => {
            const tipos = [...new Set(f.problemas.map((p) => p.tipo))];
            const distintas = tipos.includes("empresas");
            return (
              <li key={f.sku} className="price-control-row">
                <span className="price-dots" aria-label={tipos.map((t) => PUNTOS[t]?.[1]).join(", ")}>{tipos.map((t) => <i key={t} className={`price-dot ${PUNTOS[t]?.[0] || ""}`} title={PUNTOS[t]?.[1]} />)}</span>
                <span className="price-control-prod"><strong>{f.sku}</strong>{f.nombre ? <span className="muted small"> {f.nombre}</span> : null}
                  {distintas ? <span className="small price-control-emp">{f.empresas.map((e) => `${e.company} ${ars(e.ars)}`).join(" · ")}</span> : null}
                </span>
                <span className="price-control-app small">{f.app ? ars(f.app) : "—"}</span>
                <InfoTip text={f.problemas.map((p) => p.texto).join(" · ")} label={`Por qué: ${f.sku}`} />
              </li>
            );
          })}
        </ul>
      )}
      <Pager paged={paged} label="productos" />
    </section>
  );
}
