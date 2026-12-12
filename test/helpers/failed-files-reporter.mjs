// Reporter de `node --test` que solo anota QUÉ ARCHIVOS de prueba fallaron (uno por renglón).
// Lo usa el hook de subida (.claude/hooks/pre-push.mjs) para reintentar una sola vez esos
// archivos: si una prueba falló por un tropiezo de la máquina cargada, al reintentarla sola
// pasa; si la falla es real, vuelve a fallar y la subida se frena.
// Se usa junto con el reporter normal:
//   node --test --test-reporter=spec --test-reporter-destination=stdout \
//     --test-reporter=./test/helpers/failed-files-reporter.mjs --test-reporter-destination=<archivo>
export default async function* failedFilesReporter(source) {
  const files = new Set();
  for await (const event of source) {
    if (event.type === 'test:fail' && event.data?.file) files.add(event.data.file);
  }
  if (files.size) yield `${[...files].join('\n')}\n`;
}
