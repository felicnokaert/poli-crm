// 03/12 (Diego): «Zonas del depósito». Por depósito: letra/código, nombre, qué va ahí, color, orden, pasillos y niveles.
// Agregar, renombrar (se actualizan los SKU y familias que la usan) y desactivar sin perder lo asignado. La editan
// administradores y Jefe de depósito (la base lo controla con puede_editar_deposito_layout); el resto la ve.
import { useEffect, useMemo, useState } from "react";
import { useConfirm } from "../ConfirmDialog.jsx";
import { cartelesDe, htmlCarteles } from "./carteles-zonas.mjs";
import { DEPOSITOS_ZONAS, codigoZona, normalizarZonas, renombrarEnUbicaciones, renombres, usosDeZona, validarZonas, zonaNueva, zonasDe } from "./zonas-deposito.mjs";

let ids = 0;
const conId = (lista) => lista.map((z) => ({ ...z, _id: `z${(ids += 1)}` }));
const pasillosTexto = (z) => (z.pasillos || []).join(", ");
const leerPasillos = (t) => [...new Set(String(t || "").split(/[,;\s]+/).map((p) => p.trim().replace(/-/g, "")).filter(Boolean))].slice(0, 60);

export function ZonasDeposito({ zonas, ubic = null, puedeEditar = false, quien = "", depInicial = "vd", onDep = null }) {
  const confirmar = useConfirm();
  const [dep, setDep] = useState(depInicial);
  useEffect(() => { setDep(depInicial); }, [depInicial]);
  const guardadas = useMemo(() => zonasDe(zonas.config || {}, dep), [zonas.config, dep]);
  const [lista, setLista] = useState(() => conId(guardadas));
  const [base, setBase] = useState(lista);
  const [textos, setTextos] = useState({});
  const [aviso, setAviso] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [zonaCartel, setZonaCartel] = useState("");
  useEffect(() => { const l = conId(guardadas); setLista(l); setBase(l); setTextos({}); }, [guardadas]);
  const cambiado = JSON.stringify(normalizarZonas(lista)) !== JSON.stringify(normalizarZonas(base));
  const valor = ubic?.valor || {};
  // los productos se cuentan con la letra GUARDADA (al escribir una nueva no «desaparecen» hasta guardar)
  const codigoGuardado = (z) => base.find((b) => b._id === z._id)?.codigo || z.codigo;
  const cambiar = (id, cambio) => setLista((l) => l.map((z) => (z._id === id ? { ...z, ...cambio } : z)));
  const mover = (i, d) => setLista((l) => {
    const j = i + d;
    if (j < 0 || j >= l.length) return l;
    const n = [...l];
    [n[i], n[j]] = [n[j], n[i]];
    return n.map((z, k) => ({ ...z, orden: k + 1 }));
  });

  async function guardar() {
    setAviso("");
    const lista2 = lista.map((z, k) => ({ ...z, codigo: codigoZona(z.codigo), orden: k + 1, pasillos: textos[z._id] != null ? leerPasillos(textos[z._id]) : z.pasillos }));
    const error = validarZonas(lista2);
    if (error) { setAviso(error); return; }
    const cambios = renombres(base, lista2);
    // Renombrar: los SKU y familias de ESTE depósito pasan a la letra nueva (cada depósito tiene su ubicación).
    const conUso = cambios.map((c) => ({ ...c, ...usosDeZona(valor, c.viejo, dep) })).filter((c) => c.skus + c.familias > 0);
    if (conUso.length) {
      if (!ubic?.puedeEditar) { setAviso("Para renombrar una zona que ya tiene productos hace falta ser administrador de Logística (así se actualizan los productos)."); return; }
      const texto = conUso.map((c) => `«${c.viejo}» → «${c.nuevo}»: se pasan ${c.skus} producto${c.skus === 1 ? "" : "s"}${c.familias ? ` y ${c.familias} familia${c.familias === 1 ? "" : "s"}` : ""}.`).join("\n");
      if (!(await confirmar({ title: "Renombrar zonas", message: texto, confirmLabel: "Renombrar y guardar" }))) return;
      setGuardando(true);
      const msg = await ubic.reemplazar((v) => conUso.reduce((acc, c) => renombrarEnUbicaciones(acc, c.viejo, c.nuevo, dep), v));
      if (msg) { setAviso(msg); setGuardando(false); return; }
    }
    setGuardando(true);
    const msg = await zonas.guardar(dep, lista2, quien);
    setGuardando(false);
    setAviso(msg || "Listo: zonas guardadas.");
  }

  // 03/12 (Felipe): carteles para los racks (lo GUARDADO; si hay cambios sin guardar, primero guardar)
  function imprimirCarteles() {
    const carteles = cartelesDe(guardadas, { soloZona: zonaCartel });
    if (!carteles.length) { setAviso("No hay zonas activas para imprimir."); return; }
    const win = window.open("", "_blank");
    if (!win) { setAviso("El navegador bloqueó la ventana: permití ventanas emergentes para imprimir."); return; }
    const nombreDep = (DEPOSITOS_ZONAS.find(([d]) => d === dep) || [dep, dep])[1];
    win.document.write(htmlCarteles({ deposito: nombreDep, carteles, logo: `${window.location.origin}/poliplast-logo.png` }));
    win.document.close();
  }

  async function quitar(z) {
    const u = usosDeZona(valor, codigoGuardado(z), dep);
    if (u.skus + u.familias > 0) { cambiar(z._id, { activa: false }); setAviso(`«${z.codigo}» tiene productos asignados: se desactiva (no se borra) para no perderlos.`); return; }
    if (!(await confirmar({ title: "Quitar zona", message: `¿Quitar la zona «${z.codigo || "nueva"}» de la lista? (Todavía no tiene productos.)`, confirmLabel: "Quitar", danger: true }))) return;
    setLista((l) => l.filter((x) => x._id !== z._id));
  }

  return (
    <div className="zonas-dep">
      <div className="segmented" role="tablist" aria-label="Depósito de las zonas">
        {DEPOSITOS_ZONAS.map(([id, nombre]) => <button key={id} type="button" role="tab" aria-selected={dep === id} className={dep === id ? "selected" : ""} onClick={() => { setDep(id); setAviso(""); onDep?.(id); }}>{nombre}</button>)}
      </div>
      {zonas.aviso ? <p className="form-notice small">{zonas.aviso}</p> : null}
      {!lista.length ? <p className="muted small">Todavía no hay zonas cargadas en {DEPOSITOS_ZONAS.find(([id]) => id === dep)?.[1]}.{puedeEditar ? " Agregá la primera." : ""}</p> : null}
      <div className="zonas-lista">
        {lista.map((z, i) => {
          const u = usosDeZona(valor, codigoGuardado(z), dep);
          const uso = [u.skus ? `${u.skus} producto${u.skus === 1 ? "" : "s"}` : "", u.familias ? `${u.familias} familia${u.familias === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · ") || "sin productos";
          if (!puedeEditar) {
            return (
              <div key={z._id} className={`zona-card${z.activa ? "" : " inactiva"}`} style={{ "--zona-color": z.color }}>
                <div className="zona-cab"><span className="zona-letra">{z.codigo}</span><strong>{z.nombre || `Zona ${z.codigo}`}</strong>{z.activa ? null : <span className="muted small">desactivada</span>}</div>
                {z.descripcion ? <p className="small">{z.descripcion}</p> : null}
                <p className="muted small">Pasillos {pasillosTexto(z) || "—"}{z.niveles ? ` · ${z.niveles} niveles (ej. ${z.codigo}-${z.pasillos[0] || 1}-1)` : ""} · {uso}</p>
              </div>
            );
          }
          return (
            <div key={z._id} className={`zona-card${z.activa ? "" : " inactiva"}`} style={{ "--zona-color": z.color }}>
              <div className="zona-cab">
                <input type="color" value={z.color} onChange={(e) => cambiar(z._id, { color: e.target.value })} aria-label={`Color de la zona ${z.codigo}`} className="zona-color" />
                <input value={z.codigo} onChange={(e) => { const codigo = codigoZona(e.target.value); cambiar(z._id, { codigo, ...(!z.nombre || z.nombre === `Zona ${z.codigo}` ? { nombre: codigo ? `Zona ${codigo}` : "" } : {}) }); }} aria-label="Letra o código" placeholder="A" className="zona-codigo" maxLength={6} />
                <input value={z.nombre} onChange={(e) => cambiar(z._id, { nombre: e.target.value })} aria-label={`Nombre de la zona ${z.codigo}`} placeholder="Nombre" className="zona-nombre" maxLength={40} />
                <span className="zona-orden">
                  <button type="button" className="ghost" onClick={() => mover(i, -1)} disabled={!i} aria-label={`Subir la zona ${z.codigo}`}>↑</button>
                  <button type="button" className="ghost" onClick={() => mover(i, 1)} disabled={i === lista.length - 1} aria-label={`Bajar la zona ${z.codigo}`}>↓</button>
                </span>
              </div>
              <label className="zona-campo">Qué va ahí<input value={z.descripcion} onChange={(e) => cambiar(z._id, { descripcion: e.target.value })} placeholder="Ej.: químicos en tambor" maxLength={200} /></label>
              <div className="zona-fila">
                <label className="zona-campo">Pasillos<input value={textos[z._id] ?? pasillosTexto(z)} onChange={(e) => setTextos((t) => ({ ...t, [z._id]: e.target.value }))} onBlur={() => { if (textos[z._id] != null) { cambiar(z._id, { pasillos: leerPasillos(textos[z._id]) }); setTextos(({ [z._id]: _q, ...r }) => r); } }} placeholder="1, 2, 3, 4, 5" inputMode="numeric" /></label>
                <label className="zona-campo zona-niveles">Niveles<input type="number" min={0} max={12} value={z.niveles || 0} onChange={(e) => cambiar(z._id, { niveles: Math.max(0, Math.min(12, Number(e.target.value) || 0)) })} /></label>
              </div>
              <div className="zona-pie">
                <span className="muted small">{uso}{z.niveles ? ` · ej. ${z.codigo}-${z.pasillos[0] || 1}-1` : ""}</span>
                <label className="zona-activa"><input type="checkbox" checked={z.activa} onChange={(e) => cambiar(z._id, { activa: e.target.checked })} /> Activa</label>
                <button type="button" className="ghost" onClick={() => quitar(z)}>{u.skus + u.familias ? "Desactivar" : "Quitar"}</button>
              </div>
            </div>
          );
        })}
      </div>
      {puedeEditar ? (
        <div className="zonas-acciones">
          <button type="button" className="secondary" onClick={() => setLista((l) => [...l, { ...zonaNueva(l), _id: `z${(ids += 1)}` }])}>+ Agregar zona</button>
          {cambiado || Object.keys(textos).length ? <>
            <button type="button" className="primary" onClick={guardar} disabled={guardando}>{guardando ? "Guardando…" : "Guardar zonas"}</button>
            <button type="button" className="ghost" onClick={() => { setLista(base); setTextos({}); setAviso(""); }}>Descartar</button>
          </> : null}
        </div>
      ) : null}
      {guardadas.some((z) => z.activa) ? (
        <div className="zonas-carteles">
          <select value={zonaCartel} onChange={(e) => setZonaCartel(e.target.value)} aria-label="Carteles de qué zona">
            <option value="">Todas las zonas</option>
            {guardadas.filter((z) => z.activa).map((z) => <option key={z.codigo} value={z.codigo}>{z.nombre || `Zona ${z.codigo}`}</option>)}
          </select>
          <button type="button" className="secondary" onClick={imprimirCarteles} disabled={cambiado}>🖨️ Carteles para los racks ({cartelesDe(guardadas, { soloZona: zonaCartel }).length})</button>
          {cambiado ? <span className="muted small">Guardá las zonas antes de imprimir.</span> : <span className="muted small">Uno por zona y uno por pasillo, A4 apaisado.</span>}
        </div>
      ) : null}
      {aviso ? <p className="form-notice small" role="status">{aviso}</p> : null}
      <p className="muted small">Desactivar no borra: lo que ya tiene esa zona la conserva. La zona se elige de esta lista en Clasificar, en Etiquetas y en el Depósito 3D.</p>
    </div>
  );
}
