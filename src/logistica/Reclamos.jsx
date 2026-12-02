import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase as crmDb } from '../online.js';
import { adminFetch } from '../admin-api.mjs';
import { usePaged, Pager } from '../Pager.jsx';
import { getPersona } from './identidad.js';
import { diagnosticar, mesesDe, nombreCausa, porCausa, porPublicacion } from './reclamos-causas.mjs';
import { CATEGORIAS, ESTADOS, MOTIVOS_REALES, cambioInterno, filtrarReclamos, preparadoresDeReclamos, resumenReclamos, textoParaComercial } from './reclamos.mjs';

/* «Pedidos con problemas» (02/12, Felipe vía orquestador): reclamos de Mercado Libre de las 6 cuentas, vinculados con el
   pedido, el envío y quién escaneó (preparó) la etiqueta. Diego / administradores investigan con el comercial y anotan el
   motivo real, una nota y el estado. Solo lectura en Mercado Libre: no se contesta nada desde acá. */

const fecha = (v) => (v ? new Date(v).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', timeZone: 'America/Argentina/Buenos_Aires' }) : '');
const hhmm = (v) => (v ? new Date(v).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Argentina/Buenos_Aires' }) : '');
const COLUMNAS = 'claim_id,cuenta,tipo,etapa,estado_ml,order_id,shipment_id,motivo_codigo,motivo_cliente,categoria,resumen,lineas,fecha,preparo,preparado_at,deposito,motivo_real,nota,estado,revisado_por,revisado_at,synced_at';

export default function Reclamos({ avisar = () => {} }) {
  const [filas, setFilas] = useState(null);
  const [error, setError] = useState('');
  const [actualizando, setActualizando] = useState(false);
  const [filtro, setFiltro] = useState({ vista: 'preparacion', estado: '', q: '', preparo: '' });
  const [abierto, setAbierto] = useState('');
  const [cargando, setCargando] = useState(false);
  const [manual, setManual] = useState({ envio: '', que: '' });
  const [enviandoManual, setEnviandoManual] = useState(false);
  // 02/12 (Gerencia): «Casos» o «Por publicación», y el mes
  const [modo, setModo] = useState('casos');
  const [mes, setMes] = useState('');

  const cargar = useCallback(async () => {
    if (!crmDb?.from) { setError('Reclamos necesita estar conectado.'); setFilas([]); return; }
    const desde = new Date(Date.now() - 185 * 86400000).toISOString();
    const { data, error: e } = await crmDb.from('ml_reclamos').select(COLUMNAS).gte('fecha', desde).order('fecha', { ascending: false }).limit(1500);
    if (e) { setError(/ml_reclamos|schema cache|does not exist/i.test(e.message || '') ? 'Falta crear la tabla de reclamos en la base (lo aprueba Felipe).' : e.message); setFilas([]); return; }
    setError(''); setFilas(data || []);
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  const actualizar = async () => {
    setActualizando(true);
    try {
      const r = await adminFetch({ action: 'ml-reclamos', op: 'sync' });
      const body = await r.json().catch(() => ({}));
      // 02/12: después, los mensajes de post-venta (quejas sin reclamo de ML)
      const m = r.ok ? await adminFetch({ action: 'ml-reclamos', op: 'mensajes' }).then((x) => x.json()).catch(() => null) : null;
      if (!r.ok) avisar(body.error || `No se pudo actualizar (${r.status}).`, true);
      else avisar(`Listo: ${body.reclamos} reclamos${body.nuevos ? ` (${body.nuevos} nuevos)` : ''}${m?.ok ? ` · ${m.mirados} conversaciones miradas${m.casos ? `, ${m.casos} quejas nuevas` : ''}` : ''}.${body.errores?.length ? ` Avisos: ${body.errores.slice(0, 2).join(' · ')}` : ''}`);
      await cargar();
    } catch { avisar('Sin conexión: probá de nuevo.', true); }
    setActualizando(false);
  };

  // 02/12 (envío 48683186551: el cliente escribió «no es lo que pedí» por mensajes, sin abrir reclamo): un problema se carga
  // a mano por número de envío; el servidor completa cuenta, pedido, productos, mensaje del cliente y quién lo preparó.
  const cargarManual = async (ev) => {
    ev.preventDefault();
    setEnviandoManual(true);
    try {
      const r = await adminFetch({ action: 'ml-reclamos', op: 'manual', envio: manual.envio, que_paso: manual.que });
      const body = await r.json().catch(() => ({}));
      if (!r.ok || !body.ok) avisar(body.error || `No se pudo cargar (${r.status}).`, true);
      else {
        avisar(body.reclamo_ml ? 'Ese envío SÍ tiene reclamo de Mercado Libre: quedó cargado con el reclamo.' : `Cargado${body.con_mensaje ? ', con el mensaje del cliente' : ''}.`);
        setManual({ envio: '', que: '' }); setCargando(false);
        setFiltro((f) => ({ ...f, estado: '', q: String(manual.envio).replace(/\D/g, '') }));
        await cargar();
      }
    } catch { avisar('Sin conexión: probá de nuevo.', true); }
    setEnviandoManual(false);
  };

  const guardar = async (r, cambios) => {
    const valores = cambioInterno(cambios, getPersona() || '');
    const antes = filas;
    setFilas((fs) => fs.map((f) => (f.claim_id === r.claim_id ? { ...f, ...valores } : f)));
    const { error: e } = await crmDb.from('ml_reclamos').update(valores).eq('claim_id', r.claim_id);
    if (e) { setFilas(antes); avisar(/row-level|permission|policy/i.test(e.message || '') ? 'No se guardó: solo administradores y el Jefe de depósito.' : `No se guardó: ${e.message}`, true); return false; }
    avisar('Guardado.'); return true;
  };

  const delMes = useMemo(() => (mes ? (filas || []).filter((r) => String(r.fecha || '').slice(0, 7) === mes) : (filas || [])), [filas, mes]);
  const lista = useMemo(() => filtrarReclamos(delMes, filtro), [delMes, filtro]);
  const meses = useMemo(() => mesesDe(filas || []), [filas]);
  const publicaciones = useMemo(() => porPublicacion(filas || [], mes), [filas, mes]);
  const causas = useMemo(() => porCausa(filas || [], mes), [filas, mes]);
  const res = useMemo(() => resumenReclamos(filas || []), [filas]);
  const quienes = useMemo(() => preparadoresDeReclamos(filas || []), [filas]);
  const paged = usePaged(lista, 20, JSON.stringify(filtro) + mes);
  const pagPub = usePaged(publicaciones, 20, mes + modo);
  const ultima = (filas || []).reduce((m, f) => (f.synced_at && f.synced_at > m ? f.synced_at : m), '');

  return (
    <div className="dz-wrap etq-pad0 rec-wrap">
      <div className="dz-panel rec-head">
        <div className="rec-head-fila">
          <div>
            <b>Pedidos con problemas</b>
            <div className="dz-muted">Reclamos y quejas por mensajes de Mercado Libre (6 cuentas), con quién preparó el envío y la causa probable. {ultima ? `Actualizado el ${fecha(ultima)} a las ${hhmm(ultima)}` : ''}</div>
          </div>
          <div className="rec-head-acc">
            <button type="button" className="dz-btn dz-secondary rec-act" onClick={() => setCargando(!cargando)} aria-expanded={cargando}>＋ Cargar un problema</button>
            <button type="button" className="dz-btn dz-secondary rec-act" disabled={actualizando} onClick={actualizar} aria-label="Actualizar reclamos" title="Traer los reclamos de Mercado Libre">{actualizando ? 'Actualizando…' : '↻ Actualizar'}</button>
          </div>
        </div>
        {cargando ? (
          <form className="rec-manual" onSubmit={cargarManual}>
            <div className="dz-muted">Para un problema SIN reclamo de Mercado Libre (lo avisó un comercial o el cliente escribió por mensajes). Con el número de envío se completa solo la cuenta, el pedido, los productos, el mensaje del cliente y quién lo preparó.</div>
            <label className="dz-label">Número de envío (el de la etiqueta)
              <input className="dz-inp" inputMode="numeric" autoComplete="off" required value={manual.envio} onChange={(e) => setManual({ ...manual, envio: e.target.value })} placeholder="Ej.: 48683186551" />
            </label>
            <label className="dz-label">Qué pasó
              <input className="dz-inp" maxLength={200} value={manual.que} onChange={(e) => setManual({ ...manual, que: e.target.value })} placeholder="Ej.: le llegó otro kit (con pistola en vez de espumas)" />
            </label>
            <div className="rec-acc">
              <button type="submit" className="dz-btn dz-primary" disabled={enviandoManual || manual.envio.replace(/\D/g, '').length < 8}>{enviandoManual ? 'Buscando…' : 'Cargar'}</button>
              <button type="button" className="dz-btn dz-secondary" onClick={() => setCargando(false)}>Cancelar</button>
            </div>
          </form>
        ) : null}
        {error ? <div className="form-notice" role="alert">{error}</div> : null}
        <div className="rec-filtros">
          <div className="segmented" role="group" aria-label="Cómo ver">
            {[['casos', 'Casos'], ['publicaciones', 'Por publicación (Gerencia)']].map(([id, t]) => <button type="button" key={id} aria-pressed={modo === id} className={modo === id ? 'selected' : ''} onClick={() => setModo(id)}>{t}</button>)}
          </div>
          <select className="dz-inp" aria-label="Mes" value={mes} onChange={(e) => setMes(e.target.value)}>
            <option value="">Últimos 6 meses</option>
            {meses.map((m) => <option key={m} value={m}>{new Date(`${m}-15T12:00:00Z`).toLocaleDateString('es-AR', { month: 'long', year: 'numeric' })}</option>)}
          </select>
        </div>
        {modo === 'casos' && filas && filas.length ? (
          <div className="rec-resumen">
            <span><b>{res.preparacion}</b> posibles errores de preparación</span>
            <span><b>{res.sinRevisar}</b> sin revisar</span>
            {res.sinEscaneo ? <span><b>{res.sinEscaneo}</b> sin escaneo (no sabemos quién lo preparó)</span> : null}
            {res.porQuien.length ? <span className="rec-quien">Por quién: {res.porQuien.map(([q, n]) => `${q} ${n}`).join(' · ')}</span> : null}
            {res.porMotivo.length ? <span className="rec-quien">Motivo real: {res.porMotivo.map(([q, n]) => `${q} ${n}`).join(' · ')}</span> : null}
          </div>
        ) : null}
        {modo === 'casos' ? <div className="rec-filtros">
          <div className="segmented" role="group" aria-label="Qué reclamos">
            {[['preparacion', 'De preparación'], ['todos', 'Todos']].map(([id, t]) => <button type="button" key={id} aria-pressed={filtro.vista === id} className={filtro.vista === id ? 'selected' : ''} onClick={() => setFiltro({ ...filtro, vista: id })}>{t}</button>)}
          </div>
          <select className="dz-inp" aria-label="Estado" value={filtro.estado} onChange={(e) => setFiltro({ ...filtro, estado: e.target.value })}>
            <option value="">Todos los estados</option>
            {ESTADOS.map(([id, t]) => <option key={id} value={id}>{t}</option>)}
          </select>
          <select className="dz-inp" aria-label="Quién preparó" value={filtro.preparo} onChange={(e) => setFiltro({ ...filtro, preparo: e.target.value })}>
            <option value="">Todos los preparadores</option>
            {quienes.map((q) => <option key={q} value={q}>{q}</option>)}
            <option value="-">Sin escaneo</option>
          </select>
          <input className="dz-inp" type="search" aria-label="Buscar reclamo" placeholder="Buscar envío, pedido, SKU, producto" value={filtro.q} onChange={(e) => setFiltro({ ...filtro, q: e.target.value })} />
        </div> : null}
      </div>
      {modo === 'publicaciones' ? (
        <>
          {causas.length ? <div className="dz-panel rec-causas" aria-label="Por causa">{causas.map(([id, t, n]) => <span key={id} className={`rec-causa c-${id}`}>{t} <b>{n}</b></span>)}</div> : null}
          {!publicaciones.length ? <div className="dz-card dz-muted">No hay problemas en ese período.</div> : pagPub.rows.map((g) => (
            <div key={g.item_id || g.sku || g.titulo} className="dz-card rec-pub">
              <div className="rec-top">
                <span className="rec-cuenta">{g.cuenta}</span>
                {g.item_id ? <a className="dz-muted" href={`https://articulo.mercadolibre.com.ar/${g.item_id.replace(/^MLA/, 'MLA-')}`} target="_blank" rel="noopener noreferrer">{g.item_id} ↗</a> : null}
                <span className="rec-estado">{g.total} {g.total === 1 ? 'problema' : 'problemas'}</span>
              </div>
              <div className="rec-motivo"><b>{g.titulo || 'Sin título'}</b>{g.sku ? <span className="dz-muted"> · {g.sku}</span> : null}</div>
              <div className="rec-causas-fila">{Object.entries(g.causas).sort((a, b) => b[1] - a[1]).map(([c, n]) => <span key={c} className={`rec-causa c-${c}`}>{nombreCausa(c)} {n}</span>)}</div>
              {g.accion ? <div className="rec-hacer"><b>Qué hacer:</b> {g.accion}</div> : null}
              <details className="rec-casos">
                <summary>Ver {g.casos.length === 1 ? 'el caso' : `los ${g.casos.length} casos`} (escaneo + reclamo)</summary>
                {g.casos.map(({ r, d, escaneo: e }) => (
                  <div key={r.claim_id} className="rec-caso">
                    <div className="rec-escaneo" title="La misma fila que «Etiquetas escaneadas» del archivo en vivo">
                      {e.escaneo ? `${e.fecha} ${e.hora}` : 'Sin escaneo'} · envío {e.envio || '—'}{e.escaneo ? ` · ${e.escaneo}` : ''}{e.deposito ? ` · ${e.deposito}` : ''} · {e.empresa} · {e.sku || 'sin SKU'} · {e.cant} · {e.estado}
                    </div>
                    <div><b>{r.tipo === 'mensaje' ? 'Mensaje' : r.tipo === 'manual' ? 'Cargado a mano' : `Reclamo ${r.claim_id}`}</b> ({fecha(r.fecha)}): {r.motivo_cliente}{r.resumen ? <span className="dz-muted"> — {r.resumen}</span> : null}</div>
                    <div className="dz-muted">{d.confirmada ? 'Causa' : 'Probable'}: {nombreCausa(d.causa)}{d.porque ? ` · ${d.porque}` : ''}{r.nota ? ` · Nota: ${r.nota}` : ''}</div>
                  </div>
                ))}
              </details>
            </div>
          ))}
          <Pager paged={pagPub} label="publicaciones" />
        </>
      ) : null}
      {modo !== 'casos' ? null : filas === null ? <div className="dz-muted">Cargando…</div>
        : !lista.length ? <div className="dz-card dz-muted">{filas.length ? 'No hay reclamos con ese filtro.' : 'Todavía no hay reclamos guardados. Tocá «↻ Actualizar».'}</div>
          : paged.rows.map((r) => <Reclamo key={r.claim_id} r={r} abierto={abierto === r.claim_id} abrir={() => setAbierto(abierto === r.claim_id ? '' : r.claim_id)} guardar={guardar} avisar={avisar} />)}
      {modo === 'casos' ? <Pager paged={paged} label="reclamos" /> : null}
    </div>
  );
}

function Reclamo({ r, abierto, abrir, guardar, avisar }) {
  const diag = diagnosticar(r);
  const inicial = () => ({ motivo_real: r.motivo_real || (diag.causa !== 'otro' ? diag.causa : ''), nota: r.nota || '', estado: r.estado || 'nuevo' });
  const [form, setForm] = useState(inicial);
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => { setForm(inicial()); }, [r.motivo_real, r.nota, r.estado]);
  const estadoTxt = (ESTADOS.find(([id]) => id === (r.estado || 'nuevo')) || ESTADOS[0])[1];
  const copiar = async () => {
    try { await navigator.clipboard.writeText(textoParaComercial(r)); avisar('Copiado: pegalo en el chat del comercial.'); } catch { avisar('No se pudo copiar.', true); }
  };
  return (
    <div className={`dz-card rec-card ${r.estado || 'nuevo'}`}>
      <div className="rec-top">
        <span className="rec-cuenta">{r.cuenta}</span>
        <span className="dz-muted">{fecha(r.fecha)} · {r.tipo === 'manual' ? 'cargado a mano (sin reclamo de ML)' : r.tipo === 'mensaje' ? 'detectado en los mensajes (sin reclamo de ML)' : `reclamo ${r.claim_id}`}{r.estado_ml === 'closed' ? ' · cerrado en ML' : ''}</span>
        <span className={`rec-estado ${r.estado || 'nuevo'}`}>{estadoTxt}</span>
      </div>
      <div className="rec-motivo"><b>{r.motivo_cliente || 'Sin motivo'}</b>{r.categoria && r.categoria !== 'preparacion' ? <span className="dz-muted"> · {CATEGORIAS[r.categoria] || r.categoria}</span> : null}</div>
      {r.resumen ? <div className="rec-resumen-ml">{r.resumen}</div> : null}
      <div className="rec-prods">
        {(r.lineas || []).map((l, i) => (
          <div key={i}><b>{l.qty} × {l.sku || 'sin SKU'}</b> {l.titulo}{l.variacion ? <span className="rec-var"> · elegido: <b>{l.variacion}</b></span> : null}</div>
        ))}
      </div>
      <div className="rec-prep">
        {r.preparo
          ? <>Preparó: <b>{r.preparo}</b> · {fecha(r.preparado_at)} {hhmm(r.preparado_at)}{r.deposito ? ` · ${r.deposito}` : ''}</>
          : <span className="dz-muted">Sin escaneo de la etiqueta: no sabemos quién lo preparó.</span>}
        <span className="dz-muted"> · envío {r.shipment_id || '—'} · pedido {r.order_id || '—'}</span>
      </div>
      {diag.causa !== 'otro' ? (
        <div className={`rec-diag c-${diag.causa}`}>
          <span className={`rec-causa c-${diag.causa}`}>{diag.confirmada ? '' : 'Probable: '}{nombreCausa(diag.causa)}</span>
          {diag.porque ? <span> {diag.porque}</span> : null}
          {diag.queHacer ? <div className="rec-hacer"><b>Qué hacer:</b> {diag.queHacer}</div> : null}
        </div>
      ) : null}
      {r.motivo_real || r.nota ? <div className="rec-interno">{r.motivo_real ? <b>{nombreCausa(r.motivo_real)} (confirmado)</b> : null}{r.nota ? ` — ${r.nota}` : ''}{r.revisado_por ? <span className="dz-muted"> ({r.revisado_por}, {fecha(r.revisado_at)})</span> : null}</div> : null}
      <div className="rec-acc">
        <button type="button" className="dz-btn dz-secondary dz-sm" onClick={abrir} aria-expanded={abierto}>{abierto ? 'Cerrar' : 'Revisar'}</button>
        <button type="button" className="dz-btn dz-secondary dz-sm" onClick={copiar}>Copiar para el comercial</button>
      </div>
      {abierto ? (
        <div className="rec-form">
          <label className="dz-label">Causa (confirmá o corregí la sugerida)
            <select className="dz-inp" value={form.motivo_real} onChange={(e) => setForm({ ...form, motivo_real: e.target.value })}>
              <option value="">— Sin definir —</option>
              {MOTIVOS_REALES.map(([id, t]) => <option key={id} value={id}>{t}</option>)}
            </select>
          </label>
          <label className="dz-label">Nota (qué pasó, qué dijo el comercial)
            <textarea className="dz-inp" rows={3} maxLength={1000} value={form.nota} onChange={(e) => setForm({ ...form, nota: e.target.value })} />
          </label>
          <div className="segmented" role="group" aria-label="Estado interno">
            {ESTADOS.map(([id, t]) => <button type="button" key={id} aria-pressed={form.estado === id} className={form.estado === id ? 'selected' : ''} onClick={() => setForm({ ...form, estado: id })}>{t}</button>)}
          </div>
          <button type="button" className="dz-btn dz-primary" disabled={ocupado} onClick={async () => { setOcupado(true); const ok = await guardar(r, form); setOcupado(false); if (ok) abrir(); }}>{ocupado ? 'Guardando…' : 'Guardar'}</button>
        </div>
      ) : null}
    </div>
  );
}
