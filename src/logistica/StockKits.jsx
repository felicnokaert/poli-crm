// 04/12 (idea de Felipe): Dosificado → «Stock de kits». Lo dosificado suma, las ventas (ML escaneadas + Contabilium directo)
// restan, y avisa qué hay que preparar y qué sobra. Lógica en stock-kits.mjs. Solo mira: los ajustes se cargan en Resumen.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { conteoDb } from './conteo-db.js';
import { supabase as crmDb } from '../online.js';
import { avisosKits, norm, stockKits, ventasPorDia } from './stock-kits.mjs';

const ESTADO = { preparar: ['Preparar', 'sk-mal'], ok: ['OK', 'sk-ok'], sobra: ['Sobra', 'sk-sobra'], 'sin-ventas': ['Sin ventas', 'sk-gris'] };
const num = (x) => (Math.round(x * 10) / 10).toLocaleString('es-AR');
const fechaAR = (iso) => (iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) : '');

async function traerTodo(armar) {
  const todo = [];
  for (let i = 0; i < 50000; i += 1000) {
    const { data, error } = await armar().range(i, i + 999);
    if (error) throw error;
    todo.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return todo;
}

export async function cargarStockKits() {
  const db = conteoDb();
  const [ls, ms] = await Promise.all([
    traerTodo(() => db.from('dosif_lineas').select('id,sku,descripcion,cantidad,planilla:dosif_planillas(fecha)').order('id')),
    traerTodo(() => db.from('dosif_movimientos').select('id,sku,tipo,cantidad,fecha').order('id')),
  ]);
  const lineas = ls.filter((l) => l.planilla).map((l) => ({ sku: l.sku, descripcion: l.descripcion, cant: Number(l.cantidad), fecha: l.planilla.fecha }));
  if (!lineas.length) return { lineas, movs: ms, ventas: [], sinDirecto: false };
  const desde = lineas.reduce((a, l) => (l.fecha < a ? l.fecha : a), lineas[0].fecha);
  const skus = [...new Set(lineas.map((l) => norm(l.sku)))];
  const ml = await traerTodo(() => db.from('etq_escaneos').select('envio,creado,estado,lineas').gte('creado', desde + 'T00:00:00-03:00').order('creado'));
  let directo = []; let sinDirecto = false;
  try {
    if (!crmDb) throw new Error('sin CRM');
    const codigos = [...new Set(lineas.flatMap((l) => [String(l.sku).trim(), norm(l.sku)]))];
    directo = await traerTodo(() => crmDb.from('contabilium_items').select('codigo,cantidad,signo,fecha').eq('canal', 'directo').gte('fecha', desde).in('codigo', codigos).order('fecha'));
  } catch { sinDirecto = true; }
  return { lineas, movs: ms, ventas: ventasPorDia({ ml, directo }), sinDirecto, skus };
}

export default function StockKits() {
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState(false);
  const [ver, setVer] = useState('todos');
  const cargar = useCallback(async () => {
    try { setDatos(await cargarStockKits()); setError(false); } catch { setError(true); }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);
  const filas = useMemo(() => (datos ? stockKits({ lineas: datos.lineas, movs: datos.movs, ventas: datos.ventas }) : []), [datos]);
  const avisos = useMemo(() => avisosKits(filas), [filas]);

  if (error) return <div className="form-notice logi-error" role="alert">No se pudo cargar el stock de kits. <button type="button" className="secondary" onClick={() => { setError(false); setDatos(null); cargar(); }}>Reintentar</button></div>;
  if (!datos) return <p className="dz-muted dz-cargando" role="status">Calculando el stock de kits…</p>;
  if (!filas.length) return <div className="dz-card dz-muted">Todavía no hay nada dosificado.</div>;
  const mostrar = ver === 'todos' ? filas : filas.filter((f) => f.estado === ver);
  const cuenta = (e) => filas.filter((f) => f.estado === e).length;

  return (
    <div className="sk-wrap">
      {(avisos.preparar.length > 0 || avisos.sobra.length > 0) && (
        <div className={'dz-card sk-avisos' + (avisos.desbalance ? ' sk-desbalance' : '')} role="status">
          {avisos.desbalance && <div className="sk-aviso-tit">⚖️ Desbalance: sobra de unos y falta de otros</div>}
          {avisos.preparar.map((t) => <div key={t} className="sk-aviso sk-mal">🔴 {t}</div>)}
          {avisos.sobra.map((t) => <div key={t} className="sk-aviso sk-sobra">🟡 {t}</div>)}
        </div>
      )}
      <div className="sk-filtros" role="tablist" aria-label="Filtrar stock de kits">
        {[['todos', 'Todos', filas.length], ['preparar', 'Preparar', cuenta('preparar')], ['sobra', 'Sobra', cuenta('sobra')], ['sin-ventas', 'Sin ventas', cuenta('sin-ventas')]].map(([id, t, n]) => (
          <button type="button" key={id} role="tab" aria-selected={ver === id} className={'dz-chip' + (ver === id ? ' on' : '')} onClick={() => setVer(id)}>{t} · <b>{n}</b></button>
        ))}
      </div>
      <div className="sk-lista">
        {mostrar.map((f) => (
          <div key={f.sku} className="dz-card sk-fila">
            <div className="sk-top"><b className="sk-sku">{f.sku}</b><span className={'sk-chip ' + ESTADO[f.estado][1]}>{ESTADO[f.estado][0]}</span></div>
            {f.descripcion && <div className="sk-desc">{f.descripcion}</div>}
            <div className="sk-nums">
              <span><small>Stock</small><b>{num(f.stock)}</b></span>
              <span><small>Dosificado</small>{num(f.dosif)}</span>
              <span><small>Vendido ML</small>{num(f.vendidoMl)}</span>
              <span><small>Vendido directo</small>{num(f.vendidoDirecto)}</span>
              <span><small>Por día</small>{f.porDia ? num(f.porDia) : '—'}</span>
              <span><small>Alcanza</small>{f.dias == null ? '—' : f.dias <= 0 ? '0 días' : f.dias > 365 ? 'más de 1 año' : `${Math.round(f.dias)} días`}</span>
            </div>
            <div className="sk-pie">Desde el {fechaAR(f.desde)}{f.ajustes ? ` · ajustes +${num(f.ajustes)}` : ''}{f.mermas ? ` · mermas −${num(f.mermas)}` : ''}</div>
          </div>
        ))}
      </div>
      <p className="dz-muted sk-nota">Stock = dosificado + ajustes − mermas − ventas de Mercado Libre (etiquetas escaneadas) − ventas directas (Contabilium). Cada producto cuenta desde su primer dosificado. «Sin ventas»: no hay ventas con ese mismo SKU (revisá que el SKU de Dosificado sea igual al que se vende).{datos.sinDirecto ? ' No se pudieron leer las ventas directas: solo se descuenta Mercado Libre.' : ''}</p>
    </div>
  );
}
