// 9/12 (Felipe: «elegís la zona, después qué familias van en esa zona y después su pasillo; si ya lo asigno en Stock,
// todo tiene que tener concordancia»). Stock → Clasificar → «Familias por zona». Es la MISMA «Ubicación por familia» que
// Etiquetas (etq_config.ubicaciones, base de conteo): lo que se cambia acá lo ven Etiquetas (Qué falta preparar), la
// planilla impresa y el Depósito 3D. Lo cargado a un producto suelto sigue mandando sobre su familia.
import { useMemo, useState } from "react";
import { conFamilia, familiasDeProductos, familiasGuardadas } from "./logistica/ubicaciones-sku.mjs";

export function StockFamiliasZona({ ubic, dep = "vd", opciones = { zonas: [], pasillos: {} }, preparadores = [], rows = [] }) {
  const zonas = (opciones.zonas || []).filter((z) => z.activa);
  const [zona, setZona] = useState("");
  const [sumar, setSumar] = useState("");
  const [aviso, setAviso] = useState("");
  const [guardando, setGuardando] = useState("");
  const zonaActual = zona && zonas.some((z) => z.codigo === zona) ? zona : zonas[0]?.codigo || "";
  const guardadas = useMemo(() => familiasGuardadas(ubic.valor || {}, dep), [ubic.valor, dep]);
  const deProductos = useMemo(() => familiasDeProductos(rows), [rows]);
  const cuantos = useMemo(() => new Map(deProductos.map((f) => [f.prefijo, f])), [deProductos]);
  const enZona = guardadas.filter((f) => f.zona === zonaActual).sort((a, b) => String(a.pasillo).localeCompare(String(b.pasillo), "es", { numeric: true }) || a.prefijo.localeCompare(b.prefijo));
  const zonaDe = new Map(guardadas.filter((f) => f.zona).map((f) => [f.prefijo, f.zona]));
  const libres = deProductos.filter((f) => f.prefijo && zonaDe.get(f.prefijo) !== zonaActual);
  const pasillos = opciones.pasillos?.[zonaActual] || [];

  const guardar = async (familia, texto) => {
    if (!ubic.puedeEditar) { setAviso("Para cambiar la ubicación hace falta ser administrador de Logística."); return; }
    setGuardando(familia.prefijo); setAviso("");
    const error = await ubic.reemplazar((valor) => conFamilia(valor, familia, dep));
    setGuardando("");
    setAviso(error || texto);
  };
  const sumarFamilia = () => {
    if (!sumar || !zonaActual) return;
    const antes = guardadas.find((f) => f.prefijo === sumar) || { prefijo: sumar };
    const moverDe = antes.zona && antes.zona !== zonaActual ? antes.zona : "";
    guardar({ ...antes, zona: zonaActual, pasillo: moverDe ? "" : antes.pasillo || "" }, moverDe ? `«${sumar}» pasó de la zona ${moverDe} a la ${zonaActual}. Elegile el pasillo.` : `«${sumar}» quedó en la zona ${zonaActual}. Elegile el pasillo y el preparador.`);
    setSumar("");
  };

  if (!ubic.valor) return <p className="muted small">Leyendo las ubicaciones…</p>;
  if (!zonas.length) return <p className="muted small">Primero cargá las zonas de este depósito en «Zonas del depósito».</p>;
  return (
    <div className="fam-zona">
      <p className="muted small">1) Elegí la zona · 2) sumale las familias que van ahí · 3) a cada familia, su pasillo y quién la prepara. Vale para todos los productos de esa familia (los que tienen ubicación propia la conservan). Es lo mismo que «Ubicación por familia» de Etiquetas y del Depósito 3D.</p>
      <div className="fam-zona-tabs" role="tablist" aria-label="Zona">
        {zonas.map((z) => {
          const n = guardadas.filter((f) => f.zona === z.codigo).length;
          return <button key={z.codigo} type="button" role="tab" aria-selected={z.codigo === zonaActual} className={z.codigo === zonaActual ? "selected" : ""} style={{ borderBottomColor: z.color }} onClick={() => { setZona(z.codigo); setAviso(""); }}>Zona {z.codigo}{z.nombre && z.nombre !== `Zona ${z.codigo}` ? ` · ${z.nombre}` : ""} <span className="muted small">({n})</span></button>;
        })}
      </div>
      {enZona.length ? (
        <ul className="fam-zona-list">
          {enZona.map((f) => (
            <li key={f.prefijo}>
              <span className="fam-zona-nombre"><strong>{f.prefijo}</strong> <span className="muted small">{cuantos.get(f.prefijo) ? `${cuantos.get(f.prefijo).productos} productos · ${cuantos.get(f.prefijo).ejemplo}` : "sin productos en la lista"}</span></span>
              <select aria-label={`Pasillo de la familia ${f.prefijo}`} value={f.pasillo} disabled={!ubic.puedeEditar || guardando === f.prefijo} onChange={(e) => guardar({ ...f, pasillo: e.target.value }, `${f.prefijo}: pasillo ${e.target.value || "sin elegir"}.`)}>
                <option value="">Pasillo…</option>
                {[...new Set([...pasillos, ...(f.pasillo ? [f.pasillo] : [])])].map((p) => <option key={p} value={p}>Pasillo {p}</option>)}
              </select>
              <select aria-label={`Preparador de la familia ${f.prefijo}`} value={f.prep} disabled={!ubic.puedeEditar || guardando === f.prefijo} onChange={(e) => guardar({ ...f, prep: e.target.value }, `${f.prefijo}: la prepara ${e.target.value || "nadie en particular"}.`)}>
                <option value="">Preparador…</option>
                {[...new Set([...preparadores, ...(f.prep ? [f.prep] : [])])].map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
              {ubic.puedeEditar && <button type="button" className="ghost" disabled={guardando === f.prefijo} onClick={() => guardar({ ...f, zona: "", pasillo: "" }, `${f.prefijo} salió de la zona ${zonaActual}.`)}>Sacar de la zona</button>}
            </li>
          ))}
        </ul>
      ) : <p className="muted small">Todavía no hay familias en la zona {zonaActual}.</p>}
      {ubic.puedeEditar && (
        <div className="fam-zona-sumar">
          <select aria-label="Familia para sumar a esta zona" value={sumar} onChange={(e) => setSumar(e.target.value)}>
            <option value="">Sumar una familia a la zona {zonaActual}…</option>
            {libres.map((f) => <option key={f.prefijo} value={f.prefijo}>{f.prefijo} · {f.productos} productos{zonaDe.get(f.prefijo) ? ` (hoy en zona ${zonaDe.get(f.prefijo)})` : ""}{f.ejemplo ? ` · ${f.ejemplo}` : ""}</option>)}
          </select>
          <button type="button" className="secondary" disabled={!sumar} onClick={sumarFamilia}>Sumar</button>
        </div>
      )}
      {!ubic.puedeEditar && <p className="muted small">Lo podés ver; para cambiarlo hace falta ser administrador de Logística (Diego o un administrador).</p>}
      {aviso && <p className="small" role="status">{aviso}</p>}
    </div>
  );
}
