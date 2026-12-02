import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

// 02/12 (testeo): los textos de la app no pueden mandar a menús que ya no existen («Más → Datos», «Canales online»).
test('ningún texto visible nombra el menú viejo', () => {
  const files = readdirSync('src').filter((f) => /\.(jsx|mjs|js)$/.test(f)).map((f) => 'src/' + f).concat(['public/guia/index.html']);
  const bad = [];
  for (const f of files) {
    readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
      const code = line.replace(/^\s*(\/\/|\/?\*).*$/, '').replace(/\/\/ .*$/, '');
      if (/Más → (Datos|Perfil)|Canales online/.test(code)) bad.push(`${f}:${i + 1}`);
    });
  }
  assert.deepEqual(bad, []);
});
