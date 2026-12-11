import { useEffect, useMemo, useState } from "react";
import { CalendarPlus, Calculator, Copy, MessageCircle, Plus, Printer, Trash2, X } from "lucide-react";
import ClientJobs from "./ClientJobs.jsx";
import { jobLines, turnoFromObra } from "./mostrador-turnos.mjs";
import QtyInput from "./QtyInput.jsx";
import { loadDollar } from "./product-hub-data.js";
import { loadSkuRows } from "./quote-catalog.js";
import { MODES, ars, usd } from "./quote-model.mjs";
import { STATUSES, quoteNumber, quoteRow, saveQuote, setQuoteStatus } from "./quote-store.js";
import { quoteContact, quoteWhatsappLink } from "./quote-send.mjs";
import { COMPANIES, POINTS_OF_SALE } from "./billing-view.mjs";
import { onlineStore, loadCosts } from "./produccion-data.js";
import { DEFAULT_CONFIG, FRIO, VEHICLE_PRESETS, mergeConfig, recipeSkus } from "./produccion.mjs";
import { CARROZADO_LARGO_VEHICULOS, carrozadoPrecio, espumaPrecioM2, espumaVolumen, mergeObraPrecios } from "./obra-precios.mjs";
import { arToday } from "./ar-date.mjs";
import {
  IVA_OPTIONS, LINE_KINDS, OBRA_DEFAULTS, OBRA_TYPES, kindLabel, newLine, obraLineTotals, obraLines, obraMaterials, obraNotes,
  obraPlazo, obraPrintRows, obraSaveLines, obraScope, obraTotals, obraTypeLabel, obraWhatsapp, parseObraNotes, priceFromList,
} from "./obra-quote.mjs";

// Presupuesto de obra (7/12): un tipo dentro de Presupuestos para los servicios de Imperpur. Calcula los materiales con
// las calculadoras que ya existen, suma mano de obra, traslado y otros, margen e IVA por renglón, y se guarda en
// sales_quotes como cualquier presupuesto (así entra al Embudo). Nada se manda solo: copiar, WhatsApp o imprimir.
const plain = (value) => String(value || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const SYSTEMS = [["con_top", "Con top (imprimación + poliurea + top)"], ["sin_top", "Sin top (imprimación + poliurea)"], ["poliurea", "Solo poliurea"], ["imprimacion", "Solo imprimación"], ["top", "Solo top"]];
const SOURCE_LABEL = { lista: "lista", costo: "costo", tarifa: "tarifa", "a mano": "a mano", "sin precio": "sin precio", estimado: "estimado" };

const INITIAL_INPUT = { m2: "", system: "con_top", sustrato: "", espesorMm: "", kgM2: "", extraPct: "", densidad: "", preset: "kangoo", largo: "", ancho: "", alto: "", frio: "fresco", carasPrfv: "", puertaLateral: false, equipoFrio: false, personas: OBRA_DEFAULTS.personas, desperdicioPct: OBRA_DEFAULTS.desperdicioPct, m2Hora: "",
  // 9/12: espuma como servicio o cálculo de material, por m² o por volumen; carrozado por lista de precios o por cálculo.
  modoEspuma: "servicio", medida: "m2", m3: "", precioServicio: "", desarrolloPct: "", trifasica: "", grupoMonto: "", grupoMoneda: "", trasladoMonto: "", trasladoMoneda: "ARS",
  modoCarrozado: "lista", vehiculoLista: "kangoo", puertasGalvanizado: "", puertasInoxidable: "" };

// 11/12 (Felipe): `vendedor` = la vista de Ezequiel en Mostrador → «Imperpur · obras y carrozados»: solo precios de venta
// (lista de carrozados por vehículo, espuma por m² o m³ con desarrollo, poliurea por m²), sin consumos internos, costo,
// margen, tarifa por hora ni unidad/punto de venta (va Imperpur, FOAMFACTORY 0010). Muestra los trabajos viejos del
// cliente y, con `onTurno`, «Dar turno» pasa el trabajo al calendario (el mismo que ve Producción).
const VENDEDOR_TYPES = ["carrozado", "espuma", "poliurea"];
export function ObraQuote({ supabase, userId = "", clients = [], sellerName = "", who = "", entry = null, Picker = null, onBack = null, onFollowUp = null, vendedor = false, onTurno = null }) {
  const stored = useMemo(() => parseObraNotes(entry?.quote?.notes || ""), [entry]);
  const [tipo, setTipo] = useState(stored?.tipo || (vendedor ? "carrozado" : "poliurea"));
  const [input, setInput] = useState({ ...INITIAL_INPUT, ...(stored?.input || {}), ...(vendedor ? { modoEspuma: "servicio", modoCarrozado: "lista" } : {}) });
  const [client, setClient] = useState(entry?.quote?.client_name || "");
  const [pickedCuit, setPickedCuit] = useState(entry?.quote?.client_cuit || "");
  const [pickedExtra, setPickedExtra] = useState({});
  const [mode, setMode] = useState(stored?.mode || "minorista");
  const [margenPct, setMargenPct] = useState(stored?.margenPct ?? OBRA_DEFAULTS.margenPct);
  const [tarifa, setTarifa] = useState(stored?.tarifa || { valor: OBRA_DEFAULTS.tarifaHora, moneda: OBRA_DEFAULTS.tarifaMoneda });
  const [lines, setLines] = useState(stored?.lines || []);
  const [calc, setCalc] = useState(stored?.calc || null);
  const [validezDias, setValidezDias] = useState(stored?.validezDias || entry?.quote?.valid_days || OBRA_DEFAULTS.validezDias);
  const [formaPago, setFormaPago] = useState(stored?.formaPago || OBRA_DEFAULTS.formaPago);
  const [alcance, setAlcance] = useState(stored?.alcance || "");
  const [unit, setUnit] = useState(entry?.quote?.business_unit || "FOAMFACTORY");
  const [pv, setPv] = useState(entry?.quote?.point_of_sale || (vendedor ? "0010" : ""));
  const [saved, setSaved] = useState(entry?.quote?.id ? { id: entry.quote.id, number: entry.quote.quote_number, status: entry.quote.status } : null);
  const [dollar, setDollar] = useState(null);
  const [lists, setLists] = useState([]);
  const [prod, setProd] = useState({ config: mergeConfig(null), ordenes: [] });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(entry?.duplicate ? "Copia nueva del presupuesto de obra: todavía no está guardada." : "");
  const [copied, setCopied] = useState(false);
  const [preview, setPreview] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    loadDollar().then((value) => { if (alive) setDollar(value); });
    (async () => {
      try { const { data } = await supabase.from("price_lists").select("id,name,currency,vat_rate,valid_from,valid_until,status"); if (alive) setLists(data || []); } catch { /* sin listas */ }
      try { const result = await onlineStore(supabase).load(); if (alive) setProd({ config: result.config || mergeConfig(null), ordenes: result.ordenes || [] }); } catch { /* sin Producción: valores de fábrica */ }
    })();
    return () => { alive = false; };
  }, [supabase]);

  const rate = dollar?.rate || 0;
  const set = (key, value) => setInput((current) => ({ ...current, [key]: value }));
  const plazo = useMemo(() => obraPlazo(calc?.plan || null, { ordenes: prod.ordenes, config: prod.config, today: arToday() }), [calc, prod]);
  const totals = useMemo(() => obraTotals(lines, { margenPct, rate }), [lines, margenPct, rate]);
  const scope = useMemo(() => obraScope({ tipo, input, plazo, validezDias, formaPago, alcance, dollar }), [tipo, input, plazo, validezDias, formaPago, alcance, dollar]);
  const carteraClient = useMemo(() => clients.find((item) => plain(item.company) === plain(client)) || null, [clients, client]);
  const contact = useMemo(() => quoteContact(carteraClient, pickedExtra), [carteraClient, pickedExtra]);
  const cuit = pickedCuit || carteraClient?.cuit || "";

  const calcular = async () => {
    setBusy(true);
    setMessage("");
    try {
      const config = prod.config || DEFAULT_CONFIG;
      const costs = tipo === "carrozado" || tipo === "frigorifico" ? await loadCosts(supabase, recipeSkus(config)) : {};
      const result = obraMaterials(tipo, input, { config, costs, rate });
      let next = obraLines(result, { tarifaHora: tarifa.valor, tarifaMoneda: tarifa.moneda, personas: Number(input.personas) || OBRA_DEFAULTS.personas });
      const missing = next.filter((line) => line.kind === "material" && line.sku && !(Number(line.base) > 0)).map((line) => line.sku);
      if (missing.length) {
        const rows = await loadSkuRows(supabase, missing, lists);
        next = next.map((line) => (rows[String(line.sku).toUpperCase()] && !(Number(line.base) > 0) ? priceFromList(line, rows[String(line.sku).toUpperCase()].rows, mode) : line));
      }
      setCalc({ resumen: result.resumen, warnings: result.warnings, plan: result.plan, horas: result.horas });
      setLines(next);
      if (!next.length) setMessage(result.warnings[0] || "No se pudo calcular.");
    } catch (failure) {
      setMessage(`No se pudo calcular: ${failure?.message || failure}`);
    } finally { setBusy(false); }
  };

  const update = (key, change) => setLines((current) => current.map((line) => (line.key === key ? { ...line, ...change, ...("base" in change ? { baseSource: Number(change.base) > 0 ? "a mano" : "sin precio" } : {}) } : line)));
  const addLine = (kind) => setLines((current) => [...current, newLine(kind, { name: kind === "mano_obra" ? "Mano de obra" : kind === "traslado" ? "Traslado y viáticos" : "", currency: kind === "material" ? "USD" : "ARS", margen: kind === "mano_obra" || kind === "otros" || kind === "material" })]);

  const state = () => ({ tipo, input, mode, margenPct, tarifa, lines, calc, validezDias, formaPago, alcance });
  const persist = async (status) => {
    if (!userId) { setMessage("Para guardar hace falta haber entrado con tu cuenta."); return null; }
    if (!lines.some((line) => Number(line.quantity) > 0)) { setMessage("Calculá o cargá al menos un renglón."); return null; }
    setBusy(true);
    try {
      const number = saved?.number || quoteNumber();
      const quote = { ...quoteRow({ id: saved?.id, number, userId, client, mode, payment: null, validDays: Math.min(90, Number(validezDias) || 15), dollar, status, unit, pv, cuit }), notes: obraNotes(state()) };
      const result = await saveQuote(supabase, { quote, lines: obraSaveLines(lines, { margenPct, rate }) });
      const next = { id: result.id, number: result.quote_number, status: result.status };
      if (status === "enviada" && saved?.status !== "enviada") onFollowUp?.({ number: next.number, client });
      setSaved(next);
      setMessage(`Guardado como ${next.number}.`);
      return next;
    } catch (failure) {
      setMessage(`No se pudo guardar: ${failure?.message || failure}`);
      return null;
    } finally { setBusy(false); }
  };
  const sendStatus = () => (["aceptada", "rechazada", "facturada"].includes(saved?.status) ? saved.status : "enviada");
  const textFor = (number = "") => obraWhatsapp({ client, tipo, lines, totals, margenPct, rate, scope, seller: sellerName, number });
  const copy = async () => {
    const result = await persist(sendStatus());
    try { await navigator.clipboard.writeText(textFor(result?.number || saved?.number || "")); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { setMessage("No se pudo copiar: seleccioná el texto a mano."); }
  };
  const openWhatsapp = async () => {
    const win = window.open("", "_blank");
    const result = await persist(sendStatus());
    const url = quoteWhatsappLink(contact, textFor(result?.number || saved?.number || ""));
    if (win && url) win.location.href = url; else win?.close();
  };
  const changeStatus = async (status) => {
    if (!saved?.id) return;
    try { await setQuoteStatus(supabase, saved.id, status, userId); setSaved((current) => ({ ...current, status })); }
    catch (failure) { setMessage(`No se pudo cambiar el estado: ${failure?.message || failure}`); }
  };

  const config = prod.config || DEFAULT_CONFIG;
  const presets = config.vehiculos || VEHICLE_PRESETS;
  const precios = mergeObraPrecios(config.obra);
  const espumaServicio = tipo === "espuma" && (input.modoEspuma || "servicio") === "servicio";
  const carrozadoLista = tipo === "carrozado" && (input.modoCarrozado || "lista") === "lista";
  const servicio = espumaServicio || carrozadoLista; // precio cerrado: sin tarifa por hora ni consumos
  const porVolumen = tipo === "espuma" && input.medida === "volumen";
  const presetLabel = presets.find((preset) => preset.id === input.preset)?.label || "";
  const vistaLista = carrozadoLista ? carrozadoPrecio({ vehiculo: input.vehiculoLista, largo: input.largo, ancho: input.ancho, alto: input.alto }, precios) : null;
  return (
    <div className="quote-builder content-stack obra-quote">
      <div className="quote-top">
        {onBack ? <button type="button" className="secondary" onClick={onBack}>{vendedor ? "← Volver" : "← Historial"}</button> : null}
        <h2>{saved ? `Presupuesto de obra ${saved.number}` : vendedor ? "Cotizar obra o carrozado" : "Nuevo presupuesto de obra"}</h2>
      </div>
      {saved && (
        <section className="panel quote-saved-panel">
          <div className="quote-saved-row">
            <label>Estado
              <select className={`quote-status st-${saved.status}`} value={saved.status} onChange={(event) => changeStatus(event.target.value)}>
                {STATUSES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
            </label>
          </div>
        </section>
      )}
      <section className="panel quote-head">
        <label className="quote-client-field">Cliente
          {Picker ? <Picker supabase={supabase} clients={clients} value={client} onChange={(name, picked = "", extra = {}) => { setClient(name); setPickedCuit(picked); setPickedExtra(extra || {}); }} />
            : <input value={client} onChange={(event) => setClient(event.target.value)} />}
        </label>
        <div className="quote-setup">
          <label>Tipo de obra
            <select value={tipo} onChange={(event) => { setTipo(event.target.value); setCalc(null); }}>
              {OBRA_TYPES.filter(([id]) => !vendedor || VENDEDOR_TYPES.includes(id) || id === tipo).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
          {!servicio && <label>Lista para los materiales
            <div className="segmented" role="tablist" aria-label="Lista de precios">
              {MODES.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={mode === id} className={mode === id ? "selected" : ""} onClick={() => setMode(id)}>{label}</button>)}
            </div>
          </label>}
          {vendedor ? <p className="muted small obra-wide">Se factura por Imperpur (FOAMFACTORY · punto de venta {pv || "0010"}).</p> : <>
          <label>Unidad de negocio
            <select value={unit} onChange={(event) => { setUnit(event.target.value); setPv(""); }}>
              <option value="">Elegir…</option>
              {COMPANIES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
          <label>Punto de venta
            <select value={pv} disabled={!unit} onChange={(event) => setPv(event.target.value)}>
              <option value="">{unit ? "Elegir…" : "Primero la unidad"}</option>
              {(POINTS_OF_SALE[unit] || []).map((code) => <option key={code} value={code}>{code}</option>)}
            </select>
          </label>
          </>}
        </div>
      </section>
      {vendedor ? <ClientJobs supabase={supabase} client={client} cuit={cuit} onRepeat={(job) => { setLines((current) => [...current, ...jobLines(job, newLine)]); setMessage("Sumé los renglones del trabajo anterior con el precio de entonces: revisalos."); }} /> : null}

      <section className="panel obra-inputs">
        <h3>Datos de la obra</h3>
        <div className="quote-fields">
          {tipo === "espuma" && !vendedor && (
            <label>Presupuesto
              <div className="segmented obra-modes" role="tablist" aria-label="Tipo de presupuesto de espuma">
                {[["servicio", "Para el cliente"], ["material", "Material (interno)"]].map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={(input.modoEspuma || "servicio") === id} className={(input.modoEspuma || "servicio") === id ? "selected" : ""} onClick={() => set("modoEspuma", id)}>{label}</button>)}
              </div>
            </label>
          )}
          {tipo === "espuma" && (
            <label>Medir por
              <select value={input.medida || "m2"} onChange={(event) => set("medida", event.target.value)}><option value="m2">Superficie (m²)</option><option value="volumen">Volumen (m³ o m² × espesor)</option></select>
            </label>
          )}
          {(tipo === "poliurea" || tipo === "espuma" || tipo === "frigorifico") && <label>m²{porVolumen ? " (opcional)" : ""}<QtyInput aria-label="Metros cuadrados" value={input.m2 || ""} onChange={(value) => set("m2", value)} /></label>}
          {porVolumen && (
            <>
              <label>Espesor (mm)<input inputMode="decimal" value={input.espesorMm} onChange={(event) => set("espesorMm", event.target.value)} placeholder="ej. 50" /></label>
              <label>o m³ directo<input inputMode="decimal" value={input.m3} onChange={(event) => set("m3", event.target.value)} placeholder="ej. 12" /></label>
              <p className="muted small obra-wide">Volumen: <b>{espumaVolumen(input) > 0 ? `${String(espumaVolumen(input)).replace(".", ",")} m³` : "—"}</b> (si cargás m³ directo, manda ese).</p>
            </>
          )}
          {tipo === "poliurea" && (
            <label>Sistema
              <select value={input.system} onChange={(event) => set("system", event.target.value)}>{SYSTEMS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
            </label>
          )}
          {espumaServicio && (
            <>
              <label>Precio por {porVolumen ? "m³" : "m²"} (USD sin IVA)<input inputMode="decimal" value={input.precioServicio} onChange={(event) => set("precioServicio", event.target.value)} placeholder={String((porVolumen ? precios.espumaPrecioM3 : espumaPrecioM2(input.m2, precios).precio) || "a cargar").replace(".", ",")} /></label>
              <label>Desarrollo por superficie irregular %<input inputMode="decimal" value={input.desarrolloPct} onChange={(event) => set("desarrolloPct", event.target.value)} placeholder="ej. 10" /></label>
              <label>¿El lugar tiene trifásica?
                <select value={input.trifasica || ""} onChange={(event) => set("trifasica", event.target.value)}><option value="">Sin aclarar</option><option value="si">Sí</option><option value="no">No: lleva grupo electrógeno</option></select>
              </label>
              {input.trifasica === "no" && (
                <label>Grupo electrógeno
                  <span className="obra-money">
                    <input inputMode="decimal" value={input.grupoMonto} onChange={(event) => set("grupoMonto", event.target.value)} placeholder={precios.grupoElectrogeno ? String(precios.grupoElectrogeno) : "a cargar"} />
                    <select aria-label="Moneda del grupo electrógeno" value={input.grupoMoneda || precios.grupoMoneda} onChange={(event) => set("grupoMoneda", event.target.value)}><option value="USD">USD</option><option value="ARS">$</option></select>
                  </span>
                </label>
              )}
              <label>Traslado y viáticos
                <span className="obra-money">
                  <input inputMode="decimal" value={input.trasladoMonto} onChange={(event) => set("trasladoMonto", event.target.value)} placeholder="a cargar" />
                  <select aria-label="Moneda del traslado" value={input.trasladoMoneda || "ARS"} onChange={(event) => set("trasladoMoneda", event.target.value)}><option value="ARS">$</option><option value="USD">USD</option></select>
                </span>
              </label>
            </>
          )}
          {tipo === "espuma" && !espumaServicio && (
            <>
              {!porVolumen && <label>Espesor (mm)<input inputMode="decimal" value={input.espesorMm} onChange={(event) => set("espesorMm", event.target.value)} placeholder="ej. 30" /></label>}
              {!porVolumen && <label>o consumo (kg/m²)<input inputMode="decimal" value={input.kgM2} onChange={(event) => set("kgM2", event.target.value)} placeholder="ej. 1,5" /></label>}
              {!porVolumen && (
                <label>Superficie
                  <select value={input.sustrato} onChange={(event) => set("sustrato", event.target.value)}>
                    <option value="">Sin aclarar</option><option value="chapa">Chapa (+10 %)</option><option value="losa">Losa, madera u hormigón</option>
                  </select>
                </label>
              )}
              <label>{porVolumen ? "Extra por desarrollo %" : "Extra por curvatura %"}<input inputMode="decimal" value={input.extraPct} onChange={(event) => set("extraPct", event.target.value)} placeholder="ej. 20" /></label>
              <label>Densidad (kg/m³)<input inputMode="decimal" value={input.densidad} onChange={(event) => set("densidad", event.target.value)} placeholder={String(config.aplicacion?.densidadKgM3 || 40)} /></label>
            </>
          )}
          {tipo === "carrozado" && !vendedor && (
            <label>Presupuesto
              <div className="segmented obra-modes" role="tablist" aria-label="Tipo de presupuesto de carrozado">
                {[["lista", "Lista de precios"], ["calculo", "Material (interno)"]].map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={(input.modoCarrozado || "lista") === id} className={(input.modoCarrozado || "lista") === id ? "selected" : ""} onClick={() => set("modoCarrozado", id)}>{label}</button>)}
              </div>
            </label>
          )}
          {carrozadoLista && (
            <>
              <label>Vehículo
                <select value={input.vehiculoLista || "kangoo"} onChange={(event) => set("vehiculoLista", event.target.value)}>
                  {precios.carrozadoLista.map((item) => <option key={item.id} value={item.id}>{item.label} · USD {item.precio.toLocaleString("es-AR")}</option>)}
                  <option value="largo">{CARROZADO_LARGO_VEHICULOS} (por largo)</option>
                  <option value="otro">Otra caja (fuera de la lista: estimado)</option>
                </select>
              </label>
              <label>Frío
                <select value={input.frio} onChange={(event) => set("frio", event.target.value)}>{FRIO.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select>
              </label>
              {(input.vehiculoLista === "largo" || input.vehiculoLista === "otro") && <label>Largo (m)<input inputMode="decimal" value={input.largo} onChange={(event) => set("largo", event.target.value)} placeholder="del chapón al final" /></label>}
              {input.vehiculoLista === "otro" && precios.cajaPrecioM2 > 0 && (
                <>
                  <label>Ancho (m)<input inputMode="decimal" value={input.ancho} onChange={(event) => set("ancho", event.target.value)} /></label>
                  <label>Alto (m)<input inputMode="decimal" value={input.alto} onChange={(event) => set("alto", event.target.value)} /></label>
                </>
              )}
              <label>Puertas adicionales (herraje galvanizado)<input inputMode="numeric" value={input.puertasGalvanizado} onChange={(event) => set("puertasGalvanizado", event.target.value)} placeholder="0" /></label>
              <label>Puertas adicionales (acero inoxidable)<input inputMode="numeric" value={input.puertasInoxidable} onChange={(event) => set("puertasInoxidable", event.target.value)} placeholder="0" /></label>
              <label className="check-inline"><input type="checkbox" checked={Boolean(input.equipoFrio)} onChange={(event) => set("equipoFrio", event.target.checked)} /> Lleva equipo de frío</label>
              <p className={`small obra-wide ${vistaLista?.error || vistaLista?.estimado ? "quote-warn" : "muted"}`}>
                {vistaLista?.error ? vistaLista.error : vistaLista ? `${vistaLista.label}: USD ${vistaLista.precio.toLocaleString("es-AR")} final con IVA${vistaLista.estimado ? " · ESTIMADO" : ""} (${vistaLista.detalle}).` : null}
              </p>
            </>
          )}
          {tipo === "carrozado" && !carrozadoLista && (
            <>
              <label>Vehículo
                <select value={input.preset} onChange={(event) => set("preset", event.target.value)}>{presets.map((preset) => <option key={preset.id} value={preset.id}>{preset.label}</option>)}</select>
              </label>
              <label>Frío
                <select value={input.frio} onChange={(event) => set("frio", event.target.value)}>{FRIO.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select>
              </label>
              <label>Largo (m)<input inputMode="decimal" value={input.largo} onChange={(event) => set("largo", event.target.value)} placeholder="del vehículo" /></label>
              <label>Ancho (m)<input inputMode="decimal" value={input.ancho} onChange={(event) => set("ancho", event.target.value)} placeholder="del vehículo" /></label>
              <label>Alto (m)<input inputMode="decimal" value={input.alto} onChange={(event) => set("alto", event.target.value)} placeholder="del vehículo" /></label>
              <label className="check-inline"><input type="checkbox" checked={Boolean(input.puertaLateral)} onChange={(event) => set("puertaLateral", event.target.checked)} /> Puerta lateral</label>
              <label className="check-inline"><input type="checkbox" checked={Boolean(input.equipoFrio)} onChange={(event) => set("equipoFrio", event.target.checked)} /> Lleva equipo de frío</label>
            </>
          )}
          {tipo === "frigorifico" && (
            <>
              <label>Espesor de plancha (mm)<input inputMode="decimal" value={input.espesorMm} onChange={(event) => set("espesorMm", event.target.value)} placeholder="100" /></label>
              <label>Caras con PRFV
                <select value={String(input.carasPrfv === "" ? 1 : input.carasPrfv)} onChange={(event) => set("carasPrfv", event.target.value)}><option value="0">Ninguna</option><option value="1">Una</option><option value="2">Dos</option></select>
              </label>
            </>
          )}
          {(tipo === "poliurea" || tipo === "frigorifico") && !vendedor && <label>m² por hora (cuadrilla)<input inputMode="decimal" value={input.m2Hora} onChange={(event) => set("m2Hora", event.target.value)} placeholder={String(tipo === "poliurea" ? OBRA_DEFAULTS.poliureaM2Hora : OBRA_DEFAULTS.frigorificoM2Hora)} /></label>}
          {tipo !== "carrozado" && !espumaServicio && <label>Desperdicio %<input inputMode="decimal" value={input.desperdicioPct} onChange={(event) => set("desperdicioPct", event.target.value)} /></label>}
          {!servicio && !vendedor && <label>Personas<input inputMode="numeric" value={input.personas} onChange={(event) => set("personas", event.target.value)} /></label>}
          {!servicio && !vendedor && <label>Tarifa por hora
            <span className="obra-money">
              <input inputMode="decimal" value={tarifa.valor || ""} onChange={(event) => setTarifa((current) => ({ ...current, valor: event.target.value }))} placeholder="a cargar" />
              <select value={tarifa.moneda} onChange={(event) => setTarifa((current) => ({ ...current, moneda: event.target.value }))}><option value="ARS">$</option><option value="USD">USD</option></select>
            </span>
          </label>}
        </div>
        <div className="quote-actions">
          <button type="button" className="primary" disabled={busy} onClick={calcular}><Calculator size={16} /> {lines.length ? "Volver a calcular (reemplaza los renglones)" : servicio ? "Armar el presupuesto" : "Calcular materiales y mano de obra"}</button>
        </div>
        {calc?.resumen?.length > 0 && <ul className="obra-resumen small">{calc.resumen.map((line) => <li key={line}>{line}</li>)}</ul>}
        {calc?.warnings?.map((line) => <p key={line} className="quote-warn small">{line}</p>)}
        <p className="muted small">{vendedor ? "Precios de venta de la lista de Producción (los cambia un administrador o Gerencia). Cada renglón se puede corregir con su precio." : servicio ? "Precios de la lista de Producción → Políticas y ajustes (los edita un administrador o Gerencia). Todo se puede corregir en cada renglón." : "Consumos, rendimientos y tiempos son de fábrica y están a confirmar con Ezequiel. Todo se puede corregir en cada renglón."}</p>
      </section>

      {lines.length > 0 && (
        <section className="panel obra-lines">
          <div className="obra-lines-head">
            <h3>Renglones</h3>
            {!vendedor ? <label className="obra-margin">Margen %<input inputMode="decimal" value={margenPct} onChange={(event) => setMargenPct(event.target.value)} /></label> : null}
          </div>
          {vendedor ? <p className="muted small">Para cambiar un precio, escribilo en «Precio c/u sin IVA» del renglón: queda marcado «a mano».</p> : <p className="muted small">El margen se aplica solo a los renglones tildados «+ margen» (los que van a costo). Los materiales con precio de lista ya son precio de venta.</p>}
          {LINE_KINDS.map(([kind, label]) => {
            const mine = lines.filter((line) => line.kind === kind);
            return (
              <div key={kind} className="obra-group">
                <div className="obra-group-head"><b>{label}</b><button type="button" className="ghost small" onClick={() => addLine(kind)}><Plus size={14} /> Sumar</button></div>
                {mine.map((line) => <ObraLineRow key={line.key} line={line} totals={obraLineTotals(line, { margenPct, rate })} onChange={(change) => update(line.key, change)} onRemove={() => setLines((current) => current.filter((item) => item.key !== line.key))} simple={vendedor} />)}
              </div>
            );
          })}
        </section>
      )}

      {lines.length > 0 && (
        <section className="panel quote-conditions">
          <h3>Alcance y condiciones</h3>
          <div className="quote-fields">
            <label className="obra-wide">Alcance (si lo dejás vacío va el texto de fábrica)<textarea rows={2} value={alcance} onChange={(event) => setAlcance(event.target.value)} /></label>
            <label>Válido por (días)<input inputMode="numeric" value={validezDias} onChange={(event) => setValidezDias(event.target.value)} /></label>
            <label className="obra-wide">Forma de pago<input value={formaPago} onChange={(event) => setFormaPago(event.target.value)} /></label>
          </div>
          <ul className="obra-scope small">{scope.map((line) => <li key={line}>{line}</li>)}</ul>
        </section>
      )}

      {lines.length > 0 && (
        <section className="metric-grid quote-totals">
          <article className="metric-card"><span>Neto (+ IVA)</span><strong>{usd(totals.net)}</strong><small>{totals.iva21 ? `IVA 21 % ${usd(totals.iva21)}` : ""}{totals.iva21 && totals.iva105 ? " · " : ""}{totals.iva105 ? `IVA 10,5 % ${usd(totals.iva105)}` : ""}</small></article>
          <article className="metric-card is-strong"><span>Total final</span><strong>{usd(totals.gross)}</strong><small>IVA incluido</small></article>
          <article className="metric-card"><span>En pesos</span><strong>{totals.ars != null ? ars(totals.ars) : "—"}</strong><small>{rate ? `Dólar BNA ${ars(rate)}` : "Sin cotización del dólar"}</small></article>
          {!vendedor ? <article className="metric-card"><span>Margen</span><strong>{usd(totals.margin)}</strong><small>sobre costo {usd(totals.cost)} (no va al cliente)</small></article> : null}
        </section>
      )}
      {totals.sinPrecio > 0 && <p className="quote-warn small" role="status">{totals.sinPrecio} renglón(es) sin precio: completalos antes de mandarlo.</p>}
      {totals.rateMissing > 0 && <p className="quote-warn small" role="status">Hay renglones en pesos y no hay dólar BNA: no se suman al total.</p>}

      {lines.length > 0 && (
        <div className="quote-actions">
          <button type="button" className="primary" disabled={busy} onClick={copy}><Copy size={16} /> {copied ? "Copiado ✓" : "Copiar para WhatsApp"}</button>
          {contact.mobile && <button type="button" className="secondary" disabled={busy} onClick={openWhatsapp}><MessageCircle size={16} /> Abrir WhatsApp</button>}
          <button type="button" className="secondary" disabled={busy} onClick={() => persist(saved?.status || "borrador")}>{busy ? "Guardando…" : "Guardar"}</button>
          <button type="button" className="secondary" onClick={() => setPreview(true)}><Printer size={16} /> Imprimir o PDF</button>
          {onTurno && (tipo === "carrozado" || tipo === "espuma") ? <button type="button" className="secondary" onClick={() => onTurno(turnoFromObra({ tipo, client, cuit, input, vehiculoLabel: vistaLista?.label || presetLabel, net: totals.net, number: saved?.number || "" }))}><CalendarPlus size={16} /> Dar turno</button> : null}
        </div>
      )}
      {message && <p className="muted small" role="status">{message}</p>}
      {preview && <ObraPrint client={client} tipo={tipo} rows={obraPrintRows(lines, { margenPct, rate })} totals={totals} scope={scope} rate={rate} seller={sellerName || who} number={saved?.number || ""} onClose={() => setPreview(false)} />}
    </div>
  );
}

export function ObraLineRow({ line, totals, onChange, onRemove, simple = false }) {
  return (
    <article className="obra-line">
      <input className="obra-line-name" aria-label="Detalle" value={line.name} onChange={(event) => onChange({ name: event.target.value })} placeholder={kindLabel(line.kind)} />
      <span className="obra-line-meta muted small">{line.sku ? `${line.sku} · ` : ""}{SOURCE_LABEL[line.baseSource] || line.baseSource}{line.note && line.baseSource !== "a mano" ? ` · ${line.note}` : ""}</span>
      <label>Cant.<QtyInput aria-label="Cantidad" value={line.quantity} onChange={(qty) => onChange({ quantity: qty })} /></label>
      <label>Unidad<input value={line.unit} onChange={(event) => onChange({ unit: event.target.value })} /></label>
      <label>Precio c/u sin IVA
        <span className="obra-money">
          <input inputMode="decimal" value={line.base || ""} onChange={(event) => onChange({ base: event.target.value })} placeholder="0" />
          <select aria-label="Moneda" value={line.currency} onChange={(event) => onChange({ currency: event.target.value })}><option value="USD">USD</option><option value="ARS">$</option></select>
        </span>
      </label>
      {!simple ? <label className="check-inline"><input type="checkbox" checked={Boolean(line.margen)} onChange={(event) => onChange({ margen: event.target.checked })} /> + margen</label> : null}
      <label>IVA
        <select value={String(line.iva)} onChange={(event) => onChange({ iva: Number(event.target.value) })}>{IVA_OPTIONS.map(([value, label]) => <option key={value} value={String(value)}>{label}</option>)}</select>
      </label>
      <strong className="obra-line-total">{usd(totals.net)}<small className="muted"> + IVA</small></strong>
      <button type="button" className="ghost" aria-label={`Quitar ${line.name || kindLabel(line.kind)}`} onClick={onRemove}><Trash2 size={16} /></button>
    </article>
  );
}

// Vista para imprimir o guardar en PDF (siempre en claro), con el bloque «Alcance y condiciones».
export function ObraPrint({ client, tipo, rows, totals, scope, rate, seller, number, onClose }) {
  const today = arToday();
  const day = `${today.slice(8, 10)}/${today.slice(5, 7)}/${today.slice(0, 4)}`;
  return (
    <div className="quote-print-layer" role="dialog" aria-modal="true" aria-label="Vista para imprimir">
      <div className="quote-print-bar">
        <button type="button" className="primary" onClick={() => window.print()}><Printer size={16} /> Imprimir o guardar PDF</button>
        <button type="button" className="secondary" onClick={onClose}><X size={16} /> Cerrar</button>
      </div>
      <article className="quote-print">
        <header>
          <img src="/poliplast-logo.png" alt="Grupo Poliplast" onError={(event) => { event.currentTarget.style.display = "none"; }} />
          <div>
            <h1>Presupuesto de obra{number ? ` ${number}` : ""}</h1>
            <p>{obraTypeLabel(tipo)} · Fecha {day}</p>
            {client && <p>Cliente: <b>{client}</b></p>}
          </div>
        </header>
        <table>
          <thead><tr><th>Detalle</th><th>Cant.</th><th>Precio c/u</th><th>IVA</th><th>Subtotal</th></tr></thead>
          <tbody>
            {LINE_KINDS.map(([kind, label]) => {
              const mine = rows.filter((row) => row.kind === kind);
              if (!mine.length) return null;
              return [
                <tr key={`${kind}-h`} className="obra-print-group"><td colSpan={5}><b>{label}</b></td></tr>,
                ...mine.map((row) => (
                  <tr key={row.key}>
                    <td>{row.name || kindLabel(kind)}</td>
                    <td>{String(row.quantity).replace(".", ",")} {row.unit}</td>
                    <td>{usd(row.unitNet)}</td>
                    <td>{row.ivaRate === 0.105 ? "10,5 %" : "21 %"}</td>
                    <td>{usd(row.net)}</td>
                  </tr>
                )),
              ];
            })}
          </tbody>
        </table>
        <div className="quote-print-totals">
          <p>Neto {usd(totals.net)}{totals.iva21 ? ` + IVA 21 % ${usd(totals.iva21)}` : ""}{totals.iva105 ? ` + IVA 10,5 % ${usd(totals.iva105)}` : ""}</p>
          <p className="quote-print-total">Total {usd(totals.gross)}</p>
          {rate > 0 && totals.ars != null ? <p>Equivale a {ars(totals.ars)} al dólar BNA {ars(rate)}</p> : null}
        </div>
        <section className="obra-print-scope">
          <h2>Alcance y condiciones</h2>
          <ul>{scope.map((line) => <li key={line}>{line}</li>)}</ul>
        </section>
        <footer>
          <p>Precios en dólares sin IVA por renglón; el IVA se detalla por alícuota.</p>
          {seller ? <p>{seller} · Grupo Poliplast · Imperpur</p> : <p>Grupo Poliplast · Imperpur</p>}
        </footer>
      </article>
    </div>
  );
}
