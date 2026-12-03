import { useEffect, useState } from 'react';

// Cantidad con decimales (3/12): antes el campo pasaba a 1 (Presupuestos) o borraba el renglón (Mostrador) apenas se
// escribía «0» o se vaciaba, así que no se podía escribir 0,5. Ahora guarda lo que se va escribiendo y solo avisa la
// cantidad cuando es válida (> 0); al salir del campo, si quedó vacío o en 0, vuelve a la cantidad anterior.
// Acepta coma o punto («0,5» = «0.5»).
export function parseQty(text) {
  const clean = String(text ?? '').trim().replace(/\s/g, '').replace(',', '.');
  if (!clean || !/^\d*\.?\d*$/.test(clean)) return NaN;
  const value = Number(clean);
  return Number.isFinite(value) ? Math.round(value * 1000) / 1000 : NaN;
}
const show = (value) => String(value ?? '').replace('.', ',');

export default function QtyInput({ value, onChange, className = '', ...rest }) {
  const [draft, setDraft] = useState(show(value));
  useEffect(() => {
    // Si cambia desde afuera (botones + / −), se muestra la nueva cantidad; mientras se escribe algo equivalente, no se pisa.
    setDraft((current) => (parseQty(current) === Number(value) ? current : show(value)));
  }, [value]);
  return (
    <input
      {...rest}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      className={className}
      value={draft}
      onChange={(event) => {
        setDraft(event.target.value);
        const parsed = parseQty(event.target.value);
        if (parsed > 0) onChange(parsed);
      }}
      onBlur={() => { if (!(parseQty(draft) > 0)) setDraft(show(value)); }}
    />
  );
}
