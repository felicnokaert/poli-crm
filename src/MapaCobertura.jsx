import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MapPin, Share2 } from "lucide-react";
import { useConfirm } from "./ConfirmDialog";
import { buildMapClients, clientsToLocate, toMapClient } from "./map-clients-adapter.mjs";
import { nuevoCache, ubicarClientes } from "./georef.mjs";
import { OPCIONES_POR_DEFECTO, buildPublicSnapshot, generateShareToken, hashTokenHex } from "./map-share.mjs";
import { onlineConfigured, supabase } from "./online.js";
import { pendientesDeUbicacion } from "./client-location.mjs";
import { PendientesUbicacion } from "./PendientesUbicacion";

const CACHE_KEY = "poli-georef-cache-v1";

// El cache de Georef (localidad -> coordenadas) no es sensible (son nombres de
// localidades, no clientes) y evita volver a consultar en cada visita.
function leerCache() {
  try {
    const guardado = JSON.parse(localStorage.getItem(CACHE_KEY) || "null");
    if (guardado?.localidades && guardado?.provincias) return guardado;
  } catch {
    // sin cache: se rearma
  }
  return nuevoCache();
}

function guardarCache(cache) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
  } catch {
    // cuota llena o storage bloqueado: el mapa funciona igual
  }
}

const fechaCorta = (iso) => (iso ? new Date(iso).toLocaleDateString("es-AR") : "");

// Compartir el mapa con un link publico: se publica una "foto" sin CUIT, telefonos ni
// emails (ver map-share.mjs), con un link secreto que se puede revocar. Nada se publica
// hasta apretar "Publicar y crear link".
function CompartirMapa({ mapClients, userEmail }) {
  const confirm = useConfirm();
  const [opciones, setOpciones] = useState(OPCIONES_POR_DEFECTO);
  const [shares, setShares] = useState([]);
  const [mensaje, setMensaje] = useState("");
  const [esError, setEsError] = useState(false);
  const [linkNuevo, setLinkNuevo] = useState("");
  const [copiado, setCopiado] = useState(false);
  const [trabajando, setTrabajando] = useState(false);

  const cantidad = useMemo(
    () => (mapClients ? buildPublicSnapshot(mapClients, opciones).clientes.length : 0),
    [mapClients, opciones],
  );

  const cargarShares = useCallback(async () => {
    if (!onlineConfigured) return;
    const { data, error } = await supabase
      .from("map_shares")
      .select("id,label,options,client_count,created_at,revoked_at,created_by_email")
      .order("created_at", { ascending: false })
      .limit(20);
    if (error) {
      setEsError(true);
      setMensaje(/map_shares/.test(error.message || "") ? "Todavía no está creada la tabla map_shares en la base (falta aplicar la migración)." : `No se pudo leer los links: ${error.message}`);
      return;
    }
    setShares(data || []);
  }, []);

  useEffect(() => { cargarShares(); }, [cargarShares]);

  const cambiar = (clave) => (event) => setOpciones((actual) => ({ ...actual, [clave]: event.target.checked }));

  async function publicar() {
    if (!mapClients || !cantidad) return;
    setTrabajando(true);
    setMensaje("");
    setEsError(false);
    try {
      const token = generateShareToken();
      const snapshot = buildPublicSnapshot(mapClients, opciones);
      const { error } = await supabase.from("map_shares").insert({
        token_hash: await hashTokenHex(token),
        label: `Mapa del ${fechaCorta(new Date().toISOString())}`,
        options: opciones,
        snapshot,
        client_count: snapshot.clientes.length,
        created_by_email: userEmail || null,
      });
      if (error) throw error;
      setLinkNuevo(`${window.location.origin}/mapa?t=${token}`);
      setCopiado(false);
      await cargarShares();
    } catch (error) {
      setEsError(true);
      setMensaje(`No se pudo publicar: ${error.message || error}`);
    } finally {
      setTrabajando(false);
    }
  }

  async function copiar() {
    try {
      await navigator.clipboard.writeText(linkNuevo);
      setCopiado(true);
    } catch {
      setCopiado(false);
    }
  }

  async function dejarDeCompartir(share) {
    if (!(await confirm(`¿Dejar de compartir "${share.label}"? El link va a dejar de funcionar para todos, de inmediato.`, { danger: true, confirmLabel: "Dejar de compartir" }))) return;
    const { error } = await supabase.from("map_shares").update({ revoked_at: new Date().toISOString() }).eq("id", share.id);
    if (error) {
      setEsError(true);
      setMensaje(`No se pudo revocar: ${error.message}`);
      return;
    }
    await cargarShares();
  }

  // Eliminar saca la fila de la lista (y si el link seguía activo, también lo corta al instante).
  async function eliminar(share) {
    const activo = !share.revoked_at;
    const aviso = activo
      ? `¿Eliminar el link publicado el ${fechaCorta(share.created_at)}? Todavía está activo: va a dejar de funcionar para todos, de inmediato, y se borra de la lista.`
      : `¿Eliminar de la lista el link publicado el ${fechaCorta(share.created_at)}? Ya no funcionaba.`;
    if (!(await confirm(aviso, { danger: true, confirmLabel: "Eliminar" }))) return;
    const { error } = await supabase.from("map_shares").delete().eq("id", share.id);
    if (error) {
      setEsError(true);
      setMensaje(`No se pudo eliminar: ${error.message}`);
      return;
    }
    setMensaje("");
    await cargarShares();
  }

  // Limpia de una vez todos los que ya dejaron de compartirse (los activos no se tocan).
  async function eliminarInactivos() {
    const cantidad = shares.filter((share) => share.revoked_at).length;
    if (!cantidad) return;
    if (!(await confirm(`¿Eliminar de la lista los ${cantidad} links que ya dejaron de compartirse? Los que siguen activos no se tocan.`, { danger: true, confirmLabel: "Eliminar" }))) return;
    const { error } = await supabase.from("map_shares").delete().not("revoked_at", "is", null);
    if (error) {
      setEsError(true);
      setMensaje(`No se pudo eliminar: ${error.message}`);
      return;
    }
    setMensaje("");
    await cargarShares();
  }

  const inactivos = shares.filter((share) => share.revoked_at).length;

  return (
    <div className="mapa-share">
      <p className="sub">
        Crea un link que <b>cualquiera con el link puede ver</b>, sin entrar al CRM. Publica una foto de hoy: si después
        cambian los clientes, hay que publicar de nuevo. <b>Nunca incluye emails ni domicilios</b>, y solo entran
        clientes que compraron y tienen ubicación. El CUIT y el teléfono salen <b>solo si los tildás</b>.
      </p>
      <label className="check"><input type="checkbox" checked={opciones.nombres} onChange={cambiar("nombres")} /> Mostrar nombres de empresas</label>
      <label className="check"><input type="checkbox" checked={opciones.nombresPersonas} onChange={cambiar("nombresPersonas")} /> Mostrar también nombres de personas físicas (por defecto, ocultos)</label>
      <label className="check"><input type="checkbox" checked={opciones.cuit} onChange={cambiar("cuit")} /> Mostrar el CUIT</label>
      <label className="check"><input type="checkbox" checked={opciones.telefono} onChange={cambiar("telefono")} /> Mostrar el teléfono / celular (con link a WhatsApp)</label>
      {(opciones.cuit || opciones.telefono) && (
        <>
          <label className="check"><input type="checkbox" checked={opciones.datosPersonas} onChange={cambiar("datosPersonas")} /> Incluir también el de <b>personas físicas</b> (son datos personales)</label>
          <div className="system-message error" role="note">
            Cualquiera que tenga el link va a ver {[opciones.cuit && "el CUIT", opciones.telefono && "el teléfono"].filter(Boolean).join(" y ")} de
            {opciones.datosPersonas ? " todos los clientes publicados, empresas y personas" : " las empresas publicadas"}. Compartilo solo con quien corresponda;
            si lo reenvían, no hay forma de controlarlo (sí podés dejar de compartirlo después).
          </div>
        </>
      )}
      <label className="check"><input type="checkbox" checked={opciones.productos} onChange={cambiar("productos")} /> Mostrar productos, kilos y facturas</label>
      <label className="check"><input type="checkbox" checked={opciones.soloAplicadores} onChange={cambiar("soloAplicadores")} /> Publicar solo aplicadores</label>
      <div className="list-toolbar">
        <button type="button" className="primary" onClick={publicar} disabled={trabajando || !mapClients || !cantidad}>
          {trabajando ? "Publicando…" : `Publicar y crear link (${cantidad} clientes)`}
        </button>
      </div>
      {linkNuevo && (
        <div className="system-message" role="status">
          <p><b>Link creado.</b> Guardalo ahora: por seguridad no se puede volver a mostrar. Si lo perdés, publicá uno nuevo y dejá de compartir el viejo.</p>
          <input readOnly value={linkNuevo} onFocus={(event) => event.target.select()} style={{ width: "100%" }} />
          <button type="button" className="secondary" onClick={copiar}>{copiado ? "Copiado" : "Copiar link"}</button>
        </div>
      )}
      {mensaje && <div className={`system-message ${esError ? "error" : ""}`} role="status">{mensaje}</div>}
      {shares.length > 0 && (
        <>
          <table className="mapa-share-lista">
            <thead><tr><th>Publicado</th><th>Por</th><th>Clientes</th><th>Estado</th><th /></tr></thead>
            <tbody>
              {shares.map((share) => (
                <tr key={share.id}>
                  <td>{fechaCorta(share.created_at)}</td>
                  <td>{share.created_by_email || "—"}</td>
                  <td>{share.client_count}</td>
                  <td>{share.revoked_at ? `Dejó de compartirse el ${fechaCorta(share.revoked_at)}` : "Activo"}</td>
                  <td className="mapa-share-acciones">
                    {!share.revoked_at && <button type="button" className="danger-link" onClick={() => dejarDeCompartir(share)}>Dejar de compartir</button>}
                    <button type="button" className="danger-link" onClick={() => eliminar(share)}>Eliminar</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {inactivos > 1 && (
            <button type="button" className="secondary" onClick={eliminarInactivos}>
              Eliminar los {inactivos} que ya no funcionan
            </button>
          )}
        </>
      )}
    </div>
  );
}

// Mapa de cobertura dentro del CRM (sesión iniciada). El mapa vive en
// /mapa/ (estático, con su propia CSP); los clientes se calculan acá, con la
// sesión, y se le mandan por postMessage - nunca hay un archivo público con
// CUIT, teléfonos o emails. Ver public/mapa/app.js (esperarClientes).
// Los prospectos se ven con el mismo mapa: se convierten al formato de cliente del mapa.
function prospectsAsClients(prospects = []) {
  return prospects.map((item) => ({ id: item.id, company: item.company, email: item.email, phone: item.phone, address: item.address, province: item.province, city: item.city, family: item.family, prospectState: item.state }));
}

// Los prospectos que traen coordenadas exactas (de la búsqueda) las conservan en vez de usar el centro de su localidad.
function withOwnCoordinates(mapClients, prospects) {
  if (!prospects.length) return mapClients;
  const own = new Map(prospects.filter((item) => Number.isFinite(item.lat) && Number.isFinite(item.lon)).map((item) => [String(item.id), item]));
  return mapClients.map((item) => (own.has(item.doc) ? { ...item, lat: own.get(item.doc).lat, lon: own.get(item.doc).lon, precision: 'direccion', motivo_aprox: null } : item));
}

function MapaCoberturaBase({ clients: clientsProp, prospects, onSetClientType, onApplyLocations, userEmail, modo = "aplicadores" }) {
  const ventas = modo === "ventas";
  const prospectos = modo === "prospectos";
  // Cada pestaña muestra lo suyo: aplicadores, el resto de los clientes, o prospectos.
  const allClients = useMemo(() => (prospectos ? prospectsAsClients(prospects) : clientsProp), [prospectos, prospects, clientsProp]);
  const clients = useMemo(() => (prospectos ? allClients : (allClients || []).filter((item) => (toMapClient(item)?.tipo === "aplicador") === !ventas)), [prospectos, allClients, ventas]);
  const iframeRef = useRef(null);
  const [listo, setListo] = useState(false);
  const [estado, setEstado] = useState({ fase: "ubicando", detalle: "Ubicando clientes…" });
  const [mapClients, setMapClients] = useState(null);
  const [compartirAbierto, setCompartirAbierto] = useState(false);
  const [pendientesAbierto, setPendientesAbierto] = useState(false);

  const base = useMemo(() => buildMapClients(clients || []), [clients]);

  useEffect(() => {
    let activo = true;
    // Primero se manda lo que ya se sabe (zona por provincia/ciudad y los que ya estaban ubicados) y
    // después, cuando Georef termina, los pines precisos. Antes se esperaba a Georef: con muchos
    // aplicadores tardaba más de 20 s, el mapa se daba por vencido ("el CRM no envió los datos") y
    // la pestaña RAPYP quedaba sin cargar.
    setMapClients(withOwnCoordinates(buildMapClients(clients || []), prospectos ? prospects : []));
    (async () => {
      try {
        const cache = leerCache();
        const geo = await ubicarClientes(clientsToLocate(base), { cache });
        guardarCache(cache);
        if (!activo) return;
        const completos = withOwnCoordinates(buildMapClients(clients || [], geo), prospectos ? prospects : []);
        setMapClients(completos);
        setEstado({ fase: "ok", detalle: "" });
      } catch (error) {
        if (!activo) return;
        // Sin Georef igual mostramos el mapa por provincia (sin pines precisos).
        setMapClients(buildMapClients(clients || []));
        setEstado({ fase: "aviso", detalle: "No se pudieron ubicar las localidades en el mapa (sin internet o el servicio no respondió). Por ahora se ven solo las provincias." });
      }
    })();
    return () => { activo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base]);

  useEffect(() => {
    function alMensaje(event) {
      if (event.origin !== window.location.origin) return;
      if (event.source !== iframeRef.current?.contentWindow) return;
      if (event.data?.tipo === "mapa:listo") setListo(true);
      // El mapa avisa una correccion manual de tipo; se guarda en la ficha del cliente.
      if (event.data?.tipo === "mapa:tipo" && typeof event.data.doc === "string") {
        onSetClientType?.(event.data.doc, String(event.data.tipoCliente || ""), String(event.data.nota || ""));
      }
    }
    window.addEventListener("message", alMensaje);
    return () => window.removeEventListener("message", alMensaje);
  }, [onSetClientType]);

  useEffect(() => {
    if (!listo || !mapClients) return;
    iframeRef.current?.contentWindow?.postMessage(
      { tipo: "mapa:clientes", clientes: mapClients, fecha_export: new Date().toISOString().slice(0, 10) },
      window.location.origin,
    );
  }, [listo, mapClients]);

  const conPin = mapClients ? mapClients.filter((c) => c.lat != null).length : 0;
  const compradores = base.filter((c) => c.compro).length;
  const sinUbicar = useMemo(() => pendientesDeUbicacion(clients || []).length, [clients]);

  return (
    <div className="content-stack">
      <section className="panel">
        <div className="panel-head">
          <div>
            <span className="eyebrow">Solo para el equipo</span>
            <h2>{prospectos ? "Mapa de prospectos" : ventas ? "Mapa de ventas (sin aplicadores)" : "Mapa de aplicadores (RAPYP)"}</h2>
            <p>
              {base.length} clientes ({compradores} con compra) · {mapClients ? `${conPin} con ubicación` : "ubicando…"}
              {estado.detalle ? ` · ${estado.detalle}` : ""}
            </p>
          </div>
          <div className="panel-head-actions">
            {!prospectos && (
              <button type="button" className="secondary" onClick={() => setPendientesAbierto((abierto) => !abierto)}>
                Pendientes de ubicación ({sinUbicar})
              </button>
            )}
            {onlineConfigured && !ventas && !prospectos && (
              <button type="button" className="secondary" onClick={() => setCompartirAbierto((abierto) => !abierto)}>
                <Share2 size={15} /> Compartir mapa
              </button>
            )}
            <MapPin size={22} />
          </div>
        </div>
        {pendientesAbierto && <PendientesUbicacion clients={clients} onApplyLocations={onApplyLocations} />}
        {compartirAbierto && <CompartirMapa mapClients={mapClients} userEmail={userEmail} />}
        <iframe
          ref={iframeRef}
          title={prospectos ? "Mapa de prospectos" : ventas ? "Mapa de ventas" : "Mapa de cobertura de aplicadores"}
          src={prospectos ? "/mapa?modo=prospectos" : ventas ? "/mapa?modo=ventas" : "/mapa?modo=aplicadores"}
          className="mapa-cobertura-frame"
        />
      </section>
    </div>
  );
}

export const MapaCobertura = memo(MapaCoberturaBase);
