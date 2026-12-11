import { useEffect, useId, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { MAX_OPTIONS, moveActive, topOptions, wantsOptions } from './combobox-nav.mjs';
import { resolveCart } from './mostrador.mjs';
import { resinplastInfo } from './resinplast-rules.mjs';
import { normCode, stockLabel } from './quote-stock.mjs';
import { ars, usd } from './quote-model.mjs';

// Mostrador → buscador de productos con desplegable (6/12, Felipe: «sin lista larga»). Escribís 2 o 3 letras, aparecen
// hasta 10 coincidencias, flechas + Enter (o un toque en el celular) y el producto va al carrito. Componente de módulo:
// nunca se define adentro de otro (se perdería lo escrito en cada refresco).
export default function ProductCombobox({ matching = [], text, onText, prices, mode, rate, stock, quantityOf, onPick, hint = '' }) {
  const id = useId();
  const box = useRef(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const options = topOptions(matching, text, MAX_OPTIONS);
  const visible = open && options.length > 0;
  useEffect(() => { setActive(-1); }, [text]);

  const pick = (item) => {
    if (!item) return;
    onPick(item);
    onText('');
    setActive(-1);
    try { box.current?.focus(); } catch { /* sin foco */ }
  };
  const onKeyDown = (event) => {
    if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
      if (!options.length) return;
      event.preventDefault();
      setOpen(true);
      setActive((current) => moveActive(current, event.key, options.length));
    } else if (event.key === 'Enter') {
      if (!visible) return;
      event.preventDefault();
      pick(options[active >= 0 ? active : 0]);
    } else if (event.key === 'Escape') {
      setOpen(false);
    }
  };
  const activeItem = active >= 0 ? options[active] : null;
  const tip = activeItem ? resinplastInfo(activeItem.sku)?.tip : '';

  return (
    <div className="product-combo">
      <label className="mostrador-search">
        <Search size={15} aria-hidden="true" />
        <input
          ref={box}
          type="search"
          role="combobox"
          aria-expanded={visible}
          aria-controls={`${id}-lista`}
          aria-autocomplete="list"
          aria-activedescendant={visible && active >= 0 ? `${id}-op-${active}` : undefined}
          autoComplete="off"
          value={text}
          onChange={(event) => { onText(event.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={onKeyDown}
          placeholder="Escribí 2 o 3 letras del nombre o SKU"
          aria-label="Buscar producto"
        />
      </label>
      {visible ? (
        <ul className="product-combo-list" role="listbox" id={`${id}-lista`} aria-label="Productos encontrados">
          {options.map((item, index) => {
            const rows = prices.get(item.variant_id);
            const priced = resolveCart([{ key: item.key, quantity: 1, rows: rows || [] }], mode).priced[0];
            const label = item.sku ? stockLabel(stock.map.get(normCode(item.sku))) : null;
            const inCart = quantityOf(item.key);
            return (
              <li key={item.key} id={`${id}-op-${index}`} role="option" aria-selected={index === active}>
                <button type="button" tabIndex={-1} className={index === active ? 'is-active' : ''} onMouseDown={(event) => event.preventDefault()} onMouseEnter={() => setActive(index)} onClick={() => pick(item)}>
                  <span className="product-combo-text"><strong>{item.name}</strong><span className="muted small">{item.sku || 's/SKU'}{label ? ` · ${label.text}` : ''}{inCart ? ` · en el carrito: ${inCart}` : ''}</span></span>
                  <span className="product-combo-price">{rows === undefined ? <span className="muted small">…</span> : priced?.row ? <><strong>{usd(priced.row.gross)}</strong>{rate ? <span className="muted small">{ars(priced.row.gross * rate)}</span> : null}</> : <span className="muted small">sin precio</span>}</span>
                </button>
              </li>
            );
          })}
          {tip ? <li className="product-combo-tip small" role="presentation">{tip}</li> : null}
        </ul>
      ) : null}
      {open && wantsOptions(text) && !options.length ? <p className="muted small product-combo-empty" role="status">Sin coincidencias para «{text.trim()}».</p> : null}
      {!wantsOptions(text) ? <p className="muted small product-combo-hint">{hint || `${matching.length} productos en esta familia.`} Escribí para ver coincidencias; con Enter se agrega la resaltada.</p> : null}
    </div>
  );
}
