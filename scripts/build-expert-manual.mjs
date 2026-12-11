// Genera docs/MANUAL_DEL_EXPERTO.md desde src/area-expertise.mjs (11/12). Correr después de cambiar el manual:
//   node scripts/build-expert-manual.mjs
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expertiseMarkdown } from '../src/area-expertise.mjs';

const out = fileURLToPath(new URL('../docs/MANUAL_DEL_EXPERTO.md', import.meta.url));
writeFileSync(out, expertiseMarkdown());
console.log(`Listo: ${out}`);
