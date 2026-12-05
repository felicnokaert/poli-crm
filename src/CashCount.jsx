import { useState } from "react";
import { contarBilletes, denominacionesDe, importeCorto, nombreBillete, resumenBilletes } from "./cash-count.mjs";
import { plata } from "./CobrosParts.jsx";

// Cobros → Cierre de caja → «Contar billetes» (07/12): cantidad por billete con botones grandes (se usa en el celular en
// el mostrador de Mar del Plata), subtotal por fila y total en vivo. El total lo pasa FilaCierre a «Lo que contaste».

function FilaBillete({ valor, moneda, cantidad, subtotal, onSet }) {
  const nombre = nombreBillete(valor, moneda);
  return (
    <li className="billetes-fila">
      <span className="billetes-valor">{nombre}</span>
      <span className="billetes-cantidad">
        <button type="button" className="secondary billetes-btn" aria-label={`Uno menos de ${nombre}`} onClick={() => onSet(Math.max(0, cantidad - 1))}>−</button>
        <input inputMode="numeric" pattern="[0-9]*" aria-label={`Cantidad de billetes de ${nombre}`} value={cantidad ? String(cantidad) : ""} placeholder="0" onChange={(e) => onSet(e.target.value)} />
        <button type="button" className="secondary billetes-btn" aria-label={`Uno más de ${nombre}`} onClick={() => onSet(cantidad + 1)}>+</button>
      </span>
      <span className="billetes-sub">{subtotal ? importeCorto(subtotal, moneda) : "—"}</span>
    </li>
  );
}

/** conteo = { [valor]: cantidad, monedas: importe }; onChange recibe el conteo nuevo. */
export function ContarBilletes({ moneda, conteo, onChange }) {
  const [verOtros, setVerOtros] = useState(false);
  const d = denominacionesDe(moneda);
  if (!d) return null;
  const c = contarBilletes(moneda, conteo);
  const set = (clave, valor) => onChange({ ...conteo, [clave]: valor });
  const principales = c.filas.filter((f) => !f.otro);
  const otros = c.filas.filter((f) => f.otro);
  const hayOtros = otros.length > 0 || d.monedas;
  const totalOtros = otros.reduce((s, f) => s + f.subtotal, 0) + c.monedas;
  return (
    <div className="billetes">
      <ul className="billetes-lista">
        {principales.map((f) => <FilaBillete key={f.valor} valor={f.valor} moneda={moneda} cantidad={f.cantidad} subtotal={f.subtotal} onSet={(v) => set(f.valor, v)} />)}
      </ul>
      {hayOtros && <>
        <button type="button" className="secondary billetes-otros-btn" aria-expanded={verOtros} onClick={() => setVerOtros((v) => !v)}>
          {verOtros ? "▾" : "▸"} Otros (billetes chicos y monedas){totalOtros ? ` · ${plata(totalOtros, moneda)}` : ""}
        </button>
        {verOtros && <ul className="billetes-lista">
          {otros.map((f) => <FilaBillete key={f.valor} valor={f.valor} moneda={moneda} cantidad={f.cantidad} subtotal={f.subtotal} onSet={(v) => set(f.valor, v)} />)}
          {d.monedas && <li className="billetes-fila">
            <span className="billetes-valor">Monedas</span>
            <span className="billetes-cantidad"><input inputMode="decimal" aria-label="Importe total en monedas" value={conteo?.monedas ?? ""} placeholder="$ 0" onChange={(e) => set("monedas", e.target.value)} /></span>
            <span className="billetes-sub">{c.monedas ? importeCorto(c.monedas, moneda) : "—"}</span>
          </li>}
        </ul>}
      </>}
      <p className="billetes-total"><span>Total contado{c.billetes ? ` · ${c.billetes} billete${c.billetes === 1 ? "" : "s"}` : ""}</span><b>{plata(c.total, moneda)}</b></p>
    </div>
  );
}

/** Detalle de billetes de un cierre ya guardado (cierres_caja.billetes). */
export function BilletesGuardados({ billetes, moneda }) {
  const r = resumenBilletes(billetes);
  if (!r) return null;
  const m = moneda || r.moneda;
  return (
    <details className="billetes-guardados small">
      <summary>Billetes contados · {plata(r.total, m)}</summary>
      <ul className="recibos-formas">
        {r.filas.map((f) => <li key={f.valor}><span>{f.cantidad} × {nombreBillete(f.valor, m)}</span><span>{plata(f.subtotal, m)}</span></li>)}
        {r.monedas > 0 && <li><span>Monedas</span><span>{plata(r.monedas, m)}</span></li>}
      </ul>
    </details>
  );
}
