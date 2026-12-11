import { useEffect, useState } from "react";
import { MapPin } from "lucide-react";
import { DollarDay } from "./DollarDay.jsx";
import { DEFAULT_PLACES, DOLLAR_URL, HOME_TZ, formatPesos, geocodeUrl, parseDollar, parseGeocodeList, parseWeather, timeIn, weatherUrl } from "./local-info.mjs";
import { everyVisible } from "./visible-interval.mjs";

const STORE_KEY = "poliplast-custom-place";
const REFRESH_MS = 15 * 60 * 1000;

function readPlace() {
  try { return JSON.parse(localStorage.getItem(STORE_KEY) || "null"); } catch { return null; }
}
function writePlace(place) {
  try { place ? localStorage.setItem(STORE_KEY, JSON.stringify(place)) : localStorage.removeItem(STORE_KEY); } catch { /* sin almacenamiento */ }
}

export function LocalInfo({ fetcher = (...args) => fetch(...args) }) {
  const [now, setNow] = useState(() => new Date());
  const [custom, setCustom] = useState(readPlace);
  const [asking, setAsking] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [suggestions, setSuggestions] = useState([]);
  const [weather, setWeather] = useState({});
  const [dollar, setDollar] = useState(null);
  const [dollarOpen, setDollarOpen] = useState(false);
  const places = custom ? [...DEFAULT_PLACES, custom] : DEFAULT_PLACES;
  const placesKey = places.map((place) => place.name).join("|");

  useEffect(() => { const id = setInterval(() => setNow(new Date()), 20000); return () => clearInterval(id); }, []);
  useEffect(() => {
    let cancelled = false;
    let retry = null;
    // 01/12 (Felipe: «a David no le dice el clima»): si algún lugar no responde, se reintenta a los 20 s, 1 y 3 minutos
    // (antes esperaba 15 minutos y quedaba solo el nombre).
    async function load(attempt = 0) {
      let missing = 0;
      for (const place of places) {
        try {
          const response = await fetcher(weatherUrl(place));
          if (response.ok === false) throw new Error(`HTTP ${response.status}`);
          const parsed = parseWeather(await response.json());
          if (!parsed) throw new Error("sin datos");
          if (!cancelled) setWeather((current) => ({ ...current, [place.name]: parsed }));
        } catch { missing += 1; }
      }
      const waits = [20000, 60000, 180000];
      if (missing && !cancelled && attempt < waits.length) retry = setTimeout(() => load(attempt + 1), waits[attempt]);
    }
    load();
    const stop = everyVisible(() => load(), REFRESH_MS);
    return () => { cancelled = true; stop(); clearTimeout(retry); };
  }, [placesKey]);

  // Dólar BNA: se pide al servidor de la app (que guarda la respuesta 15 minutos) y se renueva cada 15 minutos.
  useEffect(() => {
    let cancelled = false;
    async function loadDollar() {
      try {
        const response = await fetcher(DOLLAR_URL);
        if (response.ok === false) return;
        const parsed = parseDollar(await response.json());
        if (!cancelled && parsed) setDollar(parsed);
      } catch { /* sin dólar: la píldora no se muestra */ }
    }
    loadDollar();
    const stop = everyVisible(loadDollar, REFRESH_MS);
    return () => { cancelled = true; stop(); };
  }, []);

  useEffect(() => {
    const query = text.trim();
    if (!asking || query.length < 2) { setSuggestions([]); return undefined; }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const response = await fetcher(geocodeUrl(query, 6));
        const list = parseGeocodeList(await response.json());
        if (!cancelled) { setSuggestions(list); setError(list.length ? "" : "No encontré ese lugar."); }
      } catch { if (!cancelled) { setSuggestions([]); setError("No se pudo buscar el lugar."); } }
    }, 300);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [text, asking]);

  function choose(place) {
    setCustom(place); writePlace(place); setAsking(false); setText(""); setSuggestions([]); setError("");
  }

  function addPlace(event) {
    event.preventDefault();
    if (suggestions[0]) choose(suggestions[0]);
  }
  function removePlace() { setCustom(null); writePlace(null); }

  return (
    <span className="local-info" aria-label="Dólar y clima">
      {/* 02/12 (Felipe): sin reloj: la hora ya está en el celular y en la barra de la compu. */}
      {dollar && (
        <button type="button" className="local-chip local-dollar" aria-expanded={dollarOpen} onClick={() => setDollarOpen((open) => !open)} title={`Banco Nación · dólar billete vendedor${dollar.date ? ` · cotización del ${dollar.date}` : ""}${dollar.fetchedAt ? ` · consultado ${timeIn(HOME_TZ, new Date(dollar.fetchedAt))}` : ""} · tocá para ver otro día`}>
          💵 <span className="local-dollar-label">Dólar BNA</span> {formatPesos(dollar.rate)}{dollar.fetchedAt ? <small>{timeIn(HOME_TZ, new Date(dollar.fetchedAt))}</small> : null}
        </button>
      )}
      {dollarOpen && <DollarDay fetcher={fetcher} onClose={() => setDollarOpen(false)} />}
      {places.map((place) => {
        const w = weather[place.name];
        const isCustom = custom && place.name === custom.name;
        return (
          <span className="local-chip" key={place.name} title={w ? `${place.name}: ${w.label}` : place.name}>
            {place.name}{w ? <> {w.icon} {w.temp}°</> : null}{isCustom ? <> <small>{timeIn(place.timezone, now)}</small> <button type="button" className="link-button" aria-label={`Quitar ${place.name}`} onClick={removePlace}>×</button></> : null}
          </span>
        );
      })}
      {!custom && !asking && <button type="button" className="local-chip local-add" onClick={() => setAsking(true)}><MapPin size={12} /> ¿Dónde estás?</button>}
      {asking && (
        <form className="local-form" onSubmit={addPlace}>
          <input autoFocus value={text} onChange={(event) => setText(event.target.value)} placeholder="Escribí tu ciudad…" aria-label="Ciudad" autoComplete="off" />
          <button type="button" className="link-button" onClick={() => { setAsking(false); setError(""); setSuggestions([]); setText(""); }}>Cancelar</button>
          {suggestions.length > 0 && (
            <ul className="local-suggestions" role="listbox" aria-label="Sugerencias de ciudades">
              {suggestions.map((place) => <li key={`${place.name}-${place.latitude}`}><button type="button" role="option" onClick={() => choose(place)}>{place.name}</button></li>)}
            </ul>
          )}
        </form>
      )}
      {error && <span className="muted small">{error}</span>}
    </span>
  );
}
