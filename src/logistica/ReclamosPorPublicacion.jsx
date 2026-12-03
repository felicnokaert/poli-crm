import React, { useEffect, useMemo, useState } from 'react';
import { supabase as crmDb } from '../online.js';
import { usePaged, Pager } from '../Pager.jsx';
import { nombreOperario } from './operarios.mjs';
import { diagnosticar, mesesDe, nombreCausa, nombreResponsable, porCausa, porPublicacion, porResponsable } from './reclamos-causas.mjs';
import './dosificado.css';
import './etiquetas.css';

/* 02/12 — Reporte «Por publicación (Gerencia)» de Pedidos con problemas, como componente propio para poder usarlo en
   Etiquetas → Reclamos y en la sección «Gerencia» del menú. Si no le pasan `filas`, lee solo los últimos 6 meses de
   ml_reclamos (la base decide quién los ve: puede_ver_reclamos). Si no le pasan `mes`, trae su propio selector de mes. */
const fecha = (v) => (v ? new Date(v).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', timeZone: 'America/Argentina/Buenos_Aires' }) : '');
const COLUMNAS = 'claim_id,cuenta,tipo,etapa,estado_ml,order_id,shipment_id,motivo_codigo,motivo_cliente,categoria,resumen,lineas,fecha,preparo,preparado_at,deposito,motivo_real,nota,estado';

export function ReclamosPorPublicacion({ filas: dadas, mes: mesDado }) {
  const [propias, setPropias] = useState(null);
  const [error, setError] = useState('');
  const [mesPropio, setMesPropio] = useState('');
  const filas = dadas ?? propias;
  const mes = mesDado ?? mesPropio;
  useEffect(() => {
    if (dadas) return undefined;
    let vivo = true;
    (async () => {
      if (!crmDb?.from) { setError('Necesita estar conectado.'); setPropias([]); return; }
      const desde = new Date(Date.now() - 185 * 86400000).toISOString();
      const { data, error: e } = await crmDb.from('ml_reclamos').select(COLUMNAS).gte('fecha', desde).order('fecha', { ascending: false }).limit(1500);
      if (!vivo) return;
      if (e) { setError(e.message || 'No se pudieron leer los reclamos.'); setPropias([]); return; }
      setPropias((data || []).map((r) => ({ ...r, preparo: r.preparo ? nombreOperario(r.preparo) : r.preparo })));
    })();
    return () => { vivo = false; };
  }, [dadas]);

  // 03/12 (Felipe: «no pueden tocar los filtros»): «De quién fue» y las causas ahora filtran la lista (un toque prende,
  // otro apaga). Cada fila de chips cuenta con el filtro de la otra.
  const [resp, setResp] = useState('');
  const [causa, setCausa] = useState('');
  const conDiag = useMemo(() => (filas || []).map((r) => ({ r, d: diagnosticar(r) })), [filas]);
  const solo = (fResp, fCausa) => conDiag.filter(({ d }) => (!fResp || d.responsable === fResp) && (!fCausa || d.causa === fCausa)).map(({ r }) => r);
  const filtradas = useMemo(() => solo(resp, causa), [conDiag, resp, causa]); // eslint-disable-line react-hooks/exhaustive-deps
  const publicaciones = useMemo(() => porPublicacion(filtradas, mes), [filtradas, mes]);
  const causas = useMemo(() => porCausa(solo(resp, ''), mes), [conDiag, resp, mes]); // eslint-disable-line react-hooks/exhaustive-deps
  const responsables = useMemo(() => porResponsable(solo('', causa), mes), [conDiag, causa, mes]); // eslint-disable-line react-hooks/exhaustive-deps
  const meses = useMemo(() => mesesDe(filas || []), [filas]);
  const pag = usePaged(publicaciones, 20, `${mes}|${resp}|${causa}`);

  if (filas === null) return <div className="dz-muted">Cargando…</div>;
  return (
    <div className="rec-wrap">
      {mesDado === undefined ? (
        <select className="dz-inp rec-mes" aria-label="Mes" value={mesPropio} onChange={(e) => setMesPropio(e.target.value)}>
          <option value="">Últimos 6 meses</option>
          {meses.map((m) => <option key={m} value={m}>{new Date(`${m}-15T12:00:00Z`).toLocaleDateString('es-AR', { month: 'long', year: 'numeric' })}</option>)}
        </select>
      ) : null}
      {error ? <div className="form-notice" role="alert">{error}</div> : null}
      {responsables.length ? <div className="dz-panel rec-causas" role="group" aria-label="Filtrar por de quién fue"><span className="dz-muted">De quién fue:</span>{responsables.map(([id, t, n]) => <button type="button" key={id} className={`rec-causa rec-filtro r-${id}${resp === id ? ' is-on' : ''}`} aria-pressed={resp === id} onClick={() => setResp(resp === id ? '' : id)}>{t} <b>{n}</b></button>)}</div> : null}
      {causas.length ? <div className="dz-panel rec-causas" role="group" aria-label="Filtrar por causa">{causas.map(([id, t, n]) => <button type="button" key={id} className={`rec-causa rec-filtro c-${id}${causa === id ? ' is-on' : ''}`} aria-pressed={causa === id} onClick={() => setCausa(causa === id ? '' : id)}>{t} <b>{n}</b></button>)}</div> : null}
      {resp || causa ? <div className="rec-filtro-activo small"><span className="dz-muted">Mostrando {publicaciones.length} {publicaciones.length === 1 ? 'publicación' : 'publicaciones'}{resp ? ` · ${nombreResponsable(resp)}` : ''}{causa ? ` · ${nombreCausa(causa)}` : ''}</span><button type="button" className="ghost small" onClick={() => { setResp(''); setCausa(''); }}>Quitar filtros</button></div> : null}
      {!publicaciones.length ? <div className="dz-card dz-muted">No hay problemas en ese período.</div> : pag.rows.map((g) => (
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
                <div className="dz-muted">{d.confirmada ? 'Causa' : 'Probable'}: {nombreCausa(d.causa)} · {nombreResponsable(d.responsable)}{d.porque ? ` · ${d.porque}` : ''}{r.nota ? ` · Nota: ${r.nota}` : ''}</div>
              </div>
            ))}
          </details>
        </div>
      ))}
      <Pager paged={pag} label="publicaciones" />
    </div>
  );
}

export default ReclamosPorPublicacion;
