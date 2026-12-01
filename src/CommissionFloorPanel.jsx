import { useEffect, useState } from 'react';
import { floorForMonth, setFloorForMonth } from './sales-model.mjs';

const fmt = (value, currency) => new Intl.NumberFormat('es-AR', { style: 'currency', currency, maximumFractionDigits: 0 }).format(value || 0);
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const monthLabel = (key) => (/^\d{4}-\d{2}$/.test(key || '') ? `${MONTHS[Number(key.slice(5)) - 1]} ${key.slice(0, 4)}` : key || '');
const thisMonth = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 7);

// Piso de comisión por mes (1/12): cada mes recuerda su piso y su comisión. Cambiar un mes no toca los anteriores.
export default function CommissionFloorPanel({ floor, units, months, month, firstMonth = '', onChange }) {
  const current = thisMonth();
  const [picked, setPicked] = useState(month || current);
  useEffect(() => { if (month) setPicked(month); }, [month]);
  const value = floorForMonth(floor, picked);
  const unitNames = Object.keys(units || {});
  const live = Object.fromEntries(unitNames.map((name) => [name, Number(units[name]?.rate) || 0]));
  const rates = { ...live, ...(value.rates || {}) };
  const pctOf = (rate) => Math.round((Number(rate) || 0) * 10000) / 100;
  const set = (patch) => onChange(setFloorForMonth(floor, picked, patch, { units, firstMonth, currentMonth: current }));
  const toggleUnit = (name) => set({ units: value.units.includes(name) ? value.units.filter((item) => item !== name) : [...value.units, name] });
  const isExempt = (unit, point) => value.exempt.some((item) => item.unit === unit && item.point === point);
  const toggleExempt = (unit, point) => set({ exempt: isExempt(unit, point) ? value.exempt.filter((item) => !(item.unit === unit && item.point === point)) : [...value.exempt, { unit, point }] });
  const setRate = (name, pct) => set({ rates: { [name]: pct === null ? null : (Number(String(pct).replace(',', '.')) || 0) / 100 } });
  const closed = picked < current;
  const entry = months?.[picked];
  const progress = entry && value.amount > 0 ? Math.min(100, Math.round((entry.total / value.amount) * 100)) : 0;
  const saved = value.savedFor === picked;
  const rawEnabled = floor?.history?.[picked] ? Boolean(floor.history[picked].enabled) : value.savedFor ? Boolean(floor.history[value.savedFor].enabled) : Boolean(floor?.enabled);
  return (
    <section className="panel floor-panel" id="piso-comision">
      <div className="panel-head">
        <div>
          <span className="eyebrow">Configuración por mes</span>
          <h2>Piso de comisión</h2>
          <p>Desde cuánto vendido en el mes empezás a cobrar y qué comisión corresponde. Por debajo del piso la comisión es cero; al llegar, cobrás la de todas las ventas del mes. Cada mes queda guardado: cambiar uno no toca los anteriores.</p>
        </div>
        <label className="floor-month">Mes
          <input type="month" value={picked} onChange={(event) => setPicked(event.target.value || current)} />
        </label>
      </div>
      <p className="muted small floor-saved">{saved ? `Guardado para ${monthLabel(picked)}.` : value.savedFor ? `${monthLabel(picked)} usa lo guardado en ${monthLabel(value.savedFor)}. Si cambiás algo, queda guardado para ${monthLabel(picked)}.` : `Si cambiás algo, queda guardado para ${monthLabel(picked)}.`}</p>
      {value.enabled && (
        <div className="floor-status" role="status">
          <div className="floor-status-head">
            <strong>{entry ? fmt(entry.total, value.currency) : fmt(0, value.currency)}</strong>
            <span className="muted">de {fmt(value.amount, value.currency)}</span>
            <span className={`badge ${entry?.reached ? 'ok' : 'warn'}`}>{entry?.reached ? 'Llegaste al piso' : `Faltan ${fmt(entry ? entry.missing : value.amount, value.currency)}`}</span>
          </div>
          <div className="floor-bar" aria-hidden="true"><span style={{ width: `${progress}%` }} /></div>
        </div>
      )}
      <label className="floor-switch"><input type="checkbox" checked={rawEnabled} onChange={(event) => set({ enabled: event.target.checked })}/><span>Usar piso de comisión en {monthLabel(picked)}</span></label>
      <div className="floor-fields">
        <label>Piso del mes<input type="number" min="0" step="1" value={value.amount || ''} onChange={(event) => set({ amount: Number(event.target.value) || 0 })} placeholder="Ej. 10000"/></label>
        <label>En<select value={value.currency} onChange={(event) => set({ currency: event.target.value })}><option value="USD">Dólares (neto sin IVA)</option><option value="ARS">Pesos (neto sin IVA)</option></select></label>
        {value.currency === 'USD' && <label>Dólar para ventas en pesos<input type="number" min="0" step="1" value={value.fallbackRate || ''} onChange={(event) => set({ fallbackRate: Number(event.target.value) || 0 })} placeholder="Solo si hay ventas en pesos"/></label>}
      </div>
      {unitNames.length > 0 && (
        <fieldset className="floor-group floor-rates">
          <legend>Comisión de {monthLabel(picked)} (% sobre el neto)</legend>
          <p className="muted small floor-rates-help">{closed ? 'Mes cerrado: queda la comisión que había (no cambia si después tocás Unidades de negocio).' : 'Por defecto manda la de Unidades de negocio. Si la cambiás acá, vale solo para este mes.'}</p>
          {unitNames.map((name) => {
            const own = value.rates && value.rates[name] != null && Number(value.rates[name]) !== live[name];
            return (
              <div key={name} className="floor-rate-row">
                <label className="floor-rate"><span>{name}</span><input type="number" min="0" step="0.1" value={pctOf(rates[name])} onChange={(event) => setRate(name, event.target.value)} aria-label={`Comisión de ${name} en ${monthLabel(picked)}`}/><span className="muted">%</span></label>
                <span className="muted small">{own ? <>Unidades de negocio: {pctOf(live[name])} % · <button type="button" className="link-button small" onClick={() => setRate(name, null)}>usar esa</button></> : closed ? 'congelada' : `la de Unidades de negocio`}</span>
              </div>
            );
          })}
        </fieldset>
      )}
      <fieldset className="floor-group">
        <legend>Unidades a las que se les aplica el piso (ninguna tildada = todas)</legend>
        {unitNames.map((name) => <label key={name} className="floor-chip"><input type="checkbox" checked={value.units.includes(name)} onChange={() => toggleUnit(name)}/><span>{name}</span></label>)}
      </fieldset>
      <fieldset className="floor-group">
        <legend>Puntos de venta que NO cuentan para el piso (cobran siempre)</legend>
        {unitNames.flatMap((name) => (units[name].invoicePoints || []).filter(Boolean).map((point) => (
          <label key={`${name}-${point}`} className="floor-chip"><input type="checkbox" checked={isExempt(name, point)} onChange={() => toggleExempt(name, point)}/><span>{name} · {point}</span></label>
        )))}
      </fieldset>
    </section>
  );
}
