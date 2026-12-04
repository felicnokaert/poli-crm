import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// 4/12 (QA depósito/expedición): una animación con `fill-mode: both` deja el `transform` puesto y el vidrio
// (backdrop-filter) convierte la tarjeta en el marco de lo `position: fixed`: el teclado del Conteo quedaba tapado y
// «Envío cancelado» / «¿Cerrar el conteo?» cubrían solo el panel. Estas pruebas frenan que vuelva.
const css = (f) => readFileSync(new URL('../src/' + f, import.meta.url), 'utf8');
const ENTRADAS = /animation:[^;}]*\b(glass-rise|view-in|view-rise|modulo-in|ml-pane-in|assistant-msg-in|login-rise)\b[^;}]*\bboth\b/;

for (const f of ['styles.css', 'logistica/conteo.css', 'logistica/dosificado.css', 'logistica/etiquetas.css']) {
  test(`${f}: las animaciones de entrada no dejan transform al terminar (backwards, no both)`, () => {
    const m = css(f).match(ENTRADAS);
    assert.equal(m, null, m ? `Cambiá «both» por «backwards» en: ${m[0].slice(0, 120)}` : '');
  });
}

test('un panel con vidrio suelta el desenfoque mientras tenga una ventana abierta adentro', () => {
  const s = css('styles.css');
  assert.match(s, /main :is\(\.panel[^)]*\.dz-panel[^)]*\):has\([^)]*\.modal-backdrop[^)]*\.overlay[^)]*\.dz-overlay[^)]*\)/);
  assert.match(s, /\.logi-conteo :is\([^)]*\.itemcard[^)]*\):has\(\.overlay/);
});

test('las ventanas del CRM quedan arriba de la barra de abajo del celular', () => {
  const s = css('styles.css');
  const z = Number(/\.modal-backdrop \{[^}]*z-index: (\d+)/.exec(s)[1]);
  const tab = Number(/nav\.mobile-tabbar \{[^}]*z-index: (\d+)/.exec(s)[1]);
  assert.ok(z > tab, `modal-backdrop (${z}) tiene que estar arriba de la barra (${tab})`);
});

test('Etiquetas: el operario no ve el link a la publicación ni la carga masiva; las horas de corte sin permiso son texto', () => {
  const s = readFileSync(new URL('../src/logistica/Etiquetas.jsx', import.meta.url), 'utf8');
  assert.match(s, /l\.item_id && !sinLink &&/);
  assert.match(s, /\{!operario && \(\s*<details className="dz-panel etq-masivo"/);
  assert.match(s, /className="etq-cortes-txt"/);
  const nativo = readFileSync(new URL('../src/logistica/LogisticaNativo.jsx', import.meta.url), 'utf8');
  assert.match(nativo, /operario=\{esExpedicion\(access\)\} \/>;\n\}\s*$/m);
});
