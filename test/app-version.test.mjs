import test from 'node:test';
import assert from 'node:assert/strict';
import { mainScriptOf, isNewVersion } from '../src/app-version.mjs';

test('lee el archivo principal del index publicado', () => {
  const html = '<head><script type="module" crossorigin src="/assets/index-AbC123.js"></script><link rel="modulepreload" href="/assets/vendor-x.js"></head>';
  assert.equal(mainScriptOf(html), '/assets/index-AbC123.js');
  assert.equal(mainScriptOf('<script type="module" src="/src/main.jsx"></script>'), '');
});

test('versión nueva solo si cambia el archivo principal', () => {
  assert.equal(isNewVersion('/assets/index-a.js', '/assets/index-b.js'), true);
  assert.equal(isNewVersion('/assets/index-a.js', '/assets/index-a.js'), false);
  assert.equal(isNewVersion('', '/assets/index-b.js'), false);
  assert.equal(isNewVersion('/assets/index-a.js', ''), false);
});
