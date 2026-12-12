import "./setup-dom.mjs"; // arma el DOM (jsdom) también si se corre este archivo solo: node --test <archivo>
import test from 'node:test';
import assert from 'node:assert/strict';
import { describeWeather, parseGeocode, parseGeocodeList, parseWeather, timeIn, weatherUrl } from '../src/local-info.mjs';

test('la hora sale en la zona pedida', () => {
  const now = new Date('2026-10-16T15:30:00Z');
  assert.equal(timeIn('America/Argentina/Buenos_Aires', now), '12:30');
  assert.equal(timeIn('UTC', now), '15:30');
});

test('códigos de clima a texto', () => {
  assert.deepEqual(describeWeather(0), ['Despejado', '☀️']);
  assert.equal(describeWeather(63)[0], 'Lluvia');
  assert.equal(describeWeather(96)[0], 'Tormenta');
});

test('parseWeather y parseGeocode toleran respuestas vacías', () => {
  assert.deepEqual(parseWeather({ current: { temperature_2m: 14.6, weather_code: 3 }, timezone: 'America/Argentina/Buenos_Aires' }), { temp: 15, label: 'Nublado', icon: '☁️', timezone: 'America/Argentina/Buenos_Aires' });
  assert.equal(parseWeather({}), null);
  assert.equal(parseGeocode({ results: [] }), null);
  assert.deepEqual(parseGeocode({ results: [{ name: 'Salta', admin1: 'Salta', latitude: -24.8, longitude: -65.4, timezone: 'America/Argentina/Salta' }] }), { name: 'Salta, Salta', latitude: -24.8, longitude: -65.4, timezone: 'America/Argentina/Salta' });
});

test('la URL del clima incluye coordenadas', () => {
  assert.match(weatherUrl({ latitude: -38, longitude: -57 }), /latitude=-38&longitude=-57/);
});

test('el componente muestra la hora y el clima de los lugares', async () => {
  const React = (await import('react')).default;
  const { render, screen, cleanup } = await import('@testing-library/react');
  const { loadJsxModule } = await import('./helpers/load-jsx.mjs');
  const { LocalInfo } = await loadJsxModule('src/LocalInfo.jsx');
  const fetcher = async () => ({ json: async () => ({ current: { temperature_2m: 12.2, weather_code: 0 }, timezone: 'America/Argentina/Buenos_Aires' }) });
  render(React.createElement(LocalInfo, { fetcher }));
  assert.ok(screen.getByText(/Mar del Plata/));
  assert.ok(screen.getByText(/Villa Domínico/));
  await screen.findAllByText(/12°/);
  cleanup();
});

test('parseGeocodeList devuelve varias sugerencias con provincia y país', () => {
  const list = parseGeocodeList({ results: [{ name: 'Córdoba', admin1: 'Córdoba', country: 'Argentina', latitude: -31.4, longitude: -64.2, timezone: 'America/Argentina/Cordoba' }, { name: 'Córdoba', admin1: 'Andalucía', country: 'España', latitude: 37.9, longitude: -4.8 }] });
  assert.equal(list.length, 2);
  assert.equal(list[0].name, 'Córdoba, Córdoba, Argentina');
  assert.equal(list[1].timezone, 'America/Argentina/Buenos_Aires');
  assert.deepEqual(parseGeocodeList({}), []);
});

test('al escribir una ciudad aparecen sugerencias y al elegir una se suma con su hora y clima', async () => {
  const React = (await import('react')).default;
  const { render, screen, fireEvent, cleanup } = await import('@testing-library/react');
  const { loadJsxModule } = await import('./helpers/load-jsx.mjs');
  const { LocalInfo } = await loadJsxModule('src/LocalInfo.jsx');
  const fetcher = async (url) => ({ json: async () => (String(url).includes('geocoding') ? { results: [{ name: 'Salta', admin1: 'Salta', country: 'Argentina', latitude: -24.8, longitude: -65.4, timezone: 'America/Argentina/Salta' }, { name: 'Salta', admin1: 'Otra', country: 'Chile', latitude: 1, longitude: 1 }] } : { current: { temperature_2m: 20.4, weather_code: 0 }, timezone: 'America/Argentina/Salta' }) });
  render(React.createElement(LocalInfo, { fetcher }));
  fireEvent.click(screen.getByRole('button', { name: /¿Dónde estás\?/ }));
  fireEvent.change(screen.getByLabelText('Ciudad'), { target: { value: 'Sal' } });
  const option = await screen.findByRole('option', { name: 'Salta, Salta, Argentina' });
  assert.ok(screen.getByRole('option', { name: 'Salta, Otra, Chile' }));
  fireEvent.click(option);
  await screen.findAllByText(/20°/);
  cleanup();
});

test('parseDollar y formatPesos: la píldora del dólar BNA', async () => {
  const { parseDollar, formatPesos } = await import('../src/local-info.mjs');
  assert.deepEqual(parseDollar({ rate: 1600, quotationDate: '1/12/2026', fetchedAt: '2026-12-01T20:00:00Z' }), { rate: 1600, date: '1/12/2026', fetchedAt: '2026-12-01T20:00:00Z' });
  assert.equal(parseDollar({ error: 'No se pudo consultar BNA' }), null);
  assert.equal(parseDollar({ rate: 0 }), null);
  assert.equal(formatPesos(1600), '$1.600');
  assert.equal(formatPesos(1532.5), '$1.532,50');
});

test('el componente muestra la píldora del dólar BNA cuando el servidor responde', async () => {
  const React = (await import('react')).default;
  const { render, screen, cleanup } = await import('@testing-library/react');
  const { loadJsxModule } = await import('./helpers/load-jsx.mjs');
  const { LocalInfo } = await loadJsxModule('src/LocalInfo.jsx');
  const fetcher = async (url) => ({ ok: true, json: async () => (String(url) === '/api/dolar' ? { rate: 1600, quotationDate: '1/12/2026', fetchedAt: '2026-12-01T20:00:00Z' } : { current: { temperature_2m: 12.2, weather_code: 0 }, timezone: 'America/Argentina/Buenos_Aires' }) });
  render(React.createElement(LocalInfo, { fetcher }));
  await screen.findAllByText(/12°/);
  const chip = document.querySelector('.local-dollar');
  assert.ok(chip, 'aparece la píldora del dólar');
  assert.ok(chip.textContent.includes('$1.600'));
  assert.ok(chip.querySelector('.local-dollar-label'));
  assert.match(chip.getAttribute('title') || '', /Banco Nación/);
  cleanup();
});

test('dólar de un día: dice el dato o que no lo hay, sin inventar', async () => {
  const { describeDollarDay, dollarDayUrl } = await import('../src/local-info.mjs');
  assert.equal(dollarDayUrl('2026-12-03'), '/api/dolar?fecha=2026-12-03');
  const hit = describeDollarDay({ fecha: '2026-12-03', found: true, rate: 1645 });
  assert.equal(hit.ok, true);
  assert.equal(hit.title, '$1.645');
  const miss = describeDollarDay({ fecha: '2026-11-29', found: false, rate: null, previous: { fecha: '2026-11-28', rate: 1625 } });
  assert.equal(miss.ok, false);
  assert.match(miss.title, /No tenemos el dólar del 29\/11\/2026/);
  assert.match(miss.note, /28\/11\/2026: \$1\.625/);
  assert.match(describeDollarDay({ found: false, fecha: '2025-01-01' }).note, /No hay ningún dato/);
  assert.equal(describeDollarDay({ error: 'Fecha inválida' }).title, 'Fecha inválida');
});

test('servidor: el dólar de un día sale del historial guardado (recibos.tipo_cambio)', async () => {
  const { dollarOnDate } = await import('../lib/bna-dollar.mjs');
  const env = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 's' };
  let seen;
  const http = (rows) => async (url, init) => { seen = { url, init }; return { ok: true, json: async () => rows }; };
  const hit = await dollarOnDate('2026-12-03', env, http([{ fecha: '2026-12-03', venta: '1645.0000' }]));
  assert.deepEqual([hit.status, hit.body.found, hit.body.rate], [200, true, 1645]);
  assert.equal(seen.init.headers['Accept-Profile'], 'recibos');
  assert.match(seen.url, /fecha=lte\.2026-12-03&fecha=gte\.2026-11-23/);
  const miss = await dollarOnDate('2026-11-29', env, http([{ fecha: '2026-11-28', venta: '1625' }]));
  assert.deepEqual([miss.body.found, miss.body.rate, miss.body.previous], [false, null, { fecha: '2026-11-28', rate: 1625 }]);
  assert.equal((await dollarOnDate('29/11', env, http([]))).status, 400);
  assert.equal((await dollarOnDate('2026-11-29', {}, http([]))).status, 503);
});

test('al tocar la píldora del dólar se abre el calendario chico con el dólar del día', async () => {
  const React = (await import('react')).default;
  const { render, screen, cleanup, fireEvent, waitFor } = await import('@testing-library/react');
  const { loadJsxModule } = await import('./helpers/load-jsx.mjs');
  const { LocalInfo } = await loadJsxModule('src/LocalInfo.jsx');
  const asked = [];
  const fetcher = async (url) => {
    asked.push(String(url));
    if (String(url).startsWith('/api/dolar?fecha=')) {
      const fecha = String(url).split('=')[1];
      return { ok: true, json: async () => (fecha === '2026-11-29' ? { fecha, found: false, rate: null, previous: { fecha: '2026-11-28', rate: 1625 } } : { fecha, found: true, rate: 1645 }) };
    }
    return { ok: true, json: async () => (String(url) === '/api/dolar' ? { rate: 1600, fetchedAt: '2026-12-01T20:00:00Z' } : { current: { temperature_2m: 12.2, weather_code: 0 }, timezone: 'America/Argentina/Buenos_Aires' }) };
  };
  render(React.createElement(LocalInfo, { fetcher }));
  await screen.findAllByText(/12°/);
  fireEvent.click(document.querySelector('button.local-dollar'));
  await waitFor(() => assert.ok(document.querySelector('.dollar-day-rate')));
  assert.equal(document.querySelector('.dollar-day-rate').textContent, '$1.645');
  fireEvent.change(document.querySelector('.dollar-day input[type=date]'), { target: { value: '2026-11-29' } });
  await waitFor(() => assert.ok(document.querySelector('.dollar-day-missing')));
  assert.match(document.querySelector('.dollar-day-missing').textContent, /No tenemos el dólar del 29\/11\/2026/);
  assert.ok(asked.includes('/api/dolar?fecha=2026-11-29'));
  fireEvent.keyDown(document, { key: 'Escape' });
  await waitFor(() => assert.ok(!document.querySelector('.dollar-day')));
  cleanup();
});
