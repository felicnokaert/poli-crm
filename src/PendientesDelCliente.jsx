// 01/12 (Felipe: «me encanta»): dentro del pedido de Entregas, las facturas de ESE cliente que siguen abiertas
// (Facturado · Remitido · Pendiente) y «Asociar factura» para este remito. Misma lógica que Entregas parciales
// (src/entregas-parciales.mjs); se enchufa en Entregas desde src/EntregasNativa.jsx. Si no hay nada abierto, no muestra nada.
import { useCallback, useEffect, useState } from "react";
import { conciliar, normCuit, planAsociacion, vinculosDelRemito, motivoSinConfirmar, DESDE_PARCIALES } from "./entregas-parciales.mjs";
import { armarFacturas, facturasDelCliente } from "./EntregasParciales.jsx";

const qty = (n) => Number(n || 0).toLocaleString("es-AR", { maximumFractionDigits: 2 });
const corta = (iso) => (iso ? `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}` : "—");

async function cargarCliente(supabase, pedido) {
  const cuit = normCuit(pedido.cuit);
  let comps = [];
  if (cuit) {
    const { data: fichas } = await supabase.from("contabilium_clientes").select("company,id").eq("cuit", cuit).limit(20);
    for (const f of fichas || []) {
      const { data } = await supabase.from("contabilium_comprobantes").select("id,company,numero,fecha,tipo,cliente,cliente_id").eq("company", f.company).eq("cliente_id", f.id).gte("fecha", DESDE_PARCIALES).or("tipo.like.FC*,tipo.like.NC*,tipo.eq.COT").limit(200);
      comps.push(...(data || []));
    }
  }
  const { data: vinc } = await supabase.from("entregas_compensaciones").select("*").limit(2000);
  const vinculos = vinc || [];
  // facturas viejas asociadas a mano a remitos de este cliente
  const tengo = new Set(comps.map((c) => `${c.company}|${c.id}`));
  for (const key of [...new Set(vinculos.filter((v) => v.factura_id && normCuit(v.cliente_cuit) === cuit).map((v) => v.factura_id))]) {
    if (tengo.has(key)) continue;
    const [company, id] = String(key).split("|");
    const { data } = await supabase.from("contabilium_comprobantes").select("id,company,numero,fecha,tipo,cliente,cliente_id").eq("company", company).eq("id", id).maybeSingle();
    if (data) comps.push(data);
  }
  const facturas = await armarFacturas(supabase, comps);
  let q = supabase.from("entregas_pedidos").select("id,codigo,n_remito,fecha_remito,cliente,cuit,estado,items,deposito_salida").gte("fecha_remito", DESDE_PARCIALES);
  q = cuit ? q.eq("cuit", pedido.cuit) : q.eq("cliente", pedido.cliente || "");
  const { data: peds } = await q.limit(300);
  const remitos = (peds || []).filter((p) => !["cancelado", "anulado", "borrador"].includes(p.estado) && Array.isArray(p.items) && p.items.length)
    .map((p) => ({ id: p.id, numero: p.n_remito || `#${p.codigo}`, fecha: p.fecha_remito, cliente: p.cliente, cuit: p.cuit, deposito: p.deposito_salida || "", items: p.items }));
  if (!remitos.some((r) => r.id === pedido.id) && Array.isArray(pedido.items) && pedido.items.length) remitos.push({ id: pedido.id, numero: pedido.n_remito || `#${pedido.codigo}`, fecha: pedido.fecha_remito, cliente: pedido.cliente, cuit: pedido.cuit, deposito: pedido.deposito_salida || "", items: pedido.items });
  return { facturas, remitos, vinculos };
}

export default function PendientesDelCliente({ supabase, pedido, soloLectura = false }) {
  const [datos, setDatos] = useState(null);
  const [lista, setLista] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState("");
  const [elegida, setElegida] = useState(null); // { key, factura, plan }
  const [confirmando, setConfirmando] = useState(null); // filas
  const [ultimo, setUltimo] = useState(null); // ids para «Deshacer»
  const recargar = useCallback(async () => {
    try { setDatos(await cargarCliente(supabase, pedido)); } catch { setDatos({ error: true }); }
  }, [supabase, pedido]);
  useEffect(() => { if (supabase && pedido?.id) recargar(); }, [recargar, supabase, pedido?.id]);
  if (!datos || datos.error) return null;
  const res = conciliar({ facturas: datos.facturas, remitos: datos.remitos, vinculos: datos.vinculos.filter((v) => v.factura_id) });
  const cliente = res.clientes[0];
  const abiertas = cliente ? cliente.facturas.filter((f) => f.estado !== "compensada") : [];
  const esteRemito = cliente?.remitos.find((r) => r.id === pedido.id);
  const sinFactura = esteRemito && esteRemito.estado === "sin-factura" && !datos.vinculos.some((v) => !v.factura_id && v.remito_id === pedido.id);
  if (!abiertas.length && !sinFactura) return null;

  const guardar = async (filas) => {
    if (!filas.length) { setAviso("No hay productos en común entre el remito y esa factura."); return false; }
    setOcupado(true); setAviso("");
    const rows = filas.map((f) => ({ ...f, cliente_cuit: normCuit(pedido.cuit), factura_company: String(f.factura_id || "").split("|")[0] || "", factura_numero: f.factura_numero || "" }));
    const { data: hechos, error } = await supabase.from("entregas_compensaciones").insert(rows).select("id");
    setOcupado(false);
    if (error) { setAviso(`No se pudo guardar: ${error.message}`); return false; }
    await recargar();
    return (hechos || []).map((h) => h.id);
  };
  const deshacer = async () => {
    if (!ultimo?.length) return;
    setOcupado(true);
    const { error } = await supabase.from("entregas_compensaciones").delete().in("id", ultimo);
    setOcupado(false);
    if (error) setAviso(`No se pudo deshacer: ${error.message}`); else { setUltimo(null); setAviso(""); recargar(); }
  };
  // 01/12 (Felipe): en dos pasos: resumen y después «Guardar»; con «Deshacer» corto.
  const pedirConfirmar = () => { setLista(null); setElegida(null); setConfirmando(abiertas.flatMap((f) => vinculosDelRemito(f, pedido.id).map((v) => ({ ...v, factura_numero: f.numero })))); };
  const guardarConfirmar = async () => { const ids = await guardar(confirmando); if (ids) { setConfirmando(null); setUltimo(ids); setAviso("Confirmado."); } };
  const hayParaConfirmar = abiertas.some((f) => vinculosDelRemito(f, pedido.id).length);
  const abrirLista = async () => { setConfirmando(null); setElegida(null); setLista(await facturasDelCliente(supabase, { cuit: normCuit(pedido.cuit), cliente: pedido.cliente }).catch(() => [])); };
  const elegir = async (row) => {
    const key = `${row.company}|${row.id}`;
    if (elegida?.key === key) { setElegida(null); return; }
    const [f] = await armarFacturas(supabase, [row]).catch(() => []);
    const remito = datos.remitos.find((r) => r.id === pedido.id);
    const plan = f && remito ? planAsociacion(remito, f, datos.vinculos) : { vinculos: [], resumen: [], motivo: "Esa factura todavía no tiene productos leídos de Contabilium." };
    setElegida({ key, factura: f || { numero: `${row.tipo} ${row.numero}` }, plan });
  };
  const guardarAsociacion = async () => { const ids = await guardar(elegida.plan.vinculos); if (ids) { setUltimo(ids); setAviso(`Asociada ${elegida.factura.numero}.`); setElegida(null); setLista(null); } };

  return (
    <section className="panel pendientes-cliente">
      <div className="panel-head"><h2>Facturas pendientes de este cliente</h2></div>
      <div style={{ padding: "0 18px 14px" }}>
        {sinFactura ? <p className="small"><strong>Este remito no tiene factura asociada.</strong></p> : null}
        {abiertas.map((f) => (
          <div key={f.id} className="pc-factura">
            <div className="small"><strong>{f.numero}</strong> · {corta(f.fecha)}</div>
            <table className="pc-tabla"><thead><tr><th>Producto</th><th>Facturado</th><th>Remitido</th><th>Pendiente</th></tr></thead>
              <tbody>{f.lineas.map((l, i) => <tr key={i}><td>{l.sku}</td><td>{qty(l.facturado)}</td><td>{qty(l.confirmado + l.sugerido)}</td><td className={l.pendiente ? "pc-falta" : ""}>{qty(l.pendiente)}</td></tr>)}</tbody></table>
          </div>
        ))}
        {aviso ? <p className="small">{aviso}{ultimo ? <> <button type="button" className="btn btn-sm btn-ghost" disabled={ocupado} onClick={deshacer}>Deshacer</button></> : null}</p> : null}
        {!soloLectura ? <div className="pc-acciones">
          {hayParaConfirmar ? <button type="button" className="btn btn-sm btn-primary" disabled={ocupado} onClick={pedirConfirmar}>Confirmar</button> : <span className="small muted">{motivoSinConfirmar(esteRemito || {}, abiertas)}</span>}
          <button type="button" className="btn btn-sm" disabled={ocupado} onClick={abrirLista}>Asociar factura</button>
        </div> : null}
        {confirmando ? (
          <div className="pc-resumen">
            <p className="small"><strong>Confirmar:</strong> {confirmando.map((v) => `${qty(v.cantidad)} ${v.sku} → ${v.factura_numero}`).join(" · ")}</p>
            <div className="pc-acciones"><button type="button" className="btn btn-sm btn-primary" disabled={ocupado} onClick={guardarConfirmar}>Guardar</button><button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirmando(null)}>Cancelar</button></div>
          </div>
        ) : null}
        {lista ? (
          <div className="pc-lista">
            {!lista.length ? <p className="small muted">No encontré facturas de este cliente.</p> : lista.map((row) => (
              <button key={`${row.company}|${row.id}`} type="button" className={`pc-elegir${elegida?.key === `${row.company}|${row.id}` ? " is-selected" : ""}`} aria-pressed={elegida?.key === `${row.company}|${row.id}`} disabled={ocupado} onClick={() => elegir(row)}>{elegida?.key === `${row.company}|${row.id}` ? "✓ " : ""}<strong>{row.tipo} {row.numero}</strong> · {corta(row.fecha)}/{String(row.fecha || "").slice(2, 4)} · {row.company}</button>
            ))}
            {elegida ? (elegida.plan.motivo ? <p className="small pc-motivo">No se puede: {elegida.plan.motivo}</p> : <div className="pc-resumen">
              <p className="small"><strong>Este remito ↔ {elegida.factura.numero}:</strong> {elegida.plan.resumen.map((x) => `${qty(x.cantidad)} ${x.sku} (queda pendiente ${qty(x.quedaPendiente)})`).join(" · ")}</p>
              <button type="button" className="btn btn-sm btn-primary" disabled={ocupado} onClick={guardarAsociacion}>Guardar asociación</button>
            </div>) : null}
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setLista(null)}>Cerrar</button>
          </div>
        ) : null}
      </div>
    </section>
  );
}
